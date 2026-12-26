import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, within } from 'storybook/test';
import { EvidenceResults } from './assistant-sources';

const meta = {
  title: 'Assistant/EvidenceResults',
  component: EvidenceResults,
  decorators: [
    (Story) => (
      <QueryClientProvider client={new QueryClient()}>
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: {
    id: 'msg-1',
    account: 'user-1',
    evidence: true,
  },
} satisfies Meta<typeof EvidenceResults>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EmptyWithExplanation: Story = {
  args: {
    data: {
      answer:
        'No visible groups or projects currently focus on quantum submarines. Try browsing broader engineering labs.',
      sources: [],
      notice: 'empty',
      steps: [
        {
          id: 's1',
          kind: 'searching',
          status: 'done',
          durationMs: 120,
          detail: { resultCount: 0 },
        },
        {
          id: 's2',
          kind: 'synthesizing',
          status: 'done',
          durationMs: 340,
          detail: { resultCount: 0 },
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText(/No visible groups or projects currently focus on/),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: /Copy|Sao chép/i }),
    ).toBeVisible();
    await expect(
      canvas.queryByText(/No visible matches|Không tìm thấy kết quả/i),
    ).not.toBeInTheDocument();
  },
};

const lab = '30000000-0000-4000-8000-000000000001';

/** Each citation of a lab opens the tab that shows what the sentence says. */
export const LabCitationsOpenTheirTab: Story = {
  args: {
    data: {
      answer:
        'It has **2 members** [1], see `x[1]`.\n\n| Call | Source |\n| --- | --- |\n| Technician | [1] |\n\n- It is a lab [1]',
      sources: [{ id: lab, kind: 'GROUP', title: 'Imaging', excerpt: '' }],
      citationTabs: ['members', 'overview', 'opportunities', 'overview'],
    },
  },
  play: async ({ canvas }) => {
    await expect(
      canvas
        .getAllByRole('link', { name: '[1] Imaging' })
        .map((link) => link.getAttribute('href')?.split('/groups/')[1]),
    ).toEqual([`${lab}?tab=members`, `${lab}?tab=opportunities`, lab]);
  },
};

/** Answers saved before the tabs were stored still open the lab. */
export const LabCitationsWithoutTabs: Story = {
  args: {
    data: {
      answer: 'It has 2 members [1].',
      sources: LabCitationsOpenTheirTab.args!.data!.sources,
    },
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('link', { name: '[1] Imaging' }),
    ).toHaveAttribute('href', expect.stringMatching(new RegExp(`${lab}$`)));
  },
};

export const EmptyWithoutExplanation: Story = {
  args: {
    data: {
      answer: '',
      sources: [],
      notice: 'empty',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText(/No visible matches|Không tìm thấy kết quả/i),
    ).toBeVisible();
  },
};

export const IncompleteComparison: Story = {
  args: {
    data: {
      answer: '',
      notice: 'empty',
      sources: [
        {
          kind: 'OUTPUT',
          id: 'paper-2',
          title: 'Coastal Dynamics',
          excerpt: 'A study of estuaries.',
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Coastal Dynamics')).toBeVisible();
    await expect(canvas.getByRole('status')).toHaveTextContent(
      /only some of the requested papers|chỉ tìm thấy một phần/i,
    );
    await expect(
      canvas.queryByText(/No visible matches|Không tìm thấy kết quả/i),
    ).not.toBeInTheDocument();
  },
};

export const UnsupportedWithExplanation: Story = {
  args: {
    data: {
      answer:
        'Personal reading history is not tracked in ResearchOS analytics.',
      sources: [],
      notice: 'unsupported',
      steps: [
        {
          id: 's1',
          kind: 'analyzing',
          status: 'skipped',
          durationMs: 10,
          detail: { note: 'unsupported' },
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toBeVisible();
    await expect(
      canvas.getByText(/Personal reading history is not tracked/),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: /Copy|Sao chép/i }),
    ).toBeVisible();
  },
};

export const ChangedHidesAnswer: Story = {
  args: {
    data: {
      answer: 'Should never be rendered when notice is changed.',
      sources: [],
      notice: 'changed',
      recordDraft: { title: 'Should never be rendered after revocation' },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByText(/Should never be rendered/),
    ).not.toBeInTheDocument();
    await expect(canvas.getByRole('status')).toBeVisible();
  },
};

export const DraftWithoutReport: Story = {
  args: {
    data: {
      notice: 'unsupported',
      sources: [],
      answer: '',
      recordDraft: { title: 'Test proposal' },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Test proposal')).toBeVisible();
    await expect(
      canvas.getByText(/all the conditions|điều kiện/i),
    ).toBeVisible();
  },
};

export const NoPreviousSources: Story = {
  args: { data: { notice: 'noPrevious', sources: [], answer: '' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      /which sources|nguồn nào/i,
    );
  },
};

export const ExpiredListing: Story = {
  args: {
    data: {
      sources: [],
      answer: '',
      listing: {
        entity: 'opportunities',
        status: 'EXPIRED',
        order: 'newest',
        offset: 0,
        limit: 5,
      },
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/· (Expired|Đã hết hạn)/),
    ).toBeVisible();
  },
};

export const PartialAnswer: Story = {
  args: {
    data: {
      answer: 'It surveys the shoreline [1].',
      notice: 'partial',
      sources: [
        {
          kind: 'OUTPUT',
          id: 'paper-1',
          title: 'Coastal Dynamics',
          excerpt: 'Survey of shorelines',
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText(/were left out|đã được bỏ ra/i),
    ).toBeVisible();
    await expect(canvas.getByText(/It surveys the shoreline/)).toBeVisible();
  },
};

export const DraftNeedsDetails: Story = {
  args: {
    data: {
      answer: '',
      notice: 'draftIncomplete',
      sources: [
        {
          kind: 'OUTPUT',
          id: 'paper-1',
          title: 'Coastal Dynamics',
          excerpt: 'Survey of shorelines',
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText(/could not prepare a draft|chưa tạo được bản nháp/i),
    ).toBeVisible();
    await expect(canvas.getByText('Coastal Dynamics')).toBeVisible();
  },
};

export const DraftOnly: Story = {
  args: {
    data: {
      answer: '',
      sources: [],
      recordDraft: { title: 'Shade and urban heat', methodology: 'Pair sites' },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Shade and urban heat')).toBeVisible();
    await expect(
      canvas.getByText(/Review and edit this draft|Hãy xem lại và chỉnh sửa/i),
    ).toBeVisible();
    await expect(
      canvas.queryByText(/No visible matches|Không tìm thấy kết quả/i),
    ).not.toBeInTheDocument();
  },
};
