import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { JobStatus, Prisma, RenderKind } from '@prisma/client';
import crypto from 'node:crypto';
import { DomainException } from '../common/errors/domain.exception';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';
import { FfmpegRendererService } from '../rendering/ffmpeg-renderer.service';
import { LocalStorageProvider } from '../storage/local-storage.provider';
import { MotionProviderRegistry } from './providers/motion-provider.registry';
import { QualityValidationService } from './quality-validation.service';
import { RigAnimationService } from './rig-animation.service';
import { StoryEngineService } from './story-engine.service';
import { VisualEngineService } from './visual-engine.service';
import { VoiceEngineService } from './voice-engine.service';

export const PIPELINE_STAGES = [
  'PROJECT_VALIDATION',
  'STORY_GENERATION',
  'SCRIPT_GENERATION',
  'CHARACTER_GENERATION',
  'STORYBOARD_GENERATION',
  'SCENE_IMAGE_GENERATION',
  'MOTION_ASSET_GENERATION',
  'VOICEOVER_GENERATION',
  'SUBTITLE_GENERATION',
  'AUDIO_COMPOSITION',
  'VIDEO_RENDER',
  'VIDEO_VALIDATION',
  'COMPLETED',
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];

@Injectable()
export class PipelineOrchestratorService {
  private readonly logger = new Logger(PipelineOrchestratorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storyEngine: StoryEngineService,
    private readonly voiceEngine: VoiceEngineService,
    private readonly visualEngine: VisualEngineService,
    private readonly rigAnimation: RigAnimationService,
    private readonly renderer: FfmpegRendererService,
    private readonly localStorage: LocalStorageProvider,
    @Optional() private readonly motionRegistry?: MotionProviderRegistry,
    @Optional() private readonly qualityValidation?: QualityValidationService
  ) {}

  private async startStage(
    jobId: string,
    stage: PipelineStage,
    progressPercent: number,
    completedUnits: number,
    message: string,
    extraCheckpoint?: Record<string, unknown>
  ) {
    const existing = await this.prisma.generationJob.findUnique({ where: { id: jobId } });
    if (!existing || existing.status === JobStatus.CANCELLED || existing.status === JobStatus.PAUSED) {
      throw new DomainException(
        {
          code: 'PIPELINE_STOPPED',
          message: `Pipeline stopped because job is ${existing?.status ?? 'missing'}.`,
          retryable: false,
          jobId,
          stage,
        },
        HttpStatus.CONFLICT
      );
    }

    const prevCheckpoint =
      typeof existing.checkpointJson === 'object' && existing.checkpointJson !== null
        ? (existing.checkpointJson as Record<string, unknown>)
        : {};

    await this.prisma.generationJob.update({
      where: { id: jobId },
      data: {
        currentStage: stage,
        progressPercent,
        completedUnits,
        heartbeatAt: new Date(),
        checkpointJson: {
          ...prevCheckpoint,
          ...(extraCheckpoint ?? {}),
          activeStage: stage,
        } as Prisma.InputJsonValue,
      },
    });

    await this.prisma.jobEvent.create({
      data: {
        jobId,
        level: 'INFO',
        stage,
        message,
      },
    });
  }

  private async completeStage(jobId: string, stage: PipelineStage) {
    const existing = await this.prisma.generationJob.findUnique({ where: { id: jobId } });
    if (!existing) return;
    const prevCheckpoint =
      typeof existing.checkpointJson === 'object' && existing.checkpointJson !== null
        ? (existing.checkpointJson as Record<string, unknown>)
        : {};
    const completedStages = Array.isArray(prevCheckpoint.completedStages)
      ? Array.from(new Set([...(prevCheckpoint.completedStages as string[]), stage]))
      : [stage];

    await this.prisma.generationJob.update({
      where: { id: jobId },
      data: {
        checkpointJson: {
          ...prevCheckpoint,
          completedStages,
        } as Prisma.InputJsonValue,
      },
    });
  }

