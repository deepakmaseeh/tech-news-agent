import 'dotenv/config';
import { z } from 'zod';
import path from 'node:path';

const bool = z
  .union([z.boolean(), z.string()])
  .transform((v) => (typeof v === 'boolean' ? v : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

const schema = z.object({
  TELEGRAM_BOT_TOKEN: z.string().min(1),
  TELEGRAM_ALLOWED_USER_ID: z.coerce.number().int().positive(),
  OLLAMA_BASE_URL: z
    .string()
    .url()
    .refine(
      (value) => ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(value).hostname),
      'Ollama must be bound to loopback/local machine'
    )
    .default('http://127.0.0.1:11434'),
  OLLAMA_MODEL: z.string().default('qwen3:4b-instruct-2507-q4_K_M'),
  APP_LANGUAGE: z.enum(['english', 'hindi', 'both']).default('both'),
  TIMEZONE: z.string().default('Asia/Kolkata'),
  POLL_INTERVAL_MINUTES: z.coerce.number().int().min(5).max(1440).default(15),
  /** Default consolidated report: 21:00 Asia/Kolkata */
  DAILY_BRIEFING_HOUR: z.coerce.number().int().min(0).max(23).default(21),
  DAILY_BRIEFING_MINUTE: z.coerce.number().int().min(0).max(59).default(0),
  WEEKLY_BRIEFING_DAY: z.coerce.number().int().min(0).max(6).default(1),
  WEEKLY_BRIEFING_HOUR: z.coerce.number().int().min(0).max(23).default(8),
  WEEKLY_BRIEFING_MINUTE: z.coerce.number().int().min(0).max(59).default(30),
  MAX_CONCURRENT_FETCHES: z.coerce.number().int().min(1).max(8).default(3),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().min(3000).max(60000).default(15000),
  MAX_RESPONSE_BYTES: z.coerce.number().int().min(100_000).max(20_000_000).default(5_000_000),
  REPORT_COVERAGE_HOURS: z.coerce.number().int().min(6).max(168).default(24),
  REPORT_MAX_MAIN_STORIES: z.coerce.number().int().min(3).max(20).default(8),
  REPORT_MAX_SECONDARY_STORIES: z.coerce.number().int().min(0).max(30).default(12),
  REPORT_MAX_CANDIDATES: z.coerce.number().int().min(10).max(200).default(80),
  ENABLE_TECHNICAL_ANALYSIS: bool.default(true),
  /** Ordinary per-article alerts remain off. Critical security bypass default OFF. */
  CRITICAL_SECURITY_ALERTS_ENABLED: bool.default(false),
  COLLECT_BEFORE_REPORT_TIMEOUT_MS: z.coerce.number().int().min(0).max(600_000).default(120_000),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Configuration error:', parsed.error.flatten().fieldErrors);
  throw new Error('Invalid configuration. Copy .env.example to .env and fill required values.');
}

export const config = {
  ...parsed.data,
  DATA_DIR: path.resolve('data'),
  BACKUP_DIR: path.resolve('backups'),
  LOG_DIR: path.resolve('logs'),
  DB_PATH: path.resolve('data/agent.db'),
};
