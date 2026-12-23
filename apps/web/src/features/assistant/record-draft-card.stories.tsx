import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { expect, fn, within } from 'storybook/test';
import { RecordDraftCard } from './record-draft-card';

const meta = {
  title: 'Assistant/RecordDraftCard',
  component: RecordDraftCard,
  decorators: [
    (Story) => {
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      return (
        <QueryClientProvider client={client}>
          <Story />
        </QueryClientProvider>
      );
    },
  ],
  args: {
    draft: {
      title: 'Surface defect benchmarks used in industrial anomaly studies',
      problemStatement: 'Compare defect datasets across production lines.',
      researchQuestions: ['Which benchmarks are evaluated?'],
      claim: 'MVTec AD and MTD are used to evaluate industrial anomaly recall.',
      methodology:
        'Benchmark evaluation on MVTec AD and Magnetic Tile Defects.',
      evidence: 'Reported in PatchCore study.',
      finding: 'Patch-level features retain high defect recall.',
    },
  },
} satisfies Meta<typeof RecordDraftCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PreviewAndCreate: Story = {
  args: {
    canCreate: true,
    onCreate: fn(async () => ({ id: 'rec-123' })),
  },
  play: async ({ canvasElement, userEvent, args }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText(/Surface defect benchmarks used in industrial anomaly/),
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: /Edit|Chỉnh sửa/i }),
    );
    const titleInput = canvas.getByRole('textbox', { name: /Title|Tiêu đề/i });
    await userEvent.clear(titleInput);
    await userEvent.type(titleInput, 'Edited surface defect record');
    await userEvent.click(
      canvas.getByRole('button', {
        name: /Create draft record|Tạo bản nháp hồ sơ/i,
      }),
    );
    await expect(args.onCreate).toHaveBeenCalledTimes(1);
    await expect(args.onCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Edited surface defect record',
        evidenceOfAiUse: true,
      }),
    );
    await expect(
      canvas.getByRole('link', {
        name: /Open draft record|Mở bản nháp hồ sơ/i,
      }),
    ).toHaveAttribute('href', expect.stringContaining('/records/rec-123'));
  },
};

export const UnverifiedResults: Story = {
  args: { canCreate: true, onCreate: fn(async () => ({ id: 'rec-123' })) },
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    // Claim, evidence and finding. The method is the user's own plan.
    await expect(
      canvas.getAllByText(/^(Unverified|Chưa kiểm chứng)$/),
    ).toHaveLength(3);
    await userEvent.click(
      canvas.getByRole('button', { name: /Edit|Chỉnh sửa/i }),
    );
    await expect(
      canvas.getAllByRole('textbox', {
        name: /\((unverified|chưa kiểm chứng)\)/i,
      }),
    ).toHaveLength(3);
  },
};

export const OmittedResults: Story = {
  args: {
    canCreate: true,
    draft: { title: 'Shade and heat', omitted: ['finding'] },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      /(Left out|Phần bị bỏ).*(finding|phát hiện|kết quả)/i,
    );
  },
};

export const ShortenedResults: Story = {
  args: {
    canCreate: true,
    draft: {
      title: 'Shade and heat',
      evidence: 'Shade lowered the surface temperature [1].',
      shortened: ['evidence'],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      /(Shortened|Đã lược bớt).*(evidence|bằng chứng)/i,
    );
    await expect(canvas.getByText(/Shade lowered/)).toBeVisible();
  },
};

export const NonResearcherReadOnly: Story = {
  args: {
    canCreate: false,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByRole('button', {
        name: /Create draft record|Tạo bản nháp hồ sơ/i,
      }),
    ).not.toBeInTheDocument();
    await expect(canvas.getByRole('status')).toBeVisible();
  },
};

export const QuestionLimits: Story = {
  args: { canCreate: true, onCreate: fn(async () => ({ id: 'saved' })) },
  play: async ({ canvasElement, userEvent, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: /Edit|Chỉnh sửa/i }),
    );
    const input = canvas.getByRole('textbox', {
      name: /Research questions|Câu hỏi nghiên cứu/i,
    });
    const submit = canvas.getByRole('button', {
      name: /Create draft record|Tạo bản nháp hồ sơ/i,
    });
    const questions = Array.from({ length: 21 }, (_, i) => 'Q' + (i + 1));
    const fill = async (text: string) => {
      await userEvent.clear(input);
      await userEvent.click(input);
      await userEvent.paste(text);
    };
    await fill(questions.join('\n'));
    await expect(
      await canvas.findByText(/20 (research questions|câu hỏi)/i),
    ).toBeVisible();
    await expect(submit).toBeDisabled();
    await expect(input).toHaveValue(questions.join('\n'));
    await fill('a'.repeat(1001));
    await expect(
      await canvas.findByText(/1000 (characters|ký tự)/i),
    ).toBeVisible();
    await expect(submit).toBeDisabled();
    await expect(args.onCreate).not.toHaveBeenCalled();
    const valid = [...questions.slice(0, 19), 'b'.repeat(1000)];
    await fill('  ' + valid.join('\n\n') + '  ');
    await userEvent.click(
      canvas.getByRole('button', { name: /Preview|Xem trước/i }),
    );
    await expect(canvas.getByText(valid.join(' · '))).toBeVisible();
    await userEvent.click(submit);
    await expect(args.onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ researchQuestions: valid }),
    );
  },
};

export const RecheckWhileEditing: Story = {
  args: { canCreate: true, onCreate: fn(async () => ({ id: 'once' })) },
  render: function Recheck(args) {
    const [pending, setPending] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setPending(!pending)}>
          Toggle access check
        </button>
        <RecordDraftCard {...args} suspended={pending} />
      </>
    );
  },
  play: async ({ canvasElement, userEvent, args }) => {
    const canvas = within(canvasElement);
    const toggle = () =>
      userEvent.click(
        canvas.getByRole('button', { name: 'Toggle access check' }),
      );
    const title = () => canvas.getByRole('textbox', { name: /Title|Tiêu đề/i });
    const create = { name: /Create draft record|Tạo bản nháp hồ sơ/i };
    await userEvent.click(
      canvas.getByRole('button', { name: /Edit|Chỉnh sửa/i }),
    );
    await userEvent.clear(title());
    await userEvent.type(title(), 'Revised title');
    await toggle();
    await expect(canvas.queryByRole('textbox')).not.toBeInTheDocument();
    await expect(canvas.queryByRole('button', create)).not.toBeInTheDocument();
    await toggle();
    await expect(title()).toHaveValue('Revised title');
    await userEvent.click(canvas.getByRole('button', create));
    await expect(await canvas.findByRole('link')).toBeVisible();
    await toggle();
    await expect(canvas.queryByRole('link')).not.toBeInTheDocument();
    await toggle();
    await expect(canvas.getByRole('link')).toBeVisible();
    await expect(canvas.queryByRole('button', create)).not.toBeInTheDocument();
    await expect(args.onCreate).toHaveBeenCalledTimes(1);
  },
};
