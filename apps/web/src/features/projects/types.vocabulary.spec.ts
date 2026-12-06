import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PROJECT_HEALTHS,
  PROJECT_MEMBER_ROLES,
  PROJECT_MEMBERSHIP_ROLES,
  PROJECT_STAGES,
  PROJECT_STATUSES,
  PROJECT_TYPES,
} from './types';

/**
 * The project's vocabulary must line up with the message catalog.
 *
 * The board renders a stage name by looking the raw value up under
 * `projects.stages`, and the project form renders a project type under
 * `projects.types`. A value the catalog does not carry renders the raw
 * path — `projects.stages.ARCHIVE` — rather than a name, and the failure
 * is invisible to the typechecker: `next-intl` in this repo is not typed
 * against the catalog, so a missing key is a runtime surprise rather than
 * a build error.
 *
 * The lists themselves come from the generated client, so they cannot
 * drift away from the API — but the *catalog* is written by hand, and it
 * is the half that drifts. The API adds a project type; the generated
 * enum gains it immediately, and the catalog does not, and every option
 * for it renders as a raw path.
 *
 * So the check lives in a test. The generated vocabulary and the catalog
 * are written in two places, and this is what proves they still agree.
 */
const MESSAGES = resolve(import.meta.dirname, '..', '..', 'messages');

type Catalog = {
  projects?: {
    types?: Record<string, string>;
    statuses?: Record<string, string>;
    stages?: Record<string, string>;
    health?: Record<string, string>;
    roles?: Record<string, string>;
  };
};

function readCatalog(locale: 'en' | 'vi'): Catalog {
  const path = resolve(MESSAGES, `${locale}.json`);
  return JSON.parse(readFileSync(path, 'utf8')) as Catalog;
}

const LOCALES = ['en', 'vi'] as const;

/**
 * The catalog key each list is rendered under.
 *
 * The names differ from the constants' names because the catalog is
 * grouped by what it describes, not by which feature reads it.
 *
 * The member roles and the membership roles share one catalog namespace:
 * a member row shows both — what the person *does* in the project and
 * what they may *do* — and both are rendered under `projects.roles`.
 */
const CATALOGS = [
  { label: 'project types', values: PROJECT_TYPES, key: 'types' },
  { label: 'project statuses', values: PROJECT_STATUSES, key: 'statuses' },
  { label: 'milestone stages', values: PROJECT_STAGES, key: 'stages' },
  { label: 'milestone healths', values: PROJECT_HEALTHS, key: 'health' },
  {
    label: 'member roles',
    values: [...PROJECT_MEMBER_ROLES, ...PROJECT_MEMBERSHIP_ROLES],
    key: 'roles',
  },
] as const;

describe('the project vocabulary', () => {
  it.each(LOCALES)(
    'carries a name for every value the platform knows (%s)',
    (locale) => {
      const projects = readCatalog(locale).projects ?? {};

      for (const { label, values, key } of CATALOGS) {
        const catalog = projects[key] ?? {};

        for (const value of values) {
          expect(
            catalog[value],
            `${locale}.projects.${key}.${value}`,
          ).toBeDefined();
        }

        // The label is what tells a failing expectation which list drifted.
        expect(values.length, `${label} is empty`).toBeGreaterThan(0);
      }
    },
  );

  it.each(LOCALES)(
    'carries no value the platform does not know (%s)',
    (locale) => {
      const projects = readCatalog(locale).projects ?? {};

      for (const { label, values, key } of CATALOGS) {
        const catalog = projects[key] ?? {};
        const known = values as readonly string[];

        for (const name of Object.keys(catalog)) {
          expect(
            known.includes(name),
            `${locale}.projects.${key}.${name} is not a platform value (${label})`,
          ).toBe(true);
        }
      }
    },
  );

  it.each(LOCALES)('has the same keys in every locale (%s)', (locale) => {
    const projects = readCatalog(locale).projects ?? {};

    for (const { values, key } of CATALOGS) {
      const names = Object.keys(projects[key] ?? {}).sort();
      expect(names, `projects.${key}`).toEqual([...values].sort());
    }
  });
});
