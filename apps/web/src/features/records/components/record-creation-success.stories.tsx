import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import { RecordCreationSuccess } from './record-creation-success';

const meta = {
  title: 'Records/Creation/Success',
  component: RecordCreationSuccess,
  parameters: { layout: 'fullscreen' },
  args: {
    recordId: '11111111-1111-4111-8111-111111111111',
    addedAt: '2026-11-21T09:00:00.000Z',
    hasAttachment: false,
    onAddMore: () => undefined,
  },
  globals: { locale: 'en' },
} satisfies Meta<typeof RecordCreationSuccess>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithoutADocument: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('heading', { name: /Your record has been created/ }),
    ).toBeVisible();
    await expect(canvas.getByText(/No document was attached/)).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: /View record/ }),
    ).toHaveAttribute('href', expect.stringContaining('/records/'));
  },
};

export const WithADocument: Story = {
  args: { hasAttachment: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/A document was attached/)).toBeVisible();
  },
};

export const Vietnamese: Story = {
  globals: { locale: 'vi' },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('heading', { name: /Bản ghi đã được tạo/ }),
    ).toBeVisible();
  },
};
