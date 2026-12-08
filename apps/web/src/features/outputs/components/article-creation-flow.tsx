'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  OUTPUT_TYPE_PARAM,
  RECORD_SOURCE_PARAM,
} from '@/utils/work-route-params';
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
import {
  missingScopeCode,
  type OutputScopeSelection,
} from './output-scope-picker';

type Success = {
  outputId: string;
  addedAt: string;
  hasOptionalDetails: boolean;
};

/**
 * The query parameter that carries the kind of work being created.
 *
 * The name lives in `src/utils/work-route-params.ts` — beside the
 * parameter that carries the record — because the creation screen of a
 * work and the record's screen are two features, and a constant in
 * either one would make the other import it.
 *
 * @see {@link RECORD_SOURCE_PARAM} in `src/utils/work-route-params.ts`
 */
export { OUTPUT_TYPE_PARAM } from '@/utils/work-route-params';

export function ArticleCreationFlow({ userId }: { userId: string }) {
  const t = useTranslations('articleDetails');
  const tErrors = useTranslations('errors');
  const types = useTranslations('outputs.types');
  const searchParams = useSearchParams();
  const outputType = normalizeOnPlatformOutputType(
    searchParams.get(OUTPUT_TYPE_PARAM),
  ) as OnPlatformOutputType;
  /*
   * The record the work is written from.
   *
   * A researcher who arrives here FROM a record already knows the answer,
   * so the record travels in the URL: the details step opens with it
   * already selected, and the researcher may add more or remove it.
   */
  const sourceRecordId = searchParams.get(RECORD_SOURCE_PARAM) ?? undefined;
  const [step, setStep] = useState<'basics' | 'details' | 'success'>('basics');
  const [draft, setDraft] = useState<Omit<ArticleDraft, 'suggestedAbstract'>>();
  const [scope, setScope] = useState<OutputScopeSelection>({
    scopeType: 'PERSONAL',
  });
  const [scopeError, setScopeError] = useState<string>();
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

  /**
   * The localized reason the current scope cannot be submitted.
   *
   * A group or a project scope without its container is refused: the
   * container decides who owns the work and who may read it, so there is
   * no valid post without one.
   */
  function scopeErrorMessage(): string | undefined {
    const code = missingScopeCode(scope);
    if (!code) return undefined;
    return resolveErrorCode(tErrors, code, tErrors('unknown'), 'field');
  }

  /**
   * Guards the "Next" step: the article is not created while the scope
   * names a container that was never chosen.
   */
  function continueWithScope(draftValues: ArticleDraft) {
    const error = scopeErrorMessage();
    if (error) {
      setScopeError(error);
      return;
    }
    setScopeError(undefined);
    const { suggestedAbstract, ...values } = draftValues;
    setDraft(values);
    setAbstract(suggestedAbstract);
    setSubmitError(undefined);
    setStep('details');
  }

  async function publish(details: ArticleDetails) {
    if (!draft) return;
    const scopeFailure = scopeErrorMessage();
    if (scopeFailure) {
      // The scope changed after the details step, so the work goes back
      // to the step that owns the choice.
      setScopeError(scopeFailure);
      setStep('basics');
      return;
    }
    setScopeError(undefined);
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
          t('submitFailedFor', { type: types(outputType) }),
        ),
      );
    }
  }

  return (
    <main ref={activeScreen}>
      {step === 'success' && result ? (
        <ArticleCreationSuccess
          {...result}
          outputType={outputType}
          onAddMore={() => {
            setDraft(undefined);
            setAbstract(undefined);
            setEditedAbstract(undefined);
            setSuggestionTitle('');
            setResult(undefined);
            setScopeError(undefined);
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
              onScopeChange={(next) => {
                setScope(next);
                // A new scope may have fixed the missing container, so the
                // stale reason is dropped with the choice that caused it.
                setScopeError(undefined);
              }}
              scopeError={scopeError}
              onContinue={continueWithScope}
            />
          </div>
          {draft && (
            <div hidden={step !== 'details'}>
              <ArticleCreationDetails
                outputType={outputType}
                userId={userId}
                sourceRecordId={sourceRecordId}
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
