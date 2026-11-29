import { describe, expect, it } from 'vitest';
import { toOutputGroup } from './output-group';

describe('toOutputGroup', () => {
  it('carries the group onto the client model', () => {
    expect(
      toOutputGroup({ id: 'group-1', name: 'AI & Machine Learning Lab' }),
    ).toEqual({
      id: 'group-1',
      name: 'AI & Machine Learning Lab',
    });
  });

  it('leaves the group off a work that has none', () => {
    expect(toOutputGroup(undefined)).toBeUndefined();
    expect(toOutputGroup(null)).toBeUndefined();
  });

  it('drops a group that cannot be linked to or shown', () => {
    // A group without an id has no screen to link to, and a group
    // without a name has nothing to write.
    expect(toOutputGroup({ id: 'group-1' })).toBeUndefined();
    expect(toOutputGroup({ name: 'AI Lab' })).toBeUndefined();
    expect(toOutputGroup({ id: '  ', name: '  ' })).toBeUndefined();
  });

  it('trims the group name and id', () => {
    expect(toOutputGroup({ id: ' group-1 ', name: ' AI Lab ' })).toEqual({
      id: 'group-1',
      name: 'AI Lab',
    });
  });
});
