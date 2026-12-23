import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { fixture } from './fixture.mjs';

const { Client } = createRequire(import.meta.resolve('@researchos/database'))(
  'pg',
);
const docker = (args, extra) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
    env: { ...process.env, ...extra },
  }).trim();

async function ready(check) {
  const end = Date.now() + 45000;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > end) throw error;
      await sleep(700);
    }
  }
}

// No URL arguments, no external database credentials, only ports allocated by
// Docker to containers created by this run. Never reuse a service by name.
export async function sandbox({ qwen }, work) {
  const endpoint =
    process.env.DOCKER_HOST ||
    docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']);
  if (!/^(npipe:\/\/\/\/\.\/pipe\/|unix:\/\/\/)/.test(endpoint))
    throw new Error('A local Docker engine is required');
  const ids = new Set();
  const label = 'researchos.vector-benchmark=' + randomUUID();
  function start(image, port, options, env) {
    const id = docker(
      [
        'run',
        '--rm',
        '-d',
        '--pull=never',
        '--label',
        label,
        '--cpus=4',
        '--memory=5g',
        '-p',
        '127.0.0.1::' + port,
        ...options,
        image,
      ],
      env,
    );
    if (!/^[a-f0-9]{64}$/.test(id))
      throw new Error('Invalid disposable container ID');
    ids.add(id);
    console.error('Started', image, id.slice(0, 12));
    const mapping = docker(['port', id, port + '/tcp']).match(
      /^127\.0\.0\.1:(\d+)$/,
    );
    if (!mapping) throw new Error('Expected a loopback-only port');
    return {
      id,
      port: Number(mapping[1]),
      url: 'http://127.0.0.1:' + mapping[1],
    };
  }
  function stop(id) {
    if (!ids.has(id)) return;
    docker(['rm', '-f', id]);
    ids.delete(id);
    console.error('Removed', id.slice(0, 12));
  }
  function cleanup() {
    for (const id of ids) {
      try {
        stop(id);
      } catch {
        console.error('Verify cleanup', id);
      }
    }
    if (ids.size) throw new Error('Incomplete benchmark cleanup');
  }
  function interrupt() {
    try {
      cleanup();
    } finally {
      process.exit(130);
    }
  }
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  let pg;
  try {
    let data;
    if (qwen) {
      const volume = 'researchos-bench-ollama';
      docker(['volume', 'inspect', '--format', '{{.Name}}', volume]);
      const ollama = start('ollama/ollama:0.24.0', 11434, [
        '--mount',
        'type=volume,source=' +
          volume +
          ',target=/models,readonly,volume-nocopy,volume-subpath=models',
        '-e',
        'OLLAMA_MODELS=/models',
        '-e',
        'OLLAMA_NO_CLOUD=1',
      ]);
      await ready(async () => {
        const r = await fetch(ollama.url + '/api/tags', {
          signal: AbortSignal.timeout(2000),
        });
        if (!r.ok) throw new Error('Ollama unavailable');
      });
      data = await fixture(ollama.url);
      stop(ollama.id);
      console.error('Local Qwen anchors ready');
    } else {
      data = await fixture();
    }
    const password = randomBytes(24).toString('hex');
    const postgres = start(
      'pgvector/pgvector:pg18',
      5432,
      [
        '--tmpfs',
        '/var/lib/postgresql:rw,size=3g',
        '--shm-size=1g',
        '-e',
        'POSTGRES_PASSWORD',
      ],
      { POSTGRES_PASSWORD: password },
    );
    const qdrant = start('qdrant/qdrant:latest', 6333, [
      '--tmpfs',
      '/qdrant/storage:rw,size=3g',
      '-e',
      'QDRANT__TELEMETRY_DISABLED=true',
    ]);
    pg = await ready(async () => {
      const client = new Client({
        host: '127.0.0.1',
        port: postgres.port,
        user: 'postgres',
        database: 'postgres',
        password,
        ssl: false,
        connectionTimeoutMillis: 2500,
        statement_timeout: 100000,
      });
      try {
        await client.connect();
        return client;
      } catch (error) {
        await client.end();
        throw error;
      }
    });
    const request = async (path, method = 'GET', body) => {
      const response = await fetch(qdrant.url + path, {
        method,
        signal: AbortSignal.timeout(30000),
        headers: { 'content-type': 'application/json' },
        redirect: 'error',
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (!response.ok)
        throw new Error(
          'Qdrant ' + method + ' ' + path + ' returned ' + response.status,
        );
      return response.json();
    };
    const { version } = await ready(() => request('/'));
    await pg.query('CREATE EXTENSION vector');
    const versions = (
      await pg.query(
        "SELECT current_setting('server_version') AS postgres, extversion AS pgvector FROM pg_extension WHERE extname='vector'",
      )
    ).rows[0];
    await work({
      pg,
      request,
      data,
      versions: { ...versions, qdrant: version },
    });
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
    try {
      await pg?.end();
    } finally {
      cleanup();
    }
  }
}
