import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, waitFor } from 'storybook/test';
import { QueryProvider } from '@/components/providers/query-provider';
import { SnackbarProvider } from '@/components/providers/snackbar-provider';
import en from '@/messages/en.json';
import { CreateGroupFlow } from './create-group-flow';

const meta = {
  title: 'Groups/Create group flow',
  component: CreateGroupFlow,
  globals: { locale: 'en' },
  decorators: [
    (Story) => (
      <QueryProvider>
        <SnackbarProvider>
          <Story />
        </SnackbarProvider>
      </QueryProvider>
    ),
  ],
  parameters: {
    nextjs: { navigation: { pathname: '/en/groups/new' } },
  },
} satisfies Meta<typeof CreateGroupFlow>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The information step is the mandatory one, so its Next button is the
 * gate into the rest of the flow.
 *
 * The button must come alive as the creator types — a disabled button
 * that only the button's own submit could re-enable is a dead end, and
 * there is no way out of the step except that button.
 */
export const NextUnlocksOnceTheMandatoryFieldsAreFilled: Story = {
  play: async ({ canvas, userEvent }) => {
    const t = en.groups.create;
    const next = canvas.getByRole('button', { name: /Next/ });

    // Empty form: the step may not be left.
    await expect(next).toBeDisabled();

    // The code alone is not enough.
    await userEvent.type(canvas.getByLabelText(t.code), 'bio-lab');
    await expect(next).toBeDisabled();

    // The name completes the mandatory pair.
    await userEvent.type(canvas.getByLabelText(t.name), 'Biology Lab');
    await waitFor(() => expect(next).toBeEnabled());

    // And the button really does move the flow on.
    await userEvent.click(next);
    await expect(
      canvas.getByRole('heading', { name: t.directionsStep.title }),
    ).toBeVisible();
  },
};

/**
 * The step tabs are the other way out of the information step, so they
 * are gated by the same rule: a creator cannot click past the
 * mandatory step without a name and a code.
 */
export const StepTabsStayLockedUntilTheInformationIsGiven: Story = {
  play: async ({ canvas, userEvent }) => {
    const t = en.groups.create;

    const directionsTab = canvas.getByRole('tab', {
      name: t.steps.directions.label,
    });
    await expect(directionsTab).toBeDisabled();

    await userEvent.type(canvas.getByLabelText(t.code), 'bio-lab');
    await userEvent.type(canvas.getByLabelText(t.name), 'Biology Lab');

    await waitFor(() => expect(directionsTab).toBeEnabled());
  },
};

/**
 * The optional steps can be skipped, so the flow has to reach the last
 * step without anything being written on them.
 */
export const TheOptionalStepsCanBeSkipped: Story = {
  play: async ({ canvas, userEvent }) => {
    const t = en.groups.create;

    await userEvent.type(canvas.getByLabelText(t.code), 'bio-lab');
    await userEvent.type(canvas.getByLabelText(t.name), 'Biology Lab');

    const next = canvas.getByRole('button', { name: /Next/ });
    await waitFor(() => expect(next).toBeEnabled());
    await userEvent.click(next);

    // On the directions step the Skip button appears.
    const skip = canvas.getByRole('button', { name: t.skip });
    await userEvent.click(skip);

    // The roster step is the last one, and the flow offers the create
    // button rather than a Next.
    await expect(canvas.getByRole('button', { name: t.create })).toBeVisible();
  },
};
