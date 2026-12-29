import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { DomainException } from '../../common/errors/domain.exception';
import {
  IImageGenerationProvider,
  ImageGenerationRequest,
  ImageGenerationResult,
} from './ai-provider.types';

@Injectable()
export class PollinationsImageProvider implements IImageGenerationProvider {
  readonly providerKey = 'pollinations_free';
  readonly displayName = 'Pollinations Free Image (Flux)';
  readonly isPaid = false;
  private readonly logger = new Logger(PollinationsImageProvider.name);
  private lastRequestAt = 0;

  async isAvailable(): Promise<boolean> {
    try {
      const resp = await fetch(
        'https://image.pollinations.ai/prompt/anime%20sky?width=64&height=64&nologo=true',
        { signal: AbortSignal.timeout(8000) }
      );
      return resp.ok;
    } catch {
      return false;
    }
  }

  async generateImage(req: ImageGenerationRequest): Promise<ImageGenerationResult> {
    const maxAttempts = 4;
    const timeoutMs = req.timeoutMs ?? 55_000;
    const cleanPrompt = req.prompt.replace(/\s+/g, ' ').trim().slice(0, 750);
    const encodedPrompt = encodeURIComponent(cleanPrompt);
    const url = `https://image.pollinations.ai/prompt/${encodedPrompt}?width=${req.width}&height=${req.height}&seed=${req.seed}&nologo=true`;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (req.signal?.aborted) {
        throw new DomainException(
          {
            code: 'IMAGE_GENERATION_CANCELLED',
            message: 'Image generation was cancelled.',
            retryable: false,
            stage: 'IMAGE_GENERATION',
          },
          HttpStatus.CONFLICT
        );
      }

      req.onProgress?.({
        progressPercent: attempt * 20,
        stage: 'IMAGE_GENERATION',
        message: `Pollinations Free generating image (attempt ${attempt}/${maxAttempts}, seed=${req.seed})`,
      });

      try {
        const elapsed = Date.now() - this.lastRequestAt;
        if (elapsed < 15_000) {
          await new Promise((r) => setTimeout(r, 15_000 - elapsed));
        }
        this.lastRequestAt = Date.now();

        const signals = [AbortSignal.timeout(timeoutMs)];
        if (req.signal) signals.push(req.signal);
        const combinedSignal = AbortSignal.any(signals);

        const resp = await fetch(url, { signal: combinedSignal });
        if (!resp.ok) {
          const retryable = resp.status === 429 || resp.status === 402 || resp.status >= 500;
          if (retryable && attempt < maxAttempts) {
            const backoffMs = resp.status === 402 || resp.status === 429 ? 15_000 : 3000 * attempt;
            await new Promise((r) => setTimeout(r, backoffMs));
            continue;
          }
          throw new DomainException(
            {
              code: resp.status === 429 ? 'IMAGE_PROVIDER_RATE_LIMITED' : 'IMAGE_PROVIDER_ERROR',
              message: `Pollinations image provider returned HTTP ${resp.status}.`,
              retryable,
              stage: 'IMAGE_GENERATION',
            },
            HttpStatus.BAD_GATEWAY
          );
        }

        const contentType = resp.headers.get('content-type') || 'image/jpeg';
        if (!contentType.startsWith('image/')) {
          if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, 1500 * attempt));
            continue;
          }
          throw new DomainException(
            {
              code: 'IMAGE_INVALID_CONTENT_TYPE',
              message: `Expected image/* response, got ${contentType}.`,
              retryable: true,
              stage: 'IMAGE_GENERATION',
            },
            HttpStatus.BAD_GATEWAY
          );
        }

        const buffer = Buffer.from(await resp.arrayBuffer());
        if (buffer.length < 4096) {
          if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, 1500 * attempt));
            continue;
          }
          throw new DomainException(
            {
              code: 'IMAGE_INVALID_SIZE',
              message: 'Pollinations returned an image smaller than 4KB.',
              retryable: true,
              stage: 'IMAGE_GENERATION',
            },
            HttpStatus.BAD_GATEWAY
          );
        }

        return {
          buffer,
          mimeType: contentType.split(';')[0],
          providerKey: this.providerKey,
          modelId: 'flux-free',
          seed: req.seed,
        };
      } catch (err) {
        if (err instanceof DomainException) throw err;
        this.logger.warn(
          `Pollinations attempt ${attempt}/${maxAttempts} failed: ${err instanceof Error ? err.message : String(err)}`
        );
        if (attempt === maxAttempts) {
          throw new DomainException(
            {
              code: 'IMAGE_PROVIDER_TIMEOUT',
              message: `Pollinations image generation failed after ${maxAttempts} attempts: ${err instanceof Error ? err.message : String(err)}`,
              retryable: true,
              stage: 'IMAGE_GENERATION',
            },
            HttpStatus.BAD_GATEWAY
          );
        }
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
    }

    throw new DomainException(
      {
        code: 'IMAGE_GENERATION_FAILED',
        message: 'Pollinations image generation failed unexpectedly.',
        retryable: true,
        stage: 'IMAGE_GENERATION',
      },
      HttpStatus.BAD_GATEWAY
    );
  }
}
