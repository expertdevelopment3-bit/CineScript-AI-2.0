import { Body, Controller, Get, HttpStatus, Module, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApprovalsService } from '../approvals/approvals.service';
import type { RequestWithUser } from '../auth/auth.guard';
import { DomainException } from '../common/errors/domain.exception';
import { PrismaService } from '../database/prisma.service';
import { FfmpegRendererService } from './ffmpeg-renderer.service';

@ApiTags('Renders')
@ApiBearerAuth()
@Controller('renders')
export class RenderingController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approvals: ApprovalsService
  ) {}

  @Get(':id')
  async getOne(@Param('id') id: string) {
    const render = await this.prisma.render.findUnique({
      where: { id },
      include: { mediaAsset: true, approvals: { orderBy: { createdAt: 'desc' } } },
    });
    if (!render) {
      throw new DomainException(
        { code: 'RENDER_NOT_FOUND', message: 'Render record not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }
    return render;
  }

  @Post(':id/approve')
  async approve(
    @Param('id') id: string,
    @Body() body: { expectedRevision?: number; videoSha256?: string; notes?: string },
    @Req() req: RequestWithUser
  ) {
    const render = await this.prisma.render.findUnique({ where: { id } });
    if (!render) {
      throw new DomainException(
        { code: 'RENDER_NOT_FOUND', message: 'Render record not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    return this.approvals.approveRevision({
      entityType: 'VIDEO',
      entityId: render.projectId,
      expectedRevision: body.expectedRevision ?? render.sourceRevision,
      projectId: render.projectId,
      renderId: render.id,
      videoSha256: body.videoSha256 ?? render.sha256,
      approvedBy: req.user?.email ?? 'Owner',
      notes: body.notes,
    });
  }
}

@Module({
  controllers: [RenderingController],
  providers: [FfmpegRendererService],
  exports: [FfmpegRendererService],
})
export class RenderingModule {}
