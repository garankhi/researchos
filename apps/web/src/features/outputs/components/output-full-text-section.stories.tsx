import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, fn, userEvent } from 'storybook/test';
import { AXIOS_INSTANCE } from '@/lib/axios-instance';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import { OutputFullTextSection } from './output-full-text-section';

const outputId = '73300f56-725f-441e-90b5-de66578dc2e1';
const revisionId = '5b1d0b1e-9f1a-4f0e-9d7c-2a9a0b1c2d3e';

/**
 * The works this one is linked to.
 *
 * The tab reads the work's own links, so the stories need the links
 * endpoint to answer — there is no network in Storybook.
 */
const links = [
  {
    id: 'link-1',
    otherOutputId: 'e1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a31',
    linkType: 'LINKED_ARTICLE',
    direction: 'SOURCE',
    otherTitle: 'Water quality in the Mekong Delta',
    otherDoi: '10.1234/mekong-water',
    createdBy: null,
    note: null,
    createdAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'link-2',
    otherOutputId: 'e1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a32',
    linkType: 'LINKED_ARTICLE',
    direction: 'SOURCE',
    otherTitle: 'Seasonal flooding records, 2019–2024',
    otherDoi: null,
    createdBy: null,
    note: null,
    createdAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'link-3',
    otherOutputId: 'e1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a33',
    linkType: 'PREPRINT_OF',
    direction: 'SOURCE',
    otherTitle: 'A preprint of the same work',
    otherDoi: null,
    createdBy: null,
    note: null,
    createdAt: '2026-12-01T00:00:00Z',
  },
];

/**
 * The linked works, as the detail endpoint answers them.
 *
 * The card draws the whole work, so each linked work needs its own
 * detail payload.
 */
const linkedOutputs: Record<string, unknown> = {
  'e1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a31': {
    id: 'e1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a31',
    doi: '10.1234/mekong-water',
    ownerId: 'b1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a21',
    sharingStatus: 'SHARED',
    scopeType: 'PERSONAL',
    audience: 'FPTU_COMMUNITY',
    canChangeVisibility: false,
    firstSharedAt: '2026-05-02T00:00:00Z',
    group: null,
    authors: [
      {
        id: 'author-1',
        outputId: 'e1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a31',
        userId: 'b1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a21',
        authorNameString: 'Tran Thi Lan',
        authorAvatarUrl: null,
        authorOrder: 1,
        isCorrespondingAuthor: true,
      },
    ],
    topics: [
      {
        topicId: 'topic-1',
        topicName: 'Water quality',
        subfieldId: 'subfield-1',
        subfieldName: 'Environmental science',
        fieldId: 'field-1',
        fieldName: 'Earth and environmental sciences',
      },
    ],
    currentRevision: {
      id: 'revision-1',
      outputId: 'e1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a31',
      revisionNo: 1,
      title: 'Water quality in the Mekong Delta',
      abstract:
        'A four-year survey of the water quality of the Mekong Delta, and what it says about the farming practices along its banks.',
      venue: 'Journal of Water Resources',
      publisher: 'Vietnam Academy of Science and Technology',
      publicationYear: 2025,
      publicationDate: '2025-06-01',
      publicationStatus: 'PUBLISHED',
      outputType: 'ARTICLE',
      volume: '12',
      issue: '3',
      pages: '44–59',
      peerReviewed: true,
      externalUrl: 'https://example.org/mekong',
      releasedAt: '2025-06-04T00:00:00Z',
      createdAt: '2025-05-01T00:00:00Z',
    },
  },
  'e1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a32': {
    id: 'e1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a32',
    doi: null,
    ownerId: 'b1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a21',
    sharingStatus: 'SHARED',
    scopeType: 'PERSONAL',
    audience: 'FPTU_COMMUNITY',
    canChangeVisibility: false,
    firstSharedAt: '2026-11-02T00:00:00Z',
    group: null,
    authors: [
      {
        id: 'author-2',
        outputId: 'e1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a32',
        userId: 'b1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a21',
        authorNameString: 'Tran Thi Lan',
        authorAvatarUrl: null,
        authorOrder: 1,
        isCorrespondingAuthor: true,
      },
    ],
    topics: [],
    currentRevision: {
      id: 'revision-2',
      outputId: 'e1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a32',
      revisionNo: 1,
      title: 'Seasonal flooding records, 2019–2024',
      abstract:
        'Six years of flood records for the Mekong Delta, collected by the field stations of the lower basin.',
      venue: null,
      publisher: 'Mekong River Commission',
      publicationYear: 2026,
      publicationDate: null,
      publicationStatus: 'PUBLISHED',
      outputType: 'DATASET',
      volume: null,
      issue: null,
      pages: null,
      peerReviewed: null,
      externalUrl: null,
      releasedAt: '2026-11-04T00:00:00Z',
      createdAt: '2026-11-01T00:00:00Z',
    },
  },
};

/**
 * The section of a work that holds the full text and the linked works.
 */
const meta = {
  title: 'Outputs/Full text and linked works',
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
  beforeEach() {
    const interceptor = AXIOS_INSTANCE.interceptors.request.use((config) => {
      if (config.url === `/outputs/${outputId}/links`) {
        config.adapter = async () => ({
          config,
          data: links,
          status: 200,
          statusText: 'OK',
          headers: {},
        });
      }
      const id = (config.url ?? '').replace(/^\/outputs\//, '');
      const linked = linkedOutputs[id];
      if (linked) {
        config.adapter = async () => ({
          config,
          data: linked,
          status: 200,
          statusText: 'OK',
          headers: {},
        });
      }
      return config;
    });
    return () => AXIOS_INSTANCE.interceptors.request.eject(interceptor);
  },
} satisfies Meta<typeof OutputFullTextSection>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The section opens on the full text, and the linked works are one
 * click away.
 */
export const FullTextAndLinkedWorks: Story = {
  play: async ({ canvas }) => {
    const fullText = canvas.getByRole('tab', { name: 'Full text' });
    const linkedWorks = canvas.getByRole('tab', { name: 'Linked works' });

    await expect(fullText).toHaveAttribute('aria-selected', 'true');
    await expect(linkedWorks).toHaveAttribute('aria-selected', 'false');

    await userEvent.click(linkedWorks);

    await expect(linkedWorks).toHaveAttribute('aria-selected', 'true');
    /*
     * The tab panel is named by the tab that shows it; the panel itself
     * carries no title of its own.
     */
    await expect(canvas.getByRole('tabpanel')).toBeVisible();
    await expect(
      canvas.getByRole('heading', { name: 'Water quality in the Mekong Delta' }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: 'DOI: 10.1234/mekong-water' }),
    ).toBeVisible();
    await expect(
      canvas.getByText(
        'Journal of Water Resources · Vietnam Academy of Science and Technology',
      ),
    ).toBeVisible();
    await expect(
      canvas.getByRole('heading', { name: 'Seasonal flooding records, 2019–2024' }),
    ).toBeVisible();
    /*
     * A link of another type is not about the works this one belongs
     * to, so it does not belong on the tab.
     */
    await expect(canvas.queryByText('A preprint of the same work')).toBeNull();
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

    const linkedWorks = canvas.getByRole('tab', { name: 'Linked works' });
    await expect(linkedWorks).toHaveAttribute('aria-selected', 'true');
    await expect(linkedWorks).toHaveFocus();

    await userEvent.keyboard('{ArrowLeft}');
    await expect(fullText).toHaveAttribute('aria-selected', 'true');
  },
};
