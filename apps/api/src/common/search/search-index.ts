import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@researchos/database';
import { maxLength, minLength } from 'class-validator';

/**
 * Minimum trimmed search term length to bound expensive full-text and trigram scans.
 */
export const MIN_SEARCH_QUERY_LENGTH = 2;

/**
 * Maximum search term length accepted by a search endpoint.
 */
export const MAX_SEARCH_QUERY_LENGTH = 200;

/**
 * Maximum statement execution time (in milliseconds) for a single search query.
 */
export const SEARCH_STATEMENT_TIMEOUT_MS = 2000;

/**
 * Escapes `%`, `_`, and `\` before building a PostgreSQL `ILIKE ... ESCAPE '\'`
 * pattern so user input is matched literally by the trigram index.
 */
export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

/**
 * The search term, validated.
 *
 * Both halves of the query need the same term, and both need it to be
 * valid, so the check lives here rather than in either half.
 */
export function searchTerm(query: string): string {
  const term = typeof query === 'string' ? query.trim() : '';
  if (
    !minLength(term, MIN_SEARCH_QUERY_LENGTH) ||
    !maxLength(term, MAX_SEARCH_QUERY_LENGTH) ||
    term.includes('\0')
  ) {
    throw new BadRequestException('validation_failed');
  }
  return term;
}

/**
 * The `FROM` clause of a search query: the visible slice of the index and
 * the parsed query term.
 *
 * The `WHERE` clause is built separately so a caller can join another
 * table between the two. A join written after the `WHERE` is a syntax
 * error, so the two halves have to be kept apart.
 */
export function visibleSearchFrom(actorId: string, query: string): Prisma.Sql {
  const term = searchTerm(query);
  return Prisma.sql`
    FROM visible_search_index(${actorId}::uuid) v,
         websearch_to_tsquery('simple', ${term}) q
  `;
}

/**
 * The `WHERE` clause of a search query: the rows the term matches.
 *
 * @param actorId The reader the rows are filtered for.
 * @param query The term the reader typed.
 */
export function visibleSearchWhere(actorId: string, query: string): Prisma.Sql {
  const term = searchTerm(query);
  const likePattern = `%${escapeLikePattern(term)}%`;
  return Prisma.sql`
    WHERE (v.doc @@ q OR v.title ILIKE ${likePattern} ESCAPE '\\')
  `;
}
