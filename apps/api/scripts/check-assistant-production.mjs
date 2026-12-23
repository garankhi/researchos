// Use the compiled API's policy without starting Nest, loading files or probing a service.
import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { AssistantProvider } from '../dist/modules/assistant/assistant-provider.js';
import { estimateCostUsd } from '../dist/modules/assistant/assistant-cost.js';

const modes = ['gateway', 'demo', 'disabled'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function preflight(env, expected = 'gateway') {
  // Only emit fixed diagnostics. Even malformed settings can contain credentials.
  const errors = [];
  const warnings = [];
  const provider = new AssistantProvider({ get: (key) => env[key] });
  const mode = env.ASSISTANT_MODE ?? 'disabled';
  if (!modes.includes(expected) || mode !== expected) {
    errors.push('ASSISTANT_MODE does not match the requested deployment.');
  } else if (mode !== 'disabled') {
    const pilot = env.ASSISTANT_PILOT_USERS?.trim();
    if (!pilot) {
      warnings.push('No pilot restriction. All signed-in users are eligible.');
    } else if (pilot.split(',').some((id) => !uuid.test(id.trim()))) {
      errors.push('ASSISTANT_PILOT_USERS must contain comma-separated UUIDs.');
    }
    if (mode === 'gateway') checkGateway(env, provider, errors);
  }
  return { ok: errors.length === 0, errors, warnings };
}

function checkGateway(env, provider, errors) {
  const policy = provider.policy('');
  if (!policy.monthlyLimit)
    errors.push('Set a positive ASSISTANT_MONTHLY_TURNS.');
  if (!policy.systemLimit)
    errors.push('Set a positive ASSISTANT_SYSTEM_MONTHLY_TURNS.');
  if (!policy.costAlertUsd)
    errors.push('Set a positive ASSISTANT_COST_ALERT_USD.');
  if (!provider.maxInflight)
    errors.push('ASSISTANT_GATEWAY_MAX_INFLIGHT must be a positive integer.');

  if (provider.mode !== 'gateway') {
    errors.push(
      'Check ASSISTANT_BASE_URL (HTTPS or loopback), ASSISTANT_API_KEY, ASSISTANT_MODEL and ASSISTANT_PROTOCOL.',
    );
    return;
  }
  // Resolve the exact model IDs used by Chat and Workspace. No requests are sent.
  const models = new Set([
    provider.resolve().name,
    provider.resolve(true).name,
  ]);
  const fallback = provider.resolveFallback();
  if (fallback) models.add(fallback.name);
  else if (env.ASSISTANT_FALLBACK_MODEL?.trim())
    errors.push(
      'Check ASSISTANT_FALLBACK_MODEL and ASSISTANT_INTERNAL_MODELS for distinct, approved IDs from the same provider.',
    );

  const rates = env.ASSISTANT_RATES_USD_PER_MILLION;
  for (const model of models) {
    if (estimateCostUsd(model, 1, 1, rates) === undefined) {
      errors.push(
        'ASSISTANT_RATES_USD_PER_MILLION must cover input and output for every active model.',
      );
      break;
    }
  }
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({
      options: { expect: { type: 'string', default: 'gateway' } },
    });
    const report = preflight(process.env, values.expect);
    console.log(JSON.stringify(report));
    if (!report.ok) process.exitCode = 1;
  } catch {
    console.error('Preflight failed. Use --expect gateway, demo or disabled.');
    process.exitCode = 1;
  }
}
