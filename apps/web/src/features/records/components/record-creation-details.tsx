'use client';

import { useState } from 'react';
import {
  Box,
  Button,
  Flex,
  Heading,
  HStack,
  Stack,
  Text,
} from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { FormProvider, useForm, useFormContext } from 'react-hook-form';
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
    <Box minH="100dvh" bg="home.background" color="fg">
      <Box bg="bg.panel" borderBottomWidth="1px" px="4">
        <HStack maxW="3xl" mx="auto" py="4" gap="3">
          <Text fontSize="xl" fontWeight="semibold">
            {t('header')}
          </Text>
        </HStack>
      </Box>
      <Box px={{ base: '3', md: '6' }} py={{ base: '4', md: '8' }}>
        <Box bg="bg.panel" maxW="3xl" mx="auto">
          <FormProvider {...form}>
            <form
              noValidate
              onSubmit={form.handleSubmit((values) => {
                onSubmit(values, container);
              })}
            >
              <Stack layerStyle="formFields" gap="6" p={{ base: '5', md: '8' }}>
                <Stack gap="1">
                  <Heading as="h1" size="xl">
                    {t('title')}
                  </Heading>
                  <Text color="fg.muted">{t('hint')}</Text>
                </Stack>

                <FormTextField
                  control={form.control}
                  name="title"
                  label={t('titleLabel')}
                  placeholder={t('titlePlaceholder')}
                  maxLength={500}
                  variant="subtle"
                  required
                />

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

                <FormTextarea
                  control={form.control}
                  name="finding"
                  label={t('finding')}
                  placeholder={t('findingPlaceholder')}
                  maxLength={20_000}
                  minH="24"
                  variant="subtle"
                />

                <Box borderTopWidth="1px" pt="5">
                  <Stack gap="5">
                    <Text fontWeight="bold">{t('aiDisclosure')}</Text>
                    <FormCheckbox
                      control={form.control}
                      name="evidenceOfAiUse"
                      label={t('evidenceOfAiUse')}
                    />
                    <FormTextarea
                      control={form.control}
                      name="aiTaskDescription"
                      label={t('aiTaskDescription')}
                      placeholder={t('aiTaskDescriptionPlaceholder')}
                      maxLength={5_000}
                      minH="20"
                      variant="subtle"
                    />
                    <FormTextarea
                      control={form.control}
                      name="aiContributionSummary"
                      label={t('aiContributionSummary')}
                      placeholder={t('aiContributionSummaryPlaceholder')}
                      maxLength={5_000}
                      minH="20"
                      variant="subtle"
                    />
                    <FormTextarea
                      control={form.control}
                      name="humanDecisionPoints"
                      label={t('humanDecisionPoints')}
                      placeholder={t('humanDecisionPointsPlaceholder')}
                      maxLength={5_000}
                      minH="20"
                      variant="subtle"
                    />
                  </Stack>
                </Box>

                <Box borderTopWidth="1px" pt="5">
                  <RecordContainerPicker
                    value={container}
                    onChange={setContainer}
                  />
                </Box>

                {submitError && (
                  <Text role="alert" color="fg.error">
                    {submitError}
                  </Text>
                )}
              </Stack>
              <Flex
                borderTopWidth="1px"
                p="4"
                justify="space-between"
                gap="2"
                wrap="wrap"
              >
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
              </Flex>
            </form>
          </FormProvider>
        </Box>
      </Box>
    </Box>
  );
}

/**
 * The research questions the finding answers.
 *
 * The questions are a list, and the form grows one line at a time — a
 * finding answers a handful of questions, not twenty.
 */
function ResearchQuestionsField() {
  const t = useTranslations('recordDetails');
  const { control, watch, setValue } = useFormContext<RecordDetailsValues>();
  const questions = watch('researchQuestions');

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
