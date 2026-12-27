/**
 * Centralized API Client for CineScript AI 2.0
 *
 * Production Backend Contract:
 *   Separate NestJS + PostgreSQL + Prisma service (initially exposed over ngrok HTTPS).
 *   In this Vite preview runtime, read `import.meta.env.VITE_API_BASE_URL`.
 *   When exporting to Next.js App Router, map this to `process.env.NEXT_PUBLIC_API_BASE_URL`.
 *
 * Security Rules:
 *   - No Gemini, Shopify, or YouTube API secrets in browser code.
 *   - All AI generation and publishing requests go through NestJS server routes.
 *   - Replace the mock adapter methods below with real `fetch` calls when the backend is live.
 */

import {
  DEMO_ACTIVITY,
  DEMO_CAMPAIGNS,
  DEMO_CHANNELS,
  DEMO_CHARACTERS,
  DEMO_JOBS,
  DEMO_MEDIA_ASSETS,
  DEMO_PROJECTS,
  DEMO_PROVIDER_HEALTH,
  DEMO_PUBLICATIONS,
  DEMO_SCENES,
} from '../data/demo-fixtures';
import type {
  ActivityEvent,
  ApiResponse,
  ApproveRevisionRequest,
  CharacterProfile,
  CreateQuickShortRequest,
  MediaAsset,
  ProductionJob,
  ProjectSummary,
  ProviderHealth,
  RegenerateTargetRequest,
  SceneItem,
  ScheduledPublication,
  SchedulePublishRequest,
  StoryCampaign,
  YouTubeChannel,
} from '../types/studio';

export interface ApiClientConfig {
  baseUrl: string;
  useMockAdapter: boolean;
}

const DEFAULT_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'https://demo-disabled.invalid';

function wrapResponse<T>(data: T, adapter: 'mock_demo' | 'nestjs_api'): ApiResponse<T> {
  return {
    data,
    meta: {
      adapter,
      timestamp: new Date().toISOString(),
      requestId: `req_${Math.random().toString(36).slice(2, 10)}`,
    },
  };
}

async function requestNestApi<T>(
  config: ApiClientConfig,
  path: string,
  init?: RequestInit
): Promise<ApiResponse<T>> {
  const url = `${config.baseUrl.replace(/\/$/, '')}${path}`;
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'ngrok-skip-browser-warning': 'true',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`NestJS API error (${response.status}): ${body || response.statusText}`);
  }

  const json = (await response.json()) as T;
  return wrapResponse(json, 'nestjs_api');
}

export const API_ENDPOINTS = {
  dashboard: '/dashboard/summary',
  projects: '/projects',
  quickShorts: '/shorts',
  campaigns: '/stories/campaigns',
  characters: '/characters',
  scenes: '/scenes',
  regenerate: '/production/regenerate',
  media: '/media/assets',
  jobs: '/production/jobs',
  calendar: '/publishing/schedule',
  channels: '/channels/youtube',
  approvals: '/approvals',
  diagnostics: '/system/diagnostics',
} as const;

