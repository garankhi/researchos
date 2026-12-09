import { Logger } from '@nestjs/common';
import {
  academicDegreeLabelVi,
  academicRankLabelVi,
} from '@researchos/academic';
import type { Prisma, StudyMode } from '@researchos/database';
import { LLKH_CONTENT_TYPES, type LlkhFormat } from '@researchos/queue';
import { createS3Storage, type StorageAdapter } from '@researchos/storage';
import { renderLlkh, type LlkhData } from './llkh-template.js';

const logger = new Logger('LlkhExport');
let storage: StorageAdapter | undefined;

const studyModeLabels: Record<StudyMode, string> = {
  CHINH_QUY: 'Chính quy',
  TAI_CHUC: 'Tại chức',
  LIEN_THONG: 'Liên thông',
  TU_XA: 'Từ xa',
  KHAC: 'Khác',
};
const regionNames = new Intl.DisplayNames('vi', {
  type: 'region',
  fallback: 'none',
});

function monthYear(month: number | null, year: number | null): string {
  if (year === null) return '';
  return month === null
    ? String(year)
    : `${String(month).padStart(2, '0')}/${year}`;
}

function period(
  entry: {
    start_month: number | null;
    end_month: number | null;
    is_current: boolean;
  },
  startYear: number | null,
  endYear: number | null,
): string {
  return [
    monthYear(entry.start_month, startYear),
    entry.is_current ? 'Hiện nay' : monthYear(entry.end_month, endYear),
  ]
    .filter(Boolean)
    .join(' – ');
}

function authorNames(snapshot: Prisma.JsonValue): string {
  if (!Array.isArray(snapshot)) return '';
  return snapshot
    .flatMap((author) =>
      author &&
      typeof author === 'object' &&
      !Array.isArray(author) &&
      typeof author.name === 'string' &&
      typeof author.order === 'number'
        ? [{ name: author.name, order: author.order }]
        : [],
    )
    .sort((a, b) => a.order - b.order)
    .map(({ name }) => name)
    .join(', ');
}

async function fetchData(
  tx: Prisma.TransactionClient,
  ownerId: string,
): Promise<LlkhData> {
  const user = await tx.users.findUniqueOrThrow({
    where: { id: ownerId },
    select: {
      full_name: true,
      email: true,
      academic_rank: true,
      academic_degree: true,
      department_unit: true,
      researcher_profiles: {
        select: { orcid_id: true, scopus_author_id: true, bio: true },
      },
      researcher_education: {
        include: { institutions: { select: { name: true, name_vi: true } } },
        orderBy: [{ start_year: 'asc' }, { start_month: 'asc' }, { id: 'asc' }],
      },
      researcher_affiliations: {
        select: {
          name: true,
          year_start: true,
          year_end: true,
          start_month: true,
          end_month: true,
          is_current: true,
          description: true,
          departments: { select: { name: true } },
          positions: { select: { name: true } },
        },
        orderBy: [{ year_start: 'asc' }, { start_month: 'asc' }, { id: 'asc' }],
      },
      researcher_profile_majors: {
        select: {
          research_subfields: { select: { name: true, name_vi: true } },
        },
        orderBy: { research_subfields: { name: 'asc' } },
      },
      research_interests: {
        where: { status: 'ACTIVE' },
        select: { research_topics: { select: { name: true } } },
        orderBy: { research_topics: { name: 'asc' } },
      },
    },
  });
  const outputs = await tx.research_outputs.findMany({
    where: {
      archived_at: null,
      OR: [
        { sharing_status: 'DRAFT', owner_id: ownerId },
        {
          sharing_status: 'SHARED',
          audience: 'FPTU_COMMUNITY',
          OR: [
            { owner_id: ownerId },
            { output_authors: { some: { user_id: ownerId } } },
          ],
        },
      ],
    },
    select: {
      doi: true,
      sharing_status: true,
      output_external_ids: { select: { source: true } },
      output_authors: {
        select: { author_name_string: true },
        orderBy: { author_order: 'asc' },
      },
      output_revisions_output_revisions_output_idToresearch_outputs: {
        where: {
          released_at: null,
          research_outputs_output_revisions_output_idToresearch_outputs: {
            owner_id: ownerId,
            sharing_status: 'DRAFT',
          },
        },
      },
      output_revisions_research_outputs_id_current_release_idTooutput_revisions: true,
    },
    orderBy: [{ updated_at: 'desc' }, { id: 'asc' }],
  });
  return {
    profile: [
      ['Họ và tên', user.full_name],

      ['Học hàm', academicRankLabelVi(user.academic_rank)],
      ['Học vị', academicDegreeLabelVi(user.academic_degree)],
      ['Đơn vị', user.department_unit],
      ['Email', user.email],
      ['ORCID', user.researcher_profiles?.orcid_id ?? ''],
      ['Scopus Author ID', user.researcher_profiles?.scopus_author_id ?? ''],
    ],
    academic: [
      /*
       * The majors are the research subfields the researcher specializes
       * in — the "lĩnh vực chuyên môn". They are not the interests: the
       * interests are the topics they are currently working on, and the
       * two are listed separately.
       */
      [
        'Lĩnh vực chuyên môn',
        user.researcher_profile_majors
          .map(
            (major) =>
              major.research_subfields.name_vi || major.research_subfields.name,
          )
          .filter(Boolean)
          .join(', '),
      ],
      [
        'Hướng nghiên cứu',
        user.research_interests
          .map((interest) => interest.research_topics.name)
          .join(', '),
      ],
      ['Giới thiệu', user.researcher_profiles?.bio ?? ''],
    ],
    education: user.researcher_education.map((entry) => {
      const country = entry.country_code
        ? (regionNames.of(entry.country_code) ?? entry.country_code)
        : '';
      const location = [entry.city_code, country].filter(Boolean).join(', ');
      const institution = entry.institutions.name_vi || entry.institutions.name;
      return [
        academicDegreeLabelVi(entry.degree_level),
        studyModeLabels[entry.study_mode],
        location ? `${institution}\n${location}` : institution,
        entry.field_of_study ?? '',
        period(entry, entry.start_year, entry.end_year),
        entry.end_year === null ? '' : String(entry.end_year),
      ];
    }),
    affiliations: user.researcher_affiliations.map((entry) => [
      period(entry, entry.year_start, entry.year_end),
      entry.name,
      entry.departments?.name ?? '',
      entry.positions?.name ?? '',
      entry.description ?? '',
    ]),
    outputs: outputs.flatMap((output) => {
      const draft = output.sharing_status === 'DRAFT';
      const revision = draft
        ? output
            .output_revisions_output_revisions_output_idToresearch_outputs[0]
        : output.output_revisions_research_outputs_id_current_release_idTooutput_revisions;
      if (!revision) return [];
      const byline = authorNames(revision.authors_snapshot);
      return [
        {
          type: revision.output_type,
          venue: revision.venue,
          publisher: revision.publisher,
          sources: output.output_external_ids.map(({ source }) => source),
          peerReviewed: revision.peer_reviewed,
          doi: output.doi,
          title: revision.title,
          authors:
            byline ||
            (draft
              ? output.output_authors
                  .map((author) => author.author_name_string)
                  .join(', ')
              : ''),
          date:
            revision.publication_date ||
            String(revision.publication_year ?? ''),
          status: output.sharing_status,
          url: revision.external_url,
        },
      ];
    }),
  };
}

