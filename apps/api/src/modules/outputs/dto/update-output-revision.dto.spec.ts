import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { OUTPUT_TYPES } from '@researchos/database';
import { describe, expect, it } from 'vitest';
import { UpdateOutputRevisionDto } from './update-output-revision.dto.js';

/**
 * The pipe the application installs: the same options `main.ts` uses, so
 * the spec checks the behaviour the server actually has.
 */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  transformOptions: { enableImplicitConversion: true },
  errorFormat: 'grouped',
});

function transform(body: unknown): Promise<UpdateOutputRevisionDto> {
  return pipe.transform(body, {
    type: 'body',
    metatype: UpdateOutputRevisionDto,
  }) as Promise<UpdateOutputRevisionDto>;
}

/**
 * The output type a draft edit may carry.
 *
 * The column is a plain string, so the vocabulary is enforced here rather
 * than by the database. Every value of the vocabulary must be accepted —
 * including the manual-only kinds OpenAlex never produces — and anything
 * outside it must be refused.
 */
describe('the output type of a draft edit', () => {
  it.each(OUTPUT_TYPES)('accepts %s', async (outputType) => {
    await expect(transform({ outputType })).resolves.toMatchObject({
      outputType,
    });
  });

  it('normalises a value a person typed in lower case', async () => {
    await expect(transform({ outputType: 'dataset' })).resolves.toMatchObject({
      outputType: 'DATASET',
    });
    await expect(
      transform({ outputType: '  Dataset  ' }),
    ).resolves.toMatchObject({ outputType: 'DATASET' });
  });

  it.each(['SOMETHING_ELSE', 'PAPER', '', '   ', 'ARTICLE,DATASET'])(
    'rejects %j',
    async (outputType) => {
      await expect(transform({ outputType })).rejects.toBeInstanceOf(
        BadRequestException,
      );
    },
  );

  it('rejects a value that is not a type at all', async () => {
    await expect(transform({ outputType: 42 })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(transform({ outputType: null })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('reports the invalid type as a field error with a code', async () => {
    const error = await transform({ outputType: 'SOMETHING_ELSE' }).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({
      message: { outputType: ['output_type_invalid'] },
    });
  });

  it('leaves the type alone when the field is absent', async () => {
    await expect(transform({ title: 'A title' })).resolves.toMatchObject({
      title: 'A title',
    });
  });
});
