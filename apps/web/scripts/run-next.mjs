import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const webDir = resolve(scriptDir, '..');
const repoRoot = resolve(webDir, '..', '..');

const mode = process.argv[2];
if (mode !== 'dev' && mode !== 'start') {
  console.error('Usage: node scripts/run-next.mjs <dev|start> [...args]');
  process.exit(1);
}

const extraArgs = process.argv.slice(3);

function hasExplicitPort(args) {
  return args.some(
    (arg) =>
      arg === '-p' ||
      arg === '--port' ||
      arg.startsWith('--port=') ||
      /^-p\d+$/.test(arg),
  );
}

function readEnvValue(filePath, key) {
  if (!existsSync(filePath)) return undefined;
  const content = readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const name = line.slice(0, eq).trim();
    if (name !== key) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1).trim();
    }
    return value || undefined;
  }
  return undefined;
}

function resolvePort() {
  const candidates = [
    process.env.WEB_PORT,
    readEnvValue(resolve(webDir, '.env.local'), 'WEB_PORT'),
    readEnvValue(resolve(webDir, '.env'), 'WEB_PORT'),
    readEnvValue(resolve(repoRoot, '.env.local'), 'WEB_PORT'),
    readEnvValue(resolve(repoRoot, '.env'), 'WEB_PORT'),
  ];
  const raw = candidates.find((value) => value !== undefined)?.trim() ?? '3000';
  if (!/^\d+$/.test(raw)) {
    throw new Error(`Invalid WEB_PORT "${raw}". Expected a port between 1 and 65535.`);
  }
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < 1 || num > 65535) {
    throw new Error(`Invalid WEB_PORT "${raw}". Expected a port between 1 and 65535.`);
  }
  return String(num);
}

const require = createRequire(import.meta.url);
const nextBin = require.resolve('next/dist/bin/next');
const args = [nextBin, mode];
if (!hasExplicitPort(extraArgs)) {
  const port = resolvePort();
  args.push('-p', port);
}
args.push(...extraArgs);

const child = spawn(process.execPath, args, {
  cwd: webDir,
  stdio: 'inherit',
  env: process.env,
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (!child.killed) child.kill(signal);
  });
}

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
