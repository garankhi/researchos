import { describe, expect, it } from 'vitest';
import {
  articleDetailsSchemaFor,
  buildOutputDetailsPayload,
  canLinkArticle,
  type OutputDetailsValues,
} from './article-details-schema';

/**
 * The details step asks for different fields depending on the kind of
 * work, and the payload it builds has to match: a field the step did
 * not ask for must not reach the request body, because a field that is
 * sent empty is a field the backend stores as "not given" — and a
 * journal the researcher never saw a field for is not the same thing.
 */
describe('the details of each kind of work', () => {
  it('keeps the journal fields and the topics for an Article', () => {
    const payload = buildOutputDetailsPayload('ARTICLE', {
      abstract: 'A study of the Mekong Delta.',
      journal: 'Mekong Research',
      volume: '12',
      issue: '3',
      pages: '10–22',
      peerReviewed: 'yes',
      topicIds: ['topic-1'],
    });

    expect(payload).toEqual({
      abstract: 'A study of the Mekong Delta.',
      journal: 'Mekong Research',
      volume: '12',
      issue: '3',
      pages: '10–22',
      peerReviewed: true,
      topicIds: ['topic-1'],
    });
  });

  it('drops the journal fields and the topics for a Dataset', () => {
    const payload = buildOutputDetailsPayload('DATASET', {
      abstract: 'Water quality measurements.',
      journal: 'Mekong Research',
      volume: '12',
      issue: '3',
      pages: '10–22',
      peerReviewed: 'yes',
      topicIds: ['topic-1'],
      linkedArticleId: 'article-1',
    });

    expect(payload).toEqual({
      abstract: 'Water quality measurements.',
      linkedArticleId: 'article-1',
    });
  });

  it('drops the journal fields and the topics for a Report', () => {
    const payload = buildOutputDetailsPayload('REPORT', {
      abstract: 'A technical report.',
      journal: 'Mekong Research',
      peerReviewed: 'no',
      topicIds: ['topic-1'],
      linkedArticleId: 'article-1',
    });

    expect(payload).toEqual({
      abstract: 'A technical report.',
      linkedArticleId: 'article-1',
    });
  });

  it('carries the repository URL for a Software', () => {
    const payload = buildOutputDetailsPayload('SOFTWARE', {
      abstract: 'A tool for the Mekong Delta.',
      linkedArticleId: 'article-1',
      repositoryUrl: 'https://github.com/lab/mekong-tools',
    });

    expect(payload).toEqual({
      abstract: 'A tool for the Mekong Delta.',
      linkedArticleId: 'article-1',
      repositoryUrl: 'https://github.com/lab/mekong-tools',
    });
  });

  it('names no article for a Patent', () => {
    const payload = buildOutputDetailsPayload('PATENT', {
      abstract: 'A method for measuring turbidity.',
      linkedArticleId: 'article-1',
    });

    expect(payload).toEqual({
      abstract: 'A method for measuring turbidity.',
    });
  });

  it('leaves out an empty field rather than sending it empty', () => {
    const payload = buildOutputDetailsPayload('ARTICLE', {
      abstract: '   ',
      journal: '',
      peerReviewed: 'unspecified',
      topicIds: [],
    });

    expect(payload).toEqual({});
  });

  it('reports an unspecified peer-review answer as no answer at all', () => {
    const payload = buildOutputDetailsPayload('ARTICLE', {
      abstract: 'A study.',
      peerReviewed: 'unspecified',
    });

    expect(payload).not.toHaveProperty('peerReviewed');
  });
});

describe('the kinds that may name an article', () => {
  it('lets a Dataset, a Software and a Report name one', () => {
    expect(canLinkArticle('DATASET')).toBe(true);
    expect(canLinkArticle('SOFTWARE')).toBe(true);
    expect(canLinkArticle('REPORT')).toBe(true);
  });

  it('lets neither an Article nor a Patent name one', () => {
    expect(canLinkArticle('ARTICLE')).toBe(false);
    expect(canLinkArticle('PATENT')).toBe(false);
  });
});

describe('the validation schema of each kind of work', () => {
  it('accepts the journal fields of an Article', () => {
    const result = articleDetailsSchemaFor('ARTICLE').safeParse({
      abstract: 'A study.',
      journal: 'Mekong Research',
      volume: '',
      issue: '',
      pages: '',
      peerReviewed: 'unspecified',
      topicIds: [],
    });

    expect(result.success).toBe(true);
  });

  it('accepts a Dataset that carries no journal at all', () => {
    const result = articleDetailsSchemaFor('DATASET').safeParse({
      abstract: 'Water quality measurements.',
      linkedArticleId: 'article-1',
    });

    expect(result.success).toBe(true);
  });

  it('rejects a repository URL that is not a URL', () => {
    const result = articleDetailsSchemaFor('SOFTWARE').safeParse({
      abstract: 'A tool.',
      repositoryUrl: 'not-a-url',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe('external_url_invalid');
    }
  });

  it('accepts an empty repository URL', () => {
    const result = articleDetailsSchemaFor('SOFTWARE').safeParse({
      abstract: 'A tool.',
      repositoryUrl: '',
    });

    expect(result.success).toBe(true);
  });

  it('rejects a repository URL that is too long', () => {
    const result = articleDetailsSchemaFor('SOFTWARE').safeParse({
      abstract: 'A tool.',
      repositoryUrl: `https://example.com/${'a'.repeat(2000)}`,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe('external_url_too_long');
    }
  });

  it('strips a link from a Patent, because the field is not its own', () => {
    const values: OutputDetailsValues = {
      abstract: 'A technical report.',
      linkedArticleId: 'article-1',
    };

    const report = articleDetailsSchemaFor('REPORT').safeParse(values);
    expect(report.success).toBe(true);
    if (report.success) {
      expect(report.data.linkedArticleId).toBe('article-1');
    }

    // A Patent has no field for an article, so the value is dropped
    // rather than carried along into the request body.
    const patent = articleDetailsSchemaFor('PATENT').safeParse(values);
    expect(patent.success).toBe(true);
    if (patent.success) {
      expect(patent.data.linkedArticleId).toBeUndefined();
    }
  });
});