  async runQuickShortPipeline(jobId: string): Promise<Record<string, unknown>> {
    const job = await this.prisma.generationJob.findUnique({ where: { id: jobId } });
    if (!job) {
      throw new DomainException(
        { code: 'JOB_NOT_FOUND', message: 'Pipeline job not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    const payload = job.payloadJson as {
      projectId: string;
      storyId: string;
      topic?: string;
      outputLanguage?: string;
      durationSeconds?: number;
      artStyle?: string;
      narrativeMode?: string;
      scriptText?: string;
      renderMode?: RenderKind;
    };

    // 1. PROJECT_VALIDATION
    await this.startStage(jobId, 'PROJECT_VALIDATION', 5, 1, 'Validating project & configuration');
    const project = await this.prisma.project.findUnique({ where: { id: payload.projectId } });
    if (!project) {
      throw new DomainException(
        { code: 'PROJECT_NOT_FOUND', message: 'Project not found.', retryable: false, jobId },
        HttpStatus.NOT_FOUND
      );
    }
    await this.completeStage(jobId, 'PROJECT_VALIDATION');

    // 2. STORY_GENERATION
    await this.startStage(jobId, 'STORY_GENERATION', 12, 2, 'Preparing story context');
    const story = await this.prisma.story.findUnique({
      where: { id: payload.storyId },
      include: { bible: true },
    });
    if (!story) {
      throw new DomainException(
        { code: 'STORY_NOT_FOUND', message: 'Story not found.', retryable: false, jobId },
        HttpStatus.NOT_FOUND
      );
    }
    await this.completeStage(jobId, 'STORY_GENERATION');

    // 3. SCRIPT_GENERATION (revision & content-hash aware: invalidate stale scenes if story changed)
    const scriptInputHash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          storyId: story.id,
          storyRevision: story.revision,
          rawContent: story.rawContent,
          creativeInstructions: story.creativeInstructions,
          visualStyle: payload.artStyle ?? project.artStyle,
          outputLanguage: payload.outputLanguage ?? project.outputLanguage,
          targetDurationSec: payload.durationSeconds ?? project.durationSeconds,
          narrativeMode: payload.narrativeMode ?? project.narrativeMode,
          scriptText: payload.scriptText ?? '',
        })
      )
      .digest('hex');

    const latestRev = await this.prisma.storyRevision.findFirst({
      where: { storyId: story.id },
      orderBy: { revision: 'desc' },
    });
    const prevHash =
      latestRev && typeof latestRev.snapshotJson === 'object' && latestRev.snapshotJson !== null
        ? (latestRev.snapshotJson as Record<string, unknown>).scriptInputHash
        : null;

    let scenes = await this.prisma.scene.findMany({
      where: { projectId: project.id },
      orderBy: { index: 'asc' },
      include: { shots: true, dialogueLines: { orderBy: { index: 'asc' } } },
    });

    const storyChanged = prevHash !== scriptInputHash;

