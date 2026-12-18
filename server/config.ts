import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config();

const rawDbUrl = process.env.DATABASE_URL || 'sqlite:///./supportsphere.db';
const resolvedDbPath = rawDbUrl.startsWith('sqlite:///')
  ? path.resolve(process.cwd(), rawDbUrl.replace('sqlite:///', ''))
  : path.resolve(process.cwd(), 'supportsphere.db');

export const config = {
  port: Number(process.env.PORT || 3000),
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
  embeddingModel: 'gemini-embedding-2',
  dbPath: resolvedDbPath,
  chromaPersistDir: process.env.CHROMA_PERSIST_DIRECTORY || './chroma_db',
  frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173',
  appUrl: process.env.APP_URL || '',
  adminPasscode: process.env.ADMIN_PASSCODE || '',
  notificationWebhookUrl: process.env.NOTIFICATION_WEBHOOK_URL || '',
  maxAgentIterations: 6,
  maxToolCalls: 8,
  toolTimeoutMs: 20000,
};

export function isGeminiConfigured(): boolean {
  return Boolean(config.geminiApiKey && config.geminiApiKey.trim().length > 0 && config.geminiApiKey !== 'MY_GEMINI_API_KEY');
}
