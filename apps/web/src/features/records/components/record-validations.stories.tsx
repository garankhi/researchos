import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import type { RecordValidation } from '../types';
import { RecordValidations } from './record-validations';

/**
 * The validations of a record.
 *
 * A validation names the person who performed it, so the stories below
 * show the three shapes that matter: nobody has checked the record, a
 * peer checked it, and the owner checked their own record.
 */
const validations: RecordValidation[] = [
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
  {
    id: 'validation-2',
    validatorId: '11111111-1111-4111-8111-111111111111',
    validatorName: 'Ada Lovelace',
    validatorAvatarUrl: null,
    validationType: 'SUPERVISOR',
    evidence: 'I supervised this work from the design of the benchmark.',
    note: null,
    isSelfValidation: true,
    createdAt: '2026-11-21T10:00:00.000Z',
  },
];

const meta = {
  title: 'Records/Detail/Validations',
  component: RecordValidations,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <SnackbarProvider>
          <Story />
        </SnackbarProvider>
      </QueryClientProvider>
    ),
  ],
  args: {
    recordId: '44444444-4444-4444-8444-444444444444',
    validations: [],
    canValidate: true,
    isOwner: true,
  },
  globals: { locale: 'en' },
} satisfies Meta<typeof RecordValidations>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * A record nobody has checked yet.
 */
export const Empty: Story = {};

/**
 * A record two people checked — one of them its own owner.
 */
export const WithValidations: Story = {
  args: { validations },
};

/**
 * A record the viewer may not check.
 */
export const NotAllowed: Story = {
  args: { canValidate: false, isOwner: false },
};
