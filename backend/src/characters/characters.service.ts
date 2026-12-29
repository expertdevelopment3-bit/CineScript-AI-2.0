import { HttpCode, HttpStatus, Injectable } from '@nestjs/common';
import { JobCategory, Prisma, SpeciesType } from '@prisma/client';
import { ApprovalsService } from '../approvals/approvals.service';
import { AuditService } from '../audit/audit.service';
import { DomainException } from '../common/errors/domain.exception';
import { PrismaService } from '../database/prisma.service';
import { JobsService } from '../jobs/jobs.service';

@Injectable()
export class CharactersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly approvals: ApprovalsService,
    private readonly audit: AuditService
  ) {}

  async listCharacters(storyId?: string) {
    const rows = await this.prisma.character.findMany({
      where: storyId ? { storyId } : undefined,
      orderBy: { createdAt: 'desc' },
      include: {
        voiceProfile: true,
        references: { orderBy: { createdAt: 'desc' } },
      },
    });

    return rows.map((c) => ({
      id: c.id,
      storyId: c.storyId,
      name: c.name,
      species: c.species.toLowerCase(),
      age: c.ageGroup,
      appearance: c.appearance,
      personality: c.personality,
      colorPalette: c.colorPalette,
      facialFeatures: c.facialFeatures,
      referenceImages: c.references
        .filter((r) => r.mediaAssetId)
        .map((r) => `/api/v1/media/${r.mediaAssetId}/content`),
      expressions: Array.isArray(c.expressionsJson) ? c.expressionsJson : [],
      poses: Array.isArray(c.posesJson) ? c.posesJson : [],
      voiceProvider: c.voiceProfile?.provider ?? 'edge_tts',
      voiceId: c.voiceProfile?.voiceId ?? 'unassigned',
      voiceLabel: c.voiceProfile?.displayName ?? 'Unassigned',
      language: c.language,
      consistencyLocked: c.consistencyLocked,
      seedTag: c.seedTag,
      notes: c.notes,
      updatedAt: c.updatedAt.toISOString(),
    }));
  }

  async createCharacter(dto: {
    storyId?: string;
    name: string;
    species?: SpeciesType;
    ageGroup?: string;
    appearance: string;
    personality?: string;
    language?: string;
    voiceLabel?: string;
    notes?: string;
  }) {
    const seedTag = `seed-${dto.name
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 8)}-${Math.floor(10000 + Math.random() * 89999)}`;

    const created = await this.prisma.character.create({
      data: {
        storyId: dto.storyId ?? null,
        name: dto.name,
        species: dto.species ?? SpeciesType.HUMAN,
        ageGroup: dto.ageGroup ?? 'Adult',
        appearance: dto.appearance,
        personality: dto.personality ?? '',
        language: dto.language ?? 'English',
        expressionsJson: ['Neutral', 'Thoughtful', 'Determined'] as Prisma.InputJsonValue,
        posesJson: ['Front turnaround', 'Three-quarter view'] as Prisma.InputJsonValue,
        seedTag,
        notes: dto.notes ?? '',
      },
    });

    await this.audit.log({
      actor: 'Owner',
      action: `created character ${created.name}`,
      targetType: 'Character',
      targetId: created.id,
      kind: 'edit',
    });

    return created;
  }

  async updateCharacter(
    id: string,
    patch: {
      name?: string;
      appearance?: string;
      personality?: string;
      notes?: string;
      consistencyLocked?: boolean;
      language?: string;
      voiceProfileId?: string | null;
    }
  ) {
    const existing = await this.prisma.character.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        { code: 'CHARACTER_NOT_FOUND', message: 'Character not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    const updated = await this.prisma.character.update({
      where: { id },
      data: {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.appearance !== undefined ? { appearance: patch.appearance } : {}),
        ...(patch.personality !== undefined ? { personality: patch.personality } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        ...(patch.consistencyLocked !== undefined
          ? { consistencyLocked: patch.consistencyLocked }
          : {}),
        ...(patch.language !== undefined ? { language: patch.language } : {}),
        ...(patch.voiceProfileId !== undefined ? { voiceProfileId: patch.voiceProfileId } : {}),
      },
    });

    // If appearance changed, mark dependent scenes stale
    if (patch.appearance !== undefined && patch.appearance !== existing.appearance && existing.storyId) {
      const scenes = await this.prisma.scene.findMany({
        where: { project: { stories: { some: { id: existing.storyId } } } },
      });
      for (const sc of scenes) {
        const visible = Array.isArray(sc.visibleCharIdsJson)
          ? (sc.visibleCharIdsJson as string[])
          : [];
        if (visible.includes(id)) {
          await this.prisma.scene.update({
            where: { id: sc.id },
            data: { imageStatus: 'stale', motionStatus: 'stale' },
          });
        }
      }
    }

    return updated;
  }

  async enqueueReferenceGeneration(id: string) {
    const char = await this.prisma.character.findUnique({ where: { id } });
    if (!char) {
      throw new DomainException(
        { code: 'CHARACTER_NOT_FOUND', message: 'Character not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    const job = await this.jobs.enqueueJob({
      idempotencyKey: `char-ref:${char.id}:${Date.now()}`,
      category: JobCategory.CHARACTER_REFERENCE,
      storyId: char.storyId ?? undefined,
      currentStage: 'CHARACTER_REFERENCE',
      totalUnits: 1,
      payload: { characterId: char.id },
    });

    return {
      jobId: job.id,
      status: job.status,
      stage: job.currentStage,
      progress: job.progressPercent,
    };
  }

  async approveCharacter(id: string, approvedBy: string, notes?: string) {
    return this.approvals.approveRevision({
      entityType: 'CHARACTER',
      entityId: id,
      expectedRevision: 1,
      approvedBy,
      notes,
    });
  }
}
