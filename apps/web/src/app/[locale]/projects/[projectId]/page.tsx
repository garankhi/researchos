import { Suspense } from 'react';
import { Container } from '@chakra-ui/react';
import { ProjectHub, ProjectHubSkeleton } from '@/features/projects';

async function ProjectContent({
  params,
}: {
  params: Promise<{ locale: string; projectId: string }>;
}) {
  const { projectId } = await params;
  return <ProjectHub projectId={projectId} />;
}

export default function ProjectPage(props: {
  params: Promise<{ locale: string; projectId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <Container
          maxW="64rem"
          px={{ base: '4', md: '6' }}
          py={{ base: '4', md: '8' }}
        >
          <ProjectHubSkeleton />
        </Container>
      }
    >
      <ProjectContent {...props} />
    </Suspense>
  );
}
