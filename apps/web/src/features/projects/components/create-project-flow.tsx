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
  getProjectsControllerFindAllQueryKey,
  projectMembersControllerAdd,
  useProjectsControllerCreate,
} from '@/lib/api';
import { apiErrorCode, apiStatusCode } from '@/lib/api-error';
import type { CreateResearchProjectDto } from '@/lib/api/models';
import { resolveErrorCode } from '@/utils/error-messages';
import { useLeaveGuard } from '@/utils/leave-guard';
import { asApiId, type ProjectType } from '../types';
import {
  CREATE_PROJECT_STEPS,
  createCreateProjectDraftStore,
  type CreateProjectInfoValues,
  type CreateProjectStep,
} from '../store/create-project-draft-store';
import {
  CreateProjectInfoStep,
  type CreateProjectInfoFormHandle,
} from './create-project-steps/create-project-info-step';
import { CreateProjectMembersStep } from './create-project-steps/create-project-members-step';

/**
 * The project creation flow.
 *
 * The flow has two steps, and only the first one is mandatory:
 *
 * 1. **The project information.** Mandatory. The creator names the
 *    project, says what kind of research it is and may place it in one
 *    of their groups.
 * 2. **The roster.** Optional. The creator adds the colleagues who join
 *    the project right away.
 *
 * ## Why the whole flow is a draft
 *
 * Nothing is written until the creator presses **Create**. Every answer
 * — the project's information and the roster — travels together and is
 * written in one go.
 *
 * The alternative would be to write each answer as it is given. That
 * leaves the platform holding a half-made project: a title with no
 * roster, a roster with no membership. It also makes every choice
 * irreversible, because the creator cannot take back a member they
 * picked by mistake.
 *
 * ## Why the steps share one screen
 *
 * A creator who wants to change the title they typed while looking at
 * the roster should not have to go back through the whole flow to do it
 * — so the step buttons stay visible, and the mandatory rule is the
 * only thing that stops the flow.
 */
