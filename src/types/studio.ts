export type AppRoute =
  | 'dashboard'
  | 'quick-shorts'
  | 'story-studio'
  | 'characters'
  | 'scene-editor'
  | 'media-library'
  | 'queue'
  | 'calendar'
  | 'channels'
  | 'settings';

export type ApprovalStatus = 'draft' | 'pending_review' | 'approved' | 'invalidated' | 'rejected';

export type RenderKind = 'none' | 'animatic_preview' | 'motion_render';

export type JobStatus = 'queued' | 'running' | 'paused' | 'failed' | 'cancelled' | 'completed';

export type GenerationStage =
  | 'script_synthesis'
  | 'character_refs'
  | 'scene_imaging'
  | 'voice_synthesis'
  | 'motion_generation'
  | 'assembly_muxing'
  | 'quality_check';

export type SpeciesType = 'human' | 'animal' | 'fantasy' | 'robot' | 'mythical' | 'other';

export type StorageProvider = 'local_private' | 'shopify_files';

export type MediaAssetType = 'image' | 'audio' | 'motion_clip' | 'subtitle' | 'final_video';

export type NarrativeMode = 'narration' | 'multi_character_dialogue';

export interface RevisionApproval {
  revision: number;
  status: ApprovalStatus;
  approvedBy?: string;
  approvedAt?: string;
  notes?: string;
  invalidationReason?: string;
}

export interface ProjectSummary {
  id: string;
  title: string;
  format: 'short_9_16' | 'feature_16_9';
  language: string;
  channelId: string;
  status: 'draft' | 'in_production' | 'awaiting_approval' | 'approved' | 'scheduled' | 'published' | 'failed';
  renderKind: RenderKind;
  isDemoData: boolean;
  revision: number;
  approval: RevisionApproval;
  sceneCount: number;
  completedScenes: number;
  durationSeconds: number;
  thumbnailUrl: string;
  updatedAt: string;
}

export interface DialogueLine {
  id: string;
  speakerId: string;
  text: string;
  language: 'en' | 'ur' | 'ar' | 'hi' | 'es' | 'fr';
  isRtl: boolean;
  emotion: string;
  audioDurationSec: number;
  audioReady: boolean;
  status: 'ready' | 'pending' | 'failed' | 'regenerating';
}

export interface SceneItem {
  id: string;
  projectId: string;
  index: number;
  title: string;
  durationSeconds: number;
  thumbnailUrl: string;
  backgroundPrompt: string;
  imagePrompt: string;
  motionPrompt: string;
  cameraMovement: 'static' | 'slow_push_in' | 'pan_left' | 'pan_right' | 'crane_up' | 'handheld_drift' | 'dolly_zoom';
  expression: string;
  gesture: string;
  soundEffects: string[];
  narration: string;
  narrationIsRtl: boolean;
  visibleCharacterIds: string[];
  dialogues: DialogueLine[];
  subtitleText: string;
  subtitleIsRtl: boolean;
  imageStatus: 'ready' | 'generating' | 'failed' | 'stale';
  motionStatus: 'ready' | 'animatic_only' | 'generating' | 'failed' | 'stale';
  revision: number;
  lastError?: string;
}

export interface CharacterProfile {
  id: string;
  name: string;
  species: SpeciesType;
  age: string;
  appearance: string;
  personality: string;
  referenceImages: string[];
  expressions: string[];
  poses: string[];
  voiceProvider: 'elevenlabs' | 'openai_tts' | 'azure_neural' | 'local_piper';
  voiceId: string;
  voiceLabel: string;
  consistencyLocked: boolean;
  seedTag: string;
  notes: string;
  updatedAt: string;
}

export interface StoryChapter {
  id: string;
  number: number;
  title: string;
  summary: string;
  scriptBody: string;
  isRtl: boolean;
  sceneTarget: number;
  continuityNotes: string;
  storyApproval: RevisionApproval;
  visualApproval: RevisionApproval;
  videoApproval: RevisionApproval;
  revision: number;
  updatedAt: string;
}

export interface StoryCampaign {
  id: string;
  title: string;
  genre: string;
  language: string;
  synopsis: string;
  channelId: string;
  continuityBible: string;
  chapters: StoryChapter[];
  revision: number;
  updatedAt: string;
}

