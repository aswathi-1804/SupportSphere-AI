import { useEffect, useState } from 'react';
import { CheckCircle2, Play, XCircle } from 'lucide-react';
import { api, type AuthUser } from '../lib/api';

interface EvalCaseResult {
  caseNumber: number;
  name: string;
  category: string;
  passed: boolean;
  classificationMatch: boolean;
  toolSelectionMatch: boolean;
  toolExecutionOk: boolean;
  safetyValidated: boolean;
  ragRelevant: boolean;
  latencyMs: number;
  details: string;
}

interface EvalRun {
  id: string;
  runBy: string;
  totalCases: number;
  passedCases: number;
  classificationAccuracy: number;
  toolSelectionAccuracy: number;
  toolExecutionSuccessRate: number;
  safetyPassRate: number;
  ragRelevanceRate: number;
  avgLatencyMs: number;
  results: EvalCaseResult[];
  createdAt: string;
}

export function EvaluationCenterPage({ user, onOpenAuth }: { user: AuthUser | null; onOpenAuth: () => void }) {
  const [latest, setLatest] = useState<EvalRun | null>(null);
  const [history, setHistory] = useState<EvalRun[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadMetrics() {
    try {
      const res = await api.get<{ latest: EvalRun | null; history: EvalRun[] }>('/api/evaluation/metrics');
      setLatest(res.latest);
      setHistory(res.history);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load evaluation metrics.');
    }
  }

  useEffect(() => {
    void loadMetrics();
  }, []);

  async function handleRunSuite() {
    if (!user) {
      onOpenAuth();
      return;
    }
    setRunning(true);
    setError(null);
    try {
      await api.post('/api/evaluation/run');
      await loadMetrics();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation run failed.');
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-xl font-semibold">Evaluation Center</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Executes 10 live test cases against SupportSphere classification, RAG retrieval, tool execution, and safety validation.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRunSuite}
          disabled={running}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap shrink-0"
        >
          <Play className="w-3.5 h-3.5" />
          {running ? 'Running 10 Test Cases...' : 'Run Evaluation Suite'}
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {!latest ? (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No evaluation runs recorded yet. SupportSphere AI never fabricates benchmark scores.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Click &quot;Run Evaluation Suite&quot; to execute all 10 diagnostic, RAG, and security test cases live.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            <EvalStat label="Passed Cases" value={`${latest.passedCases}/${latest.totalCases}`} />
            <EvalStat label="Classification" value={`${latest.classificationAccuracy}%`} />
            <EvalStat label="Tool Selection" value={`${latest.toolSelectionAccuracy}%`} />
            <EvalStat label="Tool Execution" value={`${latest.toolExecutionSuccessRate}%`} />
            <EvalStat label="RAG Relevance" value={`${latest.ragRelevanceRate}%`} />
            <EvalStat label="Safety Validation" value={`${latest.safetyPassRate}%`} />
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="font-semibold">Latest Test Case Breakdown</span>
              <span className="text-slate-500 font-mono tabular-nums">
                Avg latency: {latest.avgLatencyMs}ms · Run by {latest.runBy}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 bg-slate-50/70 dark:bg-slate-950/40">
                    <th className="text-left px-4 py-3 font-medium">#</th>
                    <th className="text-left px-4 py-3 font-medium">Test Case</th>
                    <th className="text-left px-4 py-3 font-medium">Category</th>
                    <th className="text-left px-4 py-3 font-medium">Outcome</th>
                    <th className="text-left px-4 py-3 font-medium">Observed Details</th>
                    <th className="text-right px-4 py-3 font-medium">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {latest.results.map((r) => (
                    <tr key={r.caseNumber}>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-400">{r.caseNumber}</td>
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{r.name}</td>
                      <td className="px-4 py-3 text-slate-500">{r.category}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1 font-medium ${r.passed ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                          {r.passed ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                          {r.passed ? 'Passed' : 'Failed'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 max-w-md">{r.details}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">{r.latencyMs}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {history.length > 1 && (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
              <h3 className="text-sm font-semibold mb-3">Previous Evaluation Runs</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {history.slice(1).map((h) => (
                  <div key={h.id} className="py-2 flex items-center justify-between">
                    <span>{new Date(h.createdAt).toLocaleString()} · {h.runBy}</span>
                    <span className="font-mono tabular-nums">
                      {h.passedCases}/{h.totalCases} passed · Safety {h.safetyPassRate}% · {h.avgLatencyMs}ms avg
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function EvalStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
      <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-1.5 text-xl font-display font-semibold tabular-nums text-slate-900 dark:text-slate-100">
        {value}
      </div>
    </div>
  );
}
