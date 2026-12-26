import { describe, expect, it, vi } from 'vitest';
import { GatewayFailure, type AssistantModel } from './assistant-provider.js';
import { unsupportedClaims } from './assistant-verification.js';

const claims = [{ text: 'Recall was 81%.', evidence: [] }];
type Verify = NonNullable<AssistantModel['verify']>;
const run = (verify: Verify, signal = new AbortController().signal) =>
  unsupportedClaims(
    { name: 'test', stream: vi.fn(), verify },
    claims,
    signal,
    'What was the recall?',
    vi.fn(),
  );
const accepted = { verdicts: ['supported' as const] };

describe('unsupportedClaims', () => {
  it.each(['unavailable', 'invalid'] as const)(
    'checks again once after a failed check: %s',
    async (reason) => {
      const verify = vi
        .fn<Verify>()
        .mockRejectedValueOnce(new GatewayFailure(reason))
        .mockResolvedValue(accepted);
      await expect(run(verify)).resolves.toEqual([]);
      expect(verify).toHaveBeenCalledTimes(2);
    },
  );

  it('never accepts a claim when the check keeps failing', async () => {
    const verify = vi
      .fn<Verify>()
      .mockRejectedValue(new GatewayFailure('unavailable'));
    await expect(run(verify)).rejects.toThrow('unavailable');
    expect(verify).toHaveBeenCalledTimes(2);
  });

  it.each(['quota', 'busy'] as const)(
    'does not add load when the provider is limited: %s',
    async (reason) => {
      const verify = vi
        .fn<Verify>()
        .mockRejectedValue(new GatewayFailure(reason));
      await expect(run(verify)).rejects.toThrow(reason);
      expect(verify).toHaveBeenCalledTimes(1);
    },
  );

  it('stops when the turn is cancelled', async () => {
    const abort = new AbortController();
    const verify = vi.fn<Verify>().mockImplementation(async () => {
      abort.abort();
      throw new GatewayFailure('unavailable');
    });
    await expect(run(verify, abort.signal)).rejects.toThrow();
    expect(verify).toHaveBeenCalledTimes(1);
  });
});
