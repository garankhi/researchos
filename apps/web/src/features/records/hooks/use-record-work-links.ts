'use client';

import { useOutputsControllerUpdateArticle } from '@/lib/api';
import type { UpdateArticleDto } from '@/lib/api/models';

/**
 * The mutation that links a record to a work.
 *
 * The link lives on the WORK, not on a revision, so a link-only request
 * names the records and nothing else: the body carries the release the
 * researcher observed and the set of records the work reports. The
 * backend answers it without burning a revision, because a link is not a
 * change to the work's metadata.
 */
export function useRecordWorkLinks() {
  const mutation = useOutputsControllerUpdateArticle();

  async function link(outputId: string, data: UpdateArticleDto) {
    return mutation.mutateAsync({ outputId, data });
  }

  return {
    link,
    isLinking: mutation.isPending,
  };
}
