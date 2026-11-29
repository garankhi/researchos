import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import en from '@/messages/en.json';
import { CreateGroupButton } from './create-group-button';

const meta = {
  title: 'Groups/Create group',
  component: CreateGroupButton,
  globals: { locale: 'en' },
  parameters: {
    nextjs: { navigation: { pathname: '/en/groups' } },
  },
} satisfies Meta<typeof CreateGroupButton>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The button opens the creation flow on its own page.
 *
 * The flow itself is a screen rather than a component example, so this
 * story only checks that the button is a link to it — the destination
 * is what a reader gets when they press it.
 */
export const LinksToTheCreationFlow: Story = {
  play: async ({ canvas }) => {
    const link = canvas.getByRole('link', { name: en.groups.newGroup });

    await expect(link).toHaveAttribute('href', '/en/groups/new');
  },
};
