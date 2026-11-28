'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useAuthControllerLogout } from '@/lib/api';
import { useSessionStore } from '../store/session-store';

/**
 * Feature hook for the logout.
 *
 * The logout revokes the session behind the cookie and clears it. The
 * whole query cache is cleared with it, because every cached answer
 * belongs to the account that is signing out.
 *
 * The session store is cleared as well. It holds the account the header
 * renders, so leaving it behind would show a signed-in name on a screen
 * that is no longer signed in.
 *
 * ## Why the whole cache is cleared
 *
 * The cache is keyed by URL, not by account. `/profiles/me`, `/outputs`
 * and the home feed all describe *whoever is signed in*, so the answer
 * that was right for the account that just left is wrong for the next
 * one — and it is still considered fresh, because the queries carry a
 * `staleTime` of a minute.
 *
 * Removing only the `GET /me` query left the rest of the cache in place,
 * so signing out and straight back in as somebody else showed the old
 * account's profile until the stale time ran out. Clearing the cache
 * removes that window: the next screen asks the API again, and the
 * answer belongs to the account that is signed in now.
 *
 * The cache is **cleared**, not invalidated. Invalidating marks the
 * entries stale and refetches the active ones — which would ask the API
 * for a session that is already gone, and the answer would be a `401`
 * the screen has to interpret. Clearing drops the entries outright, so
 * the next mount starts from nothing.
 *
 * ## Why the clearing happens in `onSettled` and not in `onSuccess`
 *
 * The cleanup has to run whatever the answer was, so it belongs in
 * `onSettled`. But `onSettled` is a **hook-level** callback, and that
 * is exactly why it is safe: TanStack Query runs the hook-level
 * callbacks before it notifies the observer, so the cleanup happens
 * while the caller is still subscribed.
 *
 * The per-call callbacks a caller passes to `mutate()` are a different
 * story. TanStack Query only runs them if the observer still has
 * listeners — and clearing the session store unmounts the component
 * that owns the observer, which unsubscribes it. A per-call `onSuccess`
 * would therefore never fire, and the redirect that belongs in it would
 * silently never happen.
 *
 * So: the **cleanup** is a hook-level concern and lives here, and the
 * **navigation** is passed in by the caller, which runs it from a place
 * that is not tied to the lifetime of this component.
 */
export function useLogout() {
  const queryClient = useQueryClient();
  const clearUser = useSessionStore((state) => state.clearUser);

  const mutation = useAuthControllerLogout({
    mutation: {
      onSettled: () => {
        queryClient.clear();
        clearUser();
      },
    },
  });

  return mutation;
}
