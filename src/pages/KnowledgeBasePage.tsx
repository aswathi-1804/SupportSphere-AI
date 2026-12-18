import { useEffect, useState } from 'react';
import { BookOpen, RefreshCw, Search, Trash2, Upload } from 'lucide-react';
import { api, type AuthUser } from '../lib/api';

interface KnowledgeDoc {
  id: string;
  title: string;
  filename: string;
  fileType: string;
  category: string;
  chunkCount: number;
  embeddingStatus: string;
  isSample: number;
  createdAt: string;
}

interface SearchPassage {
  chunkId: string;
  documentTitle: string;
  filename: string;
  category: string;
  score: number;
  content: string;
  retrievalMethod: string;
}

const DOC_CATEGORIES = ['Network', 'Hardware', 'Software', 'Account access', 'Email', 'Security', 'Other'];

export function KnowledgeBasePage({ user, onOpenAuth }: { user: AuthUser | null; onOpenAuth: () => void }) {
  const [docs, setDocs] = useState<KnowledgeDoc[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCategory, setSearchCategory] = useState('All');
  const [passages, setPassages] = useState<SearchPassage[]>([]);
  const [retrievalMode, setRetrievalMode] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Network');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  async function loadDocs() {
    const res = await api.get<{ documents: KnowledgeDoc[] }>('/api/knowledge/documents');
    setDocs(res.documents);
  }

  useEffect(() => {
    void loadDocs();
  }, []);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setError(null);
    try {
      const res = await api.post<{
        passages: SearchPassage[];
        retrievalMode: string;
        warning?: string;
      }>('/api/knowledge/search', {
        query: searchQuery,
        category: searchCategory,
        topK: 5,
      });
      setPassages(res.passages);
      setRetrievalMode(res.retrievalMode);
      setWarning(res.warning || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Semantic search failed.');
    }
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!selectedFile) return;

    setUploading(true);
    setError(null);
    try {
      const buffer = await selectedFile.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const fileBase64 = btoa(binary);

      await api.post('/api/knowledge/upload', {
        title: title.trim() || selectedFile.name,
        filename: selectedFile.name,
        category,
        fileBase64,
      });
      setTitle('');
      setSelectedFile(null);
      await loadDocs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleReindex() {
    if (!user) {
      onOpenAuth();
      return;
    }
    setReindexing(true);
    setError(null);
    try {
      await api.post('/api/knowledge/reindex');
      await loadDocs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-indexing failed.');
    } finally {
      setReindexing(false);
    }
  }

  async function handleDelete(docId: string) {
    setError(null);
    try {
      await api.del(`/api/knowledge/documents/${docId}`);
      setConfirmDeleteId(null);
      await loadDocs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Semantic Search Card */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Semantic RAG Knowledge Search</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Chunks are indexed with Gemini embeddings (<span className="font-mono">gemini-embedding-2</span>) and treated strictly as untrusted reference data.
            </p>
          </div>
          {user && (
            <button
              type="button"
              onClick={handleReindex}
              disabled={reindexing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reindexing ? 'animate-spin' : ''}`} />
              Index Pending Embeddings
            </button>
          )}
        </div>

        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search troubleshooting guides (e.g. Wi-Fi connected no internet, MSI error 1603)..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <select
            value={searchCategory}
            onChange={(e) => setSearchCategory(e.target.value)}
            className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="All">All Categories</option>
            {DOC_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium whitespace-nowrap"
          >
            Search KB
          </button>
        </form>

        {warning && (
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
            {warning}
          </div>
        )}

        {retrievalMode && (
          <div className="space-y-3 pt-2">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Retrieval mode: <span className="font-mono text-slate-700 dark:text-slate-200">{retrievalMode}</span> · {passages.length} matching passage(s)
            </div>
            {passages.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                No matching knowledge passages found for this query.
              </p>
            ) : (
              <div className="space-y-2.5">
                {passages.map((p) => (
                  <div key={p.chunkId} className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {p.documentTitle} <span className="font-normal text-slate-500">({p.filename})</span>
                      </span>
                      <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
                        score {p.score}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{p.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Upload + Indexed Documents Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Upload className="w-4 h-4 text-blue-500" />
            <h3 className="text-sm font-semibold">Upload Runbook (PDF, DOCX, TXT)</h3>
          </div>
          <form onSubmit={handleUpload} className="space-y-3">
            <div>
              <label className="block text-xs font-medium mb-1">Document Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VPN Gateway Recovery SOP"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {DOC_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">File (.pdf, .docx, .txt)</label>
              <input
                type="file"
                accept=".pdf,.docx,.txt,.md,.log"
                required
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-200"
              />
            </div>
            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="w-full py-2 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium"
            >
              {uploading ? 'Extracting & Chunking...' : 'Upload & Index Document'}
            </button>
          </form>
        </section>

        <section className="lg:col-span-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-violet-500" />
              <h3 className="text-sm font-semibold">Indexed Documents ({docs.length})</h3>
            </div>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {docs.map((d) => (
              <div key={d.id} className="py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{d.title}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span className="font-mono">{d.filename}</span>
                    <span aria-hidden="true">·</span>
                    <span>{d.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{d.chunkCount} chunks</span>
                    <span aria-hidden="true">·</span>
                    <span>embeddings: {d.embeddingStatus}</span>
                  </div>
                </div>
                <div className="shrink-0">
                  {confirmDeleteId === d.id ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDelete(d.id)}
                        className="px-2.5 py-1 rounded bg-red-600 text-white text-xs font-medium"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => (user ? setConfirmDeleteId(d.id) : onOpenAuth())}
                      className="p-1.5 rounded text-slate-400 hover:text-red-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Delete document"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
