import { z } from 'zod';
import { academicDegreeValues, academicRankValues } from '@researchos/academic';

export const availabilityStatusValues = [
  'OPEN_FOR_COLLABORATION',
  'SEEKING_GROUP',
  'MENTORING_ONLY',
  'LIMITED_AVAILABILITY',
  'NOT_AVAILABLE',
] as const;

/**
 * The academic rank, as the form holds it.
 *
 * The rank is a closed set — the state confers three of them, and
 * "none" is one of them. A select offers the codes, and the code is
 * what the API stores; the label is resolved per locale at display
 * time, so the stored value never carries a language with it.
 */
export const academicRankSchema = z.enum(academicRankValues);

/**
 * The academic degree, as the form holds it.
 *
 * The same reasoning as the rank: a closed set of codes, and the
 * labels belong to the interface rather than to the value.
 */
export const academicDegreeSchema = z.enum(academicDegreeValues);

export const profileFormSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(1, 'required')
    .max(255, 'max_length_exceeded'),
  departmentUnit: z
    .string()
    .trim()
    .min(1, 'required')
    .max(255, 'max_length_exceeded'),
  academicRank: academicRankSchema,
  academicDegree: academicDegreeSchema,
  /**
   * The ids of the research subfields the researcher specializes in.
   *
   * The set is replaced wholesale, so an empty array is a deliberate
   * answer — "no majors" — rather than "leave it alone". That is what
   * the API's `majorIds` expects.
   */
  majorIds: z.array(z.string().uuid()),
  bio: z
    .string()
    .trim()
    .max(2000, 'max_length_exceeded')
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null)),
  availabilityStatus: z.enum(availabilityStatusValues),
  googleScholarUrl: z
    .string()
    .trim()
    .max(2048, 'max_length_exceeded')
    .optional()
    .nullable()
    .refine(
      (val) => {
        if (!val || val.length === 0) return true;
        try {
          const url = new URL(val);
          return url.protocol === 'http:' || url.protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: 'invalid_url' },
    )
    .transform((val) => (val && val.length > 0 ? val : null)),
  scopusAuthorId: z
    .string()
    .trim()
    .max(255, 'max_length_exceeded')
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null)),
});

export type ProfileFormValues = z.input<typeof profileFormSchema>;
export type ProfileFormOutput = z.output<typeof profileFormSchema>;
