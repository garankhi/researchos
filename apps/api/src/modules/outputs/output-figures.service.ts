import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import {
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { OutputType, Prisma, PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import {
  StorageObjectNotFoundError,
  type StorageAdapter,
} from '@researchos/storage';
import type { Response } from 'express';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import { ObjectStorageService } from '../storage/object-storage.service.js';
import {
  readFigureUploadIntent,
  signUploadIntent,
  type FigureUploadIntent,
} from '../storage/upload-token.js';
import {
  verifyUploadedS3Object,
  withStorageAdapter,
} from '../storage/verify-stored-object.js';
import type {
  CreateFigureUploadDto,
  FigureUploadResponseDto,
  OutputFigureResponseDto,
} from './dto/output-figure.dto.js';
import {
  figureInclude,
  figureMimeType,
  maxOutputFigures,
  toFigureResponse,
} from './output-figures.js';

const confirmationTtlMs = 15 * 60_000;
const webpHeaderLength = 12;

/**
 * The figures an author uploads for a published article.
 *
 * The bytes travel from the browser to the bucket, never through the API.
 * Reads go through the API, because whoever may view the work may view its
 * figures, and a presigned URL cannot carry that decision.
 */
@Injectable()
export class OutputFiguresService {
  private readonly logger = new Logger(OutputFiguresService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorageService,
  ) {}

  async prepareUpload(
    userId: string,
    outputId: string,
    input: CreateFigureUploadDto,
  ): Promise<FigureUploadResponseDto> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockOwnedOutput(tx, outputId, userId, true);
      await this.assertRoomForFigure(tx, outputId);
    });

    const key = `outputs/${outputId}/figures/${randomUUID()}`;
    const intent: FigureUploadIntent = {
      kind: 'figure',
      userId,
      outputId,
      image: {
        key: `${key}.webp`,
        sizeBytes: input.image.sizeBytes,
        sha256: input.image.sha256.toLowerCase(),
      },
      thumbnail: {
        key: `${key}-thumbnail.webp`,
        sizeBytes: input.thumbnail.sizeBytes,
        sha256: input.thumbnail.sha256.toLowerCase(),
      },
      width: input.width,
      height: input.height,
      expiresAt: Date.now() + confirmationTtlMs,
    };
    const uploadToken = signUploadIntent(intent);
    const [image, thumbnail] = await this.withStorage((storage) =>
      Promise.all(
        [intent.image, intent.thumbnail].map((object) =>
          storage.createUploadUrl({ ...object, contentType: figureMimeType }),
        ),
      ),
    );
    return {
      image: { uploadUrl: image.url, headers: image.headers },
      thumbnail: { uploadUrl: thumbnail.url, headers: thumbnail.headers },
      uploadToken,
    };
  }

  /** Repeating a confirmation returns the same figure. */
  async confirmUpload(
    userId: string,
    outputId: string,
    uploadToken: string,
  ): Promise<OutputFigureResponseDto> {
    const intent = readFigureUploadIntent(uploadToken);
    if (intent.userId !== userId || intent.outputId !== outputId) {
      throw new CodedHttpException(
        domainErrorCodes.storage.uploadIntentInvalid,
        HttpStatus.FORBIDDEN,
      );
    }
    if (intent.expiresAt <= Date.now()) {
      throw new CodedHttpException(
        domainErrorCodes.storage.uploadIntentInvalid,
        HttpStatus.BAD_REQUEST,
      );
    }

    const objects = [intent.image, intent.thumbnail];
    for (const object of objects) {
      await verifyUploadedS3Object(this.storage.adapter, this.logger, {
        ...object,
        mimeType: figureMimeType,
      });
    }
    const areImages = await Promise.all(
      objects.map((object) => this.isWebp(object.key)),
    );
    if (areImages.includes(false)) {
      await this.deleteObjects(objects.map((object) => object.key));
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputFigureInvalidImage,
        HttpStatus.BAD_REQUEST,
      );
    }

    const figure = await this.prisma.$transaction(async (tx) => {
      // The lock makes the count below exact: two uploads that finish
      // together cannot both take the last place.
      await this.lockOwnedOutput(tx, outputId, userId, true);
      const existing = await tx.output_figures.findUnique({
        where: { storage_key: intent.image.key },
        include: figureInclude,
      });
      if (existing) return existing;
      await this.assertRoomForFigure(tx, outputId);
      return tx.output_figures.create({
        data: {
          output_id: outputId,
          uploaded_by: userId,
          storage_key: intent.image.key,
          thumbnail_storage_key: intent.thumbnail.key,
          size_bytes: intent.image.sizeBytes,
          width: intent.width,
          height: intent.height,
        },
        include: figureInclude,
      });
    });
    return toFigureResponse(figure);
  }

  async updateCaption(
    userId: string,
    outputId: string,
    figureId: string,
    caption: string | null,
  ): Promise<OutputFigureResponseDto> {
    const figure = await this.prisma.$transaction(async (tx) => {
      await this.lockOwnedOutput(tx, outputId, userId);
      await this.assertFigureExists(tx, outputId, figureId);
      return tx.output_figures.update({
        where: { id: figureId },
        data: { caption: caption || null },
        include: figureInclude,
      });
    });
    return toFigureResponse(figure);
  }

  /**
   * The row goes first, so a failed object delete leaves an unreachable
   * object rather than a figure that cannot be shown.
   */
  async remove(
    userId: string,
    outputId: string,
    figureId: string,
  ): Promise<void> {
    const figure = await this.prisma.$transaction(async (tx) => {
      await this.lockOwnedOutput(tx, outputId, userId);
      await this.assertFigureExists(tx, outputId, figureId);
      return tx.output_figures.delete({ where: { id: figureId } });
    });
    await this.deleteObjects([
      figure.storage_key,
      figure.thumbnail_storage_key,
    ]);
  }

  async streamImage(
    userId: string,
    outputId: string,
    figureId: string,
    variant: 'full' | 'thumbnail',
    response: Response,
  ): Promise<void> {
    const [figure] = await this.prisma.$queryRaw<
      {
        storage_key: string;
        thumbnail_storage_key: string;
        allowed: boolean;
      }[]
    >`
      SELECT storage_key, thumbnail_storage_key,
             can_view_output(${userId}::uuid, output_id) AS allowed
      FROM output_figures
      WHERE id = ${figureId}::uuid AND output_id = ${outputId}::uuid
    `;
    // A reader who may not view the work learns nothing about its figures.
    if (!figure?.allowed) throw this.figureNotFound();

    const key =
      variant === 'thumbnail'
        ? figure.thumbnail_storage_key
        : figure.storage_key;
    try {
      const source = await this.storage.adapter.getObject(key);
      response.set({
        'Content-Type': figureMimeType,
        'Content-Disposition': 'inline',
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      });
      await pipeline(source, response);
    } catch (error) {
      // The reader closed the page, or the stream broke half way. The
      // status line is already sent, so there is nothing left to answer.
      if (response.headersSent || response.destroyed) {
        response.destroy();
        return;
      }
      if (error instanceof StorageObjectNotFoundError) {
        throw this.figureNotFound();
      }
      this.logger.warn(
        `Could not stream figure object: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
      throw new ServiceUnavailableException();
    }
  }

  /**
   * Locks the work and checks that the caller owns it.
   *
   * An upload also needs a published article. Editing or removing a figure
   * does not: an author must be able to take an image down at any time.
   */
  private async lockOwnedOutput(
    tx: Prisma.TransactionClient,
    outputId: string,
    userId: string,
    requirePublishedArticle = false,
  ): Promise<void> {
    const [output] = await tx.$queryRaw<
      { can_manage: boolean; published_article: boolean }[]
    >`
      SELECT can_manage_output(${userId}::uuid, o.id) AS can_manage,
             o.sharing_status = 'SHARED' AND EXISTS (
               SELECT 1 FROM output_revisions r
               WHERE r.id = o.current_release_id
                 AND r.released_at IS NOT NULL
                 AND r.output_type = ${OutputType.ARTICLE}
             ) AS published_article
      FROM research_outputs o
      WHERE o.id = ${outputId}::uuid
      FOR NO KEY UPDATE OF o
    `;
    if (!output) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputNotFound,
        HttpStatus.NOT_FOUND,
      );
    }
    if (!output.can_manage) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputNotOwner,
        HttpStatus.FORBIDDEN,
      );
    }
    if (requirePublishedArticle && !output.published_article) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputRevisionLocked,
        HttpStatus.CONFLICT,
      );
    }
  }

  private async assertRoomForFigure(
    tx: Prisma.TransactionClient,
    outputId: string,
  ): Promise<void> {
    const count = await tx.output_figures.count({
      where: { output_id: outputId },
    });
    if (count >= maxOutputFigures) {
      throw new CodedHttpException(
        domainErrorCodes.outputs.outputFigureLimitReached,
        HttpStatus.CONFLICT,
      );
    }
  }

  private async assertFigureExists(
    tx: Prisma.TransactionClient,
    outputId: string,
    figureId: string,
  ): Promise<void> {
    const count = await tx.output_figures.count({
      where: { id: figureId, output_id: outputId },
    });
    if (count === 0) throw this.figureNotFound();
  }

  /** The declared content type is the client's word; the header is not. */
  private isWebp(key: string): Promise<boolean> {
    return this.withStorage(async (storage) => {
      const body = await storage.getObject(key);
      try {
        let header = Buffer.alloc(0);
        for await (const chunk of body as AsyncIterable<Buffer>) {
          header = Buffer.concat([header, chunk]);
          if (header.length >= webpHeaderLength) break;
        }
        return (
          header.toString('latin1', 0, 4) === 'RIFF' &&
          header.toString('latin1', 8, 12) === 'WEBP'
        );
      } finally {
        body.destroy();
      }
    });
  }

  private withStorage<T>(
    run: (storage: StorageAdapter) => Promise<T>,
  ): Promise<T> {
    return withStorageAdapter(this.storage.adapter, this.logger, run);
  }

  private async deleteObjects(keys: string[]): Promise<void> {
    for (const key of keys) {
      try {
        await this.storage.adapter.deleteObject(key);
      } catch (error) {
        this.logger.warn(
          `Could not delete figure object: ${error instanceof Error ? error.name : 'unknown error'}`,
        );
      }
    }
  }

  private figureNotFound(): CodedHttpException {
    return new CodedHttpException(
      domainErrorCodes.outputs.outputFigureNotFound,
      HttpStatus.NOT_FOUND,
    );
  }
}
