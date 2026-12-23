import { Box } from '@chakra-ui/react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import { QueryProvider } from '@/components/providers/query-provider';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import { OutputCard, toOutputCardData } from './output-card';

function square(hue: number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="hsl(${hue} 50% 60%)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function CardWithFigures({
  count,
  sourceUrl,
}: {
  count: number;
  sourceUrl?: string;
}) {
  return (
    <Box maxW="3xl" bg="bg.panel">
      <OutputCard
        data={toOutputCardData({
          id: 'article',
          title: 'Water quality in the Mekong Delta',
          outputType: 'ARTICLE',
          releasedAt: '2026-11-01T00:00:00Z',
          figures: Array.from({ length: count }, (_, index) => ({
            src: square(index * 40),
            href: `https://api.test.invalid/figures/${index + 1}`,
            number: index + 1,
          })),
          figureSourceUrl: sourceUrl,
        })}
      />
    </Box>
  );
}

const meta = {
  title: 'Outputs/Card Figures',
  component: CardWithFigures,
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
} satisfies Meta<typeof CardWithFigures>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OneFigureStaysSmall: Story = {
  args: { count: 1 },
  play: async ({ canvas }) => {
    const figure = canvas.getByRole('link', { name: 'Open figure 1' });
    const title = canvas.getByRole('heading', { level: 3 });
    await expect(figure.offsetWidth).toBeLessThan(title.offsetWidth / 4);
  },
};

export const FiveFigures: Story = {
  args: { count: 5 },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('listitem')).toHaveLength(5);
    await expect(
      canvas.getByRole('link', { name: 'Open figure 5' }),
    ).toHaveAttribute('href', 'https://api.test.invalid/figures/5');
  },
};

export const MoreFiguresLeadToTheArticle: Story = {
  args: { count: 6 },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('listitem')).toHaveLength(5);
    await expect(canvas.getByText('+1')).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: 'View 1 more figures' }),
    ).toHaveAttribute('href', expect.stringMatching(/\/outputs\/article$/));
    // Only the borrowed example names another article as its source.
    await expect(canvas.queryByText(/CC BY/)).toBeNull();
  },
};

export const BorrowedFiguresNameTheirSource: Story = {
  args: { count: 9, sourceUrl: 'https://doi.org/10.1234/source' },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('link', { name: 'View 4 more figures' }),
    ).toHaveAttribute('href', 'https://doi.org/10.1234/source');
    await expect(canvas.getByText(/CC BY/)).toBeVisible();
  },
};
