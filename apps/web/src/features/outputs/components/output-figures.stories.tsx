import { Box } from '@chakra-ui/react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { QueryProvider } from '@/components/providers/query-provider';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import { AXIOS_INSTANCE } from '@/lib/axios-instance';
import type {
  OutputFigureResponseDto,
  OutputResponseDto,
} from '@/lib/api/models';
import { mapOutputDetail } from '../types';
import { outputQueryKey } from '../viewer-query-keys';
import { OutputAbstract } from './output-abstract';
import { OutputFigures } from './output-figures';

const owner = { id: 'owner', fullName: 'Mai Nguyen' };

/** A small chart, drawn as an image the browser can load without a server. */
function chart(hue: number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="white"/><rect x="80" y="200" width="100" height="150" fill="hsl(${hue} 60% 45%)"/><rect x="260" y="120" width="100" height="230" fill="hsl(${hue} 60% 35%)"/><rect x="440" y="60" width="100" height="290" fill="hsl(${hue} 60% 25%)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function figures(count: number): OutputFigureResponseDto[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `figure-${index + 1}`,
    caption:
      index === 0 ? 'Water quality at the three sampling sites, 2026.' : null,
    width: 640,
    height: 400,
    imageUrl: '/image',
    thumbnailUrl: '/image',
    uploadedAt: '2026-11-01T00:00:00Z',
    uploadedBy: owner,
  }));
}

function work(count: number) {
  return {
    id: 'article',
    ownerId: owner.id,
    sharingStatus: 'SHARED',
    authors: [
      {
        id: 'author',
        authorNameString: owner.fullName,
        authorOrder: 1,
        userId: owner.id,
      },
    ],
    topics: [],
    currentRevision: {
      id: 'revision',
      title: 'Water quality in the Mekong Delta',
      abstract: 'We measured water quality at three sites.',
      outputType: 'ARTICLE',
      publicationDate: '2026-11',
    },
    figures: figures(count),
  } as unknown as OutputResponseDto;
}

/** Reads the work from the query cache, as the detail page does. */
function Preview({
  count,
  canManage,
  canUpload,
}: {
  count: number;
  canManage: boolean;
  canUpload: boolean;
}) {
  const queryClient = useQueryClient();
  const queryKey = outputQueryKey('article', '');
  const { data } = useQuery({
    queryKey,
    // The server would answer with the change that was just saved.
    queryFn: () =>
      queryClient.getQueryData<OutputResponseDto>(queryKey) ?? work(count),
    initialData: () => work(count),
    staleTime: Infinity,
  });
  const detail = mapOutputDetail(data);
  const output = {
    ...detail,
    figures: detail.figures.map((figure, index) => ({
      ...figure,
      imageUrl: chart(index * 40),
      thumbnailUrl: chart(index * 40),
    })),
  };
  return (
    <Box maxW="3xl" bg="bg.panel">
      <OutputAbstract
        abstract={output.revision?.abstract ?? null}
        figures={
          <OutputFigures
            output={output}
            canManage={canManage}
            canUpload={canUpload}
          />
        }
      />
    </Box>
  );
}

const meta = {
  title: 'Outputs/Figures',
  component: Preview,
  args: { count: 2, canManage: true, canUpload: true },
  globals: { locale: 'en', colorMode: 'light' },
  decorators: [
    (Story) => (
      <QueryProvider>
        <SnackbarProvider>
          <Story />
        </SnackbarProvider>
      </QueryProvider>
    ),
  ],
} satisfies Meta<typeof Preview>;

export default meta;
type Story = StoryObj<typeof meta>;

interface ApiCall {
  method: string;
  url: string;
  body: unknown;
}
let calls: ApiCall[] = [];
let sentTypes: string[] = [];

