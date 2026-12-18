import { useEffect, useState } from 'react';
import { ArrowRight, Bot, Cpu, Play, ShieldCheck } from 'lucide-react';
import { api, type AuthUser, type HealthStatus } from '../lib/api';
import type { NavPageId } from '../components/AppShell';

interface AgentTaskSummary {
  id: string;
  userRequest: string;
  category: string;
  currentStage: string;
  status: string;
  iterationCount: number;
  toolCallCount: number;
  createdAt: string;
}

const PIPELINE_STAGES = [
  'User Request',
  'Issue Understanding',
  'Task Planning',
  'Tool Selection',
  'Safety Validation',
  'Tool Execution',
  'Result Processing',
  'Next Action Decision',
  'Final Response',
];

const AGENT_COMPONENTS = [
  { name: 'Agent Core', role: 'Coordinates Gemini Interactions API calls with interaction-scoped tool declarations.' },
  { name: 'Issue Classifier', role: 'Categorizes symptoms into Network, Hardware, Software, Account access, Email, or Security.' },
  { name: 'Task Planner', role: 'Establishes bounded multi-step plans before invoking diagnostic tools.' },
  { name: 'Tool Registry', role: 'Central allowlist enforcing Zod schemas, permissions, and idempotency guards.' },
  { name: 'Agent Orchestrator', role: 'Connects memory retrieval, RAG context, and sequential function calling.' },
  { name: 'Execution Loop', role: 'Bounded iteration loop (max 6 turns, max 8 tool calls) with cancellation checks.' },
  { name: 'State Manager', role: 'Persists task steps, errors, and human-approval checkpoints in SQLite.' },
  { name: 'Result Processor', role: 'Sanitizes tool outputs and feeds structured function_result blocks back to Gemini.' },
  { name: 'Response Generator', role: 'Produces cited troubleshooting Markdown without exposing hidden reasoning.' },
];

export function AgentCenterPage({
  user,
  health,
  onNavigate,
  onOpenAuth,
}: {
  user: AuthUser | null;
  health: HealthStatus | null;
  onNavigate: (page: NavPageId) => void;
  onOpenAuth: () => void;
}) {
  const [tasks, setTasks] = useState<AgentTaskSummary[]>([]);
  const [maxIter, setMaxIter] = useState<number>(6);
  const [maxTools, setMaxTools] = useState<number>(8);
  const [timeoutMs, setTimeoutMs] = useState<number>(12000);

  useEffect(() => {
    if (!user) return;
    void api.get<{ tasks: AgentTaskSummary[] }>('/api/agent/tasks').then((r) => setTasks(r.tasks)).catch(() => {});
    void api
      .get<{ maxAgentIterations: number; maxToolCalls: number; toolTimeoutMs: number }>('/api/settings/status')
      .then((s) => {
        setMaxIter(s.maxAgentIterations);
        setMaxTools(s.maxToolCalls);
        setTimeoutMs(s.toolTimeoutMs);
      })
      .catch(() => {});
  }, [user?.id]);

  return (
    <div className="space-y-6">
      {/* Execution Pipeline Diagram */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Agent Orchestration Pipeline</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Custom multi-step Gemini Function Calling loop with safety validation and bounded execution.
            </p>
          </div>
          <button
            type="button"
            onClick={() => (user ? onNavigate('workspace') : onOpenAuth())}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            Launch Agent Session
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {PIPELINE_STAGES.map((stage, idx) => (
            <div key={stage} className="flex items-center gap-2">
              <div className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-800 dark:text-slate-200">
                {idx + 1}. {stage}
              </div>
              {idx < PIPELINE_STAGES.length - 1 && <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div>
            <span className="text-slate-500 dark:text-slate-400">Configured Model: </span>
            <span className="font-mono font-medium">{health?.geminiModel || 'gemini-4-hydrogen'}</span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Max Iterations: </span>
            <span className="font-mono tabular-nums font-medium">{maxIter}</span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Max Tool Calls: </span>
            <span className="font-mono tabular-nums font-medium">{maxTools}</span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Tool Timeout: </span>
            <span className="font-mono tabular-nums font-medium">{timeoutMs}ms</span>
          </div>
        </div>
      </section>

      {/* Architecture Modules */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {AGENT_COMPONENTS.map((comp) => (
          <div key={comp.name} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Bot className="w-4 h-4 text-violet-500 shrink-0" />
              <span>{comp.name}</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{comp.role}</p>
          </div>
        ))}
      </section>

      {/* Safety Boundaries + Recent Orchestrations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <h3 className="text-sm font-semibold">Responsible AI & Safety Guardrails</h3>
          </div>
          <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 list-disc pl-4">
            <li>Allowlisted tools only — arbitrary shell execution and unrestricted code execution are prohibited.</li>
            <li>All Gemini function arguments are validated against strict Zod schemas prior to execution.</li>
            <li>Sensitive actions (ticket escalation, admin status transitions) pause for explicit human approval.</li>
            <li>Host allowlisting blocks loopback, private RFC1918 networks, and cloud metadata endpoints.</li>
            <li>Non-idempotent operations verify prior execution history per task to avoid duplicate writes.</li>
          </ul>
        </section>

        <section className="lg:col-span-7 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-blue-500" />
              <h3 className="text-sm font-semibold">Recent Agent Orchestrations</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('monitor')}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
            >
              Open Execution Monitor
            </button>
          </div>
          {!user ? (
            <p className="text-xs text-slate-500 py-4">Sign in to inspect your executed agent tasks.</p>
          ) : tasks.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No agent tasks recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {tasks.slice(0, 6).map((t) => (
                <div key={t.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{t.userRequest}</div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                      {t.category} · Stage: {t.currentStage} · {t.iterationCount} iter / {t.toolCallCount} tools
                    </div>
                  </div>
                  <span className="font-mono text-slate-600 dark:text-slate-300 shrink-0">{t.status}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
