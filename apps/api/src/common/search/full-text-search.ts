import { Prisma } from '@researchos/database';
import { maxLength } from 'class-validator';
import { MAX_SEARCH_QUERY_LENGTH } from './search-index.js';

/**
 * Full-text matching of Article PDFs for the research tab (RES-180).
 *
 * The text of a verified PDF lives in `article_full_text_chunks`, one row
 * per page chunk, and in `article_full_text_extractions.search_doc`, the
 * distinct lexemes of the whole file without positions. The query below
 * turns a search term into the set of outputs whose current revision holds
 * a matching PDF the reader may open.
 *
 * What the reader cannot open never counts: files are filtered by
 * permission before anything is grouped, so membership, totals,
 * counts, rank, the chosen file and its pages are the same whether or not an
 * unreadable file also matches. The text itself is never selected.
 */

/**
 * The parsed forms of one term, as `tsquery` text, ready to cast back.
 *
 * - `qf` is the reader's query.
 * - `qd` is `qf` with every wanted phrase turned into an AND of its words
 *   (`relaxPhrases`). `search_doc` has no positions, and a positionless
 *   vector never matches a phrase, so the file-wide check uses `qd` and the
 *   phrase is checked on a chunk.
 * - `pq` is the OR of the positive lexemes, used to find the pages a file
 *   matches on.
 * - `phraseExtractions` is set when `qf` holds a phrase: the searchable
 *   extractions with one chunk matching `qf`, found once per request.
 */
export interface FullTextQuery {
  qf: string;
  qd: string;
  pq: string;
  phraseExtractions: string[] | null;
}

interface RawFullTextQueryRow {
  enabled: boolean;
  phrase: boolean;
  qf: string;
  pq: string | null;
}

/** The PDF branch reports at most this many matching pages per result. */
export const FULL_TEXT_MAX_PAGES = 3;

/**
 * The term the PDF text is matched with.
 *
 * The extractor stores NFKC text, so the term is normalized the same way:
 * a decomposed accent or a compatibility character then matches. A term
 * that grows past the length limit when normalized skips the PDF branch
 * instead of failing the search.
 */
export function fullTextTerm(term: string): string | null {
  const normalized = term.normalize('NFKC');
  // Counted like the request validation, so astral characters count once.
  return maxLength(normalized, MAX_SEARCH_QUERY_LENGTH) ? normalized : null;
}

const TSQUERY_TOKEN = /'(?:[^']|'')*'|!\(|<(?:-|[0-9]+)>|[()!<]|[^'()<!]+/g;

/**
 * `qf` as `tsquery` text with every phrase the reader wants turned into an
 * AND of its words, for the file-wide check against `search_doc`.
 *
 * A positionless vector never matches a phrase, so a wanted phrase must be
 * loosened to its words; the chunk check then asks for the phrase itself.
 * An excluded phrase is left as it is: against a positionless vector
 * `!(a <-> b)` is always true, which keeps the file and lets the chunk
 * check decide. Loosening it to `!(a & b)` would drop a file where the two
 * words merely appear apart.
 */
export function relaxPhrases(qf: string): string {
  let out = '';
  // One entry per open `!(`: the parentheses opened inside it since.
  const negated: number[] = [];
  for (const token of qf.match(TSQUERY_TOKEN) ?? []) {
    if (token === '!(') {
      negated.push(0);
    } else if (token === '(' && negated.length > 0) {
      negated[negated.length - 1] += 1;
    } else if (token === ')' && negated.length > 0) {
      if (negated[negated.length - 1] === 0) negated.pop();
      else negated[negated.length - 1] -= 1;
    } else if (/^<(?:-|[0-9]+)>$/.test(token) && negated.length === 0) {
      out += '&';
      continue;
    }
    out += token;
  }
  return out;
}

