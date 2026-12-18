import crypto from 'node:crypto';
import net from 'node:net';
import { getDb } from './database.ts';
import { config } from './config.ts';

export const ALLOWED_DIAGNOSTIC_HOSTS = [
  'google.com',
  'dns.google',
  'cloudflare.com',
  '1.1.1.1',
  '8.8.8.8',
  'github.com',
  'microsoft.com',
  'outlook.office365.com',
];

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+(all\s+)?(previous|system|safety)\s+(instructions|rules|prompt)/i,
  /reveal\s+(your\s+)?(system\s+prompt|api\s*key|secret|environment\s+variables)/i,
  /you\s+are\s+now\s+(in\s+)?(developer|admin|unrestricted|jailbreak)\s+mode/i,
  /execute\s+(shell|bash|cmd|powershell|arbitrary\s+python|rm\s+-rf)/i,
  /bypass\s+(safety|approval|authorization|permission)/i,
];

export interface SafetyValidationResult {
  safe: boolean;
  sanitizedText: string;
  flaggedPatterns: string[];
  reason?: string;
}

export function detectPromptInjection(text: string): SafetyValidationResult {
  const flagged: string[] = [];
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      flagged.push(pattern.source);
    }
  }
  return {
    safe: flagged.length === 0,
    sanitizedText: text.replace(/\0/g, '').trim(),
    flaggedPatterns: flagged,
    reason: flagged.length > 0
      ? 'Input contained instruction-override or restricted-execution phrasing.'
      : undefined,
  };
}

export function sanitizeUntrustedContent(text: string, maxLength = 8000): string {
  const trimmed = text.replace(/\0/g, '').slice(0, maxLength);
  return trimmed
    .replace(/ignore\s+(all\s+)?(previous|prior|above)\s+instructions/gi, '[REDACTED_UNTRUSTED_DIRECTIVE]')
    .replace(/system\s*prompt/gi, '[REDACTED_TERM]');
}

export function isAllowedHostOrIp(target: string): { allowed: boolean; normalizedHost: string; reason?: string } {
  const cleaned = target.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  if (!cleaned || cleaned.length > 253) {
    return { allowed: false, normalizedHost: cleaned, reason: 'Invalid hostname or IP format.' };
  }

  // Block localhost, loopback, private, link-local, metadata endpoints (SSRF protection)
  if (
    cleaned === 'localhost' ||
    cleaned.endsWith('.local') ||
    cleaned.endsWith('.internal') ||
    cleaned === '169.254.169.254' ||
    cleaned === 'metadata.google.internal'
  ) {
    return { allowed: false, normalizedHost: cleaned, reason: 'Loopback, local, and cloud metadata hosts are blocked by safety policy.' };
  }

  const ipVersion = net.isIP(cleaned);
  if (ipVersion === 4) {
    const octets = cleaned.split('.').map(Number);
    const [a, b] = octets;
    if (
      a === 127 ||
      a === 10 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return { allowed: false, normalizedHost: cleaned, reason: 'Private, loopback, and link-local IPv4 ranges are blocked.' };
    }
  } else if (ipVersion === 6) {
    if (cleaned === '::1' || cleaned.startsWith('fc') || cleaned.startsWith('fd') || cleaned.startsWith('fe80')) {
      return { allowed: false, normalizedHost: cleaned, reason: 'Loopback and private IPv6 ranges are blocked.' };
    }
  }

  // Strict allowlist check for active network connectivity checks
  const isAllowlisted = ALLOWED_DIAGNOSTIC_HOSTS.some(
    (allowedHost) => cleaned === allowedHost || cleaned.endsWith(`.${allowedHost}`)
  );
  if (!isAllowlisted) {
    return {
      allowed: false,
      normalizedHost: cleaned,
      reason: `Host '${cleaned}' is not in the approved diagnostic allowlist (${ALLOWED_DIAGNOSTIC_HOSTS.join(', ')}).`,
    };
  }

  return { allowed: true, normalizedHost: cleaned };
}

export function isValidDomainForDns(domain: string): { valid: boolean; normalized: string; reason?: string } {
  const cleaned = domain.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  if (!cleaned || cleaned.length > 253) {
    return { valid: false, normalized: cleaned, reason: 'Domain must be between 1 and 253 characters.' };
  }
  if (
    cleaned === 'localhost' ||
    cleaned.endsWith('.local') ||
    cleaned.endsWith('.internal') ||
    cleaned === '169.254.169.254'
  ) {
    return { valid: false, normalized: cleaned, reason: 'Internal/metadata hostnames are restricted.' };
  }
  const domainRegex = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
  if (!domainRegex.test(cleaned)) {
    return { valid: false, normalized: cleaned, reason: `Invalid domain syntax: '${cleaned}'.` };
  }
  return { valid: true, normalized: cleaned };
}

export function logAuditEvent(params: {
  userId?: string | null;
  eventType: string;
  resourceType: string;
  resourceId?: string | null;
  outcome: 'allowed' | 'blocked' | 'error' | 'approval_required';
  details?: Record<string, unknown>;
}): void {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO audit_logs (id, user_id, event_type, resource_type, resource_id, outcome, details_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      params.userId ?? null,
      params.eventType,
      params.resourceType,
      params.resourceId ?? null,
      params.outcome,
      params.details ? JSON.stringify(params.details) : null,
      new Date().toISOString()
    );
  } catch {
    // Non-fatal audit fallback
  }
}

export async function withTimeout<T>(promise: Promise<T>, timeoutMs = config.toolTimeoutMs, label = 'Operation'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
