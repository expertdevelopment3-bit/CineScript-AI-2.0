import { HttpStatus, Injectable, OnModuleInit } from '@nestjs/common';
import { Prisma, ProviderCategory, ProviderHealthState } from '@prisma/client';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';
import { DomainException } from '../common/errors/domain.exception';
import { decryptSecretJson, encryptSecretJson } from '../config/crypto.util';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';

const execFileAsync = promisify(execFile);

interface DefaultProviderSeed {
  providerKey: string;
  displayName: string;
  category: ProviderCategory;
  modelId: string;
  isPaid: boolean;
  capabilities: string[];
}

const DEFAULT_PROVIDERS: DefaultProviderSeed[] = [
  {
    providerKey: 'gemini_story',
    displayName: 'Gemini Story Engine',
    category: ProviderCategory.STORY,
    modelId: 'gemini-3.5-flash-lite',
    isPaid: false,
    capabilities: ['story_analysis', 'story_bible', 'script_generation', 'urdu', 'english'],
  },
  {
    providerKey: 'gemini_tts',
    displayName: 'Gemini TTS',
    category: ProviderCategory.SPEECH,
    modelId: 'gemini-2.5-flash-preview-tts',
    isPaid: false,
    capabilities: ['tts', 'multilingual', 'urdu', 'english'],
  },
  {
    providerKey: 'edge_tts',
    displayName: 'Edge TTS (Local CLI)',
    category: ProviderCategory.SPEECH,
    modelId: 'ur-PK-AsadNeural / en-US-AriaNeural',
    isPaid: false,
    capabilities: ['tts', 'urdu', 'english', 'no_api_key'],
  },
  {
    providerKey: 'pollinations_free',
    displayName: 'Pollinations Free Image',
    category: ProviderCategory.IMAGE,
    modelId: 'flux-free',
    isPaid: false,
    capabilities: ['image_generation', 'no_api_key', '9_16', '16_9'],
  },
  {
    providerKey: 'gemini_image',
    displayName: 'Gemini / Imagen Image',
    category: ProviderCategory.IMAGE,
    modelId: 'gemini-3.1-flash-lite-image',
    isPaid: true,
    capabilities: ['image_generation', 'character_reference'],
  },
  {
    providerKey: 'manual_motion_import',
    displayName: 'Manual Motion Clip Import',
    category: ProviderCategory.MOTION,
    modelId: 'local_import',
    isPaid: false,
    capabilities: ['motion_import', 'animatic'],
  },
  {
    providerKey: 'ffmpeg_renderer',
    displayName: 'FFmpeg Local Renderer',
    category: ProviderCategory.RENDER,
    modelId: 'ffmpeg-h264-aac',
    isPaid: false,
    capabilities: ['animatic', 'video_render', 'subtitles_rtl', 'ffprobe_qa'],
  },
  {
    providerKey: 'local_storage',
    displayName: 'Local Private Workspace',
    category: ProviderCategory.STORAGE,
    modelId: 'local_fs',
    isPaid: false,
    capabilities: ['private_storage', 'atomic_write', 'byte_range'],
  },
  {
    providerKey: 'shopify_files',
    displayName: 'Shopify Files CDN',
    category: ProviderCategory.STORAGE,
    modelId: 'graphql-admin-2025-01',
    isPaid: false,
    capabilities: ['public_storefront_media', 'staged_upload'],
  },
  {
    providerKey: 'youtube_data_api',
    displayName: 'YouTube Data API v3',
    category: ProviderCategory.PUBLISHING,
    modelId: 'youtube-v3-oauth',
    isPaid: false,
    capabilities: ['oauth', 'video_upload', 'scheduled_publish'],
  },
];

