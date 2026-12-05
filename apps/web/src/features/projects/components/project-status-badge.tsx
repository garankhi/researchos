'use client';

import { Badge } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import type { ProjectStatus } from '../types';

/**
 * The badge colour of a lifecycle status.
 *
 * The palette reads as a progression: a draft is quiet, an approved
 * project is blue, a running one is green, a paused one is orange and
 * a cancelled one is red.
 */
export function projectStatusPalette(status: ProjectStatus) {
  switch (status) {
    case 'IN_PROGRESS':
    case 'COMPLETED':
    case 'PUBLISHED_DELIVERED':
      return 'green' as const;
    case 'APPROVED':
      return 'blue' as const;
    case 'ON_HOLD':
      return 'orange' as const;
    case 'CANCELLED':
      return 'red' as const;
    default:
      return 'gray' as const;
  }
}

/**
 * The badge that states a project's lifecycle status.
 *
 * The label comes from the shared project catalog, so the badge and the
 * details tab call the same status the same thing.
 */
export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  const t = useTranslations('projects');

  return (
    <Badge variant="subtle" colorPalette={projectStatusPalette(status)}>
      {t(`statuses.${status}`)}
    </Badge>
  );
}
