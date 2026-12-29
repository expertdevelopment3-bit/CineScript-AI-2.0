import { HttpStatus, Injectable } from '@nestjs/common';
import { JobCategory, JobStatus, Prisma, ProjectFormat, ProjectStatus } from '@prisma/client';
import crypto from 'node:crypto';
import { ApprovalsService } from '../approvals/approvals.service';
import { AuditService } from '../audit/audit.service';
import { DomainException } from '../common/errors/domain.exception';
import { PrismaService } from '../database/prisma.service';
import { JobsService } from '../jobs/jobs.service';

@Injectable()
export class StoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly approvals: ApprovalsService,
    private readonly audit: AuditService
  ) {}

  async listStories() {
    const stories = await this.prisma.story.findMany({
      orderBy: { updatedAt: 'desc' },
      include: {
        project: { select: { channelId: true, status: true } },
        bible: true,
        chapters: { orderBy: { number: 'asc' } },
      },
    });

    const allApprovals = await this.prisma.approval.findMany({
      where: { entityType: { in: ['STORY', 'VISUAL', 'VIDEO'] } },
      orderBy: { createdAt: 'desc' },
    });

    return stories.map((s) => ({
      id: s.id,
      projectId: s.projectId,
      title: s.title,
      genre: s.genre,
      language: s.outputLanguage,
      synopsis: s.synopsis || s.rawContent.slice(0, 180),
      channelId: s.project.channelId ?? '',
      continuityBible: s.bible?.continuityNotes ?? '',
      bible: s.bible,
      revision: s.revision,
      updatedAt: s.updatedAt.toISOString(),
      chapters: s.chapters.map((ch) => {
        const storyApp = allApprovals.find(
          (a) => a.entityId === ch.id && a.entityType === 'STORY'
        );
        const visualApp = allApprovals.find(
          (a) => a.entityId === ch.id && a.entityType === 'VISUAL'
        );
        const videoApp = allApprovals.find(
          (a) => a.entityId === ch.id && a.entityType === 'VIDEO'
        );
        const toApproval = (app: typeof storyApp) =>
          app
            ? {
                revision: app.revision,
                status: app.status.toLowerCase(),
                approvedBy: app.approvedBy ?? undefined,
                approvedAt: app.approvedAt?.toISOString(),
                invalidationReason: app.invalidationReason ?? undefined,
              }
            : { revision: ch.revision, status: 'draft' };
        return {
          id: ch.id,
          number: ch.number,
          title: ch.title,
          summary: ch.summary,
          scriptBody: ch.scriptBody,
          isRtl: ch.isRtl,
          sceneTarget: ch.sceneTarget,
          continuityNotes: ch.continuityNotes,
          needsReview: ch.needsReview,
          storyApproval: toApproval(storyApp),
          visualApproval: toApproval(visualApp),
          videoApproval: toApproval(videoApp),
          revision: ch.revision,
          updatedAt: ch.updatedAt.toISOString(),
        };
      }),
    }));
  }

  async createStory(dto: {
    title: string;
    genre?: string;
    outputLanguage?: string;
    sourceLanguage?: string;
    rawContent: string;
    creativeInstructions?: string;
    visualStyle?: string;
    productionInstructions?: string;
    targetDurationSec?: number;
    channelId?: string;
  }) {
    const project = await this.prisma.project.create({
      data: {
        title: dto.title,
        format: ProjectFormat.FEATURE_16_9,
        outputLanguage: dto.outputLanguage ?? 'English',
        artStyle: dto.visualStyle ?? 'Painterly Cinematic Animation',
        durationSeconds: dto.targetDurationSec ?? 240,
        channelId: dto.channelId ?? null,
      },
    });

    const story = await this.prisma.story.create({
      data: {
        projectId: project.id,
        title: dto.title,
        genre: dto.genre ?? 'Drama',
        sourceLanguage: dto.sourceLanguage ?? 'auto',
        outputLanguage: dto.outputLanguage ?? 'English',
        rawContent: dto.rawContent,
        creativeInstructions: dto.creativeInstructions ?? '',
        visualStyle: dto.visualStyle ?? '',
        productionInstructions: dto.productionInstructions ?? '',
        targetDurationSec: dto.targetDurationSec ?? 240,
        videoFraming: '16:9',
        synopsis: dto.rawContent.slice(0, 240),
      },
    });

    const isRtl = /[\u0600-\u06FF]/.test(dto.rawContent);
    await this.prisma.chapter.create({
      data: {
        storyId: story.id,
        number: 1,
        title: 'Chapter 1',
        summary: 'Initial story draft',
        scriptBody: dto.rawContent,
        isRtl,
        sceneTarget: 6,
      },
    });

    await this.prisma.storyRevision.create({
      data: {
        storyId: story.id,
        revision: 1,
        snapshotJson: { title: dto.title, rawContent: dto.rawContent } as Prisma.InputJsonValue,
        changeSummary: 'Initial creation',
      },
    });

    await this.audit.log({
      actor: 'Owner',
      action: `created story "${story.title}"`,
      targetType: 'Story',
      targetId: story.id,
      kind: 'edit',
    });

    return story;
  }

  async getStory(id: string) {
    const story = await this.prisma.story.findUnique({
      where: { id },
      include: {
        project: true,
        bible: true,
        chapters: { orderBy: { number: 'asc' } },
        characters: true,
        locations: true,
      },
    });
    if (!story) {
      throw new DomainException(
        { code: 'STORY_NOT_FOUND', message: 'Story not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }
    return story;
  }

  async updateStory(
    id: string,
    patch: {
      title?: string;
      genre?: string;
      outputLanguage?: string;
      rawContent?: string;
      creativeInstructions?: string;
      visualStyle?: string;
      synopsis?: string;
    }
  ) {
    const existing = await this.getStory(id);
    const nextRev = existing.revision + 1;
    const updated = await this.prisma.story.update({
      where: { id },
      data: {
        ...patch,
        revision: nextRev,
      },
    });

    await this.approvals.invalidateApprovals({
      entityType: 'STORY',
      entityId: id,
      reason: 'Story updated; re-approval required.',
    });

    return updated;
  }

  async enqueueAnalyze(id: string) {
    const story = await this.getStory(id);
    const job = await this.jobs.enqueueJob({
      idempotencyKey: `story-analyze:${story.id}:rev${story.revision}:${Date.now()}`,
      category: JobCategory.STORY_ANALYSIS,
      projectId: story.projectId,
      storyId: story.id,
      sourceRevision: story.revision,
      currentStage: 'STORY_ANALYSIS',
      totalUnits: 1,
      payload: { storyId: story.id },
    });
    return {
      jobId: job.id,
      status: job.status,
      stage: job.currentStage,
      progress: job.progressPercent,
    };
  }

  async enqueueOutline(id: string) {
    const story = await this.getStory(id);
    const job = await this.jobs.enqueueJob({
      idempotencyKey: `story-outline:${story.id}:rev${story.revision}:${Date.now()}`,
      category: JobCategory.STORY_OUTLINE,
      projectId: story.projectId,
      storyId: story.id,
      sourceRevision: story.revision,
      currentStage: 'STORY_OUTLINE',
      totalUnits: 1,
      payload: { storyId: story.id },
    });
    return {
      jobId: job.id,
      status: job.status,
      stage: job.currentStage,
      progress: job.progressPercent,
    };
  }

  async approveStory(id: string, approvedBy: string, notes?: string) {
    const story = await this.getStory(id);
    return this.approvals.approveRevision({
      entityType: 'STORY',
      entityId: story.id,
      expectedRevision: story.revision,
      projectId: story.projectId,
      approvedBy,
      notes,
    });
  }

  // Quick Shorts Workflow A (One-Click Automated Pipeline)
  async createQuickShort(dto: {
    topic: string;
    outputLanguage: string;
    durationSeconds: 60 | 90 | 120;
    artStyle: string;
    narrativeMode: 'narration' | 'multi_character_dialogue';
    channelId?: string;
    scriptText?: string;
    renderMode?: 'ANIMATIC' | 'AI_MOTION' | 'RIG_ANIMATION';
    characterIds?: string[];
  }) {
    const requestHash = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          topic: dto.topic.trim(),
          outputLanguage: dto.outputLanguage,
          durationSeconds: dto.durationSeconds,
          artStyle: dto.artStyle,
          narrativeMode: dto.narrativeMode,
          scriptText: dto.scriptText?.trim() ?? '',
        })
      )
      .digest('hex')
      .slice(0, 16);

    const existingActiveJob = await this.prisma.generationJob.findFirst({
      where: {
        idempotencyKey: { startsWith: `short-pipeline:${requestHash}:` },
        status: { in: [JobStatus.QUEUED, JobStatus.RUNNING, JobStatus.WAITING_PROVIDER] },
      },
    });
    if (existingActiveJob && existingActiveJob.projectId && existingActiveJob.storyId) {
      return {
        projectId: existingActiveJob.projectId,
        storyId: existingActiveJob.storyId,
        jobId: existingActiveJob.id,
        status: existingActiveJob.status,
        stage: existingActiveJob.currentStage,
        progress: existingActiveJob.progressPercent,
        deduplicated: true,
      };
    }

    const title = dto.topic.slice(0, 64).trim() || 'Untitled Quick Short';
    const project = await this.prisma.project.create({
      data: {
        title,
        format: ProjectFormat.SHORT_9_16,
        outputLanguage: dto.outputLanguage,
        artStyle: dto.artStyle,
        narrativeMode: dto.narrativeMode,
        durationSeconds: dto.durationSeconds,
        status: ProjectStatus.IN_PRODUCTION,
        channelId: dto.channelId || null,
      },
    });

    const story = await this.prisma.story.create({
      data: {
        projectId: project.id,
        title,
        genre: 'Short',
        outputLanguage: dto.outputLanguage,
        rawContent: dto.scriptText?.trim() || dto.topic,
        visualStyle: dto.artStyle,
        targetDurationSec: dto.durationSeconds,
        videoFraming: '9:16',
        synopsis: dto.topic,
      },
    });

    const job = await this.jobs.enqueueJob({
      idempotencyKey: `short-pipeline:${requestHash}:${project.id}`,
      category: JobCategory.SCRIPT_GENERATION,
      projectId: project.id,
      storyId: story.id,
      sourceRevision: 1,
      currentStage: 'PROJECT_VALIDATION',
      totalUnits: 12,
      payload: {
        isPipeline: true,
        projectId: project.id,
        storyId: story.id,
        topic: dto.topic,
        outputLanguage: dto.outputLanguage,
        durationSeconds: dto.durationSeconds,
        artStyle: dto.artStyle,
        narrativeMode: dto.narrativeMode,
        scriptText: dto.scriptText ?? '',
        renderMode: dto.renderMode,
        characterIds: dto.characterIds ?? [],
      },
    });

    await this.audit.log({
      actor: 'Owner',
      action: `started automated Create Video pipeline for "${title}"`,
      targetType: 'Project',
      targetId: project.id,
      kind: 'generation',
    });

    return {
      projectId: project.id,
      storyId: story.id,
      jobId: job.id,
      status: job.status,
      stage: job.currentStage,
      progress: job.progressPercent,
    };
  }

  async getQuickShort(projectId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        stories: { take: 1 },
        scenes: {
          orderBy: { index: 'asc' },
          include: { dialogueLines: { orderBy: { index: 'asc' } } },
        },
        renders: { orderBy: { createdAt: 'desc' }, take: 1 },
        jobs: { orderBy: { createdAt: 'desc' }, take: 5 },
        approvals: { orderBy: { createdAt: 'desc' }, take: 3 },
      },
    });
    if (!project) {
      throw new DomainException(
        { code: 'SHORT_NOT_FOUND', message: 'Quick Short project not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }
    return project;
  }

  async regenerateQuickShortPipeline(
    projectId: string,
    renderMode: 'ANIMATIC' | 'AI_MOTION' | 'RIG_ANIMATION' = 'RIG_ANIMATION'
  ) {
    const project = await this.getQuickShort(projectId);
    const story = project.stories[0];
    if (!story) {
      throw new DomainException(
        { code: 'STORY_NOT_FOUND', message: 'Story not found for project.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    const job = await this.jobs.enqueueJob({
      idempotencyKey: `short-regen-pipeline:${project.id}:rev${project.revision}:${Date.now()}`,
      category: JobCategory.SCRIPT_GENERATION,
      projectId: project.id,
      storyId: story.id,
      sourceRevision: project.revision,
      currentStage: 'PROJECT_VALIDATION',
      totalUnits: 12,
      payload: {
        isPipeline: true,
        projectId: project.id,
        storyId: story.id,
        renderMode,
      },
    });
    return {
      jobId: job.id,
      status: job.status,
      stage: job.currentStage,
      progress: job.progressPercent,
    };
  }

  async enqueueQuickShortRender(projectId: string, renderMode: 'ANIMATIC' | 'AI_MOTION' = 'ANIMATIC') {
    const project = await this.getQuickShort(projectId);
    const hasMissingImage = project.scenes.some((s) => !s.primaryImageId);
    if (renderMode === 'ANIMATIC' && hasMissingImage) {
      return this.regenerateQuickShortPipeline(projectId, 'ANIMATIC');
    }
    const job = await this.jobs.enqueueJob({
      idempotencyKey: `short-render:${project.id}:rev${project.revision}:${renderMode}:${Date.now()}`,
      category: JobCategory.VIDEO_RENDER,
      projectId: project.id,
      sourceRevision: project.revision,
      currentStage: 'VIDEO_RENDER',
      totalUnits: Math.max(1, project.scenes.length),
      payload: { projectId: project.id, renderMode },
    });
    return {
      jobId: job.id,
      status: job.status,
      stage: job.currentStage,
      progress: job.progressPercent,
    };
  }
}
