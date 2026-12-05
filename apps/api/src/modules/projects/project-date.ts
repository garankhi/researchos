/**
 * A date column as the wire format.
 *
 * The project start date, the end date and the milestone due date are
 * `date` columns, not timestamps: the database stores a calendar day
 * with no time and no zone. Prisma hands them over as a `Date` at
 * midnight UTC, so an ISO timestamp would put a time on the wire that
 * the column does not carry — and a client in another zone would read a
 * different day.
 *
 * The day is therefore formatted, not timestamped.
 */
export function toDateOnly(value: Date | null | undefined): string | null {
  if (!value) {
    return null;
  }

  return value.toISOString().slice(0, 10);
}
