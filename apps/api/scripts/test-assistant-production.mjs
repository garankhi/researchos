import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { preflight } from './check-assistant-production.mjs';

const pilot = randomUUID();
const rates = {
  'fixture/main': { input: 1, output: 2 },
  'fixture/pdf': { input: 0, output: 0 },
  'fixture/backup': { input: 2, output: 3 },
};
const gateway = {
  ASSISTANT_MODE: 'gateway',
  ASSISTANT_BASE_URL: 'https://gateway.invalid/v1',
  ASSISTANT_API_KEY: randomUUID(),
  ASSISTANT_MODEL: 'fixture/main',
  ASSISTANT_PDF_MODEL: 'fixture/pdf',
  ASSISTANT_FALLBACK_MODEL: 'fixture/backup',
  ASSISTANT_INTERNAL_MODELS: 'fixture/main, fixture/backup',
  ASSISTANT_RATES_USD_PER_MILLION: JSON.stringify(rates),
  ASSISTANT_PILOT_USERS: pilot + ', ' + randomUUID(),
  ASSISTANT_MONTHLY_TURNS: '10',
  ASSISTANT_SYSTEM_MONTHLY_TURNS: '20',
  ASSISTANT_COST_ALERT_USD: '0.05',
};

await test('checks effective Chat and PDF configuration offline, with default or explicit capacity', (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    assert.fail('network'),
  );
  const success = { ok: true, warnings: [], errors: [] };
  assert.deepEqual(preflight(gateway), success);
  assert.deepEqual(
    preflight({
      ...gateway,
      ASSISTANT_BASE_URL: 'http://localhost:1234/v1',
      ASSISTANT_PROTOCOL: 'chat',
      ASSISTANT_GATEWAY_MAX_INFLIGHT: '1',
      ASSISTANT_FALLBACK_MODEL: '',
      ASSISTANT_PDF_MODEL: '',
      ASSISTANT_RATES_USD_PER_MILLION: JSON.stringify({
        'fixture/main': rates['fixture/main'],
      }),
    }),
    success,
  );
  assert.equal(fetch.mock.callCount(), 0);
});

await test('never mistakes missing configuration, failed gateway validation or demo for a production rollout', () => {
  const demo = { ASSISTANT_MODE: 'demo', ASSISTANT_PILOT_USERS: pilot };
  assert.equal(preflight({}).ok, false);
  assert.equal(preflight(demo).ok, false);
  assert.equal(preflight(demo, 'demo').ok, true);
  assert.equal(preflight({}, 'disabled').ok, true);
  assert.equal(preflight(gateway, 'disabled').ok, false);
  assert.equal(preflight({ ASSISTANT_MODE: 'typo' }, 'typo').ok, false);
  for (const change of [
    { ASSISTANT_BASE_URL: 'http://gateway.invalid/v1' },
    { ASSISTANT_BASE_URL: 'https://example.invalid/?key=' + randomUUID() },
    { ASSISTANT_API_KEY: ' ' },
    { ASSISTANT_PROTOCOL: 'unknown' },
    { ASSISTANT_MODEL: '' },
    { ASSISTANT_FALLBACK_MODEL: 'fixture/main' },
    { ASSISTANT_INTERNAL_MODELS: 'fixture/main' },
    { ASSISTANT_PILOT_USERS: pilot + ',' },
    { ASSISTANT_RATES_USD_PER_MILLION: 'invalid' },
  ]) {
    assert.equal(preflight({ ...gateway, ...change }).ok, false);
  }
  const broad = preflight({ ...gateway, ASSISTANT_PILOT_USERS: ' ' });
  assert.equal(broad.ok, true);
  assert.equal(broad.warnings.length, 1);
});

await test('requires valid rates for every active model and positive production controls', () => {
  for (const model of Object.keys(rates)) {
    const incomplete = { ...rates, [model]: { input: 1 } };
    const report = preflight({
      ...gateway,
      ASSISTANT_RATES_USD_PER_MILLION: JSON.stringify(incomplete),
    });
    assert.equal(report.ok, false);
    assert.match(report.errors[0], /ASSISTANT_RATES/);
  }
  for (const key of [
    'ASSISTANT_MONTHLY_TURNS',
    'ASSISTANT_SYSTEM_MONTHLY_TURNS',
    'ASSISTANT_GATEWAY_MAX_INFLIGHT',
    'ASSISTANT_COST_ALERT_USD',
  ]) {
    const invalid = ['0', '-1', 'Infinity', '1e3'];
    if (key !== 'ASSISTANT_COST_ALERT_USD') invalid.push('1.5');
    if (key !== 'ASSISTANT_GATEWAY_MAX_INFLIGHT') invalid.push('');
    for (const value of invalid) {
      const report = preflight({ ...gateway, [key]: value });
      assert.equal(report.ok, false, key);
      assert.ok(
        report.errors.some((message) => message.includes(key)),
        key,
      );
    }
  }
});

await test('CLI rejects unsafe settings without printing values or identifiers', () => {
  const script = fileURLToPath(
    new URL('./check-assistant-production.mjs', import.meta.url),
  );
  const run = (env, ...args) =>
    spawnSync(process.execPath, [script, ...args], {
      env,
      encoding: 'utf8',
      timeout: 60000,
      windowsHide: true,
    });
  const secret = randomUUID();
  const result = run({
    ...gateway,
    ASSISTANT_BASE_URL: 'https://' + secret + '@example.invalid',
    ASSISTANT_PILOT_USERS: pilot + ',invalid',
  });
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).ok, false);
  for (const value of [secret, pilot, gateway.ASSISTANT_API_KEY, 'fixture/']) {
    assert.ok(!(result.stdout + result.stderr).includes(value));
  }
  const rollback = run({ ASSISTANT_MODE: 'disabled' }, '--expect', 'disabled');
  assert.equal(rollback.status, 0);
  assert.equal(JSON.parse(rollback.stdout).ok, true);
});
