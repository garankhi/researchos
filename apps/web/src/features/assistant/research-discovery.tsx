'use client';

import { Button, Stack, Text } from '@chakra-ui/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { BookmarkPlus, Check, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { FormSubmitButton, FormTextarea } from '@/components/ui/form';
import {
  researchWorkspaceControllerDiscover,
  researchWorkspaceControllerPin,
} from '@/lib/api';
import type { ResearchDiscoveryDto, ResearchPaperDto } from '@/lib/api/models';
import { RankedPapers } from './ranked-papers';
import { usageKey } from './assistant-access';

export function ResearchCandidates({
  discovery,
  papers,
  onPin,
  pending,
}: {
  discovery: ResearchDiscoveryDto;
  papers: ResearchPaperDto[];
  onPin: (id: string) => void;
  pending: boolean;
}) {
  const t = useTranslations('assistant.workspace');
  return (
    <RankedPapers
      discovery={discovery}
      actions={(paper) => {
        const saved = papers.some((item) => item.id === paper.id);
        return (
          <Button
            size="sm"
            variant="outline"
            colorPalette="blue"
            disabled={pending || saved}
            onClick={() => onPin(paper.id)}
            aria-label={t(saved ? 'savedNamed' : 'pinNamed', {
              title: paper.title,
            })}
          >
            {saved ? <Check aria-hidden /> : <BookmarkPlus aria-hidden />}
            {t(saved ? 'pinned' : 'pin')}
          </Button>
        );
      }}
    />
  );
}

export function ResearchDiscovery({
  id,
  account,
  blocked,
  papers,
  refresh,
  question,
  onQuestion,
}: {
  id: string;
  account: string;
  blocked: boolean;
  papers: ResearchPaperDto[];
  refresh: () => Promise<void>;
  question: string;
  onQuestion: (value: string) => void;
}) {
  const t = useTranslations('assistant.workspace');
  const form = useForm({ defaultValues: { question } });
  const client = useQueryClient();
  const locale = useLocale();
  const prompt = useWatch({ control: form.control, name: 'question' });
  const search = useMutation({
    mutationFn: (question: string) =>
      researchWorkspaceControllerDiscover(
        id,
        { question, requestId: crypto.randomUUID() },
        { headers: { 'Accept-Language': locale } },
      ),
    gcTime: 0,
    retry: false,
    onSuccess: (_, question) => onQuestion(question),
    onSettled: () => client.invalidateQueries({ queryKey: usageKey(account) }),
  });
  const status = isAxiosError(search.error)
    ? search.error.response?.status
    : undefined;
  const pin = useMutation({
    mutationFn: (outputId: string) =>
      researchWorkspaceControllerPin(id, { outputId }),
    onSuccess: refresh,
  });
  // Discovery is an ephemeral ranking. Reauthorize on a new search instead of
  // replaying explanations when the reader returns from another window.
  const reset = search.reset;
  useEffect(() => {
    window.addEventListener('blur', reset);
    return () => window.removeEventListener('blur', reset);
  }, [reset]);
  return (
    <Stack gap="5">
      <form
        onSubmit={form.handleSubmit(({ question }) => {
          if (!blocked && question.trim()) search.mutate(question.trim());
        })}
      >
        <Stack layerStyle="formFields" gap="3">
          <FormTextarea
            control={form.control}
            name="question"
            label={t('discoveryQuestion')}
            placeholder={t('example')}
            helperText={t('disclosure')}
            required
            disabled={search.isPending}
            rows={3}
            maxLength={2000}
            variant="subtle"
          />
          <FormSubmitButton
            alignSelf="start"
            mutation={search}
            disabled={blocked || !prompt.trim() || pin.isPending}
            colorPalette="blue"
            label={
              <>
                <Search aria-hidden />
                {t('discover')}
              </>
            }
          />
        </Stack>
      </form>
      {search.isPending && <Text role="status">{t('planning')}</Text>}
      {search.isError && !blocked && (
        <Text color="fg.error" role="alert">
          {t(
            status === 503
              ? 'warning.busy'
              : status === 429
                ? 'warning.quota'
                : 'discoveryFailed',
          )}
        </Text>
      )}
      {pin.isError && (
        <Text color="fg.error" role="alert">
          {t('pinFailed')}
        </Text>
      )}
      {search.data && (
        <ResearchCandidates
          discovery={search.data}
          papers={papers}
          onPin={pin.mutate}
          pending={pin.isPending}
        />
      )}
    </Stack>
  );
}
