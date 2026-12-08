import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import type { CreateOutputLinkDto } from './dto/output-link.dto.js';
import type { OutputLinkResponseDto } from './dto/output-link-response.dto.js';
import {
  inverseOutputLinkType,
  LINKED_ARTICLE_LINK_TYPE,
  type OutputLinkResponseType,
} from './output-link-vocabulary.js';

/**
 * The row shape of `output_links`.
 */
type LinkRow = Prisma.output_linksGetPayload<Record<string, never>>;

/**
 * The relations between two artifacts.
 *
 * A link is a fact about the physical life of a work: this paper is the
 * published version of that preprint, this dataset ships with that paper.
 * It is NOT a claim about knowledge — a record that stands on another
 * record lives in `record_lineage`, and a work that cites another work
 * lives in `knowledge_graph_edges`.
 *
 * ## The rules this service enforces
 *
 * - **No self-links.** The database has a CHECK for it, and the service
 *   refuses first, with a code that says what was wrong.
 * - **A link is a unique assertion.** The unique constraint is on
 *   (source, target, linkType), so the same assertion twice is a `409`.
 * - **Only the owner of the SOURCE may assert it.** A link is a claim
 *   about the source work, so it is the source's owner who makes it.
 * - **A link grants NO access.** Both ends keep their own audience, their
 *   own owner and their own rules. The list therefore only shows a link
 *   whose BOTH ends the caller may read: a link to a private work of
 *   somebody else says nothing about that work.
 * - **The inverse is a separate row.** `PREPRINT_OF` and
 *   `PUBLISHED_VERSION_OF` are different claims; asserting one does not
 *   assert the other, so nothing is created automatically. The inverse is
 *   used only to LABEL a link from the other end's point of view.
 */
