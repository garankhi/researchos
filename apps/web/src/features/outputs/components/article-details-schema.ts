import { z } from 'zod';
import type { OnPlatformOutputType } from '@/utils/on-platform-output-type';

/**
 * The answers the peer-review question can take.
 *
 * "Unspecified" is the third answer, not a blank one: a researcher who
 * does not know — or does not care — has still answered the question.
 */
export const peerReviewChoices = ['yes', 'no', 'unspecified'] as const;

export type PeerReviewChoice = (typeof peerReviewChoices)[number];

/**
 * The limits and the codes of the detail fields.
 *
 * The code is the message the field shows when the value breaks the
 * limit: the catalog resolves it, so the researcher reads a sentence
 * rather than an identifier, and the frontend agrees with the backend
 * because both use the same code.
 */
export const detailFieldLimits = {
  abstract: { limit: 20000, error: 'abstract_too_long' },
  journal: { limit: 255, error: 'venue_too_long' },
  volume: { limit: 50, error: 'article_volume_invalid' },
  issue: { limit: 50, error: 'article_issue_invalid' },
  pages: { limit: 100, error: 'article_pages_invalid' },
  repositoryUrl: { limit: 2000, error: 'external_url_too_long' },
} as const;

const abstractSchema = z
  .string()
  .trim()
  .max(detailFieldLimits.abstract.limit, detailFieldLimits.abstract.error);

const journalSchema = z
  .string()
  .trim()
  .max(detailFieldLimits.journal.limit, detailFieldLimits.journal.error);

const volumeSchema = z
  .string()
  .trim()
  .max(detailFieldLimits.volume.limit, detailFieldLimits.volume.error);

const issueSchema = z
  .string()
  .trim()
  .max(detailFieldLimits.issue.limit, detailFieldLimits.issue.error);

const pagesSchema = z
  .string()
  .trim()
  .max(detailFieldLimits.pages.limit, detailFieldLimits.pages.error);

/**
 * The repository a piece of software lives in.
 *
 * The code is the backend's own (`external_url_invalid`), so the two
 * sides agree on what a valid repository URL is. An empty value is
 * allowed: the field is optional, and an empty string is how an
 * untouched field says "not given".
 */
const repositoryUrlSchema = z
  .string()
  .trim()
  .max(
    detailFieldLimits.repositoryUrl.limit,
    detailFieldLimits.repositoryUrl.error,
  )
  .refine(
    (value) => value === '' || z.url().safeParse(value).success,
    'external_url_invalid',
  );

/**
 * The details of an Article.
 *
 * This is the full set — the journal, the volume, the topics — and it
 * is what the edit dialog validates. The creation screen validates a
 * narrower set, because a Dataset has no journal; see
 * `articleDetailsSchemaFor`.
 */
export const articleDetailsSchema = z.object({
  abstract: abstractSchema,
  journal: journalSchema,
  volume: volumeSchema,
  issue: issueSchema,
  pages: pagesSchema,
  peerReviewed: z.enum(peerReviewChoices),
  topicIds: z.array(z.string()),
  /*
   * The findings the work reports.
   *
   * The edit dialog edits the whole set, so the list is the value and not
   * an addition to it. It is optional here because the creation step of
   * an Article starts with no finding named, and an absent list is that
   * state.
   */
  sourceRecordIds: z.array(z.string()).optional(),
});

export type ArticleDetailsValues = z.infer<typeof articleDetailsSchema>;

/**
 * The details of a work, whichever kind it is.
 *
 * Every field is optional because the set of fields depends on the kind
 * of the work: an Article carries a journal and a peer-review answer,
 * a Dataset carries neither. The fields a kind does not have are simply
 * absent.
 */
export type OutputDetailsValues = {
  abstract: string;
  journal?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  peerReviewed?: PeerReviewChoice;
  topicIds?: string[];
  linkedArticleId?: string;
  sourceRecordIds?: string[];
  repositoryUrl?: string;
};

/**
 * The kinds of work that may name the article they belong to.
 *
 * A Dataset, a Software or a Report accompanies an article — the
 * artifact behind it, or the data shipped with it. An Article is the
 * article itself and a Patent stands on its own, so neither may name
 * one; the backend refuses the field for them.
 */
export const LINKED_ARTICLE_OUTPUT_TYPES = [
  'DATASET',
  'SOFTWARE',
  'REPORT',
] as const;

/**
 * Whether a kind of work may name the article it belongs to.
 */
