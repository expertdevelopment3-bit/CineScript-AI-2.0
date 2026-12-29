import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { DomainException } from '../../common/errors/domain.exception';
import { LocalStorageProvider } from '../../storage/local-storage.provider';
import {
  IImageGenerationProvider,
  IMotionGenerationProvider,
  ImageGenerationRequest,
  ImageGenerationResult,
  MotionGenerationRequest,
  MotionGenerationResult,
} from './ai-provider.types';

/**
 * Local ComfyUI HTTP Provider supporting SDXL/FLUX (image) and Wan 2.1 / LTX-Video (image-to-video)
 * when a ComfyUI server is running on COMFYUI_URL (default http://127.0.0.1:8188).
 */
@Injectable()
export class ComfyUiProvider implements IImageGenerationProvider, IMotionGenerationProvider {
  readonly providerKey = 'comfyui_local';
  readonly displayName = 'ComfyUI Local (SDXL/FLUX/Wan/LTX-Video)';
  readonly isPaid = false;
  readonly isGenuineAiMotion = true;
  private readonly logger = new Logger(ComfyUiProvider.name);

  constructor(private readonly localStorage: LocalStorageProvider) {}

  private getBaseUrl(): string {
    return (process.env.COMFYUI_URL || 'http://127.0.0.1:8188').replace(/\/+$/, '');
  }

