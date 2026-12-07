import { Box, Flex, Stack, Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useController } from 'react-hook-form';
import { z } from 'zod';
import { FormTextarea, FormTextField } from '@/components/ui/form';
import { FormModal } from '@/components/ui/form-modal';
import { apiErrorCode, apiFieldErrorCodes } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { ArticleAuthorsField } from './article-authors-field';
import { articleBasicsSchema } from './article-basics';
import {
  ArticleAbstractField,
  ArticleJournalFields,
  ArticlePeerReviewField,
  articleDetailsSchema,
} from './article-details-fields';
import {
  ArticleTopicsField,
  type ArticleTopic,
} from './article-details-topics';
import { ArticlePublicationDate } from './article-publication-date';
import { OutputTypeBadge } from './output-badges';
import { OutputSourceRecordsField } from './output-source-records-field';

const editAuthorSchema = articleBasicsSchema.shape.authors.element.extend({
  authorId: z.string().optional(),
});
const articleEditSchema = articleBasicsSchema.extend({
  ...articleDetailsSchema.shape,
  authors: z.array(editAuthorSchema).min(1, 'article_authors_invalid'),
});
export type ArticleEditValues = z.infer<typeof articleEditSchema>;

export function ArticleEditDialog({
  open,
  article,
  savedTopics,
  userId,
  isSubmitting,
  onClose,
  onSave,
}: {
  open: boolean;
  article: ArticleEditValues;
  savedTopics?: ArticleTopic[];
  /** The caller, whose permissions decide which researchers are found. */
  userId?: string;
  isSubmitting?: boolean;
  onClose: () => void;
  onSave: (values: ArticleEditValues) => void | Promise<void>;
}) {
  const t = useTranslations('articleBasics');
  const edit = useTranslations('articleEdit');
  const common = useTranslations('common');
  const errors = useTranslations('errors');
  const [saveError, setSaveError] = useState<string>();
  const schema = articleEditSchema.extend({
    publicationDate: article.publicationDate
      ? articleEditSchema.shape.publicationDate
      : articleEditSchema.shape.publicationDate.or(z.literal('')),
    authors: article.authors.length
      ? articleEditSchema.shape.authors
      : z.array(editAuthorSchema),
    doi: articleEditSchema.shape.doi.or(z.literal(article.doi)),
  });

  return (
    <FormModal
      open={open}
      onClose={() => {
        setSaveError(undefined);
        onClose();
      }}
      title={edit('title')}
      defaultValues={article}
      resolver={zodResolver(schema)}
      isSubmitting={isSubmitting}
      onSubmit={(values) => {
        setSaveError(undefined);
        return onSave(values);
      }}
      onSubmitError={(error, setFieldError) => {
        const code = apiErrorCode(error);
        const fieldErrors = apiFieldErrorCodes(error) ?? {};
        for (const name of [
          'title',
          'abstract',
          'publicationDate',
          'doi',
          'journal',
          'volume',
          'issue',
          'pages',
          'authors',
        ]) {
          const fieldCode = fieldErrors[name]?.[0];
          if (fieldCode) setFieldError(name, fieldCode);
        }
        const firstFieldCode = Object.values(fieldErrors).flat()[0];
        setSaveError(
          code === 'output_revision_locked'
            ? edit('abstractRevisionChanged')
            : resolveErrorCode(
                errors,
                firstFieldCode ?? code,
                edit('saveFailed'),
              ),
        );
      }}
      submitLabel={common('save')}
      disablePristine
    >
      <Stack layerStyle="formFields" gap="5">
        <Flex as="dl" align="center" justify="space-between" gap="3">
          <Text as="dt" textStyle="sm" fontWeight="bold">
            {t('type')}
          </Text>
          <OutputTypeBadge outputType="ARTICLE" as="dd" flexShrink={0} />
        </Flex>
        <FormTextarea
          name="title"
          label={t('title')}
          variant="subtle"
          maxLength={500}
          required
        />
        <ArticleAuthorsField userId={userId} />
        <ArticleAbstractField />
        <ArticlePublicationDate />
        <ArticleJournalFields />
        <FormTextField name="doi" label={t('doi')} variant="subtle" />
        <ArticlePeerReviewField />
        <Box borderTopWidth="1px" pt="5">
          <EditTopics savedTopics={savedTopics} />
        </Box>
        <Box borderTopWidth="1px" pt="5">
          <EditSourceRecords />
        </Box>
        {saveError && (
          <Text role="alert" color="fg.error" textStyle="sm">
            {saveError}
          </Text>
        )}
      </Stack>
    </FormModal>
  );
}

/**
 * The topics of the article.
 *
 * The field binds to the form of the dialog, so the controller lives
 * here rather than in the dialog itself — the dialog renders outside
 * the form the modal provides.
 */
function EditTopics({ savedTopics }: { savedTopics?: ArticleTopic[] }) {
  const { field } = useController<ArticleEditValues, 'topicIds'>({
    name: 'topicIds',
  });
  return (
    <ArticleTopicsField
      value={field.value}
      onChange={field.onChange}
      savedTopics={savedTopics}
    />
  );
}

/**
 * The findings the article reports.
 *
 * The field binds to the form of the dialog, so the controller lives
 * here rather than in the dialog itself — the dialog renders outside
 * the form the modal provides.
 */
function EditSourceRecords() {
  const { field } = useController<ArticleEditValues, 'sourceRecordIds'>({
    name: 'sourceRecordIds',
  });
  return (
    <OutputSourceRecordsField
      value={field.value ?? []}
      onChange={field.onChange}
    />
  );
}
