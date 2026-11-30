import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import { OutputFiles } from './output-actions';

const meta = {
  title: 'Outputs/Files',
  component: OutputFiles,
  decorators: [
    (Story) => (
      <SnackbarProvider>
        <Story />
      </SnackbarProvider>
    ),
  ],
  parameters: { nextjs: { appDirectory: true } },
  args: { files: [], isLoading: false, isFailed: false, onRetry: fn() },
  globals: { locale: 'en' },
} satisfies Meta<typeof OutputFiles>;

export default meta;
type Story = StoryObj<typeof meta>;

const requestable = (fileName: string, status: string | null) => ({
  id: fileName,
  fileName,
  mimeType: 'application/pdf',
  sizeBytes: 2048,
  myRequest: status ? { id: `request-${fileName}`, status } : null,
});

export const RequestStates: Story = {
  args: {
    access: {
      requestableFiles: [
        requestable('new.pdf', null),
        requestable('pending.pdf', 'PENDING'),
        requestable('declined.pdf', 'DECLINED'),
        requestable('revoked.pdf', 'APPROVED'),
        requestable('withdrawn.pdf', 'WITHDRAWN'),
      ],
      onRequest: fn(),
    },
  },
  play: async ({ canvas }) => {
    for (const name of ['new', 'declined', 'revoked', 'withdrawn']) {
      await expect(
        canvas.getByRole('button', { name: `Request file ${name}.pdf` }),
      ).toBeEnabled();
    }
    // A pending request cannot be sent a second time.
    await expect(
      canvas.queryByRole('button', { name: 'Request file pending.pdf' }),
    ).toBeNull();
    await expect(
      canvas.getByRole('link', { name: 'My Requests' }),
    ).toHaveAttribute('href', expect.stringContaining('/requests?tab=sent'));
    await expect(
      canvas.getByText('Your access was revoked. You can ask again.'),
    ).toBeVisible();
    await expect(
      canvas.queryByText('No files are attached to this output yet.'),
    ).toBeNull();
  },
};

let finishRequest: () => void = () => undefined;
const slowRequest = fn(
  () =>
    new Promise<void>((resolve) => {
      finishRequest = resolve;
    }),
);

export const SendByKeyboard: Story = {
  args: {
    access: {
      requestableFiles: [requestable('paper.pdf', null)],
      onRequest: slowRequest,
    },
  },
  play: async ({ canvas, canvasElement }) => {
    slowRequest.mockClear();
    const body = within(canvasElement.ownerDocument.body);
    canvas.getByRole('button', { name: 'Request file paper.pdf' }).focus();
    await userEvent.keyboard('{Enter}');
    const dialog = await body.findByRole('dialog');
    await waitFor(() => expect(dialog).toBeVisible());

    await userEvent.type(
      within(dialog).getByRole('textbox', { name: 'Message to the owner' }),
      '  For my review  ',
    );
    const send = within(dialog).getByRole('button', { name: 'Send request' });
    send.focus();
    await userEvent.keyboard('{Enter}');

    await waitFor(() => expect(send).toBeDisabled());
    await expect(slowRequest).toHaveBeenCalledOnce();
    await expect(slowRequest).toHaveBeenCalledWith(
      'paper.pdf',
      'For my review',
    );
    finishRequest();
    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull());
  },
};

export const RequestRefused: Story = {
  args: {
    access: {
      requestableFiles: [requestable('paper.pdf', 'DECLINED')],
      onRequest: fn(async () => {
        throw {
          isAxiosError: true,
          response: { data: { message: 'file_access_request_limited' } },
        };
      }),
    },
  },
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Request file paper.pdf' }),
    );
    const dialog = await body.findByRole('dialog');
    await waitFor(() => expect(dialog).toBeVisible());
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Send request' }),
    );
    await expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'You have asked for this file too often. Please try again later.',
    );
    await expect(body.queryByText('Your request was sent.')).toBeNull();
  },
};

export const MobileVietnamese: Story = {
  args: {
    access: {
      requestableFiles: [
        requestable(
          'a-very-long-private-article-file-name-for-small-screens.pdf',
          'PENDING',
        ),
      ],
      onRequest: fn(),
    },
  },
  globals: { locale: 'vi', viewport: { value: 'mobile1' } },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('link', { name: 'Yêu cầu của tôi' }),
    ).toBeVisible();
  },
};
