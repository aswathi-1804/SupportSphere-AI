import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import os from 'node:os';
import { z } from 'zod';
import { config, isGeminiConfigured } from '../config.ts';
import { getDb } from '../database.ts';
import { searchKnowledgeBase } from '../rag/ragEngine.ts';
import {
  ALLOWED_DIAGNOSTIC_HOSTS,
  detectPromptInjection,
  isAllowedHostOrIp,
  isValidDomainForDns,
  logAuditEvent,
  sanitizeUntrustedContent,
  withTimeout,
} from '../safety.ts';
import { runGeminiInteraction } from '../services/gemini.ts';
import type { AuthUser } from '../auth.ts';

export interface ToolContext {
  user: AuthUser;
  taskId?: string;
  approvedByHuman?: boolean;
  clientDeviceInfo?: {
    userAgent?: string;
    platform?: string;
    language?: string;
    onLine?: boolean;
  };
}

export interface RegisteredTool {
  name: string;
  displayName: string;
  description: string;
  category: string;
  permissionLevel: 'read' | 'write' | 'privileged';
  requiresApproval: boolean;
  idempotent: boolean;
  inputJsonSchema: Record<string, unknown>;
  outputDescription: string;
  zodSchema: z.ZodTypeAny;
  execute: (args: Record<string, unknown>, ctx: ToolContext) => Promise<Record<string, unknown>>;
}

const VALID_CATEGORIES = ['Network', 'Hardware', 'Software', 'Account access', 'Email', 'Security', 'Other'] as const;
const VALID_PRIORITIES = ['Low', 'Medium', 'High', 'Critical'] as const;
const VALID_STATUSES = ['Open', 'In Progress', 'Waiting for User', 'Escalated', 'Resolved', 'Closed'] as const;

const TEAM_MAP: Record<string, string> = {
  Network: 'Network Operations',
  Hardware: 'Endpoint Hardware',
  Software: 'Desktop Engineering',
  'Account access': 'Identity & Access (IAM)',
  Email: 'Messaging Operations',
  Security: 'Security Operations (SOC)',
  Other: 'Tier-1 Service Desk',
};

function generateTicketCode(): string {
  const num = Math.floor(10000 + Math.random() * 90000);
  return `SUP-${num}`;
}

