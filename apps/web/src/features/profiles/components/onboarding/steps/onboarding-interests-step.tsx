'use client';

import { useMemo } from 'react';
import { Box, Heading, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { TopicCombobox } from '@/features/taxonomy';
import type { OnboardingStepProps } from './onboarding-types';

/**
 * The first step of the onboarding: the research interests.
 *
 * It is the only **mandatory** step. Everything else in the flow may be
 * skipped, but a researcher with no declared interest has nothing for
 * the platform to show them and nothing for the discovery to match on —
 * so the flow cannot be finished without one.
 *
 * The step therefore refuses to move on while the interest list is
 * empty, and the server refuses it too: the rule lives on both sides,
 * because the screen is a convenience and the server is the boundary.
 *
 * ## Why a combobox
 *
 * The taxonomy is long, and the researcher knows roughly what they are
 * looking for. A combobox gives them the type-to-filter they need and
 * the keyboard navigation they expect, and its popup floats over the
 * content rather than pushing the layout around — the panel that shows
 * their picks must not move while they are picking.
 *
 * ## Why the selection is multiple
 *
 * A researcher usually works across a few areas, and picking them one
 * at a time — reopening the list, adding, closing — is friction for
 * no benefit. The combobox is therefore multi-select: the list stays
 * open, the picked topics stay in it and carry a check, and the
 * researcher keeps going until they have what they need.
 *
 * The collection loads asynchronously as the researcher types, so the
 * list always reflects the search and never the whole taxonomy.
 *
 * ## Why the choices are reversible
 *
 * The step is a draft, so nothing here is stored until the researcher
 * finishes the onboarding. That makes every choice reversible: a topic
 * that was picked by mistake can be taken back, and the flow does not
 * need a "are you sure?" for a change it can undo by pressing Finish
 * again.
 */
export function OnboardingInterestsStep({
  topicIds,
  topicNames,
  onAdd,
  onRemove,
}: OnboardingStepProps) {
  const t = useTranslations('onboarding');

  /*
   * The combobox owns the selection while the researcher is inside the
   * list; the draft store owns it afterwards. The diff is what turns
   * one combobox event into the store's "add" and "remove" actions.
   */
  const handleValueChange = (
    value: string[],
    names: Record<string, string>,
  ) => {
    const selected = new Set(value);
    for (const topicId of topicIds) {
      if (!selected.has(topicId)) {
        onRemove(topicId);
      }
    }
    for (const topicId of value) {
      if (!topicIds.includes(topicId)) {
        onAdd(topicId, names[topicId] ?? topicNames[topicId] ?? topicId);
      }
    }
  };

  const count = useMemo(() => topicIds.length, [topicIds]);

  return (
    <Stack gap="5">
      <Box>
        <Heading as="h2" size="md" fontWeight="bold">
          {t('interestsStep.title')}
        </Heading>
        <Text textStyle="sm" color="fg.muted" mt="2">
          {t('interestsStep.description')}
        </Text>
      </Box>

      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '5' }}>
        <Heading as="h3" size="sm" fontWeight="bold" mb="3">
          {t('interestsStep.selected', { count })}
        </Heading>

        <TopicCombobox
          multiple
          value={topicIds}
          onValueChange={handleValueChange}
          selectedNames={topicNames}
          placeholder={t('interestsStep.searchPlaceholder')}
          searchFailedLabel={t('interestsStep.searchFailed')}
          noResultsLabel={t('interestsStep.noTopicsMessage')}
          loadingLabel={t('interestsStep.loadingMore')}
          removeLabel={t('interestsStep.remove')}
        />

        {count === 0 ? (
          <Box mt="4">
            <Text textStyle="sm" color="fg.muted">
              {t('interestsStep.emptyMessage')}
            </Text>
          </Box>
        ) : null}
      </Box>
    </Stack>
  );
}
