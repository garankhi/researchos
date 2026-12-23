/**
 * The domain error codes, grouped by the module that owns them.
 *
 * A **domain code** names a specific failure that the generic status
 * cannot describe: `opportunity_not_found` says more than `not_found`.
 * A module raises one when it knows better than the status does, using
 * `CodedHttpException` on the API side.
 *
 * ## Why the registry lives here
 *
 * The catalog check needs the list of codes the backend can emit, and the
 * backend needs the codes themselves. Keeping them in one package means
 * both sides read one source of truth, so the list cannot drift and
 * neither package has to reach into the other's folder.
 *
 * The frontend's `errors.codes.domain.*` catalog tier is checked against
 * this registry, so a code that is registered but has no catalog entry —
 * in either locale — fails the web app's test run instead of degrading
 * silently into a wrong-but-plausible message at runtime.
 *
 * ## Adding a code
 *
 * Three places change together, in the same commit:
 *
 * 1. This registry — the module's entry gains the code.
 * 2. `apps/web/src/messages/en.json` — under `errors.codes.domain`.
 * 3. `apps/web/src/messages/vi.json` — under `errors.codes.domain`.
 *
 * The API then raises the code by reading it off the registry, so the
 * constant that goes on the wire and the constant the catalog is checked
 * against are the same value.
 *
 * ```ts
 * export const domainErrorCodes = {
 *   opportunities: {
 *     notFound: 'opportunity_not_found',
 *   },
 * } as const satisfies DomainCodeMap;
 * ```
 *
 * Reading the code off the registry also makes the compiler help: the
 * code is typed as the registry's literal union, so a module that raises
 * a code it never registered does not compile.
 */

/**
 * The shape of the registry.
 *
 * The outer key is the module — the API's module folder — and the inner
 * key is a short name for the failure. The value is the code that goes
 * on the wire.
 */
export type DomainCodeMap = Record<string, Record<string, string>>;

/**
 * The domain codes, grouped by the module that owns them.
 *
 * This is the registry the frontend's catalog check reads, so it must
 * list every code the backend can emit as a domain code.
 *
 * `as const` is what keeps each code a literal type rather than `string`.
 * Without it, `DomainErrorCode` would widen to `string` and an
 * unregistered code would compile — which is the one thing this registry
 * exists to prevent.
 */