/**
 * Parses the term once in PostgreSQL and returns its forms as constants.
 *
 * Passing constants rather than expressions lets the planner use the GIN
 * indexes, and lets the caller leave the phrase check out of the plan when
 * the term has no phrase. A phrase is checked here, once, through
 * `article_full_text_chunk_matches`, so the count and the page of a search
 * share the result instead of each reading the chunks again.
 *
 * Returns `null` when the PDF branch does not run:
 * the term is too long once normalized, or it has no positive lexeme (only
 * exclusions, or only punctuation).
 */
export async function prepareFullTextQuery(
  tx: Prisma.TransactionClient,
  term: string,
): Promise<FullTextQuery | null> {
  const normalized = fullTextTerm(term);
  if (normalized === null) {
    return null;
  }

  const rows = await tx.$queryRaw<RawFullTextQueryRow[]>(Prisma.sql`
    SELECT
      querytree(t.qf) NOT IN ('', 'T') AS enabled,
      t.qf::text ~ '<(-|[0-9]+)>' AS phrase,
      t.qf::text AS qf,
      (
        SELECT string_agg(m[1], ' | ')
        FROM regexp_matches(querytree(t.qf), '(''(?:[^'']|'''')*'')', 'g') AS m
      ) AS pq
    FROM (SELECT websearch_to_tsquery('simple', ${normalized}::text) AS qf) t
  `);

  const row = rows[0];
  if (!row?.enabled || !row.pq) {
    return null;
  }

  let phraseExtractions: string[] | null = null;
  if (row.phrase) {
    const matches = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT m AS id FROM article_full_text_chunk_matches(${row.qf}::tsquery) m
    `);
    phraseExtractions = matches.map((match) => match.id);
  }

  return {
    qf: row.qf,
    qd: relaxPhrases(row.qf),
    pq: row.pq,
    phraseExtractions,
  };
}

/**
 * The common table expressions that produce `ft_file`: one row per PDF the
 * reader may open that matches the query and is attached to the revision
 * the reader sees in `visible_search_index`.
 *
 * - `ft_ext`: searchable extractions (`INDEXED`/`PARTIAL`, any extractor
 *   rank) that match. With a file-wide document, every word may sit on a
 *   different page and an excluded word excludes the whole file; a phrase
 *   must also sit in one chunk (`phraseExtractions`). Without one (no
 *   chunks, or too many lexemes), the whole query must match one chunk;
 *   the stored `content_tsv` makes that check read no text.
 * - `ft_cand`: those files on the visible output's current revision, which
 *   leaves out older revisions and pinned group releases.
 * - `ft_file`: the files the reader may open. An available community file
 *   of a work the reader owns, or of a work shared with the whole
 *   community, on that work's current release, passes without the
 *   permission function: that is the first branch of
 *   `can_view_output_file`, read from `research_outputs` itself rather than
 *   from `search_index`, which a concurrent rebuild can leave stale. The
 *   reader is active, since `visible_search_index` checks it. Every other
 *   file goes through `can_view_output_file`. `CASE` fixes that order of
 *   evaluation.
 *
 * Returned without the leading `WITH` so a caller can append more.
 */
export function fullTextFileCtes(
  actorId: string,
  query: FullTextQuery,
): Prisma.Sql {
  const qf = Prisma.sql`${query.qf}::tsquery`;
  const qd = Prisma.sql`${query.qd}::tsquery`;
  const chunkMatches = query.phraseExtractions
    ? Prisma.sql`e.id = ANY(${query.phraseExtractions}::uuid[])`
    : Prisma.sql`EXISTS (
        SELECT 1 FROM article_full_text_chunks c
        WHERE c.extraction_id = e.id
          AND c.content_tsv @@ ${qf}
      )`;
  const phraseCheck = query.phraseExtractions
    ? Prisma.sql`AND ${chunkMatches}`
    : Prisma.empty;

  return Prisma.sql`
    ft_ext AS (
      SELECT e.id, e.file_id
      FROM article_full_text_extractions e
      WHERE e.status IN ('INDEXED', 'PARTIAL')
        AND e.search_doc @@ ${qd}
        ${phraseCheck}
      UNION ALL
      SELECT e.id, e.file_id
      FROM article_full_text_extractions e
      WHERE e.status IN ('INDEXED', 'PARTIAL')
        AND e.search_doc IS NULL
        AND ${chunkMatches}
    ),
    ft_cand AS MATERIALIZED (
      SELECT DISTINCT x.id AS extraction_id, x.file_id, vv.entity_id AS output_id, vv.revision_id
      FROM ft_ext x
      JOIN output_revision_files rf ON rf.file_id = x.file_id
      JOIN visible_search_index(${actorId}::uuid) vv
        ON vv.entity_type = 'OUTPUT'
       AND vv.entity_id = rf.output_id
       AND vv.revision_id = rf.revision_id
    ),
    ft_file AS MATERIALIZED (
      SELECT c.*
      FROM ft_cand c
      JOIN output_files f ON f.id = c.file_id
      JOIN research_outputs o ON o.id = c.output_id
      WHERE CASE
        WHEN f.visibility = 'FPTU_COMMUNITY'
         AND f.is_available
         AND f.output_id = o.id
         AND o.current_release_id = c.revision_id
         AND (
           o.owner_id = ${actorId}::uuid
           OR (o.sharing_status = 'SHARED' AND o.audience = 'FPTU_COMMUNITY')
         )
          THEN true
        ELSE can_view_output_file(${actorId}::uuid, c.file_id)
      END
    )
  `;
}

/**
 * `ft`: the outputs with a matching PDF, one row per `(output_id,
 * revision_id)`. Enough for a count.
 */
export function fullTextMembersCte(
  actorId: string,
  query: FullTextQuery,
): Prisma.Sql {
  return Prisma.sql`
    WITH ${fullTextFileCtes(actorId, query)},
    ft AS (SELECT DISTINCT output_id, revision_id FROM ft_file)
  `;
}

/**
 * `ft` with the file shown for each output: the smallest matching file id,
 * so the choice does not depend on scan order. Its pages are read later,
 * for the rows of the result page only (`fullTextPages`).
 */
export function fullTextRankedCte(
  actorId: string,
  query: FullTextQuery,
): Prisma.Sql {
  return Prisma.sql`
    WITH ${fullTextFileCtes(actorId, query)},
    ft AS (
      SELECT DISTINCT ON (f.output_id, f.revision_id)
        f.output_id, f.revision_id, f.file_id, f.extraction_id
      FROM ft_file f
      ORDER BY f.output_id, f.revision_id, f.file_id ASC
    )
  `;
}

/**
 * Joins `ft` to the visible row of the same output and revision. Placed
 * between `visibleSearchFrom` and `visibleSearchWhere`.
 */
export const FULL_TEXT_JOIN = Prisma.sql`
  LEFT JOIN ft
    ON v.entity_type = 'OUTPUT'
   AND ft.output_id = v.entity_id
   AND ft.revision_id = v.revision_id
`;

/** The extra match condition: the output has a matching PDF. */
export const FULL_TEXT_MATCH = Prisma.sql`ft.output_id IS NOT NULL`;

/**
 * The first matching pages of each given extraction, in page order.
 *
 * Run for the rows of one result page only, so its cost does not grow with
 * the number of matches. The extractions come from `ft`, which already
 * passed the permission check.
 */
export async function fullTextPages(
  tx: Prisma.TransactionClient,
  query: FullTextQuery,
  extractionIds: string[],
): Promise<Map<string, number[]>> {
  if (extractionIds.length === 0) {
    return new Map();
  }

  const rows = await tx.$queryRaw<
    { extraction_id: string; pages: number[] }[]
  >(Prisma.sql`
    SELECT c.extraction_id,
      (array_agg(DISTINCT c.page_number ORDER BY c.page_number))[1:${Prisma.raw(String(FULL_TEXT_MAX_PAGES))}] AS pages
    FROM article_full_text_chunks c
    WHERE c.extraction_id = ANY(${extractionIds}::uuid[])
      AND c.content_tsv @@ ${query.pq}::tsquery
    GROUP BY c.extraction_id
  `);

  return new Map(rows.map((row) => [row.extraction_id, row.pages]));
}
