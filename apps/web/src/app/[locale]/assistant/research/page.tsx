import { Suspense } from 'react';
import { ResearchWorkspace } from '@/features/assistant/research-workspace';
import { RequireAuth, RequireOnboarding } from '@/features/identity';
import Loading from '../../loading';

export default function ResearchRoute() {
  return (
    <Suspense fallback={<Loading />}>
      <RequireAuth>
        <RequireOnboarding>
          <ResearchWorkspace />
        </RequireOnboarding>
      </RequireAuth>
    </Suspense>
  );
}
