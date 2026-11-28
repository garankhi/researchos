import { Box, Stack } from '@chakra-ui/react';
import type { SkeletonResult } from 'boneyard-js';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';

/**
 * One list of the home page's right column.
 *
 * It mirrors the sidebar: a heading, then a row of five entries, each a
 * title line and a metadata line.
 */
const sidebarList: SkeletonResult = {
  name: 'home-sidebar-list',
  viewportWidth: 1024,
  width: 300,
  height: 172,
  bones: [
    [0, 0, 46, 16, 0],
    [0, 32, 82, 14, 0],
    [0, 54, 40, 12, 0],
    [0, 82, 76, 14, 0],
    [0, 104, 44, 12, 0],
    [0, 132, 68, 14, 0],
  ],
};

/**
 * The whole right column while it loads.
 *
 * Two panels are reserved, so the column's space is already taken when
 * the lists arrive.
 */
export function HomeSidebarSkeleton() {
  return (
    <Stack gap="4">
      <Box bg="bg.panel" boxShadow="xs" p="5">
        <DelayedSkeleton layout={sidebarList} />
      </Box>
      <Box bg="bg.panel" boxShadow="xs" p="5">
        <DelayedSkeleton layout={sidebarList} announce={false} />
      </Box>
    </Stack>
  );
}