  async isAvailable(): Promise<boolean> {
    try {
      const resp = await fetch(`${this.getBaseUrl()}/system_stats`, {
        signal: AbortSignal.timeout(2000),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  async generateImage(req: ImageGenerationRequest): Promise<ImageGenerationResult> {
    const baseUrl = this.getBaseUrl();
    const available = await this.isAvailable();
    if (!available) {
      throw new DomainException(
        {
          code: 'COMFYUI_UNAVAILABLE',
          message: `ComfyUI server is not reachable at ${baseUrl}.`,
          retryable: false,
          stage: 'IMAGE_GENERATION',
        },
        HttpStatus.PRECONDITION_FAILED
      );
    }

    const checkpoint = process.env.COMFYUI_IMAGE_CHECKPOINT || 'animagineXLV31_v31.safetensors';
    const workflow = {
      '3': {
        class_type: 'KSampler',
        inputs: {
          cfg: 7,
          denoise: 1,
          latent_image: ['5', 0],
          model: ['4', 0],
          negative: ['7', 0],
          positive: ['6', 0],
          sampler_name: 'euler_ancestral',
          scheduler: 'normal',
          seed: req.seed,
          steps: 24,
        },
      },
      '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: checkpoint } },
      '5': {
        class_type: 'EmptyLatentImage',
        inputs: { batch_size: 1, height: req.height, width: req.width },
      },
      '6': { class_type: 'CLIPTextEncode', inputs: { clip: ['4', 1], text: req.prompt } },
      '7': {
        class_type: 'CLIPTextEncode',
        inputs: {
          clip: ['4', 1],
          text: req.negativePrompt || 'lowres, bad anatomy, duplicate, extra limbs, text, watermark',
        },
      },
      '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
      '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'cinescript', images: ['8', 0] } },
    };

    const promptId = await this.queueAndWait(baseUrl, workflow, req.timeoutMs ?? 120_000, req.signal);
    const historyResp = await fetch(`${baseUrl}/history/${promptId}`);
    const history = (await historyResp.json()) as Record<string, any>;
    const imgInfo = history[promptId]?.outputs?.['9']?.images?.[0];
    if (!imgInfo?.filename) {
      throw new DomainException(
        {
          code: 'COMFYUI_NO_OUTPUT',
          message: 'ComfyUI completed without an image output.',
          retryable: true,
          stage: 'IMAGE_GENERATION',
        },
        HttpStatus.BAD_GATEWAY
      );
    }

    const viewUrl = `${baseUrl}/view?filename=${encodeURIComponent(imgInfo.filename)}&subfolder=${encodeURIComponent(imgInfo.subfolder || '')}&type=${encodeURIComponent(imgInfo.type || 'output')}`;
    const imgResp = await fetch(viewUrl);
    const buffer = Buffer.from(await imgResp.arrayBuffer());
    return {
      buffer,
      mimeType: 'image/png',
      providerKey: this.providerKey,
      modelId: checkpoint,
      seed: req.seed,
    };
  }

  async generateMotionClip(req: MotionGenerationRequest): Promise<MotionGenerationResult> {
    const baseUrl = this.getBaseUrl();
    const available = await this.isAvailable();
    if (!available) {
      throw new DomainException(
        {
          code: 'AI_MOTION_PROVIDER_UNAVAILABLE',
          message: `ComfyUI server is not reachable at ${baseUrl} for local AI video generation (Wan/LTX-Video).`,
          retryable: false,
          stage: 'MOTION_GENERATION',
        },
        HttpStatus.PRECONDITION_FAILED
      );
    }

    // Upload keyframe to ComfyUI /upload/image
    const keyframeBytes = await fsp.readFile(req.keyframeImagePath);
    const form = new FormData();
    form.append('image', new Blob([keyframeBytes], { type: 'image/png' }), path.basename(req.keyframeImagePath));
    const uploadResp = await fetch(`${baseUrl}/upload/image`, { method: 'POST', body: form });
    if (!uploadResp.ok) {
      throw new DomainException(
        {
          code: 'COMFYUI_UPLOAD_FAILED',
          message: `Failed to upload keyframe to ComfyUI (HTTP ${uploadResp.status}).`,
          retryable: true,
          stage: 'MOTION_GENERATION',
        },
        HttpStatus.BAD_GATEWAY
      );
    }
    const uploaded = (await uploadResp.json()) as { name: string };
    const videoModel = process.env.COMFYUI_VIDEO_MODEL || 'wan2.1_i2v_480p_14B_fp8_e4m3fn.safetensors';
    const clipModel = process.env.COMFYUI_CLIP_MODEL || 'umt5_xxl_fp8_e4m3fn_scaled.safetensors';
    const vaeModel = process.env.COMFYUI_VAE_MODEL || 'wan_2.1_vae.safetensors';
    const numFrames = Math.max(17, Math.min(121, Math.round(req.durationSeconds * 16) + 1));

    const i2vWorkflow = {
      '1': { class_type: 'LoadImage', inputs: { image: uploaded.name } },
      '2': { class_type: 'UNETLoader', inputs: { unet_name: videoModel, weight_dtype: 'fp8_e4m3fn' } },
      '3': { class_type: 'CLIPLoader', inputs: { clip_name: clipModel, type: 'wan' } },
      '4': { class_type: 'VAELoader', inputs: { vae_name: vaeModel } },
      '5': { class_type: 'CLIPTextEncode', inputs: { clip: ['3', 0], text: req.prompt } },
      '6': {
        class_type: 'CLIPTextEncode',
        inputs: {
          clip: ['3', 0],
          text: req.negativePrompt || 'static image, frozen frame, blurry, distorted anatomy, watermark, text',
        },
      },
      '7': {
        class_type: 'WanImageToVideo',
        inputs: {
          positive: ['5', 0],
          negative: ['6', 0],
          vae: ['4', 0],
          start_image: ['1', 0],
          width: req.width,
          height: req.height,
          length: numFrames,
          batch_size: 1,
        },
      },
      '8': {
        class_type: 'KSampler',
        inputs: {
          model: ['2', 0],
          positive: ['7', 0],
          negative: ['7', 1],
          latent_image: ['7', 2],
          seed: req.seed,
          steps: 20,
          cfg: 6.0,
          sampler_name: 'uni_pc',
          scheduler: 'simple',
          denoise: 1.0,
        },
      },
      '9': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['4', 0] } },
      '10': {
        class_type: 'VHS_VideoCombine',
        inputs: {
          images: ['9', 0],
          frame_rate: req.fps || 16,
          format: 'video/h264-mp4',
          filename_prefix: 'cinescript_i2v',
          save_output: true,
        },
      },
    };

    const promptId = await this.queueAndWait(
      baseUrl,
      i2vWorkflow,
      req.timeoutMs ?? 300_000,
      req.signal
    );
    const historyResp = await fetch(`${baseUrl}/history/${promptId}`);
    const history = (await historyResp.json()) as Record<string, any>;
    const vidInfo = history[promptId]?.outputs?.['10']?.gifs?.[0];
    if (!vidInfo?.filename) {
      throw new DomainException(
        {
          code: 'COMFYUI_NO_VIDEO_OUTPUT',
          message: 'ComfyUI I2V workflow completed without an MP4 video output.',
          retryable: true,
          stage: 'MOTION_ASSET_GENERATION',
        },
        HttpStatus.BAD_GATEWAY
      );
    }

    const viewUrl = `${baseUrl}/view?filename=${encodeURIComponent(vidInfo.filename)}&subfolder=${encodeURIComponent(vidInfo.subfolder || '')}&type=${encodeURIComponent(vidInfo.type || 'output')}`;
    const vidResp = await fetch(viewUrl);
    const vidBuf = Buffer.from(await vidResp.arrayBuffer());
    const outPath = await this.localStorage.getTempPath(`comfy-i2v-${promptId}.mp4`);
    await fsp.writeFile(outPath, vidBuf);

    this.logger.log(`Downloaded ComfyUI I2V MP4 (${outPath}, ${vidBuf.length}B)`);
    return {
      videoPath: outPath,
      providerKey: this.providerKey,
      modelId: videoModel,
      durationSeconds: req.durationSeconds,
      isGenuineAiMotion: true,
    };
  }

  private async queueAndWait(
    baseUrl: string,
    workflow: Record<string, unknown>,
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<string> {
    const queueResp = await fetch(`${baseUrl}/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: workflow }),
      signal,
    });
    if (!queueResp.ok) {
      throw new DomainException(
        {
          code: 'COMFYUI_QUEUE_FAILED',
          message: `ComfyUI /prompt returned HTTP ${queueResp.status}.`,
          retryable: true,
        },
        HttpStatus.BAD_GATEWAY
      );
    }
    const { prompt_id: promptId } = (await queueResp.json()) as { prompt_id: string };
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      if (signal?.aborted) {
        await fetch(`${baseUrl}/interrupt`, { method: 'POST' }).catch(() => undefined);
        throw new DomainException(
          { code: 'COMFYUI_CANCELLED', message: 'ComfyUI generation cancelled.', retryable: false },
          HttpStatus.CONFLICT
        );
      }
      const hist = await fetch(`${baseUrl}/history/${promptId}`);
      if (hist.ok) {
        const json = (await hist.json()) as Record<string, unknown>;
        if (json[promptId]) return promptId;
      }
      await new Promise((r) => setTimeout(r, 1500));
    }

    await fetch(`${baseUrl}/interrupt`, { method: 'POST' }).catch(() => undefined);
    throw new DomainException(
      { code: 'COMFYUI_TIMEOUT', message: `ComfyUI job ${promptId} timed out.`, retryable: true },
      HttpStatus.GATEWAY_TIMEOUT
    );
  }
}
