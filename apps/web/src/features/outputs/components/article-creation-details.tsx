'use client';

import { useEffect, useMemo, useRef } from 'react';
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
import type { OnPlatformOutputType } from '@/utils/on-platform-output-type';
import {
  ArticleAbstractField,
  ArticleJournalFields,
  ArticlePeerReviewField,
  OutputRepositoryUrlField,
} from './article-details-fields';
import {
  articleDetailsSchemaFor,
  buildOutputDetailsPayload,
  canLinkArticle,
  type OutputDetailsPayload,
  type OutputDetailsValues,
} from './article-details-schema';
import {
  ArticleTopicsField,
  type ArticleTopic,
} from './article-details-topics';
import { OutputLinkedArticleField } from './output-linked-article-field';
import { OutputSourceRecordsField } from './output-source-records-field';

export type ArticleDetails = OutputDetailsPayload;

/**
 * The details step of the creation flow.
 *
 * The step asks for what the kind of work can carry: an Article has a
 * journal, a volume, a peer-review answer and topics; a Dataset, a
 * Software, a Report and a Patent have none of those, and they keep the
 * abstract alone. A Dataset, a Software or a Report may name the article
 * it belongs to, and a Software may name the repository it lives in.
 *
 * The kind of the work travels with the request, so the step reads it
 * from the flow rather than guessing it from the fields it sees.
 */
export function ArticleCreationDetails({
  outputType,
  userId,
  sourceRecordId,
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
  /** The kind of work being created. */
  outputType: OnPlatformOutputType;
  /** The caller, whose own articles may be linked. */
  userId?: string;
  /**
   * The record the work is written from, when the researcher came here
   * from a record.
   */
  sourceRecordId?: string;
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
  const types = useTranslations('outputs.types');
  const typeName = types(outputType);
  const abstractEdited = useRef(false);
  const isArticle = outputType === 'ARTICLE';
  const schema = useMemo(
    () => articleDetailsSchemaFor(outputType),
    [outputType],
  );
  const form = useForm<OutputDetailsValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      abstract: suggestedAbstract ?? '',
      /*
       * The record the work is written from.
       *
       * A researcher who arrived here from a record already knows the
       * answer, so the field opens with that record selected. The seed
       * is a default value and not an effect: the researcher owns the
       * selection from the first render, and can remove the record or
       * add another one.
       *
       * Without the parameter the list is empty — the field shows
       * nothing selected, exactly as it always has.
       */
      sourceRecordIds: sourceRecordId ? [sourceRecordId] : [],
      /*
       * The Article carries the journal fields and the peer-review
       * answer, and its schema requires them: an untouched field is
       * an empty string, not a missing one. The other kinds have no
       * such fields, so they get no defaults either.
       */
      ...(isArticle
        ? {
            journal: '',
            volume: '',
            issue: '',
            pages: '',
            peerReviewed: 'unspecified' as const,
            topicIds: [],
          }
        : {}),
    },
  });
  const { field: topicIds } = useController({
    name: 'topicIds',
    control: form.control,
  });
  const { field: linkedArticleId } = useController({
    name: 'linkedArticleId',
    control: form.control,
  });
  const { field: sourceRecordIds } = useController({
    name: 'sourceRecordIds',
    control: form.control,
  });
  const { setValue } = form;
  useEffect(() => {
    if (!abstractEdited.current) setValue('abstract', suggestedAbstract ?? '');
  }, [setValue, suggestedAbstract]);

  return (
    <CreationPage>
      <CreationHeader
        title={t('headerFor', { type: typeName })}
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
                onSubmit(buildOutputDetailsPayload(outputType, values));
              })}
            >
              <CreationPanelFields>
                <Stack gap="1">
                  <Heading as="h1" size="xl">
                    {t('title')}
                  </Heading>
                  <Text color="fg.muted">
                    {t('hintFor', { type: typeName })}
                  </Text>
                </Stack>
                <ArticleAbstractField
                  placeholder={t('abstractPlaceholderFor', { type: typeName })}
                />
                {isArticle ? (
                  <>
                    <ArticlePeerReviewField />
                    <ArticleJournalFields />
                    <Box borderTopWidth="1px" pt="5">
                      <ArticleTopicsField
                        value={topicIds.value ?? []}
                        onChange={topicIds.onChange}
                        suggestions={suggestions}
                        suggestionsLoading={suggestionsLoading}
                        suggestionsUnavailable={suggestionsUnavailable}
                      />
                    </Box>
                  </>
                ) : null}
                {canLinkArticle(outputType) ? (
                  <OutputLinkedArticleField
                    userId={userId}
                    value={linkedArticleId.value}
                    onChange={linkedArticleId.onChange}
                  />
                ) : null}
                <OutputSourceRecordsField
                  value={sourceRecordIds.value ?? []}
                  onChange={sourceRecordIds.onChange}
                />
                {outputType === 'SOFTWARE' ? (
                  <OutputRepositoryUrlField />
                ) : null}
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
                    label={t('addFor', { type: typeName })}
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
