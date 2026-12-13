import { Module } from '@nestjs/common';
import { ChatModule } from '../chat/chat.module.js';
import { DiscoveryModule } from '../discovery/discovery.module.js';
import { ProjectMembersController } from './project-members.controller.js';
import { ProjectMilestonesController } from './project-milestones.controller.js';
import { ProjectMilestonesService } from './project-milestones.service.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';

/**
 * Module providing research project endpoints (`research_projects`).
 *
 * The project, its membership and its milestone board are one domain, so
 * they live in one module: the reach rule they share is the same rule,
 * and a split would let the three drift apart.
 */
@Module({
  // ChatModule provides ChatProvisioningService, so a project and its chat
  // room are written in the same transaction. It does not import this
  // module, so the dependency stays one-way.
  imports: [DiscoveryModule, ChatModule],
  controllers: [
    ProjectsController,
    ProjectMembersController,
    ProjectMilestonesController,
  ],
  providers: [ProjectsService, ProjectMilestonesService],
  exports: [ProjectsService, ProjectMilestonesService],
})
export class ProjectsModule {}
