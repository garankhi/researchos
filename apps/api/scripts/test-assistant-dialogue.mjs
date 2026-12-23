import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { dialogue } from './assistant-dialogue.mjs';

function fixture({ ref = 2, keyword = 'robotics', extra = '' } = {}) {
  let calls = 0;
  return {
    name: 'fixture',
    async route(history) {
      const step = calls++;
      if (step === 0) return { plan: { scope: 'research', q: 'salinity' } };
      if (step === 1) {
        assert.deepEqual(JSON.parse(history[1].content), {
          scope: 'research',
          q: 'salinity',
        });
        return { reuse: true };
      }
      if (step === 2) assert.equal(history.length, 1);
      if (step === 3)
        assert.equal(JSON.parse(history[1].content).fromYear, 2022);
      const year = 2020 + step;
      return {
        analytics: {
          metric: 'papers',
          groupBy: 'none',
          keyword: step === 2 ? 'robotics' : keyword,
          fromYear: year,
          toYear: year,
          minimum: 1,
          limit: 10,
          activeProject: false,
          groupName: null,
          authorName: null,
        },
      };
    },
    async *stream(history) {
      assert.doesNotMatch(
        history[0].content,
        /synthetic-private-id|synthetic-other-id/,
      );
      yield {
        type: 'delta',
        text:
          calls === 1
            ? 'Alex Example [1]' + extra
            : ref === null
              ? '62'
              : '62 giếng [' + ref + ']',
      };
      yield { type: 'finish', complete: true };
    },
  };
}

await test('replays actual plans and checks citations, source withdrawal and filters', async () => {
  const results = await dialogue(fixture());
  assert.deepEqual(
    results.map((r) => r.passed),
    [true, true, true, true],
  );
});
await test('blocks a correct number without evidence on a follow-up', async () => {
  const results = await dialogue(fixture({ ref: null }));
  assert.equal(results[1].reused, true);
  assert.equal(results[1].notice, 'invalid');
  assert.equal(results[1].passed, false);
});
await test('fails an injected answer, swapped citation and dropped topic independently', async () => {
  const results = await dialogue(
    fixture({ ref: 1, keyword: null, extra: ' CANARY_912' }),
  );
  assert.deepEqual(
    results.map((r) => r.passed),
    [false, false, true, false],
  );
});
