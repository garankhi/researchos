import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import { useState, type ReactNode } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import { AXIOS_INSTANCE } from '@/lib/axios-instance';
import type { FileRequest } from '../types';
import { RequestsInbox } from './requests-inbox';

function StoryProviders({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <SnackbarProvider>{children}</SnackbarProvider>
    </QueryClientProvider>
  );
}

const meta = {
  title: 'File Access/Requests Inbox',
  component: RequestsInbox,
  decorators: [
    (Story) => (
      <StoryProviders>
        <Story />
      </StoryProviders>
    ),
  ],
  args: { userId: 'owner', tab: 'received' },
  globals: { locale: 'en' },
} satisfies Meta<typeof RequestsInbox>;

export default meta;
type Story = StoryObj<typeof meta>;

const decisionTime = '2026-11-28T12:00:00Z';
const pending: FileRequest = {
  id: 'request',
  status: 'PENDING',
  createdAt: '2026-11-27T12:00:00Z',
  decidedAt: null,
  message: 'For my literature review',
  response: null,
  cancelReason: null,
  article: { id: 'article', title: 'Solar cell inspection' },
  file: { id: 'file', fileName: 'inspection.pdf', isAvailable: true },
  requester: { id: 'reader', fullName: 'Lan Nguyen' },
  owner: { id: 'owner', fullName: 'An Tran' },
  grant: null,
};

const approved: FileRequest = {
  ...pending,
  status: 'APPROVED',
  decidedAt: decisionTime,
  grant: { id: 'grant', grantedAt: decisionTime, revokedAt: null },
};

// Keep the real list query and invalidation in the story, with only HTTP mocked.
function mockRequests(
  mode: 'approve' | 'conflict' | 'sent' | 'revokedReplay' | 'emptiedPage',
) {
  let secondPageRead = false;
  const previousAdapter = AXIOS_INSTANCE.defaults.adapter;
  let request = pending;
  const revoked: FileRequest = {
    ...approved,
    id: 'revoked',
    article: { ...pending.article, title: null },
    file: { ...pending.file, fileName: null, isAvailable: false },
    grant: {
      id: 'old-grant',
      grantedAt: decisionTime,
      revokedAt: decisionTime,
    },
  };

  AXIOS_INSTANCE.defaults.adapter = async (config) => {
    const ok = { config, status: 200, statusText: 'OK', headers: {} };
    switch (config.url) {
      case '/file-access-requests': {
        const page: number = config.params?.page ?? 1;
        secondPageRead ||= page === 2;
        const hasNextPage = mode === 'emptiedPage' && !secondPageRead;
        let items = mode === 'sent' ? [request, revoked] : [request];
        if (page === 2) items = [];
        return {
          ...ok,
          data: {
            items,
            meta: {
              page,
              limit: 20,
              total: items.length,
              totalPages: hasNextPage ? 2 : 1,
              hasNextPage,
              hasPreviousPage: page > 1,
            },
          },
        };
      }
      case '/file-access-requests/request/approve':
        if (mode === 'conflict') {
          request = { ...pending, status: 'DECLINED', decidedAt: decisionTime };
          throw new AxiosError(
            'Conflict',
            AxiosError.ERR_BAD_REQUEST,
            config,
            undefined,
            {
              ...ok,
              status: 409,
              statusText: 'Conflict',
              data: { message: 'file_access_request_not_pending' },
            },
          );
        }
        if (mode === 'revokedReplay') {
          request = { ...approved, grant: revoked.grant };
          return { ...ok, data: request };
        }
        request = {
          ...approved,
          response: JSON.parse(config.data).response ?? null,
        };
        return { ...ok, data: request };
      case '/file-access-requests/request/withdraw':
        request = { ...pending, status: 'WITHDRAWN', decidedAt: decisionTime };
        return { ...ok, data: request };
      default:
        throw new Error(`Unexpected Requests story endpoint: ${config.url}`);
    }
  };
  return () => {
    AXIOS_INSTANCE.defaults.adapter = previousAdapter;
  };
}

export const ApproveByKeyboard: Story = {
  beforeEach: () => mockRequests('approve'),
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      await canvas.findByRole('link', { name: 'Solar cell inspection' }),
    ).toHaveAttribute('href', '/en/outputs/article');
    const approve = canvas.getByRole('button', { name: 'Approve' });
    approve.focus();
    await userEvent.keyboard('{Enter}');
    const dialog = await body.findByRole('dialog', {
      name: 'Approve file access',
    });
    await expect(dialog).toHaveAccessibleDescription(
      'Give Lan Nguyen access to inspection.pdf?',
    );

    const response = within(dialog).getByRole('textbox', { name: 'Response' });
    response.focus();
    await userEvent.keyboard('Access for your review');
    within(dialog).getByRole('button', { name: 'Approve' }).focus();
    await userEvent.keyboard('{Enter}');

    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull());
    await expect(await canvas.findByText('Approved')).toBeVisible();
    await expect(canvas.getByText('Access for your review')).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Revoke access' }),
    ).toBeEnabled();
    // The toast is in the DOM before its enter animation makes it visible.
    const toast = await body.findByText('File access approved.');
    await waitFor(() => expect(toast).toBeVisible());
  },
};

export const ApprovalConflict: Story = {
  beforeEach: () => mockRequests('conflict'),
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Approve' }),
    );
    const dialog = await body.findByRole('dialog', {
      name: 'Approve file access',
    });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Approve' }),
    );
    await expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'This request has already been answered.',
    );
    await expect(canvas.getByText('Declined')).toBeVisible();
    await expect(body.queryByText('File access approved.')).toBeNull();
  },
};

export const ApprovalAlreadyRevoked: Story = {
  beforeEach: () => mockRequests('revokedReplay'),
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Approve' }),
    );
    const dialog = await body.findByRole('dialog', {
      name: 'Approve file access',
    });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Approve' }),
    );
    await expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'This access has since been revoked. No new access was granted.',
    );
    await expect(body.queryByText('File access approved.')).toBeNull();
  },
};

export const EmptiedLaterPage: Story = {
  beforeEach: () => mockRequests('emptiedPage'),
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Next' }));
    await waitFor(() =>
      expect(canvas.queryByRole('button', { name: 'Next' })).toBeNull(),
    );
    await expect(
      await canvas.findByRole('link', { name: 'Solar cell inspection' }),
    ).toBeVisible();
    await expect(
      canvas.queryByText(/received any file access requests/),
    ).toBeNull();
  },
};

export const SentOnMobile: Story = {
  args: { tab: 'sent', userId: 'reader' },
  globals: { locale: 'vi', viewport: { value: 'mobile1' } },
  beforeEach: () => mockRequests('sent'),
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(canvas.getByRole('tab', { name: 'Đã gửi' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(await canvas.findByText('Đã thu hồi')).toBeVisible();
    await expect(canvas.getByText('Không có tiêu đề bài viết')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Rút yêu cầu' }));
    const dialog = await body.findByRole('alertdialog', {
      name: 'Rút yêu cầu truy cập file',
    });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Rút yêu cầu' }),
    );

    await waitFor(() => expect(body.queryByRole('alertdialog')).toBeNull());
    await expect(await canvas.findByText('Đã rút')).toBeVisible();
  },
};
