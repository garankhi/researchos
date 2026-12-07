// The online reference seed.
//
// Run with: pnpm db:seed:institutions:online
//
// The seed reads the ROR data release from Zenodo and writes the whole
// registry into the database: every active institution of the world, with
// its aliases and its flat search text. The departments and the positions
// are written as well, from the curated lists.
//
// This is the seed a deployment runs to have the full registry. The offline
// seed is the one a development machine uses.
//
// ## Why the dump and not the API
//
// The ROR API is capped at twenty records per page and five hundred pages,
// so ten thousand records are as much as one query can reach. The
// registry holds a hundred and forty-eight thousand active ones, and
// reading them through the API would mean tens of thousands of requests
// against a shared public service.
//
// The dump is one file, published monthly under CC0, and it is the
// supported way to take the whole registry. So this seed reads the dump.
//
// ## What it writes
//
// The write is an upsert on the ROR id, so the seed is idempotent and a
// re-run refreshes the rows that changed. The institutions the registry no
// longer lists are deactivated rather than deleted: a work history that
// points at one of them must not lose its institution.
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../dist/generated/prisma/client.js';
import { resolveDatabaseUrl, redactDatabaseUrl } from './database-url.mjs';
import { fetchRorRecords, normalizeInstitution, recordIsActive } from './ror.mjs';
import { DEPARTMENTS, POSITIONS } from './reference-lists.mjs';
import {
  seedDepartments,
  seedInstitutions,
  seedPositions,
} from './seed-reference-data.mjs';
import { log } from './openalex.mjs';

async function main() {
  const databaseUrl = resolveDatabaseUrl();

  log('ResearchOS online reference seed');
  log(`  database ${redactDatabaseUrl(databaseUrl)}`);
  log('');

  const { records, release } = await fetchRorRecords();

  const institutions = [];

  for (const record of records) {
    if (!recordIsActive(record)) {
      continue;
    }

    institutions.push(normalizeInstitution(record));
  }

  log('');
  log(`  active institutions ${institutions.length}`);

  const adapter = new PrismaPg({ connectionString: databaseUrl });
  const prisma = new PrismaClient({ adapter });

  try {
    log(`  writing ${institutions.length} institution(s) ...`);

    const { idsByRor, syncedAt } = await seedInstitutions(prisma, institutions);

    log(`  writing ${DEPARTMENTS.length} department(s) ...`);

    await seedDepartments(prisma, DEPARTMENTS, idsByRor);

    log(`  writing ${POSITIONS.length} position(s) ...`);

    await seedPositions(prisma, POSITIONS);

    await deactivateMissing(prisma, syncedAt);

    const counts = {
      institutions: await prisma.institutions.count(),
      aliases: await prisma.institution_aliases.count(),
      departments: await prisma.departments.count(),
      positions: await prisma.positions.count(),
      inactive: await prisma.institutions.count({ where: { is_active: false } }),
    };

    log('');
    log('Online reference seed complete.');
    log(`  release       ${release.version ?? release.id}`);
    log(`  institutions  ${counts.institutions}`);
    log(`  aliases       ${counts.aliases}`);
    log(`  departments   ${counts.departments}`);
    log(`  positions     ${counts.positions}`);
    log(`  deactivated   ${counts.inactive}`);
  } finally {
    await prisma.$disconnect();
  }
}

/**
 * Deactivates the institutions the registry no longer lists.
 *
 * The rows are kept, because a work history may point at one of them and
 * the history must not lose its institution. They are only taken out of
 * the dropdown.
 *
 * The rows are found by their sync timestamp rather than by the absence
 * from a list: the list of a hundred and forty-eight thousand identifiers
 * is more parameters than PostgreSQL accepts in one statement, and the
 * timestamp says the same thing more cheaply. A row the run did not
 * write is one the registry no longer lists.
 *
 * The institutions of the offline seed are not in the registry read, so
 * they would be deactivated by a run of the online seed. That is correct:
 * the online seed mirrors the whole registry, and an institution that the
 * registry does not list is not one the platform should offer.
 */
async function deactivateMissing(prisma, syncedAt) {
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

  if (result.count > 0) {
    log(`  deactivated ${result.count} institution(s) the registry no longer lists`);
  }
}

try {
  await main();
} catch (error) {
  if (error?.name === 'SeedError') {
    process.stderr.write(`\n${error.message}\n`);
    process.exit(1);
  }

  throw error;
}
