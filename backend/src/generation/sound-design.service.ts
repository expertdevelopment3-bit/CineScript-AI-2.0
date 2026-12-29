import { Injectable, Logger } from '@nestjs/common';
import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { getEnv } from '../config/env.config';

const execFileAsync = promisify(execFile);

export interface SceneSoundCue {
  birds: boolean;
  water: boolean;
  wind: boolean;
  rain: boolean;
  footsteps: boolean;
  mood: 'warm' | 'emotional' | 'hopeful';
}

@Injectable()
export class SoundDesignService {
  private readonly logger = new Logger(SoundDesignService.name);

  parseSceneSoundCues(params: {
    soundEffects: string[];
    title: string;
    objective: string;
    environment: string;
  }): SceneSoundCue {
    const combined = `${params.soundEffects.join(' ')} ${params.title} ${params.objective} ${params.environment}`.toLowerCase();
    return {
      birds: /bird|chirp|sparrow|parinda|chidiya|garden|tree/.test(combined),
      water: /water|drink|pour|paani|piyali|splash/.test(combined),
      wind: /wind|breeze|garden|outdoor|sky|fly/.test(combined),
      rain: /rain|storm|drizzle|barish/.test(combined),
      footsteps: /walk|step|run|enter|garden/.test(combined),
      mood: /sad|wilt|droop|cry|worry|dry|morjha/.test(combined)
        ? 'emotional'
        : /grow|bloom|friend|happy|smile|seed|end/.test(combined)
        ? 'hopeful'
        : 'warm',
    };
  }

  /**
   * Generates a soft harmonic ambient music bed + scene SFX + audio-ducked mix via FFmpeg.
   * Zero paid APIs; deterministic and clip-free.
   */
  async composeSceneAudioMix(params: {
    workDir: string;
    sceneIndex: number;
    durationSec: number;
    dialogueAudioPath: string | null;
    cues: SceneSoundCue;
  }): Promise<string> {
    const env = getEnv();
    const outPath = path.join(params.workDir, `scene-${params.sceneIndex}-mixed.m4a`);
    const dur = Math.max(2, params.durationSec);

    // 1. Generate gentle harmonic pad/music bed
    const bgmPath = path.join(params.workDir, `scene-${params.sceneIndex}-bgm.wav`);
    const chordExpr =
      params.cues.mood === 'emotional'
        ? '0.18*sin(2*PI*220*t)+0.14*sin(2*PI*261.63*t)+0.12*sin(2*PI*329.63*t)'
        : params.cues.mood === 'hopeful'
        ? '0.18*sin(2*PI*261.63*t)+0.14*sin(2*PI*329.63*t)+0.12*sin(2*PI*392.00*t)+0.08*sin(2*PI*523.25*t)'
        : '0.18*sin(2*PI*246.94*t)+0.14*sin(2*PI*293.66*t)+0.12*sin(2*PI*392.00*t)';

    await execFileAsync(
      env.FFMPEG_PATH,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        `aevalsrc=${chordExpr}:s=44100:d=${dur.toFixed(3)}`,
        '-af',
        `lowpass=f=780,aecho=0.8:0.85:45:0.25,afade=t=in:st=0:d=0.6,afade=t=out:st=${Math.max(0.5, dur - 0.8).toFixed(3)}:d=0.7,volume=0.14`,
        '-ar',
        '44100',
        '-ac',
        '2',
        bgmPath,
      ],
      { timeout: 30_000 }
    );

