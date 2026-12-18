import crypto from 'node:crypto';
import express, { type Router } from 'express';
import { z } from 'zod';
import {
  attachOptionalUser,
  hasAdminUser,
  hashPassword,
  requireAdmin,
  requireAuth,
  signToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth.ts';
import { config, isGeminiConfigured } from './config.ts';
import { getDb } from './database.ts';
import { runRealEvaluationSuite } from './evaluation/runner.ts';
import { createMemory, listUserMemories } from './memory/memoryEngine.ts';
import { cancelAgentTask, resolvePendingApproval, runAgentTask, subscribeToTask } from './agent/orchestrator.ts';
import { ensureEmbeddingsForPendingChunks, ingestKnowledgeDocument, searchKnowledgeBase } from './rag/ragEngine.ts';
import { logAuditEvent } from './safety.ts';
import { executeRegisteredTool, getRegisteredToolsMetadata, TOOL_REGISTRY } from './tools/registry.ts';

export function createApiRouter(): Router {
  const router = express.Router();

  // Health & Config Status
  router.get('/health', (_req, res) => {
    const db = getDb();
    const docCount = (db.prepare('SELECT COUNT(*) as c FROM knowledge_documents').get() as { c: number }).c;
    const ticketCount = (db.prepare('SELECT COUNT(*) as c FROM tickets').get() as { c: number }).c;
    res.json({
      status: 'ok',
      service: 'SupportSphere AI',
      timestamp: new Date().toISOString(),
      geminiConfigured: isGeminiConfigured(),
      geminiModel: config.geminiModel,
      embeddingModel: config.embeddingModel,
      registeredToolCount: Object.keys(TOOL_REGISTRY).length,
      knowledgeDocumentCount: docCount,
      ticketCount,
      hasAdmin: hasAdminUser(),
      webhookConfigured: Boolean(config.notificationWebhookUrl && config.notificationWebhookUrl.startsWith('https://')),
    });
  });

  // Auth Routes
  router.post('/auth/register', (req, res) => {
    const schema = z.object({
      email: z.string().email(),
      name: z.string().min(2).max(80),
      password: z.string().min(6).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration fields.' });
      return;
    }

    const db = getDb();
    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const id = crypto.randomUUID();
    const { hash, salt } = hashPassword(parsed.data.password);
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO users (id, email, name, role, password_hash, password_salt, created_at)
      VALUES (?, ?, ?, 'user', ?, ?, ?)
    `).run(id, normalizedEmail, parsed.data.name.trim(), hash, salt, now);

    const user = { id, email: normalizedEmail, name: parsed.data.name.trim(), role: 'user' as const };
    const token = signToken(user);
    logAuditEvent({ userId: id, eventType: 'user_registered', resourceType: 'user', resourceId: id, outcome: 'allowed' });
    res.status(201).json({ user, token });
  });

  router.post('/auth/login', (req, res) => {
    const schema = z.object({
      email: z.string().email(),
      password: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email and password are required.' });
      return;
    }

    const db = getDb();
    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail) as
      | { id: string; email: string; name: string; role: 'user' | 'admin'; password_hash: string; password_salt: string }
      | undefined;

    if (!row || !verifyPassword(parsed.data.password, row.password_hash, row.password_salt)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = { id: row.id, email: row.email, name: row.name, role: row.role };
    const token = signToken(user);
    logAuditEvent({ userId: row.id, eventType: 'user_login', resourceType: 'user', resourceId: row.id, outcome: 'allowed' });
    res.json({ user, token });
  });

  router.post('/auth/bootstrap-admin', (req, res) => {
    const schema = z.object({
      email: z.string().email(),
      name: z.string().min(2).max(80),
      password: z.string().min(6).max(128),
      adminPasscode: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid admin setup payload.' });
      return;
    }

    // If ADMIN_PASSCODE is configured in env, verify it strictly
    if (config.adminPasscode) {
      const provided = Buffer.from(parsed.data.adminPasscode || '');
      const expected = Buffer.from(config.adminPasscode);
      if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
        res.status(403).json({ error: 'Invalid server ADMIN_PASSCODE.' });
        return;
      }
    } else if (hasAdminUser()) {
      res.status(409).json({ error: 'An administrator account has already been claimed. Please sign in.' });
      return;
    }

    const db = getDb();
    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail) as { id: string } | undefined;
    if (existing) {
      res.status(409).json({ error: 'Email already registered. Use a fresh administrator email.' });
      return;
    }

    const id = crypto.randomUUID();
    const { hash, salt } = hashPassword(parsed.data.password);
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO users (id, email, name, role, password_hash, password_salt, created_at)
      VALUES (?, ?, ?, 'admin', ?, ?, ?)
    `).run(id, normalizedEmail, parsed.data.name.trim(), hash, salt, now);

    const user = { id, email: normalizedEmail, name: parsed.data.name.trim(), role: 'admin' as const };
    const token = signToken(user);
    logAuditEvent({ userId: id, eventType: 'admin_claimed', resourceType: 'user', resourceId: id, outcome: 'allowed' });
    res.status(201).json({ user, token });
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // Dashboard Summary (live SQLite aggregates)
  router.get('/dashboard/summary', attachOptionalUser, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const user = req.user;
    const isAdmin = user?.role === 'admin';
    const userFilter = user && !isAdmin ? 'WHERE user_id = ?' : '';
    const args = user && !isAdmin ? [user.id] : [];

    // Unauthenticated users see workspace schema counts only (zero private records)
    if (!user) {
      const kbCount = (db.prepare('SELECT COUNT(*) as c FROM knowledge_documents').get() as { c: number }).c;
      const wfCount = (db.prepare('SELECT COUNT(*) as c FROM workflow_definitions').get() as { c: number }).c;
      res.json({
        authenticated: false,
        stats: {
          totalTickets: 0,
          openTickets: 0,
          resolvedTickets: 0,
          pendingTickets: 0,
          criticalTickets: 0,
          agentTaskCount: 0,
          avgResolutionMinutes: null,
          toolExecutionsTotal: 0,
          toolExecutionSuccessRate: null,
          knowledgeDocumentCount: kbCount,
          workflowCount: wfCount,
        },
        ticketsByStatus: [],
        ticketsByCategory: [],
        recentTickets: [],
        recentActivities: [],
        recentResolutions: [],
        executionHistory: [],
      });
      return;
    }

    const tickets = db.prepare(`SELECT * FROM tickets ${userFilter} ORDER BY created_at DESC`).all(...(args as never[])) as Array<Record<string, unknown>>;
    const tasks = db.prepare(`SELECT * FROM agent_tasks ${userFilter} ORDER BY created_at DESC LIMIT 20`).all(...(args as never[])) as Array<Record<string, unknown>>;
    const toolExecs = db.prepare(`SELECT * FROM tool_executions ${userFilter} ORDER BY created_at DESC`).all(...(args as never[])) as Array<Record<string, unknown>>;

    const totalTickets = tickets.length;
    const openTickets = tickets.filter((t) => t.status === 'Open' || t.status === 'In Progress').length;
    const resolvedTickets = tickets.filter((t) => t.status === 'Resolved' || t.status === 'Closed').length;
    const pendingTickets = tickets.filter((t) => t.status === 'Waiting for User' || t.status === 'Escalated').length;
    const criticalTickets = tickets.filter((t) => t.priority === 'Critical').length;

    const resolvedWithTime = tickets.filter((t) => t.resolved_at && t.created_at);
    const avgResolutionMinutes = resolvedWithTime.length > 0
      ? Number(
          (
            resolvedWithTime.reduce((sum, t) => {
              const ms = new Date(String(t.resolved_at)).getTime() - new Date(String(t.created_at)).getTime();
              return sum + Math.max(ms, 0) / 60000;
            }, 0) / resolvedWithTime.length
          ).toFixed(1)
        )
      : null;

    const toolSuccessCount = toolExecs.filter((e) => e.status === 'completed').length;
    const toolExecutionSuccessRate = toolExecs.length > 0
      ? Number(((toolSuccessCount / toolExecs.length) * 100).toFixed(1))
      : null;

    const statusCounts = new Map<string, number>();
    const categoryCounts = new Map<string, number>();
    for (const t of tickets) {
      const st = String(t.status);
      const cat = String(t.category);
      statusCounts.set(st, (statusCounts.get(st) || 0) + 1);
      categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
    }

    const toolBreakdownMap = new Map<string, { name: string; total: number; success: number; avgDurationMs: number }>();
    for (const ex of toolExecs) {
      const name = String(ex.tool_name);
      const entry = toolBreakdownMap.get(name) || { name, total: 0, success: 0, avgDurationMs: 0 };
      entry.total += 1;
      if (ex.status === 'completed') entry.success += 1;
      entry.avgDurationMs += Number(ex.duration_ms || 0);
      toolBreakdownMap.set(name, entry);
    }
    const toolStats = Array.from(toolBreakdownMap.values()).map((item) => ({
      name: item.name,
      total: item.total,
      success: item.success,
      avgDurationMs: item.total > 0 ? Math.round(item.avgDurationMs / item.total) : 0,
    }));

    const kbCount = (db.prepare('SELECT COUNT(*) as c FROM knowledge_documents').get() as { c: number }).c;

    res.json({
      authenticated: true,
      stats: {
        totalTickets,
        openTickets,
        resolvedTickets,
        pendingTickets,
        criticalTickets,
        agentTaskCount: tasks.length,
        avgResolutionMinutes,
        toolExecutionsTotal: toolExecs.length,
        toolExecutionSuccessRate,
        knowledgeDocumentCount: kbCount,
      },
      ticketsByStatus: Array.from(statusCounts.entries()).map(([label, count]) => ({ label, count })),
      ticketsByCategory: Array.from(categoryCounts.entries()).map(([label, count]) => ({ label, count })),
      toolStats,
      recentTickets: tickets.slice(0, 6).map((t) => ({
        id: t.id,
        ticketCode: t.ticket_code,
        title: t.title,
        category: t.category,
        priority: t.priority,
        status: t.status,
        assignedTeam: t.assigned_team,
        createdAt: t.created_at,
      })),
      recentActivities: toolExecs.slice(0, 8).map((ex) => ({
        id: ex.id,
        toolName: ex.tool_name,
        status: ex.status,
        durationMs: ex.duration_ms,
        createdAt: ex.created_at,
      })),
      recentResolutions: tickets
        .filter((t) => t.status === 'Resolved' || t.status === 'Closed')
        .slice(0, 5)
        .map((t) => ({
          id: t.id,
          ticketCode: t.ticket_code,
          title: t.title,
          resolutionNotes: t.resolution_notes,
          resolvedAt: t.resolved_at,
        })),
      executionHistory: tasks.slice(0, 8).map((tk) => ({
        id: tk.id,
        userRequest: tk.user_request,
        category: tk.category,
        status: tk.status,
        currentStage: tk.current_stage,
        toolCallCount: tk.tool_call_count,
        createdAt: tk.created_at,
        completedAt: tk.completed_at,
      })),
    });
  });

  // Conversations
  router.get('/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const rows = db
      .prepare('SELECT id, title, created_at as createdAt, updated_at as updatedAt FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 40')
      .all(req.user!.id);
    res.json({ conversations: rows });
  });

  router.post('/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const title = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim().slice(0, 120) : 'New Support Session';
    db.prepare('INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
      id,
      req.user!.id,
      title,
      now,
      now
    );
    res.status(201).json({ conversation: { id, title, createdAt: now, updatedAt: now } });
  });

  router.get('/conversations/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const convId = String(req.params.id);
    const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as { user_id: string } | undefined;
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (conv.user_id !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Authorization denied.' });
      return;
    }
    const messages = db
      .prepare('SELECT id, role, content, attachments_json as attachmentsJson, task_id as taskId, created_at as createdAt FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
      .all(convId);
    res.json({ messages });
  });

  // Agent Run & Execution Monitor
  router.post('/agent/run', requireAuth, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      prompt: z.string().min(2).max(6000),
      conversationId: z.string().optional(),
      attachments: z
        .array(
          z.object({
            filename: z.string().min(1).max(200),
            content: z.string().max(30000),
          })
        )
        .max(4)
        .optional(),
      clientDeviceInfo: z
        .object({
          userAgent: z.string().optional(),
          platform: z.string().optional(),
          language: z.string().optional(),
          onLine: z.boolean().optional(),
        })
        .optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid agent run payload.' });
      return;
    }

    const db = getDb();
    const now = new Date().toISOString();
    let conversationId = parsed.data.conversationId;

    if (conversationId) {
      const conv = db.prepare('SELECT user_id FROM conversations WHERE id = ?').get(conversationId) as { user_id: string } | undefined;
      if (!conv || (conv.user_id !== req.user!.id && req.user!.role !== 'admin')) {
        res.status(403).json({ error: 'Invalid conversation ownership.' });
        return;
      }
    } else {
      conversationId = crypto.randomUUID();
      const title = parsed.data.prompt.slice(0, 64);
      db.prepare('INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
        conversationId,
        req.user!.id,
        title,
        now,
        now
      );
    }

    // Store user message
    db.prepare(`
      INSERT INTO messages (id, conversation_id, user_id, role, content, attachments_json, created_at)
      VALUES (?, ?, ?, 'user', ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      conversationId,
      req.user!.id,
      parsed.data.prompt,
      parsed.data.attachments ? JSON.stringify(parsed.data.attachments.map((a) => ({ filename: a.filename, size: a.content.length }))) : null,
      now
    );

    const { taskId, status } = await runAgentTask({
      user: req.user!,
      userRequest: parsed.data.prompt,
      conversationId,
      attachments: parsed.data.attachments,
      clientDeviceInfo: parsed.data.clientDeviceInfo,
    });

    res.status(202).json({ taskId, conversationId, status });
  });

  router.get('/agent/tasks', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const rows = req.user!.role === 'admin'
      ? db.prepare('SELECT id, user_request as userRequest, category, current_stage as currentStage, status, iteration_count as iterationCount, tool_call_count as toolCallCount, error_message as errorMessage, created_at as createdAt, completed_at as completedAt FROM agent_tasks ORDER BY created_at DESC LIMIT 50').all()
      : db.prepare('SELECT id, user_request as userRequest, category, current_stage as currentStage, status, iteration_count as iterationCount, tool_call_count as toolCallCount, error_message as errorMessage, created_at as createdAt, completed_at as completedAt FROM agent_tasks WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(req.user!.id);
    res.json({ tasks: rows });
  });

  router.get('/agent/tasks/:taskId', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const taskId = String(req.params.taskId);
    const task = db.prepare('SELECT * FROM agent_tasks WHERE id = ?').get(taskId) as Record<string, unknown> | undefined;
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    if (task.user_id !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Authorization denied.' });
      return;
    }

    const steps = db
      .prepare('SELECT id, step_order as stepOrder, stage, summary, status, details_json as detailsJson, duration_ms as durationMs, created_at as createdAt FROM task_steps WHERE task_id = ? ORDER BY step_order ASC')
      .all(taskId);
    const toolExecutions = db
      .prepare('SELECT id, tool_name as toolName, arguments_json as argumentsJson, result_json as resultJson, status, error_message as errorMessage, duration_ms as durationMs, retries, created_at as createdAt FROM tool_executions WHERE task_id = ? ORDER BY created_at ASC')
      .all(taskId);

    const pendingApproval = task.pending_approval_json ? JSON.parse(String(task.pending_approval_json)) : null;

    res.json({
      task: {
        id: task.id,
        conversationId: task.conversation_id,
        userRequest: task.user_request,
        category: task.category,
        currentStage: task.current_stage,
        plan: JSON.parse(String(task.plan_json || '[]')),
        status: task.status,
        pendingApproval: pendingApproval
          ? { toolName: pendingApproval.toolName, arguments: pendingApproval.arguments, reason: pendingApproval.reason }
          : null,
        finalResponse: task.final_response,
        errorMessage: task.error_message,
        iterationCount: task.iteration_count,
        toolCallCount: task.tool_call_count,
        createdAt: task.created_at,
        completedAt: task.completed_at,
      },
      steps,
      toolExecutions,
    });
  });

  router.get('/agent/tasks/:taskId/stream', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const taskId = String(req.params.taskId);
    const task = db.prepare('SELECT user_id, status FROM agent_tasks WHERE id = ?').get(taskId) as
      | { user_id: string; status: string }
      | undefined;

    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    if (task.user_id !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Authorization denied.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const send = (data: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    send({ type: 'connected', taskId, status: task.status });

    const unsubscribe = subscribeToTask(taskId, (event) => {
      send(event);
      if (event.type === 'task_completed') {
        unsubscribe();
        res.end();
      }
    });

    req.on('close', () => {
      unsubscribe();
    });
  });

  router.post('/agent/tasks/:taskId/approve', requireAuth, async (req: AuthenticatedRequest, res) => {
    const approved = Boolean(req.body?.approved);
    try {
      const result = await resolvePendingApproval({
        taskId: String(req.params.taskId),
        user: req.user!,
        approved,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Approval resolution failed.' });
    }
  });

  router.post('/agent/cancel/:taskId', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const cancelled = cancelAgentTask(String(req.params.taskId), req.user!);
      if (!cancelled) {
        res.status(404).json({ error: 'Task not found or already completed.' });
        return;
      }
      res.json({ status: 'cancelled' });
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Cancel failed.' });
    }
  });

  // Ticket Management
  router.get('/tickets', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const { status, category, priority, q } = req.query;
    let sql = `
      SELECT id, ticket_code as ticketCode, user_id as userId, title, description, category, priority, status,
             assigned_team as assignedTeam, resolution_notes as resolutionNotes, created_at as createdAt,
             updated_at as updatedAt, resolved_at as resolvedAt
      FROM tickets
      WHERE 1=1
    `;
    const args: unknown[] = [];
    if (req.user!.role !== 'admin') {
      sql += ' AND user_id = ?';
      args.push(req.user!.id);
    }
    if (typeof status === 'string' && status && status !== 'All') {
      sql += ' AND status = ?';
      args.push(status);
    }
    if (typeof category === 'string' && category && category !== 'All') {
      sql += ' AND category = ?';
      args.push(category);
    }
    if (typeof priority === 'string' && priority && priority !== 'All') {
      sql += ' AND priority = ?';
      args.push(priority);
    }
    if (typeof q === 'string' && q.trim()) {
      sql += ' AND (LOWER(title) LIKE ? OR LOWER(description) LIKE ? OR LOWER(ticket_code) LIKE ?)';
      const like = `%${q.trim().toLowerCase()}%`;
      args.push(like, like, like);
    }
    sql += ' ORDER BY created_at DESC LIMIT 100';
    const tickets = db.prepare(sql).all(...(args as never[]));
    res.json({ tickets });
  });

  router.post('/tickets', requireAuth, async (req: AuthenticatedRequest, res) => {
    const resTool = await executeRegisteredTool({
      toolName: 'ticket_manager',
      rawArgs: {
        action: 'create',
        title: req.body?.title,
        description: req.body?.description,
        category: req.body?.category,
        priority: req.body?.priority,
        resolutionNotes: req.body?.resolutionNotes,
      },
      context: { user: req.user! },
    });
    if (resTool.status !== 'completed') {
      res.status(400).json({ error: resTool.error || 'Ticket creation failed.' });
      return;
    }
    res.status(201).json({ ticket: resTool.result });
  });

  router.get('/tickets/:ticketId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const resTool = await executeRegisteredTool({
      toolName: 'ticket_manager',
      rawArgs: { action: 'get', ticketId: String(req.params.ticketId) },
      context: { user: req.user! },
    });
    if (resTool.status !== 'completed') {
      res.status(resTool.error?.includes('Authorization') ? 403 : 404).json({ error: resTool.error });
      return;
    }
    res.json(resTool.result);
  });

  router.put('/tickets/:ticketId', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const ticketId = String(req.params.ticketId);
    const ticket = db.prepare('SELECT * FROM tickets WHERE id = ? OR ticket_code = ?').get(ticketId, ticketId) as
      | Record<string, unknown>
      | undefined;

    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (req.user!.role !== 'admin' && ticket.user_id !== req.user!.id) {
      res.status(403).json({ error: 'Authorization denied.' });
      return;
    }

    const schema = z.object({
      status: z.enum(['Open', 'In Progress', 'Waiting for User', 'Escalated', 'Resolved', 'Closed']).optional(),
      priority: z.enum(['Low', 'Medium', 'High', 'Critical']).optional(),
      assignedTeam: z.string().min(2).max(100).optional(),
      resolutionNotes: z.string().max(4000).optional(),
      escalateConfirmed: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid ticket update fields.' });
      return;
    }

    // Administrative checks
    if (
      (parsed.data.assignedTeam ||
        (parsed.data.status && ['In Progress', 'Resolved', 'Closed'].includes(parsed.data.status))) &&
      req.user!.role !== 'admin'
    ) {
      res.status(403).json({ error: 'Administrator authorization required to assign teams or resolve/close tickets.' });
      return;
    }

    if (parsed.data.status === 'Escalated' && !parsed.data.escalateConfirmed) {
      res.status(400).json({ error: 'Escalating a ticket requires explicit confirmation.' });
      return;
    }

    const now = new Date().toISOString();
    const nextStatus = parsed.data.status ?? String(ticket.status);
    const nextPriority = parsed.data.priority ?? String(ticket.priority);
    const nextTeam = parsed.data.assignedTeam ?? String(ticket.assigned_team);
    const nextNotes = parsed.data.resolutionNotes ?? String(ticket.resolution_notes || '');
    const resolvedAt: string | null =
      nextStatus === 'Resolved' || nextStatus === 'Closed' ? String(ticket.resolved_at || now) : null;

    db.prepare(`
      UPDATE tickets SET status = ?, priority = ?, assigned_team = ?, resolution_notes = ?, resolved_at = ?, updated_at = ?
      WHERE id = ?
    `).run(nextStatus, nextPriority, nextTeam, nextNotes, resolvedAt, now, String(ticket.id));

    db.prepare(`
      INSERT INTO ticket_history (id, ticket_id, actor_id, actor_name, action, previous_value, new_value, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      String(ticket.id),
      req.user!.id,
      req.user!.name,
      nextStatus === 'Escalated' ? 'escalated' : 'updated',
      `${ticket.status} (${ticket.priority})`,
      `${nextStatus} (${nextPriority}) -> ${nextTeam}`,
      nextNotes,
      now
    );

    res.json({
      ticket: {
        id: ticket.id,
        ticketCode: ticket.ticket_code,
        status: nextStatus,
        priority: nextPriority,
        assignedTeam: nextTeam,
        resolutionNotes: nextNotes,
        updatedAt: now,
      },
    });
  });

  // Knowledge Base & RAG
  router.get('/knowledge/documents', attachOptionalUser, (_req, res) => {
    const db = getDb();
    const docs = db.prepare(`
      SELECT id, user_id as userId, title, filename, file_type as fileType, category,
             chunk_count as chunkCount, embedding_status as embeddingStatus, is_sample as isSample,
             created_at as createdAt
      FROM knowledge_documents
      ORDER BY created_at DESC
    `).all();
    res.json({ documents: docs });
  });

  router.post('/knowledge/upload', requireAuth, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      title: z.string().min(2).max(150),
      filename: z.string().min(3).max(200),
      category: z.string().min(2).max(60),
      fileBase64: z.string().min(4).max(7_000_000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid upload payload.' });
      return;
    }

    try {
      const buffer = Buffer.from(parsed.data.fileBase64, 'base64');
      if (buffer.length > 5 * 1024 * 1024) {
        res.status(413).json({ error: 'Uploaded file exceeds 5 MB limit.' });
        return;
      }
      const doc = await ingestKnowledgeDocument({
        userId: req.user!.id,
        title: parsed.data.title,
        filename: parsed.data.filename,
        category: parsed.data.category,
        buffer,
      });
      res.status(201).json({ document: doc });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Document ingestion failed.' });
    }
  });

  router.post('/knowledge/reindex', requireAuth, async (_req, res) => {
    try {
      const indexed = await ensureEmbeddingsForPendingChunks();
      res.json({ indexedChunks: indexed });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Reindexing failed.' });
    }
  });

  router.delete('/knowledge/documents/:documentId', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const docId = String(req.params.documentId);
    const doc = db.prepare('SELECT id, user_id, is_sample FROM knowledge_documents WHERE id = ?').get(docId) as
      | { id: string; user_id: string; is_sample: number }
      | undefined;

    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    if ((doc.is_sample === 1 || doc.user_id !== req.user!.id) && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Administrator authorization required to delete system or other users’ documents.' });
      return;
    }

    db.prepare('DELETE FROM knowledge_documents WHERE id = ?').run(docId);
    res.json({ deleted: true, id: docId });
  });

  router.post('/knowledge/search', attachOptionalUser, async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (!query) {
      res.status(400).json({ error: 'Search query is required.' });
      return;
    }
    const category = typeof req.body?.category === 'string' ? req.body.category : undefined;
    const topK = Number(req.body?.topK || 5);
    const results = await searchKnowledgeBase({ query, category, topK });
    res.json(results);
  });

  // Memory Center
  router.get('/memory', requireAuth, (req: AuthenticatedRequest, res) => {
    const memoryType = typeof req.query.type === 'string' ? req.query.type : undefined;
    const query = typeof req.query.q === 'string' ? req.query.q : undefined;
    const memories = listUserMemories({ userId: req.user!.id, memoryType, query });
    res.json({ memories });
  });

  router.post('/memory', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      memoryType: z.enum(['short_term', 'long_term']),
      category: z.string().min(2).max(60),
      title: z.string().min(2).max(160),
      content: z.string().min(2).max(2000),
      userApproved: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid memory payload.' });
      return;
    }
    const created = createMemory({
      userId: req.user!.id,
      ...parsed.data,
    });
    res.status(201).json({ memory: created });
  });

  router.put('/memory/:memoryId', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const memoryId = String(req.params.memoryId);
    const existing = db.prepare('SELECT * FROM memories WHERE id = ?').get(memoryId) as { user_id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }
    if (existing.user_id !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Authorization denied.' });
      return;
    }

    const schema = z.object({
      title: z.string().min(2).max(160).optional(),
      content: z.string().min(2).max(2000).optional(),
      category: z.string().min(2).max(60).optional(),
      userApproved: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE memories
      SET title = COALESCE(?, title),
          content = COALESCE(?, content),
          category = COALESCE(?, category),
          user_approved = COALESCE(?, user_approved),
          updated_at = ?
      WHERE id = ?
    `).run(
      parsed.data.title ?? null,
      parsed.data.content ?? null,
      parsed.data.category ?? null,
      parsed.data.userApproved !== undefined ? (parsed.data.userApproved ? 1 : 0) : null,
      now,
      memoryId
    );
    res.json({ updated: true, id: memoryId });
  });

  router.delete('/memory/:memoryId', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const memoryId = String(req.params.memoryId);
    const existing = db.prepare('SELECT user_id FROM memories WHERE id = ?').get(memoryId) as { user_id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }
    if (existing.user_id !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Authorization denied.' });
      return;
    }
    db.prepare('DELETE FROM memories WHERE id = ?').run(memoryId);
    res.json({ deleted: true });
  });

  // Diagnostic Tools
  router.get('/tools', attachOptionalUser, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const tools = getRegisteredToolsMetadata();
    let history: unknown[] = [];
    if (req.user) {
      history = req.user.role === 'admin'
        ? db.prepare('SELECT id, task_id as taskId, tool_name as toolName, arguments_json as argumentsJson, result_json as resultJson, status, error_message as errorMessage, duration_ms as durationMs, created_at as createdAt FROM tool_executions ORDER BY created_at DESC LIMIT 30').all()
        : db.prepare('SELECT id, task_id as taskId, tool_name as toolName, arguments_json as argumentsJson, result_json as resultJson, status, error_message as errorMessage, duration_ms as durationMs, created_at as createdAt FROM tool_executions WHERE user_id = ? ORDER BY created_at DESC LIMIT 30').all(req.user.id);
    }
    res.json({ tools, history });
  });

  router.post('/tools/:toolName/execute', requireAuth, async (req: AuthenticatedRequest, res) => {
    const toolName = String(req.params.toolName);
    const rawArgs = (req.body?.arguments && typeof req.body.arguments === 'object') ? req.body.arguments : {};
    const approvedByHuman = Boolean(req.body?.approvedByHuman);
    const clientDeviceInfo = req.body?.clientDeviceInfo;

    const result = await executeRegisteredTool({
      toolName,
      rawArgs,
      context: {
        user: req.user!,
        approvedByHuman,
        clientDeviceInfo,
      },
    });
    res.status(result.status === 'failed' ? 400 : 200).json(result);
  });

  // Automation Workflows
  router.get('/workflows', attachOptionalUser, (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare('SELECT id, name, description, category, steps_json as stepsJson, required_tools_json as requiredToolsJson, is_default as isDefault, created_at as createdAt FROM workflow_definitions ORDER BY is_default DESC, created_at DESC')
      .all() as Array<Record<string, unknown>>;

    const workflows = rows.map((r) => {
      const requiredTools = JSON.parse(String(r.requiredToolsJson || '[]')) as string[];
      const missingTools = requiredTools.filter((t) => !TOOL_REGISTRY[t]);
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        category: r.category,
        steps: JSON.parse(String(r.stepsJson || '[]')),
        requiredTools,
        configured: missingTools.length === 0,
        missingTools,
        isDefault: Boolean(r.isDefault),
        createdAt: r.createdAt,
      };
    });
    res.json({ workflows });
  });

  router.post('/workflows', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      name: z.string().min(3).max(120),
      description: z.string().min(5).max(500),
      category: z.string().min(2).max(60),
      steps: z
        .array(
          z.object({
            order: z.number().int().min(1),
            title: z.string().min(2).max(120),
            tool: z.string().min(2),
            action: z.string().min(2).max(240),
          })
        )
        .min(1)
        .max(10),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid workflow definition.' });
      return;
    }

    const requiredTools = Array.from(new Set(parsed.data.steps.map((s) => s.tool)));
    const unknown = requiredTools.filter((t) => !TOOL_REGISTRY[t]);
    if (unknown.length > 0) {
      res.status(400).json({ error: `Workflow references unconfigured tools: ${unknown.join(', ')}` });
      return;
    }

    const db = getDb();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO workflow_definitions (id, user_id, name, description, category, steps_json, required_tools_json, is_default, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(
      id,
      req.user!.id,
      parsed.data.name,
      parsed.data.description,
      parsed.data.category,
      JSON.stringify(parsed.data.steps),
      JSON.stringify(requiredTools),
      now,
      now
    );

    res.status(201).json({ id, name: parsed.data.name, requiredTools, configured: true });
  });

  router.post('/workflows/:workflowId/run', requireAuth, async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const wfId = String(req.params.workflowId);
    const wf = db.prepare('SELECT * FROM workflow_definitions WHERE id = ?').get(wfId) as Record<string, unknown> | undefined;
    if (!wf) {
      res.status(404).json({ error: 'Workflow not found.' });
      return;
    }

    const requiredTools = JSON.parse(String(wf.required_tools_json || '[]')) as string[];
    const missing = requiredTools.filter((t) => !TOOL_REGISTRY[t]);
    if (missing.length > 0) {
      res.status(400).json({ error: `Cannot execute workflow. Missing tools: ${missing.join(', ')}` });
      return;
    }

    const steps = JSON.parse(String(wf.steps_json || '[]')) as Array<{
      order: number;
      title: string;
      tool: string;
      action: string;
    }>;

    const inputContext = typeof req.body?.input === 'string' && req.body.input.trim()
      ? req.body.input.trim()
      : 'cloudflare.com';
    const approvedByHuman = Boolean(req.body?.approvedByHuman);

    const taskId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO agent_tasks (id, user_id, user_request, category, current_stage, plan_json, status, created_at)
      VALUES (?, ?, ?, ?, 'WORKFLOW_EXECUTION', ?, 'running', ?)
    `).run(
      taskId,
      req.user!.id,
      `Workflow "${wf.name}" on "${inputContext}"`,
      String(wf.category),
      JSON.stringify(steps.map((s) => s.title)),
      now
    );

    const stepResults: Array<Record<string, unknown>> = [];
    let toolCalls = 0;

    for (const step of steps) {
      let args: Record<string, unknown> = {};
      if (step.tool === 'knowledge_search') {
        args = { query: inputContext, topK: 3 };
      } else if (step.tool === 'network_connectivity_checker') {
        args = { host: inputContext.includes('.') ? inputContext : 'cloudflare.com', port: 443 };
      } else if (step.tool === 'dns_lookup') {
        args = { domain: inputContext.includes('.') ? inputContext : 'google.com', recordType: 'A' };
      } else if (step.tool === 'error_log_analyzer') {
        args = { logContent: inputContext };
      } else if (step.tool === 'ticket_manager') {
        if (String(wf.name).toLowerCase().includes('escalation')) {
          args = { action: 'list' };
        } else {
          args = {
            action: 'create',
            title: `Automated Workflow Ticket: ${inputContext.slice(0, 60)}`,
            description: `Generated by Automation Studio workflow "${wf.name}". Context: ${inputContext}`,
            category: 'Other',
            priority: 'Medium',
          };
        }
      } else if (step.tool === 'troubleshooting_summarizer') {
        args = {
          issueDescription: `Workflow "${wf.name}" input: ${inputContext}`,
          diagnosticFindings: JSON.stringify(stepResults),
        };
      } else if (step.tool === 'notification_service') {
        args = {
          recipient: req.user!.email,
          subject: `SupportSphere Workflow Update: ${wf.name}`,
          message: `Completed workflow "${wf.name}" for input "${inputContext}".`,
        };
      } else if (step.tool === 'system_info') {
        args = { scope: 'both' };
      }

      toolCalls += 1;
      const exec = await executeRegisteredTool({
        toolName: step.tool,
        rawArgs: args,
        context: { user: req.user!, taskId, approvedByHuman },
      });

      db.prepare(`
        INSERT INTO task_steps (id, task_id, step_order, stage, summary, status, details_json, duration_ms, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        crypto.randomUUID(),
        taskId,
        step.order,
        step.tool,
        `${step.title}: ${exec.status}`,
        exec.status === 'completed' ? 'completed' : exec.status === 'approval_required' ? 'waiting_approval' : 'failed',
        JSON.stringify(exec.result || { error: exec.error }),
        exec.durationMs,
        new Date().toISOString()
      );

      stepResults.push({
        order: step.order,
        title: step.title,
        tool: step.tool,
        status: exec.status,
        durationMs: exec.durationMs,
        result: exec.result ?? null,
        error: exec.error ?? null,
      });
    }

    const completedAt = new Date().toISOString();
    const anyFailed = stepResults.some((s) => s.status === 'failed');
    db.prepare(`
      UPDATE agent_tasks SET status = ?, current_stage = 'COMPLETED', tool_call_count = ?, final_response = ?, completed_at = ?
      WHERE id = ?
    `).run(
      anyFailed ? 'completed_with_warnings' : 'completed',
      toolCalls,
      `Workflow "${wf.name}" finished ${stepResults.length} steps.`,
      completedAt,
      taskId
    );

    res.json({ taskId, workflowName: wf.name, stepResults });
  });

  // Evaluation Center
  router.get('/evaluation/metrics', attachOptionalUser, (_req, res) => {
    const db = getDb();
    const runs = db
      .prepare(`
        SELECT id, run_by as runBy, total_cases as totalCases, passed_cases as passedCases,
               classification_accuracy as classificationAccuracy, tool_selection_accuracy as toolSelectionAccuracy,
               tool_execution_success_rate as toolExecutionSuccessRate, safety_pass_rate as safetyPassRate,
               rag_relevance_rate as ragRelevanceRate, avg_latency_ms as avgLatencyMs,
               results_json as resultsJson, created_at as createdAt
        FROM evaluation_runs
        ORDER BY created_at DESC
        LIMIT 10
      `)
      .all() as Array<Record<string, unknown>>;

    const formatted = runs.map((r) => ({
      ...r,
      results: JSON.parse(String(r.resultsJson || '[]')),
    }));

    res.json({
      latest: formatted[0] ?? null,
      history: formatted,
    });
  });

  router.post('/evaluation/run', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const summary = await runRealEvaluationSuite(req.user!);
      res.json({ run: summary });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Evaluation run failed.' });
    }
  });

  // Settings & Audit Logs
  router.get('/settings/status', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const notifications = req.user!.role === 'admin'
      ? db.prepare('SELECT id, ticket_id as ticketId, recipient, subject, delivery_status as deliveryStatus, delivery_mode as deliveryMode, created_at as createdAt FROM notifications ORDER BY created_at DESC LIMIT 20').all()
      : db.prepare('SELECT id, ticket_id as ticketId, recipient, subject, delivery_status as deliveryStatus, delivery_mode as deliveryMode, created_at as createdAt FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 20').all(req.user!.id);

    const auditLogs = req.user!.role === 'admin'
      ? db.prepare('SELECT id, event_type as eventType, resource_type as resourceType, resource_id as resourceId, outcome, created_at as createdAt FROM audit_logs ORDER BY created_at DESC LIMIT 30').all()
      : db.prepare('SELECT id, event_type as eventType, resource_type as resourceType, resource_id as resourceId, outcome, created_at as createdAt FROM audit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 30').all(req.user!.id);

    res.json({
      geminiConfigured: isGeminiConfigured(),
      geminiModel: config.geminiModel,
      embeddingModel: config.embeddingModel,
      databaseEngine: 'SQLite (supportsphere.db)',
      chromaPersistDir: config.chromaPersistDir,
      webhookConfigured: Boolean(config.notificationWebhookUrl && config.notificationWebhookUrl.startsWith('https://')),
      adminPasscodeConfigured: Boolean(config.adminPasscode),
      maxAgentIterations: config.maxAgentIterations,
      maxToolCalls: config.maxToolCalls,
      toolTimeoutMs: config.toolTimeoutMs,
      notifications,
      auditLogs,
    });
  });

  return router;
}