export const domainErrorCodes = {
  follows: {
    selfFollow: 'follow_self',
    targetTypeUnsupported: 'follow_target_type_unsupported',
    targetNotFound: 'follow_target_not_found',
    alreadyFollowing: 'already_following',
  },
  groups: {
    groupNotFound: 'group_not_found',
    groupCodeAlreadyExists: 'group_code_already_exists',
    groupLeaderIneligible: 'group_leader_ineligible',
    accessDenied: 'group_access_denied',
    memberNotFound: 'group_member_not_found',
    memberAlreadyExists: 'group_member_already_exists',
    leadRemovalDenied: 'group_lead_removal_denied',
    outputLinkNotFound: 'group_output_link_not_found',
    outputLinkExists: 'group_output_link_already_exists',
    outputLinkConflict: 'group_output_link_conflict',
    outputLinkInvalid: 'group_output_link_invalid',
    outputNotShared: 'group_output_not_shared',
  },
  identity: {
    invalidCredentials: 'invalid_credentials',
    accountInactive: 'account_inactive',
    mustChangePassword: 'must_change_password',
    passwordUnchanged: 'password_unchanged',
    researcherRequired: 'researcher_required',
    userNotFound: 'user_not_found',
    userAlreadyExists: 'user_already_exists',
    emailAlreadyRegistered: 'email_already_registered',
    cannotGrantSelfRole: 'cannot_grant_self_role',
    cannotRemoveLastAdmin: 'cannot_remove_last_admin',
    invalidRoleRevocation: 'invalid_role_revocation',
    roleAlreadyGranted: 'role_already_granted',
    roleNotGranted: 'role_not_granted',
  },
  opportunities: {
    notFound: 'opportunity_not_found',
    accessDenied: 'opportunity_access_denied',
    invalidState: 'opportunity_invalid_state',
    idempotencyKeyInvalid: 'opportunity_idempotency_key_invalid',
    idempotencyKeyConflict: 'opportunity_idempotency_key_conflict',
  },
  applications: {
    notFound: 'application_not_found',
    accessDenied: 'application_access_denied',
    alreadyAnswered: 'application_already_answered',
    alreadyWithdrawn: 'application_already_withdrawn',
    invalidState: 'application_invalid_state',
    capacityReached: 'application_capacity_reached',
    noteRequired: 'application_note_required',
    noteTooLong: 'application_note_too_long',
  },
  projects: {
    projectNotFound: 'project_not_found',
    projectAccessDenied: 'project_access_denied',
    projectCodeAlreadyExists: 'project_code_already_exists',
    projectGroupInvalid: 'project_group_invalid',
    projectLeadOnly: 'project_lead_only',
    projectLeadRemovalDenied: 'project_lead_removal_denied',
    projectArchived: 'project_archived',
    projectMemberNotFound: 'project_member_not_found',
    projectMemberAlreadyExists: 'project_member_already_exists',
    projectMemberInvalid: 'project_member_invalid',
    projectMilestoneNotFound: 'project_milestone_not_found',
    projectMilestoneNotManageable: 'project_milestone_not_manageable',
    projectMilestoneStageInvalid: 'project_milestone_stage_invalid',
  },
  records: {
    recordNotFound: 'record_not_found',
    recordAccessDenied: 'record_access_denied',
    recordNotOwner: 'record_not_owner',
    recordInvalidState: 'record_invalid_state',
    recordClaimRequired: 'record_claim_required',
    recordMethodologyRequired: 'record_methodology_required',
    recordEvidenceRequired: 'record_evidence_required',
    recordVisibilityInvalid: 'record_visibility_invalid',
    recordContainerInvalid: 'record_container_invalid',
    recordLineageNotFound: 'record_lineage_not_found',
    recordLineageSelfLink: 'record_lineage_self_link',
    recordFileVisibilityTooBroad: 'record_file_visibility_too_broad',
    recordUploadNotFound: 'record_upload_not_found',
    recordUploadExpired: 'record_upload_expired',
    recordUploadNotVerified: 'record_upload_not_verified',
    recordUploadConsumed: 'record_upload_consumed',
    recordFileNotFound: 'record_file_not_found',
    recordValidationNotFound: 'record_validation_not_found',
    recordValidationTypeInvalid: 'record_validation_type_invalid',
    recordValidationEvidenceInvalid: 'record_validation_evidence_invalid',
    recordValidationEvidenceTooLong: 'record_validation_evidence_too_long',
    recordValidationNoteInvalid: 'record_validation_note_invalid',
    recordValidationNoteTooLong: 'record_validation_note_too_long',
    recordValidationEvidenceRequired: 'record_validation_evidence_required',
    recordValidationNotPermitted: 'record_validation_not_permitted',
    recordValidationDuplicate: 'record_validation_duplicate',
  },
  outputs: {
    outputNotFound: 'output_not_found',
    outputAccessDenied: 'output_access_denied',
    outputNotOwner: 'output_not_owner',
    outputNotPublishable: 'output_not_publishable',
    outputAlreadyPublished: 'output_already_published',
    outputNotArchived: 'output_not_archived',
    outputRevisionLocked: 'output_revision_locked',
    outputRevisionNotFound: 'output_revision_not_found',
    outputVisibilityInvalid: 'output_visibility_invalid',
    outputScopeInvalid: 'output_scope_invalid',
    outputAccessGroupInvalid: 'output_access_group_invalid',
    outputIdempotencyKeyInvalid: 'output_idempotency_key_invalid',
    outputIdempotencyKeyConflict: 'output_idempotency_key_conflict',
    outputDoiConflict: 'output_doi_conflict',
    outputAuthorInvalid: 'output_author_invalid',
    outputAuthorClaimed: 'output_author_claimed',
    outputTopicInvalid: 'output_topic_invalid',
    outputLinkNotFound: 'output_link_not_found',
    outputLinkExists: 'output_link_already_exists',
    outputLinkSelfLink: 'output_link_self_link',
    outputLinkInvalid: 'output_link_invalid',
    outputLinkAccessDenied: 'output_link_access_denied',
    outputSourceRecordInvalid: 'output_source_record_invalid',
    outputLinkedArticleNotFound: 'output_linked_article_not_found',
    outputLinkedArticleInvalid: 'output_linked_article_invalid',
    outputLinkedArticleAccessDenied: 'output_linked_article_access_denied',
    outputRecordLinkNotFound: 'output_record_link_not_found',
    outputRecordLinkExists: 'output_record_link_exists',
    outputFigureNotFound: 'output_figure_not_found',
    outputFigureLimitReached: 'output_figure_limit_reached',
    outputFigureInvalidImage: 'output_figure_invalid_image',
  },
  storage: {
    fileNotFound: 'output_file_not_found',
    fileAccessDenied: 'output_file_access_denied',
    fileConflict: 'output_file_conflict',
    uploadIntentInvalid: 'output_upload_intent_invalid',
    articlePdfUploadNotFound: 'article_pdf_upload_not_found',
    articlePdfUploadExpired: 'article_pdf_upload_expired',
    articlePdfUploadNotVerified: 'article_pdf_upload_not_verified',
    articlePdfUploadConsumed: 'article_pdf_upload_consumed',
    articlePdfMetadataUnsupported: 'article_pdf_metadata_unsupported',
    articlePdfMetadataCorrupt: 'article_pdf_metadata_corrupt',
    articlePdfMetadataEncrypted: 'article_pdf_metadata_encrypted',
    articlePdfMetadataTimeout: 'article_pdf_metadata_timeout',
    articlePdfMetadataUnavailable: 'article_pdf_metadata_unavailable',
  },
  fileAccess: {
    requestNotFound: 'file_access_request_not_found',
    grantNotFound: 'file_access_grant_not_found',
    notRequestable: 'file_access_not_requestable',
    selfRequest: 'file_access_self_request',
    alreadyGranted: 'file_access_already_granted',
    requestNotPending: 'file_access_request_not_pending',
    decisionDenied: 'file_access_decision_denied',
    requesterIneligible: 'file_access_requester_ineligible',
    requestLimited: 'file_access_request_limited',
  },
  profiles: {
    profileNotFound: 'profile_not_found',
    profileAccessDenied: 'profile_access_denied',
    onboardingRequiresInterest: 'onboarding_requires_interest',
    orcidAlreadyClaimed: 'orcid_already_claimed',
    onboardingAffiliationYearsInvalid: 'onboarding_affiliation_years_invalid',
    majorNotFound: 'profile_major_not_found',
    avatarNotFound: 'profile_avatar_not_found',
    avatarInvalidType: 'profile_avatar_invalid_type',
    avatarSizeExceeded: 'profile_avatar_size_exceeded',
    affiliationNotFound: 'profile_affiliation_not_found',
    affiliationEndBeforeStart: 'profile_affiliation_end_before_start',
    affiliationCurrentNeedsEnd: 'profile_affiliation_current_needs_end',
    affiliationDepartmentInvalid: 'profile_affiliation_department_invalid',
    affiliationPositionInvalid: 'profile_affiliation_position_invalid',
    affiliationInstitutionInvalid: 'profile_affiliation_institution_invalid',
  },
  reference: {
    institutionNotFound: 'reference_institution_not_found',
    departmentNotFound: 'reference_department_not_found',
    positionNotFound: 'reference_position_not_found',
  },
  interests: {
    topicNotFound: 'interest_topic_not_found',
    topicInactive: 'interest_topic_inactive',
    interestsRequired: 'interests_required',
  },
  provenance: {
    fieldLocked: 'provenance_field_locked',
    humanSourceNotAllowed: 'provenance_human_source_not_allowed',
    unkCannotVerify: 'provenance_unk_cannot_verify',
    autoVerifyNotAllowed: 'provenance_auto_verify_not_allowed',
  },
  openalex: {
    authorNotFound: 'openalex_author_not_found',
    workNotFound: 'openalex_work_not_found',
    serviceUnavailable: 'openalex_unavailable',
    decisionDenied: 'openalex_decision_denied',
    authorConflict: 'openalex_author_conflict',
  },
  taxonomy: {
    fieldNotFound: 'field_not_found',
    topicNotFound: 'topic_not_found',
  },
  chat: {
    conversationNotFound: 'chat_conversation_not_found',
    conversationAccessDenied: 'chat_conversation_access_denied',
    conversationArchived: 'chat_conversation_archived',
    directParticipantInvalid: 'chat_direct_participant_invalid',
    participantNotFound: 'chat_participant_not_found',
    participantAlreadyExists: 'chat_participant_already_exists',
    ownerRequired: 'chat_owner_required',
    cannotRemoveLastOwner: 'chat_cannot_remove_last_owner',
    messageNotFound: 'chat_message_not_found',
    messageEmpty: 'chat_message_empty',
    messageDeleted: 'chat_message_deleted',
    messageEditDenied: 'chat_message_edit_denied',
    messageDeleteDenied: 'chat_message_delete_denied',
    mentionInvalidTarget: 'chat_mention_invalid_target',
    mentionAllDenied: 'chat_mention_all_denied',
    reactionInvalid: 'chat_reaction_invalid',
    attachmentNotFound: 'chat_attachment_not_found',
    attachmentInvalidType: 'chat_attachment_invalid_type',
    attachmentSizeExceeded: 'chat_attachment_size_exceeded',
    attachmentLimitExceeded: 'chat_attachment_limit_exceeded',
    attachmentAlreadyLinked: 'chat_attachment_already_linked',
  },
} as const satisfies DomainCodeMap;

