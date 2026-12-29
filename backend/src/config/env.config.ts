import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  FRONTEND_URL: z.string().default('http://localhost:3000'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://127.0.0.1:3000'),
  DEFAULT_TIMEZONE: z.string().default('Asia/Karachi'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  APP_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'APP_ENCRYPTION_KEY must be a 64-char hex string (32 bytes)'),
  SESSION_SECRET: z.string().min(16, 'SESSION_SECRET must be at least 16 characters'),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(72),
  OWNER_EMAIL: z.string().email().default('owner@cinescript.local'),
  OWNER_PASSWORD: z.string().min(8).optional(),
  ALLOW_PAID_APIS: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  AUTO_PUBLISH: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  LOCAL_STORAGE_ROOT: z.string().default('C:/CineScriptWorkspace'),
  FFMPEG_PATH: z.string().default('ffmpeg'),
  FFPROBE_PATH: z.string().default('ffprobe'),
  EDGE_TTS_PATH: z.string().default('edge-tts'),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_STORY_MODEL: z.string().default('gemini-3.5-flash-lite'),
  GEMINI_IMAGE_MODEL: z.string().optional().default(''),
  GEMINI_TTS_MODEL: z.string().optional().default(''),
  SHOPIFY_STORE_DOMAIN: z.string().optional().default(''),
  SHOPIFY_CLIENT_ID: z.string().optional().default(''),
  SHOPIFY_CLIENT_SECRET: z.string().optional().default(''),
  SHOPIFY_API_VERSION: z.string().default('2025-01'),
  YOUTUBE_CLIENT_ID: z.string().optional().default(''),
  YOUTUBE_CLIENT_SECRET: z.string().optional().default(''),
  YOUTUBE_REDIRECT_URI: z
    .string()
    .default('http://localhost:4000/api/v1/youtube/callback'),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
