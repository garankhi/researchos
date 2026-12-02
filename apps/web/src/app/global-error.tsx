'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import en from '@/messages/en.json';
import vi from '@/messages/vi.json';
import { isLocale, LOCALE_COOKIE_NAME, routing } from '@/i18n/routing';

/**
 * Global error boundary.
 *
 * Replaces the root layout entirely when the root layout itself fails, so
 * this component MUST render its own <html> and <body> tags. It also does
 * not inherit global styles, so the theme toggle class on <html> is not
 * applied here.
 *
 * Because the root layout is replaced, the `NextIntlClientProvider` from
 * the layout is gone too. This component mounts its own provider so the
 * copy is still readable instead of showing raw message ids.
 *
 * The locale is read from the cookie in the browser: the root layout that
 * would have supplied it is exactly what failed, but the cookie is still
 * there and it names the language the user picked.
 */
export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    // Replace with your error reporting service.
    console.error(error);
  }, [error]);

  const locale = useSyncExternalStore(
    subscribeToNothing,
    readLocaleCookie,
    readDefaultLocale,
  );
  const catalogs = { en, vi } as const;

  return (
    <html lang={locale}>
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily:
            'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        }}
      >
        <NextIntlClientProvider locale={locale} messages={catalogs[locale]}>
          <GlobalErrorCopy onRetry={() => retry()} />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

/**
 * The cookie cannot change while the error screen is up, so there is
 * nothing to subscribe to. The snapshot is read on every render instead.
 */
function subscribeToNothing() {
  return () => {};
}

/**
 * Reads the locale cookie from `document.cookie`.
 *
 * Returns the default locale when the cookie is absent or holds a value
 * that is not a supported locale.
 */
function readLocaleCookie() {
  if (typeof document === 'undefined') return routing.defaultLocale;

  const match = document.cookie
    .split('; ')
    .find((entry) => entry.startsWith(`${LOCALE_COOKIE_NAME}=`));

  if (!match) return routing.defaultLocale;

  const value = decodeURIComponent(match.slice(LOCALE_COOKIE_NAME.length + 1));

  return isLocale(value) ? value : routing.defaultLocale;
}

/**
 * The server has no cookie to read here — the layout that would have
 * supplied the locale is the thing that failed.
 */
function readDefaultLocale() {
  return routing.defaultLocale;
}

/**
 * The copy of the global error state.
 *
 * Split into its own component because `useTranslations` is a hook and
 * cannot be called in the same component that provides the context.
 */
function GlobalErrorCopy({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('errors');
  const tCommon = useTranslations('common');

  return (
    <main style={{ maxWidth: '38rem', padding: '1rem', textAlign: 'center' }}>
      <h1>{t('globalTitle')}</h1>
      <p>{t('globalDescription')}</p>
      <button type="button" onClick={onRetry}>
        {tCommon('retry')}
      </button>
    </main>
  );
}
