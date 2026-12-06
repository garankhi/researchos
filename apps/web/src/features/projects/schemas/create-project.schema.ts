import { z } from 'zod';
import {
  PROJECT_MEMBER_ROLES,
  PROJECT_MEMBERSHIP_ROLES,
  PROJECT_TYPES,
} from '../types';

/**
 * The shape of a UUID.
 *
 * The ids the creator types are checked here rather than on the server,
 * so a mistyped id is reported next to the input instead of failing a
 * request the creator cannot act on.
 */
const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** A date the API accepts: `YYYY-MM-DD`. */
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The project's own information.
 *
 * The validation messages are **codes**, not sentences, so they resolve
 * through the message catalog and read in the reader's own language.
 *
 * The constraints mirror the API's own: the title is required and at
 * most 500 characters, the code is optional and at most 100, the
 * funding source is at most 255.
 */
export const createProjectInfoSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'project_title_required')
      .max(500, 'project_title_too_long'),
    code: z.string().trim().max(100, 'project_code_too_long'),
    /*
     * The kind of project. It is a choice, not a default: the API
     * refuses the creation without one, and a project that guesses its
     * own kind is a project the creator has to edit afterwards.
     */
    projectType: z
      .string()
      .trim()
      .min(1, 'project_type_invalid')
      .refine(
        (value) => (PROJECT_TYPES as readonly string[]).includes(value),
        'project_type_invalid',
      ),
    /*
     * The group is optional — a standalone project is legal — so the
     * empty string is the "no group" answer rather than a missing
     * value.
     */
    groupId: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || UUID_PATTERN.test(value),
        'project_group_id_invalid',
      ),
    /*
     * A direction belongs to a group, so it is only meaningful once a
     * group is picked. The form keeps it empty until then.
     */
    directionId: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || UUID_PATTERN.test(value),
        'project_direction_id_invalid',
      ),
    fundingSource: z
      .string()
      .trim()
      .max(255, 'project_funding_source_too_long'),
    /*
     * The description is optional free text — the API accepts a project
     * without one, and refuses one longer than 2,000 characters.
     *
     * It defaults to the empty string so an absent description and an
     * empty one are the same answer: a project with no description.
     */
    description: z
      .string()
      .trim()
      .max(2000, 'project_description_too_long')
      .default(''),
    /*
     * The budget is typed as text and converted at the submit, because
     * an empty budget and a budget of zero are different answers and a
     * number field cannot tell them apart.
     */
    budgetAmount: z
      .string()
      .trim()
      .refine((value) => {
        if (value === '') return true;
        const amount = Number(value);
        return Number.isFinite(amount) && amount >= 0;
      }, 'project_budget_amount_invalid'),
    startDate: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || DATE_PATTERN.test(value),
        'project_start_date_invalid',
      ),
    endDate: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || DATE_PATTERN.test(value),
        'project_end_date_invalid',
      ),
  })
  /*
   * The project's last day cannot be before its first day. The API
   * refuses such a project, so the form says so next to the field.
   */
  .superRefine((values, ctx) => {
    if (!values.startDate || !values.endDate) return;
    if (values.endDate < values.startDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'project_end_date_invalid',
      });
    }
  });

export type CreateProjectInfoInput = z.input<typeof createProjectInfoSchema>;
export type CreateProjectInfoOutput = z.output<typeof createProjectInfoSchema>;

/**
 * One member.
 *
 * The researcher is identified by their id, and the id has to be a
 * UUID — the API rejects anything else, and the creator would rather
 * learn it here than from a failed request.
 *
 * The authority is not chosen here. The creator becomes the project's
 * lead by creating it, so the members they add are ordinary members.
 */
export const createProjectMemberSchema = z.object({
  userId: z.string().trim().min(1, 'id_uuid').uuid('project_member_id_invalid'),
  role: z.enum(PROJECT_MEMBER_ROLES, {
    error: 'project_member_role_invalid',
  }),
  membershipRole: z
    .enum(PROJECT_MEMBERSHIP_ROLES, {
      error: 'project_member_role_invalid',
    })
    .optional()
    .default('MEMBER'),
});

export type CreateProjectMemberInput = z.input<
  typeof createProjectMemberSchema
>;
export type CreateProjectMemberOutput = z.output<
  typeof createProjectMemberSchema
>;
