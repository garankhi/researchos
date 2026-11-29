'use client';

import { Suspense } from 'react';
import { AccessFeedback } from '@/components/ui/access-feedback';
import {
  RequireAuth,
  RequireOnboarding,
  useCurrentUser,
} from '@/features/identity';
import { CreateGroupFlow } from '@/features/groups';
import Loading from '../../loading';

/**
 * The group creation screen.
 *
 * A researcher who wants to start a research group comes here from the
 * groups page. The screen is behind the session guard: a group belongs
 * to exactly one signed-in researcher, and they become its lead.
 *
 * Only a researcher may create a group — the API refuses the creation
 * for any other account, so the screen says so rather than letting the
 * request fail.
 */
function CreateGroupScreen() {
  const user = useCurrentUser();

  return (
    <RequireAuth returnTo="/groups/new">
      <RequireOnboarding>
        {user?.roles.includes('RESEARCHER') ? (
          <CreateGroupFlow key={user.id} />
        ) : (
          <AccessFeedback status={403} />
        )}
      </RequireOnboarding>
    </RequireAuth>
  );
}

export default function CreateGroupPage() {
  return (
    <Suspense fallback={<Loading />}>
      <CreateGroupScreen />
    </Suspense>
  );
}
