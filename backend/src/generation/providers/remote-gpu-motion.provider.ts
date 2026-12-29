import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { DomainException } from '../../common/errors/domain.exception';
import { getEnv } from '../../config/env.config';
import { LocalStorageProvider } from '../../storage/local-storage.provider';
import {
  IMotionGenerationProvider,
  MotionGenerationRequest,
  MotionGenerationResult,
} from './ai-provider.types';

const execFileAsync = promisify(execFile);

/**
 * Optional Remote GPU Image-to-Video Provider.
 * Only active when REMOTE_GPU_VIDEO_URL is explicitly configured and reachable.
 * Submits keyframe + motion prompt, polls job status, downloads MP4, and validates via FFprobe.
 */
@Injectable()
export class RemoteGpuMotionProvider implements IMotionGenerationProvider {
  readonly providerKey = 'remote_gpu_video';
  readonly displayName = 'Remote GPU Image-to-Video';
  readonly isPaid = false;
  readonly isGenuineAiMotion = true;
  private readonly logger = new Logger(RemoteGpuMotionProvider.name);

  constructor(private readonly localStorage: LocalStorageProvider) {}

  private getEndpoint(): string {
    return (process.env.REMOTE_GPU_VIDEO_URL || '').trim().replace(/\/+$/, '');
  }

  async isAvailable(): Promise<boolean> {
    const endpoint = this.getEndpoint();
    if (!endpoint) return false;
    try {
      const headers: Record<string, string> = {};
      if (process.env.REMOTE_GPU_VIDEO_TOKEN) {
        headers.Authorization = `Bearer ${process.env.REMOTE_GPU_VIDEO_TOKEN}`;
      }
      const resp = await fetch(`${endpoint}/health`, {
        headers,
        signal: AbortSignal.timeout(3000),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  async generateMotionClip(req: MotionGenerationRequest): Promise<MotionGenerationResult> {
    const endpoint = this.getEndpoint();
    if (!endpoint || !(await this.isAvailable())) {
      throw new DomainException(
        {
          code: 'REMOTE_GPU_UNAVAILABLE',
          message: endpoint
            ? `Configured remote GPU video server at ${endpoint} is unreachable.`
            : 'REMOTE_GPU_VIDEO_URL is not configured.',
          retryable: false,
          stage: 'MOTION_ASSET_GENERATION',
        },
        HttpStatus.PRECONDITION_FAILED
      );
    }

    const headers: Record<string, string> = {};
    if (process.env.REMOTE_GPU_VIDEO_TOKEN) {
      headers.Authorization = `Bearer ${process.env.REMOTE_GPU_VIDEO_TOKEN}`;
    }

    const keyframeBytes = await fsp.readFile(req.keyframeImagePath);
    const form = new FormData();
    form.append(
      'image',
      new Blob([keyframeBytes], { type: 'image/png' }),
      path.basename(req.keyframeImagePath)
    );
    form.append('prompt', req.prompt);
    form.append('durationSeconds', String(req.durationSeconds));
    form.append('width', String(req.width));
    form.append('height', String(req.height));
    form.append('fps', String(req.fps));
    form.append('seed', String(req.seed));

    const submitResp = await fetch(`${endpoint}/jobs`, {
      method: 'POST',
      headers,
      body: form,
      signal: req.signal,
    });
    if (!submitResp.ok) {
      throw new DomainException(
        {
          code: 'REMOTE_GPU_SUBMIT_FAILED',
          message: `Remote GPU submit failed with HTTP ${submitResp.status}.`,
          retryable: submitResp.status >= 500,
          stage: 'MOTION_ASSET_GENERATION',
        },
        HttpStatus.BAD_GATEWAY
      );
    }

    const { jobId } = (await submitResp.json()) as { jobId: string };
    const deadline = Date.now() + (req.timeoutMs ?? 240_000);

    while (Date.now() < deadline) {
      if (req.signal?.aborted) {
        await fetch(`${endpoint}/jobs/${jobId}/cancel`, { method: 'POST', headers }).catch(
          () => undefined
        );
        throw new DomainException(
          {
            code: 'REMOTE_GPU_CANCELLED',
            message: 'Remote GPU motion generation cancelled.',
            retryable: false,
          },
          HttpStatus.CONFLICT
        );
      }

      const statusResp = await fetch(`${endpoint}/jobs/${jobId}`, { headers });
      if (statusResp.ok) {
        const st = (await statusResp.json()) as {
          status: string;
          progressPercent?: number;
          downloadUrl?: string;
          error?: string;
        };
        req.onProgress?.({
          progressPercent: st.progressPercent ?? 50,
          stage: 'MOTION_ASSET_GENERATION',
          message: `Remote GPU job ${jobId}: ${st.status}`,
        });

        if (st.status === 'FAILED') {
          throw new DomainException(
            {
              code: 'REMOTE_GPU_JOB_FAILED',
              message: st.error || 'Remote GPU video job failed.',
              retryable: true,
              stage: 'MOTION_ASSET_GENERATION',
            },
            HttpStatus.BAD_GATEWAY
          );
        }

        if (st.status === 'COMPLETED' && st.downloadUrl) {
          const dlResp = await fetch(st.downloadUrl, { headers });
          if (!dlResp.ok) {
            throw new DomainException(
              {
                code: 'REMOTE_GPU_DOWNLOAD_FAILED',
                message: `Failed to download remote MP4 (HTTP ${dlResp.status}).`,
                retryable: true,
              },
              HttpStatus.BAD_GATEWAY
            );
          }
          const mp4Buf = Buffer.from(await dlResp.arrayBuffer());
          const tempPath = await this.localStorage.getTempPath(`remote-mot-${jobId}.mp4`);
          await fsp.writeFile(tempPath, mp4Buf);

          // Validate MP4 via FFprobe
          const env = getEnv();
          const { stdout } = await execFileAsync(
            env.FFPROBE_PATH,
            ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', tempPath],
            { timeout: 15_000 }
          );
          const parsed = JSON.parse(stdout) as {
            format?: { duration?: string };
            streams?: Array<{ codec_type?: string }>;
          };
          if (!parsed.streams?.some((s) => s.codec_type === 'video')) {
            await fsp.unlink(tempPath).catch(() => undefined);
            throw new DomainException(
              {
                code: 'REMOTE_GPU_INVALID_MP4',
                message: 'Downloaded remote clip lacks a valid video stream.',
                retryable: true,
              },
              HttpStatus.BAD_GATEWAY
            );
          }

          this.logger.log(`Downloaded & validated remote GPU MP4 (${tempPath})`);
          return {
            videoPath: tempPath,
            providerKey: this.providerKey,
            modelId: 'remote-i2v',
            durationSeconds: Number(parsed.format?.duration ?? req.durationSeconds),
            isGenuineAiMotion: true,
          };
        }
      }
      await new Promise((r) => setTimeout(r, 3000));
    }

    throw new DomainException(
      {
        code: 'REMOTE_GPU_TIMEOUT',
        message: `Remote GPU motion job ${jobId} timed out.`,
        retryable: true,
      },
      HttpStatus.GATEWAY_TIMEOUT
    );
  }
}
