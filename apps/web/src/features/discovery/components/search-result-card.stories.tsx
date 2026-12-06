import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect } from 'storybook/test';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import type { SearchResultItemDto } from '@/lib/api/models';
import { SearchResultCard } from './search-result-card';

const userId = 'reader';

function item(
  entityType: SearchResultItemDto['entityType'],
  entityId: string,
  title: string,
  subtitle?: {
    authorsText: string;
    subtitleEntityType: SearchResultItemDto['subtitleEntityType'];
    subtitleEntityId: string;
  },
  fullTextMatch: SearchResultItemDto['fullTextMatch'] = null,
  project?: {
    projectType: SearchResultItemDto['projectType'];
    leadId: string;
    leadName: string;
    groupId: string | null;
    groupName: string | null;
  },
): SearchResultItemDto {
  return {
    entityType,
    entityId,
    revisionId: null,
    ownerId: null,
    scopeType: 'PERSONAL',
    audience: 'FPTU_COMMUNITY',
    accessGroupId: null,
    title,
    // The generated type is wider than the wire: the API sends a string
    // here, and the card narrows it at runtime.
    body: 'A short description of the entity.' as unknown as SearchResultItemDto['body'],
    authorsText: (subtitle?.authorsText ??
      'Minh Nguyen, Linh Tran') as unknown as SearchResultItemDto['authorsText'],
    rank: 1,
    updatedAt: '2026-02-01T12:00:00.000Z',
    avatarUrl: null,
    subtitleEntityType: subtitle?.subtitleEntityType ?? null,
    subtitleEntityId: (subtitle?.subtitleEntityId ??
      null) as unknown as SearchResultItemDto['subtitleEntityId'],
    projectType: project?.projectType ?? null,
    leadId: (project?.leadId ??
      null) as unknown as SearchResultItemDto['leadId'],
    leadName: project?.leadName ?? null,
    groupId: (project?.groupId ??
      null) as unknown as SearchResultItemDto['groupId'],
    groupName: project?.groupName ?? null,
    fullTextMatch,
  };
}

const meta = {
  title: 'Discovery/Search result card',
  component: SearchResultCard,
  decorators: [
    (Story) => (
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { staleTime: Infinity } },
          })
        }
      >
        <SnackbarProvider>
          <Story />
        </SnackbarProvider>
      </QueryClientProvider>
    ),
  ],
  parameters: {
    layout: 'fullscreen',
  },
  args: {
    item: item('RESEARCHER', 'researcher-1', 'A researcher'),
    userId,
    canFollow: false,
    follows: new Set<string>(),
    followsReady: true,
  },
} satisfies Meta<typeof SearchResultCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Every kind of result links to the screen that shows it, so a reader can
 * open any of them from the search.
 */
export const EveryResultLinksToItsScreen: Story = {
  args: {
    item: item('RESEARCHER', 'researcher-1', 'A researcher'),
  },
  render: () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <SearchResultCard
        item={item('RESEARCHER', 'researcher-1', 'A researcher')}
        userId={userId}
        canFollow={false}
        follows={new Set<string>()}
        followsReady
      />
      <SearchResultCard
        item={item('GROUP', 'group-1', 'A research group')}
        userId={userId}
        canFollow={false}
        follows={new Set<string>()}
        followsReady
      />
      <SearchResultCard
        item={item('OUTPUT', 'output-1', 'A published output')}
        userId={userId}
        canFollow={false}
        follows={new Set<string>()}
        followsReady
      />
      <SearchResultCard
        item={item('OPPORTUNITY', 'opportunity-1', 'An opportunity')}
        userId={userId}
        canFollow={false}
        follows={new Set<string>()}
        followsReady
      />
    </div>
  ),
  globals: { locale: 'en' },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('link', { name: 'A researcher' }),
    ).toHaveAttribute('href', '/profile/researcher-1');
    await expect(
      canvas.getByRole('link', { name: 'A research group' }),
    ).toHaveAttribute('href', '/groups/group-1');
    await expect(
      canvas.getByRole('link', { name: 'A published output' }),
    ).toHaveAttribute('href', '/outputs/output-1');
    await expect(
      canvas.getByRole('link', { name: 'An opportunity' }),
    ).toHaveAttribute('href', '/opportunities/opportunity-1');
  },
};

/**
 * The subtitle of a result names an entity too: a group's names its
 * leader, an opportunity's names the group that published it. Both link
 * to the screen of the entity they name.
 */
