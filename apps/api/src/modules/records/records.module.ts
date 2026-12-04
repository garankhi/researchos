import { Module } from '@nestjs/common';
import { RecordsController } from './records.controller.js';
import { RecordsService } from './records.service.js';

/**
 * The research records: the findings of the platform.
 *
 * The module exports its service, because the outputs module has to
 * resolve the record a work was written from, and it must not reach into
 * this module's folder to do it.
 */
@Module({
  controllers: [RecordsController],
  providers: [RecordsService],
  exports: [RecordsService],
})
export class RecordsModule {}
