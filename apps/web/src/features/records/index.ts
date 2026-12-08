/**
 * Records feature — public entry point.
 *
 * This barrel is the only import surface other modules should use.
 */

export { useRecord } from './hooks/use-record';
export { useCreateRecord } from './hooks/use-create-record';
export { useRecordLifecycle } from './hooks/use-record-lifecycle';
export { useRecordOutputs } from './hooks/use-record-outputs';
export { useRecordLineage } from './hooks/use-record-lineage';
export { useRecordLineageMutations } from './hooks/use-record-lineage-mutations';
export { useRecordFileMutations } from './hooks/use-record-file-mutations';
export { useRecordWorkLinks } from './hooks/use-record-work-links';
export { useOutputLinkedRecords } from './hooks/use-output-linked-records';
export { useOutputRecordLinkMutations } from './hooks/use-output-record-link-mutations';
export {
  useRecordSearch,
  type RecordSearchOption,
} from './hooks/use-record-search';
export { RecordPickerCombobox } from './components/record-picker-combobox';
export {
  useRecordUpload,
  type RecordUpload,
  type RecordUploadPhase,
} from './hooks/use-record-upload';
export { RecordCreationFlow } from './components/record-creation-flow';
export { RecordCreationSuccess } from './components/record-creation-success';
export { RecordDetailShell } from './components/record-detail-shell';
export {
  RecordHeader,
  RecordStatusBadge,
  RecordVisibilityBadge,
} from './components/record-header';
export { RecordFiles } from './components/record-files';
export { RecordDetailActionsMenu } from './components/record-detail-actions-menu';
export { RecordEditDialog } from './components/record-edit-dialog';
export { RecordKnowledge } from './components/record-knowledge';
export { RecordWorks } from './components/record-works';
export { RecordWorksMenu } from './components/record-works-menu';
export { RecordLinkWorkDialog } from './components/record-link-work-dialog';
export { RecordLineage } from './components/record-lineage';
export { RecordLineageMenu } from './components/record-lineage-menu';
export { RecordLineageDialog } from './components/record-lineage-dialog';
export {
  INHERITANCE_TYPE_SUGGESTIONS,
  CUSTOM_INHERITANCE_TYPE,
  recordLineageSchema,
  toRecordLineagePayload,
  emptyRecordLineage,
  type RecordLineageValues,
} from './components/record-lineage-schema';
export {
  RecordsCard,
  toRecordsCardData,
  type RecordsCardData,
} from './components/records-card';
export { RecordDetailSkeleton } from './components/record-skeletons';
export {
  RecordContainerPicker,
  type RecordContainerKind,
  type RecordContainerSelection,
} from './components/record-container-picker';
export {
  recordDetailsSchema,
  toRecordPayload,
  type RecordDetailsValues,
} from './components/record-details-fields';
export {
  allowedFileVisibilities,
  isBroaderThan,
  VISIBILITY_ORDER,
} from './utils/record-visibility';
export {
  isValidRecordFile,
  recordFileMimeType,
  MAX_RECORD_FILE_BYTES,
  RECORD_FILE_ACCEPT,
  RECORD_FILE_TYPES,
} from './utils/record-file';
export type {
  RecordDetail,
  RecordFile,
  RecordLineageEdge,
  RecordStatus,
  RecordVisibility,
  RecordWork,
} from './types';
