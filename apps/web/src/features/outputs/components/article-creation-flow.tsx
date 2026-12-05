'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { apiErrorCode, apiFieldErrorCodes } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import {
  normalizeOnPlatformOutputType,
  type OnPlatformOutputType,
} from '@/utils/on-platform-output-type';
import { articlePdfReader } from '../hooks/article-pdf-reader';
import { useArticleTopicSuggestions } from '../hooks/use-article-topic-suggestions';
import { useCreateArticle } from '../hooks/use-create-article';
import {
  ArticleCreationBasics,
  type ArticleDraft,
} from './article-creation-basics';
import {
  ArticleCreationDetails,
  type ArticleDetails,
} from './article-creation-details';
import { ArticleCreationSuccess } from './article-creation-success';
import { type OutputScopeSelection } from './output-scope-picker';

type Success = {
  outputId: string;
  addedAt: string;
  hasOptionalDetails: boolean;
};

/**
 * The query parameter that carries the kind of work being created.
 *
 * The drawer offers five kinds, and the chosen one travels in the URL so
 * the creation screen can name it in its header and put it on the
 * payload. Without the parameter the flow is an Article, which is what
 * `/outputs/new/article` has always meant.
 */
export const OUTPUT_TYPE_PARAM = 'type';

export function ArticleCreationFlow({ userId }: { userId: string }) {
  const t = useTranslations('articleDetails');
  const tErrors = useTranslations('errors');
  const searchParams = useSearchParams();
  const outputType = normalizeOnPlatformOutputType(
    searchParams.get(OUTPUT_TYPE_PARAM),
  ) as OnPlatformOutputType;
  const [step, setStep] = useState<'basics' | 'details' | 'success'>('basics');
  const [draft, setDraft] = useState<Omit<ArticleDraft, 'suggestedAbstract'>>();
  const [scope, setScope] = useState<OutputScopeSelection>({
    scopeType: 'PERSONAL',
  });
  const [abstract, setAbstract] = useState<string>();
  const [editedAbstract, setEditedAbstract] = useState<string>();
  const [suggestionTitle, setSuggestionTitle] = useState('');
  const [result, setResult] = useState<Success>();
  const [submitError, setSubmitError] = useState<string>();
  const activeScreen = useRef<HTMLElement>(null);
  const { create, isPending } = useCreateArticle();
  const topicSuggestions = useArticleTopicSuggestions(
    step === 'success'
      ? undefined
      : {
          userId,
          title: step === 'details' ? (draft?.title ?? '') : suggestionTitle,
        },
    editedAbstract ?? abstract ?? '',
    step === 'basics' ? 0 : 500,
  );

  useEffect(() => {
    const visibleHeading = [
      ...(activeScreen.current?.querySelectorAll('h1') ?? []),
    ].find((item) => !item.closest('[hidden]'));
    if (visibleHeading) {
      visibleHeading.tabIndex = -1;
      visibleHeading.focus();
    }
  }, [step]);

  async function publish(details: ArticleDetails) {
    if (!draft) return;
    setSubmitError(undefined);
    try {
      const article = await create({
        ...draft,
        ...details,
        // The kind of work travels with the request: it is the one thing
        // the drawer chose, and the payload is where the API reads it.
        outputType,
        // The scope travels with the Article: it names the container that
        // owns the post and so decides who may change its audience later.
        scope: {
          scopeType: scope.scopeType,
          ...(scope.scopeGroupId && { scopeGroupId: scope.scopeGroupId }),
          ...(scope.scopeProjectId && {
            scopeProjectId: scope.scopeProjectId,
          }),
        },
      });
      if (!article) return;
      setResult({
        outputId: article.outputId,
        addedAt: new Date().toISOString(),
        hasOptionalDetails: Object.keys(details).length > 0,
      });
      setStep('success');
    } catch (error) {
      const fieldError = Object.values(
        apiFieldErrorCodes(error) ?? {},
      ).flat()[0];
      setSubmitError(
        resolveErrorCode(
          tErrors,
          fieldError ?? apiErrorCode(error),
          t('submitFailed'),
        ),
      );
    }
  }

  return (
    <main ref={activeScreen}>
      {step === 'success' && result ? (
        <ArticleCreationSuccess
          {...result}
          onAddMore={() => {
            setDraft(undefined);
            setAbstract(undefined);
            setEditedAbstract(undefined);
            setSuggestionTitle('');
            setResult(undefined);
            setStep('basics');
          }}
        />
      ) : (
        <>
          <div hidden={step !== 'basics'}>
            <ArticleCreationBasics
              reader={articlePdfReader}
              userId={userId}
              outputType={outputType}
              onSuggestionTitleChange={setSuggestionTitle}
              onSuggestedAbstractChange={setAbstract}
              scope={scope}
              onScopeChange={setScope}
              onContinue={({ suggestedAbstract, ...values }) => {
                setDraft(values);
                setAbstract(suggestedAbstract);
                setSubmitError(undefined);
                setStep('details');
              }}
            />
          </div>
          {draft && (
            <div hidden={step !== 'details'}>
              <ArticleCreationDetails
                suggestedAbstract={abstract}
                suggestions={topicSuggestions.items}
                suggestionsLoading={topicSuggestions.loading}
                suggestionsUnavailable={topicSuggestions.unavailable}
                onAbstractChange={setEditedAbstract}
                isSubmitting={isPending}
                submitError={submitError}
                onBack={() => setStep('basics')}
                onSubmit={(details) => void publish(details)}
              />
            </div>
          )}
        </>
      )}
    </main>
  );
}
