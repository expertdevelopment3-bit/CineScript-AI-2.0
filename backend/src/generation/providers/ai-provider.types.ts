export type GenerationStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

export interface ProviderProgressEvent {
  progressPercent: number;
  stage: string;
  message: string;
}

export interface ImageGenerationRequest {
  prompt: string;
  negativePrompt?: string;
  width: number;
  height: number;
  seed: number;
  stylePreset: string;
  referenceImagePath?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  onProgress?: (ev: ProviderProgressEvent) => void;
}

export interface ImageGenerationResult {
  buffer: Buffer;
  mimeType: string;
  providerKey: string;
  modelId: string;
  seed: number;
}

export interface IImageGenerationProvider {
  readonly providerKey: string;
  readonly displayName: string;
  readonly isPaid: boolean;
  isAvailable(): Promise<boolean>;
  generateImage(req: ImageGenerationRequest): Promise<ImageGenerationResult>;
}

export interface MotionGenerationRequest {
  keyframeImagePath: string;
  prompt: string;
  negativePrompt?: string;
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
  seed: number;
  cameraMovement?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  onProgress?: (ev: ProviderProgressEvent) => void;
}

export interface MotionGenerationResult {
  videoPath: string;
  providerKey: string;
  modelId: string;
  durationSeconds: number;
  isGenuineAiMotion: boolean;
}

export interface IMotionGenerationProvider {
  readonly providerKey: string;
  readonly displayName: string;
  readonly isPaid: boolean;
  readonly isGenuineAiMotion: boolean;
  isAvailable(): Promise<boolean>;
  generateMotionClip(req: MotionGenerationRequest): Promise<MotionGenerationResult>;
}
