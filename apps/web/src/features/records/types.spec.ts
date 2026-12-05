import { describe, expect, it } from 'vitest';
import type { RecordResponseDto } from '@/lib/api/models/recordResponseDto';
import {
  mapRecord,
  mapRecordFile,
  mapRecordLineageEdge,
  mapRecordWork,
} from './types';

/**
 * A record as the API sends it.
 *
 * The generated nullable string fields are typed as
 * `{ [key: string]: unknown } | null` — the spec's shape for a
 * nullable free-text field — so a literal string does not fit the
 * generated type even though it is what the wire carries. The helper
 * therefore takes plain values and casts once.
 */
function record(overrides: Record<string, unknown> = {}): RecordResponseDto {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'A finding',
    ownerId: '22222222-2222-4222-8222-222222222222',
    problemStatement: null,
    researchQuestions: [],
    claim: null,
    evidence: null,
    methodology: null,
    finding: null,
    evidenceOfAiUse: false,
    aiTaskDescription: null,
    aiContributionSummary: null,
    humanDecisionPoints: null,
    recordStatus: 'DRAFT',
    visibility: 'PRIVATE',
    published: false,
    groupId: null,
    projectId: null,
    topicId: null,
    isOwner: false,
    files: [],
    createdAt: '2026-11-21T09:00:00.000Z',
    updatedAt: '2026-11-21T09:00:00.000Z',
    ...overrides,
  } as unknown as RecordResponseDto;
}

describe('mapRecord', () => {
  it('keeps the fields the detail screen shows', () => {
    const mapped = mapRecord(
      record({
        problemStatement: 'The problem',
        researchQuestions: ['Does it?'],
        claim: 'The claim',
        evidence: 'The evidence',
        methodology: 'The method',
        finding: 'The finding',
        isOwner: true,
      }),
    );

    expect(mapped.title).toBe('A finding');
    expect(mapped.problemStatement).toBe('The problem');
    expect(mapped.researchQuestions).toEqual(['Does it?']);
    expect(mapped.claim).toBe('The claim');
    expect(mapped.evidence).toBe('The evidence');
    expect(mapped.methodology).toBe('The method');
    expect(mapped.finding).toBe('The finding');
    expect(mapped.isOwner).toBe(true);
    expect(mapped.recordStatus).toBe('DRAFT');
    expect(mapped.visibility).toBe('PRIVATE');
  });

  it('turns an absent value into null rather than undefined', () => {
    const mapped = mapRecord(record({ problemStatement: undefined }));

    expect(mapped.problemStatement).toBeNull();
    expect(mapped.claim).toBeNull();
    expect(mapped.groupId).toBeNull();
  });

  it('copies the research questions instead of sharing the array', () => {
    const dto = record({ researchQuestions: ['Does it?'] });
    const mapped = mapRecord(dto);

    mapped.researchQuestions.push('And this?');

    expect(dto.researchQuestions).toEqual(['Does it?']);
  });

  it('reads the AI flag as a boolean', () => {
    expect(mapRecord(record({ evidenceOfAiUse: true })).evidenceOfAiUse).toBe(
      true,
    );
    expect(mapRecord(record({ evidenceOfAiUse: false })).evidenceOfAiUse).toBe(
      false,
    );
  });
});

describe('mapRecordFile', () => {
  it('keeps the file the attachment list shows', () => {
    const mapped = mapRecordFile({
      id: 'file-1',
      fileName: 'notes.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048,
      visibility: 'PRIVATE',
      uploadedAt: '2026-11-21T09:00:00.000Z',
    } as never);

    expect(mapped.fileName).toBe('notes.pdf');
    expect(mapped.sizeBytes).toBe(2048);
    expect(mapped.visibility).toBe('PRIVATE');
  });
});

describe('mapRecordWork', () => {
  it('reads a work the record reports', () => {
    const mapped = mapRecordWork({
      id: 'work-1',
      title: 'A paper',
      doi: '10.1234/example',
      outputType: 'ARTICLE',
      sharingStatus: 'SHARED',
      importState: 'NONE',
      ownerId: 'owner-1',
      createdAt: '2026-11-21T09:00:00.000Z',
    } as never);

    expect(mapped.title).toBe('A paper');
    expect(mapped.doi).toBe('10.1234/example');
    expect(mapped.outputType).toBe('ARTICLE');
  });
});

describe('mapRecordLineageEdge', () => {
  it('reads an edge of the lineage', () => {
    const mapped = mapRecordLineageEdge({
      id: 'edge-1',
      successorRecordId: 'record-2',
      predecessorRecordId: null,
      inheritanceType: 'EXTENDS',
      rblOriginFlag: false,
      direction: 'OUTBOUND',
      createdAt: '2026-11-21T09:00:00.000Z',
    } as never);

    expect(mapped.successorRecordId).toBe('record-2');
    expect(mapped.predecessorRecordId).toBeNull();
    expect(mapped.direction).toBe('OUTBOUND');
  });
});
