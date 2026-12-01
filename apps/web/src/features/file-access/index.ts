/**
 * File access feature — public entry point.
 *
 * This barrel is the only import surface other modules should use.
 */

export { RequestableFiles } from './components/requestable-files';
export { RequestFileDialog } from './components/request-file-dialog';
export { canRequest } from './utils/request-state';
export { RequestsInbox } from './components/requests-inbox';
export { FileRequestsSkeleton } from './components/file-access-skeletons';
export { useRefreshFileAccess } from './hooks/use-refresh-file-access';
export { useRequestFileAccess } from './hooks/use-request-file-access';
export { mapRequestableFile, type RequestableFile } from './types';
