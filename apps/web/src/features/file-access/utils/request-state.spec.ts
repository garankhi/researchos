import { describe, expect, it } from 'vitest';
import { canRequest, requestState } from './request-state';

const file = (status: string | null) => ({
  id: 'file',
  fileName: 'paper.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 1,
  myRequest: status ? { id: 'request', status } : null,
});

describe('requestState', () => {
  it.each([
    [null, 'none', true],
    ['WITHDRAWN', 'none', true],
    ['CANCELLED', 'none', true],
    ['PENDING', 'pending', false],
    ['DECLINED', 'declined', true],
    ['APPROVED', 'revoked', true],
  ])('reads %s as %s', (status, state, requestable) => {
    expect(requestState(file(status))).toBe(state);
    expect(canRequest(file(status))).toBe(requestable);
  });
});
