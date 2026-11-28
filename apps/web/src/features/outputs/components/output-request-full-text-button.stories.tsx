import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import { OutputRequestFullTextButton } from './output-actions';

const meta = {
  title: 'Outputs/RequestFullTextButton',
  component: OutputRequestFullTextButton,
} satisfies Meta<typeof OutputRequestFullTextButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {},
  globals: { locale: 'en' },
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button', { name: 'Request full text' });
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
  },
};

export const AlreadyRequested: Story = {
  args: { requested: true },
  globals: { locale: 'en' },
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button', { name: 'Request sent' });
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
  },
};
