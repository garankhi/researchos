import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, within } from 'storybook/test';
import { AssistantListing, ListContinuation } from './assistant-listing';

const messageId = 'example';
const send = fn();
const random = {
  entity: 'papers',
  order: 'random',
  limit: 2,
  offset: 0,
} as const;
const meta = {
  title: 'Assistant/Listing',
  component: AssistantListing,
  args: {
    messageId,
    listing: random,
    count: 2,
    children: (
      <>
        <div>[1] Coastlines and flood exposure</div>
        <div>[2] Monitoring wetlands from orbit</div>
      </>
    ),
  },
  decorators: [
    (Story) => (
      <ListContinuation.Provider value={{ messageId, send }}>
        <Story />
      </ListContinuation.Provider>
    ),
  ],
} satisfies Meta<typeof AssistantListing>;
export default meta;
type Story = StoryObj<typeof meta>;

export const RandomPapers: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const region = canvas.getByRole('region', { name: /2 papers|2 bài báo/ });
    await expect(region).toHaveTextContent(/Random selection|Chọn ngẫu nhiên/);
    const more = canvas.getByRole('button', { name: /Show 2 more|Xem thêm 2/ });
    await userEvent.click(more);
    await expect(send).toHaveBeenCalledWith(
      expect.stringMatching(/Show 2 more results|Xem thêm 2 kết quả/),
    );
  },
};

export const PreviousTurn: Story = {
  args: {
    messageId: 'earlier',
    listing: {
      ...random,
      keyword: 'satellite',
      hasPdf: true,
      fromYear: 2022,
      toYear: 2024,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('region')).toHaveTextContent(
      /satellite.*2022.*2024.*PDF/,
    );
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

export const LatestProjects: Story = {
  args: {
    listing: {
      ...random,
      entity: 'projects',
      order: 'newest',
      status: 'IN_PROGRESS',
    },
    count: 1,
    children: <div>[1] Coastal sensor network</div>,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const region = canvas.getByRole('region', { name: /1 project|1 dự án/ });
    await expect(region).toHaveTextContent(/Newest first|Mới nhất trước/);
    await expect(region).toHaveTextContent(/In progress|Đang thực hiện/);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      /No more|Đã hết/,
    );
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

export const Empty: Story = {
  args: { count: 0, children: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      /No results|Không có kết quả/,
    );
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

export const NoMoreResults: Story = {
  args: { listing: { ...random, offset: 2 }, count: 0, children: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      /No more|Đã hết/,
    );
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};
