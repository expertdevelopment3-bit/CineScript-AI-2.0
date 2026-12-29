import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JobCategory, Prisma } from '@prisma/client';
import { IsArray, IsBoolean, IsNumber, IsOptional, IsString } from 'class-validator';
import { ApprovalsService } from '../approvals/approvals.service';
import { DomainException } from '../common/errors/domain.exception';
import { PrismaService } from '../database/prisma.service';
import { JobsService } from '../jobs/jobs.service';

@Injectable()
export class ScenesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly approvals: ApprovalsService
  ) {}

  async listScenes(filters: { projectId?: string; chapterId?: string }) {
    const scenes = await this.prisma.scene.findMany({
      where: {
        ...(filters.projectId ? { projectId: filters.projectId } : {}),
        ...(filters.chapterId ? { chapterId: filters.chapterId } : {}),
      },
      orderBy: { index: 'asc' },
      include: {
        shots: { orderBy: { index: 'asc' } },
        dialogueLines: { orderBy: { index: 'asc' } },
      },
    });

    return scenes.map((sc) => ({
      id: sc.id,
      projectId: sc.projectId,
      chapterId: sc.chapterId,
      index: sc.index,
      title: sc.title,
      durationSeconds: sc.durationSeconds,
      thumbnailUrl: sc.primaryImageId ? `/api/v1/media/${sc.primaryImageId}/content` : '',
      backgroundPrompt: sc.backgroundPrompt,
      imagePrompt: sc.imagePrompt,
      motionPrompt: sc.motionPrompt,
      cameraMovement: sc.cameraMovement,
      expression: sc.expression,
      gesture: sc.gesture,
      soundEffects: Array.isArray(sc.soundEffectsJson) ? sc.soundEffectsJson : [],
      narration: sc.narration,
      narrationIsRtl: sc.narrationIsRtl,
      visibleCharacterIds: Array.isArray(sc.visibleCharIdsJson) ? sc.visibleCharIdsJson : [],
      dialogues: sc.dialogueLines.map((dl) => ({
        id: dl.id,
        speakerId: dl.speakerId ?? '',
        text: dl.displayText,
        ttsText: dl.ttsText,
        language: dl.language,
        isRtl: dl.isRtl,
        emotion: dl.emotion,
        audioDurationSec: dl.audioDurationSec,
        audioReady: dl.audioReady,
        audioUrl: dl.audioAssetId ? `/api/v1/media/${dl.audioAssetId}/content` : undefined,
        status: dl.status,
      })),
      subtitleText: sc.subtitleText,
      subtitleIsRtl: sc.subtitleIsRtl,
      imageStatus: sc.imageStatus,
      motionStatus: sc.motionStatus,
      revision: sc.revision,
      lastError: sc.lastError ?? undefined,
      shots: sc.shots,
    }));
  }

  async updateScene(
    id: string,
    patch: {
      title?: string;
      durationSeconds?: number;
      backgroundPrompt?: string;
      imagePrompt?: string;
      motionPrompt?: string;
      cameraMovement?: string;
      expression?: string;
      gesture?: string;
      narration?: string;
      subtitleText?: string;
      visibleCharacterIds?: string[];
    }
  ) {
    const existing = await this.prisma.scene.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        { code: 'SCENE_NOT_FOUND', message: 'Scene not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    const imageChanged =
      (patch.imagePrompt !== undefined && patch.imagePrompt !== existing.imagePrompt) ||
      (patch.backgroundPrompt !== undefined && patch.backgroundPrompt !== existing.backgroundPrompt) ||
      patch.visibleCharacterIds !== undefined;

    const motionChanged =
      imageChanged ||
      (patch.motionPrompt !== undefined && patch.motionPrompt !== existing.motionPrompt) ||
      (patch.cameraMovement !== undefined && patch.cameraMovement !== existing.cameraMovement);

    // Camera cut / image prompt changes preserve unchanged dialogue audio
    const updated = await this.prisma.scene.update({
      where: { id },
      data: {
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.durationSeconds !== undefined ? { durationSeconds: patch.durationSeconds } : {}),
        ...(patch.backgroundPrompt !== undefined ? { backgroundPrompt: patch.backgroundPrompt } : {}),
        ...(patch.imagePrompt !== undefined ? { imagePrompt: patch.imagePrompt } : {}),
        ...(patch.motionPrompt !== undefined ? { motionPrompt: patch.motionPrompt } : {}),
        ...(patch.cameraMovement !== undefined ? { cameraMovement: patch.cameraMovement } : {}),
        ...(patch.expression !== undefined ? { expression: patch.expression } : {}),
        ...(patch.gesture !== undefined ? { gesture: patch.gesture } : {}),
        ...(patch.narration !== undefined
          ? {
              narration: patch.narration,
              narrationIsRtl: /[\u0600-\u06FF]/.test(patch.narration),
            }
          : {}),
        ...(patch.subtitleText !== undefined
          ? {
              subtitleText: patch.subtitleText,
              subtitleIsRtl: /[\u0600-\u06FF]/.test(patch.subtitleText),
            }
          : {}),
        ...(patch.visibleCharacterIds !== undefined
          ? { visibleCharIdsJson: patch.visibleCharacterIds as Prisma.InputJsonValue }
          : {}),
        ...(imageChanged ? { imageStatus: 'stale' } : {}),
        ...(motionChanged ? { motionStatus: 'stale' } : {}),
        revision: existing.revision + 1,
      },
    });

    if (imageChanged || motionChanged) {
      await this.approvals.invalidateApprovals({
        projectId: existing.projectId,
        reason: `Scene ${existing.index} modified; visual/video re-approval required.`,
      });
    }

    return updated;
  }

  async updateDialogue(
    dialogueId: string,
    patch: { displayText?: string; ttsText?: string; speakerId?: string; emotion?: string; isRtl?: boolean }
  ) {
    const existing = await this.prisma.dialogueLine.findUnique({
      where: { id: dialogueId },
      include: { scene: true },
    });
    if (!existing) {
      throw new DomainException(
        { code: 'DIALOGUE_NOT_FOUND', message: 'Dialogue line not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    const textChanged =
      (patch.displayText !== undefined && patch.displayText !== existing.displayText) ||
      (patch.ttsText !== undefined && patch.ttsText !== existing.ttsText) ||
      (patch.speakerId !== undefined && patch.speakerId !== existing.speakerId);

    const nextDisplay = patch.displayText ?? existing.displayText;
    const nextTts = patch.ttsText ?? (patch.displayText !== undefined ? patch.displayText : existing.ttsText);

    const updated = await this.prisma.dialogueLine.update({
      where: { id: dialogueId },
      data: {
        displayText: nextDisplay,
        ttsText: nextTts,
        ...(patch.speakerId !== undefined ? { speakerId: patch.speakerId } : {}),
        ...(patch.emotion !== undefined ? { emotion: patch.emotion } : {}),
        isRtl: patch.isRtl ?? /[\u0600-\u06FF]/.test(nextDisplay),
        ...(textChanged ? { audioReady: false, status: 'pending', audioAssetId: null } : {}),
        revision: existing.revision + 1,
      },
    });

    if (textChanged) {
      await this.approvals.invalidateApprovals({
        projectId: existing.scene.projectId,
        reason: 'Dialogue text/speaker modified; audio and final video re-approval required.',
      });
    }

    return updated;
  }

  async enqueueRegenerateImage(sceneId: string) {
    const scene = await this.prisma.scene.findUnique({ where: { id: sceneId } });
    if (!scene) {
      throw new DomainException(
        { code: 'SCENE_NOT_FOUND', message: 'Scene not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }
    await this.prisma.scene.update({ where: { id: sceneId }, data: { imageStatus: 'generating' } });
    const job = await this.jobs.enqueueJob({
      idempotencyKey: `regen-img:${sceneId}:rev${scene.revision}:${Date.now()}`,
      category: JobCategory.IMAGE_GENERATION,
      projectId: scene.projectId,
      chapterId: scene.chapterId ?? undefined,
      sceneId: scene.id,
      sourceRevision: scene.revision,
      currentStage: 'IMAGE_GENERATION',
      totalUnits: 1,
      payload: { sceneId },
    });
    return { jobId: job.id, status: job.status, stage: job.currentStage, progress: 0 };
  }

  async enqueueRegenerateMotion(sceneId: string) {
    const scene = await this.prisma.scene.findUnique({ where: { id: sceneId } });
    if (!scene) {
      throw new DomainException(
        { code: 'SCENE_NOT_FOUND', message: 'Scene not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }
    await this.prisma.scene.update({ where: { id: sceneId }, data: { motionStatus: 'generating' } });
    const job = await this.jobs.enqueueJob({
      idempotencyKey: `regen-motion:${sceneId}:rev${scene.revision}:${Date.now()}`,
      category: JobCategory.MOTION_GENERATION,
      projectId: scene.projectId,
      chapterId: scene.chapterId ?? undefined,
      sceneId: scene.id,
      sourceRevision: scene.revision,
      currentStage: 'MOTION_GENERATION',
      totalUnits: 1,
      payload: { sceneId },
    });
    return { jobId: job.id, status: job.status, stage: job.currentStage, progress: 0 };
  }

  async enqueueRegenerateAudio(dialogueId: string) {
    const dl = await this.prisma.dialogueLine.findUnique({
      where: { id: dialogueId },
      include: { scene: true },
    });
    if (!dl) {
      throw new DomainException(
        { code: 'DIALOGUE_NOT_FOUND', message: 'Dialogue line not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }
    await this.prisma.dialogueLine.update({
      where: { id: dialogueId },
      data: { status: 'regenerating' },
    });
    const job = await this.jobs.enqueueJob({
      idempotencyKey: `regen-audio:${dialogueId}:rev${dl.revision}:${Date.now()}`,
      category: JobCategory.VOICE_GENERATION,
      projectId: dl.scene.projectId,
      chapterId: dl.scene.chapterId ?? undefined,
      sceneId: dl.sceneId,
      sourceRevision: dl.revision,
      currentStage: 'VOICE_GENERATION',
      totalUnits: 1,
      payload: { dialogueId },
    });
    return { jobId: job.id, status: job.status, stage: job.currentStage, progress: 0 };
  }
}

export class UpdateSceneDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsNumber() durationSeconds?: number;
  @IsOptional() @IsString() backgroundPrompt?: string;
  @IsOptional() @IsString() imagePrompt?: string;
  @IsOptional() @IsString() motionPrompt?: string;
  @IsOptional() @IsString() cameraMovement?: string;
  @IsOptional() @IsString() expression?: string;
  @IsOptional() @IsString() gesture?: string;
  @IsOptional() @IsString() narration?: string;
  @IsOptional() @IsString() subtitleText?: string;
  @IsOptional() @IsArray() visibleCharacterIds?: string[];
}

export class UpdateDialogueDto {
  @IsOptional() @IsString() displayText?: string;
  @IsOptional() @IsString() ttsText?: string;
  @IsOptional() @IsString() speakerId?: string;
  @IsOptional() @IsString() emotion?: string;
  @IsOptional() @IsBoolean() isRtl?: boolean;
}

@ApiTags('Scenes & Dialogue')
@ApiBearerAuth()
@Controller()
export class ScenesController {
  constructor(private readonly scenesService: ScenesService) {}

  @Get('scenes')
  listAll(@Query('projectId') projectId?: string, @Query('chapterId') chapterId?: string) {
    return this.scenesService.listScenes({ projectId, chapterId });
  }

  @Get('chapters/:chapterId/scenes')
  listByChapter(@Param('chapterId') chapterId: string) {
    return this.scenesService.listScenes({ chapterId });
  }

  @Patch('scenes/:id')
  updateScene(@Param('id') id: string, @Body() dto: UpdateSceneDto) {
    return this.scenesService.updateScene(id, dto);
  }

  @Post('scenes/:id/regenerate-image')
  @HttpCode(HttpStatus.ACCEPTED)
  regenImage(@Param('id') id: string) {
    return this.scenesService.enqueueRegenerateImage(id);
  }

  @Post('scenes/:id/regenerate-motion')
  @HttpCode(HttpStatus.ACCEPTED)
  regenMotion(@Param('id') id: string) {
    return this.scenesService.enqueueRegenerateMotion(id);
  }

  @Patch('dialogue/:id')
  updateDialogue(@Param('id') id: string, @Body() dto: UpdateDialogueDto) {
    return this.scenesService.updateDialogue(id, dto);
  }

  @Post('dialogue/:id/regenerate-audio')
  @HttpCode(HttpStatus.ACCEPTED)
  regenAudio(@Param('id') id: string) {
    return this.scenesService.enqueueRegenerateAudio(id);
  }
}

@Module({
  controllers: [ScenesController],
  providers: [ScenesService],
  exports: [ScenesService],
})
export class ScenesModule {}
