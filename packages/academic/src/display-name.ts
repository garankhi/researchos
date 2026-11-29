/**
 * The display name of a researcher.
 *
 * ## What a display name is
 *
 * A researcher's *name* is who they are: "Nguyễn Văn A". Their rank
 * and degree are what they hold: associate professor, doctorate. The
 * platform stores those three things separately, because they change
 * independently — a researcher is promoted, and their name does not
 * change with them.
 *
 * A *display name* is the one string a screen shows: the name with
 * the rank and the degree attached, written the way the reader's
 * language writes them.
 *
 * ## Why it is composed rather than stored
 *
 * The alternative is to store "PGS. TS. Nguyễn Văn A" as the name.
 * That has three costs. The English interface would show a Vietnamese
 * honorific. A promotion would have to rewrite every place the name
 * appears. And the two languages order the parts differently, so
 * one stored string cannot serve both.
 *
 * Composing the name at the moment it is displayed costs one function
 * call and keeps both problems from starting.
 *
 * ## The rules
 *
 * | Locale | With rank and degree | Rank only | Degree only |
 * | --- | --- | --- | --- |
 * | `vi` | `PGS.TS. Nguyễn Văn A` | `PGS. Nguyễn Văn A` | `TS. Nguyễn Văn A` |
 * | `en` | `Assoc. Prof. Nguyen Van A, PhD` | `Assoc. Prof. Nguyen Van A` | `Nguyen Van A, PhD` |
 *
 * Vietnamese writes the honorific **before** the name and glues the
 * rank to the degree with a dot: "PGS.TS.". English writes the rank
 * before the name and the degree **after** it, separated by a comma:
 * "Assoc. Prof. Nguyen Van A, PhD".
 *
 * English does not use "Dr." here. It is ambiguous between a
 * doctorate and a medical degree, and a Vietnamese research profile
 * that says "Dr. Nguyen Van A, PhD" states the same thing twice.
 */
import {
  AcademicDegree,
  AcademicRank,
  academicDegreeAbbreviationsVi,
  academicRankAbbreviationsVi,
} from './enums.js';

/**
 * The locales the display name is written in.
 *
 * A regional tag such as `en-GB` resolves to English, and anything
 * the copy does not exist for resolves to Vietnamese.
 */
export const AcademicLocale = {
  EN: 'en',
  VI: 'vi',
} as const;

export type AcademicLocale = (typeof AcademicLocale)[keyof typeof AcademicLocale];

/**
 * Normalizes a locale tag to one of the two copy variants.
 */
export function normalizeAcademicLocale(
  value: string | null | undefined,
): AcademicLocale {
  return value?.trim().toLowerCase().startsWith('en')
    ? AcademicLocale.EN
    : AcademicLocale.VI;
}

/**
 * The English suffixes for the degrees.
 *
 * These go *after* the name in English, so they read as a
 * qualification rather than an honorific: "Nguyen Van A, PhD".
 */
const degreeSuffixesEn: Record<AcademicDegree, string> = {
  [AcademicDegree.NONE]: '',
  [AcademicDegree.BACHELOR]: 'Bachelor',
  [AcademicDegree.MASTER]: 'MSc',
  [AcademicDegree.PHD]: 'PhD',
  [AcademicDegree.DSC]: 'DSc',
};

/**
 * The English titles for the ranks.
 *
 * These go *before* the name in English. "Assoc. Prof." is the
 * conventional abbreviation; the full "Associate Professor" is used
 * where the line has room.
 */
const rankTitlesEn: Record<AcademicRank, string> = {
  [AcademicRank.NONE]: '',
  [AcademicRank.ASSOC_PROF]: 'Assoc. Prof.',
  [AcademicRank.PROF]: 'Prof.',
};

/**
 * The prefixes that are stripped from a stored name.
 *
 * The platform stores the bare name, but names arrive from outside:
 * an OpenAlex display name, an account provisioned from a roster, or
 * a name typed by a researcher who copied it from their own email
 * signature. Any of those may already carry an honorific.
 *
 * Composing the display name without stripping would produce
 * "PGS. PGS. TS. Nguyễn Văn A", so the prefixes are removed first.
 *
 * The list is deliberately narrow. It holds the honorifics the
 * platform itself writes, in the two languages it writes them in, and
 * nothing else — a name is not allowed to lose an arbitrary leading
 * word to this rule.
 */
const STRIPPABLE_PREFIXES = [
  // Vietnamese abbreviations, with or without a trailing dot.
  'PGS',
  'GS',
  'TSKH',
  'TS',
  'ThS',
  'Cử nhân',
  'Kỹ sư',
  // Vietnamese full forms.
  'Phó Giáo sư',
  'Giáo sư',
  'Thạc sĩ',
  'Tiến sĩ Khoa học',
  'Tiến sĩ',
  // English titles.
  'Assoc. Prof.',
  'Associate Professor',
  'Asst. Prof.',
  'Assistant Professor',
  'Prof.',
  'Professor',
  'Dr.',
  'Dr',
  // English degree suffixes.
  'Ph.D.',
  'Ph.D',
  'PhD',
  'D.Sc.',
  'DSc',
  'M.Sc.',
  'MSc',
  'B.Sc.',
  'BSc',
];

