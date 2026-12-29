import { HttpStatus, Injectable } from '@nestjs/common';
import { ApprovalGateType, ApprovalStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { DomainException } from '../common/errors/domain.exception';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class ApprovalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService
  ) {}

  async approveRevision(params: {
    entityType: ApprovalGateType;
    entityId: string;
    expectedRevision: number;
    projectId?: string;
    renderId?: string;
    videoSha256?: string;
    approvedBy: string;
    notes?: string;
  }) {
    // Verify current revision matches expectedRevision to reject stale approvals
    let actualRevision = params.expectedRevision;
    let resolvedProjectId = params.projectId;

    if (params.entityType === ApprovalGateType.STORY) {
      const story = await this.prisma.story.findUnique({ where: { id: params.entityId } });
      if (!story) {
        throw new DomainException(
          { code: 'STORY_NOT_FOUND', message: 'Story not found.', retryable: false },
          HttpStatus.NOT_FOUND
        );
      }
      actualRevision = story.revision;
      resolvedProjectId = story.projectId;
    } else if (params.entityType === ApprovalGateType.PROJECT) {
      const project = await this.prisma.project.findUnique({ where: { id: params.entityId } });
      if (!project) {
        throw new DomainException(
          { code: 'PROJECT_NOT_FOUND', message: 'Project not found.', retryable: false },
          HttpStatus.NOT_FOUND
        );
      }
      actualRevision = project.revision;
      resolvedProjectId = project.id;
    } else if (params.entityType === ApprovalGateType.VIDEO) {
      if (!params.renderId || !params.videoSha256) {
        throw new DomainException(
          {
            code: 'RENDER_HASH_REQUIRED',
            message: 'Final video approval requires renderId and verified videoSha256.',
            retryable: false,
          },
          HttpStatus.BAD_REQUEST
        );
      }
      const render = await this.prisma.render.findUnique({ where: { id: params.renderId } });
      if (!render || render.qaStatus !== 'PASSED' || render.sha256 !== params.videoSha256) {
        throw new DomainException(
          {
            code: 'RENDER_NOT_VERIFIED',
            message: 'Render must pass QA and match the verified SHA-256 hash before approval.',
            retryable: false,
          },
          HttpStatus.CONFLICT
        );
      }
      actualRevision = render.sourceRevision;
      resolvedProjectId = render.projectId;
    }

    if (actualRevision !== params.expectedRevision) {
      throw new DomainException(
        {
          code: 'STALE_REVISION_APPROVAL',
          message: `Cannot approve stale revision ${params.expectedRevision}; current revision is ${actualRevision}.`,
          retryable: false,
        },
        HttpStatus.CONFLICT
      );
    }

    const approval = await this.prisma.approval.create({
      data: {
        projectId: resolvedProjectId ?? null,
        entityType: params.entityType,
        entityId: params.entityId,
        revision: actualRevision,
        renderId: params.renderId ?? null,
        videoSha256: params.videoSha256 ?? null,
        status: ApprovalStatus.APPROVED,
        approvedBy: params.approvedBy,
        approvedAt: new Date(),
        notes: params.notes ?? null,
      },
    });

    await this.audit.log({
      actor: params.approvedBy,
      action: `approved ${params.entityType} rev ${actualRevision}`,
      targetType: params.entityType,
      targetId: params.entityId,
      kind: 'approval',
    });

    return {
      approved: true,
      approvalId: approval.id,
      revision: actualRevision,
      status: 'approved',
    };
  }

  async invalidateApprovals(params: {
    entityType?: ApprovalGateType;
    entityId?: string;
    projectId?: string;
    reason: string;
  }) {
    await this.prisma.approval.updateMany({
      where: {
        ...(params.entityType ? { entityType: params.entityType } : {}),
        ...(params.entityId ? { entityId: params.entityId } : {}),
        ...(params.projectId ? { projectId: params.projectId } : {}),
        status: { in: [ApprovalStatus.APPROVED, ApprovalStatus.PENDING_REVIEW] },
      },
      data: {
        status: ApprovalStatus.INVALIDATED,
        invalidationReason: params.reason,
      },
    });
  }
}
