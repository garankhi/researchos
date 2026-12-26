import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { AssistantAnalytics } from './assistant-analytics';

const report = {
  metric: 'papers',
  groupBy: 'group',
  minimum: 1,
  limit: 10,
  activeProject: false,
  total: 25,
  ungrouped: 18,
  groupCount: 2,
  rows: [
    { label: 'Vision Lab', count: 4 },
    { label: 'Language Lab', count: 3 },
  ],
};
const meta = {
  title: 'Assistant/Analytics',
  component: AssistantAnalytics,
  args: { report },
} satisfies Meta<typeof AssistantAnalytics>;
export default meta;
type Story = StoryObj<typeof meta>;

export const PapersWithoutLab: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('25')).toBeVisible();
    await expect(
      canvas.getByText(/18 (items .*no research group|mục không thuộc nhóm)/),
    ).toBeVisible();
  },
};

export const EveryPaperHasLab: Story = {
  args: { report: { ...report, total: 7, ungrouped: undefined } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('7')).toBeVisible();
    await expect(
      canvas.queryByText(/no research group|không thuộc nhóm/),
    ).toBeNull();
  },
};

export const NoPaperHasLab: Story = {
  args: {
    report: { ...report, total: 5, ungrouped: 5, groupCount: 0, rows: [] },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText(/5 (items .*no research group|mục không thuộc nhóm)/),
    ).toBeVisible();
  },
};
