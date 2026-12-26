import { describe, expect, it, vi } from 'vitest';
import type { ResearchModel } from './research-model.js';
import { limits } from './assistant-limits.js';
import {
  extractFindings,
  passageHash,
  synthesizeReview,
  type ResearchPassage,
} from './research-synthesis.js';

const signal = new AbortController().signal;
const quote =
  'The treated samples lost 13.5 percent of dry mass after exposure.';
const source: ResearchPassage = {
  outputId: 'private-paper',
  title: 'Experiment http://private.example',
  page: 7,
  year: 2020,
  text: quote + ' Contact lab@example.test.',
};
const item = { ref: 1, text: 'Mass loss was 13.5 percent.', quote };
const finding = {
  outputId: source.outputId,
  page: source.page,
  year: source.year,
  text: item.text,
  passageHash: passageHash(source),
};
const other = {
  ...finding,
  outputId: 'other-paper',
  year: 2022,
  text: 'Controls retained all their mass.',
};
const summary = {
  kind: 'synthesis',
  text: 'Treatment reduced mass while controls remained stable.',
  refs: [1, 2],
};
const decide = (...answers: boolean[]) => ({
  decisions: answers.map((supported, i) => ({ id: i + 1, supported })),
});

function mock(...responses: unknown[]) {
  const call = vi.fn(async (..._args: Parameters<ResearchModel['call']>) =>
    responses.shift(),
  );
  return { model: { call } as ResearchModel, call };
}

