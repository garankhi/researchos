import { Suspense } from 'react';
import { AssistantPage } from '@/features/assistant';
import { RequireAuth, RequireOnboarding } from '@/features/identity';
import Loading from '../loading';

export default function AssistantRoute() {
  return (
    <Suspense fallback={<Loading />}>
      <RequireAuth>
        <RequireOnboarding>
          <AssistantPage />
        </RequireOnboarding>
      </RequireAuth>
    </Suspense>
  );
}
