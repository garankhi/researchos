import { Box } from '@chakra-ui/react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, waitFor } from 'storybook/test';
import { QueryProvider } from '@/components/providers/query-provider';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import { AXIOS_INSTANCE } from '@/lib/axios-instance';
import { ProfileAvatarEditor } from './profile-avatar-editor';

const meta = {
  title: 'Profiles/Avatar',
  component: ProfileAvatarEditor,
  args: {
    avatarUrl: null,
    fullName: 'Nguyễn Văn A',
  },
  globals: { locale: 'en', colorMode: 'light' },
  // The editor reports the outcome of an upload through the snackbar, and
  // it writes the confirmed profile into the query cache, so the stories
  // need both providers.
  decorators: [
    (Story) => (
      <QueryProvider>
        <SnackbarProvider>
          <Story />
        </SnackbarProvider>
      </QueryProvider>
    ),
  ],
  render: (args) => (
    <Box maxW="lg" p="4">
      <ProfileAvatarEditor {...args} />
    </Box>
  ),
} satisfies Meta<typeof ProfileAvatarEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithoutAvatar: Story = {};

export const WithAvatar: Story = {
  args: {
    avatarUrl: '/profiles/1f0d2f2e-6f0a-4a2f-9f6b-2d1c9a3b7e11/avatar',
  },
};

export const WithoutAvatarDark: Story = {
  globals: { locale: 'vi', colorMode: 'dark' },
};

const nativeToBlob = HTMLCanvasElement.prototype.toBlob;

/** Safari cannot write WebP: it hands back a PNG without saying so. */
const safariToBlob: typeof nativeToBlob = function (
  this: HTMLCanvasElement,
  callback,
  type,
  quality,
) {
  nativeToBlob.call(
    this,
    callback,
    type === 'image/webp' ? 'image/png' : type,
    quality,
  );
};

let sent: Blob[] = [];

/** Answers the API and the storage in the browser, and keeps what is sent. */
function fakeServer(toBlob = nativeToBlob) {
  return () => {
    sent = [];
    const previousAdapter = AXIOS_INSTANCE.defaults.adapter;
    const PreviousRequest = window.XMLHttpRequest;
    HTMLCanvasElement.prototype.toBlob = toBlob;
    AXIOS_INSTANCE.defaults.adapter = async (config) => ({
      data: {
        success: true,
        message: '',
        data: config.url?.endsWith('/confirm')
          ? { userId: 'user' }
          : {
              uploadUrl: 'https://storage.test.invalid',
              headers: {},
              uploadToken: 'token',
            },
      },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    });
    window.XMLHttpRequest = class {
      status = 200;
      upload = {};
      onload?: () => void;
      open() {}
      setRequestHeader() {}
      send(blob: Blob) {
        sent.push(blob);
        setTimeout(() => this.onload?.());
      }
    } as unknown as typeof XMLHttpRequest;
    return () => {
      HTMLCanvasElement.prototype.toBlob = nativeToBlob;
      AXIOS_INSTANCE.defaults.adapter = previousAdapter;
      window.XMLHttpRequest = PreviousRequest;
    };
  };
}

/** A picture whose left half is transparent. */
async function picture(type: string, width = 600, height = 400) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.fillStyle = 'rgb(200, 40, 40)';
  context.fillRect(width / 2, 0, width / 2, height);
  const blob = await new Promise<Blob | null>((resolve) =>
    nativeToBlob.call(canvas, resolve, type, 0.1),
  );
  return new Uint8Array(await blob!.arrayBuffer());
}

function chunk(name: string, body: Uint8Array) {
  const bytes = new Uint8Array(8 + body.length + (body.length % 2));
  bytes.set(new TextEncoder().encode(name));
  new DataView(bytes.buffer).setUint32(4, body.length, true);
  bytes.set(body, 8);
  return bytes;
}

/** A small WebP that says where it was taken, as an edited photo may. */
async function webpWithLocation() {
  const image = (await picture('image/webp')).subarray(12);
  // The extended header is replaced by one that announces the metadata.
  const pixels =
    new TextDecoder().decode(image.subarray(0, 4)) === 'VP8X'
      ? image.subarray(18)
      : image;
  const header = new Uint8Array(10);
  header[0] = 0x18; // Alpha and Exif.
  new DataView(header.buffer).setUint16(4, 599, true);
  new DataView(header.buffer).setUint16(7, 399, true);
  const parts = [
    new TextEncoder().encode('WEBP'),
    chunk('VP8X', header),
    pixels,
    chunk('EXIF', new TextEncoder().encode('GPS 10.8411N 106.8098E')),
  ];
  const body = new Uint8Array(await new Blob(parts).arrayBuffer());
  return new File([chunk('RIFF', body)], 'photo.webp', { type: 'image/webp' });
}

