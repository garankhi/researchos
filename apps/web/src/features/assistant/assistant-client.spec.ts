import { expect, it, vi } from 'vitest';
import {
  readAssistantStream,
  recordPhase,
  sendTurn,
  type AssistantStep,
  type Phase,
} from './assistant-client';
import { upsertStep } from './assistant-thinking';
import { validPdfChoices } from './pdf-selection';

it('keeps only PDFs still readable at the same positions after rechecking', () => {
  const a = {
    id: 'first',
    title: 'Wind Atlas',
    kind: 'OUTPUT',
    pdfAvailable: true,
    excerpt: '',
  };
  const b = { ...a, id: 'second' };
  const choices = [a, b].map(({ id, title }, index) => ({
    id,
    title,
    index: index + 1,
  }));
  const data = { answer: '', sources: [a, b] };
  expect(validPdfChoices(data, choices)).toEqual(choices);
  expect(validPdfChoices({ ...data, sources: [b, a] }, choices)).toEqual([]);
  expect(
    validPdfChoices(
      { ...data, sources: [{ ...a, pdfAvailable: false }, b] },
      choices,
    ),
  ).toEqual([choices[1]]);
  expect(validPdfChoices({ ...data, notice: 'changed' }, choices)).toEqual([]);
  expect(validPdfChoices({ ...data, pdf: true }, choices)).toEqual([]);
  expect(validPdfChoices(undefined, choices)).toEqual([]);
});

it.each([
  [403, 'assistant_forbidden'],
  [429, 'assistant_rate_limited'],
  [503, 'assistant_unavailable'],
] as const)(
  'identifies HTTP %i without displaying raw server data',
  async (status, code) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('internal details', { status })),
    );
    try {
      await expect(
        sendTurn(
          'thread',
          { content: 'Hello' },
          new AbortController().signal,
          vi.fn(),
        ),
      ).rejects.toThrow(code);
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

function stream(frames: object[]) {
  const bytes = new TextEncoder().encode(
    frames
      .map((frame) => 'data: ' + JSON.stringify(frame) + '\r\n\r\n')
      .join(''),
  );
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
}
const start = { type: 'start', messageId: 'one' };
const delta = { type: 'delta', text: 'Tế bào\n☀️' };
it('decodes UTF-8 across byte and SSE boundaries', async () => {
  const receive = vi.fn();
  await readAssistantStream(
    stream([start, delta, { type: 'done', messageId: 'one' }]),
    receive,
  );
  expect(receive).toHaveBeenCalledWith(delta.text);
});
it('reports tool progress separately from generated text', async () => {
  const receive = vi.fn();
  const progress = vi.fn();
  const phases = ['thinking', 'searching', 'calculating', 'synthesizing'];
  await readAssistantStream(
    stream([
      start,
      ...phases.map((phase) => ({ type: 'phase', phase })),
      delta,
      { type: 'done', messageId: 'one' },
    ]),
    receive,
    progress,
  );
  expect(progress.mock.calls.flat()).toEqual(phases);
  expect(receive.mock.calls.flat()).toEqual([delta.text]);
});
it('tracks PDF steps in server order across repairs without inventing milestones', async () => {
  let history: Phase[] = [];
  const phases = [
    'searching',
    'reading',
    'synthesizing',
    'verifying',
    'verifying',
    'repairing',
    'verifying',
  ];
  const receive = vi.fn();
  await readAssistantStream(
    stream([
      start,
      ...phases.map((phase) => ({ type: 'phase', phase })),
      { type: 'done', messageId: 'one' },
    ]),
    receive,
    (phase) => {
      history = recordPhase(history, phase);
    },
  );
  expect(history).toEqual([
    'searching',
    'reading',
    'synthesizing',
    'verifying',
    'repairing',
    'verifying',
  ]);
  expect(receive).not.toHaveBeenCalled();
});
it.each([
  {
    frames: [start, { type: 'error', code: 'assistant_busy' }],
    reason: 'assistant_busy',
  },
  {
    frames: [start, { type: 'error', code: 'assistant_unavailable' }],
    reason: 'assistant_unavailable',
  },
  {
    frames: [start, { type: 'error', code: 'assistant_quota' }],
    reason: 'assistant_quota',
  },
  {
    frames: [start, { type: 'phase', phase: 'unknown' }],
    reason: 'assistant_interrupted',
  },
  {
    frames: [{ type: 'phase', phase: 'thinking' }],
    reason: 'assistant_interrupted',
  },
  { frames: [start, delta], reason: 'assistant_interrupted' },
  {
    frames: [start, { type: 'done', messageId: 'two' }],
    reason: 'assistant_interrupted',
  },
  { frames: [delta], reason: 'assistant_interrupted' },
  {
    frames: [start, { type: 'error', code: 'assistant_timeout' }],
    reason: 'assistant_timeout',
  },
  {
    frames: [start, { type: 'step', step: { id: 'bad', kind: 'nope' } }],
    reason: 'assistant_interrupted',
  },
])(
  'rejects invalid or incomplete replies ($reason)',
  async ({ frames, reason }) => {
    await expect(readAssistantStream(stream(frames), vi.fn())).rejects.toThrow(
      reason,
    );
  },
);

it('drops legacy reasoning and raw search details while keeping progress and text', async () => {
  const receive = vi.fn();
  const phase = vi.fn();
  const step = vi.fn();
  const s1 = {
    id: 's1',
    kind: 'discovering',
    status: 'done',
    durationMs: 42,
    detail: {
      queries: ['private query'],
      filters: ['private filter'],
      resultCount: 3,
    },
  };
  await readAssistantStream(
    stream([
      start,
      { type: 'phase', phase: 'searching' },
      { type: 'step', step: s1 },
      { type: 'reasoning', text: 'Checking visible papers' },
      delta,
      { type: 'done', messageId: 'one' },
    ]),
    receive,
    phase,
    step,
  );
  expect(phase).toHaveBeenCalledWith('searching');
  expect(step).toHaveBeenCalledWith({ ...s1, detail: { resultCount: 3 } });
  expect(receive).toHaveBeenCalledTimes(1);
  expect(receive).toHaveBeenCalledWith(delta.text);
});

it('updates existing steps in place and caps total tracked steps', () => {
  const s1: AssistantStep = {
    id: 's1',
    kind: 'searching',
    status: 'running',
  };
  const s1Done: AssistantStep = {
    ...s1,
    status: 'done',
    durationMs: 35,
    detail: { resultCount: 2 },
  };
  let list: AssistantStep[] = [];
  list = upsertStep(list, s1);
  list = upsertStep(list, s1Done);
  expect(list).toEqual([s1Done]);
  for (let i = 2; i <= 15; i++) {
    list = upsertStep(list, { id: `s${i}`, kind: 'searching', status: 'done' });
  }
  expect(list).toHaveLength(12);
  expect(list.at(-1)?.id).toBe('s15');
});
