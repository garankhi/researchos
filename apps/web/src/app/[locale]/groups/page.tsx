'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { GroupsPage } from '@/features/groups';
import {
  RequireAuth,
  RequireOnboarding,
  useCurrentUser,
} from '@/features/identity';
import Loading from '../loading';

function GroupsScreen() {
  const params = useSearchParams().toString();
  const user = useCurrentUser();

  return (
    <RequireAuth returnTo={params ? `/groups?${params}` : '/groups'}>
      <RequireOnboarding>
        {user && <GroupsPage user={{ id: user.id }} />}
      </RequireOnboarding>
    </RequireAuth>
  );
}

export default function GroupsRoute() {
  return (
    <Suspense fallback={<Loading />}>
      <GroupsScreen />
    </Suspense>
  );
}
