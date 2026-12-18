import { useEffect, useRef, useState } from 'react';
import { Activity, RefreshCw, ShieldAlert, StopCircle } from 'lucide-react';
import { api, type AuthUser } from '../lib/api';

interface TaskListItem {
  id: string;
  userRequest: string;
  category: string;
  currentStage: string;
  status: string;
  iterationCount: number;
  toolCallCount: number;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
}

interface TaskDetail {
  task: {
    id: string;
    userRequest: string;
    category: string;
    currentStage: string;
    status: string;
    plan: string[];
    pendingApproval: { toolName: string; arguments: Record<string, unknown>; reason: string } | null;
    finalResponse: string | null;
    errorMessage: string | null;
    iterationCount: number;
    toolCallCount: number;
    createdAt: string;
    completedAt: string | null;
  };
  steps: Array<{
    id: string;
    stepOrder: number;
    stage: string;
    summary: string;
    status: string;
    detailsJson: string | null;
    durationMs: number;
    createdAt: string;
  }>;
  toolExecutions: Array<{
    id: string;
    toolName: string;
    argumentsJson: string;
    resultJson: string | null;
    status: string;
    errorMessage: string | null;
    durationMs: number;
    retries: number;
    createdAt: string;
  }>;
}

export function ExecutionMonitorPage({ user, onOpenAuth }: { user: AuthUser | null; onOpenAuth: () => void }) {
  const [tasks, setTasks] = useState<TaskListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);

  async function loadTasks() {
    if (!user) return;
    try {
      const res = await api.get<{ tasks: TaskListItem[] }>('/api/agent/tasks');
      setTasks(res.tasks);
      if (!selectedId && res.tasks.length > 0) {
        setSelectedId(res.tasks[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tasks.');
    }
  }

  async function loadDetail(id: string) {
    try {
      const res = await api.get<TaskDetail>(`/api/agent/tasks/${id}`);
      setDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load task details.');
    }
  }

  useEffect(() => {
    void loadTasks();
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!selectedId || !user) return;
    void loadDetail(selectedId);

    if (pollRef.current) window.clearInterval(pollRef.current);
    pollRef.current = window.setInterval(() => {
      void loadDetail(selectedId);
      void loadTasks();
    }, 2000);

    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [selectedId, user?.id]);

  async function handleCancel(id: string) {
    await api.post(`/api/agent/cancel/${id}`);
    await loadDetail(id);
    await loadTasks();
  }

  async function handleApprove(id: string, approved: boolean) {
    await api.post(`/api/agent/tasks/${id}/approve`, { approved });
    await loadDetail(id);
    await loadTasks();
  }

  if (!user) {
    return (
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-4">
        <h2 className="text-lg font-semibold">Sign in to inspect Execution Monitor</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          View live task states, tool arguments, execution durations, retries, and errors from SQLite.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
        >
          Sign In
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <section className="lg:col-span-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-blue-500" />
            <h2 className="text-sm font-semibold">Agent Tasks ({tasks.length})</h2>
          </div>
          <button
            type="button"
            onClick={() => void loadTasks()}
            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            title="Refresh"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {tasks.length === 0 ? (
          <p className="text-xs text-slate-400 py-6 text-center">No agent or workflow tasks recorded yet.</p>
        ) : (
          <div className="space-y-2 max-h-[640px] overflow-y-auto">
            {tasks.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                className={`w-full text-left p-3 rounded-lg border text-xs transition-colors ${
                  selectedId === t.id
                    ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{t.userRequest}</div>
                <div className="text-slate-500 dark:text-slate-400 mt-1 flex items-center justify-between">
                  <span className="font-mono">{t.id.slice(0, 8)} · {t.status}</span>
                  <span className="tabular-nums">{t.toolCallCount} tools</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="lg:col-span-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-5">
        {error && <p className="text-xs text-red-500">{error}</p>}
        {!detail ? (
          <div className="py-12 text-center text-xs text-slate-400">
            Select a task on the left to inspect its real-time execution steps and tool telemetry.
          </div>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <div className="font-mono text-xs text-blue-600 dark:text-blue-400">Task ID: {detail.task.id}</div>
                <h3 className="text-base font-semibold mt-1">{detail.task.userRequest}</h3>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Category: {detail.task.category} · Stage: {detail.task.currentStage} · Status: {detail.task.status}
                </div>
              </div>

              {detail.task.status === 'running' && (
                <button
                  type="button"
                  onClick={() => handleCancel(detail.task.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 text-xs font-medium shrink-0"
                >
                  <StopCircle className="w-3.5 h-3.5" />
                  Cancel Task
                </button>
              )}
            </div>

            {detail.task.status === 'waiting_approval' && detail.task.pendingApproval && (
              <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                  <ShieldAlert className="w-4 h-4" />
                  <span>Approval Required: {detail.task.pendingApproval.toolName}</span>
                </div>
                <p className="text-xs text-amber-700 dark:text-amber-400">{detail.task.pendingApproval.reason}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleApprove(detail.task.id, true)}
                    className="px-3 py-1.5 rounded bg-emerald-600 text-white text-xs font-medium"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApprove(detail.task.id, false)}
                    className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs"
                  >
                    Decline
                  </button>
                </div>
              </div>
            )}

            {detail.task.errorMessage && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                Error: {detail.task.errorMessage}
              </div>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-semibold">Step Timeline</h4>
              <div className="space-y-2">
                {detail.steps.map((st) => (
                  <div key={st.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-medium text-blue-600 dark:text-blue-400">
                        {st.stepOrder}. {st.stage}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {st.status} · {st.durationMs}ms
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 mt-1">{st.summary}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold">Tool Executions ({detail.toolExecutions.length})</h4>
              {detail.toolExecutions.length === 0 ? (
                <p className="text-xs text-slate-400">No tool calls recorded for this task.</p>
              ) : (
                <div className="space-y-2">
                  {detail.toolExecutions.map((ex) => (
                    <div key={ex.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold">{ex.toolName}</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {ex.status} · {ex.durationMs}ms · retries: {ex.retries}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        Args: {ex.argumentsJson}
                      </div>
                      {ex.resultJson && (
                        <pre className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[10px] overflow-x-auto max-h-40">
                          {JSON.stringify(JSON.parse(ex.resultJson), null, 2)}
                        </pre>
                      )}
                      {ex.errorMessage && <div className="text-red-600 dark:text-red-400">Error: {ex.errorMessage}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
