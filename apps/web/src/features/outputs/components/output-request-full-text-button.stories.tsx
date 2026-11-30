import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent } from 'storybook/test';
import { OutputRequestFullTextButton } from './output-actions';

const meta = {
  title: 'Outputs/RequestFullTextButton',
  component: OutputRequestFullTextButton,
  args: { onClick: fn() },
  globals: { locale: 'en' },
} satisfies Meta<typeof OutputRequestFullTextButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: 'Request full text' }),
    );
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};

export const AlreadyRequested: Story = {
  args: { requested: true, fileName: 'paper.pdf' },
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button', { name: 'Request sent' });
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
  },
};
