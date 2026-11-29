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
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { useCurrentUser } from '@/features/identity';
import { useRouter } from '@/i18n/navigation';
import { useProfile } from '../../hooks/use-profile';
import {
  ONBOARDING_STEPS,
  useOnboarding,
  type OnboardingStep,
} from '../../hooks/use-onboarding';
import { useLeaveGuard } from '@/utils/leave-guard';
import {
  createOnboardingDraftStore,
  type OnboardingDraftProfileValues,
} from '../../store/onboarding-draft-store';
import {
  OnboardingAuthorStep,
  toDraftOpenAlexAuthor,
} from './steps/onboarding-author-step';
import { OnboardingInterestsStep } from './steps/onboarding-interests-step';
import {
  OnboardingProfileStep,
  type OnboardingProfileFormHandle,
} from './steps/onboarding-profile-step';
import { OnboardingWorksStep } from './steps/onboarding-works-step';

export function OnboardingFlow({
  onFinish,
}: {
  onFinish?: () => void;
}) {
  const t = useTranslations('onboarding');
  const tCommon = useTranslations('common');
  const { showSnackbar } = useSnackbar();
  const user = useCurrentUser();
  const router = useRouter();

  const [step, setStep] = useState<OnboardingStep>('interests');

  const [selectedAuthorId, setSelectedAuthorId] = useState<string | null>(null);

  const profileFormRef = useRef<OnboardingProfileFormHandle | null>(null);

  const draft = useMemo(() => createOnboardingDraftStore(user?.id), [user?.id]);

  const profileQuery = useProfile({
    userId: user?.id,
    isOwner: true,
  });

  const onboarding = useOnboarding({
    step,
    draft,
  });

  const stepIndex = ONBOARDING_STEPS.indexOf(step);

  const hasMandatoryInterest = onboarding.topicIds.length > 0;

  const canAdvance = useMemo(
    () => (step === 'interests' ? hasMandatoryInterest : true),
    [step, hasMandatoryInterest],
  );

  const isLastStep = stepIndex === ONBOARDING_STEPS.length - 1;

  const confirmSelectedAuthor = () => {
    if (!selectedAuthorId) {
      return;
    }
    const chosen = onboarding.authors.find(
      (author) => author.shortId === selectedAuthorId,
    );
    if (!chosen) {
      return;
    }
    draft
      .getState()
      .confirmAuthor(
        selectedAuthorId,
        chosen.orcid ?? null,
        toDraftOpenAlexAuthor(chosen),
      );
  };

  const canSkip = step !== 'interests' && !isLastStep;

  const handleNext = () => {
    if (!canAdvance) {
      return;
    }

    if (step === 'author') {
      confirmSelectedAuthor();
    }

    if (step === 'profile') {
      const form = profileFormRef.current;
      if (form) {
        form.submit();
        return;
      }
    }

    const next = ONBOARDING_STEPS[stepIndex + 1];
    if (next) {
      setStep(next);
    }
  };

  const handleSkip = () => {
    if (step === 'author') {
      draft.getState().clearAuthor();
      setSelectedAuthorId(null);
    }

    const next = ONBOARDING_STEPS[stepIndex + 1];
    if (next) {
      setStep(next);
    }
  };

  const goBack = () => {
    const previous = ONBOARDING_STEPS[stepIndex - 1];
    if (previous) {
      setStep(previous);
    }
  };

  const topicNames = draft((state) => state.topicNames);
  const draftProfileValues = draft((state) => state.profileValues);
  const openAlexAuthor = draft((state) => state.openAlexAuthor);
  const draftAffiliationValues = draft((state) => state.affiliationValues);

  const hasUnsavedWork = draft(
    (state) =>
      state.topicIds.length > 0 ||
      state.confirmedAuthorId !== null ||
      state.profileValues !== null ||
      state.affiliationValues !== null ||
      Object.keys(state.workDecisions).length > 0,
  );

  const [isFinalized, setIsFinalized] = useState(false);

  const leaveGuard = useLeaveGuard({
    isActive: hasUnsavedWork && !isFinalized,
  });

  const handleSaveProfile = (values: OnboardingDraftProfileValues) => {
    draft.getState().setProfileValues(values);
    setStep('works');
  };

  const handleFinish = async () => {
    try {
      await onboarding.finalizeOnboarding();
      draft.getState().reset();
      setIsFinalized(true);

      showSnackbar({ message: t('finished'), severity: 'success' });

      onFinish?.();
    } catch {
      showSnackbar({ message: t('finishFailed'), severity: 'error' });
    }
  };

  return (
    <Box
      as="main"
      flex="1"
      bg="home.background"
      minH="100dvh"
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
                {t('description')}
              </Text>
            </Box>

            <Progress.Root
              value={(stepIndex / (ONBOARDING_STEPS.length - 1)) * 100}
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
              {ONBOARDING_STEPS.map((candidate) => (
                <Button
                  key={candidate}
                  role="tab"
                  size="xs"
                  variant={candidate === step ? 'solid' : 'ghost'}
                  aria-selected={candidate === step}
                  disabled={!hasMandatoryInterest && candidate !== 'interests'}
                  onClick={() => setStep(candidate)}
                >
                  {t(`steps.${candidate}.label`)}
                  {candidate === 'interests' ? (
                    <Text textStyle="xs" ms="1">
                      {t('steps.interests.mandatory')}
                    </Text>
                  ) : null}
                </Button>
              ))}
            </Flex>
          </Stack>
        </Container>
      </Box>

      <Box bg="home.background" flex="1">
        <Container
          maxW="64rem"
          px={{ base: '4', md: '6' }}
          py={{ base: '4', lg: '6' }}
        >
          <Stack gap="6">
            {step === 'interests' ? (
              <OnboardingInterestsStep
                topicIds={onboarding.topicIds}
                topicNames={topicNames}
                onAdd={(topicId, topicName) =>
                  draft.getState().addTopic(topicId, topicName)
                }
                onRemove={(topicId) => draft.getState().removeTopic(topicId)}
              />
            ) : null}

            {step === 'author' ? (
              <OnboardingAuthorStep
                authors={onboarding.authors}
                mode={onboarding.authorMode}
                isLoading={onboarding.isLoadingAuthors}
                isFailed={onboarding.isFailedAuthors}
                onRetry={onboarding.refetchAuthors}
                confirmedAuthorId={onboarding.confirmedAuthorId}
                selectedAuthorId={selectedAuthorId}
                onSelect={setSelectedAuthorId}
              />
            ) : null}

            {step === 'profile' ? (
              <OnboardingProfileStep
                profile={profileQuery.profile ?? null}
                isLoading={profileQuery.isLoading}
                prefillFromOpenAlex={openAlexAuthor !== null}
                openAlexOrcid={onboarding.openAlexOrcid}
                openAlexAuthor={openAlexAuthor}
                confirmedAuthorId={onboarding.confirmedAuthorId}
                draftValues={draftProfileValues}
                affiliationValues={draftAffiliationValues}
                onAffiliationChange={(values) =>
                  draft.getState().setAffiliationValues(values)
                }
                onSave={handleSaveProfile}
                formRef={profileFormRef}
              />
            ) : null}

            {step === 'works' ? (
              <OnboardingWorksStep
                works={onboarding.works}
                isLoading={onboarding.isLoadingWorks}
                isFailed={onboarding.isFailedWorks}
                onRetry={onboarding.refetchWorks}
                decisions={onboarding.workDecisions}
                onDecide={(workId, accepted, visibility) =>
                  draft.getState().decideWork(workId, accepted, visibility)
                }
                onUndecide={(workId) => draft.getState().undecideWork(workId)}
              />
            ) : null}
          </Stack>
        </Container>
      </Box>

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
                  onClick={() => void handleFinish()}
                  loading={onboarding.isFinalizing}
                >
                  <Check />
                  {t('finish')}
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