/** Answers the API and the storage in the browser. */
function fakeServer(answer: (call: ApiCall) => unknown) {
  return () => {
    calls = [];
    sentTypes = [];
    const previousAdapter = AXIOS_INSTANCE.defaults.adapter;
    const PreviousRequest = window.XMLHttpRequest;
    AXIOS_INSTANCE.defaults.adapter = async (config) => {
      // The session hook asks who is signed in. Nobody is.
      if (config.url?.endsWith('/me')) refuse('unauthorized');
      const call = {
        method: config.method ?? 'get',
        url: config.url ?? '',
        body: config.data ? JSON.parse(config.data as string) : undefined,
      };
      calls.push(call);
      return {
        data: { success: true, message: '', data: answer(call) },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };
    window.XMLHttpRequest = class {
      status = 200;
      upload = {};
      onload?: () => void;
      open() {}
      setRequestHeader() {}
      send(blob: Blob) {
        sentTypes.push(blob.type);
        setTimeout(() => this.onload?.());
      }
    } as unknown as typeof XMLHttpRequest;
    return () => {
      AXIOS_INSTANCE.defaults.adapter = previousAdapter;
      window.XMLHttpRequest = PreviousRequest;
    };
  };
}

function refuse(message: string): never {
  throw { isAxiosError: true, response: { data: { message } } };
}

async function pngFile(name: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 600;
  canvas.getContext('2d')?.fillRect(100, 100, 200, 200);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png'),
  );
  return new File([blob!], name, { type: 'image/png' });
}

const target = { uploadUrl: 'https://storage.test.invalid', headers: {} };

export const ReaderOpensAFigure: Story = {
  args: { canManage: false, canUpload: false },
  play: async ({ canvas, canvasElement }) => {
    await expect(
      canvas.getByRole('heading', { name: 'Abstract and figures' }),
    ).toBeVisible();
    await expect(canvas.getByText('Author content')).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: 'Manage figures' }),
    ).toBeNull();

    const thumbnail = canvas.getByRole('button', { name: 'Show figure 2' });
    thumbnail.focus();
    await userEvent.keyboard('{Enter}');
    const page = within(canvasElement.ownerDocument.body);
    const dialog = within(
      await page.findByRole('dialog', { name: 'Figures (2)' }),
    );
    await waitFor(() =>
      expect(dialog.getByRole('listitem', { name: 'Figure 2' })).toHaveFocus(),
    );
    await expect(
      dialog.queryByRole('button', { name: /upload|delete|edit/i }),
    ).toBeNull();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(thumbnail).toHaveFocus());
  },
};

export const ManyFiguresStayInOneRow: Story = {
  args: { count: 9, canManage: false, canUpload: false },
  play: async ({ canvas, canvasElement }) => {
    await expect(
      canvas.getAllByRole('button', { name: /^Show figure/ }),
    ).toHaveLength(4);
    await expect(canvas.getByText('+5')).toBeVisible();

    const page = within(canvasElement.ownerDocument.body);
    for (const [button, figure] of [
      ['Show figure 3', 'Figure 3'],
      ['Show figure 4 and 5 more', 'Figure 4'],
    ]) {
      await userEvent.click(canvas.getByRole('button', { name: button }));
      const dialog = await page.findByRole('dialog', { name: 'Figures (9)' });
      const row = within(dialog).getByRole('listitem', { name: figure });
      const body = dialog.querySelector('.chakra-dialog__body')!;
      // The picked figure is at the top of what the reader sees.
      await waitFor(() => {
        const offset =
          row.getBoundingClientRect().top - body.getBoundingClientRect().top;
        expect(offset).toBeGreaterThanOrEqual(0);
        expect(offset).toBeLessThan(40);
      });
      // Its place is kept while the images above it are still loading.
      for (const image of dialog.querySelectorAll('img')) {
        image.removeAttribute('src');
        expect(image.getBoundingClientRect().height).toBeGreaterThan(100);
      }
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(page.queryByRole('dialog')).toBeNull());
    }
  },
};

export const OwnerAddsFigures: Story = {
  args: { count: 0 },
  beforeEach: fakeServer(({ url }) => {
    if (url.endsWith('/uploads')) {
      return { image: target, thumbnail: target, uploadToken: 'token' };
    }
    return {
      ...figures(1)[0],
      id: `added-${calls.length}`,
      caption: null,
    };
  }),
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Add figures/ }));
    const page = within(canvasElement.ownerDocument.body);
    const dialog = within(await page.findByRole('dialog', { name: /Figures/ }));
    await waitFor(() =>
      expect(
        dialog.getByText(/even when the full text is private/),
      ).toBeVisible(),
    );

    await userEvent.upload(
      dialog.getByLabelText('Choose figures to upload'),
      [
        await pngFile('chart.png'),
        new File(['not an image'], 'broken.png', { type: 'image/png' }),
        await pngFile('map.png'),
        new File(['<svg/>'], 'drawing.svg', { type: 'image/svg+xml' }),
      ],
      { applyAccept: false },
    );

    // The broken files are named, and the good ones are added anyway.
    const alert = await dialog.findByRole('alert');
    await expect(alert).toHaveTextContent('2 files were not added:');
    await expect(alert).toHaveTextContent('broken.png');
    await expect(alert).toHaveTextContent('drawing.svg');
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveTextContent(
      'Figures (2)',
    );
    // Only WebP leaves the browser: a thumbnail and an image per figure.
    await expect(sentTypes).toEqual(Array(4).fill('image/webp'));
    await expect(calls[0].body).toMatchObject({ width: 800, height: 600 });
  },
};

