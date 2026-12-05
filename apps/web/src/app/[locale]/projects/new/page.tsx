'use client';

import { Suspense } from 'react';
import { AccessFeedback } from '@/components/ui/access-feedback';
import {
  RequireAuth,
  RequireOnboarding,
  useCurrentUser,
} from '@/features/identity';
import { CreateProjectFlow } from '@/features/projects';
import Loading from '../../loading';

/**
 * The project creation screen.
 *
 * A researcher who wants to start a research project comes here. The
 * screen is behind the session guard: a project belongs to exactly one
 * signed-in researcher, and they become its lead.
 *
 * Only a researcher may create a project — the API refuses the creation
 * for any other account, so the screen says so rather than letting the
 * request fail.
 */
function CreateProjectScreen() {
  const user = useCurrentUser();

  return (
    <RequireAuth returnTo="/projects/new">
      <RequireOnboarding>
        {user?.roles.includes('RESEARCHER') ? (
          <CreateProjectFlow key={user.id} />
        ) : (
          <AccessFeedback status={403} />
        )}
      </RequireOnboarding>
    </RequireAuth>
  );
}

export default function CreateProjectPage() {
  return (
    <Suspense fallback={<Loading />}>
      <CreateProjectScreen />
    </Suspense>
  );
}
