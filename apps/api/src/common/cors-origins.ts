function validPort(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  if (!value || !/^\d+$/.test(value)) return undefined;
  const num = Number(value);
  return Number.isSafeInteger(num) && num >= 1 && num <= 65535
    ? String(num)
    : undefined;
}

/**
 * Resolves allowed browser origins for HTTP CORS and WebSocket connections.
 * Always keeps `WEB_ORIGIN` entries and appends `localhost`/`127.0.0.1` for a
 * valid `WEB_PORT` so changing the web dev port in `.env` works seamlessly.
 */
export function resolveCorsOrigins(
  env: NodeJS.ProcessEnv = process.env,
): string[] | true {
  const configured =
    env.WEB_ORIGIN?.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean) ?? [];
  if (!configured.length) return true;

  const origins = new Set(configured);
  const webPort = validPort(env.WEB_PORT);
  if (webPort) {
    origins.add(`http://localhost:${webPort}`);
    origins.add(`http://127.0.0.1:${webPort}`);
  }
  return [...origins];
}
