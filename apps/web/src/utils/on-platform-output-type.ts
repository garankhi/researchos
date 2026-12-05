/**
 * The kinds of work the platform creates from inside.
 *
 * The platform knows a wide vocabulary of work types — the one the
 * OpenAlex import classifies existing literature with — but a work
 * *created inside* ResearchOS is one of five kinds: Paper (article),
 * Dataset, Software, Report or Patent. The wider vocabulary is not
 * offered in the creation menu, because offering it would promise
 * screens that do not exist.
 *
 * The list lives in `src/utils/` because two features need it: the
 * outputs feature writes it on the create payload, and the identity
 * feature lists it in the "Add new" drawer.
 */

/**
 * The five kinds of work a researcher creates on the platform.
 */
export const ON_PLATFORM_OUTPUT_TYPES = [
  'ARTICLE',
  'DATASET',
  'SOFTWARE',
  'REPORT',
  'PATENT',
] as const;

export type OnPlatformOutputType = (typeof ON_PLATFORM_OUTPUT_TYPES)[number];

/**
 * The kind a creation screen falls back to.
 *
 * The Article path is the one that has always existed, so an absent or
 * unknown type stays an Article rather than failing.
 */
export const DEFAULT_ON_PLATFORM_OUTPUT_TYPE: OnPlatformOutputType = 'ARTICLE';

/**
 * The canonical form of a raw output type.
 *
 * Trims and upper-cases the value and resolves it onto the five kinds,
 * falling back to the default for anything else — including the wider
 * import vocabulary, which is not offered in the creation flow.
 */
export function normalizeOnPlatformOutputType(
  raw: string | null | undefined,
): OnPlatformOutputType {
  if (!raw) return DEFAULT_ON_PLATFORM_OUTPUT_TYPE;

  const normalized = raw.trim().toUpperCase();

  return (ON_PLATFORM_OUTPUT_TYPES as readonly string[]).includes(normalized)
    ? (normalized as OnPlatformOutputType)
    : DEFAULT_ON_PLATFORM_OUTPUT_TYPE;
}

/**
 * Whether a raw value names one of the five kinds.
 *
 * Unlike the normalization, this one does not fall back: a caller that
 * has to know whether the value was accepted reads this.
 */
export function isOnPlatformOutputType(
  raw: string | null | undefined,
): raw is OnPlatformOutputType {
  if (!raw) return false;

  const normalized = raw.trim().toUpperCase();

  return (ON_PLATFORM_OUTPUT_TYPES as readonly string[]).includes(normalized);
}
