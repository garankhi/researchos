import { HttpException, HttpStatus } from '@nestjs/common';
import type { Prisma } from '@researchos/database';

type Tx = Prisma.TransactionClient;

export class SystemLimitException extends HttpException {
  constructor() {
    super(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        message: 'Monthly system assistant limit reached',
        code: 'assistant_system_limit',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

// Only reveal whether the threshold has been reached. Stop scanning at the
// threshold and include rows with missing usage or a deleted transcript.
export async function systemLimitReached(
  tx: Pick<Tx, '$queryRaw'>,
  limit: number,
) {
  if (limit <= 0) return true;
  const [row] = await tx.$queryRaw<{ reached: boolean }[]>`
    WITH period AS (SELECT date_trunc('month', now() AT TIME ZONE 'UTC') AS start_at)
    SELECT EXISTS (
      SELECT 1 FROM assistant_usage, period
      WHERE created_at >= (start_at AT TIME ZONE 'UTC')
        AND created_at < ((start_at + interval '1 month') AT TIME ZONE 'UTC')
      OFFSET ${limit - 1}
    ) AS reached
  `;
  return row.reached;
}

// Call in the transaction inserting assistant_usage. Acquire locks in the
// same order for chat and workspace, and count in a new READ COMMITTED
// statement to see the previous lock holder's commit. PostgreSQL now() is
// also the default created_at, even if the lock spans a UTC month boundary.
export async function checkReservation(
  tx: Tx,
  actor: string,
  monthlyLimit?: number,
  systemLimit?: number,
) {
  if (monthlyLimit !== undefined) {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('assistant:' || ${actor}::uuid::text, 0))`;
    const [row] = await tx.$queryRaw<{ used: bigint }[]>`
      WITH period AS (SELECT date_trunc('month', now() AT TIME ZONE 'UTC') AS start_at)
      SELECT count(*) AS used FROM assistant_usage, period
      WHERE owner_id=${actor}::uuid
        AND created_at >= (start_at AT TIME ZONE 'UTC')
        AND created_at < ((start_at + interval '1 month') AT TIME ZONE 'UTC')
    `;
    if (Number(row.used) >= monthlyLimit)
      throw new HttpException(
        'Monthly assistant limit reached',
        HttpStatus.TOO_MANY_REQUESTS,
      );
  }
  if (systemLimit !== undefined) {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('assistant:system', 0))`;
    if (await systemLimitReached(tx, systemLimit))
      throw new SystemLimitException();
  }
}