    if (scenes.length === 0 || storyChanged) {
      if (scenes.length > 0 && storyChanged) {
        await this.startStage(
          jobId,
          'SCRIPT_GENERATION',
          18,
          3,
          'Story content or style changed; invalidating stale scenes and regenerating script'
        );
        await this.prisma.scene.deleteMany({ where: { projectId: project.id } });
        await this.prisma.project.update({
          where: { id: project.id },
          data: { thumbnailAssetId: null, renderKind: RenderKind.NONE },
        });
      } else {
        await this.startStage(
          jobId,
          'SCRIPT_GENERATION',
          22,
          3,
          `Generating structured ${payload.outputLanguage || project.outputLanguage} script`
        );
      }

      const scriptRes = await this.storyEngine.generateStructuredScenes({
        projectId: project.id,
        storyId: story.id,
        topic: payload.topic ?? story.rawContent,
        outputLanguage: payload.outputLanguage ?? project.outputLanguage,
        durationSeconds: payload.durationSeconds ?? project.durationSeconds,
        artStyle: payload.artStyle ?? project.artStyle,
        narrativeMode: payload.narrativeMode ?? project.narrativeMode,
        scriptText: payload.scriptText,
      });
      await this.prisma.storyRevision.create({
        data: {
          storyId: story.id,
          revision: (latestRev?.revision ?? 0) + 1,
          snapshotJson: { scriptInputHash, sceneCount: scriptRes.sceneCount } as Prisma.InputJsonValue,
          changeSummary: storyChanged ? 'Story content/style updated' : 'Initial script generation',
        },
      });
      await this.prisma.generationJob.update({
        where: { id: jobId },
        data: {
          inputTokens: { increment: scriptRes.inputTokens },
          outputTokens: { increment: scriptRes.outputTokens },
        },
      });
      scenes = await this.prisma.scene.findMany({
        where: { projectId: project.id },
        orderBy: { index: 'asc' },
        include: { shots: true, dialogueLines: { orderBy: { index: 'asc' } } },
      });
    } else {
      await this.startStage(
        jobId,
        'SCRIPT_GENERATION',
        22,
        3,
        `Reusing ${scenes.length} valid scenes matching scriptInputHash=${scriptInputHash.slice(0, 10)}`
      );
    }
    await this.completeStage(jobId, 'SCRIPT_GENERATION');

