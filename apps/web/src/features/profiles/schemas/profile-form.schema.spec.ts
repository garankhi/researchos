import { describe, expect, it } from 'vitest';
import { profileFormSchema } from './profile-form.schema';

describe('profileFormSchema', () => {
  it('validates a complete valid profile', () => {
    const input = {
      fullName: 'Jane Doe',
      departmentUnit: 'Computer Science',
      academicRank: 'ASSOC_PROF',
      academicDegree: 'PHD',
      majorIds: ['b0000000-0000-4000-8000-000000000001'],
      bio: 'Researching machine learning and privacy.',
      availabilityStatus: 'OPEN_FOR_COLLABORATION',
      googleScholarUrl: 'https://scholar.google.com/citations?user=123',
      scopusAuthorId: '57190000000',
    };

    const parsed = profileFormSchema.parse(input);
    expect(parsed).toEqual(input);
  });

  it('transforms empty strings into null for optional fields', () => {
    const input = {
      fullName: '  Jane Doe  ',
      departmentUnit: '  CS Dept  ',
      academicRank: 'NONE',
      academicDegree: 'NONE',
      majorIds: [],
      bio: '   ',
      availabilityStatus: 'NOT_AVAILABLE',
      googleScholarUrl: '',
      scopusAuthorId: '   ',
    };

    const parsed = profileFormSchema.parse(input);
    expect(parsed).toEqual({
      fullName: 'Jane Doe',
      departmentUnit: 'CS Dept',
      academicRank: 'NONE',
      academicDegree: 'NONE',
      majorIds: [],
      bio: null,
      availabilityStatus: 'NOT_AVAILABLE',
      googleScholarUrl: null,
      scopusAuthorId: null,
    });
  });

  it('rejects a rank the platform does not know', () => {
    const input = {
      fullName: 'Jane Doe',
      departmentUnit: 'CS',
      academicRank: 'PROFESSOR',
      academicDegree: 'NONE',
      majorIds: [],
      availabilityStatus: 'OPEN_FOR_COLLABORATION',
    };

    const result = profileFormSchema.safeParse(input);
    expect(result.success).toBe(false);
  });

  it('rejects a degree the platform does not know', () => {
    const input = {
      fullName: 'Jane Doe',
      departmentUnit: 'CS',
      academicRank: 'NONE',
      academicDegree: 'PHD.D',
      majorIds: [],
      availabilityStatus: 'OPEN_FOR_COLLABORATION',
    };

    const result = profileFormSchema.safeParse(input);
    expect(result.success).toBe(false);
  });

  it('rejects a major that is not a uuid', () => {
    const input = {
      fullName: 'Jane Doe',
      departmentUnit: 'CS',
      academicRank: 'NONE',
      academicDegree: 'NONE',
      majorIds: ['not-a-uuid'],
      availabilityStatus: 'OPEN_FOR_COLLABORATION',
    };

    const result = profileFormSchema.safeParse(input);
    expect(result.success).toBe(false);
  });

  it('rejects invalid google scholar URL', () => {
    const input = {
      fullName: 'Jane Doe',
      departmentUnit: 'CS',
      academicRank: 'NONE',
      academicDegree: 'NONE',
      majorIds: [],
      availabilityStatus: 'OPEN_FOR_COLLABORATION',
      googleScholarUrl: 'not-a-valid-url',
    };

    const result = profileFormSchema.safeParse(input);
    expect(result.success).toBe(false);
  });

  it('rejects blank fullName or departmentUnit', () => {
    const input = {
      fullName: '   ',
      departmentUnit: '',
      academicRank: 'NONE',
      academicDegree: 'NONE',
      majorIds: [],
      availabilityStatus: 'OPEN_FOR_COLLABORATION',
    };

    const result = profileFormSchema.safeParse(input);
    expect(result.success).toBe(false);
  });
});
