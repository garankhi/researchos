'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { AccessFeedback } from '@/components/ui/access-feedback';
import {
  RequireAuth,
  RequireOnboarding,
  useCurrentUser,
} from '@/features/identity';
import { CreateProjectFlow } from '@/features/projects';
import Loading from '../../loading';

/**
 * Reads the group the creator came from.
 *
 * The creation screen may be reached from a group, and then the group
 * is settled before the creator types anything — so the group travels
 * in the URL and the screen opens with it already chosen.
 *
 * A value that is not a uuid is ignored: a hand-edited URL must not put
 * a malformed id into the create payload.
 */
function readGroupId(value: string | null): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(
    trimmed,
  )
    ? trimmed
    : undefined;
}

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
  const groupId = readGroupId(useSearchParams().get('groupId'));

  return (
    <RequireAuth returnTo="/projects/new">
      <RequireOnboarding>
        {user?.roles.includes('RESEARCHER') ? (
          <CreateProjectFlow
            key={`${user.id}:${groupId ?? ''}`}
            groupId={groupId}
          />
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
