import {
  Injectable,
  ForbiddenException,
  ConflictException,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { generateText, jsonSchema, tool, type LanguageModel } from 'ai';
import { PrismaService } from '@researchos/database';
import {
  AssistantProvider,
  GatewayFailure,
  classify,
} from './assistant-provider.js';
import {
  checkReservation,
  SystemLimitException,
} from './assistant-reservations.js';
import { researchLimits } from './research.dto.js';

export interface ResearchModel {
  call(
    name: string,
    instructions: string,
    payload: unknown,
    schema: Record<string, unknown>,
    signal: AbortSignal,
    maxTokens?: number,
  ): Promise<unknown>;
}

type Usage = { inputTokens?: number; outputTokens?: number };
// A stage may include a separate evidence check. Never allow the provider to
// execute actions, retry, or choose the next tool on its own.
export function researchGateway(
  model: LanguageModel,
  budget: number,
  authorize: () => Promise<void>,
  usage: (u: Usage) => void,
): ResearchModel {
  return {
    async call(name, instructions, payload, schema, signal, maxTokens = 2048) {
      if (budget-- <= 0) throw new GatewayFailure('invalid');
      signal.throwIfAborted();
      await authorize();
      signal.throwIfAborted();
      try {
        const result = await generateText({
          model,
          system: instructions,
          prompt: JSON.stringify(payload),
          tools: {
            [name]: tool({
              description: 'Return the requested structured result.',
              strict: true,
              inputSchema: jsonSchema(schema),
            }),
          },
          toolChoice: 'required',
          maxRetries: 0,
          abortSignal: signal,
          maxOutputTokens: Math.min(maxTokens, 4096),
          providerOptions: {
            openai: { store: false, parallelToolCalls: false },
          },
        }).catch((error: unknown) => {
          // A caller can recover with partial evidence. A failed call still
          // makes the total unknown even if a different call succeeded.
          usage({});
          throw error;
        });
        usage(result.totalUsage);
        const [call] = result.toolCalls;
        if (
          !call ||
          call.invalid ||
          call.toolName !== name ||
          result.toolCalls.length !== 1 ||
          result.finishReason === 'length'
        )
          throw new GatewayFailure('invalid');
        return call.input;
      } catch (error) {
        signal.throwIfAborted();
        throw classify(error);
      }
    },
  };
}

@Injectable()
export class ResearchMeter {
  constructor(
    private readonly db: PrismaService,
    private readonly provider: AssistantProvider,
  ) {}
  private readonly logger = new Logger(ResearchMeter.name);

  private async reserve(actor: string, requestId: string, pdf: boolean) {
    const { allowed, monthlyLimit, systemLimit } = this.provider.policy(actor);
    if (!allowed) throw new ForbiddenException();
    const { model, name } = this.provider.researchModel(pdf);
    const id = await this.db.$transaction(async (tx) => {
      await checkReservation(tx, actor, monthlyLimit, systemLimit);
      const [row] = await tx.assistant_usage.createManyAndReturn({
        data: [{ owner_id: actor, request_id: requestId, model: name }],
        skipDuplicates: true,
        select: { id: true },
      });
      if (!row) throw new ConflictException();
      return row.id;
    });
    return { id, model };
  }

  async stage<T>(
    actor: string,
    requestId: string,
    pdf: boolean,
    authorize: () => Promise<void>,
    execute: (model: ResearchModel, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const started = performance.now();
    let input = 0,
      output = 0,
      unknown = false,
      calls = 0;
    let status = 'failed';
    try {
      const { id, model } = await this.reserve(actor, requestId, pdf);
      const gateway = researchGateway(model, pdf ? 2 : 3, authorize, (u) => {
        calls++;
        if (u.inputTokens === undefined || u.outputTokens === undefined)
          unknown = true;
        input += u.inputTokens ?? 0;
        output += u.outputTokens ?? 0;
      });
      const result = await execute(
        gateway,
        AbortSignal.timeout(researchLimits.stageMs),
      );
      // Never price a partly reported or interrupted stage as a complete one.
      if (calls && !unknown)
        await this.db.assistant_usage.update({
          where: { id },
          data: { input_tokens: input, output_tokens: output },
        });
      status = 'complete';
      return result;
    } catch (error) {
      if (error instanceof SystemLimitException) status = 'system_limit';
      else if (
        error instanceof HttpException &&
        error.getStatus() === HttpStatus.TOO_MANY_REQUESTS
      )
        status = 'monthly_limit';
      else if (error instanceof GatewayFailure) status = error.reason;
      throw error;
    } finally {
      const metered = status === 'complete' && calls > 0 && !unknown;
      this.logger.log({
        event: 'assistant.workspace.stage',
        status,
        durationMs: Math.round(performance.now() - started),
        pdf,
        inputTokens: metered ? input : null,
        outputTokens: metered ? output : null,
      });
    }
  }
}
