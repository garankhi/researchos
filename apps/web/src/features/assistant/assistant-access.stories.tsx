import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, within } from 'storybook/test';
import { AssistantAccess, UsageAdvisory } from './assistant-access';

const meta = {
  title: 'Assistant/Access',
  component: AssistantAccess,
  args: { reason: 'pilot', checking: false, onCheck: fn() },
} satisfies Meta<typeof AssistantAccess>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Pilot: Story = {
  play: async ({ canvasElement, args, userEvent }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      /pilot|thử nghiệm/i,
    );
    await userEvent.click(canvas.getByRole('button'));
    await expect(args.onCheck).toHaveBeenCalledTimes(1);
  },
};

export const MonthlyLimit: Story = {
  args: { reason: 'monthly_limit' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      /UTC/,
    );
  },
};

export const SystemLimit: Story = {
  args: { reason: 'system_limit' },
  play: async ({ canvasElement }) => {
    const status = within(canvasElement).getByRole('status');
    await expect(status).toHaveTextContent(/ResearchOS.*UTC/);
  },
};

export const CostAndCooldown: Story = {
  render: () => (
    <UsageAdvisory
      usage={{
        costAlertUsd: 2,
        costAlertReached: true,
        gatewayRetryAfterSeconds: 30,
        estimatedUsd: 2.5,
        unknownCalls: 1,
        unpricedCalls: 0,
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const status = within(canvasElement).getByRole('status');
    await expect(status).toHaveTextContent(/2 USD/);
    await expect(status).toHaveTextContent(/excludes|chưa bao gồm/);
    await expect(status).toHaveTextContent(/30.*(keywords|từ khóa)/);
  },
};

export const MissingEstimate: Story = {
  render: () => (
    <UsageAdvisory workspace usage={{ unknownCalls: 0, unpricedCalls: 2 }} />
  ),
  play: async ({ canvasElement }) => {
    const status = within(canvasElement).getByRole('status');
    await expect(status).toHaveTextContent(/unavailable|Chưa thể/);
    await expect(status).not.toHaveTextContent(/USD/);
  },
};
