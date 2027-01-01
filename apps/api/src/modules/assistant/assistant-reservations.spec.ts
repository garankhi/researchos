import { Logger } from '@nestjs/common';
import type { PrismaService } from '@researchos/database';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssistantProvider, GatewayFailure } from './assistant-provider.js';
import { ResearchMeter, type ResearchModel } from './research-model.js';
import { SystemLimitException } from './assistant-reservations.js';

const generate = vi.hoisted(() => vi.fn());
vi.mock('ai', async (load) => ({
  ...(await load<typeof import('ai')>()),
  generateText: generate,
}));

const sample = {
  totalUsage: { inputTokens: 10, outputTokens: 4 },
  toolCalls: [{ toolName: 'lookup', input: {} }],
};
const request = (model: ResearchModel, signal: AbortSignal) =>
  model.call(
    'lookup',
    'Private instruction',
    { text: 'Sensitive query' },
    {},
    signal,
  );

function setup(systemLimit?: number) {
  const usage = {
    createManyAndReturn: vi.fn().mockResolvedValue([{ id: 'reservation' }]),
    update: vi.fn(),
  };
  const tx = { assistant_usage: usage, $queryRaw: vi.fn() };
  const db = {
    ...tx,
    $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx),
  };
  const provider = {
    policy: () => ({ allowed: true, systemLimit }),
    researchModel: () => ({ name: 'internal-model', model: {} }),
  };
  const meter = new ResearchMeter(
    db as unknown as PrismaService,
    provider as unknown as AssistantProvider,
  );
  const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
  const stage = (run: typeof request) =>
    meter.stage('private-owner', 'private-request', true, async () => {}, run);
  return { log, stage, usage };
}

describe('Workspace reservation and aggregate telemetry', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    generate.mockReset();
  });

  it('blocks a zero ceiling before spending or recording a turn', async () => {
    const { log, stage, usage } = setup(0);
    await expect(stage(request)).rejects.toBeInstanceOf(SystemLimitException);
    expect(usage.createManyAndReturn).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'system_limit' }),
    );
  });

  it('combines calls into one reservation and logs only aggregate fields', async () => {
    const { log, stage, usage } = setup();
    generate.mockResolvedValue(sample);
    await stage(async (model, signal) => {
      await request(model, signal);
      return request(model, signal);
    });
    expect(usage.createManyAndReturn).toHaveBeenCalledTimes(1);
    expect(usage.update).toHaveBeenCalledWith({
      where: { id: 'reservation' },
      data: { input_tokens: 20, output_tokens: 8 },
    });
    expect(log.mock.calls).toEqual([
      [
        {
          event: 'assistant.workspace.stage',
          status: 'complete',
          pdf: true,
          durationMs: expect.any(Number),
          inputTokens: 20,
          outputTokens: 8,
        },
      ],
    ]);
  });

  it.each(['quota', 'recovered', 'missing'])(
    'keeps unknown usage when stage accounting is incomplete (%s)',
    async (failure) => {
      const { log, stage, usage } = setup();
      generate.mockResolvedValueOnce(sample);
      if (failure === 'missing')
        generate.mockResolvedValueOnce({
          ...sample,
          totalUsage: { outputTokens: 2 },
        });
      else generate.mockRejectedValueOnce(new GatewayFailure('quota'));
      const result = stage(async (model, signal) => {
        await request(model, signal);
        const next = request(model, signal);
        return failure === 'recovered' ? next.catch(() => ({})) : next;
      });
      if (failure === 'quota')
        await expect(result).rejects.toBeInstanceOf(GatewayFailure);
      else await expect(result).resolves.toEqual({});
      expect(usage.update).not.toHaveBeenCalled();
      expect(log.mock.calls).toEqual([
        [
          {
            event: 'assistant.workspace.stage',
            status: failure === 'quota' ? 'quota' : 'complete',
            pdf: true,
            durationMs: expect.any(Number),
            inputTokens: null,
            outputTokens: null,
          },
        ],
      ]);
    },
  );
});
