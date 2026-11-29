/**
 * The academic degree (học vị) of a researcher.
 *
 * A degree is what the researcher earned; a rank is what they were
 * appointed to. The two are independent, so they are two enums and two
 * columns.
 *
 * The values mirror the database type and the shared contract in
 * `@researchos/academic`. The labels are resolved by the frontend's
 * message catalog.
 *
 * The medical degrees (MD, PHARMD) are not here yet: they join when the
 * medicine and pharmacy tracks are onboarded.
 */
export enum AcademicDegreeEnum {
  /** The researcher holds no academic degree. */
  NONE = 'NONE',
  /** Cử nhân / Kỹ sư — bachelor. */
  BACHELOR = 'BACHELOR',
  /** Thạc sĩ — master. */
  MASTER = 'MASTER',
  /** Tiến sĩ — doctorate. */
  PHD = 'PHD',
  /** Tiến sĩ Khoa học — doctor of science. */
  DSC = 'DSC',
}
