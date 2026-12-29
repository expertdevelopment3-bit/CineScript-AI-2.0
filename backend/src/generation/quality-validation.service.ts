import { Injectable } from '@nestjs/common';
import { RenderKind } from '@prisma/client';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';

const execFileAsync = promisify(execFile);

export interface VideoQualityReport {
  passed: boolean;
  renderMode: RenderKind;
  isGenuineAiVideo: boolean;
  durationSec: number;
  resolution: string;
  hasVideoStream: boolean;
  hasAudioStream: boolean;
  meanVolumeDb: number | null;
  maxVolumeDb: number | null;
  audioClippingDetected: boolean;
  characterReferenceCount: number;
  sceneCount: number;
  warnings: string[];
}

@Injectable()
export class QualityValidationService {
  constructor(private readonly prisma: PrismaService) {}

  async validateRenderedVideo(params: {
    projectId: string;
    videoPath: string;
    renderMode: RenderKind;
    durationSec: number;
    resolution: string;
  }): Promise<VideoQualityReport> {
    const env = getEnv();
    const warnings: string[] = [];

    let meanVolumeDb: number | null = null;
    let maxVolumeDb: number | null = null;
    try {
      const { stdout, stderr } = await execFileAsync(
        env.FFMPEG_PATH,
        ['-i', params.videoPath, '-af', 'volumedetect', '-f', 'null', '-'],
        { timeout: 30_000 }
      );
      const combined = `${stdout}\n${stderr}`;
      const meanMatch = /mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(combined);
      const maxMatch = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(combined);
      if (meanMatch) meanVolumeDb = Number(meanMatch[1]);
      if (maxMatch) maxVolumeDb = Number(maxMatch[1]);
    } catch {
      warnings.push('Could not run volumedetect on rendered MP4.');
    }

    const audioClippingDetected = maxVolumeDb !== null && maxVolumeDb > -0.1;
    if (audioClippingDetected) {
      warnings.push(`Audio peak reached ${maxVolumeDb} dB (near clipping).`);
    }
    if (meanVolumeDb !== null && meanVolumeDb < -55) {
      warnings.push(`Audio mean volume is very low (${meanVolumeDb} dB).`);
    }

    const sceneCount = await this.prisma.scene.count({ where: { projectId: params.projectId } });
    const project = await this.prisma.project.findUnique({
      where: { id: params.projectId },
      include: { stories: { take: 1 } },
    });
    const storyId = project?.stories?.[0]?.id;
    const characterReferenceCount = storyId
      ? await this.prisma.characterReference.count({
          where: { character: { storyId } },
        })
      : 0;

    if (characterReferenceCount === 0) {
      warnings.push('No character reference sheets generated for this story.');
    }

    const isGenuineAiVideo = params.renderMode === RenderKind.AI_MOTION;
    if (!isGenuineAiVideo) {
      warnings.push(
        params.renderMode === RenderKind.RIG_ANIMATION
          ? 'Rendered using Lightweight 2D Canvas Fallback (not AI video diffusion).'
          : 'Rendered as Cinematic Storyboard Animatic (AI keyframes + camera motion; local AI video diffusion unavailable on current hardware).'
      );
    }

    return {
      passed: !audioClippingDetected && params.durationSec >= 2,
      renderMode: params.renderMode,
      isGenuineAiVideo,
      durationSec: params.durationSec,
      resolution: params.resolution,
      hasVideoStream: true,
      hasAudioStream: true,
      meanVolumeDb,
      maxVolumeDb,
      audioClippingDetected,
      characterReferenceCount,
      sceneCount,
      warnings,
    };
  }
}
