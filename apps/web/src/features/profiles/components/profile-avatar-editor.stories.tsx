import { Box } from '@chakra-ui/react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryProvider } from '@/components/providers/query-provider';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import { ProfileAvatarEditor } from './profile-avatar-editor';

const meta = {
  title: 'Profiles/Avatar',
  component: ProfileAvatarEditor,
  args: {
    avatarUrl: null,
    fullName: 'Nguyễn Văn A',
  },
  globals: { locale: 'en', colorMode: 'light' },
  // The editor reports the outcome of an upload through the snackbar, and
  // it writes the confirmed profile into the query cache, so the stories
  // need both providers.
  decorators: [
    (Story) => (
      <QueryProvider>
        <SnackbarProvider>
          <Story />
        </SnackbarProvider>
      </QueryProvider>
    ),
  ],
  render: (args) => (
    <Box maxW="lg" p="4">
      <ProfileAvatarEditor {...args} />
    </Box>
  ),
} satisfies Meta<typeof ProfileAvatarEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithoutAvatar: Story = {};

export const WithAvatar: Story = {
  args: {
    avatarUrl: '/profiles/1f0d2f2e-6f0a-4a2f-9f6b-2d1c9a3b7e11/avatar',
  },
};

export const WithoutAvatarDark: Story = {
  globals: { locale: 'vi', colorMode: 'dark' },
};
