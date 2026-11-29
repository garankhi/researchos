'use client';

import { Stack } from '@chakra-ui/react';
import type { SkeletonResult } from 'boneyard-js';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';

const desktopRow: SkeletonResult = {
  name: 'file-request-row-desktop',
  viewportWidth: 768,
  width: 720,
  height: 132,
  bones: [
    [16, 16, 232, 20, 0],
    [620, 16, 84, 20, 0],
    [16, 51, 128, 16, 0],
    [168, 51, 184, 16, 0],
    [376, 51, 144, 16, 0],
    [16, 88, 168, 28, 0],
  ],
};

const mobileRow: SkeletonResult = {
  name: 'file-request-row-mobile',
  viewportWidth: 375,
  width: 320,
  height: 224,
  bones: [
    [16, 16, 170, 20, 0],
    [226, 16, 78, 20, 0],
    [16, 52, 128, 24, 0],
    [16, 92, 184, 24, 0],
    [16, 132, 144, 24, 0],
    [16, 178, 168, 30, 0],
  ],
};

export function FileRequestsSkeleton() {
  return (
    <>
      <Stack hideBelow="sm" gap="0">
        <DelayedSkeleton layout={desktopRow} />
        <DelayedSkeleton layout={desktopRow} announce={false} />
      </Stack>
      <Stack hideFrom="sm" gap="0">
        <DelayedSkeleton layout={mobileRow} />
        <DelayedSkeleton layout={mobileRow} announce={false} />
      </Stack>
    </>
  );
}
