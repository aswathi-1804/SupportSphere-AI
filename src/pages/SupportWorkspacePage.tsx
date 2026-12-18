import { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Loader2,
  Paperclip,
  Plus,
  Send,
  ShieldAlert,
  TicketPlus,
  XCircle,
} from 'lucide-react';
import { api, getAuthToken, type AuthUser } from '../lib/api';

interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  taskId?: string | null;
  createdAt: string;
}

interface TaskStep {
  id?: string;
  stepOrder: number;
  stage: string;
  summary: string;
  status: string;
  detailsJson?: string | null;
  details?: Record<string, unknown> | null;
  durationMs: number;
}

interface TaskState {
  id: string;
  status: string;
  currentStage: string;
  pendingApproval: {
    toolName: string;
    arguments: Record<string, unknown>;
    reason: string;
  } | null;
  finalResponse?: string | null;
  errorMessage?: string | null;
}

const SUGGESTED_PROMPTS = [
  'My laptop is connected to Wi-Fi, but I cannot access websites.',
  'Outlook keeps asking for my password and shows Disconnected.',
  'MSI installer failed with Error 1603 on Windows 11.',
  'Check DNS resolution for google.com and connectivity to cloudflare.com.',
];

interface SupportWorkspacePageProps {
  user: AuthUser | null;
  onOpenAuth: () => void;
}

