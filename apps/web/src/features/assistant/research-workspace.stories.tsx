import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, fn, within } from 'storybook/test';
import type { ResearchRunDto } from '@/lib/api/models';
import { ResearchCandidates } from './research-discovery';
import { ResearchReport } from './research-report';
import { ReviewProgress } from './research-review';

const article = {
  id: 'sample',
  title: 'Tidal wetlands in coastal cities',
  year: 2024,
  authors: 'A. Example',
  pdfAvailable: true,
  unavailable: false,
};
const run: ResearchRunDto = {
  id: 'review',
  question: 'How were wetlands monitored?',
  locale: 'en',
  processed: 2,
  total: 2,
  status: 'complete',
  sections: [
    {
      heading: 'Observations',
      claims: [{ text: 'Both studies used satellite imagery.', refs: [1, 2] }],
    },
  ],
  references: [
    { outputId: 'sample', title: article.title, page: 3, year: 2024 },
    {
      outputId: 'second',
      title: 'Habitat monitoring in estuaries',
      page: 8,
      year: 2025,
    },
  ],
};
const onPin = fn();
const meta = {
  title: 'Assistant/Research workspace',
  component: ResearchCandidates,
  args: {
    discovery: {
      steps: ['Assess publication scope', 'Check linked authors'],
      candidates: [
        {
          paper: article,
          reason: 'Remote sensing was used for the entire study area.',
          researchers: [{ id: 'test', name: 'A. Example', works: 2 }],
        },
      ],
    },
    papers: [],
    pending: false,
    onPin,
  },
  decorators: [
    (Story) => (
      <QueryClientProvider client={new QueryClient()}>
        <Story />
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof ResearchCandidates>;
export default meta;
type Story = StoryObj<typeof meta>;
export const RankedPapers: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('link', { name: /A\. Example/ }),
    ).toHaveAttribute('href', '/profile/test');
    await userEvent.click(
      canvas.getByRole('button', { name: /Tidal wetlands/ }),
    );
    await expect(onPin).toHaveBeenCalledWith('sample');
  },
};
export const SavedPaper: Story = {
  args: { papers: [article] },
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('button', { name: /Tidal wetlands/ }),
    ).toBeDisabled();
    await userEvent.click(canvas.getByRole('button', { expanded: false }));
    await expect(canvas.getByText('Check linked authors')).toBeVisible();
  },
};
export const Pending: Story = {
  render: () => (
    <ReviewProgress run={{ ...run, status: 'running', processed: 1 }} />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      /1.*2/,
    );
  },
};
export const Busy: Story = {
  render: () => (
    <ReviewProgress run={{ ...run, status: 'failed', warning: 'busy' }} />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      /busy|đang bận/,
    );
  },
};
export const SystemLimit: Story = {
  render: () => (
    <ReviewProgress
      run={{ ...run, status: 'failed', warning: 'system_limit' }}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      /ResearchOS/,
    );
  },
};
export const LiteratureReview: Story = {
  render: () => <ResearchReport workspaceId="demo" run={run} onStale={fn()} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Both studies/)).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: article.title }),
    ).toHaveAttribute('href', '/outputs/sample');
  },
};
export const LostAccess: Story = {
  render: () => (
    <ResearchReport
      workspaceId="demo"
      run={{ ...run, status: 'unavailable' }}
      onStale={fn()}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText(/Both studies/)).not.toBeInTheDocument();
    await expect(canvas.queryByRole('button')).not.toBeInTheDocument();
    await expect(canvas.getByRole('status')).toBeVisible();
  },
};
