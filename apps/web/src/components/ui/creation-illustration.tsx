import Image from 'next/image';

/**
 * The illustrations of the creation screens.
 *
 * Every creation screen — an Article, a research record — opens with the
 * same handful of pictures: one in the header, one beside the form that
 * explains what the work is for, one on the success screen, and one that
 * stands for an attached file.
 *
 * The pictures are artwork, so they carry no text and are marked
 * decorative: the words beside them say what they mean.
 */
const sizes = {
  header: 56,
  discovery: 96,
  published: 104,
  file: 48,
  'add-abstract': 88,
} as const;

export type CreationIllustrationKind = keyof typeof sizes;

export function CreationIllustration({
  kind,
}: {
  kind: CreationIllustrationKind;
}) {
  return (
    <Image
      src={`/creation/${kind}.png`}
      alt=""
      width={sizes[kind]}
      height={sizes[kind]}
      loading="eager"
      unoptimized
    />
  );
}
