import { Module } from '@nestjs/common';
import { StorageServicesModule } from '../storage/storage-services.module.js';
import { OpenAlexModule } from '../openalex/openalex.module.js';
import { AffiliationsService } from './affiliations.service.js';
import { AvatarsController } from './avatars.controller.js';
import { AvatarsService } from './avatars.service.js';
import { EducationController } from './education.controller.js';
import { EducationService } from './education.service.js';
import { OnboardingFinalizeService } from './onboarding-finalize.service.js';
import { ProfilesController } from './profiles.controller.js';
import { ProfilesService } from './profiles.service.js';

/**
 * Module managing researcher profile operations.
 *
 * The onboarding finalize service lives here because the onboarding is
 * part of the profile: it writes the profile, the account and the
 * research interests. It imports the OpenAlex module because the
 * finalize pulls the works the researcher decided on.
 *
 * The avatar service lives here because the avatar is a column of the
 * profile row, and the avatar routes live beside the profile routes for
 * the same reason. The module imports the storage services module because
 * the avatar bytes live in the object storage.
 */
@Module({
  imports: [OpenAlexModule, StorageServicesModule],
  controllers: [ProfilesController, AvatarsController, EducationController],
  providers: [
    ProfilesService,
    OnboardingFinalizeService,
    AvatarsService,
    AffiliationsService,
    EducationService,
  ],
  exports: [ProfilesService],
})
export class ProfilesModule {}
