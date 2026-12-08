/**
 * The query parameters that carry the context of a work creation.
 *
 * The creation screen of a work is reachable from two places: the
 * "Add new" drawer, which asks for the kind of work, and a record's
 * screen, which already knows the record the work is written from. The
 * two travel in the URL — `/outputs/new/article?type=ARTICLE&record=<id>`.
 *
 * Both names live here, in a place neither feature owns, because the
 * features that read them are the two features that write them: the
 * outputs feature reads both, and the records feature writes both. A
 * constant in either feature's barrel would make the other import it,
 * and the two barrels would then import each other.
 */

/**
 * The parameter that carries the kind of work being created.
 *
 * The drawer offers five kinds, and the chosen one travels in the URL so
 * the creation screen can name it in its header and put it on the
 * payload. Without the parameter the flow is an Article, which is what
 * `/outputs/new/article` has always meant.
 */
export const OUTPUT_TYPE_PARAM = 'type';

/**
 * The parameter that carries the record a work is written from.
 *
 * A researcher who arrives at the creation screen FROM a record already
 * knows the answer, so the record travels in the URL and the details
 * step opens with it already selected.
 */
export const RECORD_SOURCE_PARAM = 'record';
