import { Suspense } from 'react';
import { OpportunitiesPage } from '@/features/opportunities';
import Loading from '../loading';

export default function OpportunitiesRoute() {
  return (
    <Suspense fallback={<Loading />}>
      <OpportunitiesPage />
    </Suspense>
  );
}
