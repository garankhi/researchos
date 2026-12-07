'use client';

import { useState } from 'react';
import { Button, Flex, Heading, Stack, Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import {
  FormProvider,
  useForm,
  useFormContext,
  useWatch,
} from 'react-hook-form';
import {
  CreationBody,
  CreationHeader,
  CreationPage,
  CreationPanel,
  CreationPanelFields,
  CreationPanelFooter,
  CreationSection,
} from '@/components/ui/creation';
import { CreationIllustration } from '@/components/ui/creation-illustration';
import {
  FormCheckbox,
  FormSubmitButton,
  FormTextarea,
  FormTextField,
} from '@/components/ui/form';
import { RecordContainerPicker } from './record-container-picker';
import type { RecordContainerSelection } from './record-container-picker';
import {
  emptyRecordDetails,
  recordDetailsSchema,
  type RecordDetailsValues,
} from './record-details-fields';

/**
 * The second step of the record creation flow: the knowledge.
 *
 * Only the title is required: a record starts as a draft, and the gates
 * live in the transitions. So the form never refuses to let a
 * researcher save what they have.
 */
export function RecordCreationDetails({
  isSubmitting = false,
  submitError,
  onBack,
  onSubmit,
}: {
  isSubmitting?: boolean;
  submitError?: string;
  onBack: () => void;
  onSubmit: (
    details: RecordDetailsValues,
    container: RecordContainerSelection,
  ) => void;
}) {
  const t = useTranslations('recordDetails');
  const [container, setContainer] = useState<RecordContainerSelection>({});
  const form = useForm<RecordDetailsValues>({
    resolver: zodResolver(recordDetailsSchema),
    defaultValues: emptyRecordDetails,
  });

  return (
    <CreationPage>
      <CreationHeader
        title={t('header')}
        illustration={<CreationIllustration kind="header" />}
        heading={false}
      />
      <CreationBody>
        <CreationPanel>
          <FormProvider {...form}>
            <form
              noValidate
              onSubmit={form.handleSubmit((values) => {
                onSubmit(values, container);
              })}
            >
              <CreationPanelFields>
                <Stack gap="1">
                  <Heading as="h1" size="xl">
                    {t('title')}
                  </Heading>
                  <Text color="fg.muted">{t('hint')}</Text>
                </Stack>

                <CreationSection
                  title={t('sectionIdentity')}
                  description={t('sectionIdentityHint')}
                >
                  <FormTextField
                    control={form.control}
                    name="title"
                    label={t('titleLabel')}
                    placeholder={t('titlePlaceholder')}
                    maxLength={500}
                    variant="subtle"
                    required
                  />

                  <RecordContainerPicker
                    value={container}
                    onChange={setContainer}
                  />
                </CreationSection>

                <CreationSection
                  title={t('sectionProblem')}
                  description={t('sectionProblemHint')}
                >
                  <FormTextarea
                    control={form.control}
                    name="problemStatement"
                    label={t('problemStatement')}
                    placeholder={t('problemStatementPlaceholder')}
                    maxLength={20_000}
                    minH="24"
                    variant="subtle"
                  />

                  <ResearchQuestionsField />
                </CreationSection>

                <CreationSection
                  title={t('sectionClaim')}
                  description={t('sectionClaimHint')}
                >
                  <FormTextarea
                    control={form.control}
                    name="claim"
                    label={t('claim')}
                    placeholder={t('claimPlaceholder')}
                    maxLength={20_000}
                    minH="24"
                    variant="subtle"
                    helperText={t('claimHint')}
                  />

                  <FormTextarea
                    control={form.control}
                    name="evidence"
                    label={t('evidence')}
                    placeholder={t('evidencePlaceholder')}
                    maxLength={20_000}
                    minH="24"
                    variant="subtle"
                    helperText={t('evidenceHint')}
                  />

                  <FormTextarea
                    control={form.control}
                    name="methodology"
                    label={t('methodology')}
                    placeholder={t('methodologyPlaceholder')}
                    maxLength={20_000}
                    minH="24"
                    variant="subtle"
                    helperText={t('methodologyHint')}
                  />
                </CreationSection>

                <CreationSection
                  title={t('sectionFinding')}
                  description={t('sectionFindingHint')}
                >
                  <FormTextarea
                    control={form.control}
                    name="finding"
                    label={t('finding')}
                    placeholder={t('findingPlaceholder')}
                    maxLength={20_000}
                    minH="24"
                    variant="subtle"
                  />
                </CreationSection>

                <AiDisclosureField />

                {submitError && (
                  <Text role="alert" color="fg.error">
                    {submitError}
                  </Text>
                )}
              </CreationPanelFields>
              <CreationPanelFooter>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={isSubmitting}
                  onClick={onBack}
                >
                  {t('back')}
                </Button>
                <Flex gap="2" wrap="wrap" justify="flex-end" ms="auto">
                  <FormSubmitButton
                    mutation={{ isPending: isSubmitting }}
                    label={t('add')}
                  />
                </Flex>
              </CreationPanelFooter>
            </form>
          </FormProvider>
        </CreationPanel>
      </CreationBody>
    </CreationPage>
  );
}

/**
 * The research questions the finding answers.
 *
 * The questions are a list, and the form grows one line at a time — a
 * finding answers a handful of questions, not twenty.
 *
 * The list is read with `useWatch` rather than `watch`. `watch` only
 * reads the value at the moment the component renders; it does not
 * subscribe to the field, so a question added with `setValue` would sit
 * in the form state without the list ever being redrawn. `useWatch`
 * subscribes, and the new question appears as soon as it is added.
 */
function ResearchQuestionsField() {
  const t = useTranslations('recordDetails');
  const { control, setValue } = useFormContext<RecordDetailsValues>();
  const questions = useWatch({ control, name: 'researchQuestions' });

  return (
    <Stack gap="3">
      <Text textStyle="sm" fontWeight="bold">
        {t('researchQuestions')}
      </Text>
      {questions.map((_question, index) => (
        <Stack key={index} gap="1">
          <FormTextField
            control={control}
            name={`researchQuestions.${index}` as const}
            id={`research-question-${index}`}
            label={t('researchQuestionLabel', { number: index + 1 })}
            maxLength={1_000}
            variant="subtle"
          />
        </Stack>
      ))}
      <Flex gap="2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            setValue('researchQuestions', [...questions, ''], {
              shouldValidate: false,
            })
          }
        >
          {t('addQuestion')}
        </Button>
        {questions.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              setValue('researchQuestions', questions.slice(0, -1), {
                shouldValidate: false,
              })
            }
          >
            {t('removeQuestion')}
          </Button>
        ) : null}
      </Flex>
    </Stack>
  );
}

