import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import { Box, Stack, Tabs } from '@chakra-ui/react';
import type { RecordDetail } from '../types';
import { RecordHeader } from './record-header';
import { RecordMetadata } from './record-metadata';
import { RecordFiles } from './record-files';
import { RecordKnowledge } from './record-knowledge';

const meta = {
  title: 'Records/Detail',
  component: RecordHeader,
  parameters: { layout: 'fullscreen' },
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
  createdAt: '2026-11-21T09:00:00.000Z',
  updatedAt: '2026-11-22T10:00:00.000Z',
};

/**
 * The panels of the finding tab, so a story can show the whole shape of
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
          <RecordMetadata record={value} />
        </Stack>
      </Box>
    </Box>
  );
}

/**
 * The tab bar of the detail screen.
 */
function TabsBar() {
  return (
    <Tabs.Root defaultValue="finding" variant="line" colorPalette="blue">
      <Tabs.List gap="7" borderBottomWidth="0">
        <Tabs.Trigger value="finding" height="12" px="0">
          The finding
        </Tabs.Trigger>
        <Tabs.Trigger value="works" height="12" px="0">
          Works made from this record
        </Tabs.Trigger>
        <Tabs.Trigger value="lineage" height="12" px="0">
          Lineage
        </Tabs.Trigger>
      </Tabs.List>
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
    // The status appears twice — as a badge in the header and as a row
    // in the metadata panel — so the query asks for both.
    await expect(canvas.getAllByText('Draft')).toHaveLength(2);
    await expect(canvas.getAllByText('Private')).toHaveLength(2);
    await expect(
      canvas.getByText(/No document is attached to this record/),
    ).toBeVisible();
  },
};

export const AConfirmedRecord: Story = {
  render: () => <Detail value={record} />,
  play: async ({ canvas }) => {
    await expect(canvas.getAllByText('Researcher confirmed')).toHaveLength(2);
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
    await expect(canvas.getByRole('tab', { name: 'The finding' })).toBeVisible();
    await expect(
      canvas.getByRole('tab', { name: 'Works made from this record' }),
    ).toBeVisible();
    await expect(canvas.getByRole('tab', { name: 'Lineage' })).toBeVisible();
  },
};

export const Vietnamese: Story = {
  globals: { locale: 'vi' },
  render: () => <Detail value={record} />,
  play: async ({ canvas }) => {
    await expect(
      canvas.getAllByText('Đã do nhà nghiên cứu xác nhận'),
    ).toHaveLength(2);
    await expect(canvas.getAllByText('Riêng tư')).toHaveLength(2);
  },
};