/**
 * The code values the registry holds, as a literal union.
 *
 * This is what makes an unregistered code a **compile error** rather than
 * a runtime surprise: `CodedHttpException` accepts only these values, so
 * a module cannot raise a code the registry does not list.
 *
 * The conditional distributes over the registry's modules, and each
 * module's codes are read as literals rather than widened to `string`.
 * While the registry is empty the union is `never`, so a domain code
 * cannot be raised at all — which is correct, because there is none.
 */
export type DomainErrorCode =
  (typeof domainErrorCodes)[keyof typeof domainErrorCodes] extends infer M
    ? M extends Record<string, infer C>
      ? C extends string
        ? C
        : never
      : never
    : never;

/**
 * Every registered domain code, flattened.
 *
 * This is the list the frontend's catalog check compares against: every
 * code in here needs an entry under `errors.codes.domain` in **both**
 * locales.
 */
export const domainErrorCodeList: string[] = Object.values(domainErrorCodes).flatMap(
  (codes) => Object.values(codes),
);

/**
 * True when the code is a registered domain code.
 *
 * The frontend's catalog check uses this to spot a code that sits in the
 * catalog but was never registered — usually a leftover from a renamed
 * code, or a code added to the catalog without adding it here.
 */
export function isDomainErrorCode(code: string): boolean {
  return domainErrorCodeList.includes(code);
}