/**
 * The AI disclosure of the record.
 *
 * A record that was written without AI says so with a single tick, and
 * the three fields that explain the AI's part only matter once that tick
 * is given. So they are hidden until the tick is checked, and the
 * checkbox decides whether the disclosure is answered at all.
 *
 * The tick is read with `useWatch` so the fields appear the moment it
 * is checked, and hide again the moment it is unchecked.
 */
function AiDisclosureField() {
  const t = useTranslations('recordDetails');
  const { control } = useFormContext<RecordDetailsValues>();
  const evidenceOfAiUse = useWatch({ control, name: 'evidenceOfAiUse' });

  return (
    <CreationSection
      title={t('aiDisclosure')}
      description={t('aiDisclosureHint')}
    >
      <Stack gap="5">
        <FormCheckbox
          control={control}
          name="evidenceOfAiUse"
          label={t('evidenceOfAiUse')}
        />
        {evidenceOfAiUse ? (
          <Stack gap="5">
            <FormTextarea
              control={control}
              name="aiTaskDescription"
              label={t('aiTaskDescription')}
              placeholder={t('aiTaskDescriptionPlaceholder')}
              maxLength={5_000}
              minH="20"
              variant="subtle"
            />
            <FormTextarea
              control={control}
              name="aiContributionSummary"
              label={t('aiContributionSummary')}
              placeholder={t('aiContributionSummaryPlaceholder')}
              maxLength={5_000}
              minH="20"
              variant="subtle"
            />
            <FormTextarea
              control={control}
              name="humanDecisionPoints"
              label={t('humanDecisionPoints')}
              placeholder={t('humanDecisionPointsPlaceholder')}
              maxLength={5_000}
              minH="20"
              variant="subtle"
            />
          </Stack>
        ) : null}
      </Stack>
    </CreationSection>
  );
}
