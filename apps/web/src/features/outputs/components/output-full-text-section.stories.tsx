import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, fn, userEvent } from 'storybook/test';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import { OutputFullTextSection } from './output-full-text-section';

const outputId = '73300f56-725f-441e-90b5-de66578dc2e1';
const revisionId = '5b1d0b1e-9f1a-4f0e-9d7c-2a9a0b1c2d3e';

/**
 * The section of a work that holds the full text.
 */
const meta = {
  title: 'Outputs/Full text',
  component: OutputFullTextSection,
  parameters: { layout: 'fullscreen' },
  globals: { locale: 'en' },
  decorators: [
    (Story) => (
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { retry: false } },
          })
        }
      >
        <SnackbarProvider>
          <Story />
        </SnackbarProvider>
      </QueryClientProvider>
    ),
  ],
  args: {
    outputId,
    revisionId,
    files: [],
    canManageArticle: false,
    isFilesLoading: false,
    isFilesFailed: false,
    onRetryFiles: fn(),
    requestableFiles: [],
    onRequestFileAccess: fn(async () => undefined),
    onDownloadError: fn(),
  },
} satisfies Meta<typeof OutputFullTextSection>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The section opens on the full text.
 *
 * The works this one is linked to have their own tab in the page's tab
 * list, so the section holds the full text alone.
 */
export const FullText: Story = {
  play: async ({ canvas }) => {
    const fullText = canvas.getByRole('tab', { name: 'Full text' });

    await expect(fullText).toHaveAttribute('aria-selected', 'true');
    /*
     * The linked works are not repeated here — they live in the page's
     * own tab list, next to Overview and History.
     */
    await expect(
      canvas.queryByRole('tab', { name: 'Linked works' }),
    ).toBeNull();
  },
};

/**
 * The tab list moves with the arrow keys, the way a tab list is
 * expected to behave.
 */
export const KeyboardNavigation: Story = {
  play: async ({ canvas }) => {
    const fullText = canvas.getByRole('tab', { name: 'Full text' });
    fullText.focus();
    await userEvent.keyboard('{ArrowRight}');

    await expect(fullText).toHaveAttribute('aria-selected', 'true');
    await expect(fullText).toHaveFocus();
  },
};
