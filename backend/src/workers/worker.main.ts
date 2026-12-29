import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { JobCategory, JobStatus, RenderKind } from '@prisma/client';
import { AppModule } from '../app.module';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';
import { PipelineOrchestratorService } from '../generation/pipeline-orchestrator.service';
import { StoryEngineService } from '../generation/story-engine.service';
import { VisualEngineService } from '../generation/visual-engine.service';
import { VoiceEngineService } from '../generation/voice-engine.service';
import { JobsService, QUEUE_NAMES } from '../jobs/jobs.service';
import { FfmpegRendererService } from '../rendering/ffmpeg-renderer.service';

async function runWorker() {
  getEnv();
  const logger = new Logger('CineScriptWorker');
  const app = await NestFactory.createApplicationContext(AppModule);

  const prisma = app.get(PrismaService);
  const jobsService = app.get(JobsService);
  const pipelineOrchestrator = app.get(PipelineOrchestratorService);
  const storyEngine = app.get(StoryEngineService);
  const voiceEngine = app.get(VoiceEngineService);
  const visualEngine = app.get(VisualEngineService);
  const renderer = app.get(FfmpegRendererService);

  const recovered = await jobsService.recoverStaleJobs();
  if (recovered > 0) {
    logger.warn(`Recovered ${recovered} stale RUNNING job(s) on worker startup.`);
  }

  const boss = jobsService.getBoss();
  if (!boss) {
    throw new Error('pg-boss is not initialized in worker process.');
  }

  const executeJob = async (jobId: string, handler: () => Promise<Record<string, unknown>>) => {
    const job = await prisma.generationJob.findUnique({ where: { id: jobId } });
    if (!job || job.status === JobStatus.CANCELLED || job.status === JobStatus.PAUSED) {
      return;
    }

    const attemptNumber = job.attemptCount + 1;
    await prisma.generationJob.update({
      where: { id: jobId },
      data: {
        status: JobStatus.RUNNING,
        attemptCount: attemptNumber,
        startedAt: job.startedAt ?? new Date(),
        heartbeatAt: new Date(),
      },
    });

    const attempt = await prisma.jobAttempt.create({
      data: {
        jobId,
        attemptNumber,
        status: JobStatus.RUNNING,
        provider: job.provider,
        model: job.model,
      },
    });

    const hbTimer = setInterval(() => {
      prisma.generationJob
        .update({ where: { id: jobId }, data: { heartbeatAt: new Date() } })
        .catch(() => undefined);
    }, 15_000);

    try {
      const result = await handler();
      const currentJob = await prisma.generationJob.findUnique({ where: { id: jobId } });
      if (currentJob?.status === JobStatus.CANCELLED || currentJob?.status === JobStatus.PAUSED) {
        logger.warn(`Job ${jobId} (${job.category}) stopped cleanly (${currentJob.status}).`);
        await prisma.jobAttempt.update({
          where: { id: attempt.id },
          data: { status: currentJob.status, finishedAt: new Date() },
        });
        return;
      }

      await prisma.generationJob.update({
        where: { id: jobId },
        data: {
          status: JobStatus.COMPLETED,
          progressPercent: 100,
          completedUnits: job.totalUnits,
          completedAt: new Date(),
          heartbeatAt: new Date(),
          checkpointJson: result as object,
        },
      });
      await prisma.jobAttempt.update({
        where: { id: attempt.id },
        data: { status: JobStatus.COMPLETED, finishedAt: new Date() },
      });
      await prisma.jobEvent.create({
        data: {
          jobId,
          level: 'INFO',
          stage: job.currentStage,
          message: 'Job completed successfully',
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const code =
        typeof err === 'object' &&
        err !== null &&
        'response' in err &&
        typeof (err as { response?: { code?: string } }).response?.code === 'string'
          ? (err as { response: { code: string } }).response.code
          : 'WORKER_EXECUTION_ERROR';

      const isRetryable =
        typeof err === 'object' &&
        err !== null &&
        'response' in err &&
        typeof (err as { response?: { retryable?: boolean } }).response?.retryable === 'boolean'
          ? (err as { response: { retryable: boolean } }).response.retryable
          : true;

      if (code === 'PIPELINE_STOPPED') {
        const currentJob = await prisma.generationJob.findUnique({ where: { id: jobId } });
        const preservedStatus =
          currentJob?.status === JobStatus.PAUSED ? JobStatus.PAUSED : JobStatus.CANCELLED;
        logger.warn(`Job ${jobId} (${job.category}) stopped cleanly (${preservedStatus}).`);
        await prisma.jobAttempt.update({
          where: { id: attempt.id },
          data: {
            status: preservedStatus,
            errorCode: code,
            errorMessage: message,
            finishedAt: new Date(),
          },
        });
        await prisma.jobEvent.create({
          data: {
            jobId,
            level: 'WARN',
            stage: currentJob?.currentStage ?? job.currentStage,
            message: `Pipeline stopped cleanly (${preservedStatus})`,
          },
        });
        return;
      }

      logger.error(`Job ${jobId} (${job.category}) FAILED [${code}] (retryable=${isRetryable}): ${message}`);

      await prisma.generationJob.update({
        where: { id: jobId },
        data: {
          status: JobStatus.FAILED,
          lastErrorCode: code,
          lastErrorMessage: message,
          retryable: isRetryable,
          heartbeatAt: new Date(),
        },
      });
      await prisma.jobAttempt.update({
        where: { id: attempt.id },
        data: {
          status: JobStatus.FAILED,
          errorCode: code,
          errorMessage: message,
          finishedAt: new Date(),
        },
      });
      await prisma.jobEvent.create({
        data: {
          jobId,
          level: 'ERROR',
          stage: job.currentStage,
          message: `[${code}] ${message}`,
        },
      });
      // Do not re-throw permanent non-retryable errors to pg-boss
      if (isRetryable) {
        throw err;
      }
    } finally {
      clearInterval(hbTimer);
    }
  };

  await boss.work<{ jobId: string }>(
    QUEUE_NAMES[JobCategory.STORY_ANALYSIS],
    { batchSize: 1 },
    async ([msg]) => {
      await executeJob(msg.data.jobId, async () => {
        const job = await prisma.generationJob.findUniqueOrThrow({ where: { id: msg.data.jobId } });
        const payload = job.payloadJson as { storyId: string };
        return storyEngine.analyzeAndBuildBible(payload.storyId);
      });
    }
  );

  await boss.work<{ jobId: string }>(
    QUEUE_NAMES[JobCategory.SCRIPT_GENERATION],
    { batchSize: 1 },
    async ([msg]) => {
      await executeJob(msg.data.jobId, async () => {
        const job = await prisma.generationJob.findUniqueOrThrow({ where: { id: msg.data.jobId } });
        const p = job.payloadJson as {
          isPipeline?: boolean;
          projectId: string;
          storyId: string;
          chapterId?: string;
          topic?: string;
          outputLanguage?: string;
          durationSeconds?: number;
          artStyle?: string;
          narrativeMode?: string;
          scriptText?: string;
        };
        if (p.isPipeline) {
          return pipelineOrchestrator.runQuickShortPipeline(msg.data.jobId);
        }
        return storyEngine.generateStructuredScenes({
          projectId: p.projectId,
          storyId: p.storyId,
          chapterId: p.chapterId,
          topic: p.topic ?? 'Story Chapter',
          outputLanguage: p.outputLanguage ?? 'English',
          durationSeconds: p.durationSeconds ?? 90,
          artStyle: p.artStyle ?? 'Painterly Cinematic Animation',
          narrativeMode: p.narrativeMode ?? 'multi_character_dialogue',
          scriptText: p.scriptText,
        });
      });
    }
  );

  await boss.work<{ jobId: string }>(
    QUEUE_NAMES[JobCategory.VOICE_GENERATION],
    { batchSize: 2 },
    async ([msg]) => {
      await executeJob(msg.data.jobId, async () => {
        const job = await prisma.generationJob.findUniqueOrThrow({ where: { id: msg.data.jobId } });
        const p = job.payloadJson as { dialogueId: string };
        return voiceEngine.generateDialogueAudio(p.dialogueId);
      });
    }
  );

  await boss.work<{ jobId: string }>(
    QUEUE_NAMES[JobCategory.IMAGE_GENERATION],
    { batchSize: 2 },
    async ([msg]) => {
      await executeJob(msg.data.jobId, async () => {
        const job = await prisma.generationJob.findUniqueOrThrow({ where: { id: msg.data.jobId } });
        const p = job.payloadJson as { sceneId: string };
        return visualEngine.generateSceneImage(p.sceneId);
      });
    }
  );

  // Start with 1 heavy render job at a time
  await boss.work<{ jobId: string }>(
    QUEUE_NAMES[JobCategory.VIDEO_RENDER],
    { batchSize: 1 },
    async ([msg]) => {
      await executeJob(msg.data.jobId, async () => {
        const job = await prisma.generationJob.findUniqueOrThrow({ where: { id: msg.data.jobId } });
        const p = job.payloadJson as {
          projectId: string;
          chapterId?: string;
          renderMode?: RenderKind;
        };
        return renderer.renderProjectOrChapter({
          projectId: p.projectId,
          chapterId: p.chapterId,
          renderMode: p.renderMode ?? RenderKind.ANIMATIC,
        });
      });
    }
  );

  logger.log('CineScript AI 2.0 Worker is running and listening on pg-boss queues.');

  const shutdown = async () => {
    logger.log('Graceful worker shutdown initiated...');
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

runWorker().catch((err) => {
  console.error('Worker failed to start:', err);
  process.exit(1);
});
