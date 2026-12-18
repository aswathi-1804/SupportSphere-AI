import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, RefreshCw, ShieldAlert, Ticket as TicketIcon, Wrench } from 'lucide-react';
import { api, type AuthUser } from '../lib/api';
import type { NavPageId } from '../components/AppShell';

interface DashboardSummary {
  authenticated: boolean;
  stats: {
    totalTickets: number;
    openTickets: number;
    resolvedTickets: number;
    pendingTickets: number;
    criticalTickets: number;
    agentTaskCount: number;
    avgResolutionMinutes: number | null;
    toolExecutionsTotal: number;
    toolExecutionSuccessRate: number | null;
    knowledgeDocumentCount: number;
  };
  ticketsByStatus: Array<{ label: string; count: number }>;
  ticketsByCategory: Array<{ label: string; count: number }>;
  toolStats?: Array<{ name: string; total: number; success: number; avgDurationMs: number }>;
  recentTickets: Array<{
    id: string;
    ticketCode: string;
    title: string;
    category: string;
    priority: string;
    status: string;
    assignedTeam: string;
    createdAt: string;
  }>;
  recentActivities: Array<{
    id: string;
    toolName: string;
    status: string;
    durationMs: number;
    createdAt: string;
  }>;
  recentResolutions: Array<{
    id: string;
    ticketCode: string;
    title: string;
    resolutionNotes: string;
    resolvedAt: string;
  }>;
  executionHistory: Array<{
    id: string;
    userRequest: string;
    category: string;
    status: string;
    currentStage: string;
    toolCallCount: number;
    createdAt: string;
  }>;
}

interface DashboardPageProps {
  user: AuthUser | null;
  onNavigate: (page: NavPageId) => void;
  onOpenAuth: () => void;
}