@Injectable()
export class ProvidersService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    await this.ensureDefaultProviders();
  }

  async ensureDefaultProviders(): Promise<void> {
    const env = getEnv();
    for (const def of DEFAULT_PROVIDERS) {
      const existing = await this.prisma.providerConfiguration.findUnique({
        where: { providerKey: def.providerKey },
      });
      if (!existing) {
        const initialEnabled =
          def.providerKey === 'edge_tts' ||
          def.providerKey === 'ffmpeg_renderer' ||
          def.providerKey === 'local_storage' ||
          def.providerKey === 'manual_motion_import' ||
          def.providerKey === 'pollinations_free' ||
          (def.providerKey === 'gemini_story' && Boolean(env.GEMINI_API_KEY));

        await this.prisma.providerConfiguration.create({
          data: {
            providerKey: def.providerKey,
            displayName: def.displayName,
            category: def.category,
            modelId: def.modelId,
            enabled: initialEnabled && (!def.isPaid || env.ALLOW_PAID_APIS),
            isPaid: def.isPaid,
            capabilitiesJson: def.capabilities as Prisma.InputJsonValue,
            healthState: this.computeInitialHealth(def.providerKey, initialEnabled),
            lastHealthMessage: 'Initialized; run diagnostic test to verify live connectivity.',
          },
        });
      } else if (existing.providerKey === 'gemini_story' && existing.modelId === 'gemini-2.5-flash') {
        await this.prisma.providerConfiguration.update({
          where: { id: existing.id },
          data: { modelId: env.GEMINI_STORY_MODEL },
        });
      }
    }
  }

  private computeInitialHealth(providerKey: string, enabled: boolean): ProviderHealthState {
    const env = getEnv();
    if (!enabled) return ProviderHealthState.DISABLED;
    if (providerKey.startsWith('gemini_') && !env.GEMINI_API_KEY) {
      return ProviderHealthState.NOT_CONFIGURED;
    }
    if (
      providerKey === 'shopify_files' &&
      (!env.SHOPIFY_STORE_DOMAIN || !env.SHOPIFY_CLIENT_ID || !env.SHOPIFY_CLIENT_SECRET)
    ) {
      return ProviderHealthState.NOT_CONFIGURED;
    }
    if (providerKey === 'youtube_data_api' && (!env.YOUTUBE_CLIENT_ID || !env.YOUTUBE_CLIENT_SECRET)) {
      return ProviderHealthState.NOT_CONFIGURED;
    }
    return ProviderHealthState.NOT_CONFIGURED;
  }

  async listProviders() {
    const rows = await this.prisma.providerConfiguration.findMany({
      orderBy: [{ category: 'asc' }, { displayName: 'asc' }],
    });
    // Never return encryptedSecretsJson
    return rows.map((r) => ({
      id: r.id,
      providerKey: r.providerKey,
      displayName: r.displayName,
      category: r.category,
      modelId: r.modelId,
      enabled: r.enabled,
      isPaid: r.isPaid,
      capabilities: r.capabilitiesJson,
      timeoutMs: r.timeoutMs,
      concurrencyLimit: r.concurrencyLimit,
      healthState: r.healthState,
      lastHealthMessage: r.lastHealthMessage,
      lastCheckedAt: r.lastCheckedAt?.toISOString() ?? null,
    }));
  }

  async getHealthSummary() {
    const rows = await this.prisma.providerConfiguration.findMany({
      orderBy: { category: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      providerKey: r.providerKey,
      name: r.displayName,
      category: r.category,
      status: r.healthState,
      model: r.modelId,
      endpointNote: r.lastHealthMessage ?? 'Not tested yet',
      enabled: r.enabled,
      isPaid: r.isPaid,
      lastCheckedAt: r.lastCheckedAt?.toISOString() ?? null,
    }));
  }

  async updateProvider(
    id: string,
    patch: {
      enabled?: boolean;
      modelId?: string;
      timeoutMs?: number;
      concurrencyLimit?: number;
      secrets?: Record<string, string>;
    }
  ) {
    const env = getEnv();
    const existing = await this.prisma.providerConfiguration.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        { code: 'PROVIDER_NOT_FOUND', message: 'Provider configuration not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    if (patch.enabled === true && existing.isPaid && !env.ALLOW_PAID_APIS) {
      throw new DomainException(
        {
          code: 'PAID_APIS_DISABLED',
          message: 'Paid AI APIs are disabled by policy (ALLOW_PAID_APIS=false).',
          retryable: false,
        },
        HttpStatus.FORBIDDEN
      );
    }

    let encryptedSecretsJson = existing.encryptedSecretsJson;
    if (patch.secrets && Object.keys(patch.secrets).length > 0) {
      const current = existing.encryptedSecretsJson
        ? decryptSecretJson<Record<string, string>>(existing.encryptedSecretsJson, env.APP_ENCRYPTION_KEY)
        : {};
      encryptedSecretsJson = encryptSecretJson(
        { ...current, ...patch.secrets },
        env.APP_ENCRYPTION_KEY
      );
    }

    const updated = await this.prisma.providerConfiguration.update({
      where: { id },
      data: {
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(patch.modelId !== undefined ? { modelId: patch.modelId } : {}),
        ...(patch.timeoutMs !== undefined ? { timeoutMs: patch.timeoutMs } : {}),
        ...(patch.concurrencyLimit !== undefined ? { concurrencyLimit: patch.concurrencyLimit } : {}),
        encryptedSecretsJson,
      },
    });

    return {
      id: updated.id,
      providerKey: updated.providerKey,
      displayName: updated.displayName,
      enabled: updated.enabled,
      modelId: updated.modelId,
      healthState: updated.healthState,
    };
  }

  async getProviderApiKey(providerKey: string, envFallback: string): Promise<string | null> {
    const env = getEnv();
    const row = await this.prisma.providerConfiguration.findUnique({
      where: { providerKey },
    });
    if (row?.encryptedSecretsJson) {
      try {
        const decrypted = decryptSecretJson<Record<string, string>>(
          row.encryptedSecretsJson,
          env.APP_ENCRYPTION_KEY
        );
        if (decrypted.apiKey) return decrypted.apiKey;
      } catch {
        // Ignore corrupt secret and fall back to env
      }
    }
    return envFallback || null;
  }

  async testProvider(id: string) {
    const env = getEnv();
    const provider = await this.prisma.providerConfiguration.findUnique({ where: { id } });
    if (!provider) {
      throw new DomainException(
        { code: 'PROVIDER_NOT_FOUND', message: 'Provider configuration not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    let state: ProviderHealthState = ProviderHealthState.NOT_CONFIGURED;
    let message = 'Not configured.';

    if (!provider.enabled) {
      state = ProviderHealthState.DISABLED;
      message = provider.isPaid && !env.ALLOW_PAID_APIS
        ? 'Disabled by ALLOW_PAID_APIS=false policy.'
        : 'Provider is disabled.';
    } else if (provider.providerKey === 'ffmpeg_renderer') {
      try {
        const [ff, fp] = await Promise.all([
          execFileAsync(env.FFMPEG_PATH, ['-version'], { timeout: 5000 }),
          execFileAsync(env.FFPROBE_PATH, ['-version'], { timeout: 5000 }),
        ]);
        state = ProviderHealthState.AVAILABLE;
        message = `${ff.stdout.split(/\r?\n/)[0]} | ${fp.stdout.split(/\r?\n/)[0]}`;
      } catch (err) {
        state = ProviderHealthState.UNAVAILABLE;
        message = err instanceof Error ? err.message : 'FFmpeg/FFprobe binary not found.';
      }
    } else if (provider.providerKey === 'local_storage') {
      try {
        await fs.mkdir(env.LOCAL_STORAGE_ROOT, { recursive: true });
        await fs.access(env.LOCAL_STORAGE_ROOT);
        state = ProviderHealthState.AVAILABLE;
        message = 'Local private workspace is writable.';
      } catch (err) {
        state = ProviderHealthState.UNAVAILABLE;
        message = err instanceof Error ? err.message : 'Local workspace not accessible.';
      }
    } else if (provider.providerKey === 'edge_tts') {
      try {
        await execFileAsync(env.EDGE_TTS_PATH, ['--help'], { timeout: 5000 });
        state = ProviderHealthState.AVAILABLE;
        message = 'Edge TTS CLI is available.';
      } catch (err) {
        state = ProviderHealthState.UNAVAILABLE;
        message = err instanceof Error ? err.message : 'edge-tts CLI not found.';
      }
    } else if (provider.providerKey.startsWith('gemini_')) {
      const apiKey = await this.getProviderApiKey(provider.providerKey, env.GEMINI_API_KEY);
      if (!apiKey) {
        state = ProviderHealthState.NOT_CONFIGURED;
        message = 'GEMINI_API_KEY is not configured.';
      } else {
        try {
          const resp = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
            { signal: AbortSignal.timeout(8000) }
          );
          if (resp.ok) {
            state = ProviderHealthState.AVAILABLE;
            message = 'Gemini API reachable and key accepted.';
          } else if (resp.status === 429) {
            state = ProviderHealthState.RATE_LIMITED;
            message = 'Gemini API returned 429 Rate Limited.';
          } else {
            state = ProviderHealthState.UNAVAILABLE;
            message = `Gemini API returned HTTP ${resp.status}.`;
          }
        } catch (err) {
          state = ProviderHealthState.UNAVAILABLE;
          message = err instanceof Error ? err.message : 'Failed to reach Gemini API.';
        }
      }
    } else if (provider.providerKey === 'shopify_files') {
      if (!env.SHOPIFY_STORE_DOMAIN || !env.SHOPIFY_CLIENT_ID || !env.SHOPIFY_CLIENT_SECRET) {
        state = ProviderHealthState.NOT_CONFIGURED;
        message = 'Shopify store domain or client credentials are not configured.';
      } else {
        try {
          const tokenResp = await fetch(
            `https://${env.SHOPIFY_STORE_DOMAIN}/admin/oauth/access_token`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                client_id: env.SHOPIFY_CLIENT_ID,
                client_secret: env.SHOPIFY_CLIENT_SECRET,
                grant_type: 'client_credentials',
              }),
              signal: AbortSignal.timeout(8000),
            }
          );
          if (tokenResp.ok) {
            state = ProviderHealthState.AVAILABLE;
            message = 'Shopify client credentials verified.';
          } else {
            state = ProviderHealthState.UNAVAILABLE;
            message = `Shopify auth returned HTTP ${tokenResp.status}.`;
          }
        } catch (err) {
          state = ProviderHealthState.UNAVAILABLE;
          message = err instanceof Error ? err.message : 'Shopify connection failed.';
        }
      }
    } else if (provider.providerKey === 'youtube_data_api') {
      if (!env.YOUTUBE_CLIENT_ID || !env.YOUTUBE_CLIENT_SECRET) {
        state = ProviderHealthState.NOT_CONFIGURED;
        message = 'YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET not configured.';
      } else {
        const connectedCount = await this.prisma.youTubeChannel.count({
          where: { connectionStatus: 'CONNECTED' },
        });
        state = connectedCount > 0 ? ProviderHealthState.AVAILABLE : ProviderHealthState.DEGRADED;
        message =
          connectedCount > 0
            ? `${connectedCount} YouTube channel(s) connected.`
            : 'OAuth client configured; no YouTube channel connected yet.';
      }
    } else if (provider.providerKey === 'manual_motion_import') {
      state = ProviderHealthState.AVAILABLE;
      message = 'Manual motion clip import is ready.';
    } else if (provider.providerKey === 'pollinations_free') {
      try {
        const resp = await fetch(
          'https://image.pollinations.ai/prompt/test?width=64&height=64&nologo=true',
          { signal: AbortSignal.timeout(10000) }
        );
        state = resp.ok ? ProviderHealthState.AVAILABLE : ProviderHealthState.DEGRADED;
        message = resp.ok
          ? 'Pollinations Free Image API is reachable.'
          : `Pollinations returned HTTP ${resp.status}.`;
      } catch (err) {
        state = ProviderHealthState.UNAVAILABLE;
        message = err instanceof Error ? err.message : 'Pollinations unreachable.';
      }
    }

    const updated = await this.prisma.providerConfiguration.update({
      where: { id },
      data: {
        healthState: state,
        lastHealthMessage: message,
        lastCheckedAt: new Date(),
      },
    });

    return {
      id: updated.id,
      providerKey: updated.providerKey,
      healthState: updated.healthState,
      lastHealthMessage: updated.lastHealthMessage,
      lastCheckedAt: updated.lastCheckedAt?.toISOString(),
    };
  }
}
