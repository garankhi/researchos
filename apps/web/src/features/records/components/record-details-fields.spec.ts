import { describe, expect, it } from 'vitest';
import {
  emptyRecordDetails,
  recordDetailsSchema,
  toRecordPayload,
} from './record-details-fields';

describe('recordDetailsSchema', () => {
  it('requires a title', () => {
    const result = recordDetailsSchema.safeParse({
      ...emptyRecordDetails,
      title: '   ',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe('record_title_required');
    }
  });

  it('accepts a title alone — a record starts as a draft', () => {
    const result = recordDetailsSchema.safeParse({
      ...emptyRecordDetails,
      title: 'Attention degrades beyond 30k tokens',
    });
    expect(result.success).toBe(true);
  });

  it('refuses a title over the API limit', () => {
    const result = recordDetailsSchema.safeParse({
      ...emptyRecordDetails,
      title: 'x'.repeat(501),
    });
    expect(result.success).toBe(false);
  });

  it('refuses a claim over the API limit', () => {
    const result = recordDetailsSchema.safeParse({
      ...emptyRecordDetails,
      title: 'A finding',
      claim: 'x'.repeat(20_001),
    });
    expect(result.success).toBe(false);
  });

  it('refuses more research questions than the API accepts', () => {
    const result = recordDetailsSchema.safeParse({
      ...emptyRecordDetails,
      title: 'A finding',
      researchQuestions: Array.from({ length: 21 }, (_, index) => `Q${index}`),
    });
    expect(result.success).toBe(false);
  });

  it('refuses a research question over the API limit', () => {
    const result = recordDetailsSchema.safeParse({
      ...emptyRecordDetails,
      title: 'A finding',
      researchQuestions: ['x'.repeat(1_001)],
    });
    expect(result.success).toBe(false);
  });
});

describe('toRecordPayload', () => {
  it('keeps the title and the AI flag', () => {
    const payload = toRecordPayload({
      ...emptyRecordDetails,
      title: 'A finding',
    });
    expect(payload.title).toBe('A finding');
    expect(payload.evidenceOfAiUse).toBe(false);
  });

  it('drops the fields the researcher left empty', () => {
    const payload = toRecordPayload({
      ...emptyRecordDetails,
      title: 'A finding',
      problemStatement: '   ',
      researchQuestions: [],
    });
    expect(payload).not.toHaveProperty('problemStatement');
    expect(payload).not.toHaveProperty('researchQuestions');
    expect(payload).not.toHaveProperty('claim');
    expect(payload).not.toHaveProperty('methodology');
  });

  it('keeps the fields the researcher wrote', () => {
    const payload = toRecordPayload({
      ...emptyRecordDetails,
      title: 'A finding',
      claim: 'The claim',
      methodology: 'The method',
      researchQuestions: ['Does it?'],
      evidenceOfAiUse: true,
      aiTaskDescription: 'Summarised the logs',
    });
    expect(payload.claim).toBe('The claim');
    expect(payload.methodology).toBe('The method');
    expect(payload.researchQuestions).toEqual(['Does it?']);
    expect(payload.evidenceOfAiUse).toBe(true);
    expect(payload.aiTaskDescription).toBe('Summarised the logs');
  });

  it('drops the AI disclosure fields when the tick is not given', () => {
    const payload = toRecordPayload({
      ...emptyRecordDetails,
      title: 'A finding',
      aiTaskDescription: 'Summarised the logs',
      aiContributionSummary: 'The summary',
      humanDecisionPoints: 'I chose the method',
    });
    expect(payload).not.toHaveProperty('aiTaskDescription');
    expect(payload).not.toHaveProperty('aiContributionSummary');
    expect(payload).not.toHaveProperty('humanDecisionPoints');
  });
});
