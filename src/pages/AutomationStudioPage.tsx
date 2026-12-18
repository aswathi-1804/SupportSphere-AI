import { useEffect, useState } from 'react';
import { CheckCircle2, Play, Plus, Workflow as WorkflowIcon } from 'lucide-react';
import { api, type AuthUser } from '../lib/api';

interface WorkflowStep {
  order: number;
  title: string;
  tool: string;
  action: string;
}

interface WorkflowDef {
  id: string;
  name: string;
  description: string;
  category: string;
  steps: WorkflowStep[];
  requiredTools: string[];
  configured: boolean;
  missingTools: string[];
  isDefault: boolean;
}

const AVAILABLE_TOOLS = [
  'knowledge_search',
  'network_connectivity_checker',
  'dns_lookup',
  'system_info',
  'error_log_analyzer',
  'ticket_manager',
  'troubleshooting_summarizer',
  'notification_service',
];

export function AutomationStudioPage({ user, onOpenAuth }: { user: AuthUser | null; onOpenAuth: () => void }) {
  const [workflows, setWorkflows] = useState<WorkflowDef[]>([]);
  const [selected, setSelected] = useState<WorkflowDef | null>(null);
  const [runInput, setRunInput] = useState('cloudflare.com');
  const [approved, setApproved] = useState(false);
  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<{ taskId: string; stepResults: Array<Record<string, unknown>> } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Builder state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCat, setNewCat] = useState('Network');
  const [newSteps, setNewSteps] = useState<WorkflowStep[]>([
    { order: 1, title: 'Search Knowledge Base', tool: 'knowledge_search', action: 'Find relevant guidance' },
    { order: 2, title: 'Summarize Diagnostics', tool: 'troubleshooting_summarizer', action: 'Produce action plan' },
  ]);

  async function loadWorkflows() {
    const res = await api.get<{ workflows: WorkflowDef[] }>('/api/workflows');
    setWorkflows(res.workflows);
    if (!selected && res.workflows.length > 0) {
      setSelected(res.workflows[0]);
    }
  }

  useEffect(() => {
    void loadWorkflows();
  }, []);

  async function handleRunWorkflow() {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!selected) return;
    setRunning(true);
    setError(null);
    setRunResult(null);
    try {
      const res = await api.post<{ taskId: string; stepResults: Array<Record<string, unknown>> }>(
        `/api/workflows/${selected.id}/run`,
        { input: runInput, approvedByHuman: approved }
      );
      setRunResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Workflow execution failed.');
    } finally {
      setRunning(false);
    }
  }

  async function handleCreateWorkflow(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    setError(null);
    try {
      await api.post('/api/workflows', {
        name: newName,
        description: newDesc,
        category: newCat,
        steps: newSteps.map((s, idx) => ({ ...s, order: idx + 1 })),
      });
      setBuilderOpen(false);
      setNewName('');
      setNewDesc('');
      await loadWorkflows();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save workflow.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">Automation Workflows</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Workflows execute sequentially and are enabled only when all required diagnostic tools are registered.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setBuilderOpen(!builderOpen)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          {builderOpen ? 'Close Builder' : 'New Workflow'}
        </button>
      </div>

      {builderOpen && (
        <form
          onSubmit={handleCreateWorkflow}
          className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <h3 className="text-sm font-semibold">Workflow Builder</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Workflow name"
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              required
              value={newCat}
              onChange={(e) => setNewCat(e.target.value)}
              placeholder="Category"
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              required
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Short description"
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium">Configured Steps</div>
            {newSteps.map((st, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={st.title}
                  onChange={(e) => {
                    const copy = [...newSteps];
                    copy[idx].title = e.target.value;
                    setNewSteps(copy);
                  }}
                  placeholder="Step title"
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <select
                  value={st.tool}
                  onChange={(e) => {
                    const copy = [...newSteps];
                    copy[idx].tool = e.target.value;
                    setNewSteps(copy);
                  }}
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                >
                  {AVAILABLE_TOOLS.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
                <input
                  type="text"
                  value={st.action}
                  onChange={(e) => {
                    const copy = [...newSteps];
                    copy[idx].action = e.target.value;
                    setNewSteps(copy);
                  }}
                  placeholder="Action description"
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setNewSteps((prev) => [
                  ...prev,
                  { order: prev.length + 1, title: 'Next Step', tool: 'knowledge_search', action: 'Execute tool' },
                ])
              }
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
            >
              + Add Step
            </button>
          </div>

          <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium">
            Save Workflow
          </button>
        </form>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 space-y-3">
          {workflows.map((wf) => (
            <button
              key={wf.id}
              type="button"
              onClick={() => {
                setSelected(wf);
                setRunResult(null);
              }}
              className={`w-full text-left p-4 rounded-xl border transition-colors ${
                selected?.id === wf.id
                  ? 'border-blue-500 bg-white dark:bg-slate-900'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{wf.name}</span>
                <span className="text-xs text-emerald-600 dark:text-emerald-400">
                  {wf.configured ? 'Configured' : 'Missing Tools'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{wf.description}</p>
              <div className="text-[11px] text-slate-400 mt-2">
                {wf.category} · {wf.steps.length} steps
              </div>
            </button>
          ))}
        </div>

        <div className="lg:col-span-7 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          {selected && (
            <>
              <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <WorkflowIcon className="w-4 h-4 text-violet-500" />
                <div>
                  <h3 className="text-base font-semibold">{selected.name}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{selected.description}</p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold">Execution Sequence</div>
                {selected.steps.map((s) => (
                  <div key={s.order} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-medium">{s.order}. {s.title}</span>
                      <div className="text-slate-500 dark:text-slate-400">{s.action}</div>
                    </div>
                    <span className="font-mono text-blue-600 dark:text-blue-400 shrink-0">{s.tool}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <label className="block text-xs font-medium mb-1">Input Host / Error Log / Issue Context</label>
                  <input
                    type="text"
                    value={runInput}
                    onChange={(e) => setRunInput(e.target.value)}
                    placeholder="e.g. cloudflare.com or ERROR ETIMEDOUT outlook.office365.com"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
                  <span>Approve write/escalation steps during this workflow run</span>
                </label>
                <button
                  type="button"
                  disabled={running || !selected.configured}
                  onClick={handleRunWorkflow}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium"
                >
                  <Play className="w-3.5 h-3.5" />
                  {running ? 'Running Workflow...' : 'Run Workflow'}
                </button>
              </div>

              {runResult && (
                <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Workflow Completed (Task {runResult.taskId.slice(0, 8)})</span>
                  </div>
                  <pre className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] overflow-x-auto max-h-64">
                    {JSON.stringify(runResult.stepResults, null, 2)}
                  </pre>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
