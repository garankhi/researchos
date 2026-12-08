import { Module } from '@nestjs/common';
import { ProvenanceModule } from '../provenance/provenance.module.js';
import { RecordsModule } from '../records/records.module.js';
import { StorageServicesModule } from '../storage/storage-services.module.js';
import { OutputLinksController } from './output-links.controller.js';
import { OutputLinksService } from './output-links.service.js';
import { OutputRecordLinksController } from './output-record-links.controller.js';
import { OutputsController } from './outputs.controller.js';
import { OutputsService } from './outputs.service.js';

@Module({
  imports: [ProvenanceModule, StorageServicesModule, RecordsModule],
  controllers: [
    OutputsController,
    OutputLinksController,
    OutputRecordLinksController,
  ],
  providers: [OutputsService, OutputLinksService],
  exports: [OutputsService],
})
export class OutputsModule {}
