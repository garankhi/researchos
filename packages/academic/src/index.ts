/**
 * The academic contract of a researcher.
 *
 * The rank, the degree and the display name are one contract: the API
 * stores the codes, the web app renders the name, and the worker
 * writes the codes into a CV. They live in one package so the three
 * cannot drift apart.
 *
 * The package is framework-free on purpose. It is imported by the
 * NestJS API, the BullMQ worker and the Next.js web app, so it pulls
 * in nothing that any of them would have to agree about.
 *
 * The codes are the stored contract and the labels are the display
 * contract. The web app resolves the labels through its own message
 * catalog rather than reading them from here, so the interface keeps
 * its own wording — the labels here are for the artefacts that have no
 * catalog: the CV export and the search index.
 */
export {
  AcademicDegree,
  AcademicRank,
  academicDegreeLabelsEn,
  academicDegreeValues,
  academicRankLabelsEn,
  academicRankValues,
  isAcademicDegree,
  isAcademicRank,
} from './enums.js';
export {
  AcademicLocale,
  academicDegreeLabelVi,
  academicRankLabelVi,
  formatDisplayName,
  normalizeAcademicLocale,
  stripAcademicPrefixes,
  stripDiacritics,
} from './display-name.js';
