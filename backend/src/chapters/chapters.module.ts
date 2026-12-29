import { Body, Controller, Get, HttpCode, HttpStatus, Injectable, Module, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JobCategory } from '@prisma/client';
import { IsBoolean, IsInt, IsOptional, IsString } from 'class-validator';
import { ApprovalsService } from '../approvals/approvals.service';
import { DomainException } from '../common/errors/domain.exception';
import { PrismaService } from '../database/prisma.service';
import { JobsService } from '../jobs/jobs.service';

@Injectable()
export class ChaptersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly approvals: ApprovalsService
  ) {}

  async listByStory(storyId: string) {
    return this.prisma.chapter.findMany({
      where: { storyId },
      orderBy: { number: 'asc' },
    });
  }

  async createChapter(storyId: string, dto: { title: string; summary?: string; sceneTarget?: number }) {
    const count = await this.prisma.chapter.count({ where: { storyId } });
    return this.prisma.chapter.create({
      data: {
        storyId,
        number: count + 1,
        title: dto.title,
        summary: dto.summary ?? '',
        sceneTarget: dto.sceneTarget ?? 6,
      },
    });
  }

  async getChapter(id: string) {
    const ch = await this.prisma.chapter.findUnique({
      where: { id },
      include: {
        story: true,
        scenes: { orderBy: { index: 'asc' } },
      },
    });
    if (!ch) {
      throw new DomainException(
        { code: 'CHAPTER_NOT_FOUND', message: 'Chapter not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }
    return ch;
  }

  async updateChapter(
    id: string,
    patch: {
      title?: string;
      summary?: string;
      scriptBody?: string;
      isRtl?: boolean;
      continuityNotes?: string;
      sceneTarget?: number;
    }
  ) {
    const existing = await this.getChapter(id);
    const scriptChanged = patch.scriptBody !== undefined && patch.scriptBody !== existing.scriptBody;
    const nextRev = scriptChanged ? existing.revision + 1 : existing.revision;

    const updated = await this.prisma.chapter.update({
      where: { id },
      data: {
        ...patch,
        revision: nextRev,
      },
    });

    if (scriptChanged) {
      await this.approvals.invalidateApprovals({
        entityId: id,
        reason: 'Chapter script modified; re-approval required.',
      });
      // Mark future chapters for continuity review rather than silently regenerating them
      await this.prisma.chapter.updateMany({
        where: {
          storyId: existing.storyId,
          number: { gt: existing.number },
        },
        data: { needsReview: true },
      });
    }

    return updated;
  }

  async enqueueGenerate(id: string) {
    const ch = await this.getChapter(id);
    const job = await this.jobs.enqueueJob({
      idempotencyKey: `chapter-gen:${ch.id}:rev${ch.revision}:${Date.now()}`,
      category: JobCategory.SCRIPT_GENERATION,
      projectId: ch.story.projectId,
      storyId: ch.storyId,
      chapterId: ch.id,
      sourceRevision: ch.revision,
      currentStage: 'SCRIPT_GENERATION',
      totalUnits: ch.sceneTarget,
      payload: { chapterId: ch.id, storyId: ch.storyId },
    });
    return {
      jobId: job.id,
      status: job.status,
      stage: job.currentStage,
      progress: job.progressPercent,
    };
  }

  async enqueueRender(id: string) {
    const ch = await this.getChapter(id);
    const job = await this.jobs.enqueueJob({
      idempotencyKey: `chapter-render:${ch.id}:rev${ch.revision}:${Date.now()}`,
      category: JobCategory.VIDEO_RENDER,
      projectId: ch.story.projectId,
      storyId: ch.storyId,
      chapterId: ch.id,
      sourceRevision: ch.revision,
      currentStage: 'VIDEO_RENDER',
      totalUnits: Math.max(1, ch.scenes.length),
      payload: { projectId: ch.story.projectId, chapterId: ch.id, renderMode: 'ANIMATIC' },
    });
    return {
      jobId: job.id,
      status: job.status,
      stage: job.currentStage,
      progress: job.progressPercent,
    };
  }
}

export class UpdateChapterDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() summary?: string;
  @IsOptional() @IsString() scriptBody?: string;
  @IsOptional() @IsBoolean() isRtl?: boolean;
  @IsOptional() @IsString() continuityNotes?: string;
  @IsOptional() @IsInt() sceneTarget?: number;
}

@ApiTags('Chapters')
@ApiBearerAuth()
@Controller()
export class ChaptersController {
  constructor(private readonly chaptersService: ChaptersService) {}

  @Get('stories/:storyId/chapters')
  listByStory(@Param('storyId') storyId: string) {
    return this.chaptersService.listByStory(storyId);
  }

  @Post('stories/:storyId/chapters')
  create(
    @Param('storyId') storyId: string,
    @Body() body: { title: string; summary?: string; sceneTarget?: number }
  ) {
    return this.chaptersService.createChapter(storyId, body);
  }

  @Get('chapters/:id')
  getOne(@Param('id') id: string) {
    return this.chaptersService.getChapter(id);
  }

  @Patch('chapters/:id')
  update(@Param('id') id: string, @Body() dto: UpdateChapterDto) {
    return this.chaptersService.updateChapter(id, dto);
  }

  @Post('chapters/:id/generate')
  @HttpCode(HttpStatus.ACCEPTED)
  generate(@Param('id') id: string) {
    return this.chaptersService.enqueueGenerate(id);
  }

  @Post('chapters/:id/render')
  @HttpCode(HttpStatus.ACCEPTED)
  render(@Param('id') id: string) {
    return this.chaptersService.enqueueRender(id);
  }
}

@Module({
  controllers: [ChaptersController],
  providers: [ChaptersService],
  exports: [ChaptersService],
})
export class ChaptersModule {}
