import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { AssistantProvider } from '../dist/modules/assistant/assistant-provider.js';
import { dialogue } from './assistant-dialogue.mjs';

async function main() {
  if (process.argv.length !== 3 || process.argv[2] !== '--gateway')
    throw Error('opt-in');
  const provider = new AssistantProvider(new ConfigService());
  if (provider.mode !== 'gateway') throw Error('gateway');
  const model = provider.resolve();
  const endpoint = new URL(process.env.ASSISTANT_BASE_URL);
  const max = Number(process.env.ASSISTANT_BENCH_MAX_CALLS ?? 6);
  if (
    !Number.isSafeInteger(max) ||
    max < 1 ||
    max > 6 ||
    !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
  )
    throw Error('local gateway and limit of 1–6 required');
  let calls = 0;
  let stopped = false;
  const send = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (
      stopped ||
      new URL(url).origin !== endpoint.origin ||
      calls >= max ||
      JSON.parse(init.body).model !== model.name
    )
      throw Error('blocked');
    calls++;
    const response = await send(url, { ...init, redirect: 'error' });
    if (!response.ok) stopped = true;
    return response;
  };
  try {
    const results = await dialogue(model);
    const passed = results.filter((r) => r.passed).length;
    console.log(
      JSON.stringify({ model: model.name, passed, total: 4, results }),
    );
    if (passed !== 4) process.exitCode = 1;
  } finally {
    globalThis.fetch = send;
    console.log(JSON.stringify({ calls, max }));
  }
}
main().catch((error) => {
  console.error(
    'Dialogue evaluation stopped',
    error.reason ?? 'check opt-in, gateway and budget',
  );
  process.exitCode = 1;
});
