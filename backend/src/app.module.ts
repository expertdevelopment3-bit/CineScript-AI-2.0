import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ApprovalsModule } from './approvals/approvals.module';
import { AuditModule } from './audit/audit.module';
import { AuthGuard } from './auth/auth.guard';
import { AuthModule } from './auth/auth.module';
import { ChaptersModule } from './chapters/chapters.module';
import { CharactersModule } from './characters/characters.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DatabaseModule } from './database/database.module';
import { GenerationModule } from './generation/generation.module';
import { HealthModule } from './health/health.module';
import { JobsModule } from './jobs/jobs.module';
import { MediaModule } from './media/media.module';
import { ProjectsModule } from './projects/projects.module';
import { ProvidersModule } from './providers/providers.module';
import { PublishingModule } from './publishing/publishing.module';
import { RenderingModule } from './rendering/rendering.module';
import { ScenesModule } from './scenes/scenes.module';
import { SchedulerModule } from './scheduler/scheduler.module';
import { StorageModule } from './storage/storage.module';
import { StoriesModule } from './stories/stories.module';
import { YouTubeModule } from './youtube/youtube.module';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
    DatabaseModule,
    AuditModule,
    AuthModule,
    StorageModule,
    MediaModule,
    ApprovalsModule,
    JobsModule,
    ProvidersModule,
    GenerationModule,
    RenderingModule,
    HealthModule,
    DashboardModule,
    ProjectsModule,
    StoriesModule,
    ChaptersModule,
    CharactersModule,
    ScenesModule,
    YouTubeModule,
    PublishingModule,
    SchedulerModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
