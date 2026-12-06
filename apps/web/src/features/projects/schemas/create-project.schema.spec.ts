import { describe, expect, it } from 'vitest';
import {
  createProjectInfoSchema,
  createProjectMemberSchema,
} from './create-project.schema';

const valid = {
  title: 'Federated learning for clinical imaging',
  code: 'PRJ-001',
  projectType: 'UNIVERSITY_GRANT',
  groupId: '',
  directionId: '',
  fundingSource: '',
  budgetAmount: '',
  startDate: '',
  endDate: '',
};

describe('the project information schema', () => {
  it('accepts a standalone project with nothing but a title and a kind', () => {
    const parsed = createProjectInfoSchema.parse({
      ...valid,
      title: '  A project  ',
    });

    expect(parsed.title).toBe('A project');
    expect(parsed.groupId).toBe('');
    expect(parsed.directionId).toBe('');
  });

  it('refuses a project with no title', () => {
    const result = createProjectInfoSchema.safeParse({ ...valid, title: '  ' });

    expect(result.success).toBe(false);
  });

  it('refuses a project with no kind', () => {
    // The kind is a choice the creator makes, not a default the form
    // guesses, so an empty kind fails the way the API fails it.
    const result = createProjectInfoSchema.safeParse({
      ...valid,
      projectType: '',
    });

    expect(result.success).toBe(false);
  });

  it('refuses a kind the API does not know', () => {
    const result = createProjectInfoSchema.safeParse({
      ...valid,
      projectType: 'INDUSTRIAL_GIG',
    });

    expect(result.success).toBe(false);
  });

  it('refuses a title the API would refuse', () => {
    const result = createProjectInfoSchema.safeParse({
      ...valid,
      title: 'x'.repeat(501),
    });

    expect(result.success).toBe(false);
  });

  it('refuses a group or a direction that is not a uuid', () => {
    expect(
      createProjectInfoSchema.safeParse({ ...valid, groupId: 'nope' }).success,
    ).toBe(false);
    expect(
      createProjectInfoSchema.safeParse({ ...valid, directionId: 'nope' })
        .success,
    ).toBe(false);
  });

  it('refuses a negative budget and accepts an empty one', () => {
    expect(
      createProjectInfoSchema.safeParse({ ...valid, budgetAmount: '-1' })
        .success,
    ).toBe(false);
    expect(
      createProjectInfoSchema.safeParse({ ...valid, budgetAmount: '' }).success,
    ).toBe(true);
  });

  it('refuses a project that ends before it starts', () => {
    const result = createProjectInfoSchema.safeParse({
      ...valid,
      startDate: '2026-06-01',
      endDate: '2026-01-01',
    });

    expect(result.success).toBe(false);
  });
});

describe('the project member schema', () => {
  it('accepts a member with a uuid and a known role', () => {
    const parsed = createProjectMemberSchema.parse({
      userId: '22222222-2222-4222-8222-222222222222',
      role: 'CO_PI',
    });

    expect(parsed.role).toBe('CO_PI');
  });

  it('refuses a member whose id is not a uuid', () => {
    const result = createProjectMemberSchema.safeParse({
      userId: '2222',
      role: 'CO_PI',
    });

    expect(result.success).toBe(false);
  });

  it('refuses a role the project does not know', () => {
    const result = createProjectMemberSchema.safeParse({
      userId: '22222222-2222-4222-8222-222222222222',
      role: 'LEAD',
    });

    expect(result.success).toBe(false);
  });
});
