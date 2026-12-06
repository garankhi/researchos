import { Box, Container, Stack } from '@chakra-ui/react';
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

const tabsLayout: SkeletonResult = {
  name: 'record-detail-tabs',
  viewportWidth: 768,
  width: 420,
  height: 24,
  bones: [
    [0, 4, 28, 14, 0],
    [36, 4, 60, 14, 0],
    [104, 4, 24, 14, 0],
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

const filesLayout: SkeletonResult = {
  name: 'record-detail-files',
  viewportWidth: 768,
  width: 640,
  height: 96,
  bones: [
    [0, 0, 34, 18, 0],
    [0, 30, 46, 14, 0],
    [0, 54, 38, 14, 0],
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
          pb="0"
        >
          <Stack gap="5" minW="0">
            <DelayedSkeleton layout={headerLayout} />
            <DelayedSkeleton layout={tabsLayout} announce={false} />
          </Stack>
        </Container>
      </Box>

      <Container
        maxW="64rem"
        px={{ base: '4', md: '6' }}
        py={{ base: '4', lg: '6' }}
      >
        <Stack gap="4" minW="0">
          <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
            <DelayedSkeleton layout={knowledgeLayout} announce={false} />
          </Box>

          <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
            <DelayedSkeleton layout={filesLayout} announce={false} />
          </Box>
        </Stack>
      </Container>
    </Box>
  );
}
