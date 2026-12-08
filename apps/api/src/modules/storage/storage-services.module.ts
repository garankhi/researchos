import { Module } from '@nestjs/common';
import { ArticleCreationUploadService } from './article-creation-upload.service.js';
import { ObjectStorageService } from './object-storage.service.js';
import { VerifiedObjectStagingService } from './verified-object-staging.service.js';

@Module({
  providers: [
    ObjectStorageService,
    ArticleCreationUploadService,
    VerifiedObjectStagingService,
  ],
  exports: [
    ObjectStorageService,
    ArticleCreationUploadService,
    VerifiedObjectStagingService,
  ],
})
export class StorageServicesModule {}
