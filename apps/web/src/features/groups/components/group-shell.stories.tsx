import { Activity, StrictMode, startTransition, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { expect, fn, waitFor, within } from 'storybook/test';
import { QueryProvider } from '@/components/providers/query-provider';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import { GroupShell } from './group-shell';

const groupId = '30000000-0000-4000-8000-000000000001';
const collection = {
  data: [],
  isPending: false,
  isError: false,
  error: null,
  refetch: fn(),
};

const meta = {
  title: 'Groups/Shell',
  component: GroupShell,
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
    groupId,
    group: {
      id: groupId,
      name: 'Biomedical Imaging Group',
      code: 'BIG',
      leadId: 'lead',
      leadIds: ['lead'],
      description: null,
      isActive: true,
      archivedAt: null,
      createdAt: '2026-11-15T00:00:00Z',
      updatedAt: '2026-11-15T00:00:00Z',
    },
    permissions: {
      editInfo: false,
      manageMembers: false,
      manageOutputs: false,
      manageOpportunities: false,
      publishDirections: false,
      editDirections: false,
    },
    hub: {
      outputs: collection,
      pendingOutputs: collection,
      members: collection,
      directions: collection,
      opportunities: collection,
      projects: collection,
      applications: collection,
    } as never,
  },
} satisfies Meta<typeof GroupShell>;

export default meta;
type Story = StoryObj<typeof meta>;

const shownPanels = (root: HTMLElement) =>
  within(root)
    .getAllByRole('tabpanel')
    .map((panel) => panel.getAttribute('aria-labelledby')?.split('-').pop());

/** A link such as `?tab=members` opens that tab. */
export const TabFromAddress: Story = {
  parameters: { nextjs: { navigation: { query: { tab: 'members' } } } },
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(shownPanels(canvasElement)).toEqual(['members']),
    );
  },
};

/**
 * The router keeps a page hidden after the user leaves it. A second link to
 * the same group, with another tab, must show the content of that tab.
 */
export const SecondLinkToAnotherTab: Story = {
  render: function Render(args) {
    const [tab, setTab] = useState('members');
    const [visible, setVisible] = useState(true);
    return (
      <SearchParamsContext.Provider value={new URLSearchParams({ tab })}>
        <button onClick={() => setVisible(false)}>Leave</button>
        {['outputs', 'members', 'opportunities'].map((name) => (
          <button
            key={name}
            onClick={() =>
              startTransition(() => {
                setTab(name);
                setVisible(true);
              })
            }
          >
            {`Go to ${name}`}
          </button>
        ))}
        <StrictMode>
          <Activity mode={visible ? 'visible' : 'hidden'}>
            <GroupShell {...args} />
          </Activity>
        </StrictMode>
      </SearchParamsContext.Provider>
    );
  },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const shows = (tab: string) =>
      waitFor(() => expect(shownPanels(canvasElement)).toEqual([tab]));
    const press = (name: string) =>
      userEvent.click(canvas.getByRole('button', { name }));
    await shows('members');
    await press('Go to outputs');
    await shows('outputs');
    for (const tab of ['members', 'opportunities']) {
      await press('Leave');
      await waitFor(() => expect(canvas.queryByRole('tab')).toBeNull());
      await press(`Go to ${tab}`);
      await shows(tab);
    }
  },
};
