import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, fn } from 'storybook/test';
import { RecordCreationDetails } from './record-creation-details';

const meta = {
  title: 'Records/Creation/Details',
  component: RecordCreationDetails,
  parameters: { layout: 'fullscreen' },
  // The container picker reads the groups and the projects of the caller,
  // so the story needs a query client.
  decorators: [
    (Story) => (
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { enabled: false } } })
        }
      >
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: {
    isSubmitting: false,
    submitError: undefined,
    onBack: fn(),
    onSubmit: fn(),
  },
  globals: { locale: 'en' },
} satisfies Meta<typeof RecordCreationDetails>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const TheKnowledge: Story = {
  play: async ({ canvas, userEvent }) => {
    const title = canvas.getByRole('textbox', { name: /Title/ });
    await userEvent.type(title, 'Attention degrades beyond 30k tokens');

    await userEvent.click(
      canvas.getByRole('button', { name: /Add a question/ }),
    );
    const question = await canvas.findByRole('textbox', {
      name: /Question 1/,
    });
    await userEvent.type(question, 'Where does the degradation start?');

    await expect(canvas.getByText(/Research questions/)).toBeVisible();
  },
};

export const TheContainer: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/Where the record belongs/)).toBeVisible();
    await expect(canvas.getByText(/Topic/)).toBeVisible();
  },
};

export const ARefusedSubmission: Story = {
  args: {
    submitError: 'The record could not be created. Please try again.',
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'The record could not be created. Please try again.',
    );
  },
};

export const Vietnamese: Story = {
  globals: { locale: 'vi' },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('heading', { name: /Ghi lại phát hiện/ }),
    ).toBeVisible();
    await expect(
      canvas.getByRole('textbox', { name: /Tiêu đề/ }),
    ).toBeVisible();
  },
};
