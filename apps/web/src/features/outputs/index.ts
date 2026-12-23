/**
 * Outputs feature — public entry point.
 *
 * This barrel is the only import surface other modules should use.
 */

export { useOutput } from './hooks/use-output';
export { useOutputCapability } from './hooks/use-output-capability';
export { useOutputFiles } from './hooks/use-output-files';
export { useOutputRevisionHistory } from './hooks/use-output-revision-history';
export { useOutputVisibility } from './hooks/use-output-visibility';
export { ArticleCreationFlow } from './components/article-creation-flow';
export { OUTPUT_TYPE_PARAM } from '@/utils/work-route-params';
export { OutputDetailActionsMenu } from './components/output-detail-actions-menu';
export { OutputDetailShell } from './components/output-detail-shell';
export { OutputHeader } from './components/output-header';
export { OutputAbstract } from './components/output-abstract';
export { OutputHistory } from './components/output-history';
export { OutputLinkedWorks } from './components/output-linked-works';
export { OutputLinkedRecords } from './components/output-linked-records';
export { OutputLinkedWorkCard } from './components/output-linked-work-card';
export {
  OutputLinkedWorkCardSkeleton,
  OutputLinkedWorksSkeleton,
} from './components/output-skeletons';
export {
  OutputCard,
  toOutputCardData,
  type OutputCardData,
  type OutputCardAuthor,
  type OutputCardTopic,
  type OutputCardDownload,
  type OutputCardRequest,
} from './components/output-card';
export { toCardFigures, type OutputCardFigure } from './utils/output-figure';
export { toOutputGroup, type OutputGroup } from './utils/output-group';
export type { LinkedWork } from './utils/output-linked-works';
export {
  OutputDownloadPrimaryButton,
  OutputFiles,
  OutputRequestFullTextButton,
  OutputShareButton,
} from './components/output-actions';
export {
  OutputAudienceBadge,
  OutputDraftBadge,
  OutputFullTextBadge,
  OutputTypeBadge,
} from './components/output-badges';
export {
  humanizeOutputType,
  isKnownOutputType,
  KNOWN_OUTPUT_TYPES,
  normalizeOutputType,
  type KnownOutputType,
} from './utils/output-type';
export { toRequestablePdf } from './utils/requestable-file';
export { OutputDetailSkeleton } from './components/output-skeletons';
export { OutputHistorySkeleton } from './components/output-skeletons';
export {
  missingScopeCode,
  OutputScopePicker,
  type OutputScopeSelection,
} from './components/output-scope-picker';
export type {
  OutputAuthor,
  OutputDetail,
  OutputFile,
  OutputRevisionActor,
  OutputRevisionChange,
  OutputRevisionHistoryEntry,
  OutputRevisionSummary,
  OutputTopic,
} from './types';
