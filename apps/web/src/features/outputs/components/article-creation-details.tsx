'use client';

import { useEffect, useRef } from 'react';
import { Box, Button, Flex, Heading, Stack, Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { FormProvider, useController, useForm } from 'react-hook-form';
import {
  CreationBody,
  CreationHeader,
  CreationPage,
  CreationPanel,
  CreationPanelFields,
  CreationPanelFooter,
} from '@/components/ui/creation';
import { CreationIllustration } from '@/components/ui/creation-illustration';
import { FormSubmitButton } from '@/components/ui/form';
import type { CreateArticleDto } from '@/lib/api/models/createArticleDto';
import {
  ArticleAbstractField,
  ArticleJournalFields,
  ArticlePeerReviewField,
  articleDetailsSchema,
  type ArticleDetailsValues,
} from './article-details-fields';
import {
  ArticleTopicsField,
  type ArticleTopic,
} from './article-details-topics';

export type ArticleDetails = Pick<CreateArticleDto, keyof ArticleDetailsValues>;

export function ArticleCreationDetails({
  suggestedAbstract,
  suggestions = [],
  suggestionsLoading = false,
  suggestionsUnavailable = false,
  onAbstractChange,
  isSubmitting = false,
  submitError,
  onBack,
  onSubmit,
}: {
  suggestedAbstract?: string;
  suggestions?: ArticleTopic[];
  suggestionsLoading?: boolean;
  suggestionsUnavailable?: boolean;
  onAbstractChange?: (abstract: string) => void;
  isSubmitting?: boolean;
  submitError?: string;
  onBack: () => void;
  onSubmit: (details: ArticleDetails) => void;
}) {
  const t = useTranslations('articleDetails');
  const abstractEdited = useRef(false);
  const form = useForm({
    resolver: zodResolver(articleDetailsSchema),
    defaultValues: {
      abstract: suggestedAbstract ?? '',
      journal: '',
      volume: '',
      issue: '',
      pages: '',
      peerReviewed: 'unspecified',
      topicIds: [],
    },
  });
  const { field: topicIds } = useController({
    name: 'topicIds',
    control: form.control,
  });
  const { setValue } = form;
  useEffect(() => {
    if (!abstractEdited.current) setValue('abstract', suggestedAbstract ?? '');
  }, [setValue, suggestedAbstract]);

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
              onInput={(event) => {
                if (
                  event.target instanceof HTMLTextAreaElement &&
                  event.target.name === 'abstract'
                ) {
                  abstractEdited.current = true;
                  onAbstractChange?.(event.target.value);
                }
              }}
              onSubmit={form.handleSubmit((values) => {
                const {
                  abstract,
                  journal,
                  volume,
                  issue,
                  pages,
                  peerReviewed,
                  topicIds,
                } = values;
                onSubmit({
                  ...(abstract && { abstract }),
                  ...(journal && { journal }),
                  ...(volume && { volume }),
                  ...(issue && { issue }),
                  ...(pages && { pages }),
                  ...(peerReviewed !== 'unspecified' && {
                    peerReviewed: peerReviewed === 'yes',
                  }),
                  ...(topicIds.length > 0 && { topicIds }),
                });
              })}
            >
              <CreationPanelFields>
                <Stack gap="1">
                  <Heading as="h1" size="xl">
                    {t('title')}
                  </Heading>
                  <Text color="fg.muted">{t('hint')}</Text>
                </Stack>
                <ArticleAbstractField />
                <ArticlePeerReviewField />
                <ArticleJournalFields />
                <Box borderTopWidth="1px" pt="5">
                  <ArticleTopicsField
                    value={topicIds.value}
                    onChange={topicIds.onChange}
                    suggestions={suggestions}
                    suggestionsLoading={suggestionsLoading}
                    suggestionsUnavailable={suggestionsUnavailable}
                  />
                </Box>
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
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={isSubmitting}
                    onClick={() => onSubmit({})}
                  >
                    {t('skip')}
                  </Button>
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
