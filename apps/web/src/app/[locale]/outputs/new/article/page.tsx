'use client';

import { Suspense } from 'react';
import { AccessFeedback } from '@/components/ui/access-feedback';
import {
  RequireAuth,
  RequireOnboarding,
  useCurrentUser,
} from '@/features/identity';
import { ArticleCreationFlow } from '@/features/outputs';
import Loading from '../../../loading';

/**
 * The route reads the search parameters on the client, so the screen is
 * wrapped in a Suspense boundary — `useSearchParams()` suspends during
 * the prerender.
 */
function NewArticleScreen() {
  const user = useCurrentUser();
  return (
    <RequireAuth returnTo="/outputs/new/article">
      <RequireOnboarding>
        {user?.roles.includes('RESEARCHER') ? (
          <ArticleCreationFlow key={user.id} userId={user.id} />
        ) : (
          <AccessFeedback status={403} />
        )}
      </RequireOnboarding>
    </RequireAuth>
  );
}

export default function NewArticlePage() {
  return (
    <Suspense fallback={<Loading />}>
      <NewArticleScreen />
    </Suspense>
  );
}
