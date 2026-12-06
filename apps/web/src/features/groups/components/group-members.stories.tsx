import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, waitFor, within } from 'storybook/test';
import { QueryProvider } from '@/components/providers/query-provider';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import en from '@/messages/en.json';
import vi from '@/messages/vi.json';
import { GroupMembers } from './group-members';

const groupId = '10000000-0000-4000-8000-000000000001';
const leaderId = '10000000-0000-4000-8000-000000000002';
const memberId = '10000000-0000-4000-8000-000000000003';
const query = {
  data: [
    {
      groupId,
      userId: leaderId,
      role: 'GROUP_LEADER' as const,
      joinedAt: '2026-11-15T00:00:00Z',
      fullName: 'Sample Researcher',
      email: 'researcher@example.test',
      departmentUnit: 'Computing',
      academicRank: 'ASSOC_PROF' as const,
      academicDegree: 'PHD' as const,
      userType: 'FACULTY',
      avatarUrl: null,
      bio: 'Research in human-centered computing.',
    },
    {
      groupId,
      userId: memberId,
      role: 'MEMBER' as const,
      joinedAt: '2026-11-16T00:00:00Z',
      fullName: 'Second Researcher',
      email: 'second@example.test',
      departmentUnit: 'Computing',
      academicRank: 'NONE' as const,
      academicDegree: 'NONE' as const,
      userType: 'STUDENT',
      avatarUrl: null,
      bio: null,
    },
  ],
  isPending: false,
  isError: false,
  error: null,
  refetch: fn(),
};

const meta = {
  title: 'Groups/Member roster',
  component: GroupMembers,
  decorators: [
    (Story) => (
      <QueryProvider>
        <SnackbarProvider>
          <Story />
        </SnackbarProvider>
      </QueryProvider>
    ),
  ],
  args: { groupId, active: true, canManage: false, query },
} satisfies Meta<typeof GroupMembers>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The roster shows the bare name.
 * The name, the rank and the degree are stored apart, and the display
 * name is composed at display time — but the roster does not use it.
 * The roster is a list of people and it reads by its names; the
 * qualification sits on the line under the name instead.
 */
const memberDisplayName = 'Sample Researcher';

export const ManagementActions: Story = {
  args: { canManage: true },
  play: async ({ canvas, userEvent, globals }) => {
    const t = (globals.locale === 'en' ? en : vi).groups;
    const body = within(document.body);
    await expect(
      canvas.queryByRole('button', { name: t.changeRole }),
    ).not.toBeInTheDocument();
    // The second row is an ordinary member, so its remove action is
    // available — the leader's own remove is blocked while they are the
    // only leader of the group.
    await userEvent.click(
      canvas.getAllByRole('button', { name: t.actions })[1],
    );
    await userEvent.click(
      await body.findByRole('menuitem', { name: t.changeRole }),
    );
    const editor = await body.findByRole('dialog', {
      name: t.changeRole,
    });
    await userEvent.selectOptions(
      within(editor).getByRole('combobox'),
      'MEMBER',
    );
    await userEvent.click(
      within(editor).getByRole('button', { name: t.cancel }),
    );
    await userEvent.click(
      canvas.getAllByRole('button', { name: t.actions })[1],
    );
    const items = await body.findAllByRole('menuitem');
    await expect(items.at(-1)).toHaveTextContent(t.removeMember);
    await userEvent.click(body.getByRole('menuitem', { name: t.removeMember }));
    const confirmation = await body.findByRole('alertdialog', {
      name: t.removeMember,
    });
    await userEvent.click(
      within(confirmation).getByRole('button', { name: t.cancel }),
    );
    await expect(
      canvas.getByRole('link', { name: memberDisplayName }),
    ).toBeVisible();
  },
};

/**
 * Several leaders.
 *
 * Leadership is a membership role, so a group may have more than one
 * leader. Each of them carries the leader badge, and any one of them may
 * be removed because another leader is left.
 */
