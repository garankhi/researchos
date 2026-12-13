import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
    // Several specs spawn a child process to parse PDFs, which run at ~1-2s
    // alone but exceed vitest's 5s default when the whole workspace suite
    // runs concurrently. Timeouts only cap runtime, so a generous default
    // is safe; specs that need a longer budget still override it inline.
    testTimeout: 30_000,
  },
});
