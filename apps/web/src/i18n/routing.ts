import { defineRouting } from 'next-intl/routing';

/**
 * Name of the cookie that holds the active locale.
 *
 * The proxy writes this cookie and the client writes it when the user
 * switches language, so both sides read the name from here — a cookie
 * that the two sides spell differently is a cookie only one of them
 * sees.
 */
export const LOCALE_COOKIE_NAME = 'NEXT_LOCALE';

/**
 * How long the locale cookie lives, in seconds.
 *
 * A year: a language preference is durable, and the user should not have
 * to pick it again after a short break.
 */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * Routing configuration for ResearchOS.
 *
 * The locale lives in a **cookie**, not in the URL. That means:
 * - URLs stay clean (`/login`, not `/vi/login`),
 * - the language survives a reload and follows the user across pages,
 * - a shared link opens in the reader's own language rather than the
 *   sender's.
 *
 * This app is used internally, so there is no SEO requirement for a page
 * to be addressable in more than one language. One URL per page is the
 * whole point of the change.
 *
 * ## Why the `[locale]` segment is still there
 *
 * The route tree keeps a `[locale]` segment even though the URL does not
 * show one. The proxy **rewrites** `/login` to `/vi/login` before the
 * route renders, so the segment is an implementation detail the browser
 * never sees.
 *
 * It has to stay a segment, because the locale decides which catalog the
 * server renders with. A cookie is a request-time value, so a route that
 * read the cookie directly could not be prerendered — every page would
 * have to be rendered per request. As a route segment the locale is
 * known ahead of time, so each locale is prerendered on its own and the
 * proxy picks the right one.
 */
export const routing = defineRouting({
  locales: ['vi', 'en'],
  defaultLocale: 'vi',
  localePrefix: 'always',
  // The cookie is the source of truth for the active locale. The proxy
  // reads it, and the client writes it when the user switches language.
  localeCookie: {
    name: LOCALE_COOKIE_NAME,
    maxAge: LOCALE_COOKIE_MAX_AGE,
    sameSite: 'lax',
    path: '/',
  },
});

export type Locale = (typeof routing.locales)[number];

/**
 * Narrows an arbitrary string to a supported locale.
 *
 * The value can come from a cookie, a header or a URL segment, none of
 * which are guaranteed to hold a supported locale. This guard turns an
 * unexpected value into a fallback instead of a runtime error.
 */
export function isLocale(value: string): value is Locale {
  return (routing.locales as readonly string[]).includes(value);
}

/**
 * Human readable name of a locale, in that locale.
 *
 * A language switcher shows the names in the languages themselves: someone
 * who reads Vietnamese should see "Tiếng Việt", not "Vietnamese".
 */
export const LOCALE_LABELS: Record<Locale, string> = {
  vi: 'Tiếng Việt',
  en: 'English',
};
