import type { SkeletonResult } from 'boneyard-js';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';

const assistantLayout: SkeletonResult = {
  name: 'assistant-workspace',
  viewportWidth: 768,
  width: 768,
  height: 400,
  bones: [
    [0, 18, 26, 24, 0],
    [38, 72, 60, 42, 0],
    [2, 140, 28, 18, 0],
    [2, 180, 78, 16, 0],
    [2, 210, 60, 16, 0],
    [2, 306, 96, 80, 0],
  ],
};
export function AssistantSkeleton() {
  return <DelayedSkeleton layout={assistantLayout} />;
}
