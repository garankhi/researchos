/**
 * The avatar of a researcher.
 *
 * An avatar is a private object: the bucket is closed and the API is the
 * only way in. The reader therefore never sees a storage key and never
 * sees a bucket URL — it sees a *path*, and the browser resolves it
 * against the API origin.
 *
 * The path is the same for every consumer of the field, so it is built in
 * one place. A researcher is identified by their user id, which every
 * consumer already has, so the path needs no extra data on the wire.
 */

/**
 * The path that serves one researcher's avatar.
 *
 * The researcher is named by their user id rather than by their profile
 * row, because the profile row is optional while the account is not.
 */
export function avatarPathFor(userId: string): string {
  return `/profiles/${userId}/avatar`;
}

/**
 * The avatar path of a researcher, or `null` when they have no avatar.
 *
 * The storage key is the record of whether an avatar exists; the path is
 * the address of it. A caller that only wants to know whether to show a
 * picture reads the first, and one that wants to show it reads the second.
 */
export function avatarUrlFor(
  userId: string,
  avatarStorageKey: string | null | undefined,
): string | null {
  return avatarStorageKey ? avatarPathFor(userId) : null;
}
