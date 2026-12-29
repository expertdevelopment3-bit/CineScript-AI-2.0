export interface StoredFileResult {
  storageProvider: 'LOCAL_PRIVATE' | 'SHOPIFY_FILES';
  storagePath: string;
  publicUrl?: string;
  shopifyFileId?: string;
  fileSizeBytes: number;
  sha256: string;
}

export interface StorageProvider {
  readonly name: 'LOCAL_PRIVATE' | 'SHOPIFY_FILES';
  saveBuffer(params: {
    relativePath: string;
    buffer: Buffer;
    mimeType: string;
  }): Promise<StoredFileResult>;
  promoteTempFile(params: {
    tempPath: string;
    relativePath: string;
  }): Promise<StoredFileResult>;
  readStream(storagePath: string, range?: { start: number; end: number }): NodeJS.ReadableStream;
  exists(storagePath: string): Promise<boolean>;
}