export function SupportWorkspacePage({ user, onOpenAuth }: SupportWorkspacePageProps) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<Array<{ filename: string; content: string }>>([]);
  const [runningTask, setRunningTask] = useState<TaskState | null>(null);
  const [steps, setSteps] = useState<TaskStep[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [ticketNotice, setTicketNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pollRef = useRef<number | null>(null);

  async function loadConversations() {
    if (!user) return;
    try {
      const res = await api.get<{ conversations: Conversation[] }>('/api/conversations');
      setConversations(res.conversations);
      if (res.conversations.length > 0 && !activeConvId) {
        setActiveConvId(res.conversations[0].id);
      }
    } catch {
      // Ignore initial empty state
    }
  }

  async function loadMessages(convId: string) {
    try {
      const res = await api.get<{ messages: Message[] }>(`/api/conversations/${convId}/messages`);
      setMessages(res.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load messages.');
    }
  }

  useEffect(() => {
    void loadConversations();
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [user?.id]);

  useEffect(() => {
    if (activeConvId && user) {
      void loadMessages(activeConvId);
    } else {
      setMessages([]);
    }
  }, [activeConvId, user?.id]);

  async function handleNewConversation() {
    if (!user) {
      onOpenAuth();
      return;
    }
    const res = await api.post<{ conversation: Conversation }>('/api/conversations', {
      title: 'New IT Support Session',
    });
    setConversations((prev) => [res.conversation, ...prev]);
    setActiveConvId(res.conversation.id);
    setMessages([]);
    setRunningTask(null);
    setSteps([]);
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files) return;
    const loaded: Array<{ filename: string; content: string }> = [];
    for (const file of Array.from(files).slice(0, 3)) {
      if (file.type.startsWith('image/')) {
        loaded.push({
          filename: file.name,
          content: `[Attached screenshot image: ${file.name}, type=${file.type}, size=${file.size} bytes]`,
        });
      } else {
        const text = await file.text();
        loaded.push({ filename: file.name, content: text.slice(0, 20000) });
      }
    }
    setAttachments((prev) => [...prev, ...loaded].slice(0, 3));
    e.target.value = '';
  }

  async function pollTaskUntilSettled(taskId: string, convId: string) {
    if (pollRef.current) window.clearInterval(pollRef.current);

    const fetchState = async () => {
      try {
        const res = await api.get<{ task: TaskState; steps: TaskStep[] }>(`/api/agent/tasks/${taskId}`);
        setRunningTask(res.task);
        setSteps(res.steps);

        if (['completed', 'failed', 'cancelled', 'blocked'].includes(res.task.status)) {
          if (pollRef.current) {
            window.clearInterval(pollRef.current);
            pollRef.current = null;
          }
          setSubmitting(false);
          await loadMessages(convId);
          await loadConversations();
        } else if (res.task.status === 'waiting_approval') {
          if (pollRef.current) {
            window.clearInterval(pollRef.current);
            pollRef.current = null;
          }
          setSubmitting(false);
        }
      } catch {
        // Keep polling briefly
      }
    };

    await fetchState();
    pollRef.current = window.setInterval(fetchState, 900);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!prompt.trim() || submitting) return;

    setSubmitting(true);
    setError(null);
    setTicketNotice(null);
    setSteps([]);

    const currentPrompt = prompt.trim();
    const currentAttachments = [...attachments];
    setPrompt('');
    setAttachments([]);

    try {
      const res = await api.post<{ taskId: string; conversationId: string; status: string }>('/api/agent/run', {
        prompt: currentPrompt,
        conversationId: activeConvId || undefined,
        attachments: currentAttachments.length > 0 ? currentAttachments : undefined,
        clientDeviceInfo: {
          userAgent: navigator.userAgent,
          platform: navigator.platform,
          language: navigator.language,
          onLine: navigator.onLine,
        },
      });

      setActiveConvId(res.conversationId);
      await loadMessages(res.conversationId);
      await pollTaskUntilSettled(res.taskId, res.conversationId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run AI agent.');
      setSubmitting(false);
    }
  }

  async function handleApproval(approved: boolean) {
    if (!runningTask) return;
    setSubmitting(true);
    try {
      await api.post(`/api/agent/tasks/${runningTask.id}/approve`, { approved });
      if (activeConvId) {
        await pollTaskUntilSettled(runningTask.id, activeConvId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Approval submission failed.');
      setSubmitting(false);
    }
  }

  async function handleCreateTicketFromMessage(msg: Message) {
    try {
      const title = msg.content.split('\n')[0].replace(/[#*`]/g, '').trim().slice(0, 120) || 'AI Support Escalation';
      const res = await api.post<{ ticket: { ticketCode: string } }>('/api/tickets', {
        title,
        description: msg.content.slice(0, 2000),
        category: 'Other',
        priority: 'Medium',
      });
      setTicketNotice(`Created support ticket ${res.ticket.ticketCode}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create ticket.');
    }
  }

  function handleCopy(id: string, text: string) {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1800);
  }

  if (!user) {
    return (
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Sign in to start an AI Troubleshooting Session
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
          The AI Support Workspace runs Gemini Function Calling, RAG knowledge retrieval, diagnostic tools, and human-approved ticket actions scoped to your account.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
        >
          Sign In / Claim Admin
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[calc(100vh-10rem)]">
      {/* Left Conversation History */}
      <aside className="lg:col-span-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col max-h-[760px]">
        <button
          type="button"
          onClick={handleNewConversation}
          className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium mb-4"
        >
          <Plus className="w-3.5 h-3.5" />
          New Conversation
        </button>

        <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">Recent Sessions</div>
        <div className="flex-1 overflow-y-auto space-y-1">
          {conversations.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No conversations yet.</p>
          ) : (
            conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setActiveConvId(c.id)}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors truncate ${
                  c.id === activeConvId
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                {c.title}
              </button>
            ))
          )}
        </div>
      </aside>

      {/* Center Conversational Workspace */}
      <section className="lg:col-span-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col max-h-[760px]">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">IT Support Agent</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Diagnostic reasoning · KB citations · Approved tool calls
            </p>
          </div>
          {ticketNotice && (
            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{ticketNotice}</span>
          )}
        </div>

        {/* Message List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {messages.length === 0 && (
            <div className="space-y-4 py-6">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Describe an IT issue, paste an error log, or select a troubleshooting scenario below:
              </p>
              <div className="grid grid-cols-1 gap-2">
                {SUGGESTED_PROMPTS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setPrompt(sample)}
                    className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500/50 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-xs text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[92%] rounded-xl px-4 py-3 text-sm ${
                  msg.role === 'user'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                }`}
              >
                {msg.role === 'user' ? (
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                ) : (
                  <div className="prose prose-sm dark:prose-invert max-w-none prose-headings:font-display prose-pre:bg-slate-900 prose-pre:text-slate-100">
                    <Markdown remarkPlugins={[remarkGfm]}>{msg.content}</Markdown>
                  </div>
                )}
              </div>

              {msg.role === 'assistant' && (
                <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={() => handleCopy(msg.id, msg.content)}
                    className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    {copiedId === msg.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedId === msg.id ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCreateTicketFromMessage(msg)}
                    className="inline-flex items-center gap-1 hover:text-blue-600 dark:hover:text-blue-400"
                  >
                    <TicketPlus className="w-3.5 h-3.5" />
                    Create Ticket
                  </button>
                </div>
              )}
            </div>
          ))}

          {runningTask?.status === 'waiting_approval' && runningTask.pendingApproval && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-amber-900 dark:text-amber-200">
                    Human Approval Required: {runningTask.pendingApproval.toolName}
                  </div>
                  <p className="text-amber-800 dark:text-amber-300">{runningTask.pendingApproval.reason}</p>
                  <pre className="p-2 rounded bg-white/80 dark:bg-slate-900 font-mono text-[11px] overflow-x-auto">
                    {JSON.stringify(runningTask.pendingApproval.arguments, null, 2)}
                  </pre>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleApproval(true)}
                  disabled={submitting}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                >
                  Approve Action
                </button>
                <button
                  type="button"
                  onClick={() => handleApproval(false)}
                  disabled={submitting}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Decline
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
        </div>

        {/* Input Form */}
        <form onSubmit={handleSubmit} className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachments.map((att, idx) => (
                <div key={idx} className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-md">
                  <FileText className="w-3.5 h-3.5" />
                  <span className="truncate max-w-[160px]">{att.filename}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-slate-400 hover:text-red-500"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".log,.txt,.json,.csv,.png,.jpg,.jpeg"
              multiple
              className="hidden"
              onChange={handleFileSelect}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Attach error log or screenshot"
              className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              aria-label="Attach file"
            >
              <Paperclip className="w-4 h-4" />
            </button>
            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit(e);
                }
              }}
              placeholder="Describe your IT issue or paste an error trace..."
              className="flex-1 resize-none px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              disabled={submitting || !prompt.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium shrink-0"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>{submitting ? 'Running' : 'Send'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Right Agent Execution Process Inspector */}
      <aside className="lg:col-span-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col max-h-[760px]">
        <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Agent Execution Process</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Concise action summaries & tool outputs
          </p>
        </div>

        <div className="flex-1 overflow-y-auto py-3 space-y-3">
          {steps.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              Submit an issue to inspect the 8-stage execution pipeline in real time.
            </p>
          ) : (
            steps.map((s, idx) => {
              const parsedDetails = s.details || (s.detailsJson ? JSON.parse(s.detailsJson) : null);
              return (
                <div key={idx} className="pb-3 border-b border-slate-100 dark:border-slate-800 last:border-0 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-medium text-blue-600 dark:text-blue-400">
                      {s.stepOrder}. {s.stage}
                    </span>
                    <span className="text-slate-400 tabular-nums">{s.durationMs}ms</span>
                  </div>
                  <div className="flex items-start gap-1.5 text-slate-700 dark:text-slate-300">
                    {s.status === 'completed' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />}
                    {s.status === 'running' && <Loader2 className="w-3.5 h-3.5 text-blue-500 animate-spin shrink-0 mt-0.5" />}
                    {s.status === 'failed' && <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />}
                    {s.status === 'waiting_approval' && <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />}
                    <span>{s.summary}</span>
                  </div>
                  {parsedDetails && (
                    <details className="pt-1">
                      <summary className="cursor-pointer text-[11px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                        Inspect tool payload
                      </summary>
                      <pre className="mt-1 p-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[10px] overflow-x-auto max-h-40">
                        {JSON.stringify(parsedDetails, null, 2)}
                      </pre>
                    </details>
                  )}
                </div>
              );
            })
          )}
        </div>

        {runningTask && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span>Status: {runningTask.status}</span>
            <span className="font-mono">{runningTask.id.slice(0, 8)}</span>
          </div>
        )}
      </aside>
    </div>
  );
}
