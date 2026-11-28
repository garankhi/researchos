'use client';

import { Badge } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import {
  humanizeOutputType,
  normalizeOutputType,
} from '../utils/output-type';

/**
 * The wording of the audience a work is shared with.
 *
 * The audience is one fact with three possible values, and it appears in
 * two shapes — as a pill on a card, as a row in the detail sidebar — so
 * the wording lives here and both read it from one place.
 */
export function useOutputAudienceLabel() {
  const t = useTranslations('outputs.badges');

  return (audience: string) =>
    audience === 'FPTU_COMMUNITY'
      ? t('audiencePublic')
      : audience === 'CONTAINER'
        ? t('audienceContainer')
        : t('audiencePrivate');
}

/**
 * The pill that names the kind of a work.
 *
 * One component decides how a work's type looks: the same blue pill
 * everywhere, and the same wording — the catalog's name for a type the
 * platform knows, a readable rendering for one it does not.
 *
 * The type pill appears on the homepage card, the profile card, the group
 * card, the detail header, the onboarding card and the OpenAlex card.
 * Each of those used to spell the rule out for itself, and two of them
 * showed the raw `ARTICLE` enum instead of a name.
 */
export function OutputTypeBadge({
  outputType,
  size,
  as,
  flexShrink,
}: {
  /** The raw type, as the API stores it. */
  outputType: string;
  /** The badge size, when the surrounding row asks for a smaller one. */
  size?: 'xs' | 'sm' | 'md' | 'lg';
  /** Renders the pill as another element — a `<dd>` in a definition list. */
  as?: 'span' | 'div' | 'dd';
  /** Keeps the pill from shrinking in a flex row. */
  flexShrink?: number;
}) {
  const t = useTranslations('outputs.types');

  const canonical = normalizeOutputType(outputType);
  const label = canonical ? t(canonical) : humanizeOutputType(outputType);

  return (
    <Badge colorPalette="blue" size={size} as={as} flexShrink={flexShrink}>
      {label}
    </Badge>
  );
}

/**
 * The pill that marks a work as a draft.
 *
 * A draft is a work that has not been shared yet, so the pill reads the
 * same on the card, the detail header and the profile list.
 */
export function OutputDraftBadge() {
  const t = useTranslations('outputs.badges');

  return (
    <Badge variant="subtle" colorPalette="orange">
      {t('draft')}
    </Badge>
  );
}

/**
 * The pill that marks a work as having a readable full text.
 *
 * Only the detail page knows whether the files behind a work have been
 * read, so this pill appears there — but the wording lives in the shared
 * catalog, not in the header.
 */
export function OutputFullTextBadge() {
  const t = useTranslations('outputs.badges');

  return (
    <Badge variant="subtle" colorPalette="green">
      {t('fullTextAvailable')}
    </Badge>
  );
}

/**
 * The pill that names who may read a work.
 *
 * The audience is the same fact wherever it appears — the card, the
 * detail sidebar, the audience dialog — so the three read one key
 * between them rather than three copies of it.
 */
export function OutputAudienceBadge({
  audience,
}: {
  /** The audience, as the API stores it. */
  audience: string;
}) {
  const label = useOutputAudienceLabel()(audience);

  return (
    <Badge variant="outline" colorPalette="gray">
      {label}
    </Badge>
  );
}
