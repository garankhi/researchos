import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect } from 'storybook/test';
import { AXIOS_INSTANCE } from '@/lib/axios-instance';
import { useSessionStore } from '@/features/identity';
import {
  RecordContainerPicker,
  type RecordContainerSelection,
} from './record-container-picker';

/**
 * The groups the caller is a member of.
 */
const groups = [
  {
    id: '1d1c4a70-0000-4000-8000-000000000001',
    name: 'Vietnamese Language and Retrieval Group',
    slug: 'vietnamese-language-and-retrieval-group',
    description: null,
    groupType: 'LAB',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: '1d1c4a70-0000-4000-8000-000000000002',
    name: 'Computer Vision for Manufacturing Lab',
    slug: 'computer-vision-for-manufacturing-lab',
    description: null,
    groupType: 'LAB',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
];

/**
 * The projects the caller reaches.
 */
const projects = [
  {
    id: '2d2c4a70-0000-4000-8000-000000000001',
    code: 'RETRIEVAL-2026',
    title: 'Retrieval-augmented generation for Vietnamese',
    description: null,
    status: 'ACTIVE',
    groupId: '1d1c4a70-0000-4000-8000-000000000001',
    directionId: null,
    startDate: null,
    endDate: null,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00Z',
  },
];

/**
 * The picker as the creation form uses it: the selection lives in the
 * state of the screen, and the picker reports the new one.
 */
function StatefulPicker({
  initial = {},
}: {
  initial?: RecordContainerSelection;
}) {
  const [value, setValue] = useState<RecordContainerSelection>(initial);
  return <RecordContainerPicker value={value} onChange={setValue} />;
}

const meta = {
  title: 'Records/Creation/Container picker',
  component: StatefulPicker,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: {
    initial: {},
  },
  globals: { locale: 'en' },
  beforeEach() {
    /*
     * The picker offers the groups of the signed-in account, so the
     * session has to know who that is.
     */
    useSessionStore.setState({
      user: {
        id: 'a1a4c870-0000-4000-8000-000000000001',
        email: 'researcher@researchos.local',
        fullName: 'Tran Quang',
        userType: 'FACULTY',
        departmentUnit: 'Computer Science',
        academicRank: 'ASSOC_PROF',
        academicDegree: 'PHD',
        roles: ['RESEARCHER'],
        avatarUrl: null,
        onboardingCompleted: true,
        profileConfirmed: true,
        mustChangePassword: false,
      },
      isResolved: true,
    });

    const interceptor = AXIOS_INSTANCE.interceptors.request.use((config) => {
      if (config.url?.startsWith('/research-groups')) {
        config.adapter = async () => ({
          config,
          data: { items: groups, meta: { total: groups.length } },
          status: 200,
          statusText: 'OK',
          headers: {},
        });
      }
      if (config.url?.startsWith('/research-projects')) {
        config.adapter = async () => ({
          config,
          data: { items: projects, meta: { total: projects.length } },
          status: 200,
          statusText: 'OK',
          headers: {},
        });
      }
      return config;
    });
    return () => AXIOS_INSTANCE.interceptors.request.eject(interceptor);
  },
} satisfies Meta<typeof StatefulPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * A record may stand on its own, so the picker starts with no kind
 * chosen and shows no second dropdown.
 */
export const NoContainer: Story = {
  play: async ({ canvas }) => {
    const kind = await canvas.findByLabelText(/Where the record belongs/);
    await expect(kind).toHaveValue('NONE');
    await expect(canvas.queryByLabelText(/Research group/)).toBeNull();
    await expect(canvas.queryByLabelText(/Research project/)).toBeNull();
  },
};

/**
 * Choosing a group brings the list of groups with it.
 */
export const AGroup: Story = {
  play: async ({ canvas, userEvent }) => {
    const kind = await canvas.findByLabelText(/Where the record belongs/);
    await userEvent.selectOptions(kind, 'GROUP');

    const group = await canvas.findByLabelText(/Research group/);
    await expect(group).toBeVisible();
    await expect(
      canvas.getByRole('option', { name: /Retrieval Group/ }),
    ).toBeVisible();
    await expect(canvas.queryByLabelText(/Research project/)).toBeNull();
  },
};

/**
 * Choosing a project brings the list of projects with it.
 */
export const AProject: Story = {
  play: async ({ canvas, userEvent }) => {
    const kind = await canvas.findByLabelText(/Where the record belongs/);
    await userEvent.selectOptions(kind, 'PROJECT');

    const project = await canvas.findByLabelText(/Research project/);
    await expect(project).toBeVisible();
    await expect(
      canvas.getByRole('option', {
        name: /Retrieval-augmented generation for Vietnamese/,
      }),
    ).toBeVisible();
    await expect(canvas.queryByLabelText(/Research group/)).toBeNull();
  },
};

/**
 * Switching the kind drops the container of the old kind.
 *
 * A group and a project are two different rooms, and a record is filed
 * into one of them.
 */
export const SwitchingTheKind: Story = {
  args: {
    initial: { kind: 'GROUP', groupId: groups[0].id },
  },
  play: async ({ canvas, userEvent }) => {
    const kind = await canvas.findByLabelText(/Where the record belongs/);
    await expect(kind).toHaveValue('GROUP');

    const group = await canvas.findByLabelText(/Research group/);
    await expect(group).toHaveValue(groups[0].id);

    await userEvent.selectOptions(kind, 'PROJECT');

    const project = await canvas.findByLabelText(/Research project/);
    await expect(project).toHaveValue('');
    await expect(canvas.queryByLabelText(/Research group/)).toBeNull();
  },
};