describe('private research evidence extraction', () => {
  it('enforces both per-paper and per-batch consent limits before calling a model', async () => {
    const { model, call } = mock();
    const overflow = [
      Array.from({ length: limits.pdfPages + 1 }, (_, i) => ({
        ...source,
        page: i + 1,
      })),
      Array.from({ length: limits.pdfWorks + 1 }, (_, i) => ({
        ...source,
        outputId: String(i),
      })),
    ];
    for (const batch of overflow) {
      await expect(
        extractFindings(model, 'Mass?', 'en', batch, signal),
      ).rejects.toThrow('research_batch');
    }
    expect(call).not.toHaveBeenCalled();
  });
  it('only checkpoints verified paraphrases, source keys and a passage fingerprint', async () => {
    const { model, call } = mock({ findings: [item] }, decide(true));
    const rows = await extractFindings(
      model,
      'Chất lượng?',
      'vi',
      [source],
      signal,
    );
    expect(rows).toEqual([finding]);
    expect(JSON.stringify(rows)).not.toContain(quote);
    expect(call).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(call.mock.calls)).not.toMatch(
      /private-paper|private.example|lab@example/,
    );
    expect(passageHash({ ...source, text: 'Changed' })).not.toBe(
      finding.passageHash,
    );
    expect(passageHash({ ...source, page: 8 })).not.toBe(finding.passageHash);
    expect(passageHash({ ...source, outputId: 'new' })).not.toBe(
      finding.passageHash,
    );
  });
  it.each([
    { quote: 'Invented quote' },
    { ref: 2 },
    { text: 'Loss was 3 percent.' },
    { quote: '5 percent of dry mass after exposure.' },
    { text: quote },
    { text: 'Shown [1]' },
    { text: 'External user@example.com' },
  ])('blocks invalid finding %o before checking meaning', async (bad) => {
    const { model, call } = mock(
      { findings: [{ ...item, ...bad }] },
      decide(true),
    );
    expect(
      await extractFindings(model, 'Mass?', 'en', [source], signal),
    ).toEqual([]);
    expect(call).toHaveBeenCalledTimes(1);
  });
  it('only keeps findings accepted by a separate meaning check', async () => {
    // Both measurements match the quote. Direction and inference need a verdict.
    const inference = 'Mass loss was 13.5 percent. The effect was permanent.';
    const { model, call } = mock(
      {
        findings: [
          item,
          { ...item, text: 'The samples gained 13.5 percent.' },
          { ...item, text: inference },
        ],
      },
      decide(true, false, false),
    );
    expect(
      await extractFindings(model, 'Mass?', 'en', [source], signal),
    ).toEqual([finding]);
    expect(call.mock.calls[1][2]).toMatchObject({
      claims: [
        { id: 1, text: item.text },
        { id: 2, text: 'The samples gained 13.5 percent.' },
        { id: 3, text: inference },
      ],
    });
  });
  it('rejects extra decisions for claims already filtered out', async () => {
    const { model, call } = mock(
      {
        findings: [item, { ...item, text: 'The samples lost 14 percent.' }],
      },
      decide(true, false),
    );
    expect(
      await extractFindings(model, 'Mass?', 'en', [source], signal),
    ).toEqual([]);
    expect(call.mock.calls[1][2]).toMatchObject({
      claims: [{ id: 1, text: item.text }],
    });
  });
  it('never advances the verifier on cancellation', async () => {
    const stop = new AbortController();
    const { model, call } = mock();
    call.mockImplementationOnce(async () => {
      stop.abort();
      return { findings: [item] };
    });
    await expect(
      extractFindings(model, 'Mass?', 'en', [source], stop.signal),
    ).rejects.toThrow();
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe('grounded literature review', () => {
  it('keeps stable references after a multi-batch review with nonconsecutive papers', async () => {
    const findings = Array.from({ length: 12 }, (_, i) => ({
      ...finding,
      outputId: 'paper-' + i,
    }));
    const refs = [12, 1, 6, 9];
    const { model } = mock({ claims: [{ ...summary, refs }] }, decide(true));
    const sections = await synthesizeReview(
      model,
      'Mass?',
      'en',
      findings,
      signal,
    );
    expect(sections[0].claims[0].refs).toEqual(refs);
  });
  it('separates synthesis, patterns and scoped gaps while keeping evidence identities local', async () => {
    const claims = [
      summary,
      {
        kind: 'trend',
        text: 'Divergent results appeared in 2020 and 2022.',
        refs: [2, 1],
      },
      { kind: 'gap', text: 'Độ ẩm cần được khảo sát thêm.', refs: [2] },
    ];
    const { model, call } = mock({ claims }, decide(true, true, true));
    const sections = await synthesizeReview(
      model,
      'So sánh',
      'vi',
      [finding, other],
      signal,
    );
    expect(sections).toHaveLength(3);
    expect(sections.map((s) => s.claims[0])).toEqual(
      claims.map(({ text, refs }) => ({ text, refs })),
    );
    expect(JSON.stringify(call.mock.calls)).not.toContain(finding.outputId);
    expect(JSON.stringify(call.mock.calls)).not.toContain(finding.passageHash);
  });
  it('rejects invented references, cross-study number substitutions and uncited claims', async () => {
    const { model, call } = mock(
      {
        claims: [
          summary,
          { ...summary, refs: [] },
          { ...summary, refs: [1, 3] },
          { ...summary, refs: [1, 1] },
          { ...summary, text: '50 percent' },
          { ...summary, text: 'Loss 13.5', refs: [2] },
          { ...summary, text: 'Mass differed [9]' },
          { ...summary, kind: 'trend', refs: [1] },
        ],
      },
      decide(true),
    );
    const results = await synthesizeReview(
      model,
      'Mass?',
      'en',
      [finding, other],
      signal,
    );
    expect(results.flatMap((s) => s.claims)).toEqual([
      { text: summary.text, refs: [1, 2] },
    ]);
    expect(call).toHaveBeenCalledTimes(2);
  });
  it('fails closed for duplicated verifier decisions and rejected cross-study claims', async () => {
    for (const verdict of [
      {
        decisions: [
          { id: 1, supported: true },
          { id: 1, supported: true },
        ],
      },
      decide(false, true),
      decide(true),
    ]) {
      const { model } = mock(
        {
          claims: [summary, { ...summary, text: 'Mass decreased.', refs: [1] }],
        },
        verdict,
      );
      expect(
        await synthesizeReview(model, 'Mass?', 'en', [finding, other], signal),
      ).toEqual([]);
    }
  });
  it('does not extrapolate from one paper even if it has multiple findings', async () => {
    const { model, call } = mock();
    expect(
      await synthesizeReview(
        model,
        'Mass?',
        'en',
        [finding, { ...finding, page: 4 }],
        signal,
      ),
    ).toEqual([]);
    expect(call).not.toHaveBeenCalled();
  });
});
