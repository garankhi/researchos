import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, fn, waitFor, within } from 'storybook/test';
import { AddResearchDrawer } from '@/features/identity';
import { AXIOS_INSTANCE } from '@/lib/axios-instance';
import type { ArticlePdfReader } from '../hooks/use-article-pdf-preview';
import { ArticleCreationBasics } from './article-creation-basics';
import { ArticleCreationDetails } from './article-creation-details';
import { ArticleCreationSuccess } from './article-creation-success';

const articleId = '73300f56-725f-441e-90b5-de66578dc2e1';
const userId = 'b1f0a5a2-4f2c-4c4f-9c4a-9d2b1f0a5a21';

/**
 * The researchers the people search answers with.
 *
 * The byline picker searches the platform's researchers, so the stories
 * need a search endpoint to answer — there is no network in Storybook.
 */
const researchers = [
  {
    entityType: 'RESEARCHER',
    entityId: '73300f56-725f-441e-90b5-de66578dc2e1',
    title: 'Minh An',
    authorsText: 'Minh An',
    avatarUrl: null,
  },
];
const water = {
  id: '12f85c47-e5a6-4f91-98de-2a2bb050b634',
  name: 'Water quality',
};
const hydrology = {
  id: 'e8355a6e-90dc-4eeb-9491-40adda292144',
  name: 'Hydrology',
};
const climate = {
  id: '779a0df6-bf38-43b2-a44d-c62ab5605ca5',
  name: 'Climate change',
};
const reader: ArticlePdfReader = {
  verify: async () => '11fd02c7-ac84-48ee-820f-092def668dce',
  readMetadata: async () => ({
    title: 'Water quality in the Mekong Delta',
    authorNames: ['Minh An'],
    publicationDate: '2025-11',
    abstract:
      'We assess seasonal changes in water quality in the Mekong Delta.',
  }),
};

/**
 * The articles the researcher owns.
 *
 * The linked-article picker lists the caller's own articles, so the
 * stories need the outputs endpoint to answer.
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

const meta = {
  title: 'Outputs/Article creation/Additional details',
  component: ArticleCreationDetails,
  parameters: { layout: 'fullscreen' },
  // The scope picker reads the groups and the projects of the caller, so the
  // stories need a query client. The queries are disabled, so they resolve
  // empty and the picker offers the personal scope only.
  decorators: [
    (Story) => (
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { enabled: false } } })
        }
      >
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: {
    outputType: 'ARTICLE',
    userId,
    suggestions: [water, hydrology],
    onBack: fn(),
    onSubmit: fn(),
  },
  /*
   * The byline picker searches the researchers, the topic picker searches
   * the taxonomy and the linked-article picker lists the caller's own
   * articles, so the stories need all three endpoints to answer — there
   * is no network in Storybook.
   */
  beforeEach() {
    const interceptor = AXIOS_INSTANCE.interceptors.request.use((config) => {
      if (config.url === '/search') {
        config.adapter = async () => ({
          config,
          data: {
            items: researchers,
            meta: {
              page: 1,
              limit: 20,
              total: researchers.length,
              totalPages: 1,
              hasPreviousPage: false,
              hasNextPage: false,
            },
          },
          status: 200,
          statusText: 'OK',
          headers: {},
        });
      }
      if (config.url === '/taxonomy/topics') {
        config.adapter = async () => ({
          config,
          data: {
            items: [water, hydrology, climate].map((topic) => ({
              id: topic.id,
              name: topic.name,
              isActive: true,
            })),
            meta: {
              page: 1,
              limit: 30,
              total: 3,
              totalPages: 1,
              hasPreviousPage: false,
              hasNextPage: false,
            },
          },
          status: 200,
          statusText: 'OK',
          headers: {},
        });
      }
      if (config.url === '/outputs') {
        config.adapter = async () => ({
          config,
          data: {
            items: ownArticles,
            meta: {
              page: 1,
              limit: 100,
              total: ownArticles.length,
              totalPages: 1,
              hasPreviousPage: false,
              hasNextPage: false,
            },
          },
          status: 200,
          statusText: 'OK',
          headers: {},
        });
      }
      return config;
    });
    return () => AXIOS_INSTANCE.interceptors.request.eject(interceptor);
  },
} satisfies Meta<typeof ArticleCreationDetails>;
export default meta;
type Story = StoryObj<typeof meta>;

export const SuggestedTopics: Story = {};

