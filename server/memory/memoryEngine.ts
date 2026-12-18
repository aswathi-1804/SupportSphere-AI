import crypto from 'node:crypto';
import { getDb } from '../database.ts';

export interface MemoryRecord {
  id: string;
  userId: string;
  memoryType: 'short_term' | 'long_term';
  category: string;
  title: string;
  content: string;
  userApproved: boolean;
  createdAt: string;
  updatedAt: string;
}

export function listUserMemories(params: {
  userId: string;
  memoryType?: string;
  query?: string;
}): MemoryRecord[] {
  const db = getDb();
  let sql = `
    SELECT id, user_id as userId, memory_type as memoryType, category, title, content,
           user_approved as userApproved, created_at as createdAt, updated_at as updatedAt
    FROM memories
    WHERE user_id = ?
  `;
  const args: unknown[] = [params.userId];

  if (params.memoryType && (params.memoryType === 'short_term' || params.memoryType === 'long_term')) {
    sql += ' AND memory_type = ?';
    args.push(params.memoryType);
  }
  if (params.query && params.query.trim()) {
    sql += ' AND (LOWER(title) LIKE ? OR LOWER(content) LIKE ? OR LOWER(category) LIKE ?)';
    const q = `%${params.query.trim().toLowerCase()}%`;
    args.push(q, q, q);
  }

  sql += ' ORDER BY updated_at DESC LIMIT 100';
  const rows = db.prepare(sql).all(...(args as never[])) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.userId),
    memoryType: r.memoryType === 'short_term' ? 'short_term' : 'long_term',
    category: String(r.category),
    title: String(r.title),
    content: String(r.content),
    userApproved: Boolean(r.userApproved),
    createdAt: String(r.createdAt),
    updatedAt: String(r.updatedAt),
  }));
}

export function createMemory(params: {
  userId: string;
  memoryType: 'short_term' | 'long_term';
  category: string;
  title: string;
  content: string;
  userApproved?: boolean;
}): MemoryRecord {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const approved = params.userApproved ?? true;

  db.prepare(`
    INSERT INTO memories (id, user_id, memory_type, category, title, content, user_approved, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.userId,
    params.memoryType,
    params.category || 'Preference',
    params.title.trim(),
    params.content.trim(),
    approved ? 1 : 0,
    now,
    now
  );

  return {
    id,
    userId: params.userId,
    memoryType: params.memoryType,
    category: params.category || 'Preference',
    title: params.title.trim(),
    content: params.content.trim(),
    userApproved: approved,
    createdAt: now,
    updatedAt: now,
  };
}

export function retrieveRelevantMemories(userId: string, queryText: string, limit = 5): MemoryRecord[] {
  const all = listUserMemories({ userId }).filter((m) => m.userApproved);
  const tokens = queryText.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  if (tokens.length === 0) return all.slice(0, limit);

  const scored = all.map((m) => {
    const hay = `${m.title} ${m.category} ${m.content}`.toLowerCase();
    let hits = 0;
    for (const tok of tokens) {
      if (hay.includes(tok)) hits += 1;
    }
    return { memory: m, score: hits };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored
    .filter((s) => s.score > 0 || s.memory.memoryType === 'long_term')
    .slice(0, limit)
    .map((s) => s.memory);
}
