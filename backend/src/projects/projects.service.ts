import { HttpStatus, Injectable } from '@nestjs/common';
import { ProjectFormat, ProjectStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { DomainException } from '../common/errors/domain.exception';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  async listProjects() {
    const rows = await this.prisma.project.findMany({
      orderBy: { updatedAt: 'desc' },
      include: {
        scenes: { select: { id: true, imageStatus: true, motionStatus: true } },
        approvals: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });

    return rows.map((p) => {
      const latestApproval = p.approvals[0];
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
        completedScenes: p.scenes.filter((s) => s.imageStatus === 'ready').length,
        durationSeconds: p.durationSeconds,
        thumbnailUrl: p.thumbnailAssetId ? `/api/v1/media/${p.thumbnailAssetId}/content` : '',
        updatedAt: p.updatedAt.toISOString(),
      };
    });
  }

  async createProject(dto: {
    title: string;
    format?: ProjectFormat;
    outputLanguage?: string;
    artStyle?: string;
    narrativeMode?: string;
    durationSeconds?: number;
    channelId?: string;
  }) {
    const project = await this.prisma.project.create({
      data: {
        title: dto.title,
        format: dto.format ?? ProjectFormat.SHORT_9_16,
        outputLanguage: dto.outputLanguage ?? 'English',
        artStyle: dto.artStyle ?? 'Painterly Cinematic Animation',
        narrativeMode: dto.narrativeMode ?? 'multi_character_dialogue',
        durationSeconds: dto.durationSeconds ?? 90,
        channelId: dto.channelId ?? null,
      },
    });

    await this.audit.log({
      actor: 'Owner',
      action: 'created project',
      targetType: 'Project',
      targetId: project.id,
      kind: 'edit',
    });

    return project;
  }

  async getProject(id: string) {
    const project = await this.prisma.project.findUnique({
      where: { id },
      include: {
        stories: { include: { bible: true, chapters: { orderBy: { number: 'asc' } } } },
        scenes: {
          orderBy: { index: 'asc' },
          include: { shots: { orderBy: { index: 'asc' } }, dialogueLines: { orderBy: { index: 'asc' } } },
        },
        renders: { orderBy: { createdAt: 'desc' } },
        approvals: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!project) {
      throw new DomainException(
        { code: 'PROJECT_NOT_FOUND', message: 'Project not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }
    return project;
  }

  async updateProject(
    id: string,
    patch: {
      title?: string;
      status?: ProjectStatus;
      outputLanguage?: string;
      artStyle?: string;
      channelId?: string | null;
    }
  ) {
    await this.getProject(id);
    return this.prisma.project.update({
      where: { id },
      data: {
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.outputLanguage !== undefined ? { outputLanguage: patch.outputLanguage } : {}),
        ...(patch.artStyle !== undefined ? { artStyle: patch.artStyle } : {}),
        ...(patch.channelId !== undefined ? { channelId: patch.channelId } : {}),
      },
    });
  }
}