export const TOOL_REGISTRY: Record<string, RegisteredTool> = {
  network_connectivity_checker: {
    name: 'network_connectivity_checker',
    displayName: 'Network Connectivity Checker',
    description: `Check live TCP/HTTPS connectivity and round-trip latency from the SupportSphere server to an approved external diagnostic host (${ALLOWED_DIAGNOSTIC_HOSTS.join(', ')}).`,
    category: 'Diagnostics',
    permissionLevel: 'read',
    requiresApproval: false,
    idempotent: true,
    inputJsonSchema: {
      type: 'object',
      properties: {
        host: {
          type: 'string',
          description: `Approved hostname or public DNS IP to test (e.g. google.com, cloudflare.com, dns.google, 1.1.1.1, 8.8.8.8).`,
        },
        port: {
          type: 'integer',
          description: 'Target TCP port to test (443 or 80 or 53). Defaults to 443.',
        },
      },
      required: ['host'],
    },
    outputDescription: 'Connection reachability status, measured TCP/HTTPS latency in ms, and any timeout/error details.',
    zodSchema: z.object({
      host: z.string().min(1).max(253),
      port: z.number().int().refine((p) => [53, 80, 443].includes(p), {
        message: 'Only standard ports 53, 80, or 443 are permitted.',
      }).optional().default(443),
    }),
    execute: async (args) => {
      const host = String(args.host);
      const port = Number(args.port || 443);
      const check = isAllowedHostOrIp(host);
      if (!check.allowed) {
        throw new Error(check.reason || 'Host blocked by SSRF safety policy.');
      }

      const targetHost = check.normalizedHost;
      const start = performance.now();

      const tcpResult = await new Promise<{ connected: boolean; latencyMs: number; error?: string }>((resolve) => {
        const socket = new net.Socket();
        let settled = false;
        socket.setTimeout(5000);

        socket.on('connect', () => {
          if (!settled) {
            settled = true;
            const latencyMs = Math.round(performance.now() - start);
            socket.destroy();
            resolve({ connected: true, latencyMs });
          }
        });
        socket.on('timeout', () => {
          if (!settled) {
            settled = true;
            socket.destroy();
            resolve({ connected: false, latencyMs: Math.round(performance.now() - start), error: 'TCP connection timed out after 5000ms' });
          }
        });
        socket.on('error', (err) => {
          if (!settled) {
            settled = true;
            socket.destroy();
            resolve({ connected: false, latencyMs: Math.round(performance.now() - start), error: err.message });
          }
        });

        socket.connect(port, targetHost);
      });

      let httpStatus: number | null = null;
      if (tcpResult.connected && (port === 443 || port === 80) && net.isIP(targetHost) === 0) {
        try {
          const scheme = port === 443 ? 'https' : 'http';
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          const resp = await fetch(`${scheme}://${targetHost}`, { method: 'HEAD', signal: controller.signal });
          clearTimeout(timer);
          httpStatus = resp.status;
        } catch {
          httpStatus = null;
        }
      }

      return {
        host: targetHost,
        port,
        scopeNote: 'Tested from SupportSphere backend server network.',
        reachable: tcpResult.connected,
        latencyMs: tcpResult.latencyMs,
        httpStatus,
        error: tcpResult.error ?? null,
        checkedAt: new Date().toISOString(),
      };
    },
  },

  dns_lookup: {
    name: 'dns_lookup',
    displayName: 'DNS Lookup',
    description: 'Resolve A (IPv4), AAAA (IPv6), MX, or TXT DNS records for a valid public hostname.',
    category: 'Diagnostics',
    permissionLevel: 'read',
    requiresApproval: false,
    idempotent: true,
    inputJsonSchema: {
      type: 'object',
      properties: {
        domain: {
          type: 'string',
          description: 'Public domain name to resolve (e.g. google.com, outlook.office365.com).',
        },
        recordType: {
          type: 'string',
          description: 'DNS record type: A, AAAA, MX, or TXT. Defaults to A.',
        },
      },
      required: ['domain'],
    },
    outputDescription: 'DNS resolution status, resolved addresses or records, and lookup duration.',
    zodSchema: z.object({
      domain: z.string().min(3).max(253),
      recordType: z.enum(['A', 'AAAA', 'MX', 'TXT']).optional().default('A'),
    }),
    execute: async (args) => {
      const domain = String(args.domain);
      const recordType = (args.recordType as 'A' | 'AAAA' | 'MX' | 'TXT') || 'A';
      const validation = isValidDomainForDns(domain);
      if (!validation.valid) {
        throw new Error(validation.reason || 'Invalid domain name.');
      }

      const start = performance.now();
      let records: unknown = [];
      let status = 'resolved';
      let error: string | null = null;

      try {
        if (recordType === 'A') {
          records = await dns.resolve4(validation.normalized);
        } else if (recordType === 'AAAA') {
          records = await dns.resolve6(validation.normalized);
        } else if (recordType === 'MX') {
          records = await dns.resolveMx(validation.normalized);
        } else {
          records = await dns.resolveTxt(validation.normalized);
        }
      } catch (err) {
        status = 'failed';
        error = err instanceof Error ? err.message : 'DNS resolution failed';
      }

      return {
        domain: validation.normalized,
        recordType,
        status,
        records,
        error,
        durationMs: Math.round(performance.now() - start),
        checkedAt: new Date().toISOString(),
      };
    },
  },

  system_info: {
    name: 'system_info',
    displayName: 'System Information',
    description: 'Retrieve approved non-sensitive runtime diagnostics, clearly distinguishing SupportSphere server runtime details from client browser device metadata.',
    category: 'Diagnostics',
    permissionLevel: 'read',
    requiresApproval: false,
    idempotent: true,
    inputJsonSchema: {
      type: 'object',
      properties: {
        scope: {
          type: 'string',
          description: 'Scope of non-sensitive info to retrieve: "both", "server", or "client". Defaults to "both".',
        },
      },
    },
    outputDescription: 'Non-sensitive server OS/Node runtime metrics and client browser environment metadata.',
    zodSchema: z.object({
      scope: z.enum(['both', 'server', 'client']).optional().default('both'),
    }),
    execute: async (args, ctx) => {
      const scope = (args.scope as string) || 'both';
      const totalMemMb = Math.round(os.totalmem() / (1024 * 1024));
      const freeMemMb = Math.round(os.freemem() / (1024 * 1024));

      const serverEnvironment = scope === 'client' ? undefined : {
        label: 'SupportSphere Backend Server (not end-user workstation)',
        platform: os.platform(),
        architecture: os.arch(),
        osRelease: os.release(),
        nodeVersion: process.version,
        cpuCores: os.cpus().length,
        memoryUsageMb: {
          totalMb: totalMemMb,
          freeMb: freeMemMb,
          usedPercent: Math.round(((totalMemMb - freeMemMb) / totalMemMb) * 100),
        },
        uptimeSeconds: Math.round(os.uptime()),
      };

      const userDeviceEnvironment = scope === 'server' ? undefined : {
        label: 'End-User Browser Context (reported by client browser)',
        browserUserAgent: ctx.clientDeviceInfo?.userAgent || 'Not provided by client',
        reportedPlatform: ctx.clientDeviceInfo?.platform || 'Not provided by client',
        language: ctx.clientDeviceInfo?.language || 'Not provided',
        browserOnlineFlag: ctx.clientDeviceInfo?.onLine ?? null,
      };

      return {
        serverEnvironment,
        userDeviceEnvironment,
        note: 'Sensitive credentials, environment variables, and local file listings are strictly excluded.',
      };
    },
  },

  error_log_analyzer: {
    name: 'error_log_analyzer',
    displayName: 'Error Log Analyzer',
    description: 'Safely inspect and classify error log text without executing any instructions found inside log contents.',
    category: 'Diagnostics',
    permissionLevel: 'read',
    requiresApproval: false,
    idempotent: true,
    inputJsonSchema: {
      type: 'object',
      properties: {
        logContent: {
          type: 'string',
          description: 'Raw error log text or stack trace to inspect and classify.',
        },
      },
      required: ['logContent'],
    },
    outputDescription: 'Extracted error lines, classified error types, severity assessment, and safe next steps.',
    zodSchema: z.object({
      logContent: z.string().min(3).max(50000),
    }),
    execute: async (args, ctx) => {
      const rawLog = String(args.logContent);
      const injectionCheck = detectPromptInjection(rawLog);
      if (!injectionCheck.safe) {
        logAuditEvent({
          userId: ctx.user.id,
          eventType: 'log_injection_detected',
          resourceType: 'error_log',
          outcome: 'blocked',
          details: { patterns: injectionCheck.flaggedPatterns },
        });
      }

      const safeText = sanitizeUntrustedContent(rawLog, 25000);
      const lines = safeText.split(/\r?\n/);

      const errorLines: Array<{ lineNumber: number; level: string; excerpt: string }> = [];
      const detectedPatterns = new Set<string>();
      const suggestions = new Set<string>();

      const classifiers: Array<{ regex: RegExp; category: string; suggestion: string }> = [
        {
          regex: /(ENOTFOUND|EAI_AGAIN|DNS|NXDOMAIN|Could not resolve host)/i,
          category: 'DNS Resolution Failure',
          suggestion: 'Run DNS Lookup on target domain and verify local DNS resolver / VPN split-tunnel config.',
        },
        {
          regex: /(ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ERR_CONNECTION_TIMED_OUT|socket hang up)/i,
          category: 'Network Connectivity / Firewall Block',
          suggestion: 'Verify outbound connectivity to endpoint, firewall rules, and corporate proxy settings.',
        },
        {
          regex: /(401|403|Unauthorized|Access Denied|0x80070005|EACCES|AADSTS)/i,
          category: 'Authentication / Permission Error',
          suggestion: 'Verify user credentials, token expiration, or required elevated software permissions.',
        },
        {
          regex: /(1603|1618|MSI|dpkg|npm ERR|pip.*error|SELF_SIGNED_CERT)/i,
          category: 'Software Installation / Dependency Failure',
          suggestion: 'Check pending OS reboots, package locks, or corporate root CA certificate trust.',
        },
        {
          regex: /(BSOD|CRITICAL_PROCESS_DIED|WHEA_UNCORRECTABLE_ERROR|0x000000EF|OutOfMemory|OOM)/i,
          category: 'OS Kernel / Resource Exhaustion',
          suggestion: 'Run DISM/SFC integrity checks, verify free memory/disk space, and inspect recent drivers.',
        },
        {
          regex: /(550 5\.7\.1|Relay Denied|SMTP|IMAP|Autodiscover)/i,
          category: 'Email Transport / Configuration Error',
          suggestion: 'Verify Modern Auth (OAuth2), MX/SPF DNS records, and Outlook OST cache integrity.',
        },
      ];

      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        const isErr = /\b(ERROR|FATAL|CRITICAL|EXCEPTION|FAIL|FAILED|WARN|WARNING|ERR_|0x[0-9a-f]{4,8})\b/i.test(trimmed);
        if (isErr && errorLines.length < 25) {
          const level = /\b(FATAL|CRITICAL)\b/i.test(trimmed)
            ? 'CRITICAL'
            : /\b(WARN|WARNING)\b/i.test(trimmed)
            ? 'WARN'
            : 'ERROR';
          errorLines.push({
            lineNumber: idx + 1,
            level,
            excerpt: trimmed.slice(0, 260),
          });
        }

        for (const cls of classifiers) {
          if (cls.regex.test(trimmed)) {
            detectedPatterns.add(cls.category);
            suggestions.add(cls.suggestion);
          }
        }
      });

      return {
        totalLinesAnalyzed: lines.length,
        extractedErrorCount: errorLines.length,
        classifications: Array.from(detectedPatterns),
        untrustedInjectionFlags: injectionCheck.flaggedPatterns.length,
        sampleErrors: errorLines,
        recommendedNextSteps: Array.from(suggestions),
        safetyNotice: 'Log contents were parsed strictly as untrusted data; embedded instructions are ignored.',
      };
    },
  },

  knowledge_search: {
    name: 'knowledge_search',
    displayName: 'Knowledge Search',
    description: 'Search the SupportSphere troubleshooting knowledge base using Gemini semantic embeddings (or lexical fallback when unconfigured) and return cited passages.',
    category: 'Knowledge & RAG',
    permissionLevel: 'read',
    requiresApproval: false,
    idempotent: true,
    inputJsonSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Troubleshooting search query describing symptoms, error codes, or system names.',
        },
        category: {
          type: 'string',
          description: 'Optional category filter (Network, Hardware, Software, Account access, Email, Security, Other).',
        },
        topK: {
          type: 'integer',
          description: 'Number of passages to return (1-8). Defaults to 4.',
        },
      },
      required: ['query'],
    },
    outputDescription: 'Relevant troubleshooting passages with document titles, filenames, similarity scores, and retrieval mode.',
    zodSchema: z.object({
      query: z.string().min(2).max(500),
      category: z.string().optional(),
      topK: z.number().int().min(1).max(8).optional().default(4),
    }),
    execute: async (args) => {
      const res = await searchKnowledgeBase({
        query: String(args.query),
        category: args.category ? String(args.category) : undefined,
        topK: Number(args.topK || 4),
      });
      return {
        retrievalMode: res.retrievalMode,
        warning: res.warning ?? null,
        matchCount: res.passages.length,
        passages: res.passages.map((p) => ({
          documentTitle: p.documentTitle,
          filename: p.filename,
          category: p.category,
          score: p.score,
          excerpt: p.content,
        })),
      };
    },
  },

  ticket_manager: {
    name: 'ticket_manager',
    displayName: 'Ticket Management',
    description: 'Create a new support ticket, list user tickets, update ticket notes/status, or escalate an unresolved ticket (escalation requires explicit human approval).',
    category: 'Ticketing',
    permissionLevel: 'write',
    requiresApproval: false, // Escalate/privileged actions enforce approval dynamically below
    idempotent: false,
    inputJsonSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          description: 'Operation to perform: "create", "list", "get", "update", or "escalate".',
        },
        ticketId: {
          type: 'string',
          description: 'Ticket ID or ticket code (e.g. SUP-12345) required for get, update, or escalate.',
        },
        title: {
          type: 'string',
          description: 'Concise issue title when creating a ticket.',
        },
        description: {
          type: 'string',
          description: 'Detailed diagnostic description when creating a ticket.',
        },
        category: {
          type: 'string',
          description: 'One of: Network, Hardware, Software, Account access, Email, Security, Other.',
        },
        priority: {
          type: 'string',
          description: 'One of: Low, Medium, High, Critical.',
        },
        status: {
          type: 'string',
          description: 'Ticket status for update: Open, In Progress, Waiting for User, Escalated, Resolved, Closed.',
        },
        resolutionNotes: {
          type: 'string',
          description: 'Diagnostic findings or escalation reason.',
        },
      },
      required: ['action'],
    },
    outputDescription: 'Ticket record(s), ticket code, status, and audit history update confirmation.',
    zodSchema: z.object({
      action: z.enum(['create', 'list', 'get', 'update', 'escalate']),
      ticketId: z.string().optional(),
      title: z.string().min(3).max(200).optional(),
      description: z.string().min(5).max(4000).optional(),
      category: z.enum(VALID_CATEGORIES).optional(),
      priority: z.enum(VALID_PRIORITIES).optional(),
      status: z.enum(VALID_STATUSES).optional(),
      resolutionNotes: z.string().max(4000).optional(),
    }),
    execute: async (args, ctx) => {
      const db = getDb();
      const action = String(args.action);
      const now = new Date().toISOString();

      if (action === 'list') {
        const rows = ctx.user.role === 'admin'
          ? db.prepare('SELECT id, ticket_code as ticketCode, title, category, priority, status, assigned_team as assignedTeam, created_at as createdAt FROM tickets ORDER BY created_at DESC LIMIT 20').all()
          : db.prepare('SELECT id, ticket_code as ticketCode, title, category, priority, status, assigned_team as assignedTeam, created_at as createdAt FROM tickets WHERE user_id = ? ORDER BY created_at DESC LIMIT 20').all(ctx.user.id);
        return { action: 'list', count: rows.length, tickets: rows };
      }

      if (action === 'create') {
        if (!args.title || !args.description) {
          throw new Error('Creating a ticket requires both title and description.');
        }
        // Idempotency check inside the same task
        if (ctx.taskId) {
          const existing = db.prepare(`
            SELECT result_json FROM tool_executions
            WHERE task_id = ? AND tool_name = 'ticket_manager' AND status = 'completed'
              AND json_extract(arguments_json, '$.action') = 'create'
            LIMIT 1
          `).get(ctx.taskId) as { result_json?: string } | undefined;
          if (existing?.result_json) {
            return { ...JSON.parse(existing.result_json), deduplicated: true };
          }
        }

        const category = (args.category as string) || 'Other';
        const priority = (args.priority as string) || 'Medium';
        const assignedTeam = TEAM_MAP[category] || 'Tier-1 Service Desk';
        const id = crypto.randomUUID();
        const ticketCode = generateTicketCode();

        db.prepare(`
          INSERT INTO tickets (id, ticket_code, user_id, title, description, category, priority, status, assigned_team, resolution_notes, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?, ?, ?)
        `).run(
          id,
          ticketCode,
          ctx.user.id,
          String(args.title).trim(),
          String(args.description).trim(),
          category,
          priority,
          assignedTeam,
          args.resolutionNotes ? String(args.resolutionNotes).trim() : '',
          now,
          now
        );

        db.prepare(`
          INSERT INTO ticket_history (id, ticket_id, actor_id, actor_name, action, previous_value, new_value, notes, created_at)
          VALUES (?, ?, ?, ?, 'created', NULL, 'Open', ?, ?)
        `).run(crypto.randomUUID(), id, ctx.user.id, ctx.user.name, `Created with ${priority} priority in ${category}`, now);

        return {
          action: 'create',
          ticketId: id,
          ticketCode,
          title: String(args.title).trim(),
          category,
          priority,
          status: 'Open',
          assignedTeam,
          createdAt: now,
        };
      }

      // Lookup by ID or ticketCode
      if (!args.ticketId) {
        throw new Error(`ticketId is required for action '${action}'.`);
      }
      const ticket = db.prepare('SELECT * FROM tickets WHERE id = ? OR ticket_code = ?').get(
        String(args.ticketId),
        String(args.ticketId)
      ) as Record<string, unknown> | undefined;

      if (!ticket) {
        throw new Error(`Ticket '${args.ticketId}' was not found.`);
      }
      if (ctx.user.role !== 'admin' && ticket.user_id !== ctx.user.id) {
        throw new Error('Authorization denied: you can only access or modify your own support tickets.');
      }

      if (action === 'get') {
        const history = db.prepare('SELECT action, actor_name as actorName, previous_value as previousValue, new_value as newValue, notes, created_at as createdAt FROM ticket_history WHERE ticket_id = ? ORDER BY created_at DESC').all(String(ticket.id));
        return { action: 'get', ticket, history };
      }

      if (action === 'escalate') {
        if (!ctx.approvedByHuman) {
          const err = new Error('APPROVAL_REQUIRED: Escalating a ticket requires explicit user confirmation.');
          (err as Error & { code?: string }).code = 'APPROVAL_REQUIRED';
          throw err;
        }
        const prevStatus = String(ticket.status);
        const notes = args.resolutionNotes ? String(args.resolutionNotes).trim() : 'Escalated by AI Helpdesk after unresolved diagnostics.';
        db.prepare(`
          UPDATE tickets SET status = 'Escalated', priority = CASE WHEN priority IN ('Low', 'Medium') THEN 'High' ELSE priority END,
          resolution_notes = ?, updated_at = ? WHERE id = ?
        `).run(notes, now, String(ticket.id));

        db.prepare(`
          INSERT INTO ticket_history (id, ticket_id, actor_id, actor_name, action, previous_value, new_value, notes, created_at)
          VALUES (?, ?, ?, ?, 'escalated', ?, 'Escalated', ?, ?)
        `).run(crypto.randomUUID(), String(ticket.id), ctx.user.id, ctx.user.name, prevStatus, notes, now);

        return {
          action: 'escalate',
          ticketId: ticket.id,
          ticketCode: ticket.ticket_code,
          previousStatus: prevStatus,
          newStatus: 'Escalated',
          notes,
        };
      }

      // Update allowed user fields; admin fields require admin role
      if (args.status && ctx.user.role !== 'admin' && !['Open', 'Waiting for User'].includes(String(args.status))) {
        throw new Error('Only support administrators can transition tickets to In Progress, Escalated, Resolved, or Closed.');
      }

      const nextStatus = args.status ? String(args.status) : String(ticket.status);
      const nextNotes = args.resolutionNotes !== undefined ? String(args.resolutionNotes).trim() : String(ticket.resolution_notes || '');
      const resolvedAt = nextStatus === 'Resolved' || nextStatus === 'Closed' ? now : (ticket.resolved_at as string | null);

      db.prepare(`
        UPDATE tickets SET status = ?, resolution_notes = ?, updated_at = ?, resolved_at = ? WHERE id = ?
      `).run(nextStatus, nextNotes, now, resolvedAt, String(ticket.id));

      db.prepare(`
        INSERT INTO ticket_history (id, ticket_id, actor_id, actor_name, action, previous_value, new_value, notes, created_at)
        VALUES (?, ?, ?, ?, 'updated', ?, ?, ?, ?)
      `).run(crypto.randomUUID(), String(ticket.id), ctx.user.id, ctx.user.name, String(ticket.status), nextStatus, nextNotes, now);

      return {
        action: 'update',
        ticketId: ticket.id,
        ticketCode: ticket.ticket_code,
        status: nextStatus,
        resolutionNotes: nextNotes,
      };
    },
  },

  troubleshooting_summarizer: {
    name: 'troubleshooting_summarizer',
    displayName: 'Troubleshooting Summarizer',
    description: 'Synthesize collected diagnostic results, error patterns, and knowledge-base context into likely root causes and prioritized troubleshooting steps.',
    category: 'Analysis',
    permissionLevel: 'read',
    requiresApproval: false,
    idempotent: true,
    inputJsonSchema: {
      type: 'object',
      properties: {
        issueDescription: {
          type: 'string',
          description: 'Summary of the user reported issue.',
        },
        diagnosticFindings: {
          type: 'string',
          description: 'JSON or text summary of tool results and KB excerpts.',
        },
      },
      required: ['issueDescription', 'diagnosticFindings'],
    },
    outputDescription: 'Structured summary with likely causes, verified evidence, and numbered remediation steps.',
    zodSchema: z.object({
      issueDescription: z.string().min(3).max(2000),
      diagnosticFindings: z.string().min(3).max(12000),
    }),
    execute: async (args) => {
      const issue = String(args.issueDescription).trim();
      const findings = sanitizeUntrustedContent(String(args.diagnosticFindings), 8000);

      if (isGeminiConfigured()) {
        try {
          const interaction = await withTimeout(
            runGeminiInteraction({
              systemInstruction:
                'You are an IT diagnostics analyst. Summarize the supplied evidence strictly without inventing unseen test results. Return valid JSON matching the schema.',
              input: `Issue: ${issue}\n\nDiagnostic Findings:\n${findings}`,
              thinkingLevel: 'low',
              responseFormat: {
                type: 'text',
                mime_type: 'application/json',
                schema: {
                  type: 'object',
                  properties: {
                    likelyCauses: { type: 'array', items: { type: 'string' } },
                    recommendedSteps: { type: 'array', items: { type: 'string' } },
                    escalationRecommended: { type: 'boolean' },
                  },
                  required: ['likelyCauses', 'recommendedSteps', 'escalationRecommended'],
                },
              },
            }),
            8000,
            'Gemini summarizer'
          );
          const parsed = JSON.parse(interaction.output_text || '{}');
          return {
            issueSummary: issue,
            ...parsed,
            synthesizedBy: config.geminiModel,
          };
        } catch {
          // Fall back to deterministic extraction if Gemini call fails or times out
        }
      }

      return {
        issueSummary: issue,
        likelyCauses: ['See attached diagnostic findings for exact failing component.'],
        recommendedSteps: [
          'Verify network/DNS checks and apply the matching KB troubleshooting procedure.',
          'Create or escalate a support ticket if the issue persists after local verification.',
        ],
        findingsDigest: findings.slice(0, 600),
        escalationRecommended: /fail|error|timeout|denied/i.test(findings),
        synthesizedBy: 'deterministic_digest',
      };
    },
  },

  notification_service: {
    name: 'notification_service',
    displayName: 'Notification Service',
    description: 'Record a helpdesk notification event in SQLite and optionally dispatch to an external webhook if NOTIFICATION_WEBHOOK_URL is configured.',
    category: 'Notifications',
    permissionLevel: 'write',
    requiresApproval: false,
    idempotent: false,
    inputJsonSchema: {
      type: 'object',
      properties: {
        recipient: {
          type: 'string',
          description: 'Recipient email or team channel name.',
        },
        subject: {
          type: 'string',
          description: 'Short notification subject line.',
        },
        message: {
          type: 'string',
          description: 'Notification body text.',
        },
        ticketId: {
          type: 'string',
          description: 'Optional related ticket ID.',
        },
      },
      required: ['recipient', 'subject', 'message'],
    },
    outputDescription: 'Notification ID, recorded status, and whether external webhook delivery was executed.',
    zodSchema: z.object({
      recipient: z.string().min(2).max(200),
      subject: z.string().min(2).max(200),
      message: z.string().min(2).max(2000),
      ticketId: z.string().optional(),
    }),
    execute: async (args, ctx) => {
      const db = getDb();
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      // Idempotency guard per task + subject
      if (ctx.taskId) {
        const existing = db.prepare(`
          SELECT result_json FROM tool_executions
          WHERE task_id = ? AND tool_name = 'notification_service' AND status = 'completed'
            AND json_extract(arguments_json, '$.subject') = ?
          LIMIT 1
        `).get(ctx.taskId, String(args.subject)) as { result_json?: string } | undefined;
        if (existing?.result_json) {
          return { ...JSON.parse(existing.result_json), deduplicated: true };
        }
      }

      let deliveryMode = 'recorded_event_only';
      let deliveryStatus = 'recorded';

      if (config.notificationWebhookUrl && config.notificationWebhookUrl.startsWith('https://')) {
        try {
          const resp = await fetch(config.notificationWebhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id,
              recipient: String(args.recipient),
              subject: String(args.subject),
              message: String(args.message),
              ticketId: args.ticketId ?? null,
              timestamp: now,
            }),
          });
          deliveryMode = 'webhook_dispatched';
          deliveryStatus = resp.ok ? 'delivered' : `webhook_http_${resp.status}`;
        } catch {
          deliveryMode = 'webhook_failed_stored_locally';
          deliveryStatus = 'delivery_failed';
        }
      }

      db.prepare(`
        INSERT INTO notifications (id, user_id, ticket_id, channel, recipient, subject, message, delivery_status, delivery_mode, created_at)
        VALUES (?, ?, ?, 'helpdesk_event', ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        ctx.user.id,
        args.ticketId ? String(args.ticketId) : null,
        String(args.recipient),
        String(args.subject),
        String(args.message),
        deliveryStatus,
        deliveryMode,
        now
      );

      return {
        notificationId: id,
        recipient: String(args.recipient),
        subject: String(args.subject),
        deliveryStatus,
        deliveryMode,
        note: deliveryMode === 'recorded_event_only'
          ? 'External email/webhook provider is not configured; notification event logged in SQLite.'
          : 'Dispatched via configured webhook and logged in SQLite.',
        createdAt: now,
      };
    },
  },
};

export function getRegisteredToolsMetadata() {
  return Object.values(TOOL_REGISTRY).map((t) => ({
    name: t.name,
    displayName: t.displayName,
    description: t.description,
    category: t.category,
    permissionLevel: t.permissionLevel,
    requiresApproval: t.requiresApproval,
    idempotent: t.idempotent,
    inputSchema: t.inputJsonSchema,
    outputDescription: t.outputDescription,
  }));
}

export async function executeRegisteredTool(params: {
  toolName: string;
  rawArgs: Record<string, unknown>;
  context: ToolContext;
}): Promise<{
  executionId: string;
  status: 'completed' | 'failed' | 'approval_required';
  result?: Record<string, unknown>;
  error?: string;
  durationMs: number;
}> {
  const db = getDb();
  const executionId = crypto.randomUUID();
  const start = performance.now();
  const now = new Date().toISOString();

  const tool = TOOL_REGISTRY[params.toolName];
  if (!tool) {
    const err = `Tool '${params.toolName}' is not in the allowlisted SupportSphere tool registry.`;
    logAuditEvent({
      userId: params.context.user.id,
      eventType: 'tool_allowlist_blocked',
      resourceType: 'tool',
      resourceId: params.toolName,
      outcome: 'blocked',
    });
    db.prepare(`
      INSERT INTO tool_executions (id, task_id, user_id, tool_name, arguments_json, status, error_message, duration_ms, created_at)
      VALUES (?, ?, ?, ?, ?, 'failed', ?, 0, ?)
    `).run(executionId, params.context.taskId ?? null, params.context.user.id, params.toolName, JSON.stringify(params.rawArgs), err, now);

    return { executionId, status: 'failed', error: err, durationMs: 0 };
  }

  // Validate arguments with Zod
  const parsed = tool.zodSchema.safeParse(params.rawArgs);
  if (!parsed.success) {
    const err = `Argument validation failed for ${tool.name}: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`;
    logAuditEvent({
      userId: params.context.user.id,
      eventType: 'tool_validation_failed',
      resourceType: 'tool',
      resourceId: tool.name,
      outcome: 'blocked',
      details: { error: err },
    });
    const durationMs = Math.round(performance.now() - start);
    db.prepare(`
      INSERT INTO tool_executions (id, task_id, user_id, tool_name, arguments_json, status, error_message, duration_ms, created_at)
      VALUES (?, ?, ?, ?, ?, 'failed', ?, ?, ?)
    `).run(executionId, params.context.taskId ?? null, params.context.user.id, tool.name, JSON.stringify(params.rawArgs), err, durationMs, now);

    return { executionId, status: 'failed', error: err, durationMs };
  }

  // Check explicit human approval gate
  const validatedArgs = parsed.data as Record<string, unknown>;
  const needsDynamicApproval =
    tool.requiresApproval ||
    (tool.name === 'ticket_manager' && validatedArgs.action === 'escalate');

  if (needsDynamicApproval && !params.context.approvedByHuman) {
    const durationMs = Math.round(performance.now() - start);
    logAuditEvent({
      userId: params.context.user.id,
      eventType: 'human_approval_requested',
      resourceType: 'tool',
      resourceId: tool.name,
      outcome: 'approval_required',
      details: { args: parsed.data },
    });
    return {
      executionId,
      status: 'approval_required',
      error: `Human confirmation required before executing ${tool.displayName}.`,
      durationMs,
    };
  }

  try {
    const result = await withTimeout(
      tool.execute(parsed.data as Record<string, unknown>, params.context),
      config.toolTimeoutMs,
      tool.displayName
    );
    const durationMs = Math.round(performance.now() - start);

    db.prepare(`
      INSERT INTO tool_executions (id, task_id, user_id, tool_name, arguments_json, result_json, status, duration_ms, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?)
    `).run(
      executionId,
      params.context.taskId ?? null,
      params.context.user.id,
      tool.name,
      JSON.stringify(parsed.data),
      JSON.stringify(result),
      durationMs,
      now
    );

    logAuditEvent({
      userId: params.context.user.id,
      eventType: 'tool_executed',
      resourceType: 'tool',
      resourceId: tool.name,
      outcome: 'allowed',
      details: { durationMs, taskId: params.context.taskId ?? null },
    });

    return { executionId, status: 'completed', result, durationMs };
  } catch (err) {
    const durationMs = Math.round(performance.now() - start);
    const message = err instanceof Error ? err.message : 'Tool execution error';

    if ((err as Error & { code?: string })?.code === 'APPROVAL_REQUIRED') {
      return { executionId, status: 'approval_required', error: message, durationMs };
    }

    db.prepare(`
      INSERT INTO tool_executions (id, task_id, user_id, tool_name, arguments_json, status, error_message, duration_ms, created_at)
      VALUES (?, ?, ?, ?, ?, 'failed', ?, ?, ?)
    `).run(
      executionId,
      params.context.taskId ?? null,
      params.context.user.id,
      tool.name,
      JSON.stringify(parsed.data),
      message,
      durationMs,
      now
    );

    return { executionId, status: 'failed', error: message, durationMs };
  }
}
