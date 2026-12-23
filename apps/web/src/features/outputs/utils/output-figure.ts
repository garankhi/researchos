import type { OutputFigureResponseDto } from '@/lib/api/models';
import { resolveApiUrl } from '@/lib/api-url';

export interface OutputFigure {
  id: string;
  caption: string | null;
  width: number;
  height: number;
  imageUrl: string;
  thumbnailUrl: string;
  uploadedBy: { id: string; fullName: string };
}

/** One figure on a card: the small image, and where a click leads. */
export interface OutputCardFigure {
  src: string;
  /** The full image. Defaults to `src`. */
  href?: string;
  number: number;
}

export function toOutputFigures(
  figures: OutputFigureResponseDto[] | undefined,
): OutputFigure[] {
  return (figures ?? []).map((figure) => ({
    id: figure.id,
    caption: figure.caption,
    width: figure.width,
    height: figure.height,
    imageUrl: resolveApiUrl(figure.imageUrl) ?? '',
    thumbnailUrl: resolveApiUrl(figure.thumbnailUrl) ?? '',
    uploadedBy: {
      id: figure.uploadedBy.id,
      fullName: figure.uploadedBy.fullName,
    },
  }));
}

export function toCardFigures(
  figures: OutputFigureResponseDto[] | undefined,
): OutputCardFigure[] {
  return toOutputFigures(figures).map((figure, index) => ({
    src: figure.thumbnailUrl,
    href: figure.imageUrl,
    number: index + 1,
  }));
}
