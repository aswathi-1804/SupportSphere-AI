import { useEffect, useState } from 'react';
import { Brain, Plus, Search, Trash2 } from 'lucide-react';
import { api, type AuthUser } from '../lib/api';

interface MemoryItem {
  id: string;
  memoryType: 'short_term' | 'long_term';
  category: string;
  title: string;
  content: string;
  userApproved: boolean;
  updatedAt: string;
}

export function MemoryCenterPage({ user, onOpenAuth }: { user: AuthUser | null; onOpenAuth: () => void }) {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [tab, setTab] = useState<'all' | 'long_term' | 'short_term'>('all');
  const [query, setQuery] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Preference');
  const [memoryType, setMemoryType] = useState<'long_term' | 'short_term'>('long_term');
  const [content, setContent] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function loadMemories() {
    if (!user) return;
    const qs = new URLSearchParams();
    if (tab !== 'all') qs.set('type', tab);
    if (query.trim()) qs.set('q', query.trim());
    try {
      const res = await api.get<{ memories: MemoryItem[] }>(`/api/memory?${qs.toString()}`);
      setMemories(res.memories);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load memories.');
    }
  }

  useEffect(() => {
    void loadMemories();
  }, [user?.id, tab]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    setError(null);
    try {
      await api.post('/api/memory', {
        memoryType,
        category,
        title,
        content,
        userApproved: true,
      });
      setTitle('');
      setContent('');
      await loadMemories();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save memory.');
    }
  }

  async function handleToggleApproved(item: MemoryItem) {
    await api.put(`/api/memory/${item.id}`, { userApproved: !item.userApproved });
    await loadMemories();
  }

  async function handleDelete(id: string) {
    await api.del(`/api/memory/${id}`);
    await loadMemories();
  }

  if (!user) {
    return (
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-4">
        <h2 className="text-lg font-semibold">Sign in to manage Persistent Agent Memory</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Conversations are not permanently memorized automatically. Save, inspect, approve, or delete your troubleshooting preferences and issue summaries here.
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
      <section className="lg:col-span-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Plus className="w-4 h-4 text-blue-500" />
          <h2 className="text-sm font-semibold">Add User-Approved Memory</h2>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Only approved memories are injected into future Gemini support interactions.
        </p>
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Memory Scope</label>
            <select
              value={memoryType}
              onChange={(e) => setMemoryType(e.target.value as 'long_term' | 'short_term')}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="long_term">Long-Term (Preferences & Recurring Issues)</option>
              <option value="short_term">Short-Term (Current Task Context)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Category</label>
            <input
              type="text"
              required
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Preference / Device / Recurring Issue"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Corporate OS & VPN Client"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Memory Content</label>
            <textarea
              rows={3}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="User runs Windows 11 24H2 with Cisco AnyConnect VPN."
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
          >
            Save Memory
          </button>
        </form>
      </section>

      <section className="lg:col-span-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['all', 'long_term', 'short_term'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tab === t
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t === 'all' ? 'All Memories' : t === 'long_term' ? 'Long-Term' : 'Short-Term'}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void loadMemories()}
              placeholder="Filter memories..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        {error && <p className="text-xs text-red-500">{error}</p>}

        {memories.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <Brain className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No saved memories yet. Add device preferences or recurring issue context on the left.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {memories.map((m) => (
              <div key={m.id} className="py-3.5 flex items-start justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{m.title}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {m.memoryType === 'long_term' ? 'Long-term' : 'Short-term'} · {m.category} ·{' '}
                    {m.userApproved ? 'Approved for agent context' : 'Paused'}
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 pt-1">{m.content}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleApproved(m)}
                    className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {m.userApproved ? 'Pause' : 'Approve'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(m.id)}
                    className="p-1.5 rounded text-slate-400 hover:text-red-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    title="Delete memory"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
