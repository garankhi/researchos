/**
 * The domain types of the taxonomy feature.
 *
 * The taxonomy is the reference tree of research topics — Fields →
 * Subfields → Topics. The frontend's only need of it is the leaf level:
 * the topics a researcher picks as an interest, as the topic a group
 * direction is filed under, or as the topic an article carries.
 */

/**
 * One research topic, reduced to what a picker needs.
 *
 * The API returns more — the description, the origin source, the parent
 * subfield — but a picker shows a name and stores an id, so the extra
 * fields are dropped here rather than carried through every list.
 */
export interface TopicOption {
  /** The topic id. */
  id: string;
  /** The topic name, as the taxonomy spells it. */
  name: string;
}
