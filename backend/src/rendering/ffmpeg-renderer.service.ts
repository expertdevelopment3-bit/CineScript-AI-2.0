import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import {
  MediaAssetType,
  MediaProcessingStatus,
  Prisma,
  ProjectFormat,
  RenderKind,
  StorageProviderType,
} from '@prisma/client';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { DomainException } from '../common/errors/domain.exception';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';
import { SoundDesignService } from '../generation/sound-design.service';
import { LocalStorageProvider } from '../storage/local-storage.provider';

const execFileAsync = promisify(execFile);

function formatSrtTime(sec: number): string {
  const msTotal = Math.max(0, Math.round(sec * 1000));
  const hours = Math.floor(msTotal / 3_600_000);
  const mins = Math.floor((msTotal % 3_600_000) / 60_000);
  const secs = Math.floor((msTotal % 60_000) / 1000);
  const ms = msTotal % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

@Injectable()
export class FfmpegRendererService {
  private readonly logger = new Logger(FfmpegRendererService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly localStorage: LocalStorageProvider,
    @Optional() private readonly soundDesign?: SoundDesignService
  ) {}

  async renderProjectOrChapter(params: {
    projectId: string;
    chapterId?: string;
    renderMode: RenderKind;
    quality?: 'draft' | 'production';
    fps?: number;
  }): Promise<{
    renderId: string;
    mediaAssetId: string;
    sha256: string;
    durationSec: number;
    resolution: string;
  }> {
    const renderStartedAt = Date.now();
    const env = getEnv();
    const project = await this.prisma.project.findUnique({
      where: { id: params.projectId },
    });
    if (!project) {
      throw new DomainException(
        { code: 'PROJECT_NOT_FOUND', message: 'Project not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    const scenes = await this.prisma.scene.findMany({
      where: {
        projectId: params.projectId,
        ...(params.chapterId ? { chapterId: params.chapterId } : {}),
      },
      orderBy: { index: 'asc' },
      include: {
        shots: { orderBy: { index: 'asc' } },
        dialogueLines: { orderBy: { index: 'asc' } },
      },
    });

    if (scenes.length === 0) {
      throw new DomainException(
        {
          code: 'NO_SCENES_TO_RENDER',
          message: 'Project has no scenes to render.',
          retryable: false,
          stage: 'VIDEO_RENDER',
        },
        HttpStatus.BAD_REQUEST
      );
    }

    const fps = params.fps ?? 24;
    const isShort = project.format === ProjectFormat.SHORT_9_16;
    const isProd = params.quality === 'production';
    const width = isShort ? (isProd ? 1080 : 720) : isProd ? 1920 : 1280;
    const height = isShort ? (isProd ? 1920 : 1280) : isProd ? 1080 : 720;
    const resolution = `${width}x${height}`;

    const workDir = await this.localStorage.getTempPath(`render-${project.id}`);
    await fsp.mkdir(workDir, { recursive: true });

    const segmentPaths: string[] = [];
    const srtEntries: string[] = [];
    let timelineCursor = 0;
    let srtIndex = 1;

    try {
      for (const scene of scenes) {
        // Resolve audio tracks for this scene by stable dialogueLine IDs
        const audioPaths: string[] = [];
        let dialogueTotalSec = 0;

        for (const dl of scene.dialogueLines) {
          if (dl.audioAssetId) {
            const audioAsset = await this.prisma.mediaAsset.findUnique({
              where: { id: dl.audioAssetId },
            });
            if (audioAsset && (await this.localStorage.exists(audioAsset.storagePath))) {
              const absAudio = await this.localStorage.getAbsolutePath(audioAsset.storagePath);
              audioPaths.push(absAudio);
              const dur = dl.audioDurationSec > 0 ? dl.audioDurationSec : audioAsset.durationSeconds ?? 2;
              const startSec = timelineCursor + dialogueTotalSec;
              const endSec = startSec + dur;
              const subText = dl.isRtl ? `\u202B${dl.displayText}\u202C` : dl.displayText;
              srtEntries.push(
                `${srtIndex++}\n${formatSrtTime(startSec)} --> ${formatSrtTime(endSec)}\n${subText}\n`
              );
              dialogueTotalSec += dur + (dl.pauseDurationSec || 0.3);
            }
          }
        }

        // Single audio-driven timeline: never truncate speech
        const sceneDuration = Math.max(scene.durationSeconds, dialogueTotalSec, 2);

        // Concatenate scene dialogue audio, then mix with scene-level BGM & SFX with ducking
        const dialogueOnlyPath = path.join(workDir, `scene-${scene.index}-dialogue.m4a`);
        let hasDialogueAudio = false;
        if (audioPaths.length > 0) {
          const audioListPath = path.join(workDir, `scene-${scene.index}-alist.txt`);
          await fsp.writeFile(
            audioListPath,
            audioPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'),
            'utf8'
          );
          await execFileAsync(
            env.FFMPEG_PATH,
            [
              '-y',
              '-f',
              'concat',
              '-safe',
              '0',
              '-i',
              audioListPath,
              '-af',
              `apad=whole_dur=${sceneDuration.toFixed(3)}`,
              '-t',
              sceneDuration.toFixed(3),
              '-c:a',
              'aac',
              '-ar',
              '44100',
              '-ac',
              '2',
              dialogueOnlyPath,
            ],
            { timeout: 60_000 }
          );
          hasDialogueAudio = true;
        }

        let sceneAudioPath = dialogueOnlyPath;
        if (this.soundDesign) {
          const sfxList = Array.isArray(scene.soundEffectsJson)
            ? (scene.soundEffectsJson as string[])
            : [];
          const cues = this.soundDesign.parseSceneSoundCues({
            soundEffects: sfxList,
            title: scene.title,
            objective: scene.objective,
            environment: scene.backgroundPrompt,
          });
          sceneAudioPath = await this.soundDesign.composeSceneAudioMix({
            workDir,
            sceneIndex: scene.index,
            durationSec: sceneDuration,
            dialogueAudioPath: hasDialogueAudio ? dialogueOnlyPath : null,
            cues,
          });
        } else if (!hasDialogueAudio) {
          sceneAudioPath = path.join(workDir, `scene-${scene.index}-audio.m4a`);
          await execFileAsync(
            env.FFMPEG_PATH,
            [
              '-y',
              '-f',
              'lavfi',
              '-i',
              'anullsrc=channel_layout=stereo:sample_rate=44100',
              '-t',
              sceneDuration.toFixed(3),
              '-c:a',
              'aac',
              sceneAudioPath,
            ],
            { timeout: 30_000 }
          );
        }

        // Resolve visual asset for this scene
        const segOutPath = path.join(workDir, `scene-${scene.index}.mp4`);
        if (
          params.renderMode === RenderKind.AI_MOTION ||
          params.renderMode === RenderKind.RIG_ANIMATION
        ) {
          if (!scene.primaryMotionId) {
            throw new DomainException(
              {
                code: 'MOTION_ASSET_REQUIRED',
                message: `Scene ${scene.index} lacks a validated motion clip for AI_MOTION render.`,
                retryable: false,
                stage: 'VIDEO_RENDER',
              },
              HttpStatus.PRECONDITION_FAILED
            );
          }
          const motionAsset = await this.prisma.mediaAsset.findUnique({
            where: { id: scene.primaryMotionId },
          });
          if (!motionAsset || !(await this.localStorage.exists(motionAsset.storagePath))) {
            throw new DomainException(
              {
                code: 'MOTION_ASSET_MISSING',
                message: `Motion asset file missing for scene ${scene.index}.`,
                retryable: false,
                stage: 'VIDEO_RENDER',
              },
              HttpStatus.PRECONDITION_FAILED
            );
          }
          const absMotion = await this.localStorage.getAbsolutePath(motionAsset.storagePath);
          await execFileAsync(
            env.FFMPEG_PATH,
            [
              '-y',
              '-stream_loop',
              '-1',
              '-i',
              absMotion,
              '-i',
              sceneAudioPath,
              '-t',
              sceneDuration.toFixed(3),
              '-vf',
              `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps}`,
              '-c:v',
              'libx264',
              '-pix_fmt',
              'yuv420p',
              '-c:a',
              'aac',
              '-shortest',
              segOutPath,
            ],
            { timeout: 120_000 }
          );
        } else {
          // ANIMATIC mode: render per-shot keyframes when available for genuine cinematic shot changes
          const shotEntries: Array<{ absImg: string; cam: string; weight: number }> = [];
          for (const sh of scene.shots ?? []) {
            if (sh.imageAssetId) {
              const shAsset = await this.prisma.mediaAsset.findUnique({
                where: { id: sh.imageAssetId },
              });
              if (shAsset && (await this.localStorage.exists(shAsset.storagePath))) {
                shotEntries.push({
                  absImg: await this.localStorage.getAbsolutePath(shAsset.storagePath),
                  cam: sh.cameraMovement || scene.cameraMovement || 'slow_push_in',
                  weight: Math.max(1, sh.durationSeconds || 5),
                });
              }
            }
          }

          if (shotEntries.length === 0) {
            if (!scene.primaryImageId) {
              throw new DomainException(
                {
                  code: 'IMAGE_ASSET_REQUIRED',
                  message: `Scene ${scene.index} lacks a validated scene image. Image generation must succeed before rendering.`,
                  retryable: false,
                  stage: 'VIDEO_RENDER',
                },
                HttpStatus.PRECONDITION_FAILED
              );
            }
            const imgAsset = await this.prisma.mediaAsset.findUnique({
              where: { id: scene.primaryImageId },
            });
            if (!imgAsset || !(await this.localStorage.exists(imgAsset.storagePath))) {
              throw new DomainException(
                {
                  code: 'IMAGE_ASSET_MISSING',
                  message: `Scene ${scene.index} image file is missing on disk.`,
                  retryable: false,
                  stage: 'VIDEO_RENDER',
                },
                HttpStatus.PRECONDITION_FAILED
              );
            }
            shotEntries.push({
              absImg: await this.localStorage.getAbsolutePath(imgAsset.storagePath),
              cam: scene.cameraMovement || 'slow_push_in',
              weight: sceneDuration,
            });
          }

          const totalWeight = shotEntries.reduce((s, e) => s + e.weight, 0) || 1;
          const shotVideoPaths: string[] = [];
          const baseScale = `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2}`;

          for (let shIdx = 0; shIdx < shotEntries.length; shIdx++) {
            const entry = shotEntries[shIdx];
            const shotDur =
              shIdx === shotEntries.length - 1
                ? Math.max(1.5, sceneDuration - shotEntries.slice(0, shIdx).reduce((acc, e) => acc + (sceneDuration * e.weight) / totalWeight, 0))
                : Math.max(1.5, (sceneDuration * entry.weight) / totalWeight);
            const totalFrames = Math.max(2, Math.round(shotDur * fps));

            let cameraFilter = `${baseScale},zoompan=z='min(1.14,1.0+0.14*on/${totalFrames})':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=${totalFrames}:s=${width}x${height}:fps=${fps},setsar=1`;
            if (entry.cam === 'pan_left') {
              cameraFilter = `${baseScale},zoompan=z='1.12':x='(iw-iw/zoom)*(1-on/${totalFrames})':y='(ih-ih/zoom)/2':d=${totalFrames}:s=${width}x${height}:fps=${fps},setsar=1`;
            } else if (entry.cam === 'pan_right') {
              cameraFilter = `${baseScale},zoompan=z='1.12':x='(iw-iw/zoom)*(on/${totalFrames})':y='(ih-ih/zoom)/2':d=${totalFrames}:s=${width}x${height}:fps=${fps},setsar=1`;
            } else if (entry.cam === 'crane_up') {
              cameraFilter = `${baseScale},zoompan=z='1.12':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)*(1-on/${totalFrames})':d=${totalFrames}:s=${width}x${height}:fps=${fps},setsar=1`;
            } else if (entry.cam === 'dolly_zoom') {
              cameraFilter = `${baseScale},zoompan=z='min(1.25,1.0+0.25*on/${totalFrames})':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=${totalFrames}:s=${width}x${height}:fps=${fps},setsar=1`;
            }

            const shotVPath = path.join(workDir, `scene-${scene.index}-shot-${shIdx + 1}.mp4`);
            await execFileAsync(
              env.FFMPEG_PATH,
              [
                '-y',
                '-loop',
                '1',
                '-i',
                entry.absImg,
                '-t',
                shotDur.toFixed(3),
                '-vf',
                cameraFilter,
                '-an',
                '-c:v',
                'libx264',
                '-pix_fmt',
                'yuv420p',
                shotVPath,
              ],
              { timeout: 120_000 }
            );
            shotVideoPaths.push(shotVPath);
          }

          let combinedVideoPath = shotVideoPaths[0];
          if (shotVideoPaths.length > 1) {
            const shotListPath = path.join(workDir, `scene-${scene.index}-shots.txt`);
            await fsp.writeFile(
              shotListPath,
              shotVideoPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'),
              'utf8'
            );
            combinedVideoPath = path.join(workDir, `scene-${scene.index}-vonly.mp4`);
            await execFileAsync(
              env.FFMPEG_PATH,
              [
                '-y',
                '-f',
                'concat',
                '-safe',
                '0',
                '-i',
                shotListPath,
                '-c:v',
                'copy',
                combinedVideoPath,
              ],
              { timeout: 60_000 }
            );
          }

          await execFileAsync(
            env.FFMPEG_PATH,
            [
              '-y',
              '-i',
              combinedVideoPath,
              '-i',
              sceneAudioPath,
              '-t',
              sceneDuration.toFixed(3),
              '-c:v',
              'copy',
              '-c:a',
              'aac',
              '-shortest',
              segOutPath,
            ],
            { timeout: 60_000 }
          );
        }

        segmentPaths.push(segOutPath);
        timelineCursor += sceneDuration;
      }

      // Concatenate all scene segments into temporary master MP4
      const concatListPath = path.join(workDir, 'concat.txt');
      await fsp.writeFile(
        concatListPath,
        segmentPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'),
        'utf8'
      );

      const tempMasterPath = path.join(workDir, 'master.tmp.mp4');
      await execFileAsync(
        env.FFMPEG_PATH,
        [
          '-y',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          concatListPath,
          '-c:v',
          'libx264',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-movflags',
          '+faststart',
          tempMasterPath,
        ],
        { timeout: 180_000 }
      );

      // Burn/attach SRT subtitles if entries exist
      const finalTempVideo = path.join(workDir, 'final.mp4');
      if (srtEntries.length > 0) {
        const srtPath = path.join(workDir, 'subtitles.srt');
        await fsp.writeFile(srtPath, srtEntries.join('\n'), 'utf8');
        const escapedSrt = srtPath.replace(/\\/g, '/').replace(/:/g, '\\:');
        await execFileAsync(
          env.FFMPEG_PATH,
          [
            '-y',
            '-i',
            tempMasterPath,
            '-vf',
            `subtitles='${escapedSrt}':force_style='FontSize=18,MarginV=40'`,
            '-c:v',
            'libx264',
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'copy',
            '-movflags',
            '+faststart',
            finalTempVideo,
          ],
          { timeout: 180_000 }
        );
      } else {
        await fsp.rename(tempMasterPath, finalTempVideo);
      }

      // Verify with FFprobe + full decode check
      const { stdout: probeOut } = await execFileAsync(
        env.FFPROBE_PATH,
        ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', finalTempVideo],
        { timeout: 15_000 }
      );
      const probeJson = JSON.parse(probeOut) as {
        format?: { duration?: string; size?: string };
        streams?: Array<{
          codec_type?: string;
          codec_name?: string;
          width?: number;
          height?: number;
          nb_frames?: string;
        }>;
      };

      const vStream = probeJson.streams?.find((s) => s.codec_type === 'video');
      const aStream = probeJson.streams?.find((s) => s.codec_type === 'audio');
      if (!vStream || !aStream) {
        throw new DomainException(
          {
            code: 'RENDER_QA_FAILED',
            message: 'Rendered MP4 missing video or audio stream.',
            retryable: true,
            stage: 'QUALITY_CHECK',
          },
          HttpStatus.INTERNAL_SERVER_ERROR
        );
      }

      // Full decode check
      await execFileAsync(
        env.FFMPEG_PATH,
        ['-v', 'error', '-i', finalTempVideo, '-f', 'null', '-'],
        { timeout: 120_000 }
      );

      // Visual Quality Gate: analyze upper 72% visual region independently of bottom subtitle zone
      const { stdout: visStatsOut, stderr: visStatsErr } = await execFileAsync(
        env.FFMPEG_PATH,
        [
          '-v',
          'info',
          '-i',
          finalTempVideo,
          '-vf',
          'fps=1,crop=iw:ih*0.72:0:0,signalstats,metadata=print:file=-',
          '-f',
          'null',
          '-',
        ],
        { timeout: 60_000 }
      );
      const visStatsAll = `${visStatsOut}\n${visStatsErr}`;

      const yavgMatches = [...visStatsAll.matchAll(/lavfi\.signalstats\.YAVG=(\d+(?:\.\d+)?)/g)].map(
        (m) => Number(m[1])
      );
      const ydifMatches = [...visStatsAll.matchAll(/lavfi\.signalstats\.YDIF=(\d+(?:\.\d+)?)/g)].map(
        (m) => Number(m[1])
      );
      const ylowMatches = [...visStatsAll.matchAll(/lavfi\.signalstats\.YLOW=(\d+(?:\.\d+)?)/g)].map(
        (m) => Number(m[1])
      );
      const yhighMatches = [...visStatsAll.matchAll(/lavfi\.signalstats\.YHIGH=(\d+(?:\.\d+)?)/g)].map(
        (m) => Number(m[1])
      );

      const meanLuma =
        yavgMatches.length > 0
          ? yavgMatches.reduce((a, b) => a + b, 0) / yavgMatches.length
          : 0;
      const meanFrameDiff =
        ydifMatches.length > 1
          ? ydifMatches.slice(1).reduce((a, b) => a + b, 0) / (ydifMatches.length - 1)
          : 0;
      const avgContrast =
        ylowMatches.length > 0 && yhighMatches.length === ylowMatches.length
          ? yhighMatches.reduce((acc, h, idx) => acc + (h - ylowMatches[idx]), 0) /
            ylowMatches.length
          : 0;

      if (avgContrast < 10 || meanFrameDiff < 0.05) {
        throw new DomainException(
          {
            code: 'VISUAL_QUALITY_GATE_FAILED',
            message: `Rendered video failed visual quality gate (upper region contrast=${avgContrast.toFixed(1)}, frameDiff=${meanFrameDiff.toFixed(3)}). Blank or frozen visual sequence rejected.`,
            retryable: false,
            stage: 'QUALITY_CHECK',
          },
          HttpStatus.UNPROCESSABLE_ENTITY
        );
      }

      const relPath = `projects/${project.id}/renders/render-rev${project.revision}-${Date.now()}.mp4`;
      const stored = await this.localStorage.promoteTempFile({
        tempPath: finalTempVideo,
        relativePath: relPath,
      });

      const durationSec = Number(probeJson.format?.duration ?? timelineCursor);
      const frameCount = Number(vStream.nb_frames ?? Math.round(durationSec * fps));

      const mediaAsset = await this.prisma.mediaAsset.create({
        data: {
          projectId: project.id,
          chapterId: params.chapterId ?? null,
          filename: path.basename(relPath),
          type: MediaAssetType.FINAL_VIDEO,
          storageProvider: StorageProviderType.LOCAL_PRIVATE,
          storagePath: stored.storagePath,
          mimeType: 'video/mp4',
          fileSizeBytes: stored.fileSizeBytes,
          sha256: stored.sha256,
          dimensions: resolution,
          durationSeconds: durationSec,
          processingStatus: MediaProcessingStatus.READY,
          metadataJson: {
            renderMode: params.renderMode,
            videoCodec: vStream.codec_name,
            audioCodec: aStream.codec_name,
          } as Prisma.InputJsonValue,
        },
      });

      const prevRenderCount = await this.prisma.render.count({
        where: { projectId: project.id },
      });

      const render = await this.prisma.render.create({
        data: {
          projectId: project.id,
          chapterId: params.chapterId ?? null,
          mediaAssetId: mediaAsset.id,
          renderMode: params.renderMode,
          sourceRevision: project.revision,
          renderRevision: prevRenderCount + 1,
          resolution,
          fps,
          codec: vStream.codec_name ?? 'h264',
          audioCodec: aStream.codec_name ?? 'aac',
          durationSec,
          frameCount,
          fileSizeBytes: stored.fileSizeBytes,
          sha256: stored.sha256,
          qaStatus: 'PASSED',
          qaReportJson: {
            verifiedBy: 'ffprobe+full_decode+upper_region_signalstats',
            videoCodec: vStream.codec_name,
            audioCodec: aStream.codec_name,
            upperRegionMeanLuma: Number(meanLuma.toFixed(2)),
            upperRegionContrast: Number(avgContrast.toFixed(2)),
            upperRegionMeanFrameDiff: Number(meanFrameDiff.toFixed(3)),
            renderTimeSec: Number(((Date.now() - renderStartedAt) / 1000).toFixed(2)),
            workerRssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
          } as Prisma.InputJsonValue,
        },
      });

      await this.prisma.project.update({
        where: { id: project.id },
        data: {
          renderKind: params.renderMode,
          status: 'AWAITING_APPROVAL',
        },
      });

      this.logger.log(
        `Rendered & verified MP4 for project ${project.id}: ${durationSec.toFixed(2)}s, ${resolution}, sha256=${stored.sha256.slice(0, 12)}`
      );

      return {
        renderId: render.id,
        mediaAssetId: mediaAsset.id,
        sha256: stored.sha256,
        durationSec,
        resolution,
      };
    } finally {
      await fsp.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
