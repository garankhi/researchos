import { createNavigation } from 'next-intl/navigation';
import { routing } from './routing';

/**
 * Locale-aware navigation helpers.
 *
 * Use these instead of `next/link` and `next/navigation`:
 *
 * - `Link` writes the path the app actually serves, so a link does not
 *   point at a page that does not exist.
 * - `useRouter` and `usePathname` speak the same dialect, so the path a
 *   hook returns is the path a link writes.
 *
 * The helpers are created from the same `routing` config the proxy uses, so
 * the two can never disagree about which locales exist.
 *
 * ## Why the links have no locale in them
 *
 * `routing.localePrefix` is `'always'`, because the route tree needs the
 * locale as a segment. But the user's URL does not carry it — the proxy
 * rewrites `/about` to `/vi/about` before the route renders, and the
 * browser only ever sees `/about`.
 *
 * The helpers below therefore behave as if the prefix were `'never'`:
 * `Link` writes `/about`, `usePathname()` returns `/about`, and the
 * router pushes `/about`. The locale rides along in the cookie.
 */
const navigation = createNavigation({
  ...routing,
  localePrefix: 'never',
});

export const { Link, redirect, usePathname, useRouter, getPathname } =
  navigation;
