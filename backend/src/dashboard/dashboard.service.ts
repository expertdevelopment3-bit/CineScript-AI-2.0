import { Injectable } from '@nestjs/common';
import { JobStatus, ProjectStatus, PublishStatus, RenderKind } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { ProvidersService } from '../providers/providers.service';

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providersService: ProvidersService
  ) {}

  async getOverview() {
    const [
      totalProjects,
      activeProjectsCount,
      activeJobsCount,
      failedJobsCount,
      motionRendersReadyCount,
      scheduledUploadsCount,
      projects,
      jobs,
      publications,
      activity,
      providers,
    ] = await Promise.all([
      this.prisma.project.count(),
      this.prisma.project.count({
        where: { status: { not: ProjectStatus.PUBLISHED } },
      }),
      this.prisma.generationJob.count({
        where: {
          status: { in: [JobStatus.QUEUED, JobStatus.RUNNING, JobStatus.WAITING_PROVIDER] },
        },
      }),
      this.prisma.generationJob.count({
        where: { status: JobStatus.FAILED },
      }),
      this.prisma.project.count({
        where: {
          renderKind: { in: [RenderKind.AI_MOTION, RenderKind.RIG_ANIMATION] },
        },
      }),
      this.prisma.publishSchedule.count({
        where: { status: PublishStatus.SCHEDULED },
      }),
      this.prisma.project.findMany({
        orderBy: { updatedAt: 'desc' },
        take: 20,
        include: {
          scenes: { select: { id: true, imageStatus: true, motionStatus: true } },
          approvals: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      }),
      this.prisma.generationJob.findMany({
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: { project: { select: { title: true } } },
      }),
      this.prisma.publishSchedule.findMany({
        orderBy: { scheduledAtUtc: 'asc' },
        take: 20,
        include: {
          project: { select: { title: true, renderKind: true } },
          channel: { select: { title: true } },
        },
      }),
      this.prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
      this.providersService.getHealthSummary(),
    ]);

    return {
      counters: {
        totalProjects,
        activeProjects: activeProjectsCount,
        generationJobs: activeJobsCount,
        failedJobs: failedJobsCount,
        motionRendersReady: motionRendersReadyCount,
        scheduledUploads: scheduledUploadsCount,
      },
      projects: projects.map((p) => {
        const latestApproval = p.approvals[0];
        const completedScenes = p.scenes.filter((s) => s.imageStatus === 'ready').length;
        return {
          id: p.id,
          title: p.title,
          format: p.format === 'SHORT_9_16' ? 'short_9_16' : 'feature_16_9',
          language: p.outputLanguage,
          channelId: p.channelId ?? '',
          status: p.status.toLowerCase(),
          renderKind:
            p.renderKind === 'ANIMATIC'
              ? 'animatic_preview'
              : p.renderKind === 'AI_MOTION' || p.renderKind === 'RIG_ANIMATION'
              ? 'motion_render'
              : 'none',
          isDemoData: false,
          revision: p.revision,
          approval: latestApproval
            ? {
                revision: latestApproval.revision,
                status: latestApproval.status.toLowerCase(),
                approvedBy: latestApproval.approvedBy ?? undefined,
                approvedAt: latestApproval.approvedAt?.toISOString(),
                notes: latestApproval.notes ?? undefined,
                invalidationReason: latestApproval.invalidationReason ?? undefined,
              }
            : { revision: p.revision, status: 'draft' },
          sceneCount: p.scenes.length,
          completedScenes,
          durationSeconds: p.durationSeconds,
          thumbnailUrl: p.thumbnailAssetId ? `/api/v1/media/${p.thumbnailAssetId}/content` : '',
          updatedAt: p.updatedAt.toISOString(),
        };
      }),
      jobs: jobs.map((j) => ({
        id: j.id,
        projectId: j.projectId ?? '',
        projectName: j.project?.title ?? 'Studio Task',
        stage: j.currentStage,
        status: j.status.toLowerCase(),
        progressPercent: j.progressPercent,
        elapsedSeconds: j.startedAt
          ? Math.max(
              0,
              Math.floor(
                ((j.completedAt?.getTime() ?? Date.now()) - j.startedAt.getTime()) / 1000
              )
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
      })),
      publications: publications.map((pub) => ({
        id: pub.id,
        projectId: pub.projectId,
        projectName: pub.project.title,
        channelId: pub.channelId,
        channelName: pub.channel.title,
        scheduledAt: pub.scheduledAtUtc.toISOString(),
        status: pub.status.toLowerCase(),
        approvalStatus: 'pending_review',
        renderKind:
          pub.project.renderKind === 'ANIMATIC'
            ? 'animatic_preview'
            : pub.project.renderKind === 'AI_MOTION' || pub.project.renderKind === 'RIG_ANIMATION'
            ? 'motion_render'
            : 'none',
        visibility: pub.visibility.toLowerCase(),
        thumbnailUrl: '',
        isDemoData: false,
      })),
      activity: activity.map((a) => ({
        id: a.id,
        actor: a.actor,
        action: a.action,
        target: `${a.targetType}:${a.targetId}`,
        timestamp: a.createdAt.toISOString(),
        kind: a.kind,
      })),
      providers,
    };
  }
}
