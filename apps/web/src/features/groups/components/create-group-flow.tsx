'use client';

import { useMemo, useRef, useState } from 'react';
import {
  Box,
  Button,
  Container,
  Flex,
  Heading,
  Progress,
  Stack,
  Text,
} from '@chakra-ui/react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { domainErrorCodes } from '@researchos/error-codes';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { ErrorState } from '@/components/ui/feedback';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { useCurrentUser } from '@/features/identity';
import { useRouter } from '@/i18n/navigation';
import {
  getGroupsControllerDiscoverQueryKey,
  getGroupsControllerFindAllQueryKey,
  groupDirectionsControllerCreate,
  groupMembersControllerAdd,
  useGroupsControllerCreate,
} from '@/lib/api';
import { apiErrorCode, apiStatusCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { useLeaveGuard } from '@/utils/leave-guard';
import {
  CREATE_GROUP_STEPS,
  createCreateGroupDraftStore,
  type CreateGroupInfoValues,
  type CreateGroupStep,
} from '../store/create-group-draft-store';
import { CreateGroupDirectionsStep } from './create-group-steps/create-group-directions-step';
import {
  CreateGroupInfoStep,
  type CreateGroupInfoFormHandle,
} from './create-group-steps/create-group-info-step';
import { CreateGroupMembersStep } from './create-group-steps/create-group-members-step';

/**
 * The group creation flow.
 *
 * The flow has three steps, and only the first one is mandatory:
 *
 * 1. **The group information.** Mandatory. The creator names the group
 *    and gives it a short code; the server refuses the creation without
 *    them.
 * 2. **The research directions.** Optional. The creator publishes the
 *    directions the group works on, each pointing at a taxonomy topic.
 * 3. **The roster.** Optional. The creator adds the colleagues who join
 *    the group right away.
 *
 * ## Why the whole flow is a draft
 *
 * Nothing is written until the creator presses **Create**. Every answer
 * — the group's information, the directions, the roster — travels
 * together and is written in one go.
 *
 * The alternative would be to write each answer as it is given. That
 * leaves the platform holding a half-made group: a name with no
 * direction, a direction with no roster. It also makes every choice
 * irreversible, because the creator cannot take back a direction they
 * picked by mistake.
 *
 * ## Why the steps share one screen
 *
 * A creator who wants to change the name they typed while looking at
 * the roster should not have to go back through the whole flow to do it
 * — so the step buttons stay visible, and the mandatory rule is the
 * only thing that stops the flow.
 */
export function CreateGroupFlow() {
  const t = useTranslations('groups.create');
  const tCommon = useTranslations('common');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const user = useCurrentUser();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [step, setStep] = useState<CreateGroupStep>('info');
  const [submitError, setSubmitError] = useState<string | null>(null);

  const createGroup = useGroupsControllerCreate();

  /*
   * The draft is namespaced per researcher, so two accounts in the same
   * browser keep two drafts and neither sees the other's.
   */
  const draft = useMemo(
    () => createCreateGroupDraftStore(user?.id),
    [user?.id],
  );

  /*
   * The information form's handle.
   *
   * The flow's Next button saves the form on the way out, so the flow
   * has to be able to reach the form. The ref is the seam: the form
   * owns the values and the rules, the flow owns the decision.
   */
  const infoFormRef = useRef<CreateGroupInfoFormHandle | null>(null);

  const stepIndex = CREATE_GROUP_STEPS.indexOf(step);

  const info = draft((state) => state.info);
  const directions = draft((state) => state.directions);
  const members = draft((state) => state.members);

  /*
   * The information the creator has typed so far.
   *
   * The flow keeps its own copy rather than reading it from the draft,
   * because the draft only records the values once the step has been
   * left — and the step is left by the very Next button that has to
   * know whether the form is filled in. The step reports every
   * keystroke, so this stays in step with the form.
   */
  const [infoValues, setInfoValues] = useState<CreateGroupInfoValues | null>(
    info,
  );

  /*
   * The mandatory step. The creator cannot leave step 1 without a name
   * and a code — the button is disabled and the server refuses the
   * creation, so the two rules cannot drift apart.
   */
  const hasMandatoryInfo = Boolean(
    infoValues && infoValues.name.trim() && infoValues.code.trim(),
  );

  const canAdvance = useMemo(
    () => (step === 'info' ? hasMandatoryInfo : true),
    [step, hasMandatoryInfo],
  );

  const isLastStep = stepIndex === CREATE_GROUP_STEPS.length - 1;

  /*
   * The steps that may be skipped.
   *
   * The information is mandatory — the server refuses the creation
   * without it — so it has no Skip button. The last step has none
   * either: there is no step to skip to, and its optional content is
   * already optional.
   */
  const canSkip = step !== 'info' && !isLastStep;

  /**
   * What the Next button does on the step the creator is on.
   *
   * Next is the one button that moves on, so it is also the one that
   * keeps what the creator entered. On the information step it saves
   * the form and moves on; the form validates itself, so an invalid
   * field is reported next to the input and the step is not left.
   */
  const handleNext = () => {
    if (!canAdvance) {
      return;
    }

    if (step === 'info') {
      const form = infoFormRef.current;
      if (form) {
        form.submit();
        return;
      }
    }

    const next = CREATE_GROUP_STEPS[stepIndex + 1];
    if (next) {
      setStep(next);
    }
  };

  /**
   * The Skip button.
   *
   * It leaves the step without an answer. On the directions and roster
   * steps that means no direction and no member — the group is created
   * with the information alone.
   */
  const handleSkip = () => {
    const next = CREATE_GROUP_STEPS[stepIndex + 1];
    if (next) {
      setStep(next);
    }
  };

  const goBack = () => {
    const previous = CREATE_GROUP_STEPS[stepIndex - 1];
    if (previous) {
      setStep(previous);
    }
  };

  /*
   * Records the group's information and moves on.
   *
   * The values land in the draft and the step moves on once they do.
   */
  const handleSaveInfo = (values: CreateGroupInfoValues) => {
    draft.getState().setInfo(values);
    const next = CREATE_GROUP_STEPS[stepIndex + 1];
    if (next) {
      setStep(next);
    }
  };

  /*
   * Whether the creator has anything to lose.
   *
   * The draft lives in memory, so a navigation empties it. The guard is
   * only armed once there is an answer worth keeping: a filled
   * information form, a published direction or a member on the roster.
   * A creator who has answered nothing is never interrupted.
   */
  const hasUnsavedWork =
    draft(
      (state) =>
        state.info !== null ||
        state.directions.length > 0 ||
        state.members.length > 0,
    ) ||
    Boolean(infoValues && (infoValues.name.trim() || infoValues.code.trim()));

  /*
   * The guard is off once the group has been written. The draft is
   * emptied on the same path, but the flag is explicit: the flow may
   * still be mounted while the page changes, and a warning on the way
   * out of a finished group would be noise.
   */
  const [isCreated, setIsCreated] = useState(false);

  const leaveGuard = useLeaveGuard({
    isActive: hasUnsavedWork && !isCreated,
  });

  /**
   * Creates the group and everything that belongs to it.
   *
   * The group is created first, because the directions and the roster
   * both belong to a group that exists. The directions and the members
   * are then written one by one — the API has no batch endpoint for
   * either.
   *
   * A direction or a member that fails does not undo the group: the
   * group is real, and the creator can publish the rest from the
   * group's own page. The failure is reported, and the page moves on to
   * the group rather than trapping the creator in the flow.
   */
  const handleCreate = async () => {
    const current = draft.getState();
    if (!current.info) {
      return;
    }

    setSubmitError(null);

    let groupId: string;

    try {
      const group = await createGroup.mutateAsync({
        data: {
          code: current.info.code,
          name: current.info.name,
          description: current.info.description || undefined,
        },
      });
      groupId = group.id;
    } catch (error) {
      const code = apiErrorCode(error);
      const status = apiStatusCode(error);

      /*
       * A duplicate code is the one failure that belongs to a field:
       * the code is what collides, so the creator is sent back to the
       * information step where the code is typed.
       */
      if (
        status === 409 &&
        code === domainErrorCodes.groups.groupCodeAlreadyExists
      ) {
        setStep('info');
        setSubmitError(
          resolveErrorCode(tErrors, code, tErrors('unknown'), 'domain'),
        );
        return;
      }

      setSubmitError(resolveErrorCode(tErrors, code, tErrors('unknown')));
      return;
    }

    /*
     * The directions and the roster are written after the group
     * exists. Each one is written on its own, so a single failure does
     * not take the whole group down with it.
     */
    const failures: string[] = [];

    for (const direction of current.directions) {
      try {
        await groupDirectionsControllerCreate(groupId, {
          title: direction.title,
          description: direction.description || null,
          topicId: direction.topicId,
        });
      } catch (error) {
        failures.push(
          resolveErrorCode(tErrors, apiErrorCode(error), tErrors('unknown')),
        );
      }
    }

    for (const member of current.members) {
      try {
        await groupMembersControllerAdd(groupId, {
          userId: member.userId,
          role: member.role,
        });
      } catch (error) {
        failures.push(
          resolveErrorCode(tErrors, apiErrorCode(error), tErrors('unknown')),
        );
      }
    }

    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: getGroupsControllerFindAllQueryKey(),
      }),
      queryClient.invalidateQueries({
        queryKey: getGroupsControllerDiscoverQueryKey(),
      }),
    ]);

    draft.getState().reset();
    setIsCreated(true);

    if (failures.length > 0) {
      /*
       * The group is created, so the creator is sent to it — but the
       * parts that failed are named, because a direction that never
       * made it is a silent loss otherwise.
       */
      showSnackbar({
        message: t('createdWithFailures', { count: failures.length }),
        severity: 'warning',
      });
    } else {
      showSnackbar({ message: t('created'), severity: 'success' });
    }

    router.push(`/groups/${groupId}`);
  };

  return (
    /*
     * The screen is split the way the onboarding page is split: a white
     * header band that holds the framing — the welcome, the progress bar
     * and the step buttons — and a grey canvas below that holds the
     * work of the current step.
     *
     * The band is pinned to the top of the viewport and the content
     * scrolls beneath it: the step buttons are how the creator moves
     * between steps, and they must stay reachable no matter how long the
     * work of the current step is.
     */
    <Box
      as="main"
      flex="1"
      bg="home.background"
      minH="100dvh"
      /*
       * The fixed navigation bar covers the bottom of the canvas, so
       * the content stops above it rather than under it.
       */
      pb="20"
    >
      <Box
        position="sticky"
        top="0"
        zIndex="sticky"
        bg="bg.panel"
        borderBottomWidth="1px"
        borderColor="border"
      >
        <Container
          maxW="64rem"
          px={{ base: '4', md: '6' }}
          pt={{ base: '5', md: '8' }}
          pb={{ base: '4', md: '6' }}
        >
          <Stack gap="6">
            <Box>
              <Heading as="h1" size="lg" fontWeight="bold">
                {t('title')}
              </Heading>
              <Text textStyle="sm" color="fg.muted" mt="2">
                {t('subtitle')}
              </Text>
            </Box>

            {/*
             * The progress bar.
             *
             * The palette is set explicitly: the body carries `gray`,
             * so the bar would otherwise be a grey line in a screen that
             * is otherwise blue. It is the one thing that says how far
             * along the creator is, and it reads as progress rather than
             * as a divider.
             */}
            <Progress.Root
              value={(stepIndex / (CREATE_GROUP_STEPS.length - 1)) * 100}
              size="sm"
              colorPalette="blue"
            >
              <Progress.Track>
                <Progress.Range />
              </Progress.Track>
            </Progress.Root>

            <Flex
              gap="2"
              flexWrap="wrap"
              role="tablist"
              aria-label={t('title')}
            >
              {CREATE_GROUP_STEPS.map((candidate) => (
                <Button
                  key={candidate}
                  role="tab"
                  size="xs"
                  variant={candidate === step ? 'solid' : 'ghost'}
                  aria-selected={candidate === step}
                  /*
                   * The mandatory rule stops the flow at step 1. Without
                   * it the creator could click straight past the
                   * information step — the Next button was disabled, but
                   * the tab was not.
                   */
                  disabled={!hasMandatoryInfo && candidate !== 'info'}
                  onClick={() => setStep(candidate)}
                >
                  {t(`steps.${candidate}.label`)}
                  {candidate === 'info' ? (
                    <Text textStyle="xs" ms="1">
                      {t('steps.info.mandatory')}
                    </Text>
                  ) : null}
                </Button>
              ))}
            </Flex>
          </Stack>
        </Container>
      </Box>

      {/*
       * The body of the flow. It sits on the grey canvas — the same
       * grey the profile page uses for its workspace — so the white
       * header above reads as a separate band rather than as a
       * continuation of the same sheet.
       */}
      <Box bg="home.background" flex="1">
        <Container
          maxW="64rem"
          px={{ base: '4', md: '6' }}
          py={{ base: '4', lg: '6' }}
        >
          <Stack gap="6">
            {submitError ? (
              <ErrorState title={t('createError')} message={submitError} />
            ) : null}

            {step === 'info' ? (
              <CreateGroupInfoStep
                draftValues={info}
                formRef={infoFormRef}
                onValuesChange={setInfoValues}
                onSave={handleSaveInfo}
              />
            ) : null}

            {step === 'directions' ? (
              <CreateGroupDirectionsStep
                directions={directions}
                onAdd={(direction) => draft.getState().addDirection(direction)}
                onRemove={(index) => draft.getState().removeDirection(index)}
              />
            ) : null}

            {step === 'members' ? (
              <CreateGroupMembersStep
                members={members}
                onAdd={(member) => draft.getState().addMember(member)}
                onRemove={(index) => draft.getState().removeMember(index)}
              />
            ) : null}
          </Stack>
        </Container>
      </Box>

      {/*
       * The navigation bar.
       *
       * Every step has the same three buttons: Back on the left, and
       * Skip and Next on the right. The Skip button sits immediately
       * left of Next, because the two are alternatives — skip the step,
       * or complete it and move on — and the creator should read them
       * as a pair rather than hunt for a third button inside the step
       * itself.
       *
       * The bar is fixed to the bottom of the viewport: the way forward
       * is the one thing the creator must never have to scroll for, and
       * a step whose content runs long would otherwise hide it.
       */}
      <Box
        position="fixed"
        insetInline="0"
        bottom="0"
        zIndex="sticky"
        bg="bg.panel"
        borderTopWidth="1px"
        borderColor="border"
        pb="env(safe-area-inset-bottom)"
      >
        <Container
          maxW="64rem"
          px={{ base: '4', md: '6' }}
          py={{ base: '3', md: '4' }}
        >
          <Flex justify="space-between" gap="3" flexWrap="wrap">
            <Button
              variant="outline"
              onClick={goBack}
              disabled={stepIndex === 0}
            >
              <ArrowLeft />
              {tCommon('back')}
            </Button>

            <Flex gap="3">
              {canSkip ? (
                <Button variant="outline" onClick={handleSkip}>
                  {t('skip')}
                </Button>
              ) : null}

              {isLastStep ? (
                <Button
                  onClick={() => void handleCreate()}
                  loading={createGroup.isPending}
                >
                  <Check />
                  {t('create')}
                </Button>
              ) : (
                <Button onClick={handleNext} disabled={!canAdvance}>
                  {tCommon('next')}
                  <ArrowRight />
                </Button>
              )}
            </Flex>
          </Flex>
        </Container>
      </Box>

      {/*
       * The leave guard's confirmation. It replaces the browser's own
       * dialog for an in-app navigation, so the creator is told what
       * they are about to lose.
       */}
      <ConfirmationModal
        open={leaveGuard.isConfirmOpen}
        onClose={leaveGuard.cancelLeave}
        title={t('leaveGuard.title')}
        description={t('leaveGuard.description')}
        confirmLabel={t('leaveGuard.confirm')}
        cancelLabel={t('leaveGuard.cancel')}
        onConfirm={leaveGuard.confirmLeave}
        colorPalette="orange"
        role="alertdialog"
      />
    </Box>
  );
}
