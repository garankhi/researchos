import {
  getOutputsControllerFindFilesQueryKey,
  getOutputsControllerFindOneQueryKey,
} from '@/lib/api';

/**
 * What a work and its files hold depends on who is reading, so the cache
 * entry carries the viewer. Signing in with another account then never
 * shows the previous account's files.
 *
 * The generated key stays first: invalidating it still reaches every entry.
 */
export const outputQueryKey = (outputId: string, viewerId: string) =>
  [...getOutputsControllerFindOneQueryKey(outputId), viewerId] as const;

export const outputFilesQueryKey = (outputId: string, viewerId: string) =>
  [...getOutputsControllerFindFilesQueryKey(outputId), viewerId] as const;
