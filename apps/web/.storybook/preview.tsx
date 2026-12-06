import type { Preview } from '@storybook/nextjs-vite';
import { NextIntlClientProvider } from 'next-intl';
import { ChakraThemeProvider } from '../src/components/providers/theme-provider';
import { LOCALE_LABELS, isLocale, routing } from '../src/i18n/routing';
import en from '../src/messages/en.json';
import vi from '../src/messages/vi.json';
import { fontVariableClasses } from '../src/theme/fonts';

const messages = { en, vi };

/*
 * The styles that make a component settle at once.
 *
 * Chakra's overlays fade in from `opacity: 0`, so an overlay is in the
 * DOM for a moment before it is visible. A test that finds the element
 * and immediately asserts on its visibility can catch that moment and
 * fail, which is a race against the animation rather than a fault in
 * the component.
 *
 * The animations are removed for the test run only. The interactive
 * Storybook keeps them, because there they are the thing being looked
 * at.
 */
const settleStyles = `
  *,
  *::before,
  *::after {
    animation-duration: 0s !important;
    animation-delay: 0s !important;
    transition-duration: 0s !important;
    transition-delay: 0s !important;
  }
`;

const preview: Preview = {
  globalTypes: {
    locale: {
      description: 'ResearchOS language',
      toolbar: {
        icon: 'globe',
        items: routing.locales.map((value) => ({
          value,
          title: LOCALE_LABELS[value],
        })),
        dynamicTitle: true,
      },
    },
    colorMode: {
      description: 'ResearchOS color scheme',
      toolbar: {
        icon: 'paintbrush',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: {
    locale: routing.defaultLocale,
    colorMode: 'light',
  },
  parameters: {
    a11y: { test: 'error' },
    nextjs: { appDirectory: true },
  },
  decorators: [
    (Story, { globals }) => {
      const locale = isLocale(globals.locale)
        ? globals.locale
        : routing.defaultLocale;
      const colorMode = globals.colorMode === 'dark' ? 'dark' : 'light';
      const root = document.documentElement;

      // Portaled content inherits the iframe's locale and color mode.
      root.lang = locale;
      root.classList.remove('light', 'dark');
      root.classList.add(...fontVariableClasses, colorMode);
      root.style.colorScheme = colorMode;

      /*
       * The animations are removed while the tests run, so a component
       * is visible as soon as it is in the DOM. The interactive
       * Storybook keeps them, because there they are the thing being
       * looked at.
       */
      if (import.meta.env.VITEST) {
        const style = document.createElement('style');
        style.dataset.storybookSettle = 'true';
        style.textContent = settleStyles;
        document.head.append(style);
      }

      return (
        <ChakraThemeProvider>
          <NextIntlClientProvider locale={locale} messages={messages[locale]}>
            <Story />
          </NextIntlClientProvider>
        </ChakraThemeProvider>
      );
    },
  ],
};

export default preview;
