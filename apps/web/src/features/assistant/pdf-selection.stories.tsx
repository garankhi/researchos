import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, within } from 'storybook/test';
import { SelectedPapers } from './pdf-selection';

const papers = [
  { id: 'seasonal', index: 2, title: 'Seasonal shifts in coastal vegetation' },
  {
    id: 'satellite',
    index: 1,
    title: 'Satellite observations of estuary restoration',
  },
  { id: 'coastal', index: 3, title: 'Phục hồi thảm thực vật ven biển' },
  {
    id: 'longitudinal',
    index: 4,
    title:
      'A longitudinal study of coastal vegetation and its ability to recover after storms',
  },
];

const meta = {
  title: 'Assistant/PDF selection',
  component: SelectedPapers,
  args: {
    chatLimit: 3,
    limit: 12,
    choices: papers,
    disabled: false,
    onRemove: fn(),
    onClear: fn(),
  },
} satisfies Meta<typeof SelectedPapers>;
export default meta;
type Story = StoryObj<typeof meta>;

export const DirectComparison: Story = {
  args: { choices: papers.slice(0, 3) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText(/Compare PDFs|So sánh các PDF/),
    ).toBeVisible();
    await expect(canvas.getByRole('status')).toHaveTextContent(/3.*3.*12/);
  },
};

export const ReviewSelection: Story = {
  play: async ({ canvasElement, userEvent, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(/4.*3.*12/);
    const buttons = canvas.getAllByRole('button', { name: /^(Remove|Bỏ) \[/ });
    await expect(buttons).toHaveLength(4);
    await expect(buttons[0]).toHaveAccessibleName(/\[2\]/);
    await userEvent.click(buttons[0]);
    await expect(args.onRemove).toHaveBeenCalledWith(2);
    await userEvent.click(
      canvas.getByRole('button', { name: /^(Clear selection|Bỏ chọn)$/ }),
    );
    await expect(args.onClear).toHaveBeenCalledOnce();
  },
};

export const ReducedLimit: Story = {
  args: { limit: 3 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('3');
    await expect(canvas.getByRole('status')).toHaveTextContent(/4.*3/);
    await expect(canvas.getByRole('button', { name: /\[4\]/ })).toBeEnabled();
  },
};
