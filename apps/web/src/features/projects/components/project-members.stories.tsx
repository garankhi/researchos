import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, waitFor, within } from 'storybook/test';
import { QueryProvider } from '@/components/providers/query-provider';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import en from '@/messages/en.json';
import vi from '@/messages/vi.json';
import { ProjectMembers } from './project-members';

const projectId = '20000000-0000-4000-8000-000000000001';
const leaderId = '20000000-0000-4000-8000-000000000002';
const memberId = '20000000-0000-4000-8000-000000000003';

const leader = {
  projectId,
  userId: leaderId,
  role: 'CO_PI' as const,
  membershipRole: 'PROJECT_LEADER' as const,
  joinedAt: '2026-11-15T00:00:00Z',
  fullName: 'Sample Researcher',
  email: 'researcher@example.test',
  departmentUnit: 'Computing',
  avatarUrl: null,
};

const member = {
  projectId,
  userId: memberId,
  role: 'CO_PI' as const,
  membershipRole: 'MEMBER' as const,
  joinedAt: '2026-11-16T00:00:00Z',
  fullName: 'Second Researcher',
  email: 'second@example.test',
  departmentUnit: 'Computing',
  avatarUrl: null,
};

const meta = {
  title: 'Projects/Member roster',
  component: ProjectMembers,
  decorators: [
    (Story) => (
      <QueryProvider>
        <SnackbarProvider>
          <Story />
        </SnackbarProvider>
      </QueryProvider>
    ),
  ],
  args: {
    projectId,
    canManage: false,
    members: [leader, member],
    isLoading: false,
    isError: false,
    error: null,
    onRetry: fn(),
  },
} satisfies Meta<typeof ProjectMembers>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The roster is a list of people.
 *
 * The reader finds somebody by their name, so the name leads the row and
 * the badges that follow it say what the person does in the project.
 */
export const Roster: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Sample Researcher')).toBeVisible();
    await expect(canvas.getByText('Second Researcher')).toBeVisible();
  },
};

/**
 * The lead's roster.
 *
 * The actions on a member live in a menu rather than in a pair of
 * buttons, so the row itself is only the member.
 */
export const ManagedRoster: Story = {
  args: { canManage: true },
  play: async ({ canvas, userEvent, globals }) => {
    const t = (globals.locale === 'en' ? en : vi).projects;
    const body = within(document.body);

    await userEvent.click(
      canvas.getAllByRole('button', { name: t.memberActions })[0],
    );
    const menu = within(await body.findByRole('menu'));
    await waitFor(() =>
      expect(menu.getByRole('menuitem', { name: t.changeRole })).toBeVisible(),
    );
    await waitFor(() =>
      expect(
        menu.getByRole('menuitem', { name: t.removeMember }),
      ).toBeVisible(),
    );
  },
};

/**
 * The last leader of a project.
 *
 * The project has to keep somebody who may curate it, so the remove
 * action of the only leader is unavailable.
 */
export const LastLeader: Story = {
  args: { canManage: true },
  play: async ({ canvas, userEvent, globals }) => {
    const t = (globals.locale === 'en' ? en : vi).projects;
    const body = within(document.body);

    await userEvent.click(
      canvas.getAllByRole('button', { name: t.memberActions })[0],
    );
    const menu = within(await body.findByRole('menu'));
    await expect(
      menu.getByRole('menuitem', { name: t.removeMember }),
    ).toHaveAttribute('aria-disabled', 'true');
  },
};

/**
 * A member reads the roster and cannot change it.
 */
export const ReadonlyRoster: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.queryByRole('button', { name: 'Member actions' }),
    ).not.toBeInTheDocument();
  },
};
