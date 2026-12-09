import { Module } from '@nestjs/common';
import { StorageServicesModule } from '../storage/storage-services.module.js';
import { ReferenceController } from './reference.controller.js';
import { ReferenceService } from './reference.service.js';

/**
 * Module encapsulating the read operations for the reference data: the
 * institutions, the departments and the positions.
 */
@Module({
  imports: [StorageServicesModule],
  controllers: [ReferenceController],
  providers: [ReferenceService],
  exports: [ReferenceService],
})
export class ReferenceModule {}