export function CreateProjectFlow({ groupId }: { groupId?: string }) {
  const t = useTranslations('projects.create');
  const tCommon = useTranslations('common');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const user = useCurrentUser();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [step, setStep] = useState<CreateProjectStep>('info');
  const [submitError, setSubmitError] = useState<string | null>(null);

  const createProject = useProjectsControllerCreate();

  /*
   * The draft is namespaced per researcher, so two accounts in the same
   * browser keep two drafts and neither sees the other's.
   *
   * A creator who came from a group starts with that group chosen: the
   * group is settled before they type anything, so asking them to pick
   * it again would be asking a question they already answered.
   */
  const draft = useMemo(
    () => createCreateProjectDraftStore(user?.id, groupId),
    [user?.id, groupId],
  );

  /*
   * The information form's handle.
   *
   * The flow's Next button saves the form on the way out, so the flow
   * has to be able to reach the form. The ref is the seam: the form
   * owns the values and the rules, the flow owns the decision.
   */
  const infoFormRef = useRef<CreateProjectInfoFormHandle | null>(null);

  const stepIndex = CREATE_PROJECT_STEPS.indexOf(step);

  const info = draft((state) => state.info);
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
  const [infoValues, setInfoValues] = useState<CreateProjectInfoValues | null>(
    info,
  );

  /*
   * The mandatory step. The creator cannot leave step 1 without a title
   * and a kind — the button is disabled and the server refuses the
   * creation, so the two rules cannot drift apart.
   */
  const hasMandatoryInfo = Boolean(
    infoValues && infoValues.title.trim() && infoValues.projectType.trim(),
  );

  const canAdvance = useMemo(
    () => (step === 'info' ? hasMandatoryInfo : true),
    [step, hasMandatoryInfo],
  );

  const isLastStep = stepIndex === CREATE_PROJECT_STEPS.length - 1;

  /*
   * The step that may be skipped.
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

    const next = CREATE_PROJECT_STEPS[stepIndex + 1];
    if (next) {
      setStep(next);
    }
  };

  /**
   * The Skip button.
   *
   * It leaves the step without an answer. On the roster step that means
   * no member — the project is created with the information alone.
   */
  const handleSkip = () => {
    const next = CREATE_PROJECT_STEPS[stepIndex + 1];
    if (next) {
      setStep(next);
    }
  };

  const goBack = () => {
    const previous = CREATE_PROJECT_STEPS[stepIndex - 1];
    if (previous) {
      setStep(previous);
    }
  };

  /*
   * Records the project's information and moves on.
   *
   * The values land in the draft and the step moves on once they do.
   * They are normalised on the way, because a field the form disables —
   * the direction, while no group is chosen — is left out of the
   * submitted values altogether.
   */
  const handleSaveInfo = (values: CreateProjectInfoValues) => {
    draft.getState().setInfo({
      title: values.title ?? '',
      code: values.code ?? '',
      projectType: values.projectType,
      groupId: values.groupId ?? '',
      directionId: values.directionId ?? '',
      fundingSource: values.fundingSource ?? '',
      description: values.description ?? '',
      budgetAmount: values.budgetAmount ?? '',
      startDate: values.startDate ?? '',
      endDate: values.endDate ?? '',
    });
    const next = CREATE_PROJECT_STEPS[stepIndex + 1];
    if (next) {
      setStep(next);
    }
  };

  /*
   * Whether the creator has anything to lose.
   *
   * The draft lives in memory, so a navigation empties it. The guard is
   * only armed once there is an answer worth keeping: a filled
   * information form or a member on the roster. A creator who has
   * answered nothing is never interrupted.
   *
   * A group the creator arrived with does not count as an answer: the
   * group was settled before they typed anything, so there is nothing
   * of theirs to lose. The draft's information is therefore only
   * counted when the creator has actually filled the form in.
   */
  const hasUnsavedWork =
    Boolean(infoValues && infoValues.title.trim()) ||
    draft((state) => state.members.length > 0);

  /*
   * The guard is off once the project has been written. The draft is
   * emptied on the same path, but the flag is explicit: the flow may
   * still be mounted while the page changes, and a warning on the way
   * out of a finished project would be noise.
   */
  const [isCreated, setIsCreated] = useState(false);

  const leaveGuard = useLeaveGuard({
    isActive: hasUnsavedWork && !isCreated,
  });

  /**
   * Creates the project and everything that belongs to it.
   *
   * The project is created first, because the roster belongs to a
   * project that exists. The members are then written one by one — the
   * API has no batch endpoint for them.
   *
   * A member that fails does not undo the project: the project is real,
   * and the creator can add the rest from the project's own Members
   * tab. The failure is reported, and the page moves on to the project
   * rather than trapping the creator in the flow.
   */
  const handleCreate = async () => {
    const current = draft.getState();
    if (!current.info) {
      return;
    }

    setSubmitError(null);

    let projectId: string;

    try {
      const project = await createProject.mutateAsync({
        data: {
          title: current.info.title,
          ...(current.info.code.trim()
            ? { code: current.info.code.trim() }
            : {}),
          projectType: current.info.projectType as ProjectType,
          /*
           * A project with no group is legal, so the empty choice is
           * sent as the absence of a group rather than as an empty id.
           */
          ...(current.info.groupId
            ? { groupId: asApiId(current.info.groupId) }
            : {}),
          ...(current.info.directionId
            ? { directionId: asApiId(current.info.directionId) }
            : {}),
          ...(current.info.fundingSource.trim()
            ? { fundingSource: current.info.fundingSource.trim() }
            : {}),
          /*
           * The description is optional, so an empty one is sent as the
           * absence of a description rather than as an empty string.
           */
          ...(current.info.description.trim()
            ? { description: current.info.description.trim() }
            : {}),
          ...(current.info.budgetAmount.trim()
            ? { budgetAmount: Number(current.info.budgetAmount.trim()) }
            : {}),
          ...(current.info.startDate
            ? { startDate: current.info.startDate }
            : {}),
          ...(current.info.endDate ? { endDate: current.info.endDate } : {}),
          /*
           * The generated model types a nullable uuid and a nullable
           * number as open objects, because the OpenAPI document
           * describes them that way. The API takes the plain values, so
           * the payload is cast once, here, instead of in every field.
           */
        } as unknown as CreateResearchProjectDto,
      });
      projectId = project.id;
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
        code === domainErrorCodes.projects.projectCodeAlreadyExists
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
     * The roster is written after the project exists. Each member is
     * written on its own, so a single failure does not take the whole
     * project down with it.
     */
    const failures: string[] = [];

    for (const member of current.members) {
      try {
        await projectMembersControllerAdd(projectId, {
          userId: member.userId,
          role: member.role,
          /*
           * The creator is the project's lead by the fact of creating it,
           * so the members they added are ordinary members.
           */
          membershipRole: 'MEMBER',
        });
      } catch (error) {
        failures.push(
          resolveErrorCode(tErrors, apiErrorCode(error), tErrors('unknown')),
        );
      }
    }

    await queryClient.invalidateQueries({
      queryKey: getProjectsControllerFindAllQueryKey(),
    });

    draft.getState().reset();
    setIsCreated(true);

    if (failures.length > 0) {
      /*
       * The project is created, so the creator is sent to it — but the
       * parts that failed are named, because a member that never made
       * it is a silent loss otherwise.
       */
      showSnackbar({
        message: t('createdWithFailures', { count: failures.length }),
        severity: 'warning',
      });
    } else {
      showSnackbar({ message: t('created'), severity: 'success' });
    }

    router.push(`/projects/${projectId}`);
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
              value={(stepIndex / (CREATE_PROJECT_STEPS.length - 1)) * 100}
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
              {CREATE_PROJECT_STEPS.map((candidate) => (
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
            {/*
             * The failure of the create attempt.
             *
             * It is not shown here while the creator is on the
             * information step: that failure belongs to a field, and
             * the step shows it next to the form the creator has to
             * fix.
             */}
            {submitError && step !== 'info' ? (
              <ErrorState title={t('createError')} message={submitError} />
            ) : null}

            {step === 'info' ? (
              <CreateProjectInfoStep
                draftValues={info}
                formRef={infoFormRef}
                onValuesChange={setInfoValues}
                onSave={handleSaveInfo}
                serverError={submitError}
              />
            ) : null}

            {step === 'members' ? (
              <CreateProjectMembersStep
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
                  loading={createProject.isPending}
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
