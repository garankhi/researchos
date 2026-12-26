import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { AssistantComparison } from './assistant-comparison';
import { comparisonRows } from './pdf-comparison';

const coastal = {
  title: 'Coastal wetlands',
  id: 'a',
  kind: 'OUTPUT',
  fileId: 'coastal',
  page: 4,
  excerpt: '',
};
const sources = [
  coastal,
  { ...coastal, page: 9 },
  { ...coastal, title: 'Inland marshes', id: 'b', fileId: 'inland', page: 2 },
];
const shared = { text: 'Both surveys measured salinity.', refs: [2, 3] };
const rows = comparisonRows(sources, [
  { text: 'Researchers sampled 37 wells.', refs: [1] },
  { text: 'The study covered 62 wells.', refs: [3] },
  shared,
])!;
const meta = {
  title: 'Assistant/Comparison',
  component: AssistantComparison,
  args: { sources, rows },
} satisfies Meta<typeof AssistantComparison>;
export default meta;
type Story = StoryObj<typeof meta>;

export const TwoPapers: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const table = within(within(canvasElement).getByRole('table'));
    const headers = table.getAllByRole('columnheader');
    await expect(headers).toHaveLength(3);
    await expect(headers[1]).toHaveTextContent(coastal.title);
    await expect(headers[2]).toHaveTextContent(sources[2].title);
    await expect(table.getAllByText(shared.text)).toHaveLength(1);
    const citations = within(table.getAllByRole('cell')[2]).getAllByRole(
      'button',
    );
    await expect(citations[0]).toHaveAccessibleName(
      /\[2\].*9.*Coastal wetlands/,
    );
    await expect(citations[1]).toHaveAccessibleName(/\[3\].*2.*Inland marshes/);
    citations[0].focus();
    await userEvent.tab();
    await expect(citations[1]).toHaveFocus();
  },
};

const three = [
  ...sources,
  { ...coastal, title: 'River deltas', id: 'c', fileId: 'river', page: 7 },
];
const subset = {
  aspect: 'method',
  text: 'Two surveys used sensors.',
  refs: [2, 4],
};
export const ThreePapers: Story = {
  args: {
    sources: three,
    rows: comparisonRows(
      three,
      [
        { aspect: 'method', text: 'Fixed transects.', refs: [1] },
        { aspect: 'method', text: 'Field interviews.', refs: [3] },
        { aspect: 'method', text: 'Random sampling.', refs: [4] },
        subset,
        { aspect: 'results', text: 'Salinity rose in spring.', refs: [2] },
      ],
      ['method', 'results', 'limitations'],
    )!,
  },
  play: async ({ canvasElement }) => {
    const table = within(within(canvasElement).getByRole('table'));
    await expect(table.getAllByRole('columnheader')).toHaveLength(4);
    const rows = table.getAllByRole('row');
    await expect(rows).toHaveLength(5);
    const cells = within(rows[1]).getAllByRole('cell');
    await expect(cells[2]).toHaveTextContent('Random sampling.');
    await expect(within(cells[2]).getByRole('button')).toHaveAccessibleName(
      /\[4\].*7.*River deltas/,
    );
    await expect(rows[2]).toHaveTextContent(subset.text);
    await expect(rows[2]).toHaveTextContent('Coastal wetlands');
    await expect(rows[2]).toHaveTextContent('River deltas');
    await expect(rows[2]).not.toHaveTextContent('Inland marshes');
    const missing = within(rows[4]).getAllByRole('cell');
    await expect(missing).toHaveLength(3);
    for (const cell of missing) {
      await expect(cell).toHaveTextContent(/No verified finding|Chưa xác minh/);
      await expect(within(cell).queryByRole('button')).toBeNull();
    }
  },
};

export const NarrowComparison: Story = {
  args: ThreePapers.args,
  decorators: [
    (Story) => (
      <div style={{ width: 320, maxWidth: '100%' }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole('table');
    const firstCell = within(table).getAllByRole('cell')[0];
    await expect(within(firstCell).getByText(coastal.title)).toBeVisible();
    await expect(table.scrollWidth).toBeLessThanOrEqual(table.clientWidth);
  },
};

export const PartialEvidence: Story = {
  args: {
    rows: comparisonRows(sources, [
      { text: 'Researchers sampled 37 wells.', refs: [1, 2] },
    ])!,
  },
  play: async ({ canvasElement }) => {
    const cells = within(canvasElement).getAllByRole('cell');
    await expect(cells).toHaveLength(2);
    await expect(cells[1]).not.toBeEmptyDOMElement();
    await expect(within(cells[1]).queryByRole('button')).toBeNull();
  },
};