export function DashboardPage({ user, onNavigate, onOpenAuth }: DashboardPageProps) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadSummary() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<DashboardSummary>('/api/dashboard/summary');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSummary();
  }, [user?.id]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
          ))}
        </div>
        <div className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 p-6">
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        <button
          type="button"
          onClick={loadSummary}
          className="mt-3 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium"
        >
          Retry
        </button>
      </div>
    );
  }

  const stats = data?.stats;
  const maxStatusCount = Math.max(...(data?.ticketsByStatus.map((s) => s.count) || [1]), 1);
  const maxCatCount = Math.max(...(data?.ticketsByCategory.map((c) => c.count) || [1]), 1);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            IT Operations Overview
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Live SQLite metrics across tickets, autonomous agent runs, and diagnostic tools.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={loadSummary}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => (user ? onNavigate('workspace') : onOpenAuth())}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap"
          >
            {user ? 'Open AI Support' : 'Sign In to Start'}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!user && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Sign in to access your IT Helpdesk records
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              SupportSphere AI isolates tickets, conversations, memories, and task logs per authenticated user. {stats?.knowledgeDocumentCount ?? 0} sample troubleshooting runbooks are already indexed in the Knowledge Base.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium whitespace-nowrap shrink-0"
          >
            Sign In / Claim Admin
          </button>
        </div>
      )}

      {/* 8 KPI Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard label="Total Support Tickets" value={stats?.totalTickets ?? 0} subtitle="Stored in SQLite" />
        <MetricCard label="Open & In Progress" value={stats?.openTickets ?? 0} subtitle="Active queue" />
        <MetricCard label="Resolved & Closed" value={stats?.resolvedTickets ?? 0} subtitle="Completed tickets" />
        <MetricCard label="Pending / Escalated" value={stats?.pendingTickets ?? 0} subtitle="Awaiting action" />
        <MetricCard label="Critical Priority" value={stats?.criticalTickets ?? 0} subtitle="Urgent incidents" highlightCritical={(stats?.criticalTickets ?? 0) > 0} />
        <MetricCard label="AI Agent Tasks" value={stats?.agentTaskCount ?? 0} subtitle="Executed pipelines" />
        <MetricCard
          label="Avg Resolution Time"
          value={stats?.avgResolutionMinutes !== null && stats?.avgResolutionMinutes !== undefined ? `${stats.avgResolutionMinutes}m` : '—'}
          subtitle={stats?.avgResolutionMinutes !== null ? 'Measured across resolved tickets' : 'No resolved tickets yet'}
        />
        <MetricCard
          label="Tool Executions"
          value={stats?.toolExecutionsTotal ?? 0}
          subtitle={
            stats?.toolExecutionSuccessRate !== null && stats?.toolExecutionSuccessRate !== undefined
              ? `${stats.toolExecutionSuccessRate}% success rate`
              : 'No tool runs recorded'
          }
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Ticket Status Distribution</h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{stats?.totalTickets ?? 0} total</span>
          </div>
          {data && data.ticketsByStatus.length > 0 ? (
            <div className="space-y-3">
              {data.ticketsByStatus.map((item) => (
                <div key={item.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-700 dark:text-slate-300 font-medium">{item.label}</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">{item.count}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-blue-600 dark:bg-blue-500 transition-all"
                      style={{ width: `${Math.round((item.count / maxStatusCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyChartState
              message="No ticket status records yet."
              actionLabel="Create or Manage Tickets"
              onAction={() => onNavigate('tickets')}
            />
          )}
        </section>

        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Issue Category Breakdown</h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{data?.ticketsByCategory.length ?? 0} categories</span>
          </div>
          {data && data.ticketsByCategory.length > 0 ? (
            <div className="space-y-3">
              {data.ticketsByCategory.map((item) => (
                <div key={item.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-700 dark:text-slate-300 font-medium">{item.label}</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">{item.count}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-violet-600 dark:bg-violet-500 transition-all"
                      style={{ width: `${Math.round((item.count / maxCatCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyChartState
              message="Issue categories populate automatically as tickets are logged."
              actionLabel="Report an Issue"
              onAction={() => onNavigate('workspace')}
            />
          )}
        </section>
      </div>

      {/* Tool Execution Statistics + Recent Tickets */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Recent Tickets</h3>
            <button
              type="button"
              onClick={() => onNavigate('tickets')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              View all
            </button>
          </div>
          {data && data.recentTickets.length > 0 ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.recentTickets.map((t) => (
                <div key={t.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{t.title}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono">{t.ticketCode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{t.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{t.priority}</span>
                    </div>
                  </div>
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
                    {t.status}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyChartState
              message="No support tickets have been created yet."
              actionLabel="Open Ticket Management"
              onAction={() => onNavigate('tickets')}
            />
          )}
        </section>

        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Tool Execution Statistics</h3>
            <button
              type="button"
              onClick={() => onNavigate('tools')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Open Tools
            </button>
          </div>
          {data?.toolStats && data.toolStats.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="text-left py-2 font-medium">Tool</th>
                    <th className="text-right py-2 font-medium">Runs</th>
                    <th className="text-right py-2 font-medium">Succeeded</th>
                    <th className="text-right py-2 font-medium">Avg Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.toolStats.map((tool) => (
                    <tr key={tool.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 font-mono text-slate-800 dark:text-slate-200">{tool.name}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums">{tool.total}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">{tool.success}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">{tool.avgDurationMs}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyChartState
              message="Run diagnostics or agent workflows to collect real tool latency and success rates."
              actionLabel="Test Diagnostic Tools"
              onAction={() => onNavigate('tools')}
            />
          )}
        </section>
      </div>

      {/* Bottom Row: Agent Execution History, Recent Tool Activities, Recent Resolutions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Agent Execution History</h3>
            <button
              type="button"
              onClick={() => onNavigate('monitor')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Monitor
            </button>
          </div>
          {data && data.executionHistory.length > 0 ? (
            <div className="space-y-3">
              {data.executionHistory.slice(0, 5).map((task) => (
                <div key={task.id} className="text-xs border-b border-slate-100 dark:border-slate-800 pb-2.5 last:border-0 last:pb-0">
                  <div className="font-medium text-slate-800 dark:text-slate-200 truncate">{task.userRequest}</div>
                  <div className="text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5">
                    <span>{task.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{task.status}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{task.toolCallCount} tools</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">No agent tasks executed yet.</p>
          )}
        </section>

        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center gap-2 mb-3">
            <Wrench className="w-4 h-4 text-slate-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Recent Tool Activities</h3>
          </div>
          {data && data.recentActivities.length > 0 ? (
            <div className="space-y-2.5">
              {data.recentActivities.slice(0, 5).map((act) => (
                <div key={act.id} className="flex items-center justify-between text-xs border-b border-slate-100 dark:border-slate-800 pb-2 last:border-0 last:pb-0">
                  <span className="font-mono text-slate-700 dark:text-slate-300 truncate">{act.toolName}</span>
                  <span className="text-slate-500 dark:text-slate-400 tabular-nums shrink-0 ml-2">
                    {act.status} · {act.durationMs}ms
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">No recent diagnostic tool events.</p>
          )}
        </section>

        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center gap-2 mb-3">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Recent Resolutions</h3>
          </div>
          {data && data.recentResolutions.length > 0 ? (
            <div className="space-y-3">
              {data.recentResolutions.map((r) => (
                <div key={r.id} className="text-xs border-b border-slate-100 dark:border-slate-800 pb-2.5 last:border-0 last:pb-0">
                  <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                    {r.ticketCode} · {r.title}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                    {r.resolutionNotes || 'Marked resolved.'}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">No resolved tickets recorded yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}

function MetricCard({
  label,
  value,
  subtitle,
  highlightCritical = false,
}: {
  label: string;
  value: string | number;
  subtitle: string;
  highlightCritical?: boolean;
}) {
  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</span>
        {highlightCritical && <ShieldAlert className="w-4 h-4 text-red-500 shrink-0" />}
      </div>
      <div className={`mt-2 text-2xl font-display font-semibold tabular-nums ${highlightCritical ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'}`}>
        {value}
      </div>
      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{subtitle}</div>
    </div>
  );
}

function EmptyChartState({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div className="py-8 text-center space-y-3">
      <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400">
        <Clock className="w-5 h-5" />
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">{message}</p>
      <button
        type="button"
        onClick={onAction}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
      >
        <TicketIcon className="w-3.5 h-3.5" />
        {actionLabel}
      </button>
    </div>
  );
}