export function createStudioApi(overrides?: Partial<ApiClientConfig>) {
  const config: ApiClientConfig = {
    baseUrl: overrides?.baseUrl || DEFAULT_BASE_URL,
    useMockAdapter: overrides?.useMockAdapter ?? true,
  };

  const delay = (ms = 180) => new Promise((resolve) => setTimeout(resolve, ms));

  return {
    config,

    async getDashboardSnapshot(): Promise<
      ApiResponse<{
        projects: ProjectSummary[];
        jobs: ProductionJob[];
        publications: ScheduledPublication[];
        activity: ActivityEvent[];
        providers: ProviderHealth[];
      }>
    > {
      if (!config.useMockAdapter) {
        return requestNestApi(config, API_ENDPOINTS.dashboard);
      }
      await delay(140);
      return wrapResponse(
        {
          projects: DEMO_PROJECTS,
          jobs: DEMO_JOBS,
          publications: DEMO_PUBLICATIONS,
          activity: DEMO_ACTIVITY,
          providers: DEMO_PROVIDER_HEALTH,
        },
        'mock_demo'
      );
    },

    async getProjects(): Promise<ApiResponse<ProjectSummary[]>> {
      if (!config.useMockAdapter) return requestNestApi(config, API_ENDPOINTS.projects);
      await delay(100);
      return wrapResponse(DEMO_PROJECTS, 'mock_demo');
    },

    async getCampaigns(): Promise<ApiResponse<StoryCampaign[]>> {
      if (!config.useMockAdapter) return requestNestApi(config, API_ENDPOINTS.campaigns);
      await delay(100);
      return wrapResponse(DEMO_CAMPAIGNS, 'mock_demo');
    },

    async getCharacters(): Promise<ApiResponse<CharacterProfile[]>> {
      if (!config.useMockAdapter) return requestNestApi(config, API_ENDPOINTS.characters);
      await delay(100);
      return wrapResponse(DEMO_CHARACTERS, 'mock_demo');
    },

    async getScenes(): Promise<ApiResponse<SceneItem[]>> {
      if (!config.useMockAdapter) return requestNestApi(config, API_ENDPOINTS.scenes);
      await delay(100);
      return wrapResponse(DEMO_SCENES, 'mock_demo');
    },

    async getMediaAssets(): Promise<ApiResponse<MediaAsset[]>> {
      if (!config.useMockAdapter) return requestNestApi(config, API_ENDPOINTS.media);
      await delay(100);
      return wrapResponse(DEMO_MEDIA_ASSETS, 'mock_demo');
    },

    async getProductionJobs(): Promise<ApiResponse<ProductionJob[]>> {
      if (!config.useMockAdapter) return requestNestApi(config, API_ENDPOINTS.jobs);
      await delay(100);
      return wrapResponse(DEMO_JOBS, 'mock_demo');
    },

    async getPublications(): Promise<ApiResponse<ScheduledPublication[]>> {
      if (!config.useMockAdapter) return requestNestApi(config, API_ENDPOINTS.calendar);
      await delay(100);
      return wrapResponse(DEMO_PUBLICATIONS, 'mock_demo');
    },

    async getChannels(): Promise<ApiResponse<YouTubeChannel[]>> {
      if (!config.useMockAdapter) return requestNestApi(config, API_ENDPOINTS.channels);
      await delay(100);
      return wrapResponse(DEMO_CHANNELS, 'mock_demo');
    },

    // Mutating backend contract methods
    async createQuickShort(payload: CreateQuickShortRequest): Promise<ApiResponse<{ jobId: string }>> {
      if (!config.useMockAdapter) {
        return requestNestApi(config, API_ENDPOINTS.quickShorts, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      await delay(280);
      return wrapResponse({ jobId: `job_short_${Date.now().toString().slice(-4)}` }, 'mock_demo');
    },

    async requestSelectiveRegeneration(
      payload: RegenerateTargetRequest
    ): Promise<ApiResponse<{ queuedJobId: string; invalidatedRevision: boolean }>> {
      if (!config.useMockAdapter) {
        return requestNestApi(config, API_ENDPOINTS.regenerate, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      await delay(220);
      return wrapResponse(
        {
          queuedJobId: `job_regen_${Date.now().toString().slice(-4)}`,
          invalidatedRevision: true,
        },
        'mock_demo'
      );
    },

    async approveRevision(
      payload: ApproveRevisionRequest
    ): Promise<ApiResponse<{ approved: boolean; revision: number }>> {
      if (!config.useMockAdapter) {
        return requestNestApi(config, API_ENDPOINTS.approvals, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      await delay(180);
      return wrapResponse({ approved: true, revision: payload.expectedRevision }, 'mock_demo');
    },

    async schedulePublication(
      payload: SchedulePublishRequest
    ): Promise<ApiResponse<{ publicationId: string; status: string }>> {
      if (!config.useMockAdapter) {
        return requestNestApi(config, API_ENDPOINTS.calendar, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      await delay(200);
      return wrapResponse(
        { publicationId: `pub_${Date.now().toString().slice(-4)}`, status: 'scheduled' },
        'mock_demo'
      );
    },

    async testBackendConnection(): Promise<{ reachable: boolean; message: string }> {
      if (config.useMockAdapter) {
        await delay(200);
        return {
          reachable: false,
          message: 'Mock API adapter is active. Disable demo mode and set a live ngrok NestJS URL to probe the backend.',
        };
      }
      try {
        await requestNestApi(config, API_ENDPOINTS.diagnostics);
        return { reachable: true, message: `Connected to NestJS backend at ${config.baseUrl}` };
      } catch (err) {
        return {
          reachable: false,
          message: err instanceof Error ? err.message : 'Unable to reach NestJS endpoint.',
        };
      }
    },
  };
}
