import { Injectable, Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { JobCategory, PublishStatus } from '@prisma/client';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';
import { JobsService } from '../jobs/jobs.service';

@Injectable()
export class SchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SchedulerService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService
  ) {}

  onModuleInit(): void {
    if (process.env.DISABLE_SCHEDULER === 'true') return;
    this.timer = setInterval(() => {
      this.checkDueSchedules().catch((err) =>
        this.logger.error(`Scheduler tick failed: ${err instanceof Error ? err.message : String(err)}`)
      );
    }, 60_000);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async checkDueSchedules(): Promise<void> {
    const env = getEnv();
    const now = new Date();
    const due = await this.prisma.publishSchedule.findMany({
      where: {
        status: PublishStatus.SCHEDULED,
        scheduledAtUtc: { lte: now },
      },
      include: { render: true },
    });

    for (const item of due) {
      if (!item.render || item.render.qaStatus !== 'PASSED') {
        await this.prisma.publishSchedule.update({
          where: { id: item.id },
          data: {
            status: PublishStatus.HOLD,
            holdReason: 'Missing QA-passed MP4 render at scheduled release time.',
          },
        });
        continue;
      }

      if (!env.AUTO_PUBLISH) {
        await this.prisma.publishSchedule.update({
          where: { id: item.id },
          data: {
            status: PublishStatus.HOLD,
            holdReason: 'AUTO_PUBLISH=false: manual publish confirmation required.',
          },
        });
        continue;
      }

      await this.jobs.enqueueJob({
        idempotencyKey: `yt-upload:${item.render.id}:${item.channelId}`,
        category: JobCategory.YOUTUBE_UPLOAD,
        projectId: item.projectId,
        currentStage: 'YOUTUBE_UPLOAD',
        totalUnits: 1,
        payload: { scheduleId: item.id, renderId: item.render.id, channelId: item.channelId },
      });

      await this.prisma.publishSchedule.update({
        where: { id: item.id },
        data: { status: PublishStatus.PUBLISHING },
      });
    }
  }
}

@Module({
  providers: [SchedulerService],
  exports: [SchedulerService],
})
export class SchedulerModule {}
