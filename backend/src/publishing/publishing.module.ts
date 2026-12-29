import { Body, Controller, Get, HttpStatus, Injectable, Module, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApprovalStatus, JobCategory, PublishStatus, RenderKind, VideoVisibility } from '@prisma/client';
import { IsBoolean, IsDateString, IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { DomainException } from '../common/errors/domain.exception';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';
import { JobsService } from '../jobs/jobs.service';

@Injectable()
export class PublishingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly audit: AuditService
  ) {}

  async listSchedule() {
    const items = await this.prisma.publishSchedule.findMany({
      orderBy: { scheduledAtUtc: 'asc' },
      include: {
        project: { select: { title: true, renderKind: true, revision: true } },
        channel: { select: { title: true } },
        render: { select: { id: true, sha256: true, qaStatus: true, renderMode: true } },
        uploads: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });

    return items.map((p) => ({
      id: p.id,
      projectId: p.projectId,
      projectName: p.project.title,
      channelId: p.channelId,
      channelName: p.channel.title,
      scheduledAt: p.scheduledAtUtc.toISOString(),
      status: p.status.toLowerCase(),
      holdReason: p.holdReason ?? undefined,
      approvalStatus: p.render ? 'approved' : 'pending_review',
      renderKind:
        p.project.renderKind === 'ANIMATIC'
          ? 'animatic_preview'
          : p.project.renderKind === 'AI_MOTION' || p.project.renderKind === 'RIG_ANIMATION'
          ? 'motion_render'
          : 'none',
      youtubeVideoId: p.uploads[0]?.youtubeVideoId ?? undefined,
      visibility: p.visibility.toLowerCase(),
      thumbnailUrl: '',
      isDemoData: false,
    }));
  }

  async validatePublishEligibility(params: {
    projectId: string;
    renderId: string;
    expectedRevision: number;
  }) {
    const project = await this.prisma.project.findUnique({ where: { id: params.projectId } });
    if (!project) {
      throw new DomainException(
        { code: 'PROJECT_NOT_FOUND', message: 'Project not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    if (project.revision !== params.expectedRevision) {
      throw new DomainException(
        {
          code: 'STALE_REVISION_PUBLISH_BLOCKED',
          message: `Stale revision ${params.expectedRevision}; current revision is ${project.revision}.`,
          retryable: false,
        },
        HttpStatus.CONFLICT
      );
    }

    const render = await this.prisma.render.findUnique({ where: { id: params.renderId } });
    if (!render || render.projectId !== project.id) {
      throw new DomainException(
        { code: 'RENDER_NOT_FOUND', message: 'Render not found for project.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    if (render.qaStatus !== 'PASSED' || !render.sha256) {
      throw new DomainException(
        {
          code: 'RENDER_QA_REQUIRED',
          message: 'Only QA-verified MP4 renders can be published.',
          retryable: false,
        },
        HttpStatus.PRECONDITION_FAILED
      );
    }

    if (render.renderMode === RenderKind.NONE || render.renderMode === RenderKind.ANIMATIC) {
      throw new DomainException(
        {
          code: 'ANIMATIC_PUBLISH_BLOCKED',
          message: 'Animatic previews cannot be published to YouTube. Complete a production motion render first.',
          retryable: false,
        },
        HttpStatus.PRECONDITION_FAILED
      );
    }

    if (render.sourceRevision !== project.revision) {
      throw new DomainException(
        {
          code: 'STALE_RENDER_BLOCKED',
          message: 'Render was produced from an older project revision.',
          retryable: false,
        },
        HttpStatus.CONFLICT
      );
    }

    const approval = await this.prisma.approval.findFirst({
      where: {
        projectId: project.id,
        entityType: 'VIDEO',
        renderId: render.id,
        videoSha256: render.sha256,
        revision: project.revision,
        status: ApprovalStatus.APPROVED,
      },
    });

    if (!approval) {
      throw new DomainException(
        {
          code: 'VIDEO_APPROVAL_REQUIRED',
          message: 'Final production video approval matching this exact render hash and revision is required.',
          retryable: false,
        },
        HttpStatus.PRECONDITION_FAILED
      );
    }

    const existingUpload = await this.prisma.youTubeUpload.findFirst({
      where: { renderId: render.id, status: 'COMPLETED' },
    });
    if (existingUpload) {
      throw new DomainException(
        {
          code: 'DUPLICATE_UPLOAD_BLOCKED',
          message: `This render was already uploaded (YouTube ID: ${existingUpload.youtubeVideoId}).`,
          retryable: false,
        },
        HttpStatus.CONFLICT
      );
    }

    return { project, render, approval };
  }

  async scheduleOrPublish(dto: {
    projectId: string;
    renderId: string;
    channelId: string;
    scheduledAtUtc: string;
    visibility: VideoVisibility;
    expectedRevision: number;
    title?: string;
    description?: string;
    madeForKids?: boolean;
    aiDisclosure?: boolean;
    executeNow?: boolean;
  }) {
    const env = getEnv();
    const { project, render } = await this.validatePublishEligibility({
      projectId: dto.projectId,
      renderId: dto.renderId,
      expectedRevision: dto.expectedRevision,
    });

    if (dto.executeNow && !env.AUTO_PUBLISH && dto.visibility === VideoVisibility.PUBLIC) {
      throw new DomainException(
        {
          code: 'AUTO_PUBLISH_DISABLED',
          message: 'AUTO_PUBLISH=false blocks automatic public YouTube publishing.',
          retryable: false,
        },
        HttpStatus.FORBIDDEN
      );
    }

    const schedule = await this.prisma.publishSchedule.create({
      data: {
        projectId: project.id,
        renderId: render.id,
        channelId: dto.channelId,
        scheduledAtUtc: new Date(dto.scheduledAtUtc),
        visibility: dto.visibility,
        status: PublishStatus.SCHEDULED,
        title: dto.title ?? project.title,
        description: dto.description ?? '',
        madeForKids: dto.madeForKids ?? false,
        aiDisclosure: dto.aiDisclosure ?? true,
      },
    });

    if (dto.executeNow) {
      const job = await this.jobs.enqueueJob({
        idempotencyKey: `yt-upload:${render.id}:${dto.channelId}`,
        category: JobCategory.YOUTUBE_UPLOAD,
        projectId: project.id,
        sourceRevision: project.revision,
        currentStage: 'YOUTUBE_UPLOAD',
        totalUnits: 1,
        payload: { scheduleId: schedule.id, renderId: render.id, channelId: dto.channelId },
      });
      return { scheduleId: schedule.id, status: 'QUEUED', jobId: job.id };
    }

    await this.audit.log({
      actor: 'Owner',
      action: `scheduled publication for ${project.title}`,
      targetType: 'PublishSchedule',
      targetId: schedule.id,
      kind: 'publish',
    });

    return { scheduleId: schedule.id, status: 'SCHEDULED' };
  }

  async previewMonthlyPlan(dto: {
    storyId: string;
    channelId: string;
    startDateUtc: string;
    frequencyDays?: number;
    preferredHourUtc?: number;
  }) {
    const story = await this.prisma.story.findUnique({
      where: { id: dto.storyId },
      include: { chapters: { orderBy: { number: 'asc' }, include: { renders: true } } },
    });
    if (!story) {
      throw new DomainException(
        { code: 'STORY_NOT_FOUND', message: 'Story not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    const start = new Date(dto.startDateUtc);
    const freq = Math.max(1, dto.frequencyDays ?? 2);
    const existingChannelSchedules = await this.prisma.publishSchedule.findMany({
      where: { channelId: dto.channelId, status: PublishStatus.SCHEDULED },
    });

    const plan = story.chapters.map((ch, idx) => {
      const targetDate = new Date(start.getTime() + idx * freq * 86_400_000);
      if (dto.preferredHourUtc !== undefined) {
        targetDate.setUTCHours(dto.preferredHourUtc, 0, 0, 0);
      }

      const conflicts: string[] = [];
      const latestRender = ch.renders[0];
      if (!latestRender || latestRender.qaStatus !== 'PASSED') {
        conflicts.push('Missing QA-passed MP4 render');
      }
      if (ch.needsReview) {
        conflicts.push('Chapter flagged for continuity review');
      }
      const sameDayCollision = existingChannelSchedules.some(
        (s) => s.scheduledAtUtc.toISOString().slice(0, 10) === targetDate.toISOString().slice(0, 10)
      );
      if (sameDayCollision) {
        conflicts.push('Channel already has a scheduled upload on this date');
      }

      return {
        chapterId: ch.id,
        chapterNumber: ch.number,
        chapterTitle: ch.title,
        scheduledAtUtc: targetDate.toISOString(),
        status: conflicts.length > 0 ? 'HOLD' : 'READY',
        conflicts,
      };
    });

    return {
      dryRun: true,
      storyId: story.id,
      channelId: dto.channelId,
      totalChapters: plan.length,
      readyCount: plan.filter((p) => p.status === 'READY').length,
      holdCount: plan.filter((p) => p.status === 'HOLD').length,
      plan,
    };
  }
}

export class PublishDto {
  @IsString() projectId!: string;
  @IsString() renderId!: string;
  @IsString() channelId!: string;
  @IsDateString() scheduledAtUtc!: string;
  @IsEnum(VideoVisibility) visibility!: VideoVisibility;
  @IsInt() expectedRevision!: number;
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsBoolean() madeForKids?: boolean;
  @IsOptional() @IsBoolean() aiDisclosure?: boolean;
  @IsOptional() @IsBoolean() executeNow?: boolean;
}

@ApiTags('Publishing')
@ApiBearerAuth()
@Controller('publishing')
export class PublishingController {
  constructor(private readonly publishingService: PublishingService) {}

  @Get('schedule')
  listSchedule() {
    return this.publishingService.listSchedule();
  }

  @Post('preview')
  preview(
    @Body()
    body: {
      storyId: string;
      channelId: string;
      startDateUtc: string;
      frequencyDays?: number;
      preferredHourUtc?: number;
    }
  ) {
    return this.publishingService.previewMonthlyPlan(body);
  }

  @Post('publish')
  publish(@Body() dto: PublishDto) {
    return this.publishingService.scheduleOrPublish(dto);
  }
}

@Module({
  controllers: [PublishingController],
  providers: [PublishingService],
  exports: [PublishingService],
})
export class PublishingModule {}