export function canLinkArticle(outputType: OnPlatformOutputType): boolean {
  return (LINKED_ARTICLE_OUTPUT_TYPES as readonly string[]).includes(
    outputType,
  );
}

/**
 * The validation schema of the details step, for one kind of work.
 *
 * The schema is built per kind because the fields are: the journal,
 * the volume, the issue, the pages, the peer-review answer and the
 * topics belong to an Article, the linked article belongs to a Dataset,
 * a Software or a Report, and the repository URL belongs to a Software.
 *
 * A field a kind does not have is not in its schema at all, so the
 * value never reaches the request body — the payload builder below
 * applies the same rule when it assembles the submission.
 */
export function articleDetailsSchemaFor(
  outputType: OnPlatformOutputType,
): z.ZodType<OutputDetailsValues, OutputDetailsValues> {
  if (outputType === 'ARTICLE') {
    return articleDetailsSchema as unknown as z.ZodType<
      OutputDetailsValues,
      OutputDetailsValues
    >;
  }

  const shape: Record<string, z.ZodType> = { abstract: abstractSchema };

  if (canLinkArticle(outputType)) {
    shape.linkedArticleId = z.string().trim().optional();
  }

  /*
   * The findings a work reports are named for every kind of work: a
   * paper usually rests on several results whatever it is, and a dataset
   * may report the finding it was collected for.
   */
  shape.sourceRecordIds = z.array(z.string().trim()).optional();

  if (outputType === 'SOFTWARE') {
    shape.repositoryUrl = repositoryUrlSchema.optional();
  }

  return z.object(shape) as unknown as z.ZodType<
    OutputDetailsValues,
    OutputDetailsValues
  >;
}

/**
 * The details a work of one kind carries on the create request.
 *
 * The field names are the API's own, so the payload can be spread into
 * the create request as it is.
 */
export type OutputDetailsPayload = {
  abstract?: string;
  journal?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  peerReviewed?: boolean;
  topicIds?: string[];
  linkedArticleId?: string;
  sourceRecordIds?: string[];
  repositoryUrl?: string;
};

/**
 * The details of one kind of work, as the create request carries them.
 *
 * Only the fields the kind has are submitted: a Dataset carries no
 * journal, no volume, no peer-review answer and no topics, so the
 * request body must not mention them at all. A field that is absent
 * from the body is a field the backend stores as "not given" — a
 * journal that is sent as an empty string is a journal the researcher
 * chose to leave blank, and the two are not the same thing.
 */
export function buildOutputDetailsPayload(
  outputType: OnPlatformOutputType,
  values: OutputDetailsValues,
): OutputDetailsPayload {
  const payload: OutputDetailsPayload = {};

  const abstract = values.abstract?.trim();
  if (abstract) payload.abstract = abstract;

  if (outputType === 'ARTICLE') {
    const journal = values.journal?.trim();
    const volume = values.volume?.trim();
    const issue = values.issue?.trim();
    const pages = values.pages?.trim();
    if (journal) payload.journal = journal;
    if (volume) payload.volume = volume;
    if (issue) payload.issue = issue;
    if (pages) payload.pages = pages;
    if (values.peerReviewed && values.peerReviewed !== 'unspecified') {
      payload.peerReviewed = values.peerReviewed === 'yes';
    }
    if (values.topicIds && values.topicIds.length > 0) {
      payload.topicIds = values.topicIds;
    }
  }

  if (canLinkArticle(outputType)) {
    const linkedArticleId = values.linkedArticleId?.trim();
    if (linkedArticleId) payload.linkedArticleId = linkedArticleId;
  }

  /*
   * The findings the work reports.
   *
   * The list is the whole set, not an addition: the request states which
   * findings the work reports, and the backend replaces the links with
   * them. An empty selection is not sent at all, so a submission that
   * names no finding keeps the metadata-only fingerprint.
   */
  const sourceRecordIds = (values.sourceRecordIds ?? [])
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
  if (sourceRecordIds.length > 0) {
    /*
     * The list is sorted, so the same set of findings in a different order
     * is the same submission — the idempotency key is derived from the
     * payload, and a reordered list would otherwise be a second
     * submission of the same work.
     */
    payload.sourceRecordIds = [...new Set(sourceRecordIds)].sort();
  }

  if (outputType === 'SOFTWARE') {
    const repositoryUrl = values.repositoryUrl?.trim();
    if (repositoryUrl) payload.repositoryUrl = repositoryUrl;
  }

  return payload;
}
