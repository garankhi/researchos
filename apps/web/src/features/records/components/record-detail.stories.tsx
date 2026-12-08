import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import { Box, Stack, Tabs } from '@chakra-ui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import type { RecordDetail } from '../types';
import { RecordHeader } from './record-header';
import { RecordFiles } from './record-files';
import { RecordKnowledge } from './record-knowledge';

const meta = {
  title: 'Records/Detail',
  component: RecordHeader,
  parameters: { layout: 'fullscreen' },
  /*
   * The file panel writes the record's documents, so it needs the query
   * client and the snackbar it reports through. The queries are
   * disabled, so they resolve empty and nothing leaves the browser.
   */
  decorators: [
    (Story) => (
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { enabled: false } } })
        }
      >
        <SnackbarProvider>
          <Story />
        </SnackbarProvider>
      </QueryClientProvider>
    ),
  ],
  args: { record: {} as RecordDetail },
  globals: { locale: 'en' },
} satisfies Meta<typeof RecordHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

const record: RecordDetail = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Attention degrades beyond 30k tokens',
  ownerId: '22222222-2222-4222-8222-222222222222',
  problemStatement:
    'Long-context models are evaluated on retrieval, not on the arithmetic of the context itself.',
  researchQuestions: [
    'Where does the degradation start?',
    'Does it depend on the position of the needle?',
  ],
  claim: 'Accuracy falls off sharply past 30k tokens.',
  evidence: 'The needle-in-a-haystack run, repeated 200 times.',
  methodology:
    'A synthetic haystack of 128k tokens, ten lengths, 20 runs each.',
  finding: 'The cliff is sharp rather than gradual.',
  evidenceOfAiUse: true,
  aiTaskDescription: 'Generated the synthetic haystack.',
  aiContributionSummary: 'The haystack and the scoring script.',
  humanDecisionPoints: 'The choice of the ten lengths, reviewed by a human.',
  recordStatus: 'RESEARCHER_CONFIRMED',
  visibility: 'PRIVATE',
  published: false,
  groupId: null,
  projectId: null,
  topicId: null,
  isOwner: true,
  files: [
    {
      id: 'file-1',
      fileName: 'needle-haystack-results.csv',
      mimeType: 'text/csv',
      sizeBytes: 2048,
      visibility: 'PRIVATE',
      uploadedAt: '2026-11-21T09:00:00.000Z',
    },
  ],
  validations: [
    {
      id: 'validation-1',
      validatorId: '33333333-3333-4333-8333-333333333333',
      validatorName: 'Grace Hopper',
      validatorAvatarUrl: null,
      validationType: 'PEER_REVIEW',
      evidence: 'I re-ran the benchmark on the 128k haystack.',
      note: 'The cliff holds.',
      isSelfValidation: false,
      createdAt: '2026-11-22T08:00:00.000Z',
    },
  ],
  canValidate: true,
  createdAt: '2026-11-21T09:00:00.000Z',
  updatedAt: '2026-11-22T10:00:00.000Z',
};

/**
 * The panels of the record tab, so a story can show the whole shape of
 * the screen without the network the shell needs.
 */
function Detail({ value }: { value: RecordDetail }) {
  return (
    <Box bg="home.background" minH="100dvh" color="fg">
      <Box
        bg="bg.panel"
        borderBottomWidth="1px"
        borderColor="border"
        px="6"
        py="6"
      >
        <RecordHeader record={value} />
      </Box>
      <Box px="6" py="6">
        <Stack gap="4" maxW="64rem">
          <RecordKnowledge record={value} />
          <RecordFiles record={value} />
        </Stack>
      </Box>
    </Box>
  );
}

/**
 * The tab bar of the detail screen.
 *
 * Each tab points at its panel with `aria-controls`, so the panels are
 * here too: a trigger that names a panel which is not in the document
 * is an invalid ARIA reference, and the accessibility check says so.
 */
function TabsBar() {
  return (
    <Tabs.Root defaultValue="finding" variant="line" colorPalette="blue">
      <Tabs.List gap="7" borderBottomWidth="0">
        <Tabs.Trigger value="finding" height="12" px="0">
          The record
        </Tabs.Trigger>
        <Tabs.Trigger value="works" height="12" px="0">
          Works
        </Tabs.Trigger>
        <Tabs.Trigger value="lineage" height="12" px="0">
          Lineage
        </Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="finding" pt="0" />
      <Tabs.Content value="works" pt="0" />
      <Tabs.Content value="lineage" pt="0" />
    </Tabs.Root>
  );
}

export const ADraft: Story = {
  render: () => (
    <Detail
      value={{
        ...record,
        recordStatus: 'DRAFT',
        evidence: null,
        methodology: null,
        finding: null,
        files: [],
        updatedAt: record.createdAt,
      }}
    />
  ),
  play: async ({ canvas }) => {
    // The status appears once, as a badge in the header — the record
    // details panel that used to repeat it is gone.
    await expect(canvas.getAllByText('Draft')).toHaveLength(1);
    // The audience appears once, as the header's badge. A draft carries
    // no document here, so there is no second badge to match it.
    await expect(canvas.getAllByText('Private')).toHaveLength(1);
    // The owner is offered the place to add the first document, so the
    // empty state is the invitation rather than a bare line of text.
    await expect(canvas.getByText('Add a document')).toBeVisible();
  },
};

export const AConfirmedRecord: Story = {
  render: () => <Detail value={record} />,
  play: async ({ canvas }) => {
    await expect(canvas.getAllByText('Researcher confirmed')).toHaveLength(1);
    await expect(canvas.getByText(/Attention degrades beyond/)).toBeVisible();
    await expect(canvas.getByText(/needle-haystack-results.csv/)).toBeVisible();
    await expect(canvas.getByText('AI disclosure')).toBeVisible();
  },
};

export const ATabs: Story = {
  render: () => (
    <Box bg="bg.panel" px="6" py="4" color="fg">
      <TabsBar />
    </Box>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('tab', { name: 'The record' })).toBeVisible();
    await expect(canvas.getByRole('tab', { name: 'Works' })).toBeVisible();
    await expect(canvas.getByRole('tab', { name: 'Lineage' })).toBeVisible();
  },
};

export const Vietnamese: Story = {
  globals: { locale: 'vi' },
  render: () => <Detail value={record} />,
  play: async ({ canvas }) => {
    await expect(
      canvas.getAllByText('Đã do nhà nghiên cứu xác nhận'),
    ).toHaveLength(1);
    // The audience appears twice: as the header's badge and as the
    // document's own badge, because a document inherits it.
    await expect(canvas.getAllByText('Riêng tư')).toHaveLength(2);
  },
};
