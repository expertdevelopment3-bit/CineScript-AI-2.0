import { Global, Module } from '@nestjs/common';
import { LocalStorageProvider } from './local-storage.provider';
import { ShopifyFilesStorageProvider } from './shopify-storage.provider';

@Global()
@Module({
  providers: [LocalStorageProvider, ShopifyFilesStorageProvider],
  exports: [LocalStorageProvider, ShopifyFilesStorageProvider],
})
export class StorageModule {}
