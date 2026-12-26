import { AssistantList } from './assistant-list.js';
import { ResearchWorkspaceController } from './research-workspace.controller.js';
import { ResearchReviews } from './research-reviews.js';
import { ResearchLibrary } from './research-library.js';
import { ResearchSelection } from './research-selection.js';
import { ResearchMeter } from './research-model.js';
import { ResearchDiscovery } from './research-discovery.js';
import { ResearchExport } from './research-export.js';
import { AssistantPdf } from './assistant-pdf.js';
import { AssistantAnalytics } from './assistant-analytics.js';
import { Module } from '@nestjs/common';
import { DiscoveryModule } from '../discovery/discovery.module.js';
import { OutputsModule } from '../outputs/outputs.module.js';
import { RecordsModule } from '../records/records.module.js';
import { AssistantSearch } from './assistant-search.js';
import { AssistantController } from './assistant.controller.js';
import { AssistantProvider } from './assistant-provider.js';
import { AssistantStore } from './assistant-store.js';

@Module({
  imports: [DiscoveryModule, RecordsModule, OutputsModule],
  controllers: [AssistantController, ResearchWorkspaceController],
  providers: [
    ResearchLibrary,
    ResearchSelection,
    ResearchMeter,
    ResearchDiscovery,
    ResearchExport,
    ResearchReviews,
    AssistantAnalytics,
    AssistantList,
    AssistantPdf,
    AssistantStore,
    AssistantProvider,
    AssistantSearch,
  ],
})
export class AssistantModule {}