export const SubtitleLinksToItsEntity: Story = {
  args: {
    item: item('GROUP', 'group-1', 'Robotics Lab', {
      authorsText: 'Dr. Lead',
      subtitleEntityType: 'RESEARCHER',
      subtitleEntityId: 'researcher-9',
    }),
  },
  render: () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <SearchResultCard
        item={item('GROUP', 'group-1', 'Robotics Lab', {
          authorsText: 'Dr. Lead',
          subtitleEntityType: 'RESEARCHER',
          subtitleEntityId: 'researcher-9',
        })}
        userId={userId}
        canFollow={false}
        follows={new Set<string>()}
        followsReady
      />
      <SearchResultCard
        item={item('OPPORTUNITY', 'opportunity-1', 'RA Position in Vision', {
          authorsText: 'AI & Robotics Lab',
          subtitleEntityType: 'GROUP',
          subtitleEntityId: 'group-2',
        })}
        userId={userId}
        canFollow={false}
        follows={new Set<string>()}
        followsReady
      />
    </div>
  ),
  globals: { locale: 'en' },
  play: async ({ canvas }) => {
    // A group's leader is labelled, and the name links to their profile.
    await expect(canvas.getByText('Leader:')).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: 'Dr. Lead' }),
    ).toHaveAttribute('href', '/profile/researcher-9');

    // An opportunity names the group that published it, without a label.
    await expect(
      canvas.getByRole('link', { name: 'AI & Robotics Lab' }),
    ).toHaveAttribute('href', '/groups/group-2');
  },
};

/**
 * A project result names the four things a project entry names: the
 * project itself, the kind of project it is, the person who leads it and
 * the group it belongs to. Each of them links to its own screen.
 */
export const ProjectNamesItsLeadAndGroup: Story = {
  args: {
    item: item(
      'PROJECT',
      'project-1',
      'Federated learning for imaging',
      undefined,
      null,
      {
        projectType: 'COLLABORATIVE_RESEARCH',
        leadId: 'researcher-9',
        leadName: 'Dr. Lead',
        groupId: 'group-2',
        groupName: 'Biomedical Imaging Group',
      },
    ),
  },
  render: () => (
    <SearchResultCard
      item={item(
        'PROJECT',
        'project-1',
        'Federated learning for imaging',
        undefined,
        null,
        {
          projectType: 'COLLABORATIVE_RESEARCH',
          leadId: 'researcher-9',
          leadName: 'Dr. Lead',
          groupId: 'group-2',
          groupName: 'Biomedical Imaging Group',
        },
      )}
      userId={userId}
      canFollow={false}
      follows={new Set<string>()}
      followsReady
    />
  ),
  globals: { locale: 'en' },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('link', { name: 'Federated learning for imaging' }),
    ).toHaveAttribute('href', '/projects/project-1');
    // The kind of project, in the catalog's own words.
    await expect(canvas.getByText('Collaborative research')).toBeVisible();
    // The leader and the group each link to their own screen.
    await expect(
      canvas.getByRole('link', { name: 'Dr. Lead' }),
    ).toHaveAttribute('href', '/profile/researcher-9');
    await expect(
      canvas.getByRole('link', { name: 'Biomedical Imaging Group' }),
    ).toHaveAttribute('href', '/groups/group-2');
  },
};

/**
 * A standalone project belongs to no group, so the card shows only the
 * leader — there is no group to name.
 */
export const StandaloneProjectNamesOnlyItsLead: Story = {
  args: {
    item: item('PROJECT', 'project-2', 'A standalone study', undefined, null, {
      projectType: 'UNIVERSITY_GRANT',
      leadId: 'researcher-9',
      leadName: 'Dr. Lead',
      groupId: null,
      groupName: null,
    }),
  },
  render: () => (
    <SearchResultCard
      item={item(
        'PROJECT',
        'project-2',
        'A standalone study',
        undefined,
        null,
        {
          projectType: 'UNIVERSITY_GRANT',
          leadId: 'researcher-9',
          leadName: 'Dr. Lead',
          groupId: null,
          groupName: null,
        },
      )}
      userId={userId}
      canFollow={false}
      follows={new Set<string>()}
      followsReady
    />
  ),
  globals: { locale: 'en' },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('link', { name: 'Dr. Lead' }),
    ).toHaveAttribute('href', '/profile/researcher-9');
    await expect(canvas.queryByRole('link', { name: /Group/ })).toBeNull();
  },
};

export const FullTextMatchPages: Story = {
  args: {
    item: item('OUTPUT', 'output-1', 'A published output', undefined, {
      fileId: 'file-1',
      pages: [3, 7],
    }),
  },
  globals: { locale: 'en' },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText('Full text match · pages 3, 7'),
    ).toBeVisible();
  },
};

export const FullTextMatchPagesVietnamese: Story = {
  args: {
    item: item('OUTPUT', 'output-1', 'Một công trình', undefined, {
      fileId: 'file-1',
      pages: [3, 7],
    }),
  },
  globals: { locale: 'vi' },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText('Khớp trong toàn văn · trang 3, 7'),
    ).toBeVisible();
  },
};

export const NoFullTextMatch: Story = {
  args: {
    item: item('OUTPUT', 'output-1', 'A published output'),
  },
  globals: { locale: 'en' },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText(/Full text match/)).toBeNull();
  },
};
