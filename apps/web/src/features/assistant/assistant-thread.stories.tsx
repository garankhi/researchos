import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, mocked, spyOn, waitFor, within } from 'storybook/test';
import { useSessionStore } from '@/features/identity';
import { AXIOS_INSTANCE } from '@/lib/axios-instance';
import type { Message } from './assistant-client';
import { AssistantThread } from './assistant-thread';

const row = (value: Partial<Message> & Pick<Message, 'id' | 'role'>) => ({
  status: 'complete' as const,
  content: '',
  createdAt: '2026-01-05T08:00:00Z',
  replyToId: null,
  ...value,
});

const meta = {
  title: 'Assistant/Thread',
  component: AssistantThread,
  parameters: { messages: [] },
  decorators: [
    (Story, { parameters }) => {
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      client.setQueryData(
        ['assistant', 'reader', 'messages', 'thread'],
        parameters.messages,
      );
      return (
        <QueryClientProvider client={client}>
          <Story />
        </QueryClientProvider>
      );
    },
  ],
  beforeEach: () => {
    // Capture what is sent. Nothing leaves the browser.
    const mock = spyOn(window, 'fetch').mockImplementation(
      async () => new Response(null, { status: 503 }),
    );
    return () => mock.mockRestore();
  },
  args: {
    account: 'reader',
    conversation: {
      id: 'thread',
      title: 'Tides',
      archived: false,
      updatedAt: '2026-01-05T08:00:00Z',
    },
    usage: {
      pdfWorks: 3,
      inputTokens: 0,
      outputTokens: 0,
      unknownCalls: 0,
      unpricedCalls: 0,
      enabled: true,
      mode: 'gateway',
    },
    access: { checking: false, onCheck: () => {} },
  },
} satisfies Meta<typeof AssistantThread>;

export default meta;
type Story = StoryObj<typeof meta>;

const sent = () =>
  mocked(window.fetch).mock.calls.flatMap(([, init]) =>
    init?.method === 'POST' && typeof init.body === 'string'
      ? [JSON.parse(init.body)]
      : [],
  );

export const PdfsTurnedOff: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole('button', {
      name: /Do not read PDFs|Không đọc PDF/,
    });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(
      canvas.getByText(/PDFs stay closed|PDF không được mở/),
    ).toBeVisible();
    await userEvent.type(canvas.getByRole('textbox'), 'Who wrote it?{Enter}');
    await waitFor(() =>
      expect(sent()).toEqual([
        expect.objectContaining({ content: '/nopdf Who wrote it?' }),
      ]),
    );
  },
};

export const RetryKeepsPdfsOff: Story = {
  parameters: {
    messages: [
      row({ id: 'q', role: 'user', content: '/nopdf Who wrote it?' }),
      row({ id: 'a', role: 'assistant', status: 'failed', replyToId: 'q' }),
    ],
  },
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    // The question is shown without the stored prefix, and labelled instead.
    await expect(canvas.getByText('Who wrote it?')).toBeVisible();
    await expect(canvas.queryByText(/\/nopdf/)).not.toBeInTheDocument();
    await expect(
      canvas.getAllByText(/^(Do not read PDFs|Không đọc PDF)$/),
    ).toHaveLength(2);
    await userEvent.click(
      canvas.getByRole('button', { name: /Retry|Thử lại/ }),
    );
    await waitFor(() =>
      expect(sent()).toEqual([expect.objectContaining({ retryOf: 'a' })]),
    );
  },
};

export const RetryAfterTurningPdfsOff: Story = {
  parameters: {
    messages: [
      row({ id: 'q', role: 'user', content: '/search Who wrote it?' }),
      row({ id: 'a', role: 'assistant', status: 'failed', replyToId: 'q' }),
    ],
  },
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: /Do not read PDFs|Không đọc PDF/ }),
    );
    await userEvent.click(
      canvas.getByRole('button', { name: /Retry|Thử lại/ }),
    );
    await waitFor(() =>
      expect(sent()).toEqual([
        expect.objectContaining({ content: '/nopdf /search Who wrote it?' }),
      ]),
    );
  },
};

const reply = (notice?: 'unavailable') => ({
  messages: [
    row({ id: 'q', role: 'user', content: '/nopdf Who wrote it?' }),
    row({
      id: 'a',
      role: 'assistant',
      replyToId: 'q',
      searchScope: 'agent',
      evidence: true,
    }),
  ],
  evidence: { answer: notice ? '' : 'Nobody [1].', notice, sources: [paper] },
});
const paper = {
  id: '30000000-0000-4000-8000-000000000001',
  kind: 'OUTPUT',
  title: 'Tidal gauges',
  excerpt: '',
};
// Sources are read through Axios, not through the mocked fetch.
const serveEvidence = (evidence: object) => {
  useSessionStore.setState({ user: { id: 'reader' } as never });
  const interceptor = AXIOS_INSTANCE.interceptors.request.use((config) => ({
    ...config,
    adapter: async () => {
      if (!config.url?.includes('evidence')) throw new Error('offline');
      return {
        data: evidence,
        status: 200,
        statusText: '',
        headers: {},
        config,
      };
    },
  }));
  return () => {
    AXIOS_INSTANCE.interceptors.request.eject(interceptor);
    useSessionStore.setState({ user: null });
  };
};

/** The reply was saved as complete, so the question is asked again. */
export const AskAgainWithoutAnAnswer: Story = {
  parameters: reply('unavailable'),
  beforeEach: ({ parameters }) => serveEvidence(parameters.evidence),
  play: async ({ canvas, userEvent }) => {
    await expect(
      await canvas.findByRole('link', { name: 'Tidal gauges' }),
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: /^(Retry|Thử lại)$/ }),
    );
    await waitFor(() =>
      expect(sent()).toEqual([
        expect.objectContaining({ content: '/nopdf Who wrote it?' }),
      ]),
    );
  },
};

export const NoAskAgainAfterAnAnswer: Story = {
  parameters: reply(),
  beforeEach: ({ parameters }) => serveEvidence(parameters.evidence),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/Nobody/)).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: /^(Retry|Thử lại)$/ }),
    ).not.toBeInTheDocument();
  },
};
