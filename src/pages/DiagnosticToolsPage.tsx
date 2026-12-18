import { useEffect, useState } from 'react';
import { Play, ShieldAlert, Wrench } from 'lucide-react';
import { api, type AuthUser } from '../lib/api';

interface RegisteredToolMeta {
  name: string;
  displayName: string;
  description: string;
  category: string;
  permissionLevel: string;
  requiresApproval: boolean;
  idempotent: boolean;
  inputSchema: Record<string, unknown>;
  outputDescription: string;
}

interface ToolExecutionRow {
  id: string;
  toolName: string;
  argumentsJson: string;
  resultJson: string | null;
  status: string;
  errorMessage: string | null;
  durationMs: number;
  createdAt: string;
}

const DEFAULT_ARGS_MAP: Record<string, Record<string, unknown>> = {
  network_connectivity_checker: { host: 'cloudflare.com', port: 443 },
  dns_lookup: { domain: 'google.com', recordType: 'A' },
  system_info: { scope: 'both' },
  error_log_analyzer: { logContent: '2026-12-18 ERROR ETIMEDOUT connecting to outlook.office365.com:443\nWARN DNS retry 2' },
  knowledge_search: { query: 'Wi-Fi connected cannot access websites', topK: 3 },
  ticket_manager: { action: 'list' },
  troubleshooting_summarizer: {
    issueDescription: 'Laptop on Wi-Fi unable to load HTTPS websites',
    diagnosticFindings: 'DNS resolved google.com; outbound 443 probe succeeded.',
  },
  notification_service: {
    recipient: 'helpdesk-alerts@company.com',
    subject: 'Diagnostic verification test',
    message: 'Routine diagnostic check completed.',
  },
};

export function DiagnosticToolsPage({ user, onOpenAuth }: { user: AuthUser | null; onOpenAuth: () => void }) {
  const [tools, setTools] = useState<RegisteredToolMeta[]>([]);
  const [history, setHistory] = useState<ToolExecutionRow[]>([]);
  const [selectedTool, setSelectedTool] = useState<RegisteredToolMeta | null>(null);
  const [argsText, setArgsText] = useState('');
  const [approvedByHuman, setApprovedByHuman] = useState(false);
  const [running, setRunning] = useState(false);
  const [lastOutput, setLastOutput] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadTools() {
    const res = await api.get<{ tools: RegisteredToolMeta[]; history: ToolExecutionRow[] }>('/api/tools');
    setTools(res.tools);
    setHistory(res.history || []);
    if (!selectedTool && res.tools.length > 0) {
      const first = res.tools[0];
      setSelectedTool(first);
      setArgsText(JSON.stringify(DEFAULT_ARGS_MAP[first.name] || {}, null, 2));
    }
  }

  useEffect(() => {
    void loadTools();
  }, [user?.id]);

  function handleSelectTool(tool: RegisteredToolMeta) {
    setSelectedTool(tool);
    setArgsText(JSON.stringify(DEFAULT_ARGS_MAP[tool.name] || {}, null, 2));
    setApprovedByHuman(false);
    setLastOutput(null);
    setError(null);
  }

  async function handleRunTool(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!selectedTool) return;

    setRunning(true);
    setError(null);
    setLastOutput(null);

    try {
      const parsedArgs = JSON.parse(argsText || '{}');
      const res = await api.post<Record<string, unknown>>(`/api/tools/${selectedTool.name}/execute`, {
        arguments: parsedArgs,
        approvedByHuman,
        clientDeviceInfo: {
          userAgent: navigator.userAgent,
          platform: navigator.platform,
          language: navigator.language,
          onLine: navigator.onLine,
        },
      });
      setLastOutput(res);
      await loadTools();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tool execution failed.');
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Registered Tools List */}
        <section className="lg:col-span-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
          <div className="px-1 pb-2 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-sm font-semibold">Registered Tool Registry ({tools.length})</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Select a tool to inspect schemas and execute real diagnostics.</p>
          </div>
          <div className="space-y-1.5">
            {tools.map((tool) => {
              const active = selectedTool?.name === tool.name;
              return (
                <button
                  key={tool.name}
                  type="button"
                  onClick={() => handleSelectTool(tool)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors ${
                    active
                      ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{tool.displayName}</span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{tool.permissionLevel}</span>
                  </div>
                  <div className="font-mono text-[11px] text-blue-600 dark:text-blue-400 mt-0.5">{tool.name}</div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">{tool.description}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Interactive Runner + Schema */}
        <section className="lg:col-span-7 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          {selectedTool ? (
            <>
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-blue-500" />
                    <h3 className="text-base font-semibold">{selectedTool.displayName}</h3>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{selectedTool.description}</p>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                    Category: {selectedTool.category} · Permission: {selectedTool.permissionLevel} ·{' '}
                    {selectedTool.idempotent ? 'Idempotent' : 'Non-idempotent (deduplicated per task)'}
                  </div>
                </div>
              </div>

              <form onSubmit={handleRunTool} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Tool Arguments (JSON validated via Zod)</label>
                  <textarea
                    rows={6}
                    value={argsText}
                    onChange={(e) => setArgsText(e.target.value)}
                    className="w-full p-3 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={approvedByHuman}
                    onChange={(e) => setApprovedByHuman(e.target.checked)}
                  />
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                  <span>Explicitly approve sensitive operations (e.g. ticket escalation)</span>
                </label>

                <button
                  type="submit"
                  disabled={running}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium"
                >
                  <Play className="w-3.5 h-3.5" />
                  {running ? 'Executing...' : 'Execute Real Diagnostic Tool'}
                </button>
              </form>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              {lastOutput && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold">Live Execution Output</div>
                  <pre className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs overflow-x-auto max-h-64">
                    {JSON.stringify(lastOutput, null, 2)}
                  </pre>
                </div>
              )}

              <details className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <summary className="cursor-pointer text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
                  View Input & Output Contract
                </summary>
                <div className="mt-2 space-y-2 text-xs">
                  <p className="text-slate-600 dark:text-slate-300">Output: {selectedTool.outputDescription}</p>
                  <pre className="p-2.5 rounded bg-slate-50 dark:bg-slate-950 font-mono text-[11px] overflow-x-auto">
                    {JSON.stringify(selectedTool.inputSchema, null, 2)}
                  </pre>
                </div>
              </details>
            </>
          ) : null}
        </section>
      </div>

      {/* Execution History */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
        <h3 className="text-sm font-semibold mb-3">Recent Tool Execution History</h3>
        {!user ? (
          <p className="text-xs text-slate-500">Sign in to inspect recorded tool execution history.</p>
        ) : history.length === 0 ? (
          <p className="text-xs text-slate-500">No tool executions recorded yet. Run any diagnostic tool above.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="text-left py-2 font-medium">Tool</th>
                  <th className="text-left py-2 font-medium">Arguments</th>
                  <th className="text-left py-2 font-medium">Status</th>
                  <th className="text-right py-2 font-medium">Duration</th>
                  <th className="text-right py-2 font-medium">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {history.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 font-mono text-slate-900 dark:text-slate-100">{row.toolName}</td>
                    <td className="py-2.5 font-mono text-slate-500 max-w-xs truncate">{row.argumentsJson}</td>
                    <td className={`py-2.5 font-medium ${row.status === 'completed' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                      {row.status}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{row.durationMs}ms</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-500">
                      {new Date(row.createdAt).toLocaleTimeString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
