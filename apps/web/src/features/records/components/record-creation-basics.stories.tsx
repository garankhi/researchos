import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn } from 'storybook/test';
import type { RecordUpload } from '../hooks/use-record-upload';
import { RecordCreationBasics } from './record-creation-basics';

/**
 * The attachment step of the record creation flow.
 *
 * The step only moves bytes, so the story hands the component an upload
 * state instead of a network — the story covers the layout, not the
 * transfer.
 */
const emptyUpload: RecordUpload = {
  phase: 'selected',
  progress: 0,
  remove: fn(),
  upload: fn(async () => undefined),
};

const meta = {
  title: 'Records/Creation/First steps',
  component: RecordCreationBasics,
  parameters: { layout: 'fullscreen' },
  args: {
    upload: emptyUpload,
    onContinue: fn(),
    onSkip: fn(),
  },
  globals: { locale: 'en' },
} satisfies Meta<typeof RecordCreationBasics>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('heading', { name: /Would you like to add a document/ }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: /Select a document/ }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: /Skip the document/ }),
    ).toBeVisible();
  },
};

export const WithADocument: Story = {
  args: {
    upload: {
      ...emptyUpload,
      file: new File(['notes'], 'research-notes.pdf', {
        type: 'application/pdf',
      }),
      phase: 'ready',
      uploadId: '11fd02c7-ac84-48ee-820f-092def668dce',
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('research-notes.pdf')).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: /Continue/ }),
    ).toBeEnabled();
  },
};

export const Uploading: Story = {
  args: {
    upload: {
      ...emptyUpload,
      file: new File(['notes'], 'research-notes.pdf', {
        type: 'application/pdf',
      }),
      phase: 'uploading',
      progress: 42,
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/Uploading 42%/)).toBeVisible();
  },
};

export const Vietnamese: Story = {
  globals: { locale: 'vi' },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('heading', { name: /Bạn muốn thêm tài liệu/ }),
    ).toBeVisible();
  },
};
