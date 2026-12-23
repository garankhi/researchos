import type { Prisma } from '@researchos/database';
import type { OutputFigureResponseDto } from './dto/output-figure.dto.js';

export const maxOutputFigures = 20;
export const maxFigureBytes = 20 * 1024 * 1024;
export const maxFigureThumbnailBytes = 512 * 1024;
export const figureMimeType = 'image/webp';
/** The largest side a WebP image can have. */
export const maxFigureDimension = 16_383;

export const figureInclude = {
  users: { select: { id: true, full_name: true } },
} satisfies Prisma.output_figuresInclude;

export type FigureRow = Prisma.output_figuresGetPayload<{
  include: typeof figureInclude;
}>;

export function toFigureResponse(figure: FigureRow): OutputFigureResponseDto {
  const path = `/outputs/${figure.output_id}/figures/${figure.id}/image`;
  return {
    id: figure.id,
    caption: figure.caption,
    width: figure.width,
    height: figure.height,
    imageUrl: path,
    thumbnailUrl: `${path}?variant=thumbnail`,
    uploadedAt: figure.uploaded_at.toISOString(),
    uploadedBy: { id: figure.users.id, fullName: figure.users.full_name },
  };
}

/**
 * The figures of a page of works, in upload order.
 *
 * The caller has already checked that the reader may view the works; a
 * figure has no access rule of its own.
 */
export async function findFiguresByOutput(
  client: Pick<Prisma.TransactionClient, 'output_figures'>,
  outputIds: string[],
): Promise<Map<string, OutputFigureResponseDto[]>> {
  const rows = await client.output_figures.findMany({
    where: { output_id: { in: outputIds } },
    include: figureInclude,
    orderBy: [{ uploaded_at: 'asc' }, { id: 'asc' }],
  });
  const figures = new Map<string, OutputFigureResponseDto[]>();
  for (const row of rows) {
    const list = figures.get(row.output_id) ?? [];
    list.push(toFigureResponse(row));
    figures.set(row.output_id, list);
  }
  return figures;
}
