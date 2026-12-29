import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { MediaAssetType, StorageProviderType } from '@prisma/client';
import type { Request, Response } from 'express';
import fsp from 'node:fs/promises';
import { DomainException } from '../common/errors/domain.exception';
import { LocalStorageProvider } from '../storage/local-storage.provider';
import { MediaService } from './media.service';

@ApiTags('Media')
@ApiBearerAuth()
@Controller('media')
export class MediaController {
  constructor(
    private readonly mediaService: MediaService,
    private readonly localStorage: LocalStorageProvider
  ) {}

  @Get()
  list(
    @Query('projectId') projectId?: string,
    @Query('type') type?: MediaAssetType,
    @Query('storageProvider') storageProvider?: StorageProviderType
  ) {
    return this.mediaService.listAssets({ projectId, type, storageProvider });
  }

  @Post('upload')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 200 * 1024 * 1024 },
    })
  )
  async upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('projectId') projectId: string,
    @Body('type') type: MediaAssetType = MediaAssetType.IMAGE,
    @Body('sceneId') sceneId?: string
  ) {
    if (!file) {
      throw new DomainException(
        { code: 'FILE_REQUIRED', message: 'Multipart file is required.', retryable: false },
        HttpStatus.BAD_REQUEST
      );
    }
    if (!projectId) {
      throw new DomainException(
        { code: 'PROJECT_ID_REQUIRED', message: 'projectId is required.', retryable: false },
        HttpStatus.BAD_REQUEST
      );
    }

    return this.mediaService.uploadLocalAsset({
      projectId,
      sceneId,
      type,
      originalName: file.originalname,
      mimeType: file.mimetype,
      buffer: file.buffer,
    });
  }

  @Get(':id')
  async getOne(@Param('id') id: string) {
    const a = await this.mediaService.getAssetById(id);
    return {
      id: a.id,
      projectId: a.projectId,
      projectName: a.project.title,
      filename: a.filename,
      type: a.type.toLowerCase(),
      storageProvider: a.storageProvider.toLowerCase(),
      fileSizeBytes: a.fileSizeBytes,
      dimensions: a.dimensions,
      durationSeconds: a.durationSeconds,
      mimeType: a.mimeType,
      sha256: a.sha256,
      publicUrl: a.publicUrl,
      previewUrl: `/api/v1/media/${a.id}/content`,
      createdAt: a.createdAt.toISOString(),
    };
  }

  @Get(':id/content')
  async streamContent(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    const asset = await this.mediaService.getAssetById(id);
    const absPath = await this.localStorage.getAbsolutePath(asset.storagePath);
    const stat = await fsp.stat(absPath).catch(() => null);
    if (!stat) {
      throw new DomainException(
        { code: 'MEDIA_FILE_MISSING', message: 'Asset file missing on disk.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }

    const total = stat.size;
    const rangeHeader = req.headers.range;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=300');

    if (rangeHeader) {
      const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
      if (match) {
        const start = Number(match[1]);
        const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
        if (start >= total || start > end) {
          res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
          return;
        }
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(end - start + 1));
        this.localStorage.readStream(asset.storagePath, { start, end }).pipe(res);
        return;
      }
    }

    res.status(200);
    res.setHeader('Content-Length', String(total));
    this.localStorage.readStream(asset.storagePath).pipe(res);
  }

  @Get(':id/download')
  async downloadContent(@Param('id') id: string, @Res() res: Response) {
    const asset = await this.mediaService.getAssetById(id);
    const absPath = await this.localStorage.getAbsolutePath(asset.storagePath);
    const stat = await fsp.stat(absPath).catch(() => null);
    if (!stat) {
      throw new DomainException(
        { code: 'MEDIA_FILE_MISSING', message: 'Asset file missing on disk.', retryable: false },
        HttpStatus.NOT_FOUND
      );
    }
    res.status(200);
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Content-Disposition', `attachment; filename="${asset.filename}"`);
    this.localStorage.readStream(asset.storagePath).pipe(res);
  }

  @Post(':id/shopify')
  publishToShopify(@Param('id') id: string) {
    return this.mediaService.publishAssetToShopify(id);
  }
}
