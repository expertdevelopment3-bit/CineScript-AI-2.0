import { HttpStatus, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { JobCategory, JobStatus, Prisma } from '@prisma/client';
import PgBoss from 'pg-boss';
import { AuditService } from '../audit/audit.service';
import { DomainException } from '../common/errors/domain.exception';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';

export const QUEUE_NAMES: Record<JobCategory, string> = {
  STORY_ANALYSIS: 'story.analysis',
  STORY_OUTLINE: 'story.outline',
  SCRIPT_GENERATION: 'script.generation',
  CHARACTER_REFERENCE: 'character.reference',
  IMAGE_GENERATION: 'image.generation',
  VOICE_GENERATION: 'voice.generation',
  MOTION_GENERATION: 'motion.generation',
  VIDEO_RENDER: 'video.render',
  QUALITY_CHECK: 'quality.check',
  MEDIA_UPLOAD: 'media.upload',
  YOUTUBE_UPLOAD: 'youtube.upload',
};

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private boss: PgBoss | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.DISABLE_PGBOSS === 'true') return;
    const env = getEnv();
    this.boss = new PgBoss({
      connectionString: env.DATABASE_URL,
      schema: 'pgboss',
    });
    this.boss.on('error', (err) => this.logger.error(`pg-boss error: ${err.message}`));
    await this.boss.start();
    for (const q of Object.values(QUEUE_NAMES)) {
      await this.boss.createQueue(q);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.boss) {
      await this.boss.stop({ graceful: true });
      this.boss = null;
    }
  }

  getBoss(): PgBoss | null {
    return this.boss;
  }

  async enqueueJob(params: {
    idempotencyKey: string;
    category: JobCategory;
    projectId?: string;
    storyId?: string;
    chapterId?: string;
    sceneId?: string;
    shotId?: string;
    sourceRevision?: number;
    currentStage: string;
    totalUnits?: number;
    provider?: string;
    model?: string;
    payload?: Record<string, unknown>;
    singletonSeconds?: number;
  }) {
    const existing = await this.prisma.generationJob.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      if (
        existing.status === JobStatus.QUEUED ||
        existing.status === JobStatus.RUNNING ||
        existing.status === JobStatus.WAITING_PROVIDER
      ) {
        return existing;
      }
    }

    const job = existing
      ? await this.prisma.generationJob.update({
          where: { id: existing.id },
          data: {
            status: JobStatus.QUEUED,
            currentStage: params.currentStage,
            lastErrorCode: null,
            lastErrorMessage: null,
            payloadJson: (params.payload ?? {}) as Prisma.InputJsonValue,
          },
        })
      : await this.prisma.generationJob.create({
          data: {
            idempotencyKey: params.idempotencyKey,
            category: params.category,
            status: JobStatus.QUEUED,
            projectId: params.projectId ?? null,
            storyId: params.storyId ?? null,
            chapterId: params.chapterId ?? null,
            sceneId: params.sceneId ?? null,
            shotId: params.shotId ?? null,
            sourceRevision: params.sourceRevision ?? 1,
            currentStage: params.currentStage,
            totalUnits: params.totalUnits ?? 1,
            provider: params.provider ?? null,
            model: params.model ?? null,
            payloadJson: (params.payload ?? {}) as Prisma.InputJsonValue,
          },
        });

    await this.prisma.jobEvent.create({
      data: {
        jobId: job.id,
        level: 'INFO',
        stage: params.currentStage,
        message: `Job queued for ${params.category}`,
      },
    });

    if (this.boss) {
      const queueName = QUEUE_NAMES[params.category];
      const pgBossJobId = await this.boss.send(
        queueName,
        { jobId: job.id },
        {
          retryLimit: 3,
          retryDelay: 5,
          retryBackoff: true,
          singletonKey: params.idempotencyKey,
          ...(params.singletonSeconds ? { singletonSeconds: params.singletonSeconds } : {}),
        }
      );
      if (pgBossJobId) {
        await this.prisma.generationJob.update({
          where: { id: job.id },
          data: { pgBossJobId },
        });
      }
    }

    return job;
  }

  async listJobs(status?: JobStatus) {
    const jobs = await this.prisma.generationJob.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { project: { select: { title: true } } },
    });

    return jobs.map((j) => ({
      id: j.id,
      projectId: j.projectId ?? '',
      projectName: j.project?.title ?? 'Studio Job',
      category: j.category,
      stage: j.currentStage,
      status: j.status.toLowerCase(),
      progressPercent: j.progressPercent,
      elapsedSeconds: j.startedAt
        ? Math.max(
            0,
            Math.floor(((j.completedAt?.getTime() ?? Date.now()) - j.startedAt.getTime()) / 1000)
          )
        : 0,
      completedScenes: j.completedUnits,
      totalScenes: j.totalUnits,
      providerModel: [j.provider, j.model].filter(Boolean).join(' / ') || 'unassigned',
      promptTokens: j.inputTokens,
      completionTokens: j.outputTokens,
      errorMessage: j.lastErrorMessage ?? undefined,
      failedStep: j.lastErrorCode ?? undefined,
      retryable: j.retryable,
      isDemoData: false,
      renderKind: 'none',
      startedAt: (j.startedAt ?? j.createdAt).toISOString(),
      updatedAt: j.updatedAt.toISOString(),
    }));
  }

  async getJob(id: string) {
    const job = await this.prisma.generationJob.findUnique({
      where: { id },
      include: {
        project: { select: { title: true } },
        attempts: { orderBy: { attemptNumber: 'asc' } },
      },
    });
    if (!job) {
      throw new DomainException(
        { code: 'JOB_NOT_FOUND', message: 'Generation job not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }
    return job;
  }

  async getJobEvents(id: string) {
    return this.prisma.jobEvent.findMany({
      where: { jobId: id },
      orderBy: { createdAt: 'asc' },
    });
  }

  async retryJob(id: string) {
    const job = await this.getJob(id);
    if (job.status !== JobStatus.FAILED && job.status !== JobStatus.CANCELLED) {
      throw new DomainException(
        {
          code: 'JOB_NOT_RETRYABLE',
          message: `Job in status ${job.status} cannot be retried.`,
          retryable: false,
          jobId: job.id,
        },
        HttpStatus.CONFLICT
      );
    }

    const updated = await this.prisma.generationJob.update({
      where: { id: job.id },
      data: {
        status: JobStatus.QUEUED,
        lastErrorCode: null,
        lastErrorMessage: null,
      },
    });

    await this.prisma.jobEvent.create({
      data: {
        jobId: job.id,
        level: 'INFO',
        stage: job.currentStage,
        message: 'Manual retry requested by owner',
      },
    });

    if (this.boss) {
      await this.boss.send(QUEUE_NAMES[job.category], { jobId: job.id });
    }

    await this.audit.log({
      actor: 'Owner',
      action: 'retried job',
      targetType: 'GenerationJob',
      targetId: job.id,
      kind: 'generation',
    });

    return updated;
  }

  async cancelJob(id: string) {
    const job = await this.getJob(id);
    if (job.status === JobStatus.COMPLETED || job.status === JobStatus.CANCELLED) {
      return job;
    }

    const updated = await this.prisma.generationJob.update({
      where: { id: job.id },
      data: {
        status: JobStatus.CANCELLED,
        completedAt: new Date(),
      },
    });

    await this.prisma.jobEvent.create({
      data: {
        jobId: job.id,
        level: 'WARN',
        stage: job.currentStage,
        message: 'Job cancelled by owner',
      },
    });

    if (this.boss && job.pgBossJobId) {
      await this.boss.cancel(QUEUE_NAMES[job.category], job.pgBossJobId).catch(() => undefined);
    }

    return updated;
  }

  async resumeJob(id: string) {
    const job = await this.getJob(id);
    if (job.status !== JobStatus.PAUSED && job.status !== JobStatus.WAITING_APPROVAL) {
      throw new DomainException(
        {
          code: 'JOB_NOT_PAUSED',
          message: `Job in status ${job.status} cannot be resumed.`,
          retryable: false,
          jobId: job.id,
        },
        HttpStatus.CONFLICT
      );
    }

    const updated = await this.prisma.generationJob.update({
      where: { id: job.id },
      data: { status: JobStatus.QUEUED },
    });

    if (this.boss) {
      await this.boss.send(QUEUE_NAMES[job.category], { jobId: job.id });
    }
    return updated;
  }

  async recoverStaleJobs(staleThresholdMs = 5 * 60 * 1000): Promise<number> {
    const cutoff = new Date(Date.now() - staleThresholdMs);
    const stale = await this.prisma.generationJob.findMany({
      where: {
        status: JobStatus.RUNNING,
        OR: [{ heartbeatAt: { lt: cutoff } }, { heartbeatAt: null, startedAt: { lt: cutoff } }],
      },
    });

    for (const job of stale) {
      await this.prisma.generationJob.update({
        where: { id: job.id },
        data: {
          status: JobStatus.FAILED,
          lastErrorCode: 'WORKER_STALE_HEARTBEAT',
          lastErrorMessage: 'Worker heartbeat timed out; safe to retry from last checkpoint.',
          retryable: true,
        },
      });
      await this.prisma.jobEvent.create({
        data: {
          jobId: job.id,
          level: 'ERROR',
          stage: job.currentStage,
          message: 'Marked FAILED after stale worker heartbeat',
        },
      });
    }
    return stale.length;
  }
}
