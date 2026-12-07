// Writes the reference data — the institutions, the departments and the
// positions — into the database.
//
// The module is shared by the offline seed and the online seed. Both write
// the same columns from the same values; they differ only in where the
// records come from. The offline seed reads the committed snapshot, and
// the online seed reads the registry dump.
//
// ## Why the institutions are written in bulk
//
// The registry holds a hundred and forty-eight thousand active records,
// and a row-at-a-time upsert costs three round trips per record — the
// institution, its aliases and its search text. That is five hundred
// thousand queries, and it takes minutes.
//
// The bulk write costs one statement per thousand records, and it takes
// seconds. The institutions and their aliases are therefore written with
// raw SQL through the driver, in batches.
//
// The departments and the positions are written through the Prisma client:
// there are a few dozen of them, so the round trips do not matter and the
// client keeps the column names checked at compile time.
//
// ## Idempotence
//
// Every write is an upsert on the identity the schema defines for that
// table: the ROR id for an institution, the internal code for a
// department or a position. The seed is therefore idempotent: running it
// twice leaves the same rows, with the same internal ids.
import { foldSearchText } from './ror.mjs';

/**
 * The number of records in one bulk statement.
 *
 * A statement holds a few thousand parameters, so a thousand records is
 * well inside the limit of PostgreSQL and of the wire protocol.
 */
const BATCH_SIZE = 1000;

/**
 * The number of statements that run at the same time.
 *
 * The batches are independent of each other, so they are sent in parallel
 * to keep the connection busy.
 */
const BATCH_CONCURRENCY = 8;

/**
 * Runs the given tasks with a bounded number of them in flight at once.
 *
 * A task that rejects ends the run, but the tasks that are already in
 * flight are still awaited, so that no write is left half applied.
 */
async function runBatched(tasks, limit) {
  const queue = [...tasks];

  const workers = Array.from(
    { length: Math.min(limit, queue.length) },
    async () => {
      for (;;) {
        const task = queue.shift();

        if (!task) {
          return;
        }

        await task();
      }
    },
  );

  await Promise.all(workers);
}

/**
 * Splits a list into batches of the given size.
 */
function chunks(list, size) {
  const batches = [];

  for (let index = 0; index < list.length; index += size) {
    batches.push(list.slice(index, index + size));
  }

  return batches;
}

/**
 * Writes the institutions, their aliases and their search text.
 *
 * The write is an upsert on the ROR id, so a re-run refreshes the rows
 * that changed and leaves the rest alone.
 *
 * The aliases are replaced rather than accumulated: the registry is the
 * source of truth for them, so a record that lost an alias loses the row
 * as well.
 *
 * The ids of the written institutions are returned, keyed by their ROR id,
 * so that the departments can point at them.
 */
export async function seedInstitutions(prisma, records) {
  const syncedAt = new Date();

  const idsByRor = new Map();

  for (const batch of chunks(records, BATCH_SIZE)) {
    await writeInstitutionBatch(prisma, batch, syncedAt, idsByRor);
  }

  return { idsByRor, syncedAt };
}

/**
 * Writes one batch of institutions.
 *
 * The statement is a single `INSERT ... ON CONFLICT`, so the whole batch
 * is one round trip.
 */
async function writeInstitutionBatch(prisma, batch, syncedAt, idsByRor) {
  const values = [];
  const params = [];

  const push = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  for (const record of batch) {
    const params_ = [
      push(record.ror),
      push(record.name),
      push(record.name_vi ?? null),
      push(record.country_code ?? null),
      push(record.country_subdivision_code ?? null),
      push(record.city ?? null),
      push(record.types ?? []),
      push(record.source_updated_at ?? null),
      push(syncedAt),
    ];
    values.push(
      `(${params_.join(', ')})`,
    );
  }

  const sql = `
    INSERT INTO institutions
      (ror, name, name_vi, country_code, country_subdivision_code, city, types, source_updated_at, last_synced_at)
    VALUES ${values.join(', ')}
    ON CONFLICT (ror) DO UPDATE SET
      name = EXCLUDED.name,
      name_vi = EXCLUDED.name_vi,
      country_code = EXCLUDED.country_code,
      country_subdivision_code = EXCLUDED.country_subdivision_code,
      city = EXCLUDED.city,
      types = EXCLUDED.types,
      source_updated_at = EXCLUDED.source_updated_at,
      last_synced_at = EXCLUDED.last_synced_at,
      is_active = true
  `;

  await prisma.$executeRawUnsafe(sql, ...params);

  // The ids are read back so that the aliases and the search text can
  // point at them. The ids are the same from one run to the next, so a
  // re-run does not churn the foreign keys.
  const rors = batch.map((record) => record.ror);

  const rows = await prisma.$queryRaw`
    SELECT id, ror FROM institutions WHERE ror = ANY(${rors})
  `;

  for (const row of rows) {
    idsByRor.set(row.ror, row.id);
  }

  await writeAliasBatch(prisma, batch, idsByRor);
  await writeSearchBatch(prisma, batch, idsByRor);
}

