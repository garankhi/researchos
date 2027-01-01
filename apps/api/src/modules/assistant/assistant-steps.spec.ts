import { describe, expect, it } from 'vitest';
import {
  legacyPhase,
  maxTrackedSteps,
  parseSteps,
  sanitizeDetail,
  StepTracker,
  type AssistantStep,
} from './assistant-steps.js';

describe('assistant steps', () => {
  it('emits structured step events alongside backward-compatible phase events', () => {
    const frames: object[] = [];
    const tracker = new StepTracker((frame) => frames.push(frame));
    const id = tracker.start('discovering', {
      scope: 'papers',
      queries: ['solar energy'],
      filters: ['keyword: solar energy'],
    });
    tracker.update(id, { semantic: true });
    tracker.finish(id, { resultCount: 4 });

    expect(frames[0]).toEqual({ type: 'phase', phase: 'searching' });
    expect(frames[1]).toMatchObject({
      type: 'step',
      step: {
        id: 's1',
        kind: 'discovering',
        status: 'running',
        detail: { scope: 'papers' },
      },
    });
    expect(frames[3]).toMatchObject({
      type: 'step',
      step: {
        id: 's1',
        kind: 'discovering',
        status: 'done',
        detail: {
          scope: 'papers',
          semantic: true,
          resultCount: 4,
        },
      },
    });
    const list = tracker.list();
    expect(list).toHaveLength(1);
    expect(JSON.stringify([frames, list])).not.toContain('solar energy');
    expect(list[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(legacyPhase('analyzing')).toBe('calculating');
    expect(legacyPhase('listing')).toBe('searching');
    expect(legacyPhase('verifying')).toBe('verifying');
  });

  it('redacts sensitive tokens, strips empty fields and enforces caps', () => {
    const detail = sanitizeDetail({
      queries: [
        'email test@example.com https://secret.invalid/doc 12345678-1234-1234-1234-123456789000',
        '   ',
        'second',
        'third',
        'fourth',
      ],
      filters: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
      resultCount: -1,
      note: '   ',
    });
    expect(detail?.queries).toHaveLength(3);
    expect(detail?.queries?.[0]).not.toMatch(
      /example\.com|secret\.invalid|12345678/,
    );
    expect(detail?.queries?.[0]).toContain('[redacted]');
    expect(detail?.filters).toHaveLength(6);
    expect(detail?.resultCount).toBeUndefined();
    expect(detail?.note).toBeUndefined();
  });

  it('caps tracked steps and validates persisted step snapshots strictly', () => {
    const tracker = new StepTracker(() => {});
    for (let i = 0; i < maxTrackedSteps + 5; i++) {
      const id = tracker.start('searching');
      tracker.finish(id);
    }
    const valid = tracker.list();
    expect(valid).toHaveLength(maxTrackedSteps);
    expect(parseSteps(valid)).toEqual(valid);

    const badCases: unknown[] = [
      'invalid',
      [...valid, valid[0]],
      [{ id: 'bad', kind: 'searching', status: 'done' }],
      [{ id: 's1', kind: 'unknown', status: 'done' }],
      [{ id: 's1', kind: 'searching', status: 'done', extra: 1 }],
      [{ id: 's1', kind: 'searching', status: 'done', durationMs: -5 }],
      [
        {
          id: 's1',
          kind: 'searching',
          status: 'done',
          detail: { secret: 'nope' },
        },
      ],
      [
        {
          id: 's1',
          kind: 'searching',
          status: 'done',
          detail: { resultCount: 1.5 },
        },
      ],
    ];
    for (const candidate of badCases) {
      expect(parseSteps(candidate)).toBeUndefined();
    }

    const ok: AssistantStep[] = [
      {
        id: 's1',
        kind: 'analyzing',
        status: 'done',
        durationMs: 12,
        detail: { metric: 'papers', groupBy: 'year', resultCount: 10 },
      },
    ];
    expect(parseSteps(ok)).toEqual(ok);
  });
});
