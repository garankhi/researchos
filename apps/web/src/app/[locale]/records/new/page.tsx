'use client';

import { AccessFeedback } from '@/components/ui/access-feedback';
import {
  RequireAuth,
  RequireOnboarding,
  useCurrentUser,
} from '@/features/identity';
import { RecordCreationFlow } from '@/features/records';

/**
 * The record creation route.
 *
 * Only a researcher may write a finding, so the gate is the same one
 * the Article flow uses.
 */
function NewRecordScreen() {
  const user = useCurrentUser();
  return (
    <RequireAuth returnTo="/records/new">
      <RequireOnboarding>
        {user?.roles.includes('RESEARCHER') ? (
          <RecordCreationFlow key={user.id} />
        ) : (
          <AccessFeedback status={403} />
        )}
      </RequireOnboarding>
    </RequireAuth>
  );
}

export default function NewRecordPage() {
  return <NewRecordScreen />;
}
