import {
  getRecordsControllerFindOneQueryKey,
  getRecordsControllerFindOutputsQueryKey,
  getRecordsControllerFindLineageQueryKey,
} from '@/lib/api';

/**
 * What a record holds depends on who is reading, so the cache entry
 * carries the viewer. Signing in with another account then never shows
 * the previous account's record.
 *
 * The generated key stays first: invalidating it still reaches every
 * entry.
 */
export const recordQueryKey = (recordId: string, viewerId: string) =>
  [...getRecordsControllerFindOneQueryKey(recordId), viewerId] as const;

export const recordOutputsQueryKey = (recordId: string, viewerId: string) =>
  [...getRecordsControllerFindOutputsQueryKey(recordId), viewerId] as const;

export const recordLineageQueryKey = (recordId: string, viewerId: string) =>
  [...getRecordsControllerFindLineageQueryKey(recordId), viewerId] as const;
