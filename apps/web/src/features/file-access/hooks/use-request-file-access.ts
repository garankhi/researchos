'use client';

import { useFileAccessSubmitControllerSubmit } from '@/lib/api';
import { useRefreshFileAccess } from './use-refresh-file-access';

export function useRequestFileAccess(outputId: string) {
  const refresh = useRefreshFileAccess(outputId);
  const { mutateAsync } = useFileAccessSubmitControllerSubmit({
    mutation: {
      // A refusal also means the page is out of date, so both outcomes
      // read the work again.
      onSettled: () => refresh(),
    },
  });

  return async (fileId: string, message: string) => {
    await mutateAsync({ fileId, data: message ? { message } : {} });
  };
}