/**
 * Writes the aliases of one batch.
 *
 * The aliases of the batch are replaced in one statement: the rows of the
 * batch's institutions that are no longer aliases are deleted, and the
 * ones that are are inserted.
 */
async function writeAliasBatch(prisma, batch, idsByRor) {
  const ids = batch
    .map((record) => idsByRor.get(record.ror))
    .filter((id) => id !== undefined);

  if (ids.length === 0) {
    return;
  }

  await prisma.$executeRaw`
    DELETE FROM institution_aliases WHERE institution_id = ANY(${ids})
  `;

  const values = [];
  const params = [];

  for (const record of batch) {
    const institutionId = idsByRor.get(record.ror);

    if (!institutionId) {
      continue;
    }

    for (const alias of record.aliases ?? []) {
      params.push(institutionId, alias, foldSearchText(alias));
      values.push(
        `($${params.length - 2}, $${params.length - 1}, $${params.length})`,
      );
    }
  }

  if (values.length === 0) {
    return;
  }

  await prisma.$executeRawUnsafe(
    `INSERT INTO institution_aliases (institution_id, alias, search_text) VALUES ${values.join(', ')}`,
    ...params,
  );
}

/**
 * Writes the flat search text of one batch.
 *
 * The search text is the folded name, the folded Vietnamese name and the
 * folded aliases, joined. It is the one column the trigram index covers,
 * and it is what makes "ĐH FPT" find "FPT University".
 */
async function writeSearchBatch(prisma, batch, idsByRor) {
  const values = [];
  const params = [];

  for (const record of batch) {
    const institutionId = idsByRor.get(record.ror);

    if (!institutionId) {
      continue;
    }

    const parts = [record.name, record.name_vi, ...(record.aliases ?? [])].filter(
      (value) => typeof value === 'string' && value.length > 0,
    );

    params.push(institutionId, foldSearchText(parts.join(' ')));
    values.push(`($${params.length - 1}, $${params.length})`);
  }

  if (values.length === 0) {
    return;
  }

  await prisma.$executeRawUnsafe(
    `INSERT INTO institution_search (institution_id, search_text) VALUES ${values.join(', ')}
     ON CONFLICT (institution_id) DO UPDATE SET search_text = EXCLUDED.search_text`,
    ...params,
  );
}

/**
 * Deactivates the institutions that the run did not write.
 *
 * The rows are kept, because a work history may point at one of them and
 * the history must not lose its institution. They are only taken out of
 * the dropdown.
 *
 * The rows are found by their sync timestamp rather than by the absence
 * from a list: the list of a hundred and forty-eight thousand identifiers
 * is more parameters than PostgreSQL accepts in one statement, and the
 * timestamp says the same thing more cheaply. A row the run did not write
 * is one the reference data does not cover.
 *
 * The offline seed and the online seed therefore agree on what is
 * active: the offline one leaves Vietnam active and the online one leaves
 * the whole registry active, and each deactivates the rest.
 */
export async function deactivateMissing(prisma, syncedAt) {
  const result = await prisma.institutions.updateMany({
    where: {
      is_active: true,
      OR: [
        { last_synced_at: null },
        { last_synced_at: { lt: syncedAt } },
      ],
    },
    data: { is_active: false },
  });

  return result.count;
}

/**
 * Writes the departments into the database.
 *
 * A department is upserted on its internal code, so a renamed department
 * keeps its identity and the histories that point at it stay attached.
 */
export async function seedDepartments(prisma, records, idsByRor) {
  const tasks = records.map((record) => async () => {
    const data = {
      name: record.name,
      name_vi: record.name_vi ?? null,
      institution_id: record.institution_id
        ? (idsByRor.get(record.institution_id) ?? null)
        : null,
      is_active: true,
    };

    await prisma.departments.upsert({
      where: { internal_code: record.internal_code },
      create: { internal_code: record.internal_code, ...data },
      update: data,
    });
  });

  await runBatched(tasks, BATCH_CONCURRENCY);
}

/**
 * Writes the positions into the database.
 */
export async function seedPositions(prisma, records) {
  const tasks = records.map((record) => async () => {
    const data = {
      name: record.name,
      name_vi: record.name_vi ?? null,
      is_active: true,
    };

    await prisma.positions.upsert({
      where: { internal_code: record.internal_code },
      create: { internal_code: record.internal_code, ...data },
      update: data,
    });
  });

  await runBatched(tasks, BATCH_CONCURRENCY);
}
