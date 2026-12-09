/**
 * The logo of a reference institution.
 *
 * Logos are stored in object storage and streamed through the API so the
 * browser never depends on external image hosts or bucket URLs.
 */
export function institutionLogoPathFor(institutionId: string): string {
  return `/reference/institutions/${institutionId}/logo`;
}

export function institutionLogoUrlFor(
  institutionId: string | null | undefined,
  logoStorageKey: string | null | undefined,
): string | null {
  return institutionId && logoStorageKey
    ? institutionLogoPathFor(institutionId)
    : null;
}