export const AddDetails: Story = {
  play: async ({ args, canvas, canvasElement, userEvent }) => {
    await userEvent.click(
      canvas.getByRole('radio', {
        name: /^(Not peer-reviewed|Chưa qua bình duyệt)$/,
      }),
    );
    await userEvent.type(
      canvas.getByRole('textbox', { name: /Journal name|Tên tạp chí/ }),
      'Mekong Research',
    );
    // The picker floats over the page, so its list is outside the canvas.
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await page.findByRole('button', { name: water.name }),
    );
    const search = canvas.getByRole('combobox', {
      name: /^(Topics|Chủ đề)$/,
    });
    await userEvent.type(search, 'Climate');
    await userEvent.click(
      await page.findByRole('option', { name: climate.name }),
    );
    await expect(
      canvas.getByRole('button', {
        name: /^(Remove topic|Gỡ chủ đề) Water quality$/,
      }),
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', {
        name: /^(Remove topic|Gỡ chủ đề) Water quality$/,
      }),
    );
    await userEvent.click(
      canvas.getByRole('button', { name: /^(Add Article|Thêm Bài báo)$/ }),
    );
    await expect(args.onSubmit).toHaveBeenCalledWith({
      peerReviewed: false,
      journal: 'Mekong Research',
      topicIds: [climate.id],
    });
  },
};

/**
 * A Dataset has no journal, no topics and no peer-review answer — it
 * keeps the abstract and may name the article it belongs to.
 */
export const DatasetDetails: Story = {
  args: { outputType: 'DATASET' },
  play: async ({ args, canvas, canvasElement, userEvent }) => {
    await expect(
      canvas.queryByRole('textbox', { name: /Journal name|Tên tạp chí/ }),
    ).not.toBeInTheDocument();
    await expect(
      canvas.queryByRole('combobox', { name: /^(Topics|Chủ đề)$/ }),
    ).not.toBeInTheDocument();
    await expect(
      canvas.queryByRole('radio', { name: /Peer-reviewed|Đã qua bình duyệt/ }),
    ).not.toBeInTheDocument();

    await userEvent.type(
      canvas.getByRole('textbox', { name: /^(Abstract|Tóm tắt)$/ }),
      'Water quality measurements, 2019–2024',
    );

    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole('combobox', {
        name: /^(Search your articles|Tìm trong các bài báo của bạn)$/,
      }),
    );
    await userEvent.click(
      await page.findByRole('option', {
        name: /Water quality in the Mekong Delta/,
      }),
    );

    await userEvent.click(
      canvas.getByRole('button', { name: /^(Add Dataset|Thêm Bộ dữ liệu)$/ }),
    );
    await expect(args.onSubmit).toHaveBeenCalledWith({
      abstract: 'Water quality measurements, 2019–2024',
      linkedArticleId: ownArticles[0].id,
    });
  },
};

/**
 * A Software keeps the abstract, may name the article it belongs to and
 * carries the repository it lives in.
 */
export const SoftwareDetails: Story = {
  args: { outputType: 'SOFTWARE' },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.type(
      canvas.getByRole('textbox', {
        name: /^(Repository URL|Đường dẫn kho mã)$/,
      }),
      'https://github.com/lab/mekong-tools',
    );
    await userEvent.click(
      canvas.getByRole('button', {
        name: /^(Add Software|Thêm Phần mềm)$/,
      }),
    );
    await expect(args.onSubmit).toHaveBeenCalledWith({
      repositoryUrl: 'https://github.com/lab/mekong-tools',
    });
  },
};

/**
 * A Patent stands on its own: it keeps the abstract and names no article.
 */
export const PatentDetails: Story = {
  args: { outputType: 'PATENT' },
  play: async ({ args, canvas, userEvent }) => {
    await expect(
      canvas.queryByRole('combobox', {
        name: /^(Search your articles|Tìm trong các bài báo của bạn)$/,
      }),
    ).not.toBeInTheDocument();
    await expect(
      canvas.queryByRole('textbox', {
        name: /^(Repository URL|Đường dẫn kho mã)$/,
      }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      canvas.getByRole('button', { name: /^(Add Patent|Thêm Bằng sáng chế)$/ }),
    );
    await expect(args.onSubmit).toHaveBeenCalledWith({});
  },
};

export const SkipDetails: Story = {
  args: { suggestedAbstract: 'Suggested abstract from the PDF' },
  play: async ({ args, canvas, canvasElement, userEvent }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await page.findByRole('button', { name: water.name }),
    );
    await userEvent.click(
      canvas.getByRole('button', { name: /^(Skip details|Bỏ qua chi tiết)$/ }),
    );
    await expect(args.onSubmit).toHaveBeenCalledWith({});
  },
};

