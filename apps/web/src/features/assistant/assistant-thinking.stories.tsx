import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { AssistantThinking } from './assistant-thinking';

const meta = {
  title: 'Assistant/Thinking',
  component: AssistantThinking,
  args: {
    running: false,
  },
} satisfies Meta<typeof AssistantThinking>;

export default meta;
type Story = StoryObj<typeof meta>;

// Older gateways included raw search terms. Expanding progress must still hide them.
const legacyProgress = {
  queries: ['trí tuệ nhân tạo', 'artificial intelligence'],
  filters: ['hasPdf'],
  scope: 'research',
};
const legacyCompleted = {
  queries: ['solar microgrids'],
  semantic: true,
  resultCount: 4,
};

export const RunningLive: Story = {
  args: {
    running: true,
    steps: [
      { id: 's1', kind: 'thinking', status: 'done', durationMs: 420 },
      {
        id: 's2',
        kind: 'discovering',
        status: 'running',
        detail: legacyProgress,
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toBeVisible();
    await expect(canvas.getByRole('button')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(
      canvas.queryByText(/artificial intelligence|hasPdf/),
    ).not.toBeInTheDocument();
  },
};

export const CompletedCollapsed: Story = {
  args: {
    running: false,
    steps: [
      { id: 's1', kind: 'thinking', status: 'done', durationMs: 380 },
      {
        id: 's2',
        kind: 'discovering',
        status: 'done',
        durationMs: 1240,
        detail: legacyCompleted,
      },
      {
        id: 's3',
        kind: 'synthesizing',
        status: 'done',
        durationMs: 890,
        detail: { resultCount: 4 },
      },
    ],
  },
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(
      canvas.queryByText(/solar microgrids/),
    ).not.toBeInTheDocument();
    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(
      canvas.queryByText(/solar microgrids/),
    ).not.toBeInTheDocument();
    await expect(canvas.getByText(/Semantic|Ngữ nghĩa/i)).toBeVisible();
  },
};

export const DiscoverySteps: Story = {
  args: {
    summaryLabel: 'How these papers were found',
    discoverySteps: [
      'Subject search · coastal wetlands',
      'Ranked by relevance',
    ],
    defaultOpen: false,
  },
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', {
      name: /How these papers were found/,
    });
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(trigger);
    await expect(canvas.getByText('Ranked by relevance')).toBeVisible();
  },
};