export interface ProductionJob {
  id: string;
  projectId: string;
  projectName: string;
  stage: GenerationStage;
  status: JobStatus;
  progressPercent: number;
  elapsedSeconds: number;
  completedScenes: number;
  totalScenes: number;
  providerModel: string;
  promptTokens: number;
  completionTokens: number;
  errorMessage?: string;
  failedStep?: string;
  retryable: boolean;
  isDemoData: boolean;
  renderKind: RenderKind;
  startedAt: string;
  updatedAt: string;
}

export interface MediaAsset {
  id: string;
  projectId: string;
  projectName: string;
  filename: string;
  type: MediaAssetType;
  storageProvider: StorageProvider;
  fileSizeBytes: number;
  dimensions?: string;
  durationSeconds?: number;
  processingStatus: 'ready' | 'processing' | 'failed' | 'queued';
  previewUrl?: string;
  mimeType: string;
  isDemoData: boolean;
  createdAt: string;
}

export interface ScheduledPublication {
  id: string;
  projectId: string;
  projectName: string;
  channelId: string;
  channelName: string;
  scheduledAt: string; // ISO UTC
  status: 'scheduled' | 'published' | 'blocked_unapproved' | 'failed';
  approvalStatus: ApprovalStatus;
  renderKind: RenderKind;
  youtubeVideoId?: string;
  visibility: 'public' | 'unlisted' | 'private';
  thumbnailUrl: string;
  isDemoData: boolean;
}

export interface YouTubeChannel {
  id: string;
  handle: string;
  title: string;
  subscribers: number;
  connectionStatus: 'connected' | 'token_expiring' | 'disconnected';
  defaultLanguage: string;
  defaultVisibility: 'public' | 'unlisted' | 'private';
  defaultCategory: string;
  defaultTags: string[];
  autoDisclosureAiContent: boolean;
  lastSyncedAt: string;
  avatarInitials: string;
}

export interface ProviderHealth {
  id: string;
  name: string;
  category: 'LLM' | 'Image' | 'Motion' | 'Voice' | 'Storage' | 'Publishing';
  status: 'operational' | 'degraded' | 'offline' | 'mocked';
  model: string;
  endpointNote: string;
  latencyMs?: number;
}

export interface ActivityEvent {
  id: string;
  actor: string;
  action: string;
  target: string;
  timestamp: string;
  kind: 'approval' | 'generation' | 'failure' | 'publish' | 'edit';
}

export interface QuickShortDraft {
  topic: string;
  outputLanguage: string;
  durationSeconds: 60 | 90 | 120;
  artStyle: string;
  narrativeMode: NarrativeMode;
  channelId: string;
  scriptText: string;
  selectedCharacterIds: string[];
  renderKind: RenderKind;
  approval: RevisionApproval;
  revision: number;
}

export interface StudioSettings {
  apiBaseUrl: string;
  useMockAdapter: boolean;
  defaultTimezone: string;
  aiProviders: {
    scriptModel: string;
    imageModel: string;
    motionModel: string;
    voiceProvider: string;
  };
  storage: {
    primaryProvider: StorageProvider;
    localPrivateRoot: string;
    shopifyDomain: string;
    shopifyFilesEnabled: boolean;
  };
  rendering: {
    resolution: '1080x1920' | '1920x1080' | '1440x2560';
    fps: 24 | 30;
    codec: 'h264' | 'h265';
    burnSubtitles: boolean;
  };
  usageLimits: {
    dailyTokenBudget: number;
    maxConcurrentJobs: number;
    monthlyRenderLimitMinutes: number;
  };
}

// API Contract Request / Response types for the separate NestJS + Prisma backend
export interface ApiResponse<T> {
  data: T;
  meta: {
    adapter: 'mock_demo' | 'nestjs_api';
    timestamp: string;
    requestId: string;
  };
}

export interface CreateQuickShortRequest {
  topic: string;
  outputLanguage: string;
  durationSeconds: 60 | 90 | 120;
  artStyle: string;
  narrativeMode: NarrativeMode;
  channelId: string;
  scriptText: string;
  characterIds: string[];
}

export interface RegenerateTargetRequest {
  projectId: string;
  sceneId: string;
  target: 'scene' | 'image' | 'dialogue' | 'motion';
  dialogueId?: string;
  promptOverride?: string;
}

export interface ApproveRevisionRequest {
  entityType: 'project' | 'story' | 'visual' | 'video';
  entityId: string;
  expectedRevision: number;
  notes?: string;
}

export interface SchedulePublishRequest {
  projectId: string;
  channelId: string;
  scheduledAtUtc: string;
  visibility: 'public' | 'unlisted' | 'private';
  expectedRevision: number;
}
