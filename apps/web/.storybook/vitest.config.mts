import { fileURLToPath } from 'node:url';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  cacheDir: 'node_modules/.vite-storybook-test',
  plugins: [
    storybookTest({
      configDir: fileURLToPath(new URL('.', import.meta.url)),
      storybookScript: 'pnpm storybook',
    }),
  ],
  test: {
    name: 'storybook',
    /*
     * The stories run in a real browser, so they are slower than the
     * node tests, and the whole suite runs the files in parallel. A
     * story that walks the whole article creation flow takes a couple
     * of seconds on its own and considerably longer when it competes
     * with the rest of the suite for the machine.
     *
     * Vitest's browser mode defaults to 15 seconds, which is enough for
     * a fast machine and not enough for this one. The timeout is raised
     * rather than left to fail the longest flow.
     */
    testTimeout: 60_000,
    browser: {
      enabled: true,
      headless: true,
      // Windows can reserve Vitest's default port (63315) for Hyper-V.
      api: { host: '127.0.0.1', port: 6010 },
      provider: playwright(),
      instances: [{ browser: 'chromium' }],
    },
  },
});