async function expectCleanWebp(blob: Blob, width: number, height: number) {
  const text = new TextDecoder('latin1').decode(await blob.arrayBuffer());
  await expect(blob.type).toBe('image/webp');
  await expect(text.slice(0, 4) + text.slice(8, 12)).toBe('RIFFWEBP');
  await expect(text).not.toContain('EXIF');
  await expect(text).not.toContain('GPS');

  const bitmap = await createImageBitmap(blob);
  await expect([bitmap.width, bitmap.height]).toEqual([width, height]);
  const context = new OffscreenCanvas(width, height).getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  const alphaAt = (x: number) =>
    context.getImageData(x, height / 2, 1, 1).data[3];
  await expect(alphaAt(width * 0.75)).toBe(255);
  return { leftAlpha: alphaAt(width * 0.25) };
}

export const SafariUploadsAPicture: Story = {
  beforeEach: fakeServer(safariToBlob),
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText('Select an avatar image');
    // Safari turns an iPhone photo into the first type of this list.
    await expect(input).toHaveAttribute(
      'accept',
      'image/jpeg,image/png,image/webp',
    );

    await userEvent.upload(
      input,
      new File([await picture('image/png')], 'me.png', { type: 'image/png' }),
    );
    await waitFor(() => expect(sent).toHaveLength(1), { timeout: 15_000 });
    const small = await expectCleanWebp(sent[0], 600, 400);
    await expect(small.leftAlpha).toBe(0);

    await userEvent.upload(
      input,
      new File([await picture('image/jpeg', 2000, 1000)], 'me.jpg', {
        type: 'image/jpeg',
      }),
    );
    await waitFor(() => expect(sent).toHaveLength(2), { timeout: 15_000 });
    await expectCleanWebp(sent[1], 1024, 512);
    await expect(canvas.queryByRole('alert')).toBeNull();
  },
};

export const EncoderCannotBeLoaded: Story = {
  beforeEach: () => {
    const restoreServer = fakeServer(safariToBlob)();
    const PreviousWorker = window.Worker;
    window.Worker = class {
      onerror?: () => void;
      postMessage() {
        setTimeout(() => this.onerror?.());
      }
      terminate() {}
    } as unknown as typeof Worker;
    return () => {
      window.Worker = PreviousWorker;
      restoreServer();
    };
  },
  play: async ({ canvas }) => {
    await userEvent.upload(
      canvas.getByLabelText('Select an avatar image'),
      new File([await picture('image/png')], 'me.png', { type: 'image/png' }),
    );
    await expect(
      await canvas.findByText(
        'The avatar could not be uploaded. Please try again.',
      ),
    ).toBeVisible();
    await expect(sent).toHaveLength(0);
  },
};

export const PhotoLocationIsNeverSent: Story = {
  beforeEach: fakeServer(),
  play: async ({ canvas }) => {
    const photo = await webpWithLocation();
    await expect(await photo.text()).toContain('GPS');

    await userEvent.upload(
      canvas.getByLabelText('Select an avatar image'),
      photo,
    );
    await waitFor(() => expect(sent).toHaveLength(1), { timeout: 15_000 });
    await expectCleanWebp(sent[0], 600, 400);
  },
};

export const UnreadablePictureIsRefused: Story = {
  beforeEach: fakeServer(),
  play: async ({ canvas }) => {
    const input = canvas.getByLabelText('Select an avatar image');
    for (const file of [
      new File(['not an image'], 'broken.webp', { type: 'image/webp' }),
      new File(['a raw iPhone photo'], 'photo.heic', { type: 'image/heic' }),
    ]) {
      await userEvent.upload(input, file, { applyAccept: false });
      await expect(
        await canvas.findByText('The avatar image type is not supported.'),
      ).toBeVisible();
    }
    // The original file is never sent in place of a redrawn one.
    await expect(sent).toHaveLength(0);
  },
};