export const SeveralLeaders: Story = {
  args: {
    canManage: true,
    query: {
      ...query,
      data: [
        { ...query.data[0], userId: leaderId, role: 'GROUP_LEADER' as const },
        {
          ...query.data[0],
          userId: memberId,
          role: 'GROUP_LEADER' as const,
          fullName: 'Second Researcher',
          email: 'second@example.test',
        },
      ],
    },
  },
  play: async ({ canvas, userEvent, globals }) => {
    const t = (globals.locale === 'en' ? en : vi).groups;
    const body = within(document.body);
    await expect(canvas.getAllByText(t.leaderBadge)).toHaveLength(2);
    await userEvent.click(
      canvas.getAllByRole('button', { name: t.actions })[0],
    );
    const items = await body.findAllByRole('menuitem');
    // Another leader is left behind, so the remove action stays available.
    await expect(items.at(-1)).not.toHaveAttribute('aria-disabled', 'true');
  },
};

/**
 * The last leader of an active group.
 *
 * The group has to keep somebody who may manage it, so the remove
 * action of the only leader is unavailable.
 */
export const LastLeader: Story = {
  args: { canManage: true },
  play: async ({ canvas, userEvent, globals }) => {
    const t = (globals.locale === 'en' ? en : vi).groups;
    const body = within(document.body);
    await userEvent.click(
      canvas.getAllByRole('button', { name: t.actions })[0],
    );
    const items = await body.findAllByRole('menuitem');
    await expect(items.at(-1)).toHaveAttribute('aria-disabled', 'true');
  },
};

export const ReadonlyRoster: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('link', { name: memberDisplayName }),
    ).toBeVisible();
    await expect(canvas.queryByRole('button')).not.toBeInTheDocument();
  },
};

export const ArchivedRoster: Story = {
  args: {
    canManage: true,
    archive: { showing: true, toggle: fn(), close: fn(), query },
  },
  play: async ({ userEvent, globals }) => {
    const t = (globals.locale === 'en' ? en : vi).groups;
    const body = within(document.body);
    /*
     * The archive opens a dialog rather than replacing the roster, so
     * the roster stays on the page and the archived rows are read
     * beside it.
     */
    const dialog = await body.findByRole('dialog');
    await waitFor(() => expect(dialog).toBeVisible());
    await expect(
      within(dialog).getByRole('heading', { name: t.archivedMembers }),
    ).toBeVisible();
    /*
     * The archived rows live in the dialog, and they offer the restore
     * rather than the edit.
     */
    await userEvent.click(
      (await within(dialog).findAllByRole('button', { name: t.actions }))[0],
    );
    await expect(
      body.queryByRole('menuitem', { name: t.changeRole }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      await body.findByRole('menuitem', { name: t.restoreMember }),
    );
    const confirmation = await body.findByRole('alertdialog', {
      name: t.restoreMember,
    });
    await waitFor(() =>
      expect(
        within(confirmation).getByText(t.restoreMemberNotice),
      ).toBeVisible(),
    );
  },
};

export const Loading: Story = {
  args: { query: { ...query, data: undefined, isPending: true } },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByTestId('loading-skeleton')).toHaveLength(2);
  },
};

export const EmptyRoster: Story = {
  args: { query: { ...query, data: [] } },
};

export const MoreMembersAvailable: Story = {
  args: {
    query: {
      ...query,
      hasNextPage: true,
      isFetchingNextPage: false,
      fetchNextPage: fn(),
    },
  },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button'));
    await expect(args.query.fetchNextPage).toHaveBeenCalledTimes(1);
  },
};

export const FailedRoster: Story = {
  args: {
    query: {
      ...query,
      data: undefined,
      isError: true,
      error: new Error('Synthetic failure'),
      refetch: fn(),
    },
  },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button'));
    await expect(args.query.refetch).toHaveBeenCalledTimes(1);
  },
};
