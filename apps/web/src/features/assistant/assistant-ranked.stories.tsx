'use client';

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, within } from 'storybook/test';
import { PdfSelection } from './assistant-pdf';
import { EvidenceResults } from './assistant-sources';

const step = 'Đất ngập nước · coastal wetlands';
const reason = '“ảnh vệ tinh” → “satellite observations of coastal wetlands”';
const paper = {
  id: 'tidal',
  title: 'Seasonal changes in tidal marshes',
  year: 2025,
  authors: 'A. Example, B. Sample',
  pdfAvailable: true,
  unavailable: false,
};
const candidate = {
  paper,
  reason,
  researchers: [{ id: 'sample', name: 'B. Sample', works: 3 }],
};
const source = {
  id: paper.id,
  title: paper.title,
  kind: 'OUTPUT',
  excerpt: 'Short abstract',
  pdfAvailable: true,
};
const toggle = fn();
const meta = {
  title: 'Assistant/Ranked search',
  component: EvidenceResults,
  args: {
    id: 'turn',
    account: 'demo',
    evidence: true,
    data: {
      answer: '',
      sources: [source],
      discovery: { steps: [step], candidates: [candidate] },
    },
  },
  decorators: [
    (Story) => (
      <PdfSelection.Provider
        value={{ messageId: 'turn', choices: [], limit: 2, toggle }}
      >
        <Story />
      </PdfSelection.Provider>
    ),
  ],
} satisfies Meta<typeof EvidenceResults>;
export default meta;
type Story = StoryObj<typeof meta>;

export const RankedChat: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(reason)).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: paper.title }),
    ).toHaveAttribute('href', '/outputs/tidal');
    await expect(
      canvas.getByRole('link', { name: /B\. Sample/ }),
    ).toHaveAttribute('href', '/profile/sample');
    await expect(canvas.queryByText(step)).not.toBeInTheDocument();
    await userEvent.click(
      canvas.getByText(/How these papers were found|Cách tìm và xếp hạng/),
    );
    await expect(canvas.getByText(step)).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: /PDF \[1\]/ }));
    await expect(toggle).toHaveBeenCalledWith({
      id: paper.id,
      index: 1,
      title: paper.title,
    });
    await expect(
      canvas.getByRole('button', { name: /Seasonal changes/ }),
    ).toBeEnabled();
  },
};
export const ChangedOrder: Story = {
  args: {
    data: { ...meta.args.data, sources: [{ ...source, id: 'different' }] },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toBeVisible();
    await expect(canvas.queryByText(reason)).not.toBeInTheDocument();
    await expect(canvas.queryByRole('link')).not.toBeInTheDocument();
    await expect(
      canvas.queryByRole('button', { name: /PDF|Save|Lưu/ }),
    ).not.toBeInTheDocument();
  },
};
export const EmptySearch: Story = {
  args: {
    data: {
      answer: '',
      sources: [],
      notice: 'empty',
      discovery: { steps: [step], candidates: [] },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(step)).toBeVisible();
    await expect(canvas.getByRole('status')).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: /PDF|Save|Lưu/ }),
    ).not.toBeInTheDocument();
  },
};
