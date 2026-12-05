import { Box, Container, Grid, Stack } from '@chakra-ui/react';
import type { SkeletonResult } from 'boneyard-js';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';

const headerLayout: SkeletonResult = {
  name: 'record-detail',
  viewportWidth: 768,
  width: 780,
  height: 168,
  bones: [
    [0, 0, 14, 18, 0],
    [16, 2, 22, 14, 0],
    [0, 26, 72, 28, 0],
    [0, 62, 44, 14, 0],
    [0, 88, 18, 20, 0],
    [20, 88, 18, 20, 0],
  ],
};

const knowledgeLayout: SkeletonResult = {
  name: 'record-detail-knowledge',
  viewportWidth: 768,
  width: 640,
  height: 190,
  bones: [
    [0, 0, 22, 18, 0],
    [0, 28, 88, 14, 0],
    [0, 50, 94, 14, 0],
    [0, 70, 86, 14, 0],
    [0, 96, 90, 14, 0],
    [0, 116, 64, 14, 0],
    [0, 142, 92, 14, 0],
  ],
};

const sidebarLayout: SkeletonResult = {
  name: 'record-detail-sidebar',
  viewportWidth: 768,
  width: 300,
  height: 200,
  bones: [
    [0, 0, 46, 16, 0],
    [0, 26, 30, 12, 0],
    [0, 42, 68, 14, 0],
    [0, 66, 26, 12, 0],
    [0, 82, 74, 14, 0],
    [0, 108, 30, 12, 0],
    [0, 124, 60, 14, 0],
    [0, 150, 84, 14, 0],
  ],
};

/** The skeleton shown while the research record detail page is loading. */
export function RecordDetailSkeleton() {
  return (
    <Box flex="1" bg="home.background">
      <Box bg="bg.panel" borderBottomWidth="1px" borderColor="border">
        <Container
          maxW="64rem"
          px={{ base: '4', md: '6' }}
          pt={{ base: '5', md: '8' }}
          pb={{ base: '5', md: '7' }}
        >
          <DelayedSkeleton layout={headerLayout} />
        </Container>
      </Box>

      <Container
        maxW="64rem"
        px={{ base: '4', md: '6' }}
        py={{ base: '4', lg: '6' }}
      >
        <Grid
          templateColumns={{
            base: 'minmax(0, 1fr)',
            lg: 'minmax(0, 1.95fr) minmax(0, 1fr)',
          }}
          alignItems="start"
          gap="4"
        >
          <Stack gap="4" minW="0">
            <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
              <DelayedSkeleton layout={knowledgeLayout} announce={false} />
            </Box>
          </Stack>

          <Box hideBelow="lg" bg="bg.panel" boxShadow="xs" p="5">
            <DelayedSkeleton layout={sidebarLayout} announce={false} />
          </Box>
        </Grid>
      </Container>
    </Box>
  );
}
