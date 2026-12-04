/**
 * Resolves a backend-relative path against the configured API origin.
 *
 * The API answers with a *path* for every private object it serves — an
 * avatar, a chat attachment — and never with a bucket URL or a storage
 * key. The path is meaningless without the origin it belongs to, so the
 * client joins the two here.
 *
 * A path that is already absolute is returned unchanged: an API that
 * answers with a full URL needs no join, and rewriting it would break the
 * URL.
 */
export function resolveApiUrl(path: string | null | undefined): string | null {
  if (!path) return null;

  if (/^https?:\/\//i.test(path)) return path;

  const apiBase = (
    process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'
  ).replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;

  return `${apiBase}${normalizedPath}`;
}
