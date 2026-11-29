import { z } from 'zod';

/**
 * The group's information.
 *
 * The validation messages are **codes**, not sentences, so they resolve
 * through the message catalog and read in the reader's own language.
 *
 * The constraints mirror the API's own: the code is required and at
 * most 50 characters, the name is required and at most 255. The
 * description is free — the API accepts it as an empty string.
 */
export const createGroupInfoSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'group_code_required')
    .max(50, 'group_code_too_long'),
  name: z
    .string()
    .trim()
    .min(1, 'group_name_required')
    .max(255, 'group_name_too_long'),
  description: z.string().trim().max(10000, 'group_description_too_long'),
});

export type CreateGroupInfoInput = z.input<typeof createGroupInfoSchema>;
export type CreateGroupInfoOutput = z.output<typeof createGroupInfoSchema>;

/**
 * One research direction.
 *
 * A direction points at one taxonomy topic, so the topic is optional —
 * a direction may be published without one.
 */
export const createGroupDirectionSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'group_direction_title_required')
    .max(255, 'group_direction_title_too_long'),
  description: z
    .string()
    .trim()
    .max(10000, 'group_direction_description_too_long'),
  topicId: z.string().trim().uuid('group_direction_topic_invalid').nullable(),
});

export type CreateGroupDirectionInput = z.input<
  typeof createGroupDirectionSchema
>;
export type CreateGroupDirectionOutput = z.output<
  typeof createGroupDirectionSchema
>;

/**
 * One member.
 *
 * The researcher is identified by their id, and the id has to be a
 * UUID — the API rejects anything else, and the creator would rather
 * learn it here than from a failed request.
 */
export const createGroupMemberSchema = z.object({
  userId: z
    .string()
    .trim()
    .min(1, 'group_member_id_required')
    .uuid('group_member_id_invalid'),
  role: z.enum(['MEMBER', 'GROUP_LEADER']),
});

export type CreateGroupMemberInput = z.input<typeof createGroupMemberSchema>;
export type CreateGroupMemberOutput = z.output<typeof createGroupMemberSchema>;
