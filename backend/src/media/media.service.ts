import { HttpStatus, Injectable } from '@nestjs/common';
import { MediaAssetType, MediaProcessingStatus, Prisma, StorageProviderType } from '@prisma/client';
import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { DomainException } from '../common/errors/domain.exception';
import { getEnv } from '../config/env.config';
import { PrismaService } from '../database/prisma.service';
import { LocalStorageProvider } from '../storage/local-storage.provider';
import { ShopifyFilesStorageProvider } from '../storage/shopify-storage.provider';

const execFileAsync = promisify(execFile);

const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'video/mp4',
  'text/plain',
  'application/x-subrip',
]);

@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly localStorage: LocalStorageProvider,
    private readonly shopifyStorage: ShopifyFilesStorageProvider
  ) {}

  async listAssets(filters?: {
    projectId?: string;
    type?: MediaAssetType;
    storageProvider?: StorageProviderType;
  }) {
    const rows = await this.prisma.mediaAsset.findMany({
      where: {
        ...(filters?.projectId ? { projectId: filters.projectId } : {}),
        ...(filters?.type ? { type: filters.type } : {}),
        ...(filters?.storageProvider ? { storageProvider: filters.storageProvider } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: { project: { select: { title: true } } },
    });

    return rows.map((a) => ({
      id: a.id,
      projectId: a.projectId,
      projectName: a.project.title,
      filename: a.filename,
      type: a.type.toLowerCase(),
      storageProvider: a.storageProvider.toLowerCase(),
      fileSizeBytes: a.fileSizeBytes,
      dimensions: a.dimensions ?? undefined,
      durationSeconds: a.durationSeconds ?? undefined,
      processingStatus: a.processingStatus.toLowerCase(),
      previewUrl: `/api/v1/media/${a.id}/content`,
      publicUrl: a.publicUrl ?? undefined,
      mimeType: a.mimeType,
      sha256: a.sha256,
      isDemoData: false,
      createdAt: a.createdAt.toISOString(),
    }));
  }

  async getAssetById(id: string) {
    const asset = await this.prisma.mediaAsset.findUnique({
      where: { id },
      include: { project: { select: { title: true } } },
    });
    if (!asset) {
      throw new DomainException(
        { code: 'MEDIA_NOT_FOUND', message: 'Media asset not found.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }
    return asset;
  }

  async probeMediaFile(absolutePath: string): Promise<{
    dimensions?: string;
    durationSeconds?: number;
    hasVideo: boolean;
    hasAudio: boolean;
  }> {
    const env = getEnv();
    try {
      const { stdout } = await execFileAsync(
        env.FFPROBE_PATH,
        ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', absolutePath],
        { timeout: 10_000 }
      );
      const parsed = JSON.parse(stdout) as {
        format?: { duration?: string };
        streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
      };
      const videoStream = parsed.streams?.find((s) => s.codec_type === 'video');
      const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');
      const duration = parsed.format?.duration ? Number(parsed.format.duration) : undefined;
      return {
        dimensions:
          videoStream?.width && videoStream?.height
            ? `${videoStream.width}x${videoStream.height}`
            : undefined,
        durationSeconds: Number.isFinite(duration) ? duration : undefined,
        hasVideo: Boolean(videoStream),
        hasAudio: Boolean(audioStream),
      };
    } catch {
      return { hasVideo: false, hasAudio: false };
    }
  }

  async uploadLocalAsset(params: {
    projectId: string;
    storyId?: string;
    chapterId?: string;
    sceneId?: string;
    type: MediaAssetType;
    originalName: string;
    mimeType: string;
    buffer: Buffer;
  }) {
    if (!ALLOWED_UPLOAD_MIMES.has(params.mimeType)) {
      throw new DomainException(
        {
          code: 'INVALID_MIME_TYPE',
          message: `Unsupported MIME type: ${params.mimeType}`,
          retryable: false,
        },
        HttpStatus.BAD_REQUEST
      );
    }
    if (params.buffer.length === 0) {
      throw new DomainException(
        { code: 'EMPTY_UPLOAD', message: 'Uploaded file is empty.', retryable: false },
        HttpStatus.BAD_REQUEST
      );
    }

    const safeBase = path.basename(params.originalName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const relPath = `projects/${params.projectId}/uploads/${Date.now()}-${safeBase}`;
    const stored = await this.localStorage.saveBuffer({
      relativePath: relPath,
      buffer: params.buffer,
      mimeType: params.mimeType,
    });

    const absPath = await this.localStorage.getAbsolutePath(stored.storagePath);
    const probed = await this.probeMediaFile(absPath);

    if (params.type === MediaAssetType.MOTION_CLIP && !probed.hasVideo) {
      await fsp.unlink(absPath).catch(() => undefined);
      throw new DomainException(
        {
          code: 'INVALID_MOTION_CLIP',
          message: 'Uploaded motion clip failed FFprobe video stream validation.',
          retryable: false,
        },
        HttpStatus.BAD_REQUEST
      );
    }

    const created = await this.prisma.mediaAsset.create({
      data: {
        projectId: params.projectId,
        storyId: params.storyId ?? null,
        chapterId: params.chapterId ?? null,
        sceneId: params.sceneId ?? null,
        filename: safeBase,
        type: params.type,
        storageProvider: StorageProviderType.LOCAL_PRIVATE,
        storagePath: stored.storagePath,
        mimeType: params.mimeType,
        fileSizeBytes: stored.fileSizeBytes,
        sha256: stored.sha256,
        dimensions: probed.dimensions ?? null,
        durationSeconds: probed.durationSeconds ?? null,
        processingStatus: MediaProcessingStatus.READY,
        metadataJson: { source: 'manual_upload' } as Prisma.InputJsonValue,
      },
    });

    return {
      id: created.id,
      filename: created.filename,
      type: created.type.toLowerCase(),
      fileSizeBytes: created.fileSizeBytes,
      dimensions: created.dimensions,
      durationSeconds: created.durationSeconds,
      sha256: created.sha256,
      previewUrl: `/api/v1/media/${created.id}/content`,
    };
  }

  async publishAssetToShopify(assetId: string) {
    const asset = await this.getAssetById(assetId);
    const absPath = await this.localStorage.getAbsolutePath(asset.storagePath);
    const isEligible =
      asset.type === MediaAssetType.FINAL_VIDEO ||
      asset.type === MediaAssetType.IMAGE ||
      asset.type === MediaAssetType.CHARACTER_REFERENCE;

    const result = await this.shopifyStorage.uploadEligibleFile({
      localAbsolutePath: absPath,
      filename: asset.filename,
      mimeType: asset.mimeType,
      isPublicEligible: isEligible,
    });

    const updated = await this.prisma.mediaAsset.update({
      where: { id: asset.id },
      data: {
        shopifyFileId: result.shopifyFileId,
        publicUrl: result.publicUrl,
      },
    });

    return {
      id: updated.id,
      shopifyFileId: updated.shopifyFileId,
      publicUrl: updated.publicUrl,
    };
  }
}
