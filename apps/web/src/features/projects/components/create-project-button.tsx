'use client';

import { Button } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import NextLink from '@/components/ui/link';

/**
 * The button that starts the project creation flow.
 *
 * It is a link, not a modal: the creation takes two steps — the
 * project's information and the roster — and a dialog has nowhere to
 * put them. The flow lives on its own page, the way the onboarding
 * does, so the creator can go back and change an answer without losing
 * the others.
 */
export function CreateProjectButton() {
  const t = useTranslations('projects.create');

  return (
    <Button asChild size="sm">
      <NextLink href="/projects/new">{t('newProject')}</NextLink>
    </Button>
  );
}
