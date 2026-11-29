'use client';

import { Button } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import NextLink from '@/components/ui/link';

/**
 * The button that starts the group creation flow.
 *
 * It is a link, not a modal: the creation takes three steps — the
 * group's information, the research directions and the roster — and a
 * dialog has nowhere to put them. The flow lives on its own page, the
 * way the onboarding does, so the creator can go back and change an
 * answer without losing the others.
 */
export function CreateGroupButton() {
  const t = useTranslations('groups');

  return (
    <Button asChild size="sm">
      <NextLink href="/groups/new">{t('newGroup')}</NextLink>
    </Button>
  );
}