@Injectable()
export class OutputLinksService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Lists the links of a work, in both directions.
   *
   * A link is only reported when the caller may read BOTH ends. The
   * caller has to be able to read the work in the path first, and the
   * other end is filtered by `can_view_output` — so a link never leaks
   * the existence of a work the caller may not read.
   */
  async list(
    outputId: string,
    callerId: string,
  ): Promise<OutputLinkResponseDto[]> {
    await this.assertCanView(outputId, callerId);

    const rows = await this.prisma.output_links.findMany({
      where: {
        OR: [{ source_output_id: outputId }, { target_output_id: outputId }],
      },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    });

    if (rows.length === 0) {
      return [];
    }

    const otherIds = [
      ...new Set(
        rows.map((row) =>
          row.source_output_id === outputId
            ? row.target_output_id
            : row.source_output_id,
        ),
      ),
    ];

    const visible = await this.visibleOutputIds(otherIds, callerId);

    const titles = await this.outputTitles(otherIds);

    return rows
      .filter((row) => {
        const other =
          row.source_output_id === outputId
            ? row.target_output_id
            : row.source_output_id;
        return visible.has(other);
      })
      .map((row) => {
        const isSource = row.source_output_id === outputId;
        const otherId = isSource ? row.target_output_id : row.source_output_id;
        const linkType = row.link_type as OutputLinkResponseType;

        return {
          id: row.id,
          otherOutputId: otherId,
          // The type is read from the path's side: a PREPRINT_OF row read
          // from its target is a PUBLISHED_VERSION_OF relation.
          linkType: isSource ? linkType : inverseOutputLinkType(linkType),
          direction: isSource ? 'SOURCE' : 'TARGET',
          otherTitle: titles.get(otherId) ?? null,
          otherDoi: titles.get(`${otherId}:doi`) ?? null,
          createdBy: row.created_by,
          note: row.note,
          createdAt: row.created_at.toISOString(),
        };
      });
  }

  /**
   * Creates a link from a work to another one.
   *
   * The caller must be able to EDIT the source work: a link is an
   * assertion about the source, so its owner makes it. The target only
   * has to exist — a link does not require the caller to own it.
   */
  async create(
    outputId: string,
    callerId: string,
    dto: CreateOutputLinkDto,
  ): Promise<OutputLinkResponseDto> {
    if (dto.targetOutputId === outputId) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputLinkSelfLink,
        HttpStatus.BAD_REQUEST,
      );
    }

    const source = await this.loadOutput(outputId);
    if (!source) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputNotFound,
        HttpStatus.NOT_FOUND,
      );
    }
    if (source.owner_id !== callerId) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputLinkAccessDenied,
        HttpStatus.FORBIDDEN,
      );
    }

    const target = await this.loadOutput(dto.targetOutputId);
    if (!target) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    /*
     * The linked article carries rules the generic link does not.
     *
     * A work that names the article it belongs to may name ONE, it must
     * name an ARTICLE, and that article must be the caller's own — the
     * person who created the article is the person who knows the
     * relation holds. The creation flow enforces all three
     * (`assertLinkedArticleUsable`); a hand-made link has to be held to
     * the same rules, or the same relation could be asserted two ways
     * with two different sets of conditions.
     */
    if (dto.linkType === LINKED_ARTICLE_LINK_TYPE) {
      await this.assertLinkedArticleUsable(outputId, callerId, target.id);
    }

    const existing = await this.prisma.output_links.findUnique({
      where: {
        source_output_id_target_output_id_link_type: {
          source_output_id: outputId,
          target_output_id: dto.targetOutputId,
          link_type: dto.linkType,
        },
      },
    });

    if (existing) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputLinkExists,
        HttpStatus.CONFLICT,
      );
    }

    const row = await this.prisma.output_links.create({
      data: {
        source_output_id: outputId,
        target_output_id: dto.targetOutputId,
        link_type: dto.linkType,
        created_by: callerId,
        note: dto.note?.trim() ? dto.note.trim() : null,
      },
    });

    return this.toResponse(row, outputId, 'SOURCE');
  }

  /**
   * Removes a link of a work.
   *
   * Only the owner of the SOURCE may remove it: the link is the source
   * owner's assertion, and removing it withdraws that assertion.
   */
  async remove(
    outputId: string,
    linkId: string,
    callerId: string,
  ): Promise<OutputLinkResponseDto> {
    const link = await this.prisma.output_links.findUnique({
      where: { id: linkId },
    });

    if (!link) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputLinkNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    if (
      link.source_output_id !== outputId &&
      link.target_output_id !== outputId
    ) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputLinkNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    const source = await this.loadOutput(link.source_output_id);
    if (!source) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputNotFound,
        HttpStatus.NOT_FOUND,
      );
    }
    if (source.owner_id !== callerId) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputLinkAccessDenied,
        HttpStatus.FORBIDDEN,
      );
    }

    await this.prisma.output_links.delete({ where: { id: linkId } });

    return this.toResponse(link, outputId, 'SOURCE');
  }

  /**
   * Loads a work or returns null.
   */
  private async loadOutput(outputId: string) {
    return this.prisma.research_outputs.findUnique({
      where: { id: outputId },
      select: { id: true, owner_id: true },
    });
  }

  /**
   * Refuses a linked article the caller may not name.
   *
   * The same three rules the creation flow enforces
   * (`OutputsService.assertLinkedArticleUsable`), in the same order:
   *
   * - the target is an ARTICLE — a dataset does not belong to a dataset;
   * - the caller owns it — the relation is the caller's own claim;
   * - the source names no other article — the row is the only assertion
   *   of the kind, so a work cannot name two articles.
   *
   * The kind of the work is read from the CURRENT revision, the same one
   * the reader sees: the released revision when there is one, and
   * otherwise the owner's own draft.
   */
  private async assertLinkedArticleUsable(
    sourceOutputId: string,
    callerId: string,
    targetOutputId: string,
  ): Promise<void> {
    const target = await this.prisma.research_outputs.findUnique({
      where: { id: targetOutputId },
      select: { id: true, owner_id: true },
    });
    if (!target) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputLinkedArticleNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    const [revision] = await this.prisma.$queryRaw<{ output_type: string }[]>(
      Prisma.sql`
        SELECT r.output_type
        FROM output_revisions r
        WHERE r.output_id = ${target.id}
          AND r.id = COALESCE(
            (SELECT o.current_release_id FROM research_outputs o WHERE o.id = ${target.id}),
            (SELECT r2.id FROM output_revisions r2 WHERE r2.output_id = ${target.id} AND r2.released_at IS NULL LIMIT 1)
          )
      `,
    );
    if (revision?.output_type !== 'ARTICLE') {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputLinkedArticleInvalid,
        HttpStatus.BAD_REQUEST,
      );
    }

    if (target.owner_id !== callerId) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputLinkedArticleAccessDenied,
        HttpStatus.FORBIDDEN,
      );
    }

    // At most one article per source work: the row is the only assertion.
    const other = await this.prisma.output_links.findFirst({
      where: {
        source_output_id: sourceOutputId,
        link_type: LINKED_ARTICLE_LINK_TYPE,
        target_output_id: { not: targetOutputId },
      },
      select: { id: true },
    });
    if (other) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputLinkExists,
        HttpStatus.CONFLICT,
      );
    }
  }

  /**
   * Refuses a work the caller may not read.
   */
  private async assertCanView(
    outputId: string,
    callerId: string,
  ): Promise<void> {
    const exists = await this.loadOutput(outputId);
    if (!exists) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputNotFound,
        HttpStatus.NOT_FOUND,
      );
    }

    const [allowed] = await this.prisma.$queryRaw<{ allowed: boolean }[]>`
      SELECT can_view_output(${callerId}::uuid, ${outputId}::uuid) AS allowed
    `;

    if (!allowed?.allowed) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputAccessDenied,
        HttpStatus.FORBIDDEN,
      );
    }
  }

  /**
   * The subset of the given works the caller may read.
   */
  private async visibleOutputIds(
    ids: string[],
    callerId: string,
  ): Promise<Set<string>> {
    if (ids.length === 0) {
      return new Set();
    }

    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT o.id
      FROM research_outputs o
      WHERE o.id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
        AND can_view_output(${callerId}::uuid, o.id)
    `;

    return new Set(rows.map((row) => row.id));
  }

  /**
   * The titles and DOIs of a set of works.
   *
   * The map holds the title under the id and the DOI under `<id>:doi`, so
   * one lookup serves both fields of the response.
   */
  private async outputTitles(
    ids: string[],
  ): Promise<Map<string, string | null>> {
    if (ids.length === 0) {
      return new Map();
    }

    const rows = await this.prisma.$queryRaw<
      { id: string; title: string | null; doi: string | null }[]
    >`
      SELECT o.id, o.doi, rev.title
      FROM research_outputs o
      LEFT JOIN LATERAL (
        SELECT r.title
        FROM output_revisions r
        WHERE r.output_id = o.id
        ORDER BY (r.released_at IS NULL), r.revision_no DESC
        LIMIT 1
      ) rev ON true
      WHERE o.id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
    `;

    const map = new Map<string, string | null>();
    for (const row of rows) {
      map.set(row.id, row.title);
      map.set(`${row.id}:doi`, row.doi);
    }

    return map;
  }

  /**
   * Maps a link row onto the public response shape.
   */
  private toResponse(
    row: LinkRow,
    pathOutputId: string,
    direction: 'SOURCE' | 'TARGET',
  ): OutputLinkResponseDto {
    const isSource = row.source_output_id === pathOutputId;
    const otherId = isSource ? row.target_output_id : row.source_output_id;
    const linkType = row.link_type as OutputLinkResponseType;

    return {
      id: row.id,
      otherOutputId: otherId,
      linkType: isSource ? linkType : inverseOutputLinkType(linkType),
      direction,
      otherTitle: null,
      otherDoi: null,
      createdBy: row.created_by,
      note: row.note,
      createdAt: row.created_at.toISOString(),
    };
  }
}
