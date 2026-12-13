import { Module } from '@nestjs/common';
import { ChatModule } from '../chat/chat.module.js';
import { DiscoveryModule } from '../discovery/discovery.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { GroupsController } from './groups.controller.js';
import { GroupsService } from './groups.service.js';
import { GroupMembersController } from './group-members.controller.js';
import { GroupMembersService } from './group-members.service.js';
import { GroupDirectionsController } from './group-directions.controller.js';
import { GroupDirectionsService } from './group-directions.service.js';
import { GroupOutputLinksController } from './group-output-links.controller.js';
import { GroupOutputLinksService } from './group-output-links.service.js';

/**
 * Module providing research group management endpoints (`research_groups`).
 */
@Module({
  // ChatModule provides ChatProvisioningService, so a group and its chat
  // room are written in the same transaction. It does not import this
  // module, so the dependency stays one-way.
  imports: [IdentityModule, DiscoveryModule, ChatModule],
  controllers: [
    GroupsController,
    GroupMembersController,
    GroupDirectionsController,
    GroupOutputLinksController,
  ],
  providers: [
    GroupsService,
    GroupMembersService,
    GroupDirectionsService,
    GroupOutputLinksService,
  ],
  exports: [GroupsService],
})
export class GroupsModule {}
