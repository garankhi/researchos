import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn } from 'storybook/test';
import { QueryProvider } from '@/components/providers/query-provider';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import en from '@/messages/en.json';
import vi from '@/messages/vi.json';
import { GroupProjects } from './group-projects';

const groupId = '30000000-0000-4000-8000-000000000001';

const query = {
  data: [
    {
      id: '30000000-0000-4000-8000-000000000010',
      code: 'AI-2026-01',
      title: 'Federated learning for clinical imaging',
      description:
        'A three-year study of privacy-preserving model training across three hospitals.',
      projectType: 'COLLABORATIVE_RESEARCH' as const,
      groupId,
      groupName: 'Biomedical Imaging Group',
      leadId: '30000000-0000-4000-8000-000000000002',
      leadName: 'Sample Researcher',
      leadIds: ['30000000-0000-4000-8000-000000000002'],
      status: 'IN_PROGRESS' as const,
      directionId: null,
      fundingSource: null,
      budgetAmount: null,
      startDate: null,
      endDate: null,
      memberCount: 4,
      archivedAt: null,
    },
  ],
  isPending: false,
  isError: false,
  error: null,
  refetch: fn(),
};

const meta = {
  title: 'Groups/Projects',
  component: GroupProjects,
  decorators: [
    (Story) => (
      <QueryProvider>
        <SnackbarProvider>
          <Story />
        </SnackbarProvider>
      </QueryProvider>
    ),
  ],
  args: { groupId, query },
} satisfies Meta<typeof GroupProjects>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The group's projects.
 *
 * The list reads like the other sections of the group workspace: a
 * heading and the project cards. A card is the same one the search
 * results and a researcher's profile show — the project's own name,
 * what kind of project it is, a short description and the person who
 * leads it.
 *
 * The group is left out here: the group is the page the reader is
 * already on, so its name on every card would say nothing they cannot
 * see.
 */
export const ProjectList: Story = {
  play: async ({ canvas, globals }) => {
    const t = (globals.locale === 'en' ? en : vi).groups;
    await expect(
      canvas.getByRole('heading', { name: t.projects }),
    ).toBeVisible();
    /*
     * The name of the project and the name of its lead are both entity
     * links: they point at the entity's own screen and carry the same
     * preview the rest of the platform gives them.
     */
    await expect(
      canvas.getByRole('link', {
        name: 'Federated learning for clinical imaging',
      }),
    ).toHaveAttribute('href', `/projects/30000000-0000-4000-8000-000000000010`);
    await expect(
      canvas.getByRole('link', { name: 'Sample Researcher' }),
    ).toHaveAttribute('href', '/profile/30000000-0000-4000-8000-000000000002');

    // The kind of the project, in the catalog's own words.
    const projects = (globals.locale === 'en' ? en : vi).projects;
    await expect(
      canvas.getByText(projects.types.COLLABORATIVE_RESEARCH),
    ).toBeVisible();

    // The group is the page itself, so it is not named on the card.
    await expect(canvas.queryByText('Biomedical Imaging Group')).toBeNull();
  },
};

/**
 * The creation button.
 *
 * The creation lives on its own page, so the button is a link — and the
 * group travels in the URL, so the creator finds the group already
 * chosen when the creation screen opens.
 */
export const NewProjectLink: Story = {
  play: async ({ canvas, globals }) => {
    const t = (globals.locale === 'en' ? en : vi).groups;
    const link = canvas.getByRole('link', { name: t.newProject });
    await expect(link).toHaveAttribute(
      'href',
      `/projects/new?groupId=${groupId}`,
    );
  },
};

/**
 * A group with no projects yet.
 */
export const EmptyList: Story = {
  args: { query: { ...query, data: [] } },
  play: async ({ canvas, globals }) => {
    const t = (globals.locale === 'en' ? en : vi).groups;
    await expect(canvas.getByText(t.empty)).toBeVisible();
  },
};

/**
 * The list could not be read.
 */
export const FailedList: Story = {
  args: { query: { ...query, isError: true, error: new Error('boom') } },
  play: async ({ canvas, globals }) => {
    const t = (globals.locale === 'en' ? en : vi).groups;
    await expect(canvas.getByText(t.loadError)).toBeVisible();
  },
};
