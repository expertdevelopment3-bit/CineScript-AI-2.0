import { Injectable } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getEnv } from '../config/env.config';

const execFileAsync = promisify(execFile);

export type VisemeShape = 'closed' | 'half' | 'wide' | 'round';

export interface LipSyncFrame {
  frame: number;
  mouthOpen: number;
  viseme: VisemeShape;
}

export interface LipSyncCapabilities {
  mode: 'MUSETALK_NEURAL' | 'AUDIO_ENVELOPE_ONLY';
  neuralLipSyncAvailable: boolean;
  museTalkUrl: string;
  animeFaceLimitation: string;
}

@Injectable()
export class LipSyncService {
  async getCapabilities(): Promise<LipSyncCapabilities> {
    const museTalkUrl = (process.env.MUSETALK_URL || 'http://127.0.0.1:8190').replace(/\/+$/, '');
    let available = false;
    try {
      const resp = await fetch(`${museTalkUrl}/health`, { signal: AbortSignal.timeout(1500) });
      available = resp.ok;
    } catch {
      available = false;
    }
    return {
      mode: available ? 'MUSETALK_NEURAL' : 'AUDIO_ENVELOPE_ONLY',
      neuralLipSyncAvailable: available,
      museTalkUrl,
      animeFaceLimitation:
        'MuseTalk requires PyTorch + NVIDIA CUDA GPU and targets realistic human faces; stylized 2D anime keyframes are left uncorrupted unless a dedicated anime lip-sync model is attached.',
    };
  }

  /**
   * Extracts real per-frame audio RMS energy from an MP3/WAV/M4A file using FFmpeg PCM decode.
   * Produces deterministic, audio-synchronized mouth openness (0..1) and viseme shapes.
   */
  async extractLipSyncFrames(
    audioPath: string,
    fps = 24,
    totalDurationSec?: number
  ): Promise<LipSyncFrame[]> {
    const env = getEnv();
    const sampleRate = fps * 100; // 100 mono PCM samples per video frame

    try {
      const { stdout } = await execFileAsync(
        env.FFMPEG_PATH,
        ['-v', 'quiet', '-i', audioPath, '-f', 's16le', '-ac', '1', '-ar', String(sampleRate), 'pipe:1'],
        { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, timeout: 20_000 }
      );

      const buf = stdout as unknown as Buffer;
      const samplesPerFrame = 100;
      const bytesPerFrame = samplesPerFrame * 2;
      const audioFrames = Math.floor(buf.length / bytesPerFrame);
      const targetFrames = totalDurationSec
        ? Math.max(audioFrames, Math.ceil(totalDurationSec * fps))
        : audioFrames;

      const frames: LipSyncFrame[] = [];
      let prevOpen = 0;

      for (let f = 0; f < targetFrames; f++) {
        if (f >= audioFrames) {
          frames.push({ frame: f, mouthOpen: 0, viseme: 'closed' });
          continue;
        }
        const offset = f * bytesPerFrame;
        let sumSq = 0;
        let zeroCrossings = 0;
        let prevSample = 0;
        for (let i = 0; i < samplesPerFrame; i++) {
          const sample = buf.readInt16LE(offset + i * 2) / 32768;
          sumSq += sample * sample;
          if ((sample >= 0 && prevSample < 0) || (sample < 0 && prevSample >= 0)) {
            zeroCrossings++;
          }
          prevSample = sample;
        }
        const rms = Math.sqrt(sumSq / samplesPerFrame);
        const rawOpen = Math.min(1, Math.max(0, (rms - 0.015) * 6.5));
        const smoothed = prevOpen * 0.35 + rawOpen * 0.65;
        prevOpen = smoothed;

        let viseme: VisemeShape = 'closed';
        if (smoothed > 0.62) {
          viseme = zeroCrossings > 28 ? 'wide' : 'round';
        } else if (smoothed > 0.18) {
          viseme = 'half';
        }

        frames.push({
          frame: f,
          mouthOpen: Number(smoothed.toFixed(3)),
          viseme,
        });
      }

      return frames;
    } catch {
      const fallbackFrames = Math.max(1, Math.ceil((totalDurationSec ?? 2) * fps));
      return Array.from({ length: fallbackFrames }, (_, f) => ({
        frame: f,
        mouthOpen: 0,
        viseme: 'closed' as const,
      }));
    }
  }
}
