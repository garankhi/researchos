import { NextResponse, type NextRequest } from 'next/server';
import {
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_COOKIE_NAME,
  isLocale,
  routing,
  type Locale,
} from './i18n/routing';

/**
 * Locale routing for every request.
 *
 * The locale lives in a cookie, so the URL the user sees never carries
 * it: `/login`, not `/vi/login`. The proxy turns that into a locale the
 * server can render with:
 *
 * - the locale is read from the cookie, falling back to the
 *   `Accept-Language` header and then the default locale,
 * - the request is **rewritten** to `/<locale>/<path>`, which is the
 *   route the app actually has. The rewrite is internal — the browser
 *   keeps showing `/login`, but the server renders the `[locale]`
 *   segment with the right catalog,
 * - the cookie is written when it is missing, so the choice sticks.
 *
 * ## Why a rewrite and not a redirect
 *
 * A redirect would send the browser to `/vi/login`, and the locale would
 * be back in the URL. The rewrite keeps the URL clean while still giving
 * the server the locale as a route segment, which is what lets each
 * locale be prerendered instead of rendered per request.
 *
 * The matcher excludes Next.js internals, the API and any file with an
 * extension — otherwise the proxy would try to localise `favicon.ico`.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const locale = resolveLocale(request);

  // A path that already carries a locale prefix is left alone. This
  // matters for the internal rewrite below: without it, a rewritten
  // request would be rewritten a second time and the prefix would pile
  // up.
  if (hasLocalePrefix(pathname)) {
    return NextResponse.next();
  }

  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === '/' ? '' : pathname}`;

  // `clone()` carries the search string over, so a query survives the
  // rewrite.
  const response = NextResponse.rewrite(url);

  // The cookie is written only when it is absent or stale, so a request
  // that already agrees with the cookie does not pay for a `Set-Cookie`.
  const cookieLocale = request.cookies.get(LOCALE_COOKIE_NAME)?.value;

  if (cookieLocale !== locale) {
    response.cookies.set(LOCALE_COOKIE_NAME, locale, {
      maxAge: LOCALE_COOKIE_MAX_AGE,
      path: '/',
      sameSite: 'lax',
    });
  }

  return response;
}

/**
 * Reads the locale the request should be rendered in.
 *
 * The order is the cookie first — it holds the choice the user made —
 * then the `Accept-Language` header, which is only consulted while the
 * cookie is absent, and finally the default locale.
 */
function resolveLocale(request: NextRequest): Locale {
  const cookieLocale = request.cookies.get(LOCALE_COOKIE_NAME)?.value;

  if (cookieLocale && isLocale(cookieLocale)) {
    return cookieLocale;
  }

  return negotiateFromHeader(request) ?? routing.defaultLocale;
}

/**
 * Picks the locale the browser asked for.
 *
 * `Accept-Language` is a list of languages in order of preference, e.g.
 * `en-US,en;q=0.9`. The first entry that matches a supported locale
 * wins; a regional variant (`en-US`) matches its base language (`en`).
 */
function negotiateFromHeader(request: NextRequest): Locale | undefined {
  const header = request.headers.get('accept-language');

  if (!header) return undefined;

  const preferences = header
    .split(',')
    .map((part) => {
      const [tag, ...parameters] = part.trim().split(';');
      const quality = parameters
        .map((parameter) => parameter.trim())
        .find((parameter) => parameter.startsWith('q='))
        ?.slice(2);

      return { tag: tag.toLowerCase(), quality: quality ? Number(quality) : 1 };
    })
    .filter((preference) => preference.quality > 0)
    .sort((a, b) => b.quality - a.quality);

  for (const { tag } of preferences) {
    const exact = routing.locales.find(
      (locale) => locale.toLowerCase() === tag,
    );

    if (exact) return exact;

    // `en-US` falls back to `en`.
    const base = tag.split('-')[0];
    const byBase = routing.locales.find(
      (locale) => locale.toLowerCase() === base,
    );

    if (byBase) return byBase;
  }

  return undefined;
}

/**
 * Returns `true` when the path already starts with a locale segment.
 *
 * The check is on segment boundaries, so `/english` is not mistaken for
 * the `en` locale — only `/en` and `/en/...` are.
 */
function hasLocalePrefix(pathname: string): boolean {
  const segment = pathname.split('/')[1];

  return segment !== undefined && isLocale(segment);
}

export const config = {
  matcher: [
    /*
     * Match every path except:
     * - /api (backend routes)
     * - /_next (build output)
     * - paths with a file extension (static assets)
     */
    '/((?!api|_next|_vercel|.*\\..*).*)',
  ],
};
