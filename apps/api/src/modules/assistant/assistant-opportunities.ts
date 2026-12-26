import { OpportunityStatus, Prisma } from '@researchos/database';

// The discovery index intentionally drops postings once they leave OPEN.
// Match OpportunitiesService's public branch only, with the same active
// reader check as visible_search_index. Management access never widens this.
export function publishedOpportunities(actor: string) {
  // The expiry worker can lag behind ApplicationsService. Derive the status
  // at read time and keep the exact deadline in both lists and detail digests.
  return Prisma.sql`
    SELECT posted.*,
           concat_ws(' · ', status::text, 'Deadline ' || deadline, "outputGroup",
             expected_role, array_to_string(required_expertise_tags, ', '), description) AS body,
           -- Shown to the model. Search keeps using body, so that a label
           -- such as “role” does not match every posting.
           concat_ws(' · ', 'Status: ' || status::text, 'Deadline: ' || deadline,
             'Lab: ' || "outputGroup", 'Expected role: ' || nullif(expected_role, ''),
             'Required expertise: ' || nullif(array_to_string(required_expertise_tags, ', '), ''),
             description) AS summary
    FROM (
      SELECT op.id, op.title, op.group_id, op.published_at, op.description,
             op.expected_role, op.required_expertise_tags, g.name AS "outputGroup",
             creator.full_name AS creator_name,
             CASE WHEN op.status = ${OpportunityStatus.OPEN}::opportunity_status
                       AND op.application_deadline <= statement_timestamp()
                  THEN ${OpportunityStatus.EXPIRED}::opportunity_status
                  ELSE op.status END AS status,
             rtrim(rtrim(to_char(op.application_deadline AT TIME ZONE 'Asia/Ho_Chi_Minh',
               'YYYY-MM-DD"T"HH24:MI:SS.US'), '0'), '.') || '+07:00' AS deadline
      FROM research_opportunities op
      JOIN users reader ON reader.id = ${actor}::uuid AND reader.is_active
      LEFT JOIN users creator ON creator.id = op.creator_id
      LEFT JOIN research_groups g ON g.id = op.group_id AND g.is_active AND g.archived_at IS NULL
      WHERE op.archived_at IS NULL AND op.status <> 'DRAFT' AND op.published_at IS NOT NULL
    ) posted
  `;
}
