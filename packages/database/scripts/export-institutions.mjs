// Writes the ROR institutions to a snapshot file, so that the setup of a
// new machine does not depend on the registry.
//
// Run with: pnpm db:institutions:export
// Run with: pnpm db:institutions:export -- --country VN
//
// The snapshot of the whole registry is about fifty megabytes, which is
// too much to keep in the repository and too much to read on every setup.
// The snapshot that is committed is the one of Vietnam: it is small, it
// covers what the developers of the platform need, and the whole registry
// is one command away for anyone who needs it.
//
// So there are two snapshots:
//
//   scripts/data/ror-institutions.json          the whole registry, written
//                                               on request, not committed
//   scripts/data/ror-institutions-vn.json       Vietnam, committed
//
// The offline seed reads the Vietnam one by default. It reads the whole
// registry when it is present, so a machine that has it gets the full
// dropdown without any extra command.
//
// The file is written in a stable order, so that refreshing it produces a
// small diff instead of rewriting the whole file.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fetchRorRecords,
  normalizeInstitution,
  recordIsActive,
  SNAPSHOT_VERSION,
  writeInstitutionSnapshot,
} from './ror.mjs';
import { fail, log } from './openalex.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The directory the snapshots live in.
 */
const DATA_DIR = resolve(packageRoot, 'scripts', 'data');

/**
 * The country the committed snapshot holds.
 *
 * Vietnam is the country the platform is built around, and the one a
 * developer needs offline.
 */
const COMMITTED_COUNTRY = 'VN';

/**
 * The country to export, read from the command line.
 *
 * The word `all` exports the whole registry.
 */
function readCountry(argv) {
  const index = argv.indexOf('--country');

  if (index === -1) {
    return COMMITTED_COUNTRY;
  }

  const value = argv[index + 1];

  if (!value) {
    fail('The --country flag needs a value.');
  }

  return value.toLowerCase() === 'all' ? null : value.toUpperCase();
}

async function main() {
  const country = readCountry(process.argv.slice(2));

  log('Exporting the ROR institutions ...');
  log(`  country ${country ?? 'all'}`);
  log('');

  const { records, release } = await fetchRorRecords();

  const institutions = [];

  for (const record of records) {
    if (!recordIsActive(record)) {
      continue;
    }

    const normalized = normalizeInstitution(record);

    if (country && normalized.country_code !== country) {
      continue;
    }

    institutions.push(normalized);
  }

  institutions.sort((a, b) => a.ror.localeCompare(b.ror));

  log('');
  log(`  institutions       ${institutions.length}`);
  log(`  with a Vietnamese name ${institutions.filter((i) => i.name_vi).length}`);
  log(`  with aliases          ${institutions.filter((i) => i.aliases.length > 0).length}`);

  const snapshot = {
    version: SNAPSHOT_VERSION,
    source: 'ROR',
    release: {
      id: release.id,
      version: release.version,
      published: release.published,
    },
    country: country ?? null,
    counts: {
      institutions: institutions.length,
    },
    institutions,
  };

  // The file the seed reads: the whole registry by default, and the
  // country snapshot when a country is asked for.
  const path = country
    ? resolve(DATA_DIR, `ror-institutions-${country.toLowerCase()}.json`)
    : resolve(DATA_DIR, 'ror-institutions.json');

  writeInstitutionSnapshot(path, snapshot);

  log('');
  log('Export complete.');
  log(`  ${path}`);
  log('');

  if (country) {
    log('The file is the committed snapshot. Refresh it with:');
    log(`  pnpm db:institutions:export -- --country ${country}`);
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
