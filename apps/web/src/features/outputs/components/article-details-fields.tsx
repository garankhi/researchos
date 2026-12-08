import { Fieldset, Grid, RadioGroup, Stack } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useController } from 'react-hook-form';
import { FormTextarea, FormTextField } from '@/components/ui/form';
import {
  detailFieldLimits,
  peerReviewChoices,
  type OutputDetailsValues,
  type PeerReviewChoice,
} from './article-details-schema';

export {
  articleDetailsSchema,
  type ArticleDetailsValues,
} from './article-details-schema';

const journalFields = ['volume', 'issue', 'pages'] as const;

export function ArticleAbstractField({
  placeholder,
}: {
  /** The placeholder of the field, when the screen has one of its own. */
  placeholder?: string;
}) {
  const t = useTranslations('articleDetails');
  return (
    <FormTextarea
      name="abstract"
      label={t('abstract')}
      placeholder={placeholder ?? t('abstractPlaceholder')}
      maxLength={detailFieldLimits.abstract.limit}
      minH="32"
      variant="subtle"
    />
  );
}

export function ArticleJournalFields() {
  const t = useTranslations('articleDetails');
  return (
    <>
      <FormTextField
        name="journal"
        label={t('journal')}
        maxLength={detailFieldLimits.journal.limit}
        variant="subtle"
      />
      <Grid
        templateColumns={{ base: '1fr', sm: 'repeat(3,minmax(0,1fr))' }}
        gap="3"
      >
        {journalFields.map((name) => (
          <FormTextField
            key={name}
            name={name}
            label={t(name)}
            maxLength={detailFieldLimits[name].limit}
            variant="subtle"
          />
        ))}
      </Grid>
    </>
  );
}

export function ArticlePeerReviewField() {
  const t = useTranslations('articleDetails');
  const { field } = useController<OutputDetailsValues, 'peerReviewed'>({
    name: 'peerReviewed',
  });
  return (
    <Fieldset.Root>
      <Fieldset.Legend>{t('peerReviewed')}</Fieldset.Legend>
      <RadioGroup.Root
        colorPalette="blue"
        variant="outline"
        name={field.name}
        value={field.value ?? ('unspecified' satisfies PeerReviewChoice)}
        onValueChange={({ value }) => field.onChange(value)}
      >
        <Stack gap="2">
          {peerReviewChoices.map((value) => (
            <RadioGroup.Item key={value} value={value}>
              <RadioGroup.ItemHiddenInput />
              <RadioGroup.ItemIndicator
                borderRadius="50%"
                borderColor="border.emphasized"
                _checked={{ color: 'blue.solid', borderColor: 'blue.solid' }}
                css={{ '& .dot': { borderRadius: '50%' } }}
              />
              <RadioGroup.ItemText>{t(value)}</RadioGroup.ItemText>
            </RadioGroup.Item>
          ))}
        </Stack>
      </RadioGroup.Root>
    </Fieldset.Root>
  );
}

/**
 * The repository a piece of software lives in.
 *
 * The field belongs to a Software only: the other kinds of work have
 * no repository of their own.
 */
export function OutputRepositoryUrlField() {
  const t = useTranslations('articleDetails');
  return (
    <FormTextField
      name="repositoryUrl"
      label={t('repositoryUrl')}
      placeholder={t('repositoryUrlPlaceholder')}
      maxLength={detailFieldLimits.repositoryUrl.limit}
      variant="subtle"
    />
  );
}
