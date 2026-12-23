'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getOutputsControllerFindAllQueryKey,
  getOutputsControllerFindOneQueryKey,
  outputFiguresControllerConfirmUpload,
  outputFiguresControllerPrepareUpload,
  outputFiguresControllerRemoveFigure,
  outputFiguresControllerUpdateFigure,
} from '@/lib/api';
import type {
  OutputFigureResponseDto,
  OutputResponseDto,
} from '@/lib/api/models';
import { apiErrorCode } from '@/lib/api-error';
import { uploadBytesToPresignedUrl } from '@/lib/presigned-upload';
import { useSession } from '@/features/identity';
import { homeResearchFeedKey } from '../home-research-feed-key';
import {
  FigureProblemError,
  prepareFigure,
  type FigureProblem,
  type PreparedFigure,
} from '../utils/figure-image';
import { outputQueryKey } from '../viewer-query-keys';

export interface FigureUploadProgress {
  /** The position of the file being sent, counted from 1. */
  current: number;
  total: number;
  percent: number;
}

/** A file that was not added, and why. */
export interface FigureUploadFailure {
  fileName: string;
  problem?: FigureProblem;
  /** The API's error code, when the API refused the file. */
  errorCode?: string;
}

function describeUpload({ blob, sha256 }: PreparedFigure) {
  return { mimeType: 'image/webp' as const, sizeBytes: blob.size, sha256 };
}

/** Uploads, captions and removes the figures of one work. */
export function useOutputFigures(outputId: string) {
  const queryClient = useQueryClient();
  const { user } = useSession();
  const [progress, setProgress] = useState<FigureUploadProgress | null>(null);
  const [failures, setFailures] = useState<FigureUploadFailure[]>([]);

  const updateFigures = async (
    change: (figures: OutputFigureResponseDto[]) => OutputFigureResponseDto[],
  ) => {
    const queryKey = outputQueryKey(outputId, user?.id ?? '');
    await queryClient.cancelQueries({ queryKey, exact: true });
    queryClient.setQueryData<OutputResponseDto>(
      queryKey,
      (output) =>
        output && { ...output, figures: change(output.figures ?? []) },
    );
  };

  /** Reads the work again wherever it is shown, including on cards. */
  const refresh = () => {
    for (const queryKey of [
      getOutputsControllerFindOneQueryKey(outputId),
      getOutputsControllerFindAllQueryKey(),
      homeResearchFeedKey,
    ]) {
      void queryClient.invalidateQueries({ queryKey });
    }
  };

  const uploadOne = async (
    file: File,
    onPercent: (percent: number) => void,
  ) => {
    const { image, thumbnail } = await prepareFigure(file);
    const ticket = await outputFiguresControllerPrepareUpload(outputId, {
      image: describeUpload(image),
      thumbnail: describeUpload(thumbnail),
      width: image.width,
      height: image.height,
    });
    await uploadBytesToPresignedUrl(
      ticket.thumbnail.uploadUrl,
      ticket.thumbnail.headers,
      thumbnail.blob,
    );
    await uploadBytesToPresignedUrl(
      ticket.image.uploadUrl,
      ticket.image.headers,
      image.blob,
      onPercent,
    );
    return outputFiguresControllerConfirmUpload(outputId, {
      uploadToken: ticket.uploadToken,
    });
  };

  /**
   * Adds the files one after another, so they keep the order they were
   * picked in. One bad file does not stop the others.
   *
   * @returns how many files were added
   */
  const upload = async (files: File[], freePlaces: number) => {
    const failed: FigureUploadFailure[] = files
      .slice(freePlaces)
      .map((file) => ({ fileName: file.name, problem: 'limit_reached' }));
    const accepted = files.slice(0, freePlaces);
    setFailures([]);

    for (const [index, file] of accepted.entries()) {
      const position = { current: index + 1, total: accepted.length };
      setProgress({ ...position, percent: 0 });
      try {
        const figure = await uploadOne(file, (percent) =>
          setProgress({ ...position, percent }),
        );
        await updateFigures((figures) => [...figures, figure]);
      } catch (error) {
        failed.push({
          fileName: file.name,
          ...(error instanceof FigureProblemError
            ? { problem: error.problem }
            : { errorCode: apiErrorCode(error) }),
        });
      }
    }

    setProgress(null);
    setFailures(failed);
    refresh();
    return files.length - failed.length;
  };

  const saveCaption = async (figureId: string, caption: string) => {
    try {
      const saved = await outputFiguresControllerUpdateFigure(
        outputId,
        figureId,
        { caption },
      );
      await updateFigures((figures) =>
        figures.map((figure) => (figure.id === figureId ? saved : figure)),
      );
    } finally {
      refresh();
    }
  };

  const remove = async (figureId: string) => {
    try {
      await outputFiguresControllerRemoveFigure(outputId, figureId);
      await updateFigures((figures) =>
        figures.filter((figure) => figure.id !== figureId),
      );
    } finally {
      refresh();
    }
  };

  return { progress, failures, upload, saveCaption, remove };
}
