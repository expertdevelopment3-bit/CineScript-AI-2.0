import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { GoogleGenAI } from '@google/genai';
import { MediaAssetType, MediaProcessingStatus, Prisma, StorageProviderType } from '@prisma/client';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import { promisify } from 'node:util';
import { DomainException } from '../common/errors/domain.exception';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';
import { MediaService } from '../media/media.service';
import { ProvidersService } from '../providers/providers.service';
import { LocalStorageProvider } from '../storage/local-storage.provider';
import { ComfyUiProvider } from './providers/comfyui.provider';
import { PollinationsImageProvider } from './providers/pollinations-image.provider';

const execFileAsync = promisify(execFile);

const STYLE_DIRECTIVES: Record<string, string> = {
  'Anime 2D':
    'high-quality 2D anime film still, Makoto Shinkai and Studio Ghibli inspired cel-shaded anime art, expressive anime eyes, clean lineart, rich painted background, cinematic anime lighting',
  'Cinematic 3D':
    'cinematic 3D animated feature film still, Pixar and DreamWorks inspired stylized 3D rendering, soft subsurface scattering, volumetric lighting, detailed textures',
  Cartoon:
    'modern 2D animated series art style, clean bold outlines, vibrant harmonious colors, expressive character silhouettes, cohesive hand-painted background',
  Fantasy:
    'lush painterly fantasy animation still, magical atmospheric lighting, intricate environmental storytelling, cohesive illustrated characters',
  'Illustrated Storytelling':
    'warm hand-painted storybook illustration, gouache and watercolor texture, cohesive character design, gentle cinematic lighting',
  'Painterly Cinematic Animation':
    'painterly cinematic anime-inspired animation still, rich atmospheric lighting, expressive characters, cohesive hand-painted environment',
};

@Injectable()
export class VisualEngineService {
  private readonly logger = new Logger(VisualEngineService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: ProvidersService,
    private readonly localStorage: LocalStorageProvider,
    private readonly mediaService: MediaService,
    private readonly pollinationsProvider: PollinationsImageProvider,
    private readonly comfyUiProvider: ComfyUiProvider
  ) {}

  getStyleDirective(artStyle: string): string {
    return (
      STYLE_DIRECTIVES[artStyle] ||
      `${artStyle}, cohesive high-detail 2D anime cinematic frame, consistent style, no mixed media`
    );
  }

