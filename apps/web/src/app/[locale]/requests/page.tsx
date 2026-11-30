'use client';

import { Container } from '@chakra-ui/react';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { FileRequestsSkeleton, RequestsInbox } from '@/features/file-access';
import {
  RequireAuth,
  RequireOnboarding,
  useCurrentUser,
} from '@/features/identity';

function RequestsScreen() {
  const params = useSearchParams();
  const tab = params.get('tab') === 'sent' ? 'sent' : 'received';
  const query = params.toString();
  const user = useCurrentUser();

  return (
    <RequireAuth returnTo={query ? `/requests?${query}` : '/requests'}>
      <RequireOnboarding>
        {user && <RequestsInbox userId={user.id} tab={tab} />}
      </RequireOnboarding>
    </RequireAuth>
  );
}

export default function RequestsPage() {
  return (
    <Suspense
      fallback={
        <Container as="main" maxW="3xl" py="6">
          <FileRequestsSkeleton />
        </Container>
      }
    >
      <RequestsScreen />
    </Suspense>
  );
}