/**
 * Removes the diacritics from a string.
 *
 * English display names of Vietnamese researchers are written without
 * diacritics — "Nguyen Van A" rather than "Nguyễn Văn A" — because
 * the name appears in citations, in file names and in systems that
 * cannot carry the combining marks.
 *
 * The decomposition is NFD, which splits "ễ" into "e" and a
 * combining tilde; the combining marks are then dropped and the
 * result is recomposed, so the remaining letters keep their shape.
 */
export function stripDiacritics(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .normalize('NFC');
}

/**
 * Removes the honorifics the platform writes from the front of a name.
 *
 * The name is split on whitespace and the leading words are consumed
 * one at a time while they match a known honorific. The loop matters:
 * "PGS. TS. Nguyễn Văn A" carries two of them.
 *
 * A trailing dot belongs to the word it follows — "PGS." is one unit,
 * not "PGS" plus a stray dot — so the dot is matched together with
 * the word rather than left behind as a separator.
 */
export function stripAcademicPrefixes(fullName: string): string {
  let rest = fullName.trim();

  // The separators that may sit between the prefixes and the name.
  const separator = /^[\s.,·、]+/;

  for (;;) {
    const match = rest.match(separator);
    if (match) {
      rest = rest.slice(match[0].length);
    }

    if (!rest) {
      return '';
    }

    const word = rest.split(/\s+/)[0];
    /*
     * A word is matched with its trailing dot and without it, so both
     * "PGS" and "PGS." are recognized. The dots are part of the
     * Vietnamese abbreviation, not separators.
     */
    const candidates = [word, word.replace(/\.+$/, '')];
    const known = candidates.some((candidate) =>
      STRIPPABLE_PREFIXES.some(
        (prefix) =>
          candidate === prefix ||
          candidate.toLowerCase() === prefix.toLowerCase(),
      ),
    );

    if (!known) {
      return rest;
    }

    rest = rest.slice(word.length);
  }
}

/**
 * The display name of a researcher.
 *
 * ## The parameters
 *
 * `fullName` is the bare name — "Nguyễn Văn A". Any honorific it
 * carries is stripped, so a name that arrived with one does not get
 * it twice.
 *
 * `rank` and `degree` are the stored codes. A code the platform does
 * not know is treated as absent rather than rendered raw: an
 * unrecognized value is a bug or a leftover from an older version, and
 * neither should reach a reader as a code.
 *
 * `locale` selects the form. A locale the platform does not write
 * resolves to Vietnamese.
 *
 * @param fullName The bare name of the researcher.
 * @param rank The academic rank, or null when the researcher holds none.
 * @param degree The academic degree, or null when the researcher holds none.
 * @param locale The locale to write the name in.
 */
export function formatDisplayName(
  fullName: string | null | undefined,
  rank: AcademicRank | null | undefined,
  degree: AcademicDegree | null | undefined,
  locale: string | null | undefined,
): string {
  const name = stripAcademicPrefixes(fullName ?? '');

  if (!name) {
    return '';
  }

  const resolvedLocale = normalizeAcademicLocale(locale);
  const knownRank = rank && rank in academicRankAbbreviationsVi ? rank : null;
  const knownDegree =
    degree && degree in academicDegreeAbbreviationsVi ? degree : null;

  if (resolvedLocale === AcademicLocale.EN) {
    /*
     * English writes the rank before the name and the degree after it.
     *
     * The name loses its diacritics here, and only here: the English
     * form is the one that travels through systems that cannot carry
     * the marks.
     */
    const englishName = stripDiacritics(name);
    const title = knownRank ? rankTitlesEn[knownRank] : '';
    const suffix = knownDegree ? degreeSuffixesEn[knownDegree] : '';

    const parts = [title, englishName].filter(Boolean).join(' ');

    return suffix ? `${parts}, ${suffix}` : parts;
  }

  /*
   * Vietnamese writes both honorifics before the name, glued together
   * with a dot: "PGS.TS. Nguyễn Văn A".
   */
  const prefix = [
    knownRank ? academicRankAbbreviationsVi[knownRank] : '',
    knownDegree ? academicDegreeAbbreviationsVi[knownDegree] : '',
  ]
    .filter(Boolean)
    .join('.');

  return prefix ? `${prefix}. ${name}` : name;
}

/**
 * The Vietnamese form of a rank, for a document that is written in
 * Vietnamese.
 *
 * The CV export and the search index both carry a rank without a
 * full name, and both are Vietnamese artefacts, so they use the
 * abbreviation rather than the display name.
 */
export function academicRankLabelVi(
  rank: AcademicRank | null | undefined,
): string {
  return rank && rank in academicRankAbbreviationsVi
    ? academicRankAbbreviationsVi[rank]
    : '';
}

/**
 * The Vietnamese form of a degree, for a document that is written in
 * Vietnamese.
 */
export function academicDegreeLabelVi(
  degree: AcademicDegree | null | undefined,
): string {
  return degree && degree in academicDegreeAbbreviationsVi
    ? academicDegreeAbbreviationsVi[degree]
    : '';
}
