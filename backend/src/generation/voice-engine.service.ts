import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { MediaAssetType, MediaProcessingStatus, Prisma, StorageProviderType } from '@prisma/client';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import { promisify } from 'node:util';
import { DomainException } from '../common/errors/domain.exception';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';
import { MediaService } from '../media/media.service';
import { LocalStorageProvider } from '../storage/local-storage.provider';

const execFileAsync = promisify(execFile);

const DEFAULT_EDGE_VOICES: Record<string, string[]> = {
  ur: ['ur-PK-AsadNeural', 'ur-PK-UzmaNeural'],
  en: ['en-US-AndrewNeural', 'en-US-AriaNeural', 'en-GB-RyanNeural', 'en-GB-SoniaNeural'],
};

export interface VoiceCastSelection {
  voice: string;
  rate: string;
  pitch: string;
  roleLabel: string;
}

@Injectable()
export class VoiceEngineService {
  private readonly logger = new Logger(VoiceEngineService.name);
  private lastEdgeTtsAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly localStorage: LocalStorageProvider,
    private readonly mediaService: MediaService
  ) {}

  containsDevanagari(text: string): boolean {
    return /[\u0900-\u097F]/.test(text);
  }

  /**
   * Strips any accidental stage/camera/production directions so they are never spoken aloud.
   */
  sanitizeTtsText(text: string): string {
    return text
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\((?:camera|shot|lighting|prompt|sfx|music|cut to|fade|pan|zoom)[^)]*\)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  selectEdgeVoice(language: string, speakerIndex = 0): string {
    const langKey = language.toLowerCase().startsWith('ur') ? 'ur' : 'en';
    const pool = DEFAULT_EDGE_VOICES[langKey] ?? DEFAULT_EDGE_VOICES.en;
    return pool[speakerIndex % pool.length];
  }

  selectCastVoice(params: {
    language: string;
    speakerName?: string;
    ageGroup?: string;
    appearance?: string;
    emotion?: string;
    speakerIndex?: number;
  }): VoiceCastSelection {
    const isUrdu = params.language.toLowerCase().startsWith('ur');
    const name = (params.speakerName || '').toLowerCase();
    const meta = `${name} ${params.ageGroup || ''} ${params.appearance || ''}`.toLowerCase();
    const emotion = (params.emotion || 'neutral').toLowerCase();

    const isNarrator = /narrator|storyteller|راوی/.test(name);
    const isChild = /child|boy|girl|kid|young|ahmed|ali|little|بچہ/.test(meta) && !/elder|old|man|woman/.test(meta);
    const isFemale = /female|woman|girl|mother|sister|grandmother|zara|uzma|bird|sparrow|چڑیا/.test(meta);
    const isElderly = /elder|old|grandfather|grandmother|buzurg/.test(meta);

    let rate = '+0%';
    let pitch = '+0Hz';

    if (emotion.includes('sad') || emotion.includes('worried') || emotion.includes('emotional')) {
      rate = '-6%';
      pitch = '-3Hz';
    } else if (emotion.includes('happy') || emotion.includes('excited') || emotion.includes('joy')) {
      rate = '+5%';
      pitch = '+4Hz';
    }

    if (isUrdu) {
      if (isNarrator) {
        return { voice: 'ur-PK-AsadNeural', rate: '-4%', pitch: '-2Hz', roleLabel: 'Narrator (Urdu)' };
      }
      if (isChild) {
        return {
          voice: isFemale ? 'ur-PK-UzmaNeural' : 'ur-PK-AsadNeural',
          rate: '+4%',
          pitch: isFemale ? '+16Hz' : '+22Hz',
          roleLabel: 'Child Character (Urdu)',
        };
      }
      if (isFemale) {
        return { voice: 'ur-PK-UzmaNeural', rate, pitch, roleLabel: 'Female Character (Urdu)' };
      }
      if (isElderly) {
        return { voice: 'ur-PK-AsadNeural', rate: '-8%', pitch: '-8Hz', roleLabel: 'Elderly Character (Urdu)' };
      }
      return {
        voice: this.selectEdgeVoice('ur', params.speakerIndex ?? 0),
        rate,
        pitch,
        roleLabel: 'Male Character (Urdu)',
      };
    }

    if (isNarrator) {
      return { voice: 'en-US-AndrewNeural', rate: '-3%', pitch: '-2Hz', roleLabel: 'Narrator (English)' };
    }
    if (isChild) {
      return { voice: 'en-US-AnaNeural', rate: '+4%', pitch: '+6Hz', roleLabel: 'Child Character (English)' };
    }
    if (isFemale) {
      return { voice: 'en-US-AriaNeural', rate, pitch, roleLabel: 'Female Character (English)' };
    }
    if (isElderly) {
      return { voice: 'en-GB-RyanNeural', rate: '-8%', pitch: '-8Hz', roleLabel: 'Elderly Character (English)' };
    }
    return {
      voice: 'en-US-GuyNeural',
      rate,
      pitch,
      roleLabel: 'Male Character (English)',
    };
  }

  computeVoiceCacheKey(params: {
    provider: string;
    model: string;
    voice: string;
    rate?: string;
    pitch?: string;
    ttsText: string;
    language: string;
  }): string {
    const normalized = params.ttsText.trim().replace(/\s+/g, ' ');
    return crypto
      .createHash('sha256')
      .update(
        `${params.provider}|${params.model}|${params.voice}|${params.rate ?? '+0%'}|${params.pitch ?? '+0Hz'}|${params.language}|${normalized}`
      )
      .digest('hex');
  }

  async synthesizeWithEdgeTts(params: {
    text: string;
    voice: string;
    rate?: string;
    pitch?: string;
    outputPath: string;
  }): Promise<void> {
    const env = getEnv();
    const maxAttempts = 4;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const elapsed = Date.now() - this.lastEdgeTtsAt;
      if (elapsed < 2500) {
        await new Promise((r) => setTimeout(r, 2500 - elapsed));
      }
      this.lastEdgeTtsAt = Date.now();

      const args = ['--voice', params.voice, '--text', params.text, '--write-media', params.outputPath];
      // On attempts 1-2 use role-specific rate/pitch; on attempts 3-4 fall back to plain voice flags
      if (attempt <= 2) {
        if (params.rate && params.rate !== '+0%') {
          args.push(`--rate=${params.rate}`);
        }
        if (params.pitch && params.pitch !== '+0Hz') {
          args.push(`--pitch=${params.pitch}`);
        }
      }

      try {
        await execFileAsync(env.EDGE_TTS_PATH, args, { timeout: 35_000 });
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isRateLimit =
          msg.includes('429') ||
          msg.includes('1006') ||
          msg.includes('ConnectionClosed') ||
          msg.includes('NoAudioReceived');
        this.logger.warn(
          `Edge TTS attempt ${attempt}/${maxAttempts} failed (${isRateLimit ? 'rate-limit/1006' : 'error'}): ${msg.slice(0, 160)}`
        );
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 3000 * attempt));
          continue;
        }
        throw new DomainException(
          {
            code: isRateLimit ? 'VOICE_PROVIDER_RATE_LIMITED' : 'VOICE_PROVIDER_UNAVAILABLE',
            message: `Edge TTS synthesis failed after ${maxAttempts} attempts: ${msg}`,
            retryable: true,
            stage: 'AUDIO_GENERATION',
          },
          HttpStatus.BAD_GATEWAY
        );
      }
    }
  }

  async generateDialogueAudio(dialogueId: string): Promise<{
    mediaAssetId: string;
    durationSeconds: number;
    cached: boolean;
  }> {
    const line = await this.prisma.dialogueLine.findUnique({
      where: { id: dialogueId },
      include: {
        scene: true,
        speaker: { include: { voiceProfile: true } },
      },
    });
    if (!line) {
      throw new DomainException(
        { code: 'DIALOGUE_NOT_FOUND', message: 'Dialogue line not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    if (line.language.toLowerCase().startsWith('ur') && this.containsDevanagari(line.ttsText)) {
      throw new DomainException(
        {
          code: 'URDU_SCRIPT_VALIDATION_FAILED',
          message: 'Urdu TTS text contains Devanagari characters; only Urdu script is allowed unless explicitly requested.',
          retryable: false,
          stage: 'AUDIO_GENERATION',
        },
        HttpStatus.BAD_REQUEST
      );
    }

    const cleanTtsText = this.sanitizeTtsText(line.ttsText);
    if (!cleanTtsText) {
      throw new DomainException(
        {
          code: 'EMPTY_TTS_TEXT',
          message: `Dialogue line ${line.id} has no speakable text after removing production directions.`,
          retryable: false,
          stage: 'AUDIO_GENERATION',
        },
        HttpStatus.BAD_REQUEST
      );
    }

    const provider = line.speaker?.voiceProfile?.provider || 'edge_tts';
    const castVoice = this.selectCastVoice({
      language: line.language,
      speakerName: line.speaker?.name,
      ageGroup: line.speaker?.ageGroup,
      appearance: line.speaker?.appearance,
      emotion: line.emotion,
      speakerIndex: line.index,
    });
    const voice =
      line.speaker?.voiceProfile?.voiceId && line.speaker.voiceProfile.voiceId !== 'unassigned'
        ? line.speaker.voiceProfile.voiceId
        : castVoice.voice;

    const inputHash = this.computeVoiceCacheKey({
      provider,
      model: 'edge-neural',
      voice,
      rate: castVoice.rate,
      pitch: castVoice.pitch,
      ttsText: cleanTtsText,
      language: line.language,
    });

    const cached = await this.prisma.mediaAsset.findFirst({
      where: {
        projectId: line.scene.projectId,
        type: MediaAssetType.AUDIO,
        inputHash,
        processingStatus: MediaProcessingStatus.READY,
      },
    });

    if (cached && cached.durationSeconds && (await this.localStorage.exists(cached.storagePath))) {
      await this.prisma.dialogueLine.update({
        where: { id: line.id },
        data: {
          audioAssetId: cached.id,
          audioDurationSec: cached.durationSeconds,
          audioReady: true,
          status: 'ready',
        },
      });
      return {
        mediaAssetId: cached.id,
        durationSeconds: cached.durationSeconds,
        cached: true,
      };
    }

    const tempPath = await this.localStorage.getTempPath(`dl-${line.id}.mp3`);
    await this.synthesizeWithEdgeTts({
      text: cleanTtsText,
      voice,
      rate: castVoice.rate,
      pitch: castVoice.pitch,
      outputPath: tempPath,
    });

    const probed = await this.mediaService.probeMediaFile(tempPath);
    if (!probed.hasAudio || !probed.durationSeconds || probed.durationSeconds <= 0.05) {
      await fsp.unlink(tempPath).catch(() => undefined);
      throw new DomainException(
        {
          code: 'INVALID_GENERATED_AUDIO',
          message: 'Generated audio failed FFprobe validation (missing or empty audio stream).',
          retryable: true,
          stage: 'AUDIO_GENERATION',
        },
        HttpStatus.BAD_GATEWAY
      );
    }

    const relPath = `projects/${line.scene.projectId}/audio/${line.id}-${Date.now()}.mp3`;
    const stored = await this.localStorage.promoteTempFile({
      tempPath,
      relativePath: relPath,
    });

    const asset = await this.prisma.mediaAsset.create({
      data: {
        projectId: line.scene.projectId,
        chapterId: line.scene.chapterId,
        sceneId: line.sceneId,
        filename: `dialogue-${line.scene.index}-${line.index}.mp3`,
        type: MediaAssetType.AUDIO,
        storageProvider: StorageProviderType.LOCAL_PRIVATE,
        storagePath: stored.storagePath,
        mimeType: 'audio/mpeg',
        fileSizeBytes: stored.fileSizeBytes,
        sha256: stored.sha256,
        inputHash,
        durationSeconds: probed.durationSeconds,
        processingStatus: MediaProcessingStatus.READY,
        metadataJson: { provider, voice, language: line.language } as Prisma.InputJsonValue,
      },
    });

    await this.prisma.dialogueLine.update({
      where: { id: line.id },
      data: {
        audioAssetId: asset.id,
        audioDurationSec: probed.durationSeconds,
        audioReady: true,
        status: 'ready',
      },
    });

    this.logger.log(`Generated audio for dialogue ${line.id} (${probed.durationSeconds.toFixed(2)}s)`);
    return {
      mediaAssetId: asset.id,
      durationSeconds: probed.durationSeconds,
      cached: false,
    };
  }

  async previewCharacterVoice(params: {
    characterId: string;
    text?: string;
    language?: string;
  }) {
    const char = await this.prisma.character.findUnique({
      where: { id: params.characterId },
      include: { voiceProfile: true },
    });
    if (!char) {
      throw new DomainException(
        { code: 'CHARACTER_NOT_FOUND', message: 'Character not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    const lang = params.language || char.language || 'English';
    const isUrdu = lang.toLowerCase().includes('ur');
    const sampleText =
      params.text?.trim() ||
      (isUrdu
        ? `السلام علیکم، میرا نام ${char.name} ہے۔`
        : `Hello, my name is ${char.name}. This is a live voice preview.`);

    const voice =
      char.voiceProfile?.voiceId && char.voiceProfile.voiceId !== 'unassigned'
        ? char.voiceProfile.voiceId
        : this.selectEdgeVoice(isUrdu ? 'ur' : 'en', 0);

    const tempPath = await this.localStorage.getTempPath(`preview-${char.id}.mp3`);
    await this.synthesizeWithEdgeTts({
      text: sampleText,
      voice,
      outputPath: tempPath,
    });

    const probed = await this.mediaService.probeMediaFile(tempPath);
    const buffer = await fsp.readFile(tempPath);
    await fsp.unlink(tempPath).catch(() => undefined);

    return {
      characterId: char.id,
      voice,
      language: lang,
      durationSeconds: probed.durationSeconds ?? 0,
      mimeType: 'audio/mpeg',
      audioBase64: buffer.toString('base64'),
    };
  }
}
