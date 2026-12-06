import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { AXIOS_INSTANCE } from '@/lib/axios-instance';
import { OutputLinkedArticleField } from './output-linked-article-field';

const userId = 'b1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a21';

/**
 * The articles the researcher owns.
 *
 * The picker lists the caller's own articles, so the stories need the
 * outputs endpoint to answer — there is no network in Storybook.
 */
const ownArticles = [
  {
    id: 'e1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a31',
    doi: '10.1234/mekong-water',
    ownerId: userId,
    currentRevision: { title: 'Water quality in the Mekong Delta' },
  },
  {
    id: 'e1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a32',
    doi: null,
    ownerId: userId,
    currentRevision: { title: 'Seasonal flooding records, 2019–2024' },
  },
];

/**
 * What the outputs endpoint answers with.
 *
 * The stories set the mode before the story renders, and the single
 * interceptor reads it when the request comes in — so every story sees
 * a real request rather than a mock of the hook.
 */
type OutputsMode = 'articles' | 'empty' | 'loading' | 'failed';
let mode: OutputsMode = 'articles';

/**
 * The answer of the outputs endpoint for the current mode.
 */
function outputsPage(items: unknown[]) {
  return {
    items,
    meta: {
      page: 1,
      limit: 100,
      total: items.length,
      totalPages: 1,
      hasPreviousPage: false,
      hasNextPage: false,
    },
  };
}

const meta = {
  title: 'Outputs/Linked article picker',
  component: OutputLinkedArticleField,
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
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: {
    userId,
    value: undefined,
    onChange: fn(),
  },
  beforeEach() {
    mode = 'articles';
    const interceptor = AXIOS_INSTANCE.interceptors.request.use((config) => {
      if (config.url !== '/outputs') return config;

      if (mode === 'loading') {
        // The request never settles, so the picker stays in its loading
        // state for the length of the story.
        config.adapter = () => new Promise(() => undefined);
        return config;
      }

      if (mode === 'failed') {
        config.adapter = async () => {
          throw new Error('The network is down.');
        };
        return config;
      }

      config.adapter = async () => ({
        config,
        data: outputsPage(mode === 'empty' ? [] : ownArticles),
        status: 200,
        statusText: 'OK',
        headers: {},
      });
      return config;
    });
    return () => AXIOS_INSTANCE.interceptors.request.eject(interceptor);
  },
} satisfies Meta<typeof OutputLinkedArticleField>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The picker offers the articles of the researcher and nothing else.
 */
export const WithOwnArticles: Story = {
  play: async ({ canvas, canvasElement }) => {
    // The picker floats over the page, so its list is outside the canvas.
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.type(
      canvas.getByRole('combobox', { name: /Search your articles/ }),
      'W',
    );
    const option = await page.findByRole('option', {
      name: /Water quality in the Mekong Delta/,
    });
    // The popup fades in, so the row is in the DOM before it shows.
    await waitFor(() => expect(option).toBeVisible());
    await expect(
      page.getByRole('option', { name: /Seasonal flooding records/ }),
    ).toBeVisible();
  },
};

/**
 * A researcher with no article yet has nothing to link, and the picker
 * says so rather than showing an empty box.
 */
export const NoArticles: Story = {
  beforeEach() {
    mode = 'empty';
  },
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.type(
      canvas.getByRole('combobox', { name: /Search your articles/ }),
      'W',
    );
    await expect(
      await page.findByText('You have no articles to link yet.'),
    ).toBeVisible();
  },
};

/**
 * The list is on its way, so the picker waits.
 */
export const Loading: Story = {
  beforeEach() {
    mode = 'loading';
  },
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.type(
      canvas.getByRole('combobox', { name: /Search your articles/ }),
      'W',
    );
    await expect(await page.findByText('Loading your articles…')).toBeVisible();
  },
};

/**
 * The request failed. The picker says so and the researcher may still
 * continue without a linked article.
 */
export const Failed: Story = {
  beforeEach() {
    mode = 'failed';
  },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText(
        'Your articles could not be loaded. You can still continue without a linked article.',
      ),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Try again' }),
    ).toBeVisible();
  },
};

/**
 * The chosen article is shown, and it can be taken back.
 */
export const Selected: Story = {
  args: { value: ownArticles[0].id },
  play: async ({ canvas, args }) => {
    await expect(
      await canvas.findByText('Water quality in the Mekong Delta'),
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Clear the linked article' }),
    );
    await expect(args.onChange).toHaveBeenCalledWith(undefined);
  },
};