export async function renderWithFallback(
  data: LlkhData,
  format: LlkhFormat,
  render = renderLlkh,
) {
  try {
    return { buffer: await render(data, format, true), exportLevel: 2 };
  } catch (error) {
    logger.warn(
      `Formatted LLKH render failed: ${error instanceof Error ? error.name : 'unknown error'}`,
    );
    return { buffer: await render(data, format, false), exportLevel: 1 };
  }
}

export async function handleLlkhExport(
  tx: Prisma.TransactionClient,
  job: Prisma.background_jobsGetPayload<undefined>,
) {
  const payload = job.payload as { format?: unknown } | null;
  const format = payload?.format;
  if (format !== 'docx' && format !== 'xlsx')
    return { error: new Error('Invalid LLKH format') };
  // System jobs have no owner and never reach this handler.
  const ownerId = job.owner_id;
  if (!ownerId) return { error: new Error('LLKH export requires a job owner') };
  const fileKey = `exports/llkh/${ownerId}/${job.id}/${job.generation}.${format}`;
  let exportLevel: number;
  try {
    const data = await fetchData(tx, ownerId);
    const rendered = await renderWithFallback(data, format);
    exportLevel = rendered.exportLevel;
    await (storage ??= createS3Storage()).putObject(
      fileKey,
      rendered.buffer,
      LLKH_CONTENT_TYPES[format],
      // A retried transaction may already have written this job generation's file.
      { overwrite: true },
    );
  } catch (error) {
    return {
      error: error instanceof Error ? error : new Error('LLKH export failed'),
    };
  }
  const exportedAt = new Date();
  await tx.researcher_profiles.updateMany({
    where: {
      user_id: ownerId,
      OR: [
        { llkh_last_exported_at: null },
        { llkh_last_exported_at: { lt: exportedAt } },
      ],
    },
    data: { llkh_last_exported_at: exportedAt },
  });
  return {
    result: {
      fileKey,
      exportLevel,
      format,
      exportedAt: exportedAt.toISOString(),
    },
  };
}
