import { z } from 'zod';

/**
 * The months, as the form holds them.
 *
 * An empty field means the month is unknown, which is the normal state
 * of a stint OpenAlex prefilled.
 */
export const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

/**
 * The earliest year an affiliation may start.
 */
export const AFFILIATION_MIN_YEAR = 1000;

/**
 * The latest year an affiliation may end.
 */
export const AFFILIATION_MAX_YEAR = new Date().getFullYear() + 1;

/**
 * The values the affiliation form holds.
 *
 * The institution is a reference row, so it is picked from the list
 * rather than typed. The department and the position are picked from
 * their lists *or* typed, because the lists are not exhaustive.
 */
const affiliationBaseSchema = z.object({
  /**
   * The key the institution is stored under.
   *
   * It is the OpenAlex id when the stint came from OpenAlex, and the
   * ROR id when the researcher added the stint themselves.
   */
  institutionId: z.string().trim().max(255).nullable(),
  /** The display name of the institution. */
  name: z.string().trim().max(255).nullable(),
  /**
   * The internal id of the chosen institution.
   *
   * It is nullable because a prefilled stint may not have been
   * resolved against the reference table yet.
   */
  institutionRefId: z
    .string()
    .uuid({ message: 'affiliation_institution_invalid' })
    .nullable(),
  /** The ROR id of the chosen institution. */
  institutionRor: z.string().nullable(),
  /** The internal id of the chosen department, when one was picked. */
  departmentId: z
    .string()
    .uuid({ message: 'affiliation_department_invalid' })
    .nullable(),
  /** The department's name, when it was typed. */
  departmentName: z.string().trim().max(255).nullable(),
  /** The internal id of the chosen position, when one was picked. */
  positionId: z
    .string()
    .uuid({ message: 'affiliation_position_invalid' })
    .nullable(),
  /** The position's name, when it was typed. */
  positionName: z.string().trim().max(255).nullable(),
  /** The start month, as typed. Empty means unknown. */
  startMonth: z.string(),
  /** The start year, as typed. Empty means unknown. */
  yearStart: z.string(),
  /** The end month, as typed. Empty means still running. */
  endMonth: z.string().optional().default(''),
  /** The end year, as typed. Empty means still running. */
  yearEnd: z.string().optional().default(''),
  /** Whether the researcher is still there. */
  isCurrent: z.boolean(),
  /** What the researcher did there. */
  description: z.string().trim().max(500).nullable(),
});

/**
 * The rules of a stint that are the same wherever it is edited.
 */
const periodRules = <T extends z.ZodTypeAny>(schema: T) =>
  schema.superRefine((values: z.infer<T>, ctx) => {
    const period = values as {
      yearStart?: string;
      yearEnd?: string;
      isCurrent?: boolean;
    };

    const start = toYear(period.yearStart ?? '');
    const end = toYear(period.yearEnd ?? '');

    if (period.isCurrent && end !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['yearEnd'],
        message: 'affiliation_current_needs_end',
      });
    }

    if (start !== null && end !== null && end < start) {
      ctx.addIssue({
        code: 'custom',
        path: ['yearEnd'],
        message: 'affiliation_end_before_start',
      });
    }
  });

/**
 * The rules of a stint the researcher adds themselves.
 *
 * The institution is required here, because a stint the researcher
 * adds has no institution to fall back on.
 */
export const affiliationFormSchema = periodRules(
  affiliationBaseSchema,
).superRefine((values, ctx) => {
  if (!values.institutionRefId) {
    ctx.addIssue({
      code: 'custom',
      path: ['institutionRefId'],
      message: 'affiliation_institution_required',
    });
  }
});

/**
 * The rules of a stint the platform prefilled.
 *
 * The institution is not required to be *picked* here: a prefilled
 * stint already has one, and the researcher is correcting what
 * OpenAlex reported.
 */
export const prefilledAffiliationFormSchema = periodRules(
  affiliationBaseSchema,
).superRefine((values, ctx) => {
  const hasInstitution =
    Boolean(values.institutionRefId) ||
    (Boolean(values.institutionId) && Boolean(values.name));

  if (!hasInstitution) {
    ctx.addIssue({
      code: 'custom',
      path: ['institutionRefId'],
      message: 'affiliation_institution_required',
    });
  }
});

export type AffiliationFormValues = z.input<typeof affiliationFormSchema>;
export type PrefilledAffiliationFormValues = z.input<
  typeof prefilledAffiliationFormSchema
>;

/**
 * A year an input holds, as a number.
 *
 * An empty field means the year is unknown, and a year that is not a
 * number is unknown as well.
 */
export function toYear(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return parsed;
}

/**
 * A month an input holds, as a number.
 */
export function toMonth(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 12) {
    return null;
  }
  return parsed;
}

/**
 * The values the form starts from, read from a stored stint.
 *
 * The months and the years are strings here, because an input holds
 * text. They are accepted as numbers or as strings, because the stored
 * stint carries them as numbers.
 */
export function affiliationDefaults(
  affiliation?: {
    institutionId?: string | null;
    name?: string | null;
    institutionRefId?: string | null;
    institutionRor?: string | null;
    departmentId?: string | null;
    departmentName?: string | null;
    positionId?: string | null;
    positionName?: string | null;
    startMonth?: string | number | null;
    yearStart?: string | number | null;
    endMonth?: string | number | null;
    yearEnd?: string | number | null;
    isCurrent?: boolean;
    description?: string | null;
  } | null,
): AffiliationFormValues {
  return {
    institutionId: affiliation?.institutionId ?? null,
    name: affiliation?.name ?? null,
    institutionRefId: affiliation?.institutionRefId ?? null,
    institutionRor: affiliation?.institutionRor ?? null,
    departmentId: affiliation?.departmentId ?? null,
    departmentName: affiliation?.departmentName ?? null,
    positionId: affiliation?.positionId ?? null,
    positionName: affiliation?.positionName ?? null,
    startMonth: toInput(affiliation?.startMonth),
    yearStart: toInput(affiliation?.yearStart),
    endMonth: toInput(affiliation?.endMonth),
    yearEnd: toInput(affiliation?.yearEnd),
    isCurrent: affiliation?.isCurrent ?? false,
    description: affiliation?.description ?? '',
  };
}

/**
 * A month or a year, as an input holds it.
 */
function toInput(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }

  return String(value);
}
