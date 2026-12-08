import { Box, Container, Grid, Stack } from '@chakra-ui/react';
import type { SkeletonResult } from 'boneyard-js';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';

const headerLayout: SkeletonResult = {
  name: 'output-detail',
  viewportWidth: 768,
  width: 780,
  height: 148,
  bones: [
    [0, 0, 14, 18, 0],
    [16, 2, 22, 14, 0],
    [0, 26, 86, 28, 0],
    [0, 62, 54, 16, 0],
    [0, 88, 18, 20, 0],
    [20, 88, 18, 20, 0],
    [40, 88, 18, 20, 0],
  ],
};

const abstractLayout: SkeletonResult = {
  name: 'output-detail-abstract',
  viewportWidth: 768,
  width: 640,
  height: 156,
  bones: [
    [0, 0, 24, 18, 0],
    [0, 28, 98, 14, 0],
    [0, 48, 94, 14, 0],
    [0, 68, 90, 14, 0],
    [0, 88, 66, 14, 0],
  ],
};

const sidebarLayout: SkeletonResult = {
  name: 'output-detail-sidebar',
  viewportWidth: 768,
  width: 300,
  height: 168,
  bones: [
    [0, 0, 52, 16, 0],
    [0, 26, 36, 12, 0],
    [0, 42, 74, 14, 0],
    [0, 66, 32, 12, 0],
    [0, 82, 84, 14, 0],
  ],
};

const historyLayout: SkeletonResult = {
  name: 'output-detail-history',
  viewportWidth: 768,
  width: 640,
  height: 210,
  bones: [
    [0, 0, 22, 18, 0],
    [0, 28, 86, 14, 0],
    [0, 56, 60, 12, 0],
    [0, 84, 96, 14, 0],
    [0, 108, 72, 12, 0],
    [0, 136, 88, 14, 0],
    [0, 160, 54, 12, 0],
  ],
};

/** The skeleton shown while the publication detail page is loading. */
export function OutputDetailSkeleton() {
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
              <DelayedSkeleton layout={abstractLayout} announce={false} />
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

/**
 * The skeleton shown while the edit history of a work is loading.
 *
 * It shows the shape of a timeline: a badge row, a title, a byline and
 * the changed fields — so the space is already reserved when the entries
 * arrive.
 */
export function OutputHistorySkeleton() {
  return <DelayedSkeleton layout={historyLayout} announce={false} />;
}

const linkedWorksLayout: SkeletonResult = {
  name: 'output-linked-works',
  viewportWidth: 768,
  width: 640,
  height: 176,
  bones: [
    [0, 0, 22, 14, 0],
    [26, 0, 18, 14, 0],
    [0, 26, 88, 20, 0],
    [0, 60, 54, 14, 0],
    [0, 88, 96, 14, 0],
    [0, 110, 74, 14, 0],
    [0, 142, 30, 14, 0],
  ],
};

/**
 * The skeleton shown while the linked works of a work are loading.
 *
 * It mirrors the card the tab draws: a badge row, a title, a byline, an
 * abstract and the action row.
 */
export function OutputLinkedWorksSkeleton() {
  return <DelayedSkeleton layout={linkedWorksLayout} announce={false} />;
}

const linkedRecordCardLayout: SkeletonResult = {
  name: 'output-linked-records',
  viewportWidth: 768,
  width: 640,
  height: 176,
  bones: [
    [0, 0, 18, 14, 0],
    [22, 0, 14, 14, 0],
    [0, 26, 72, 20, 0],
    [0, 60, 96, 14, 0],
    [0, 84, 84, 14, 0],
    [0, 112, 40, 14, 0],
  ],
};

/**
 * The skeleton shown while the records a work reports are loading.
 *
 * It mirrors the card the category draws: a badge row, a title, the
 * claim, the owner and the dates.
 */
export function OutputLinkedRecordsSkeleton() {
  return <DelayedSkeleton layout={linkedRecordCardLayout} announce={false} />;
}

const linkedWorkCardLayout: SkeletonResult = {
  ...linkedWorksLayout,
  name: 'output-linked-work-card',
};

/**
 * The skeleton shown while one linked work is still on its way.
 *
 * The link row only names the work, so the card has to wait for the
 * work itself; this reserves the space the card will take.
 */
export function OutputLinkedWorkCardSkeleton() {
  return <DelayedSkeleton layout={linkedWorkCardLayout} announce={false} />;
}
