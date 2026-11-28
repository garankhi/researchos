import { useQueryClient } from '@tanstack/react-query';
import {
  getOutputsControllerFindAllQueryKey,
  useOutputsControllerUpdateArticle,
} from '@/lib/api';
import { useSession } from '@/features/identity';
import type { OutputResponseDto } from '@/lib/api/models/outputResponseDto';
import { homeResearchFeedKey } from '../home-research-feed-key';
import { outputQueryKey } from '../viewer-query-keys';

export function useUpdateArticle() {
  const queryClient = useQueryClient();
  const { user } = useSession();
  return useOutputsControllerUpdateArticle({
    mutation: {
      onSuccess: async (article, { outputId, data }) => {
        const queryKey = outputQueryKey(outputId, user?.id ?? '');
        await queryClient.cancelQueries({ queryKey, exact: true });
        queryClient.setQueryData<OutputResponseDto>(queryKey, (current) =>
          !current || current.currentReleaseId === data.expectedRevisionId
            ? article
            : current,
        );
        void queryClient.invalidateQueries({
          queryKey,
          exact: true,
          refetchType: 'none',
        });
        void queryClient.invalidateQueries({
          queryKey: getOutputsControllerFindAllQueryKey(),
        });
        void queryClient.invalidateQueries({
          queryKey: homeResearchFeedKey,
        });
      },
    },
  });
}
