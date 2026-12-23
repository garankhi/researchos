// Synthetic only. No application module bootstrap or user-supplied model prompts.
import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { AssistantProvider } from '../dist/modules/assistant/assistant-provider.js';
import { researchGateway } from '../dist/modules/assistant/research-model.js';
import { boundedTransport } from './assistant-quality.mjs';
import { evaluateDiscovery } from './eval-research-discovery.mjs';
import { evaluateSynthesis } from './eval-research-synthesis.mjs';

async function main() {
  const [flag, suite] = process.argv.slice(2);
  const max = suite === 'discovery' ? 12 : 6;
  if (
    process.env.DATABASE_URL ||
    flag !== '--gateway' ||
    !['discovery', 'vi', 'en'].includes(suite)
  )
    throw Error('isolation');
  const expected = 'cx/gpt-6-luna';
  const transport = boundedTransport(
    globalThis.fetch,
    process.env.ASSISTANT_BASE_URL,
    expected,
    max,
  );
  const send = globalThis.fetch;
  let input = 0,
    output = 0;
  try {
    globalThis.fetch = (...args) => transport.fetch(...args);
    const { model, name } = new AssistantProvider(
      new ConfigService(),
    ).researchModel(suite !== 'discovery');
    if (name !== expected) throw Error('target');
    const gateway = researchGateway(
      model,
      max,
      async () => {},
      (usage) => {
        input += usage.inputTokens ?? 0;
        output += usage.outputTokens ?? 0;
      },
    );
    const signal = AbortSignal.timeout(105000);
    const metrics =
      suite === 'discovery'
        ? await evaluateDiscovery(gateway, signal, 4)
        : await evaluateSynthesis(gateway, signal, suite);
    console.log(JSON.stringify(metrics));
    if (metrics.some((m) => !m.passed)) process.exitCode = 1;
  } finally {
    globalThis.fetch = send;
    console.log(
      JSON.stringify({
        suite,
        calls: transport.calls,
        stop: transport.stop,
        input,
        output,
      }),
    );
  }
}
if (import.meta.main)
  main().catch(() => {
    console.error(
      'Synthetic evaluation stopped. Check isolated gateway, budget or quota.',
    );
    process.exitCode = 1;
  });
