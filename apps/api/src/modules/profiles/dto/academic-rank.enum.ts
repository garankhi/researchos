/**
 * The academic rank (học hàm) of a researcher.
 *
 * The enum mirrors the database type and the shared contract in
 * `@researchos/academic`. The codes are what travels on the wire; the
 * labels are resolved by the frontend's message catalog, so the English
 * interface says "Associate Professor" and the Vietnamese one says
 * "Phó Giáo sư" without the API knowing the difference.
 *
 * The values are deliberately the *codes* and not the labels. A label
 * would tie the stored value to one language, and the stored value
 * outlives any interface.
 */
export enum AcademicRankEnum {
  /** The researcher holds no academic rank. */
  NONE = 'NONE',
  /** Phó Giáo sư — associate professor. */
  ASSOC_PROF = 'ASSOC_PROF',
  /** Giáo sư — professor. */
  PROF = 'PROF',
}