export const OwnerEditsAndDeletes: Story = {
  beforeEach: fakeServer(({ method, body }) =>
    method === 'patch'
      ? {
          ...figures(2)[1],
          caption: (body as { caption: string }).caption,
        }
      : undefined,
  ),
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: 'Manage figures' }),
    );
    const page = within(canvasElement.ownerDocument.body);
    const dialog = within(
      await page.findByRole('dialog', { name: 'Figures (2)' }),
    );
    await userEvent.click(
      dialog.getByRole('button', { name: 'Edit the caption of figure 2' }),
    );
    await userEvent.type(
      dialog.getByRole('textbox', { name: 'Caption' }),
      'Rainfall by month',
    );
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await expect(await dialog.findByText('Rainfall by month')).toBeVisible();
    await waitFor(() =>
      expect(
        dialog.getByRole('button', { name: 'Edit the caption of figure 2' }),
      ).toHaveFocus(),
    );

    await userEvent.click(
      dialog.getByRole('button', { name: 'Delete figure 1' }),
    );
    const confirmation = within(await page.findByRole('alertdialog'));
    await userEvent.click(
      confirmation.getByRole('button', { name: 'Delete figure' }),
    );
    await waitFor(() =>
      expect(dialog.getByRole('heading', { level: 2 })).toHaveTextContent(
        'Figures (1)',
      ),
    );
    await expect(calls.at(-1)).toMatchObject({
      method: 'delete',
      url: '/outputs/article/figures/figure-1',
    });
    await expect(dialog.getByText('Rainfall by month')).toBeVisible();
  },
};

export const CaptionIsKeptWhenSavingFails: Story = {
  beforeEach: fakeServer(() => refuse('output_figure_not_found')),
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: 'Manage figures' }),
    );
    const page = within(canvasElement.ownerDocument.body);
    const dialog = within(await page.findByRole('dialog', { name: /Figures/ }));
    await userEvent.click(
      dialog.getByRole('button', { name: 'Edit the caption of figure 2' }),
    );
    const field = dialog.getByRole('textbox', { name: 'Caption' });
    await userEvent.type(field, 'Draft');
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await expect(await dialog.findByRole('alert')).toHaveTextContent(
      'This figure no longer exists.',
    );
    await expect(field).toHaveValue('Draft');
  },
};

export const ArchivedWorkOnlyLosesFigures: Story = {
  args: { canUpload: false },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: 'Manage figures' }),
    );
    const page = within(canvasElement.ownerDocument.body);
    const dialog = within(await page.findByRole('dialog', { name: /Figures/ }));
    await expect(
      dialog.getByRole('button', { name: 'Delete figure 1' }),
    ).toBeEnabled();
    await expect(
      dialog.queryByRole('button', { name: 'Upload figures' }),
    ).toBeNull();
  },
};

export const FullArticleOnAPhoneInVietnamese: Story = {
  args: { count: 20 },
  globals: { locale: 'vi', colorMode: 'dark' },
  render: (args) => (
    <Box w="20rem">
      <Preview {...args} />
    </Box>
  ),
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Quản lý hình' }));
    const page = within(canvasElement.ownerDocument.body);
    const dialog = within(await page.findByRole('dialog'));
    await expect(
      dialog.getByRole('button', { name: 'Tải hình lên' }),
    ).toBeDisabled();
    await waitFor(() =>
      expect(dialog.getByText(/Bài báo này đã có đủ 20 hình/)).toBeVisible(),
    );
  },
};
