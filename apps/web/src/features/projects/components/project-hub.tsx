'use client';

import { ProjectHubSkeleton } from './project-skeletons';

import { Container } from '@chakra-ui/react';
import { forbidden, notFound, unauthorized } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { RequireAuth } from '@/features/identity';
import { apiErrorCode, apiStatusCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { ErrorState } from '@/components/ui/feedback';
import { useProjectHub } from '../hooks/use-project-hub';
import { ProjectShell } from './project-shell';

function HubContent({ projectId }: { projectId: string }) {
  const t = useTranslations('projects');
  const errors = useTranslations('errors');
  const hub = useProjectHub(projectId);
  const project = hub.project.data;

  if (hub.project.isPending) return <ProjectHubSkeleton />;
  if (hub.project.isError) {
    const status = apiStatusCode(hub.project.error);
    if (status === 404 || status === 400) notFound();
    if (status === 401) unauthorized();
    if (status === 403) forbidden();
    return (
      <Container
        maxW="64rem"
        px={{ base: '4', md: '6' }}
        py={{ base: '4', md: '8' }}
      >
        <ErrorState
          title={t('loadError')}
          message={resolveErrorCode(
            errors,
            apiErrorCode(hub.project.error),
            errors('unknown'),
          )}
          onRetry={() => void hub.project.refetch()}
        />
      </Container>
    );
  }
  if (!project || !hub.permissions) return null;
  return (
    <ProjectShell
      projectId={projectId}
      project={project}
      permissions={hub.permissions}
      hub={hub}
    />
  );
}

export function ProjectHub({ projectId }: { projectId: string }) {
  return (
    <RequireAuth>
      <HubContent key={projectId} projectId={projectId} />
    </RequireAuth>
  );
}
