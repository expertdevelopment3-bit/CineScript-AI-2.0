/**
 * Centralized API Client for CineScript AI 2.0
 * Connects strictly to the NestJS + PostgreSQL + Prisma backend.
 * Zero mock data or fallback fixtures.
 */

export const DEFAULT_API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api/v1';

export class ApiError extends Error {
  status: number;
  code: string;
  retryable: boolean;
  jobId?: string;
  stage?: string;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    retryable?: boolean;
    jobId?: string;
    stage?: string;
  }) {
    super(params.message);
    this.status = params.status;
    this.code = params.code;
    this.retryable = params.retryable ?? false;
    this.jobId = params.jobId;
    this.stage = params.stage;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem('cs_auth_token');
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem('cs_auth_token', token);
    else localStorage.removeItem('cs_auth_token');
  } catch {
    // ignore storage errors
  }
}

async function apiFetch<T>(
  baseUrl: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const cleanBase = baseUrl.replace(/\/$/, '');
  const url = `${cleanBase}${path}`;
  const token = getStoredToken();

  const headers: Record<string, string> = {
    'ngrok-skip-browser-warning': 'true',
    ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((init?.headers as Record<string, string>) ?? {}),
  };

  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      credentials: 'include',
      headers,
    });
  } catch (err) {
    throw new ApiError({
      status: 0,
      code: 'BACKEND_DISCONNECTED',
      message: err instanceof Error ? err.message : 'Backend disconnected',
      retryable: true,
    });
  }

  if (!response.ok) {
    let parsed: Record<string, unknown> = {};
    try {
      parsed = (await response.json()) as Record<string, unknown>;
    } catch {
      // ignore non-json error
    }
    throw new ApiError({
      status: response.status,
      code: typeof parsed.code === 'string' ? parsed.code : `HTTP_${response.status}`,
      message:
        typeof parsed.message === 'string'
          ? parsed.message
          : response.statusText || `HTTP ${response.status}`,
      retryable: typeof parsed.retryable === 'boolean' ? parsed.retryable : response.status >= 500,
      jobId: typeof parsed.jobId === 'string' ? parsed.jobId : undefined,
      stage: typeof parsed.stage === 'string' ? parsed.stage : undefined,
    });
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function createStudioApi(baseUrl = DEFAULT_API_BASE_URL) {
  return {
    baseUrl,

    // Auth
    login: (email: string, password: string) =>
      apiFetch<{ token: string; expiresAt: string; user: { id: string; email: string; name: string; role: string } }>(
        baseUrl,
        '/auth/login',
        { method: 'POST', body: JSON.stringify({ email, password }) }
      ),

    logout: () => apiFetch<{ loggedOut: boolean }>(baseUrl, '/auth/logout', { method: 'POST' }),

    me: () =>
      apiFetch<{ user: { id: string; email: string; name: string; role: string } }>(
        baseUrl,
        '/auth/me'
      ),

    // Health
    getHealth: () => apiFetch<{ status: string; timestamp: string }>(baseUrl, '/health'),
    getReadiness: () =>
      apiFetch<{
        status: string;
        timestamp: string;
        checks: Record<string, { ok?: boolean; available?: boolean; version?: string; error?: string }>;
      }>(baseUrl, '/health/readiness'),

    // Dashboard
    getDashboardOverview: () =>
      apiFetch<{
        counters: {
          totalProjects: number;
          activeProjects: number;
          generationJobs: number;
          failedJobs: number;
          motionRendersReady: number;
          scheduledUploads: number;
        };
        projects: any[];
        jobs: any[];
        publications: any[];
        activity: any[];
        providers: any[];
      }>(baseUrl, '/dashboard/overview'),

    // Projects
    getProjects: () => apiFetch<any[]>(baseUrl, '/projects'),
    createProject: (payload: any) =>
      apiFetch<any>(baseUrl, '/projects', { method: 'POST', body: JSON.stringify(payload) }),
    getProject: (id: string) => apiFetch<any>(baseUrl, `/projects/${id}`),

    // Stories & Quick Shorts
    getStories: () => apiFetch<any[]>(baseUrl, '/stories'),
    createStory: (payload: any) =>
      apiFetch<any>(baseUrl, '/stories', { method: 'POST', body: JSON.stringify(payload) }),
    analyzeStory: (id: string) =>
      apiFetch<{ jobId: string; status: string; stage: string; progress: number }>(
        baseUrl,
        `/stories/${id}/analyze`,
        { method: 'POST' }
      ),
    approveStory: (id: string, notes?: string) =>
      apiFetch<any>(baseUrl, `/stories/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ notes }),
      }),

    getHardwareAudit: () => apiFetch<any>(baseUrl, '/providers/hardware-audit'),
    createQuickShort: (payload: any) =>
      apiFetch<{ projectId: string; storyId: string; jobId: string; status: string; stage: string; progress: number }>(
        baseUrl,
        '/shorts',
        { method: 'POST', body: JSON.stringify(payload) }
      ),
    getQuickShort: (projectId: string) => apiFetch<any>(baseUrl, `/shorts/${projectId}`),
    renderQuickShort: (projectId: string, renderMode: 'ANIMATIC' | 'AI_MOTION' = 'ANIMATIC') =>
      apiFetch<{ jobId: string; status: string; stage: string; progress: number }>(
        baseUrl,
        `/shorts/${projectId}/render`,
        { method: 'POST', body: JSON.stringify({ renderMode }) }
      ),
    regenerateQuickShort: (
      projectId: string,
      renderMode: 'ANIMATIC' | 'AI_MOTION' | 'RIG_ANIMATION' = 'RIG_ANIMATION'
    ) =>
      apiFetch<{ jobId: string; status: string; stage: string; progress: number }>(
        baseUrl,
        `/shorts/${projectId}/regenerate`,
        { method: 'POST', body: JSON.stringify({ renderMode }) }
      ),
    approveRender: (renderId: string, notes?: string) =>
      apiFetch<any>(baseUrl, `/renders/${renderId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ notes }),
      }),

    // Chapters
    createChapter: (storyId: string, payload: { title: string; summary?: string; sceneTarget?: number }) =>
      apiFetch<any>(baseUrl, `/stories/${storyId}/chapters`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateChapter: (id: string, payload: any) =>
      apiFetch<any>(baseUrl, `/chapters/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    generateChapter: (id: string) =>
      apiFetch<any>(baseUrl, `/chapters/${id}/generate`, { method: 'POST' }),
    renderChapter: (id: string) =>
      apiFetch<any>(baseUrl, `/chapters/${id}/render`, { method: 'POST' }),

    // Characters
    getCharacters: (storyId?: string) =>
      apiFetch<any[]>(baseUrl, storyId ? `/characters?storyId=${encodeURIComponent(storyId)}` : '/characters'),
    createCharacter: (payload: any) =>
      apiFetch<any>(baseUrl, '/characters', { method: 'POST', body: JSON.stringify(payload) }),
    updateCharacter: (id: string, payload: any) =>
      apiFetch<any>(baseUrl, `/characters/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    generateCharacterReference: (id: string) =>
      apiFetch<any>(baseUrl, `/characters/${id}/generate-reference`, { method: 'POST' }),
    previewCharacterVoice: (id: string, payload?: { text?: string; language?: string }) =>
      apiFetch<{ characterId: string; voice: string; language: string; durationSeconds: number; mimeType: string; audioBase64: string }>(
        baseUrl,
        `/characters/${id}/preview-voice`,
        { method: 'POST', body: JSON.stringify(payload ?? {}) }
      ),
    approveCharacter: (id: string, notes?: string) =>
      apiFetch<any>(baseUrl, `/characters/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ notes }),
      }),

    // Scenes & Dialogue
    getScenes: (projectId?: string) =>
      apiFetch<any[]>(baseUrl, projectId ? `/scenes?projectId=${encodeURIComponent(projectId)}` : '/scenes'),
    updateScene: (id: string, payload: any) =>
      apiFetch<any>(baseUrl, `/scenes/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    regenerateSceneImage: (id: string) =>
      apiFetch<any>(baseUrl, `/scenes/${id}/regenerate-image`, { method: 'POST' }),
    regenerateSceneMotion: (id: string) =>
      apiFetch<any>(baseUrl, `/scenes/${id}/regenerate-motion`, { method: 'POST' }),
    updateDialogue: (id: string, payload: any) =>
      apiFetch<any>(baseUrl, `/dialogue/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    regenerateDialogueAudio: (id: string) =>
      apiFetch<any>(baseUrl, `/dialogue/${id}/regenerate-audio`, { method: 'POST' }),

    // Jobs
    getJobs: () => apiFetch<any[]>(baseUrl, '/jobs'),
    getJob: (id: string) => apiFetch<any>(baseUrl, `/jobs/${id}`),
    getJobEvents: (id: string) => apiFetch<any[]>(baseUrl, `/jobs/${id}/events`),
    retryJob: (id: string) => apiFetch<any>(baseUrl, `/jobs/${id}/retry`, { method: 'POST' }),
    cancelJob: (id: string) => apiFetch<any>(baseUrl, `/jobs/${id}/cancel`, { method: 'POST' }),
    resumeJob: (id: string) => apiFetch<any>(baseUrl, `/jobs/${id}/resume`, { method: 'POST' }),

    // Media
    getMediaAssets: (projectId?: string) =>
      apiFetch<any[]>(baseUrl, projectId ? `/media?projectId=${encodeURIComponent(projectId)}` : '/media'),
    uploadMedia: (formData: FormData) =>
      apiFetch<any>(baseUrl, '/media/upload', { method: 'POST', body: formData }),
    publishMediaToShopify: (id: string) =>
      apiFetch<any>(baseUrl, `/media/${id}/shopify`, { method: 'POST' }),

    // Providers
    getProviders: () => apiFetch<any[]>(baseUrl, '/providers'),
    getProvidersHealth: () => apiFetch<any[]>(baseUrl, '/providers/health'),
    updateProvider: (id: string, payload: any) =>
      apiFetch<any>(baseUrl, `/providers/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    testProvider: (id: string) =>
      apiFetch<any>(baseUrl, `/providers/${id}/test`, { method: 'POST' }),

    // Approvals
    approveRevision: (payload: {
      entityType: 'STORY' | 'VISUAL' | 'VIDEO' | 'CHARACTER' | 'PROJECT';
      entityId: string;
      expectedRevision: number;
      projectId?: string;
      renderId?: string;
      videoSha256?: string;
      notes?: string;
    }) => apiFetch<any>(baseUrl, '/approvals', { method: 'POST', body: JSON.stringify(payload) }),

    // YouTube & Publishing
    getYouTubeChannels: () => apiFetch<any[]>(baseUrl, '/youtube/channels'),
    getYouTubeConnectUrl: () => apiFetch<{ url: string }>(baseUrl, '/youtube/connect'),
    disconnectYouTubeChannel: (id: string) =>
      apiFetch<any>(baseUrl, `/youtube/channels/${id}/disconnect`, { method: 'POST' }),
    updateYouTubeChannelDefaults: (id: string, payload: any) =>
      apiFetch<any>(baseUrl, `/youtube/channels/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    getPublishingSchedule: () => apiFetch<any[]>(baseUrl, '/publishing/schedule'),
    previewMonthlyPlan: (payload: any) =>
      apiFetch<any>(baseUrl, '/publishing/preview', { method: 'POST', body: JSON.stringify(payload) }),
    publishOrSchedule: (payload: any) =>
      apiFetch<any>(baseUrl, '/publishing/publish', { method: 'POST', body: JSON.stringify(payload) }),
  };
}