    // 2. Generate optional ambient SFX layer (birds / water / wind)
    const sfxParts: string[] = [];
    if (params.cues.birds) {
      const birdPath = path.join(params.workDir, `scene-${params.sceneIndex}-birds.wav`);
      // Melodic intermittent bird-like chirps
      const birdExpr =
        '0.22*sin(2*PI*(2400+650*sin(2*PI*7*t))*t)*max(0,sin(2*PI*0.45*t))*max(0,sin(2*PI*2.8*t))';
      await execFileAsync(
        env.FFMPEG_PATH,
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          `aevalsrc='${birdExpr}':s=44100:d=${dur.toFixed(3)}`,
          '-af',
          'highpass=f=1500,lowpass=f=4500,aecho=0.6:0.5:35:0.2,volume=0.12',
          '-ar',
          '44100',
          '-ac',
          '2',
          birdPath,
        ],
        { timeout: 25_000 }
      );
      sfxParts.push(birdPath);
    }

    if (params.cues.water) {
      const waterPath = path.join(params.workDir, `scene-${params.sceneIndex}-water.wav`);
      await execFileAsync(
        env.FFMPEG_PATH,
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          `anoisesrc=color=pink:sample_rate=44100:duration=${dur.toFixed(3)}`,
          '-af',
          'bandpass=f=1100:width_type=h:w=900,tremolo=f=3.2:d=0.45,volume=0.09',
          '-ar',
          '44100',
          '-ac',
          '2',
          waterPath,
        ],
        { timeout: 25_000 }
      );
      sfxParts.push(waterPath);
    }

    if (params.cues.wind && !params.cues.water) {
      const windPath = path.join(params.workDir, `scene-${params.sceneIndex}-wind.wav`);
      await execFileAsync(
        env.FFMPEG_PATH,
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          `anoisesrc=color=brown:sample_rate=44100:duration=${dur.toFixed(3)}`,
          '-af',
          'lowpass=f=280,tremolo=f=0.4:d=0.5,volume=0.07',
          '-ar',
          '44100',
          '-ac',
          '2',
          windPath,
        ],
        { timeout: 25_000 }
      );
      sfxParts.push(windPath);
    }

    if (params.cues.rain) {
      const rainPath = path.join(params.workDir, `scene-${params.sceneIndex}-rain.wav`);
      await execFileAsync(
        env.FFMPEG_PATH,
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          `anoisesrc=color=white:sample_rate=44100:duration=${dur.toFixed(3)}`,
          '-af',
          'bandpass=f=1800:width_type=h:w=1600,volume=0.06',
          '-ar',
          '44100',
          '-ac',
          '2',
          rainPath,
        ],
        { timeout: 25_000 }
      );
      sfxParts.push(rainPath);
    }

    // 3. Combine BGM + SFX into a single bed
    const bedPath = path.join(params.workDir, `scene-${params.sceneIndex}-bed.wav`);
    if (sfxParts.length > 0) {
      const inputs = ['-i', bgmPath, ...sfxParts.flatMap((p) => ['-i', p])];
      const count = 1 + sfxParts.length;
      await execFileAsync(
        env.FFMPEG_PATH,
        [
          '-y',
          ...inputs,
          '-filter_complex',
          `amix=inputs=${count}:duration=longest:normalize=0,alimiter=limit=0.85`,
          '-ar',
          '44100',
          '-ac',
          '2',
          bedPath,
        ],
        { timeout: 30_000 }
      );
    } else {
      await fsp.copyFile(bgmPath, bedPath);
    }

    // 4. Mix dialogue + bed with sidechaincompress ducking so BGM/SFX never overpower dialogue
    if (params.dialogueAudioPath) {
      try {
        await execFileAsync(
          env.FFMPEG_PATH,
          [
            '-y',
            '-i',
            params.dialogueAudioPath,
            '-i',
            bedPath,
            '-filter_complex',
            '[0:a]asplit=2[vo][sc];[1:a][sc]sidechaincompress=threshold=0.02:ratio=6:attack=40:release=350[ducked];[vo][ducked]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.92[out]',
            '-map',
            '[out]',
            '-t',
            dur.toFixed(3),
            '-c:a',
            'aac',
            '-ar',
            '44100',
            '-ac',
            '2',
            outPath,
          ],
          { timeout: 40_000 }
        );
        return outPath;
      } catch (err) {
        this.logger.warn(
          `Sidechain ducking failed for scene ${params.sceneIndex}, falling back to standard amix: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    await execFileAsync(
      env.FFMPEG_PATH,
      [
        '-y',
        '-i',
        bedPath,
        ...(params.dialogueAudioPath ? ['-i', params.dialogueAudioPath] : []),
        ...(params.dialogueAudioPath
          ? ['-filter_complex', 'amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.92']
          : ['-af', 'alimiter=limit=0.85']),
        '-t',
        dur.toFixed(3),
        '-c:a',
        'aac',
        '-ar',
        '44100',
        '-ac',
        '2',
        outPath,
      ],
      { timeout: 30_000 }
    );
    return outPath;
  }
}