export const SuggestionsUnavailable: Story = {
  args: { suggestions: [], suggestionsUnavailable: true },
  globals: { locale: 'vi', viewport: { value: 'mobile1' } },
  play: async ({ args, canvas, canvasElement, userEvent }) => {
    /*
     * Two fields report their state with a live region: the topic
     * suggestions and the records the work may report. So the
     * suggestion is named rather than taken as the only one.
     */
    const suggestion = canvas.getByText(/Hiện chưa lấy được gợi ý/);
    await expect(suggestion).toBeVisible();
    await expect(suggestion).toHaveAttribute('role', 'status');
    // The picker floats over the page, so its list is outside the canvas.
    const page = within(canvasElement.ownerDocument.body);
    const search = canvas.getByRole('combobox', { name: 'Chủ đề' });
    await userEvent.click(search);
    await userEvent.type(search, 'Hydrology');
    const option = await page.findByRole('option', { name: hydrology.name });
    await waitFor(() => expect(option).toBeVisible());
    await userEvent.click(option);
    await userEvent.click(canvas.getByRole('button', { name: 'Thêm Bài báo' }));
    await expect(args.onSubmit).toHaveBeenCalledWith({
      topicIds: [hydrology.id],
    });
  },
};

export const CompleteFlow: Story = {
  render: function ArticleCreationPreview(args) {
    const [step, setStep] = useState<
      'drawer' | 'basics' | 'details' | 'success'
    >('drawer');
    const [draft, setDraft] =
      useState<
        Parameters<
          React.ComponentProps<typeof ArticleCreationBasics>['onContinue']
        >[0]
      >();
    const [hasOptionalDetails, setHasOptionalDetails] = useState(false);

    if (step === 'drawer')
      return <AddResearchDrawer onSelectArticle={() => setStep('basics')} />;
    if (step === 'success')
      return (
        <ArticleCreationSuccess
          outputId={articleId}
          addedAt="2026-11-21T09:00:00Z"
          hasOptionalDetails={hasOptionalDetails}
          onAddMore={() => {
            setDraft(undefined);
            setStep('drawer');
          }}
        />
      );

    return (
      <>
        <div hidden={step !== 'basics'}>
          <ArticleCreationBasics
            reader={reader}
            outputType="ARTICLE"
            scope={{ scopeType: 'PERSONAL' }}
            onScopeChange={() => {}}
            onContinue={(values) => {
              setDraft(values);
              setStep('details');
            }}
          />
        </div>
        {draft && (
          <div hidden={step !== 'details'}>
            <ArticleCreationDetails
              {...args}
              suggestedAbstract={draft.suggestedAbstract}
              onBack={() => setStep('basics')}
              onSubmit={(details) => {
                args.onSubmit(details);
                setHasOptionalDetails(Object.keys(details).length > 0);
                setStep('success');
              }}
            />
          </div>
        )}
      </>
    );
  },
};

export const FromDrawerToSuccess: Story = {
  render: CompleteFlow.render,
  play: async ({ args, canvas, canvasElement, userEvent }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: /Add new|Thêm mới/ }),
    );
    const drawer = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog'),
    );
    await userEvent.click(
      drawer.getByRole('button', {
        name: /Published research|Công trình đã xuất bản/,
      }),
    );
    await userEvent.click(
      drawer.getByRole('button', { name: /^(Article|Bài báo)$/ }),
    );
    await userEvent.click(
      await canvas.findByRole('button', { name: /^(Skip|Bỏ qua)$/ }),
    );
    await userEvent.type(
      canvas.getByRole('textbox', { name: /^(Title|Tiêu đề)/ }),
      'Mekong Delta research',
    );
    await userEvent.type(
      canvas.getByPlaceholderText(/Search for an author|Tìm tác giả/),
      'Minh',
    );
    // The picker floats over the page, so its list is outside the canvas.
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole('option', { name: /Minh An/ }));
    await userEvent.type(
      canvas.getByRole('textbox', { name: /^(Year|Năm)/ }),
      '2025',
    );
    await userEvent.click(
      canvas.getByRole('button', { name: /^(Continue|Tiếp tục)$/ }),
    );
    await userEvent.type(
      await canvas.findByRole('textbox', { name: /^(Abstract|Tóm tắt)$/ }),
      'Research in the Mekong Delta',
    );
    await userEvent.click(
      canvas.getByRole('button', { name: /^(Back|Quay lại)$/ }),
    );
    await expect(
      canvas.getByRole('textbox', { name: /^(Title|Tiêu đề)/ }),
    ).toHaveValue('Mekong Delta research');
    await userEvent.click(
      canvas.getByRole('button', { name: /^(Continue|Tiếp tục)$/ }),
    );
    await expect(
      await canvas.findByRole('textbox', { name: /^(Abstract|Tóm tắt)$/ }),
    ).toHaveValue('Research in the Mekong Delta');
    await userEvent.click(
      canvas.getByRole('button', { name: /^(Skip details|Bỏ qua chi tiết)$/ }),
    );
    await expect(
      await canvas.findByRole('heading', {
        name: /Your Article has been published|Đã thêm Bài báo/,
      }),
    ).toBeVisible();
    await expect(
      canvas.getByText(/Optional details skipped|Đã bỏ qua thông tin bổ sung/),
    ).toBeVisible();
    await expect(args.onSubmit).toHaveBeenCalledWith({});
  },
};
