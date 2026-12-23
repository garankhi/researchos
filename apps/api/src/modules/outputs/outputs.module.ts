import { Module } from '@nestjs/common';
import { ProvenanceModule } from '../provenance/provenance.module.js';
import { RecordsModule } from '../records/records.module.js';
import { StorageServicesModule } from '../storage/storage-services.module.js';
import { OutputFiguresController } from './output-figures.controller.js';
import { OutputFiguresService } from './output-figures.service.js';
import { OutputLinksController } from './output-links.controller.js';
import { OutputLinksService } from './output-links.service.js';
import { OutputRecordLinksController } from './output-record-links.controller.js';
import { OutputsController } from './outputs.controller.js';
import { OutputsService } from './outputs.service.js';

@Module({
  imports: [ProvenanceModule, StorageServicesModule, RecordsModule],
  controllers: [
    OutputsController,
    OutputFiguresController,
    OutputLinksController,
    OutputRecordLinksController,
  ],
  providers: [OutputsService, OutputFiguresService, OutputLinksService],
  exports: [OutputsService],
})
export class OutputsModule {}