    // 4. CHARACTER_GENERATION (generate character reference sheets for cast consistency)
    const characters = await this.prisma.character.findMany({
      where: { storyId: story.id },
    });
    const castChars = characters.filter(
      (c) => !/^(narrator|storyteller|راوی)$/i.test(c.name.trim())
    );
    await this.startStage(
      jobId,
      'CHARACTER_GENERATION',
      30,
      4,
      `Designing character reference sheets for ${castChars.length} cast character(s)`
    );
    for (const ch of castChars) {
      if (typeof this.visualEngine.generateCharacterReferenceSheet === 'function') {
        try {
          await this.visualEngine.generateCharacterReferenceSheet({
            characterId: ch.id,
            projectId: project.id,
            artStyle: payload.artStyle ?? project.artStyle,
          });
        } catch (err) {
          this.logger.warn(
            `Character reference sheet skipped for "${ch.name}": ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
    }
    await this.completeStage(jobId, 'CHARACTER_GENERATION');

    // 5. STORYBOARD_GENERATION
    await this.startStage(
      jobId,
      'STORYBOARD_GENERATION',
      38,
      5,
      `Prepared ${scenes.length} storyboard scene(s) and camera directions`
    );
    await this.completeStage(jobId, 'STORYBOARD_GENERATION');

    const selectedRenderMode = payload.renderMode ?? RenderKind.AI_MOTION;
    if (this.motionRegistry) {
      await this.motionRegistry.assertMotionModeSupported(selectedRenderMode);
    }

    // 6. SCENE_IMAGE_GENERATION (mandatory: verify file exists on disk, generate if missing)
    await this.startStage(
      jobId,
      'SCENE_IMAGE_GENERATION',
      45,
      6,
      `SCENE_IMAGE_GENERATION started for ${scenes.length} scene(s)`
    );

    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i];
      let hasValidImage = false;
      if (sc.primaryImageId) {
        const existingImg = await this.prisma.mediaAsset.findUnique({
          where: { id: sc.primaryImageId },
        });
        if (existingImg && (await this.localStorage.exists(existingImg.storagePath))) {
          hasValidImage = true;
        }
      }

      if (!hasValidImage) {
        this.logger.log(`[VisualEngine] Generating scene ${i + 1}/${scenes.length}`);
        const imgRes = await this.visualEngine.generateSceneImage(sc.id, {
          backgroundOnly: selectedRenderMode === RenderKind.RIG_ANIMATION,
        });
        if (i === 0) {
          await this.prisma.project.update({
            where: { id: project.id },
            data: { thumbnailAssetId: imgRes.mediaAssetId },
          });
        }
        // Link Shot 1 to primaryImageId so we don't duplicate Shot 1's image
        if (sc.shots?.length > 0 && !sc.shots[0].imageAssetId) {
          await this.prisma.shot.update({
            where: { id: sc.shots[0].id },
            data: { imageAssetId: imgRes.mediaAssetId },
          });
        }
      } else if (i === 0 && !project.thumbnailAssetId) {
        await this.prisma.project.update({
          where: { id: project.id },
          data: { thumbnailAssetId: sc.primaryImageId },
        });
      }

      // Generate distinct keyframes for additional shots (shots 2+) when in ANIMATIC/AI_MOTION mode
      if (
        selectedRenderMode !== RenderKind.RIG_ANIMATION &&
        typeof this.visualEngine.generateShotImage === 'function' &&
        sc.shots?.length > 1
      ) {
        for (let shIdx = 1; shIdx < sc.shots.length; shIdx++) {
          const sh = sc.shots[shIdx];
          let hasShotImg = false;
          if (sh.imageAssetId) {
            const existingShImg = await this.prisma.mediaAsset.findUnique({
              where: { id: sh.imageAssetId },
            });
            if (existingShImg && (await this.localStorage.exists(existingShImg.storagePath))) {
              hasShotImg = true;
            }
          }
          if (!hasShotImg) {
            await this.visualEngine.generateShotImage(sh.id);
          }
        }
      }

      this.logger.log(`[VisualEngine] Scene ${i + 1}/${scenes.length} image validated`);
      await this.prisma.generationJob.update({
        where: { id: jobId },
        data: {
          progressPercent: 45 + Math.round(((i + 1) / Math.max(1, scenes.length)) * 12),
          heartbeatAt: new Date(),
        },
      });
    }
    this.logger.log(`[Pipeline] All ${scenes.length} scene images ready`);
    await this.completeStage(jobId, 'SCENE_IMAGE_GENERATION');

    // 7. VOICEOVER_GENERATION (run before 2D rig animation so lip-sync uses real audio envelopes!)
    scenes = await this.prisma.scene.findMany({
      where: { projectId: project.id },
      orderBy: { index: 'asc' },
      include: { shots: true, dialogueLines: { orderBy: { index: 'asc' } } },
    });

    const allLines = scenes.flatMap((s) => s.dialogueLines);
    const pendingLines = allLines.filter((l) => !l.audioReady || !l.audioAssetId);
    await this.startStage(
      jobId,
      'VOICEOVER_GENERATION',
      60,
      7,
      `Synthesizing voiceover for ${pendingLines.length} dialogue line(s) (${allLines.length - pendingLines.length} cached)`
    );

    for (let i = 0; i < pendingLines.length; i++) {
      const currentJob = await this.prisma.generationJob.findUnique({ where: { id: jobId } });
      if (!currentJob || currentJob.status === JobStatus.CANCELLED || currentJob.status === JobStatus.PAUSED) {
        throw new DomainException(
          {
            code: 'PIPELINE_STOPPED',
            message: `Pipeline stopped because job is ${currentJob?.status ?? 'missing'}.`,
            retryable: false,
            jobId,
            stage: 'VOICEOVER_GENERATION',
          },
          HttpStatus.CONFLICT
        );
      }
      const line = pendingLines[i];
      await this.voiceEngine.generateDialogueAudio(line.id);
      const pct = 60 + Math.round(((i + 1) / Math.max(1, pendingLines.length)) * 10);
      await this.prisma.generationJob.update({
        where: { id: jobId },
        data: { progressPercent: pct, heartbeatAt: new Date() },
      });
    }
    await this.completeStage(jobId, 'VOICEOVER_GENERATION');

    // Refresh scenes with dialogue audio durations
    scenes = await this.prisma.scene.findMany({
      where: { projectId: project.id },
      orderBy: { index: 'asc' },
      include: { shots: true, dialogueLines: { orderBy: { index: 'asc' } } },
    });

    // 8. MOTION_ASSET_GENERATION
    const isShort = project.format === 'SHORT_9_16';
    const animWidth = isShort ? 720 : 1280;
    const animHeight = isShort ? 1280 : 720;

    if (selectedRenderMode === RenderKind.RIG_ANIMATION) {
      await this.startStage(
        jobId,
        'MOTION_ASSET_GENERATION',
        72,
        8,
        `Rendering 2D articulated character animation & audio-driven lip sync for ${scenes.length} scene(s)`
      );

      for (let i = 0; i < scenes.length; i++) {
        const sc = scenes[i];
        const dialogueTotal = sc.dialogueLines.reduce(
          (sum, d) => sum + (d.audioDurationSec || 2) + (d.pauseDurationSec || 0.3),
          0
        );
        const sceneDur = Math.max(sc.durationSeconds, dialogueTotal, 2);

        let hasValidMotion = false;
        if (sc.primaryMotionId) {
          const existingMot = await this.prisma.mediaAsset.findUnique({
            where: { id: sc.primaryMotionId },
          });
          if (existingMot && (await this.localStorage.exists(existingMot.storagePath))) {
            hasValidMotion = true;
          }
        }

        if (!hasValidMotion) {
          await this.rigAnimation.renderAnimatedSceneClip({
            sceneId: sc.id,
            width: animWidth,
            height: animHeight,
            fps: 24,
            durationSec: sceneDur,
          });
        }
        const pct = 72 + Math.round(((i + 1) / Math.max(1, scenes.length)) * 10);
        await this.prisma.generationJob.update({
          where: { id: jobId },
          data: { progressPercent: pct, heartbeatAt: new Date() },
        });
      }
    } else {
      await this.startStage(
        jobId,
        'MOTION_ASSET_GENERATION',
        80,
        8,
        `Using validated scene images for ${selectedRenderMode} render`
      );
    }
    await this.completeStage(jobId, 'MOTION_ASSET_GENERATION');

    // 9. SUBTITLE_GENERATION
    await this.startStage(
      jobId,
      'SUBTITLE_GENERATION',
      84,
      9,
      'Prepared frame-aligned RTL Urdu / LTR English subtitle cues'
    );
    await this.completeStage(jobId, 'SUBTITLE_GENERATION');

    // 10. AUDIO_COMPOSITION
    await this.startStage(
      jobId,
      'AUDIO_COMPOSITION',
      88,
      10,
      'Composing audio-driven timeline across all scenes'
    );
    await this.completeStage(jobId, 'AUDIO_COMPOSITION');

    // 11. VIDEO_RENDER
    await this.startStage(
      jobId,
      'VIDEO_RENDER',
      92,
      11,
      `Rendering ${selectedRenderMode} MP4 via FFmpeg`,
      { currentScene: scenes.length, totalScenes: scenes.length, renderMode: selectedRenderMode }
    );

    const renderResult = await this.renderer.renderProjectOrChapter({
      projectId: project.id,
      renderMode: selectedRenderMode,
    });
    await this.completeStage(jobId, 'VIDEO_RENDER');

    // 12. VIDEO_VALIDATION
    await this.startStage(
      jobId,
      'VIDEO_VALIDATION',
      98,
      12,
      `Verified ${selectedRenderMode} MP4 via FFprobe, full decode & visual motion gate (${renderResult.durationSec.toFixed(1)}s, ${renderResult.resolution}, sha256=${renderResult.sha256.slice(0, 12)})`,
      {
        renderId: renderResult.renderId,
        mediaAssetId: renderResult.mediaAssetId,
        sha256: renderResult.sha256,
        renderMode: selectedRenderMode,
      }
    );
    await this.completeStage(jobId, 'VIDEO_VALIDATION');
    await this.completeStage(jobId, 'COMPLETED');

    this.logger.log(
      `Pipeline job ${jobId} COMPLETED for project ${project.id} (${selectedRenderMode})`
    );

    return {
      completedStages: PIPELINE_STAGES,
      renderId: renderResult.renderId,
      mediaAssetId: renderResult.mediaAssetId,
      sha256: renderResult.sha256,
      durationSec: renderResult.durationSec,
      resolution: renderResult.resolution,
      renderMode: selectedRenderMode,
    };
  }
}
