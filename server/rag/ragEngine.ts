import crypto from 'node:crypto';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import { getDb, splitTextIntoChunks } from '../database.ts';
import { isGeminiConfigured } from '../config.ts';
import { cosineSimilarity, embedTexts } from '../services/gemini.ts';
import { sanitizeUntrustedContent } from '../safety.ts';

export async function extractDocumentText(params: {
  filename: string;
  buffer: Buffer;
}): Promise<{ text: string; fileType: 'pdf' | 'docx' | 'txt' }> {
  const lower = params.filename.toLowerCase();
  if (lower.endsWith('.pdf')) {
    const uint8 = new Uint8Array(params.buffer);
    const extracted = await extractText(uint8, { mergePages: true });
    const text = Array.isArray(extracted.text) ? extracted.text.join('\n\n') : String(extracted.text || '');
    return { text: text.trim(), fileType: 'pdf' };
  }
  if (lower.endsWith('.docx')) {
    const res = await mammoth.extractRawText({ buffer: params.buffer });
    return { text: (res.value || '').trim(), fileType: 'docx' };
  }
  if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.log')) {
    return { text: params.buffer.toString('utf8').trim(), fileType: 'txt' };
  }
  throw new Error('Unsupported file format. Only PDF, DOCX, and TXT/MD/LOG files are permitted.');
}

