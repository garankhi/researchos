import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import { AXIOS_INSTANCE } from '@/lib/axios-instance';
import { OutputCardRequestAction } from './output-card-request';

function StoryProviders({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <SnackbarProvider>{children}</SnackbarProvider>
    </QueryClientProvider>
  );
}

const meta = {
  title: 'Outputs/Card Request',
  component: OutputCardRequestAction,
  decorators: [
    (Story) => (
      <StoryProviders>
        <Story />
      </StoryProviders>
    ),
  ],
  args: {
    outputId: 'article',
    file: {
      id: 'file',
      fileName: 'paper.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048,
      myRequest: null,
    },
  },
  globals: { locale: 'en' },
} satisfies Meta<typeof OutputCardRequestAction>;

export default meta;
type Story = StoryObj<typeof meta>;

let sent: string[] = [];

let removeFile: () => void = () => undefined;

function FileThatCanDisappear(
  props: React.ComponentProps<typeof OutputCardRequestAction>,
) {
  const [file, setFile] = useState(props.file);
  useEffect(() => {
    removeFile = () => setFile(undefined);
  }, []);
  return <OutputCardRequestAction {...props} file={file} />;
}

export const RefusalOutlivesTheButton: Story = {
  render: (args) => <FileThatCanDisappear {...args} />,
  beforeEach: () => {
    const previousAdapter = AXIOS_INSTANCE.defaults.adapter;
    AXIOS_INSTANCE.defaults.adapter = async () => {
      // The reload after a refusal can find nothing left to ask for.
      removeFile();
      throw {
        isAxiosError: true,
        response: { data: { message: 'file_access_request_limited' } },
      };
    };
    return () => {
      AXIOS_INSTANCE.defaults.adapter = previousAdapter;
    };
  },
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Request full text (paper.pdf)' }),
    );
    const dialog = await body.findByRole('dialog');
    await waitFor(() => expect(dialog).toBeVisible());
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Send request' }),
    );
    await expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'You have asked for this file too often.',
    );
    await expect(
      canvas.queryByRole('button', { name: /Request full text/ }),
    ).toBeNull();
  },
};

export const SendByKeyboard: Story = {
  // The real request hook runs, with only HTTP mocked.
  beforeEach: () => {
    sent = [];
    const previousAdapter = AXIOS_INSTANCE.defaults.adapter;
    AXIOS_INSTANCE.defaults.adapter = async (config) => {
      sent.push(`${config.method} ${config.url} ${config.data}`);
      return {
        config,
        status: 201,
        statusText: 'Created',
        headers: {},
        data: {},
      };
    };
    return () => {
      AXIOS_INSTANCE.defaults.adapter = previousAdapter;
    };
  },
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    canvas
      .getByRole('button', { name: 'Request full text (paper.pdf)' })
      .focus();
    await userEvent.keyboard('{Enter}');
    const dialog = await body.findByRole('dialog');
    await waitFor(() => expect(dialog).toBeVisible());

    const send = within(dialog).getByRole('button', { name: 'Send request' });
    send.focus();
    await userEvent.keyboard('{Enter}');

    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull());
    await expect(sent).toHaveLength(1);
    await expect(sent[0]).toMatch(/^post \S*file\S* \{\}$/);
    const toast = await body.findByText('Your request was sent.');
    await waitFor(() => expect(toast).toBeVisible());
  },
};
