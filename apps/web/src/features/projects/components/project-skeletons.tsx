import {
  Box,
  Container,
  Flex,
  Grid,
  Stack,
  VisuallyHidden,
} from '@chakra-ui/react';
import type { SkeletonResult } from 'boneyard-js';
import { useTranslations } from 'next-intl';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';

/**
 * The project hero banner.
 *
 * Mirrors the shell's banner: the badges, the large title, the meta line
 * and the tab strip.
 */
const header: SkeletonResult = {
  name: 'project-hero',
  viewportWidth: 1024,
  width: 1024,
  height: 210,
  bones: [
    [0, 0, 20, 20, 0],
    [0, 32, 62, 34, 0],
    [0, 80, 30, 18, 0],
    [0, 112, 84, 16, 0],
    [0, 138, 70, 16, 0],
    [0, 176, 30, 20, 0],
  ],
};

/**
 * The tab strip under the hero banner.
 */
const tabs: SkeletonResult = {
  name: 'project-tabs',
  viewportWidth: 1024,
  width: 1024,
  height: 48,
  bones: [
    [0, 0, 16, 20, 0],
    [64, 0, 20, 20, 0],
    [132, 0, 18, 20, 0],
    [198, 0, 18, 20, 0],
  ],
};

/**
 * One column of the board, with its header and two cards.
 */
const boardColumn: SkeletonResult = {
  name: 'project-board-column',
  viewportWidth: 1024,
  width: 200,
  height: 280,
  bones: [
    [0, 0, 60, 16, 0],
    [0, 28, 180, 100, 0],
    [0, 140, 180, 100, 0],
  ],
};

/**
 * One card of the right-hand sidebar column.
 */
const sidebarCard: SkeletonResult = {
  name: 'project-sidebar-card',
  viewportWidth: 1024,
  width: 320,
  height: 150,
  bones: [
    [0, 0, 30, 18, 0],
    [0, 34, 90, 22, 0],
    [0, 68, 60, 16, 0],
    [0, 94, 76, 16, 0],
    [0, 120, 40, 16, 0],
  ],
};

/**
 * The board's skeleton.
 *
 * Eight columns do not fit on a narrow screen, so the board has two
 * layouts: on a wide screen the columns sit side by side, on a narrow
 * one they stack. The bones follow the layout, so the space is reserved
 * in the shape the board will take.
 *
 * The two layouts are swapped with `hideBelow` and `hideFrom`, so only
 * one of them is ever in the document.
 */
export function ProjectBoardSkeleton() {
  const t = useTranslations('common');
  return (
    <Stack gap="3">
      {/*
       * One announcement for the whole board region. The two layouts
       * below are both in the document — one of them is only hidden — so
       * the announcement cannot belong to either of them.
       */}
      <VisuallyHidden role="status">{t('loading')}</VisuallyHidden>

      {/* Wide: the eight columns side by side. */}
      <Box hideBelow="lg">
        <Flex gap="3" overflow="hidden">
          {Array.from({ length: 8 }).map((_, index) => (
            <Box key={index} w="13rem" flexShrink={0}>
              <DelayedSkeleton layout={boardColumn} announce={false} />
            </Box>
          ))}
        </Flex>
      </Box>

      {/* Narrow: the columns stacked. */}
      <Box hideFrom="lg">
        <DelayedSkeleton layout={boardColumn} announce={false} />
      </Box>
    </Stack>
  );
}

/**
 * The whole project screen.
 *
 * Matches the layout the shell renders: a white hero banner with the tab
 * strip, then the two-column grid on the canvas below.
 */
export function ProjectHubSkeleton() {
  return (
    <Stack gap="0">
      <Box bg="bg.panel" borderBottomWidth="1px" borderColor="border">
        <Container
          maxW="64rem"
          px={{ base: '4', md: '6' }}
          pt={{ base: '5', md: '8' }}
        >
          <Stack gap="5">
            <Box>
              <DelayedSkeleton layout={header} announce={false} />
            </Box>
            <Box>
              <DelayedSkeleton layout={tabs} announce={false} />
            </Box>
          </Stack>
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
          <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
            <ProjectBoardSkeleton />
          </Box>

          <Stack gap="4">
            <Box bg="bg.panel" boxShadow="xs" p="5">
              <DelayedSkeleton layout={sidebarCard} announce={false} />
            </Box>
            <Box bg="bg.panel" boxShadow="xs" p="5">
              <DelayedSkeleton layout={sidebarCard} announce={false} />
            </Box>
          </Stack>
        </Grid>
      </Container>
    </Stack>
  );
}
