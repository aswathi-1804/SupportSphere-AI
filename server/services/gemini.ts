import { GoogleGenAI } from '@google/genai';
import { config, isGeminiConfigured } from '../config.ts';

let client: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new Error('GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in Settings -> Secrets to enable Gemini reasoning and embeddings.');
  }
  if (!client) {
    client = new GoogleGenAI({
      apiKey: config.geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return client;
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const ai = getGeminiClient();
  const embeddings: number[][] = [];

  // Process in small batches for reliability
  const batchSize = 8;
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const result = await ai.models.embedContent({
          model: config.embeddingModel,
          contents: batch,
        });
        const list = result.embeddings ?? [];
        for (const item of list) {
          embeddings.push(item.values ?? []);
        }
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 400));
      }
    }
    if (lastErr) throw lastErr;
  }
  return embeddings;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export interface GeminiToolDecl {
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export async function runGeminiInteraction(params: {
  input: unknown;
  systemInstruction: string;
  tools?: GeminiToolDecl[];
  thinkingLevel?: 'low' | 'medium' | 'high';
  responseFormat?: {
    type: 'text';
    mime_type: 'application/json';
    schema?: Record<string, unknown>;
  };
}) {
  const ai = getGeminiClient();
  return ai.interactions.create({
    model: config.geminiModel,
    input: params.input as never,
    system_instruction: params.systemInstruction,
    tools: params.tools as never,
    generation_config: params.thinkingLevel ? { thinking_level: params.thinkingLevel } : undefined,
    response_format: params.responseFormat as never,
    store: false,
  });
}
