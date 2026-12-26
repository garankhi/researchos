import type { StorybookConfig } from '@storybook/nextjs-vite';

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  addons: ['@storybook/addon-a11y', '@storybook/addon-vitest'],
  framework: '@storybook/nextjs-vite',
  staticDirs: ['../public'],
  viteFinal(config) {
    config.optimizeDeps ??= {};
    config.optimizeDeps.include = [
      ...(config.optimizeDeps.include ?? []),
      'next-intl/navigation',
      'react-hook-form',
      // The group's flow reaches the taxonomy picker, which virtualizes
      // its rows. A dep that is discovered mid-run makes Vite reload the
      // page under the test, which fails the story for no reason.
      '@tanstack/react-virtual',
    ];
    // The encoder finds its .wasm file next to its own module, so Vite must
    // not move that module into the bundle of optimized dependencies.
    config.optimizeDeps.exclude = [
      ...(config.optimizeDeps.exclude ?? []),
      '@jsquash/webp',
    ];
    return config;
  },
};

export default config;
