import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { AssistantPrototype } from './assistant-prototype';

const meta = {
  title: 'Assistant/Research Assistant',
  component: AssistantPrototype,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof AssistantPrototype>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Comparison: Story = {};
export const OutsideSample: Story = {
  args: { startEmpty: true },
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    const input = await canvas.findByRole('textbox');
    await userEvent.type(input, 'Tìm nghiên cứu về ngôn ngữ học{Enter}');
    await expect(
      await canvas.findByText(
        /This demo covers|Bản demo chỉ có/,
        {},
        { timeout: 5000 },
      ),
    ).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: /View evidence|Xem bằng chứng/ }),
    ).toBeNull();
  },
};
export const NewConversation: Story = { args: { startEmpty: true } };
export const Evidence: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', {
        name: /View evidence 2|Xem bằng chứng 2/,
      }),
    );
    const dialog = await within(canvasElement.ownerDocument.body).findByRole(
      'dialog',
    );
    await expect(dialog).toHaveTextContent('1,200 electroluminescence');
    await userEvent.keyboard('{Escape}');
  },
};
export const ChooseSources: Story = {
  args: { startEmpty: true },
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', {
        name: /All sample papers|Tất cả bài mẫu/,
      }),
    );
    const drawer = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog'),
    );
    await userEvent.click(
      await drawer.findByText(/Visual inspection of panel/),
    );
    await userEvent.keyboard('{Escape}');
    await userEvent.click(
      await canvas.findByRole('button', {
        name: /Compare methods|So sánh phương pháp/,
      }),
    );
    await expect(
      await canvas.findByText(/560/, {}, { timeout: 5000 }),
    ).toBeVisible();
    await expect(canvas.queryByText(/840/)).toBeNull();
  },
};
