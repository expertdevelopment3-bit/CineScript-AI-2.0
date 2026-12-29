import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { RenderKind } from '@prisma/client';
import { DomainException } from '../../common/errors/domain.exception';
import { HardwareAuditService } from '../../providers/hardware-audit.service';
import { ComfyUiProvider } from './comfyui.provider';
import { MotionGenerationRequest, MotionGenerationResult } from './ai-provider.types';
import { RemoteGpuMotionProvider } from './remote-gpu-motion.provider';

@Injectable()
export class MotionProviderRegistry {
  constructor(
    private readonly comfyUi: ComfyUiProvider,
    private readonly hardwareAudit: HardwareAuditService,
    @Optional() private readonly remoteGpu?: RemoteGpuMotionProvider
  ) {}

  async assertMotionModeSupported(renderMode: RenderKind): Promise<{
    providerKey: string;
    isGenuineAiMotion: boolean;
    label: string;
  }> {
    if (renderMode === RenderKind.AI_MOTION) {
      if (this.remoteGpu && (await this.remoteGpu.isAvailable())) {
        return {
          providerKey: this.remoteGpu.providerKey,
          isGenuineAiMotion: true,
          label: this.remoteGpu.displayName,
        };
      }
      const comfyUp = await this.comfyUi.isAvailable();
      if (comfyUp) {
        return {
          providerKey: this.comfyUi.providerKey,
          isGenuineAiMotion: true,
          label: this.comfyUi.displayName,
        };
      }

      const audit = await this.hardwareAudit.runAudit();
      throw new DomainException(
        {
          code: 'MOTION_PROVIDER_UNAVAILABLE',
          message:
            `MOTION_PROVIDER_UNAVAILABLE: No real AI image-to-video provider is configured or reachable (REMOTE_GPU_VIDEO_URL and COMFYUI_URL are unset/unreachable, and local hardware lacks an NVIDIA CUDA GPU). ` +
            `${audit.summary} ` +
            `FFmpeg zoompan is NOT a substitute for genuine AI motion.`,
          retryable: false,
          stage: 'MOTION_ASSET_GENERATION',
        },
        HttpStatus.PRECONDITION_FAILED
      );
    }

    if (renderMode === RenderKind.RIG_ANIMATION) {
      return {
        providerKey: 'canvas_rig_fallback',
        isGenuineAiMotion: false,
        label: 'Lightweight 2D Canvas Fallback (Not AI Video Diffusion)',
      };
    }

    return {
      providerKey: 'ffmpeg_animatic',
      isGenuineAiMotion: false,
      label: 'Cinematic Storyboard Animatic (AI Keyframes + Camera Motion)',
    };
  }

  async generateAiMotionClip(req: MotionGenerationRequest): Promise<MotionGenerationResult> {
    if (this.remoteGpu && (await this.remoteGpu.isAvailable())) {
      return this.remoteGpu.generateMotionClip(req);
    }
    return this.comfyUi.generateMotionClip(req);
  }
}
