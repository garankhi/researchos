import { Suspense } from 'react';
import { Container } from '@chakra-ui/react';
import { RecordDetailShell, RecordDetailSkeleton } from '@/features/records';

type RecordPageProps = {
  params: Promise<{
    locale: string;
    recordId: string;
  }>;
};

async function RecordContent({ params }: RecordPageProps) {
  const { recordId } = await params;
  return <RecordDetailShell recordId={recordId} />;
}

export default function RecordPage(props: RecordPageProps) {
  return (
    <Suspense
      fallback={
        <Container maxW="6xl" py={{ base: '4', md: '8' }}>
          <RecordDetailSkeleton />
        </Container>
      }
    >
      <RecordContent {...props} />
    </Suspense>
  );
}