export async function ingestKnowledgeDocument(params: {
  userId: string;
  title: string;
  filename: string;
  category: string;
  buffer: Buffer;
}): Promise<{
  id: string;
  title: string;
  chunkCount: number;
  embeddingStatus: string;
}> {
  const db = getDb();
  const { text, fileType } = await extractDocumentText({
    filename: params.filename,
    buffer: params.buffer,
  });

  if (!text || text.length < 10) {
    throw new Error('Uploaded document contains insufficient readable text.');
  }

  const sanitizedText = text.replace(/\0/g, '').trim();
  const chunks = splitTextIntoChunks(sanitizedText, 550, 90);
  const docId = crypto.randomUUID();
  const now = new Date().toISOString();

  let vectors: number[][] = [];
  let embeddingStatus = 'pending';

  if (isGeminiConfigured() && chunks.length > 0) {
    try {
      vectors = await embedTexts(chunks);
      if (vectors.length === chunks.length) {
        embeddingStatus = 'indexed';
      }
    } catch {
      embeddingStatus = 'lexical_only_key_error';
    }
  } else {
    embeddingStatus = 'awaiting_gemini_key';
  }

  db.prepare(`
    INSERT INTO knowledge_documents (id, user_id, title, filename, file_type, category, content_text, chunk_count, embedding_status, is_sample, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    docId,
    params.userId,
    params.title.trim() || params.filename,
    params.filename,
    fileType,
    params.category || 'Other',
    sanitizedText,
    chunks.length,
    embeddingStatus,
    now
  );

  const insertChunk = db.prepare(`
    INSERT INTO knowledge_chunks (id, document_id, chunk_index, content, embedding_json, token_estimate)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  chunks.forEach((chunk, idx) => {
    const vec = vectors[idx];
    insertChunk.run(
      crypto.randomUUID(),
      docId,
      idx,
      chunk,
      vec ? JSON.stringify(vec) : null,
      Math.ceil(chunk.length / 4)
    );
  });

  return {
    id: docId,
    title: params.title.trim() || params.filename,
    chunkCount: chunks.length,
    embeddingStatus,
  };
}

export async function ensureEmbeddingsForPendingChunks(): Promise<number> {
  if (!isGeminiConfigured()) return 0;
  const db = getDb();
  let totalIndexed = 0;

  while (true) {
    const pendingRows = db.prepare(`
      SELECT c.id, c.document_id, c.content
      FROM knowledge_chunks c
      WHERE c.embedding_json IS NULL
      LIMIT 32
    `).all() as Array<{ id: string; document_id: string; content: string }>;

    if (pendingRows.length === 0) break;

    const vectors = await embedTexts(pendingRows.map((r) => r.content));
    const updateChunk = db.prepare('UPDATE knowledge_chunks SET embedding_json = ? WHERE id = ?');
    const touchedDocs = new Set<string>();

    pendingRows.forEach((row, idx) => {
      if (vectors[idx] && vectors[idx].length > 0) {
        updateChunk.run(JSON.stringify(vectors[idx]), row.id);
        touchedDocs.add(row.document_id);
        totalIndexed += 1;
      }
    });

    for (const docId of touchedDocs) {
      const remaining = db.prepare('SELECT COUNT(*) as c FROM knowledge_chunks WHERE document_id = ? AND embedding_json IS NULL').get(docId) as { c: number };
      if (remaining.c === 0) {
        db.prepare("UPDATE knowledge_documents SET embedding_status = 'indexed' WHERE id = ?").run(docId);
      }
    }

    if (vectors.length < pendingRows.length) break;
  }

  return totalIndexed;
}

export interface RetrievedPassage {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  filename: string;
  category: string;
  chunkIndex: number;
  content: string;
  score: number;
  retrievalMethod: 'semantic_vector' | 'lexical_keyword';
}

export async function searchKnowledgeBase(params: {
  query: string;
  topK?: number;
  category?: string;
}): Promise<{
  passages: RetrievedPassage[];
  retrievalMode: 'semantic_vector' | 'lexical_fallback';
  warning?: string;
}> {
  const db = getDb();
  const topK = Math.min(Math.max(params.topK ?? 4, 1), 10);
  const queryText = params.query.trim();
  if (!queryText) {
    return { passages: [], retrievalMode: 'lexical_fallback' };
  }

  let warning: string | undefined;
  let queryVector: number[] | null = null;

  if (isGeminiConfigured()) {
    try {
      await ensureEmbeddingsForPendingChunks();
      const [vec] = await embedTexts([queryText]);
      if (vec && vec.length > 0) {
        queryVector = vec;
      }
    } catch (err) {
      warning = err instanceof Error ? err.message : 'Embedding request failed; using lexical keyword match.';
    }
  } else {
    warning = 'GEMINI_API_KEY is not configured. Using lexical keyword search instead of Gemini semantic vector embeddings.';
  }

  const sql = params.category && params.category !== 'All'
    ? `SELECT c.id as chunkId, c.document_id as documentId, c.chunk_index as chunkIndex, c.content, c.embedding_json as embeddingJson,
              d.title as documentTitle, d.filename, d.category
       FROM knowledge_chunks c
       JOIN knowledge_documents d ON d.id = c.document_id
       WHERE d.category = ?`
    : `SELECT c.id as chunkId, c.document_id as documentId, c.chunk_index as chunkIndex, c.content, c.embedding_json as embeddingJson,
              d.title as documentTitle, d.filename, d.category
       FROM knowledge_chunks c
       JOIN knowledge_documents d ON d.id = c.document_id`;

  const rows = (params.category && params.category !== 'All'
    ? db.prepare(sql).all(params.category)
    : db.prepare(sql).all()) as Array<{
    chunkId: string;
    documentId: string;
    chunkIndex: number;
    content: string;
    embeddingJson: string | null;
    documentTitle: string;
    filename: string;
    category: string;
  }>;

  const allHaveVectors = rows.length > 0 && rows.every((r) => Boolean(r.embeddingJson));
  const tokens = queryText
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);

  if (queryVector && allHaveVectors) {
    const scored: RetrievedPassage[] = [];
    for (const row of rows) {
      const vec = JSON.parse(row.embeddingJson!) as number[];
      const sim = cosineSimilarity(queryVector, vec);
      // Light keyword tie-breaker so exact technical error codes & domain nouns rank accurately
      const hay = `${row.documentTitle} ${row.category} ${row.content}`.toLowerCase();
      let hits = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) hits += 1;
      }
      const lexicalBoost = tokens.length > 0 ? (hits / tokens.length) * 0.15 : 0;
      scored.push({
        chunkId: row.chunkId,
        documentId: row.documentId,
        documentTitle: row.documentTitle,
        filename: row.filename,
        category: row.category,
        chunkIndex: row.chunkIndex,
        content: sanitizeUntrustedContent(row.content, 1200),
        score: Number(Math.min(1, sim + lexicalBoost).toFixed(4)),
        retrievalMethod: 'semantic_vector',
      });
    }
    scored.sort((a, b) => b.score - a.score);
    const top = scored.filter((p) => p.score >= 0.25).slice(0, topK);
    if (top.length > 0) {
      return { passages: top, retrievalMode: 'semantic_vector', warning };
    }
  }

  // Lexical keyword fallback when key is unset or no chunks have embeddings yet
  const lexicalScored: RetrievedPassage[] = rows.map((row) => {
    const hay = `${row.documentTitle} ${row.category} ${row.content}`.toLowerCase();
    let hits = 0;
    for (const tok of tokens) {
      if (hay.includes(tok)) hits += 1;
    }
    const score = tokens.length > 0 ? hits / tokens.length : 0;
    return {
      chunkId: row.chunkId,
      documentId: row.documentId,
      documentTitle: row.documentTitle,
      filename: row.filename,
      category: row.category,
      chunkIndex: row.chunkIndex,
      content: sanitizeUntrustedContent(row.content, 1200),
      score: Number(score.toFixed(4)),
      retrievalMethod: 'lexical_keyword' as const,
    };
  });

  lexicalScored.sort((a, b) => b.score - a.score);
  return {
    passages: lexicalScored.filter((p) => p.score > 0).slice(0, topK),
    retrievalMode: 'lexical_fallback',
    warning,
  };
}
