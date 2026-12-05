'use client';

import { Box, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import type { RecordDetail } from '../types';
import { RecordField, RecordFieldLabel, RecordSection } from './record-section';

/**
 * The knowledge a finding carries.
 *
 * The fields appear only when they are written: an empty field is not
 * a gap the reader should see, it is a thing the researcher has not
 * said yet.
 */
export function RecordKnowledge({ record }: { record: RecordDetail }) {
  const t = useTranslations('records.detail');

  const questions = record.researchQuestions.filter(
    (question) => question.trim().length > 0,
  );

  return (
    <RecordSection title={t('knowledgeTitle')}>
      {record.problemStatement ? (
        <RecordField label={t('problemStatementLabel')}>
          {record.problemStatement}
        </RecordField>
      ) : null}

      {questions.length > 0 ? (
        <Box>
          <RecordFieldLabel>{t('researchQuestionsLabel')}</RecordFieldLabel>
          <Stack gap="2" mt="2">
            {questions.map((question, index) => (
              <Text key={index} textStyle="sm">
                {index + 1}. {question}
              </Text>
            ))}
          </Stack>
        </Box>
      ) : null}

      {record.claim ? (
        <RecordField label={t('claimLabel')}>{record.claim}</RecordField>
      ) : null}

      {record.evidence ? (
        <RecordField label={t('evidenceLabel')}>{record.evidence}</RecordField>
      ) : null}

      {record.methodology ? (
        <RecordField label={t('methodologyLabel')}>
          {record.methodology}
        </RecordField>
      ) : null}

      {record.finding ? (
        <RecordField label={t('findingLabel')}>{record.finding}</RecordField>
      ) : null}

      {record.evidenceOfAiUse ? (
        <Box borderTopWidth="1px" pt="4">
          <RecordFieldLabel>{t('aiDisclosureLabel')}</RecordFieldLabel>
          <Stack gap="4" mt="3">
            {record.aiTaskDescription ? (
              <RecordField label={t('aiTaskDescriptionLabel')}>
                {record.aiTaskDescription}
              </RecordField>
            ) : null}
            {record.aiContributionSummary ? (
              <RecordField label={t('aiContributionSummaryLabel')}>
                {record.aiContributionSummary}
              </RecordField>
            ) : null}
            {record.humanDecisionPoints ? (
              <RecordField label={t('humanDecisionPointsLabel')}>
                {record.humanDecisionPoints}
              </RecordField>
            ) : null}
          </Stack>
        </Box>
      ) : null}
    </RecordSection>
  );
}
