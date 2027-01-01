import { describe, expect, it, vi } from 'vitest';
import { AssistantController } from './assistant.controller.js';
import {
  decodeSnapshot,
  EVIDENCE_PREFIX,
  fingerprint,
} from './assistant-evidence.js';
import { passageHash, passagesDigest } from './assistant-pdf.js';

const paper = {
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'OUTPUT' as const,
  title: 'Field study',
  excerpt: 'Public abstract',
  revision: 'v1',
};
const passage = {
  ...paper,
  fileId: 'file',
  extraction: 'v1',
  page: 3,
  chunk: 1,
  partial: false,
  ocr: false,
  text: 'Private findings',
};
const changed = { answer: '', sources: [], notice: 'changed' };

it.each([
  ['reading', 'metadata', 1, true],
  ['reading', 'pdf', 1, true],
  ['analyzing', undefined, 1, true],
  ['analyzing', undefined, 0, true],
  ['reading', 'pdf', 0, false],
  ['reading', 'metadata', 0, false],
] as const)(
  'checks missing replay evidence after %s (%s, %i results)',
  async (kind, scope, resultCount, hide) => {
    const content = {
      plan: { scope: 'research', q: 'Field' },
      answer: 'Field study [1].',
      recordDraft: { title: 'Field study' },
      digest: fingerprint([paper]),
      steps: [
        { id: 's1', kind, status: 'done', detail: { scope, resultCount } },
      ],
    };
    const saved = decodeSnapshot(EVIDENCE_PREFIX + JSON.stringify(content));
    expect(saved).toBeDefined();
    const controller = new AssistantController(
      { available: async () => new Set() } as never,
      {} as never,
      { snapshot: async () => saved } as never,
      {} as never,
      { sources: async () => [paper] } as never,
      {} as never,
    );
    const result = await controller.evidence('reader', 'reply');
    if (hide) expect(result).toEqual(changed);
    else
      expect(result).toMatchObject({
        answer: content.answer,
        recordDraft: content.recordDraft,
      });
  },
);

describe.each(['ranked', 'agent', 'research', 'list'])(
  '%s PDF replay',
  (scope) => {
    function setup(
      replayed = [passage],
      rows = [paper],
      available = true,
      originalStillVisible = true,
    ) {
      const replay = vi.fn().mockResolvedValue(replayed);
      let current = passage;
      const present = vi.fn().mockResolvedValue({
        candidates: [{ paper: { pdfAvailable: available } }],
      });
      const snapshot = {
        plan: {
          scope,
          subPlans: [],
          listing: {},
          ids: [paper.id],
          anchors: [{}],
        },
        answer: 'Private findings [1]',
        recordDraft: { title: 'Private title', evidence: passage.text },
        digest: fingerprint([paper]),
        agentPdf: {
          indices: [1],
          passageDigest: passagesDigest([passage]),
          passageHashes: [passageHash(passage)],
        },
      };
      const controller = new AssistantController(
        {
          replay,
          available: async (
            _actor: string,
            _rows: unknown,
            required: (typeof passage)[] = [],
          ) =>
            new Set(
              available &&
                required.every(
                  (p) =>
                    p.extraction !== current.extraction ||
                    (originalStillVisible && p.text === current.text),
                )
                ? [paper.id]
                : [],
            ),
        } as never,
        {} as never,
        { snapshot: async () => snapshot } as never,
        {} as never,
        { sources: async () => rows } as never,
        { present } as never,
      );
      return {
        replay,
        present,
        controller,
        snapshot,
        revise: () => {
          current = { ...passage, text: 'Revised findings' };
        },
      };
    }
    it('verifies the original passages as the current reader before presenting evidence', async () => {
      const { controller, replay, snapshot } = setup();
      const evidence = await controller.evidence('reader', 'reply');
      expect(replay).toHaveBeenCalledWith(
        'reader',
        [paper],
        [passageHash(passage)],
        expect.any(Number),
        undefined,
      );
      expect(evidence).toMatchObject({
        answer: snapshot.answer,
        recordDraft: snapshot.recordDraft,
      });
    });
    it.each([
      { reason: 'permission revoked or file removed', rows: [] },
      { reason: 'content edited', rows: [{ ...passage, text: 'Replacement' }] },
      { reason: 'file replaced', rows: [{ ...passage, fileId: 'other' }] },
    ])(
      'withholds answers, drafts and sources on $reason while metadata remains visible',
      async ({ rows }) => {
        const { controller, present } = setup(rows);
        expect(await controller.evidence('reader', 'reply')).toEqual(changed);
        expect(present).not.toHaveBeenCalled();
      },
    );
    it('withholds the answer and draft if the final read loses file access', async () => {
      const { controller } = setup([passage], [paper], false);
      expect(await controller.evidence('reader', 'reply')).toEqual(changed);
    });
    it('does not accept a different readable PDF on the same publication as proof of access', async () => {
      const { controller } = setup([passage], [paper], true, false);
      expect(await controller.evidence('reader', 'reply')).toEqual(changed);
    });
    it('withholds an answer if the same extraction was edited after replay', async () => {
      const { controller, replay, revise } = setup();
      replay.mockImplementationOnce(async () => {
        revise();
        return [passage];
      });
      expect(await controller.evidence('reader', 'reply')).toEqual(changed);
    });
    it('does not fetch PDF content once metadata access is lost', async () => {
      const { controller, replay } = setup([passage], []);
      expect(await controller.evidence('reader', 'reply')).toEqual(changed);
      expect(replay).not.toHaveBeenCalled();
    });
  },
);
