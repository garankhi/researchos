'use client';

import { useSession } from '@/features/identity';
import { HomeSidebar } from './home-sidebar';

/**
 * The right column, shown only to a signed-in reader.
 *
 * Both endpoints behind the column need a session, so a signed-out
 * visitor would see two failed requests instead of two lists. The gate
 * keeps the column out of the tree entirely for them, which also stops
 * the requests.
 */
export function HomeSidebarGate() {
  const { user } = useSession();

  if (!user) return null;

  return <HomeSidebar />;
}
