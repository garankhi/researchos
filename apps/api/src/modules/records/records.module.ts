import { Module } from '@nestjs/common';
import { StorageServicesModule } from '../storage/storage-services.module.js';
import { RecordCreationUploadController } from './record-creation-upload.controller.js';
import { RecordCreationUploadService } from './record-creation-upload.service.js';
import { RecordFileDownloadController } from './record-file-download.controller.js';
import { RecordFileDownloadService } from './record-file-download.service.js';
import { RecordsController } from './records.controller.js';
import { RecordsService } from './records.service.js';

/**
 * The research records: the records of the platform.
 *
 * The module exports its service, because the outputs module has to
 * resolve the record a work was written from, and it must not reach into
 * this module's folder to do it.
 *
 * It also owns the upload session of a record attachment. The session
 * lives here rather than in the storage module because it is a plain
 * file upload with no extraction behind it — it verifies an object and
 * consumes it into `record_files` — and because its rules belong to the
 * record: an attachment may never be more widely visible than the
 * record that carries it.
 */
@Module({
  imports: [StorageServicesModule],
  controllers: [
    RecordsController,
    RecordCreationUploadController,
    RecordFileDownloadController,
  ],
  providers: [
    RecordsService,
    RecordCreationUploadService,
    RecordFileDownloadService,
  ],
  exports: [RecordsService, RecordCreationUploadService],
})
export class RecordsModule {}
