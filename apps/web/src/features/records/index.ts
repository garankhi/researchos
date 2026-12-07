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
export { RecordMetadata } from './components/record-metadata';
export { RecordFiles } from './components/record-files';
export { RecordDetailActionsMenu } from './components/record-detail-actions-menu';
export { RecordEditDialog } from './components/record-edit-dialog';
export { RecordKnowledge } from './components/record-knowledge';
export { RecordWorks } from './components/record-works';
export { RecordLineage } from './components/record-lineage';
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
