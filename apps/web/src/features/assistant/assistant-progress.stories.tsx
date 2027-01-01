import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { AssistantProgress } from './assistant-progress';

const meta = {
  title: 'Assistant/Progress',
  component: AssistantProgress,
  args: { history: [] },
} satisfies Meta<typeof AssistantProgress>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Preparing: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).not.toBeEmptyDOMElement();
    await expect(canvas.queryByRole('list')).toBeNull();
  },
};

export const ReviewingPdf: Story = {
  args: {
    history: [
      'searching',
      'reading',
      'synthesizing',
      'verifying',
      'repairing',
      'verifying',
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const previous = canvas.getAllByRole('listitem');
    await expect(previous).toHaveLength(5);
    const active = canvas.getByRole('status');
    await expect(active.textContent).toBe(previous[3].textContent);
    await expect(active.textContent).not.toBe(previous[4].textContent);
  },
};
