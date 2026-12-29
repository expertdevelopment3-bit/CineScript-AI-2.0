import { HttpStatus, Injectable } from '@nestjs/common';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { DomainException } from '../common/errors/domain.exception';
import { getEnv } from '../config/env.config';
import { StorageProvider, StoredFileResult } from './storage.interface';

@Injectable()
export class LocalStorageProvider implements StorageProvider {
  readonly name = 'LOCAL_PRIVATE' as const;

  getRoot(): string {
    return path.resolve(getEnv().LOCAL_STORAGE_ROOT);
  }

  resolveSafePath(relativePath: string): string {
    const cleanRel = relativePath.replace(/^[/\\]+/, '');
    if (cleanRel.includes('..')) {
      throw new DomainException(
        {
          code: 'INVALID_STORAGE_PATH',
          message: 'Path traversal is not permitted.',
          retryable: false,
        },
        HttpStatus.BAD_REQUEST
      );
    }
    const root = this.getRoot();
    const resolved = path.resolve(root, cleanRel);
    if (!resolved.startsWith(root + path.sep) && resolved !== root) {
      throw new DomainException(
        {
          code: 'INVALID_STORAGE_PATH',
          message: 'Resolved storage path escapes workspace root.',
          retryable: false,
        },
        HttpStatus.BAD_REQUEST
      );
    }
    return resolved;
  }

  async saveBuffer(params: {
    relativePath: string;
    buffer: Buffer;
    mimeType: string;
  }): Promise<StoredFileResult> {
    const finalPath = this.resolveSafePath(params.relativePath);
    await fsp.mkdir(path.dirname(finalPath), { recursive: true });
    const tempPath = `${finalPath}.tmp-${crypto.randomUUID()}`;
    await fsp.writeFile(tempPath, params.buffer);
    await fsp.rename(tempPath, finalPath);

    const sha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');
    return {
      storageProvider: 'LOCAL_PRIVATE',
      storagePath: path.relative(this.getRoot(), finalPath).replace(/\\/g, '/'),
      fileSizeBytes: params.buffer.length,
      sha256,
    };
  }

  async promoteTempFile(params: {
    tempPath: string;
    relativePath: string;
  }): Promise<StoredFileResult> {
    const finalPath = this.resolveSafePath(params.relativePath);
    await fsp.mkdir(path.dirname(finalPath), { recursive: true });
    await fsp.rename(params.tempPath, finalPath);

    const stat = await fsp.stat(finalPath);
    const sha256 = await this.computeSha256(finalPath);
    return {
      storageProvider: 'LOCAL_PRIVATE',
      storagePath: path.relative(this.getRoot(), finalPath).replace(/\\/g, '/'),
      fileSizeBytes: stat.size,
      sha256,
    };
  }

  async computeSha256(absolutePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha256');
      const stream = fs.createReadStream(absolutePath);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex')));
      stream.on('error', reject);
    });
  }

  readStream(storagePath: string, range?: { start: number; end: number }): NodeJS.ReadableStream {
    const abs = this.resolveSafePath(storagePath);
    return range ? fs.createReadStream(abs, { start: range.start, end: range.end }) : fs.createReadStream(abs);
  }

  async exists(storagePath: string): Promise<boolean> {
    try {
      const abs = this.resolveSafePath(storagePath);
      await fsp.access(abs);
      return true;
    } catch {
      return false;
    }
  }

  async getAbsolutePath(storagePath: string): Promise<string> {
    return this.resolveSafePath(storagePath);
  }

  async getTempPath(filename: string): Promise<string> {
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const dir = this.resolveSafePath('tmp');
    await fsp.mkdir(dir, { recursive: true });
    return path.join(dir, `${crypto.randomUUID()}-${safeName}`);
  }
}
