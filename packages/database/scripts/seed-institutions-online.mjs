// The online reference seed.
//
// Run with: pnpm db:seed:institutions:online
//
// The seed reads the ROR data release from Zenodo and writes the whole
// registry into the database: every active institution of the world, with
// its aliases and its flat search text. The departments and the positions
// are written as well, from the curated lists.
//
// ## Not part of the setup
//
// This seed is not part of `pnpm db:setup` and not part of `pnpm
// db:reset`. Those use the offline seed, which reads the committed
// snapshot of Vietnam and needs no network.
//
// This one is the seed the cron job will run. It refreshes the registry
// in the deployment database, so that the dropdown of a work history
// offers the institutions of the world and not only the ones of Vietnam.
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
  deactivateMissing,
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

    const deactivated = await deactivateMissing(prisma, syncedAt);

    if (deactivated > 0) {
      log(`  deactivated ${deactivated} institution(s) the registry no longer lists`);
    }

    const counts = {
      institutions: await prisma.institutions.count(),
      active: await prisma.institutions.count({ where: { is_active: true } }),
      aliases: await prisma.institution_aliases.count(),
      departments: await prisma.departments.count(),
      positions: await prisma.positions.count(),
    };

    log('');
    log('Online reference seed complete.');
    log(`  release       ${release.version ?? release.id}`);
    log(`  institutions  ${counts.institutions}`);
    log(`  active        ${counts.active}`);
    log(`  aliases       ${counts.aliases}`);
    log(`  departments   ${counts.departments}`);
    log(`  positions     ${counts.positions}`);
  } finally {
    await prisma.$disconnect();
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