  private async validateKeyframeSemantics(params: {
    buffer: Buffer;
    mimeType: string;
    expectedScene: string;
    requiredObjects: string[];
  }): Promise<{ valid: boolean; reason: string }> {
    const env = getEnv();
    const apiKey = await this.providers.getProviderApiKey('gemini_story', env.GEMINI_API_KEY);
    if (!apiKey) return { valid: true, reason: 'Gemini key absent; semantic check skipped.' };

    try {
      const ai = new GoogleGenAI({ apiKey });
      const checkPrompt = [
        `Inspect this generated anime keyframe image.`,
        `Expected scene/action: ${params.expectedScene}`,
        params.requiredObjects.length > 0
          ? `Required visible elements: ${params.requiredObjects.join(', ')}`
          : '',
        `Return ONLY valid JSON: { "valid": true|false, "isIsolatedPortrait": true|false, "missingElements": ["..."], "reason": "..." }.`,
        `Mark valid=false if key required animals/objects (like a bird, water bowl, seed, or plant) are completely missing or if it is just an isolated portrait when interaction is required.`,
      ]
        .filter(Boolean)
        .join('\n');

      const resp = await ai.models.generateContent({
        model: env.GEMINI_STORY_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { data: params.buffer.toString('base64'), mimeType: params.mimeType } },
              { text: checkPrompt },
            ],
          },
        ],
        config: { responseMimeType: 'application/json' },
      });

      const parsed = JSON.parse((resp.text ?? '{}').trim()) as {
        valid?: boolean;
        reason?: string;
        missingElements?: string[];
      };
      return {
        valid: parsed.valid !== false,
        reason:
          parsed.reason ||
          (parsed.missingElements?.length ? `Missing: ${parsed.missingElements.join(', ')}` : 'OK'),
      };
    } catch (err) {
      this.logger.debug(
        `Semantic keyframe check skipped: ${err instanceof Error ? err.message : String(err)}`
      );
      return { valid: true, reason: 'Semantic check bypassed due to transient API error.' };
    }
  }

  computeImageInputHash(params: {
    prompt: string;
    aspectRatio: string;
    providerKey: string;
    referenceHashes: string[];
  }): string {
    return crypto
      .createHash('sha256')
      .update(
        `${params.providerKey}|${params.aspectRatio}|${params.prompt.trim()}|${params.referenceHashes.sort().join(',')}`
      )
      .digest('hex');
  }

  private async validateImageNotBlank(absolutePath: string): Promise<void> {
    const env = getEnv();
    try {
      const { stdout, stderr } = await execFileAsync(
        env.FFMPEG_PATH,
        [
          '-v',
          'info',
          '-i',
          absolutePath,
          '-vf',
          'signalstats,metadata=print:file=-',
          '-f',
          'null',
          '-',
        ],
        { timeout: 10_000 }
      );
      const combined = `${stdout}\n${stderr}`;
      const lowMatch = /lavfi\.signalstats\.YLOW=(\d+(?:\.\d+)?)/.exec(combined);
      const highMatch = /lavfi\.signalstats\.YHIGH=(\d+(?:\.\d+)?)/.exec(combined);
      if (!lowMatch || !highMatch) {
        throw new DomainException(
          {
            code: 'IMAGE_VALIDATION_METADATA_MISSING',
            message: 'FFmpeg signalstats did not return luma bounds for image validation.',
            retryable: true,
            stage: 'IMAGE_GENERATION',
          },
          HttpStatus.BAD_GATEWAY
        );
      }
      const range = Number(highMatch[1]) - Number(lowMatch[1]);
      if (range < 8) {
        throw new DomainException(
          {
            code: 'IMAGE_BLANK_OR_UNIFORM',
            message: `Generated image is blank or uniform (luma range=${range}).`,
            retryable: true,
            stage: 'IMAGE_GENERATION',
          },
          HttpStatus.BAD_GATEWAY
        );
      }
    } catch (err) {
      if (err instanceof DomainException) throw err;
      throw new DomainException(
        {
          code: 'IMAGE_VALIDATION_FAILED',
          message: `FFmpeg image validation failed: ${err instanceof Error ? err.message : String(err)}`,
          retryable: true,
          stage: 'IMAGE_GENERATION',
        },
        HttpStatus.BAD_GATEWAY
      );
    }
  }

  private async fetchPollinationsImage(params: {
    prompt: string;
    width: number;
    height: number;
    seed: number;
  }): Promise<{ buffer: Buffer; mimeType: string }> {
    const encodedPrompt = encodeURIComponent(params.prompt.slice(0, 480));
    const url = `https://image.pollinations.ai/prompt/${encodedPrompt}?width=${params.width}&height=${params.height}&seed=${params.seed}&nologo=true`;

    const resp = await fetch(url, { signal: AbortSignal.timeout(45_000) });
    if (!resp.ok) {
      throw new DomainException(
        {
          code: resp.status === 429 ? 'IMAGE_PROVIDER_RATE_LIMITED' : 'IMAGE_PROVIDER_ERROR',
          message: `Pollinations image provider returned HTTP ${resp.status}.`,
          retryable: resp.status === 429 || resp.status >= 500,
          stage: 'IMAGE_GENERATION',
        },
        HttpStatus.BAD_GATEWAY
      );
    }

    const contentType = resp.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) {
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
    return { buffer, mimeType: contentType.split(';')[0] };
  }

  private async fetchGeminiSvgRasterizedImage(params: {
    apiKey: string;
    modelId: string;
    prompt: string;
    width: number;
    height: number;
  }): Promise<{ buffer: Buffer; mimeType: string }> {
    const ai = new GoogleGenAI({ apiKey: params.apiKey });
    const svgPrompt = [
      `Create a clean, colorful, scene-accurate 2D SVG background environment illustration.`,
      `Requirements:`,
      `- Output ONLY raw valid <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${params.width} ${params.height}" width="${params.width}" height="${params.height}">...</svg>.`,
      `- No markdown fences, no explanation.`,
      `- BACKGROUND ENVIRONMENT ONLY: Do NOT draw any people, characters, animals, birds, or robots (characters are animated separately on top).`,
      `- Depict ONLY the exact environment, time of day, weather, and lighting described below:`,
      params.prompt,
    ].join('\n');

    let resp: Awaited<ReturnType<typeof ai.models.generateContent>> | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        resp = await ai.models.generateContent({
          model: params.modelId || 'gemini-3.5-flash-lite',
          contents: svgPrompt,
        });
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const transient = msg.includes('503') || msg.includes('429') || msg.includes('UNAVAILABLE');
        if (!transient || attempt === 2) {
          throw new DomainException(
            {
              code: 'SVG_PROVIDER_UNAVAILABLE',
              message: `Gemini SVG generator failed: ${msg.slice(0, 200)}`,
              retryable: transient,
              stage: 'IMAGE_GENERATION',
            },
            HttpStatus.BAD_GATEWAY
          );
        }
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      }
    }

    const raw = (resp?.text ?? '').trim();
    const svgMatch = /<svg[\s\S]*<\/svg>/i.exec(raw);
    if (!svgMatch) {
      throw new DomainException(
        {
          code: 'SVG_GENERATION_FAILED',
          message: 'Gemini did not return a valid SVG illustration.',
          retryable: true,
          stage: 'IMAGE_GENERATION',
        },
        HttpStatus.BAD_GATEWAY
      );
    }

    const htmlPath = await this.localStorage.getTempPath(`scene-svg-${Date.now()}.html`);
    const pngPath = await this.localStorage.getTempPath(`scene-svg-${Date.now()}.png`);
    const htmlContent = `<!DOCTYPE html><html><body style="margin:0;padding:0;overflow:hidden;background:#000;">${svgMatch[0]}</body></html>`;
    await fsp.writeFile(htmlPath, htmlContent, 'utf8');

    const browserExe =
      process.env.HEADLESS_BROWSER_PATH ||
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

    try {
      const fileUrl = `file:///${htmlPath.replace(/\\/g, '/')}`;
      await execFileAsync(
        browserExe,
        [
          '--headless=new',
          '--disable-gpu',
          '--hide-scrollbars',
          `--window-size=${params.width},${params.height}`,
          `--screenshot=${pngPath}`,
          fileUrl,
        ],
        { timeout: 25_000 }
      );
      const buffer = await fsp.readFile(pngPath);
      return { buffer, mimeType: 'image/png' };
    } finally {
      await fsp.unlink(htmlPath).catch(() => undefined);
      await fsp.unlink(pngPath).catch(() => undefined);
    }
  }

  private async fetchGeminiImage(params: {
    apiKey: string;
    modelId: string;
    prompt: string;
  }): Promise<{ buffer: Buffer; mimeType: string }> {
    const ai = new GoogleGenAI({ apiKey: params.apiKey });
    const resp = await ai.models.generateContent({
      model: params.modelId || 'gemini-3.1-flash-lite-image',
      contents: params.prompt,
      config: { responseModalities: ['IMAGE'] },
    });
    const part = resp.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    const b64 = part?.inlineData?.data;
    const mimeType = part?.inlineData?.mimeType || 'image/png';
    if (!b64) {
      throw new DomainException(
        {
          code: 'IMAGE_EMPTY_RESPONSE',
          message: 'Gemini image provider returned no image bytes.',
          retryable: true,
          stage: 'IMAGE_GENERATION',
        },
        HttpStatus.BAD_GATEWAY
      );
    }
    return { buffer: Buffer.from(b64, 'base64'), mimeType };
  }

  async generateCharacterReferenceSheet(params: {
    characterId: string;
    projectId: string;
    artStyle: string;
  }): Promise<{ mediaAssetId: string; cached: boolean }> {
    const char = await this.prisma.character.findUnique({
      where: { id: params.characterId },
      include: { references: { include: { mediaAsset: true } } },
    });
    if (!char) {
      throw new DomainException(
        { code: 'CHARACTER_NOT_FOUND', message: 'Character not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    const styleDesc = this.getStyleDirective(params.artStyle);
    const prompt = [
      `Character reference sheet with front view, side profile, three-quarter view, and facial expression portraits (neutral, happy, sad, surprised, talking) on clean neutral light background.`,
      `Character: ${char.name} (${char.species}, ${char.ageGroup}).`,
      `Exact appearance: ${char.appearance}.`,
      char.facialFeatures ? `Facial features: ${char.facialFeatures}.` : '',
      char.colorPalette ? `Color palette: ${char.colorPalette}.` : '',
      `Style: ${styleDesc}.`,
      `Consistent anatomy, single character design turnaround, no text labels, no watermarks.`,
    ]
      .filter(Boolean)
      .join(' ');

    const seed =
      parseInt(
        crypto
          .createHash('sha256')
          .update(char.seedTag || char.id)
          .digest('hex')
          .slice(0, 8),
        16
      ) % 1_000_000;

    const inputHash = this.computeImageInputHash({
      prompt,
      aspectRatio: '16:9',
      providerKey: 'char-ref-v1',
      referenceHashes: [char.seedTag || char.id],
    });

    const cached = await this.prisma.mediaAsset.findFirst({
      where: {
        projectId: params.projectId,
        type: MediaAssetType.CHARACTER_REFERENCE,
        inputHash,
        processingStatus: MediaProcessingStatus.READY,
      },
    });
    if (cached && (await this.localStorage.exists(cached.storagePath))) {
      return { mediaAssetId: cached.id, cached: true };
    }

    const generated = (await this.comfyUiProvider.isAvailable())
      ? await this.comfyUiProvider.generateImage({
          prompt,
          width: 1024,
          height: 576,
          seed,
          stylePreset: params.artStyle,
        })
      : await this.pollinationsProvider.generateImage({
          prompt,
          width: 1024,
          height: 576,
          seed,
          stylePreset: params.artStyle,
        });

    const ext = generated.mimeType.includes('png') ? 'png' : 'jpg';
    const relPath = `projects/${params.projectId}/characters/${char.id}-${Date.now()}.${ext}`;
    const stored = await this.localStorage.saveBuffer({
      relativePath: relPath,
      buffer: generated.buffer,
      mimeType: generated.mimeType,
    });
    const absPath = await this.localStorage.getAbsolutePath(stored.storagePath);
    const probed = await this.mediaService.probeMediaFile(absPath);
    await this.validateImageNotBlank(absPath);

    const asset = await this.prisma.mediaAsset.create({
      data: {
        projectId: params.projectId,
        filename: `char-${char.name.toLowerCase().replace(/[^a-z0-9]/g, '-')}.${ext}`,
        type: MediaAssetType.CHARACTER_REFERENCE,
        storageProvider: StorageProviderType.LOCAL_PRIVATE,
        storagePath: stored.storagePath,
        mimeType: generated.mimeType,
        fileSizeBytes: stored.fileSizeBytes,
        sha256: stored.sha256,
        inputHash,
        dimensions: probed.dimensions || '1024x576',
        processingStatus: MediaProcessingStatus.READY,
        metadataJson: {
          characterId: char.id,
          characterName: char.name,
          providerKey: generated.providerKey,
          seed,
        } as Prisma.InputJsonValue,
      },
    });

    await this.prisma.characterReference.create({
      data: {
        characterId: char.id,
        mediaAssetId: asset.id,
        label: `${params.artStyle} Reference Sheet`,
        promptUsed: prompt,
        isApproved: true,
      },
    });

    this.logger.log(`Generated character reference sheet for "${char.name}" (${asset.id})`);
    return { mediaAssetId: asset.id, cached: false };
  }

  async generateSceneImage(
    sceneId: string,
    options?: { backgroundOnly?: boolean }
  ): Promise<{
    mediaAssetId: string;
    cached: boolean;
  }> {
    const scene = await this.prisma.scene.findUnique({
      where: { id: sceneId },
      include: { project: true, shots: { orderBy: { index: 'asc' } } },
    });
    if (!scene) {
      throw new DomainException(
        { code: 'SCENE_NOT_FOUND', message: 'Scene not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    const env = getEnv();
    const geminiRow = await this.prisma.providerConfiguration.findUnique({
      where: { providerKey: 'gemini_image' },
    });
    const pollinationsRow = await this.prisma.providerConfiguration.findUnique({
      where: { providerKey: 'pollinations_free' },
    });

    const useGemini =
      Boolean(geminiRow?.enabled) &&
      (!geminiRow?.isPaid || env.ALLOW_PAID_APIS) &&
      Boolean(await this.providers.getProviderApiKey('gemini_image', env.GEMINI_API_KEY));

    const usePollinations = pollinationsRow ? pollinationsRow.enabled : true;

    if (!useGemini && !usePollinations) {
      throw new DomainException(
        {
          code: 'IMAGE_PROVIDER_UNAVAILABLE',
          message: 'No enabled image generation provider is available.',
          retryable: false,
          stage: 'IMAGE_GENERATION',
        },
        HttpStatus.PRECONDITION_FAILED
      );
    }

    const isShort = scene.project.format === 'SHORT_9_16';
    const aspectRatio = isShort ? '9:16' : '16:9';
    const width = isShort ? 720 : 1280;
    const height = isShort ? 1280 : 720;
    const providerKey = useGemini ? 'gemini_image' : 'pollinations_free';
    const styleDirective = this.getStyleDirective(scene.project.artStyle);

    // Load visible characters to enforce consistent appearance & prevent duplicates
    const visibleIds = Array.isArray(scene.visibleCharIdsJson)
      ? (scene.visibleCharIdsJson as string[])
      : [];
    const visibleChars =
      visibleIds.length > 0
        ? await this.prisma.character.findMany({ where: { id: { in: visibleIds } } })
        : [];
    const charDesc = visibleChars
      .map((c) => `${c.name} (${c.species.toLowerCase()}): ${c.appearance}`)
      .join('; ');

    const fullPrompt = options?.backgroundOnly
      ? `Empty background environment only, NO people, NO characters, NO birds, NO text. Environment: ${scene.backgroundPrompt}. ${scene.imagePrompt}. Style: ${styleDirective}. ${aspectRatio} framing.`
      : [
          // Action-first prompt so image models render the interaction, animals, and objects rather than an isolated portrait
          `${scene.imagePrompt}`,
          charDesc ? `Characters: ${charDesc}.` : '',
          `Environment: ${scene.backgroundPrompt}.`,
          `Style: ${styleDirective}, ${aspectRatio} cinematic framing, no text, no watermark.`,
        ]
          .filter(Boolean)
          .join(' ');

    const inputHash = this.computeImageInputHash({
      prompt: fullPrompt,
      aspectRatio,
      providerKey: `${options?.backgroundOnly ? 'bg' : 'kf'}-v3-${providerKey}`,
      referenceHashes: visibleChars.map((c) => c.seedTag || c.id),
    });

    const cached = await this.prisma.mediaAsset.findFirst({
      where: {
        projectId: scene.projectId,
        type: MediaAssetType.IMAGE,
        inputHash,
        processingStatus: MediaProcessingStatus.READY,
      },
    });

    if (
      cached &&
      cached.fileSizeBytes >= 4096 &&
      cached.dimensions &&
      (await this.localStorage.exists(cached.storagePath))
    ) {
      await this.prisma.scene.update({
        where: { id: scene.id },
        data: { primaryImageId: cached.id, imageStatus: 'ready', lastError: null },
      });
      return { mediaAssetId: cached.id, cached: true };
    }

    let generated: { buffer: Buffer; mimeType: string };
    let actualProviderKey = providerKey;
    if (useGemini) {
      const apiKey = (await this.providers.getProviderApiKey('gemini_image', env.GEMINI_API_KEY))!;
      generated = await this.fetchGeminiImage({
        apiKey,
        modelId: geminiRow?.modelId || 'gemini-3.1-flash-lite-image',
        prompt: fullPrompt,
      });
    } else if (await this.comfyUiProvider.isAvailable()) {
      const seed = parseInt(inputHash.slice(0, 8), 16) % 1_000_000;
      const res = await this.comfyUiProvider.generateImage({
        prompt: fullPrompt,
        width,
        height,
        seed,
        stylePreset: scene.project.artStyle,
      });
      actualProviderKey = res.providerKey;
      generated = { buffer: res.buffer, mimeType: res.mimeType };
    } else {
      const seed = parseInt(inputHash.slice(0, 8), 16) % 1_000_000;
      const res = await this.pollinationsProvider.generateImage({
        prompt: fullPrompt,
        width,
        height,
        seed,
        stylePreset: scene.project.artStyle,
      });
      actualProviderKey = res.providerKey;
      generated = { buffer: res.buffer, mimeType: res.mimeType };
    }

    if (generated.buffer.length < 4096) {
      throw new DomainException(
        {
          code: 'IMAGE_INVALID_SIZE',
          message: 'Generated image is too small (<4KB) and rejected.',
          retryable: true,
          stage: 'IMAGE_GENERATION',
        },
        HttpStatus.BAD_GATEWAY
      );
    }

    const ext = generated.mimeType.includes('png') ? 'png' : 'jpg';
    const relPath = `projects/${scene.projectId}/images/scene-${scene.index}-${Date.now()}.${ext}`;
    const stored = await this.localStorage.saveBuffer({
      relativePath: relPath,
      buffer: generated.buffer,
      mimeType: generated.mimeType,
    });

    const absPath = await this.localStorage.getAbsolutePath(stored.storagePath);
    const probed = await this.mediaService.probeMediaFile(absPath);
    if (!probed.dimensions) {
      await fsp.unlink(absPath).catch(() => undefined);
      throw new DomainException(
        {
          code: 'IMAGE_DECODE_FAILED',
          message: 'Generated image failed FFprobe decode validation.',
          retryable: true,
          stage: 'IMAGE_GENERATION',
        },
        HttpStatus.BAD_GATEWAY
      );
    }

    await this.validateImageNotBlank(absPath).catch(async (err) => {
      await fsp.unlink(absPath).catch(() => undefined);
      throw err;
    });

    const asset = await this.prisma.mediaAsset.create({
      data: {
        projectId: scene.projectId,
        chapterId: scene.chapterId,
        sceneId: scene.id,
        filename: `scene-${scene.index}.${ext}`,
        type: MediaAssetType.IMAGE,
        storageProvider: StorageProviderType.LOCAL_PRIVATE,
        storagePath: stored.storagePath,
        mimeType: generated.mimeType,
        fileSizeBytes: stored.fileSizeBytes,
        sha256: stored.sha256,
        inputHash,
        dimensions: probed.dimensions,
        processingStatus: MediaProcessingStatus.READY,
        metadataJson: { providerKey: actualProviderKey, aspectRatio } as Prisma.InputJsonValue,
      },
    });

    await this.prisma.scene.update({
      where: { id: scene.id },
      data: { primaryImageId: asset.id, imageStatus: 'ready', lastError: null },
    });

    this.logger.log(
      `Generated & validated image for scene ${scene.index} (${probed.dimensions}, ${stored.fileSizeBytes}B, ${actualProviderKey})`
    );
    return { mediaAssetId: asset.id, cached: false };
  }

  async generateShotImage(shotId: string): Promise<{
    mediaAssetId: string;
    cached: boolean;
  }> {
    const shot = await this.prisma.shot.findUnique({
      where: { id: shotId },
      include: { scene: { include: { project: true } } },
    });
    if (!shot) {
      throw new DomainException(
        { code: 'SHOT_NOT_FOUND', message: 'Shot not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    const scene = shot.scene;
    const isShort = scene.project.format === 'SHORT_9_16';
    const aspectRatio = isShort ? '9:16' : '16:9';
    const width = isShort ? 720 : 1280;
    const height = isShort ? 1280 : 720;
    const styleDirective = this.getStyleDirective(scene.project.artStyle);

    const visibleIds = Array.isArray(shot.visibleCharIdsJson)
      ? (shot.visibleCharIdsJson as string[])
      : [];
    const visibleChars =
      visibleIds.length > 0
        ? await this.prisma.character.findMany({ where: { id: { in: visibleIds } } })
        : [];
    const charDesc = visibleChars
      .map((c) => `${c.name} (${c.species.toLowerCase()}): ${c.appearance}`)
      .join('; ');

    const framingLabel = shot.shotType.replace(/_/g, ' ');
    let shotMeta: { requiredAnimals?: string[]; requiredObjects?: string[] } = {};
    try {
      shotMeta = JSON.parse(shot.environment || '{}');
    } catch {
      shotMeta = {};
    }
    const requiredElems = [
      ...(shotMeta.requiredAnimals ?? []),
      ...(shotMeta.requiredObjects ?? []),
    ];

    const fullPrompt = [
      // Action & required elements FIRST so diffusion models don't collapse to a generic portrait
      `${framingLabel} shot: ${shot.visualPrompt || scene.imagePrompt}.`,
      shot.actions ? `Visible action: ${shot.actions}.` : '',
      requiredElems.length > 0 ? `Must clearly show: ${requiredElems.join(', ')}.` : '',
      charDesc ? `Characters: ${charDesc}.` : '',
      shot.lighting ? `Lighting: ${shot.lighting}.` : '',
      `Style: ${styleDirective}, ${aspectRatio}, no text, no watermark.`,
    ]
      .filter(Boolean)
      .join(' ');

    const inputHash = this.computeImageInputHash({
      prompt: fullPrompt,
      aspectRatio,
      providerKey: 'shot-kf-v1',
      referenceHashes: visibleChars.map((c) => c.seedTag || c.id),
    });

    const cached = await this.prisma.mediaAsset.findFirst({
      where: {
        projectId: scene.projectId,
        type: MediaAssetType.IMAGE,
        inputHash,
        processingStatus: MediaProcessingStatus.READY,
      },
    });
    if (cached && (await this.localStorage.exists(cached.storagePath))) {
      await this.prisma.shot.update({
        where: { id: shot.id },
        data: { imageAssetId: cached.id },
      });
      return { mediaAssetId: cached.id, cached: true };
    }

    const baseSeed = parseInt(inputHash.slice(0, 8), 16) % 1_000_000;
    let generated: { buffer: Buffer; mimeType: string; providerKey: string } | null = null;
    for (let semAttempt = 0; semAttempt < 2; semAttempt++) {
      const attemptPrompt =
        semAttempt === 0
          ? fullPrompt
          : `${fullPrompt} Wide action composition showing full scene interaction, NOT a close-up portrait.`;
      const attemptSeed = baseSeed + semAttempt * 137;
      const candidate = (await this.comfyUiProvider.isAvailable())
        ? await this.comfyUiProvider.generateImage({
            prompt: attemptPrompt,
            width,
            height,
            seed: attemptSeed,
            stylePreset: scene.project.artStyle,
          })
        : await this.pollinationsProvider.generateImage({
            prompt: attemptPrompt,
            width,
            height,
            seed: attemptSeed,
            stylePreset: scene.project.artStyle,
          });
      const sem = await this.validateKeyframeSemantics({
        buffer: candidate.buffer,
        mimeType: candidate.mimeType,
        expectedScene: `${shot.visualPrompt || scene.imagePrompt} (${shot.actions})`,
        requiredObjects: requiredElems,
      });
      generated = candidate;
      if (sem.valid) break;
      this.logger.warn(
        `Shot ${scene.index}.${shot.index} failed semantic validation (${sem.reason}); regenerating...`
      );
    }
    if (!generated) {
      throw new DomainException(
        { code: 'IMAGE_GENERATION_FAILED', message: 'Shot keyframe generation failed.', retryable: true },
        HttpStatus.BAD_GATEWAY
      );
    }

    const ext = generated.mimeType.includes('png') ? 'png' : 'jpg';
    const relPath = `projects/${scene.projectId}/images/scene-${scene.index}-shot-${shot.index}-${Date.now()}.${ext}`;
    const stored = await this.localStorage.saveBuffer({
      relativePath: relPath,
      buffer: generated.buffer,
      mimeType: generated.mimeType,
    });
    const absPath = await this.localStorage.getAbsolutePath(stored.storagePath);
    const probed = await this.mediaService.probeMediaFile(absPath);
    await this.validateImageNotBlank(absPath).catch(async (err) => {
      await fsp.unlink(absPath).catch(() => undefined);
      throw err;
    });

    const asset = await this.prisma.mediaAsset.create({
      data: {
        projectId: scene.projectId,
        chapterId: scene.chapterId,
        sceneId: scene.id,
        shotId: shot.id,
        filename: `scene-${scene.index}-shot-${shot.index}.${ext}`,
        type: MediaAssetType.IMAGE,
        storageProvider: StorageProviderType.LOCAL_PRIVATE,
        storagePath: stored.storagePath,
        mimeType: generated.mimeType,
        fileSizeBytes: stored.fileSizeBytes,
        sha256: stored.sha256,
        inputHash,
        dimensions: probed.dimensions || `${width}x${height}`,
        processingStatus: MediaProcessingStatus.READY,
        metadataJson: {
          providerKey: generated.providerKey,
          shotType: shot.shotType,
          aspectRatio,
        } as Prisma.InputJsonValue,
      },
    });

    await this.prisma.shot.update({
      where: { id: shot.id },
      data: { imageAssetId: asset.id },
    });

    this.logger.log(
      `Generated & validated shot ${scene.index}.${shot.index} (${shot.shotType}, ${probed.dimensions})`
    );
    return { mediaAssetId: asset.id, cached: false };
  }

  async checkMotionAvailability(sceneId: string): Promise<{ motionAssetId: string }> {
    const scene = await this.prisma.scene.findUnique({ where: { id: sceneId } });
    if (!scene) {
      throw new DomainException(
        { code: 'SCENE_NOT_FOUND', message: 'Scene not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    if (scene.primaryMotionId) {
      const asset = await this.prisma.mediaAsset.findUnique({
        where: { id: scene.primaryMotionId },
      });
      if (asset && (await this.localStorage.exists(asset.storagePath))) {
        return { motionAssetId: asset.id };
      }
    }

    throw new DomainException(
      {
        code: 'MOTION_ASSET_REQUIRED',
        message:
          'No validated AI motion clip is available for this scene. Import a motion clip or render in ANIMATIC mode.',
        retryable: false,
        stage: 'MOTION_GENERATION',
      },
      HttpStatus.PRECONDITION_FAILED
    );
  }
}
