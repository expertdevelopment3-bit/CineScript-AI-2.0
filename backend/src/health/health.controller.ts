import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';
import { Public } from '../auth/auth.guard';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';

const execFileAsync = promisify(execFile);

async function checkBinary(binPath: string): Promise<{ available: boolean; version?: string; error?: string }> {
  try {
    const { stdout } = await execFileAsync(binPath, ['-version'], { timeout: 5000 });
    const firstLine = stdout.split(/\r?\n/)[0]?.trim() || 'available';
    return { available: true, version: firstLine };
  } catch (err) {
    return {
      available: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  liveness() {
    return {
      status: 'ok',
      service: 'cinescript-ai-backend',
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('readiness')
  async readiness() {
    const env = getEnv();

    let dbOk = false;
    let dbError: string | undefined;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      dbOk = true;
    } catch (err) {
      dbError = err instanceof Error ? err.message : String(err);
    }

    let storageOk = false;
    let storageError: string | undefined;
    try {
      await fs.mkdir(env.LOCAL_STORAGE_ROOT, { recursive: true });
      await fs.access(env.LOCAL_STORAGE_ROOT);
      storageOk = true;
    } catch (err) {
      storageError = err instanceof Error ? err.message : String(err);
    }

    const [ffmpeg, ffprobe] = await Promise.all([
      checkBinary(env.FFMPEG_PATH),
      checkBinary(env.FFPROBE_PATH),
    ]);

    const ready = dbOk && storageOk && ffmpeg.available && ffprobe.available;

    return {
      status: ready ? 'ready' : 'degraded',
      timestamp: new Date().toISOString(),
      checks: {
        postgresql: { ok: dbOk, ...(dbError ? { error: dbError } : {}) },
        localStorage: { ok: storageOk, ...(storageError ? { error: storageError } : {}) },
        ffmpeg,
        ffprobe,
      },
    };
  }
}
