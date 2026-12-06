import { Module } from '@nestjs/common';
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
  imports: [DiscoveryModule],
  controllers: [
    ProjectsController,
    ProjectMembersController,
    ProjectMilestonesController,
  ],
  providers: [ProjectsService, ProjectMilestonesService],
  exports: [ProjectsService, ProjectMilestonesService],
})
export class ProjectsModule {}
