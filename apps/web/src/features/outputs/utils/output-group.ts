/**
 * The research group a work is affiliated with.
 *
 * A work names a group twice: the affiliated group whose banner it
 * carries and the group that owns the posting. The API reports the one
 * that applies, and this maps it into the shape the client reads.
 */
export interface OutputGroup {
  /** The group's id — used for the link to its screen. */
  id: string;
  /** The group's display name. */
  name: string;
}

/**
 * Reads the affiliated group off the payload.
 *
 * A group without an id cannot be linked to, and a group without a name
 * has nothing to show, so either one is treated as no group at all.
 */
export function toOutputGroup(
  group: { id?: unknown; name?: unknown } | null | undefined,
): OutputGroup | undefined {
  if (!group) return undefined;
  const id = typeof group.id === 'string' ? group.id.trim() : '';
  const name = typeof group.name === 'string' ? group.name.trim() : '';
  if (!id || !name) return undefined;
  return { id, name };
}
