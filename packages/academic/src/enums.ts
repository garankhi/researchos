/**
 * The academic rank (học hàm) of a researcher.
 *
 * ## Why this is an enum and not free text
 *
 * The rank is a closed set. A researcher in Vietnam holds one of the
 * ranks the state confers: nothing, associate professor, or professor.
 * Free text let anybody write "Assoc. Prof.", "PGS", "Associate
 * Professor" or "PhD" into the same column, so the value meant
 * whatever the person who typed it meant, and every consumer — the
 * profile header, the CV export, the search index — had to guess.
 *
 * Storing a code makes the value a fact about the researcher rather
 * than a string about a display convention, and it lets the display
 * name be *composed* in each locale instead of being typed in.
 *
 * ## Why the codes are English
 *
 * The codes are the stored contract, and the stored contract is
 * language-neutral: they travel through the database, the API, the
 * export file and the search index. `ASSOC_PROF` is the same code in
 * a Vietnamese and in an English request. The *labels* — "Phó Giáo
 * sư", "Associate Professor" — live in the message catalogs and are
 * resolved per locale at display time.
 */
export const AcademicRank = {
  /**
   * The researcher holds no academic rank.
   *
   * This is a value rather than a null so that "no rank" is an
   * explicit, stored fact — a researcher who has not been promoted
   * yet is different from a researcher whose rank was never
   * recorded.
   */
  NONE: "NONE",
  /** Phó Giáo sư — associate professor. */
  ASSOC_PROF: "ASSOC_PROF",
  /** Giáo sư — professor. */
  PROF: "PROF",
} as const;

export type AcademicRank = (typeof AcademicRank)[keyof typeof AcademicRank];

/**
 * Every academic rank, in the order they are presented.
 *
 * The order is the ladder: the ranks ascend, so a select built from
 * this list reads bottom-up the way the ranks are earned.
 *
 * The list is a readonly tuple rather than a plain array so that a
 * validator can build an enum out of it without casting — the set of
 * codes is closed, and a closed set should say so.
 */
export const academicRankValues = [
  AcademicRank.NONE,
  AcademicRank.ASSOC_PROF,
  AcademicRank.PROF,
] as const satisfies readonly AcademicRank[];

/**
 * The academic degree (học vị) of a researcher.
 *
 * A degree is what the researcher *earned*; a rank is what they were
 * *appointed* to. They are independent: a professor may hold a
 * doctorate, an associate professor may hold a master's, and a
 * lecturer may hold none.
 *
 * The set follows the Vietnamese system. The medical degrees are not
 * here yet — `MD` and `PHARMD` are degrees in their own right and
 * will be added when the medicine and pharmacy tracks are onboarded.
 */
export const AcademicDegree = {
  /** The researcher holds no academic degree. */
  NONE: "NONE",
  /** Cử nhân / Kỹ sư — bachelor. */
  BACHELOR: "BACHELOR",
  /** Thạc sĩ — master. */
  MASTER: "MASTER",
  /** Tiến sĩ — doctorate. */
  PHD: "PHD",
  /** Tiến sĩ Khoa học — doctor of science. */
  DSC: "DSC",
} as const;

export type AcademicDegree =
  (typeof AcademicDegree)[keyof typeof AcademicDegree];

/**
 * Every academic degree, in the order they are presented.
 *
 * The order is the ladder of study: the degrees ascend, so a select
 * built from this list reads the way the degrees are earned.
 *
 * `NONE` is first rather than last. It is the state every researcher
 * starts in, so it belongs at the top of the list a select offers, and
 * it is the only value that is not a degree at all.
 */
export const academicDegreeValues = [
  AcademicDegree.NONE,
  AcademicDegree.BACHELOR,
  AcademicDegree.MASTER,
  AcademicDegree.PHD,
  AcademicDegree.DSC,
] as const satisfies readonly AcademicDegree[];

/**
 * The Vietnamese abbreviations for the ranks.
 *
 * These are the forms that go in front of a Vietnamese name —
 * "PGS. TS. Nguyễn Văn A". They are used by the CV export and by
 * the search index, both of which are written in Vietnamese.
 *
 * They live here rather than in the message catalog because these are
 * not interface copy: they are part of a *name*, and a name is
 * written once and stored.
 */
export const academicRankAbbreviationsVi: Record<AcademicRank, string> = {
  [AcademicRank.NONE]: "",
  [AcademicRank.ASSOC_PROF]: "PGS",
  [AcademicRank.PROF]: "GS",
};

/**
 * The Vietnamese abbreviations for the degrees.
 *
 * The same role as {@link academicRankAbbreviationsVi}: these go in
 * front of a Vietnamese name — "TS. Nguyễn Văn A".
 */
export const academicDegreeAbbreviationsVi: Record<AcademicDegree, string> = {
  [AcademicDegree.NONE]: "",
  [AcademicDegree.BACHELOR]: "Cử nhân",
  [AcademicDegree.MASTER]: "ThS",
  [AcademicDegree.PHD]: "TS",
  [AcademicDegree.DSC]: "TSKH",
};

/**
 * The English labels for the ranks.
 *
 * The web app resolves these through its message catalog rather than
 * reading them here, so the interface keeps its own wording. This map
 * exists for the places that have no catalog — the CV export and the
 * search index, which are generated documents rather than screens.
 */
export const academicRankLabelsEn: Record<AcademicRank, string> = {
  [AcademicRank.NONE]: "None",
  [AcademicRank.ASSOC_PROF]: "Associate Professor",
  [AcademicRank.PROF]: "Professor",
};

/**
 * The English labels for the degrees.
 *
 * The same role as {@link academicRankLabelsEn}.
 */
export const academicDegreeLabelsEn: Record<AcademicDegree, string> = {
  [AcademicDegree.NONE]: "None",
  [AcademicDegree.BACHELOR]: "Bachelor's Degree",
  [AcademicDegree.MASTER]: "Master's Degree",
  [AcademicDegree.PHD]: "PhD",
  [AcademicDegree.DSC]: "Doctor of Science",
};

/**
 * Whether a value is a rank the platform knows.
 *
 * A value read from the database is not trusted to be one of the
 * codes — the column could hold anything a previous version wrote —
 * so a consumer that renders a rank checks first.
 */
export function isAcademicRank(value: unknown): value is AcademicRank {
  return (
    typeof value === "string" &&
    (academicRankValues as readonly string[]).includes(value)
  );
}

/**
 * Whether a value is a degree the platform knows.
 */
export function isAcademicDegree(value: unknown): value is AcademicDegree {
  return (
    typeof value === "string" &&
    (academicDegreeValues as readonly string[]).includes(value)
  );
}
