import type { SkeletonResult } from 'boneyard-js';
import { DelayedSkeleton } from '@/components/ui/delayed-skeleton';

/**
 * The layout of the feed while it loads.
 *
 * The feed is a stack of cards, so the fallback reserves two of them and
 * the space is already taken when the cards arrive.
 */
const researchFeed: SkeletonResult = {
  name: 'home-research-feed',
  viewportWidth: 768,
  width: 720,
  height: 312,
  bones: [
    [0, 0, 100, 148, 0],
    [0, 164, 100, 148, 0],
  ],
};

/** The skeleton shown while the research feed is loading. */
export function ResearchFeedSkeleton() {
  return <DelayedSkeleton layout={researchFeed} />;
}
