import { describe, expect, it } from 'vitest';
import {
  affiliationDefaults,
  affiliationFormSchema,
  prefilledAffiliationFormSchema,
  toMonth,
  toYear,
} from './affiliation-form.schema';

describe('the affiliation form rules', () => {
  it('reads an empty year or month as an unknown one', () => {
    // An empty end year is what "still there" means, and the server
    // reads a null end year that way.
    expect(toYear('')).toBeNull();
    expect(toYear('   ')).toBeNull();
    expect(toYear('2020')).toBe(2020);

    expect(toMonth('')).toBeNull();
    expect(toMonth('9')).toBe(9);
  });

  it('refuses a month that is not a month', () => {
    expect(toMonth('0')).toBeNull();
    expect(toMonth('13')).toBeNull();
    expect(toMonth('abc')).toBeNull();
  });

  it('requires an institution on a stint the researcher adds', () => {
    // A stint the researcher adds has no institution to fall back on:
    // the platform does not guess one.
    const result = affiliationFormSchema.safeParse({
      ...affiliationDefaults(),
      institutionRefId: null,
    });

    expect(result.success).toBe(false);
    expect(
      result.success ? [] : result.error.issues.map((issue) => issue.message),
    ).toContain('affiliation_institution_required');
  });

  it('accepts a stint the researcher adds with an institution', () => {
    const result = affiliationFormSchema.safeParse({
      ...affiliationDefaults(),
      institutionRefId: '11111111-1111-4111-8111-111111111111',
      name: 'FPT University',
      yearStart: '2020',
    });

    expect(result.success).toBe(true);
  });

  it('accepts a prefilled stint without a picked institution', () => {
    // The institution the platform prefilled is OpenAlex's, and the
    // researcher is correcting it rather than picking one.
    const result = prefilledAffiliationFormSchema.safeParse({
      ...affiliationDefaults(),
      institutionId: 'I109689652',
      name: 'FPT University',
      yearStart: '2020',
    });

    expect(result.success).toBe(true);
  });

  it('refuses a prefilled stint with no institution at all', () => {
    // A stint the researcher added by hand has no OpenAlex id, so it
    // needs one picked before it can be stored.
    const result = prefilledAffiliationFormSchema.safeParse({
      ...affiliationDefaults(),
      institutionId: null,
      name: null,
    });

    expect(result.success).toBe(false);
  });

  it('refuses a stint that ends before it starts', () => {
    const result = affiliationFormSchema.safeParse({
      ...affiliationDefaults(),
      institutionRefId: '11111111-1111-4111-8111-111111111111',
      name: 'FPT University',
      yearStart: '2026',
      yearEnd: '2020',
    });

    expect(result.success).toBe(false);
    expect(
      result.success ? [] : result.error.issues.map((issue) => issue.message),
    ).toContain('affiliation_end_before_start');
  });

  it('refuses a current stint that has an end', () => {
    const result = affiliationFormSchema.safeParse({
      ...affiliationDefaults(),
      institutionRefId: '11111111-1111-4111-8111-111111111111',
      name: 'FPT University',
      yearStart: '2020',
      yearEnd: '2026',
      isCurrent: true,
    });

    expect(result.success).toBe(false);
    expect(
      result.success ? [] : result.error.issues.map((issue) => issue.message),
    ).toContain('affiliation_current_needs_end');
  });

  it('starts a form from a stored stint, with the months as text', () => {
    // An input holds text, so the months and the years are spelled
    // out rather than carried as numbers.
    expect(
      affiliationDefaults({
        institutionId: 'I109689652',
        name: 'FPT University',
        startMonth: 9,
        yearStart: 2020,
        endMonth: null,
        yearEnd: null,
        isCurrent: true,
      }),
    ).toEqual({
      institutionId: 'I109689652',
      name: 'FPT University',
      institutionRefId: null,
      institutionRor: null,
      departmentId: null,
      departmentName: null,
      positionId: null,
      positionName: null,
      startMonth: '9',
      yearStart: '2020',
      endMonth: '',
      yearEnd: '',
      isCurrent: true,
      description: '',
    });
  });
});
