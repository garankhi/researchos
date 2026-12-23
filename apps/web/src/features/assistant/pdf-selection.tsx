'use client';

import { Button, Flex, IconButton, Stack, Text } from '@chakra-ui/react';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { AssistantEvidenceDto } from '@/lib/api/models';
import type { PdfChoice } from './assistant-pdf';

export function changedSources({
  notice,
  discovery,
  sources,
}: AssistantEvidenceDto) {
  return (
    notice === 'changed' ||
    !!(
      discovery &&
      (discovery.candidates.length !== sources.length ||
        discovery.candidates.some(
          ({ paper }, index) =>
            paper.unavailable ||
            sources[index]?.kind !== 'OUTPUT' ||
            sources[index]?.id !== paper.id,
        ))
    )
  );
}

export function validPdfChoices(
  data: AssistantEvidenceDto | undefined,
  choices: PdfChoice[],
) {
  if (
    !data ||
    data.pdf ||
    data.analytics ||
    changedSources(data) ||
    data.notice === 'noPrevious' ||
    data.notice === 'unsupported' ||
    data.notice === 'pdfUnavailable' ||
    data.notice === 'pdfInsufficient'
  )
    return [];
  return choices.filter(({ index, id, title }) => {
    const source = data.sources[index - 1];
    return (
      source?.kind === 'OUTPUT' &&
      source.id === id &&
      source.title === title &&
      source.pdfAvailable &&
      (!data.discovery ||
        data.discovery.candidates[index - 1]?.paper.pdfAvailable)
    );
  });
}

export function SelectedPapers({
  choices,
  chatLimit,
  limit,
  disabled,
  onRemove,
  onClear,
}: {
  choices: PdfChoice[];
  chatLimit: number;
  limit: number;
  disabled: boolean;
  onRemove: (index: number) => void;
  onClear: () => void;
}) {
  const t = useTranslations('assistant.pdf');
  const count = choices.length;
  return (
    <Stack gap="1">
      <Flex gap="2" align="center" justify="space-between" wrap="wrap">
        <Text fontSize="sm" fontWeight="semibold" color="blue.fg">
          {t(count > chatLimit ? 'review' : count > 1 ? 'compare' : 'heading')}
        </Text>
        <Button
          size="xs"
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={onClear}
        >
          {t('clear')}
        </Button>
      </Flex>
      <Text role="status" fontSize="xs" color="fg.muted">
        {limit > chatLimit
          ? t('selectionCounts', { count, chat: chatLimit, max: limit })
          : t('chatCount', { count, max: chatLimit })}
      </Text>
      <Stack gap="0" maxH="min(25dvh, 10rem)" overflowY="auto">
        {choices.map(({ index, title }) => (
          <Flex key={index} align="center" gap="2" minW="0">
            <Text fontSize="sm" truncate title={title} flex="1">
              [{index}] {title}
            </Text>
            <IconButton
              type="button"
              size="xs"
              variant="ghost"
              aria-label={t('removeNamed', { index, title })}
              disabled={disabled}
              onClick={() => onRemove(index)}
            >
              <X aria-hidden />
            </IconButton>
          </Flex>
        ))}
      </Stack>
      {count > limit && (
        <Text role="alert" color="fg.error" fontSize="sm">
          {t('limitChanged', { limit })}
        </Text>
      )}
    </Stack>
  );
}
