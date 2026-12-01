'use client';

import { useState } from 'react';
import {
  canRequest,
  RequestFileDialog,
  type RequestableFile,
} from '@/features/file-access';
import { useOutputFileAccess } from '../hooks/use-output-file-access';
import { OutputRequestFullTextButton } from './output-actions';

/**
 * A card's way to ask for the private full text of its work.
 *
 * The card keeps this mounted even when it has no file to offer. A refusal
 * reads the work again, and the file can be gone by then; the dialog keeps
 * the chosen file, so the reason stays on screen.
 */
export function OutputCardRequestAction({
  outputId,
  file,
}: {
  outputId: string;
  file?: RequestableFile;
}) {
  const { request } = useOutputFileAccess(outputId);
  const [selected, setSelected] = useState<RequestableFile | null>(null);

  return (
    <>
      {file ? (
        <OutputRequestFullTextButton
          fileName={file.fileName}
          requested={!canRequest(file)}
          onClick={() => setSelected(file)}
        />
      ) : null}
      <RequestFileDialog
        file={selected}
        onClose={() => setSelected(null)}
        onSubmit={request}
      />
    </>
  );
}
