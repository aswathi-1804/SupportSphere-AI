import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Lock, Server, ShieldAlert } from 'lucide-react';
import { api, type AuthUser } from '../lib/api';

interface SettingsStatus {
  geminiConfigured: boolean;
  geminiModel: string;
  embeddingModel: string;
  databaseEngine: string;
  chromaPersistDir: string;
  webhookConfigured: boolean;
  adminPasscodeConfigured: boolean;
  maxAgentIterations: number;
  maxToolCalls: number;
  toolTimeoutMs: number;
  notifications: Array<{
    id: string;
    recipient: string;
    subject: string;
    deliveryStatus: string;
    deliveryMode: string;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    eventType: string;
    resourceType: string;
    resourceId: string | null;
    outcome: string;
    createdAt: string;
  }>;
}

export function SettingsPage({
  user,
  darkMode,
  onToggleTheme,
  onOpenAuth,
}: {
  user: AuthUser | null;
  darkMode: boolean;
  onToggleTheme: () => void;
  onOpenAuth: () => void;
}) {
  const [status, setStatus] = useState<SettingsStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    void api
      .get<SettingsStatus>('/api/settings/status')
      .then(setStatus)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load settings.'));
  }, [user?.id]);

  return (
    <div className="space-y-6">
      {/* Appearance & Account */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">Workspace Appearance & Session</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {user ? `Signed in as ${user.name} (${user.role})` : 'Not signed in'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onToggleTheme}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Theme: {darkMode ? 'Dark' : 'Light'}
          </button>
          {!user && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium"
            >
              Sign In
            </button>
          )}
        </div>
      </section>

      {!user ? (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-xs text-slate-500">
          Sign in to inspect runtime integration status, notification logs, and security audit logs.
        </div>
      ) : error ? (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      ) : status ? (
        <>
          <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-blue-500" />
              <h3 className="text-sm font-semibold">Backend Configuration Status (Server Environment)</h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              API secrets are managed strictly via server environment variables (<span className="font-mono">Settings &gt; Secrets</span>) and are never exposed to the browser.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <StatusRow
                label="Gemini API Integration"
                ok={status.geminiConfigured}
                detail={status.geminiConfigured ? `Configured (${status.geminiModel})` : 'Missing GEMINI_API_KEY in server secrets'}
              />
              <StatusRow
                label="Embedding Model"
                ok={status.geminiConfigured}
                detail={status.embeddingModel}
              />
              <StatusRow
                label="SQLite Persistence"
                ok={true}
                detail={status.databaseEngine}
              />
              <StatusRow
                label="External Notification Webhook"
                ok={status.webhookConfigured}
                detail={status.webhookConfigured ? 'NOTIFICATION_WEBHOOK_URL configured' : 'Not configured (logging events to SQLite)'}
              />
              <StatusRow
                label="Execution Safety Limits"
                ok={true}
                detail={`${status.maxAgentIterations} max turns · ${status.maxToolCalls} max tools · ${status.toolTimeoutMs}ms timeout`}
              />
              <StatusRow
                label="Admin Passcode Override"
                ok={status.adminPasscodeConfigured}
                detail={status.adminPasscodeConfigured ? 'ADMIN_PASSCODE active' : 'Using DB administrator role claims'}
              />
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
              <div className="flex items-center gap-2 mb-3">
                <Bell className="w-4 h-4 text-violet-500" />
                <h3 className="text-sm font-semibold">Notification Events ({status.notifications.length})</h3>
              </div>
              {status.notifications.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No notification events recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {status.notifications.map((n) => (
                    <div key={n.id} className="py-2.5 flex items-start justify-between gap-2">
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">{n.subject}</div>
                        <div className="text-slate-500">To: {n.recipient} · {n.deliveryMode}</div>
                      </div>
                      <span className="font-mono text-slate-500 shrink-0">{n.deliveryStatus}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
              <div className="flex items-center gap-2 mb-3">
                <Lock className="w-4 h-4 text-emerald-500" />
                <h3 className="text-sm font-semibold">Security Audit Log ({status.auditLogs.length})</h3>
              </div>
              {status.auditLogs.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No audit events recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-80 overflow-y-auto">
                  {status.auditLogs.map((a) => (
                    <div key={a.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-slate-800 dark:text-slate-200">{a.eventType}</span>
                        <span className="text-slate-500"> · {a.resourceType}</span>
                      </div>
                      <span className={`font-mono ${a.outcome === 'blocked' ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {a.outcome}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}

function StatusRow({ label, ok, detail }: { label: string; ok: boolean; detail: string }) {
  return (
    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
      <div>
        <div className="font-medium text-slate-900 dark:text-slate-100">{label}</div>
        <div className="text-slate-500 dark:text-slate-400 mt-0.5">{detail}</div>
      </div>
      {ok ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
      ) : (
        <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
      )}
    </div>
  );
}
