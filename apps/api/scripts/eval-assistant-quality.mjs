// This entry point has no database adapter or arbitrary prompt input.
import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { ConfigService } from '@nestjs/config';
import { AssistantProvider } from '../dist/modules/assistant/assistant-provider.js';
import { limits } from '../dist/modules/assistant/assistant-limits.js';
import { routingCases } from './assistant-quality-cases.mjs';
import { evaluateThread, threads } from './assistant-facts.mjs';
import {
  boundedTransport,
  gradeRoute,
  summarize,
} from './assistant-quality.mjs';

async function main() {
  const { values } = parseArgs({
    options: {
      gateway: { type: 'boolean' },
      facts: { type: 'boolean' },
      max: { type: 'string' },
      offset: { type: 'string' },
      count: { type: 'string' },
    },
  });
  if (!values.gateway || process.env.DATABASE_URL)
    throw Error('isolated gateway opt-in required');
  const size = values.facts ? threads.length : routingCases.length;
  const max = Number(values.max),
    offset = Number(values.offset ?? 0),
    count = Number(values.count ?? size - offset);
  const planned = values.facts ? count * 2 : count;
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    offset + count > size ||
    (values.facts ? count * 4 : count) > max
  )
    throw Error('range');
  const model = new AssistantProvider(new ConfigService()).resolve();
  if (!model.route) throw Error('gateway');
  const transport = boundedTransport(
    globalThis.fetch,
    process.env.ASSISTANT_BASE_URL,
    model.name,
    max,
  );
  const send = globalThis.fetch;
  globalThis.fetch = (url, init) => transport.fetch(url, init);
  const rows = [];
  try {
    if (values.facts) {
      for (let i = offset; i < offset + count; i++) {
        for (const row of await evaluateThread(model, i)) {
          rows.push(row);
          console.log(JSON.stringify(row));
        }
        if (transport.stop) break;
      }
    } else
      for (const test of routingCases.slice(offset, offset + count)) {
        const { id, kind, lang, prompt } = test;
        const start = performance.now();
        let decision, errors;
        try {
          decision = await model.route(
            [{ role: 'user', content: prompt }],
            AbortSignal.timeout(limits.routeMs),
            false,
          );
          errors = gradeRoute(test, decision);
        } catch (error) {
          errors = [error.reason ?? 'request'];
        }
        const row = {
          id,
          kind,
          lang,
          passed: !errors.length,
          errors,
          ms: Math.round(performance.now() - start),
          input: decision?.inputTokens,
          output: decision?.outputTokens,
        };
        rows.push(row);
        console.log(JSON.stringify(row));
        if (transport.stop || (!decision && errors[0] !== 'invalid')) break;
      }
  } finally {
    globalThis.fetch = send;
    const summary = summarize(
      rows,
      model.name,
      process.env.ASSISTANT_RATES_USD_PER_MILLION,
    );
    console.log(
      JSON.stringify({
        model: model.name,
        calls: transport.calls,
        stop: transport.stop,
        planned,
        skipped: planned - rows.length,
        summary,
      }),
    );
    if (summary.passed !== planned) process.exitCode = 1;
  }
}
main().catch(() => {
  console.error(
    'Check gateway, isolated environment and explicit case and call limits.',
  );
  process.exitCode = 1;
});
