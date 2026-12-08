'use client';

import { useRef, useState } from 'react';
import {
  recordCreationUploadControllerConfirmUpload,
  recordCreationUploadControllerCreateUpload,
} from '@/lib/api';
import {
  computeSha256Hex,
  uploadBytesToPresignedUrl,
} from '@/lib/presigned-upload';
import { recordFileMimeType } from '../utils/record-file';

/**
 * The phases an attachment goes through.
 *
 * Unlike the Article PDF, there is no "reading" phase: nothing is read
 * out of a record's attachment, so the upload ends at "ready".
 */
export type RecordUploadPhase = 'selected' | 'uploading' | 'failed' | 'ready';

export type RecordUpload = {
  /** The file the researcher picked, or `undefined` when there is none. */
  file?: File;
  /** The upload session id, once the file has been verified. */
  uploadId?: string;
  /** The phase of the upload. */
  phase: RecordUploadPhase;
  /** The progress of the byte transfer, from 0 to 100. */
  progress: number;
  /** Forgets the file and aborts an upload in flight. */
  remove: () => void;
  /**
   * Uploads a file and verifies it.
   *
   * The session is created, the bytes are PUT to the signed URL and the
   * session is confirmed. Nothing is read out of the file.
   *
   * It resolves with the verified upload id, or `undefined` when the
   * upload did not reach that state. The id is returned rather than read
   * off the hook's state because a caller that awaits the upload cannot
   * see a state update that has not been rendered yet — and the caller
   * needs the id right away, to attach the file.
   */
  upload: (file: File) => Promise<string | undefined>;
};

/**
 * The attachment step of the record creation flow.
 *
 * The attachment is EVIDENCE: a document the researcher wrote a claim
 * around. The platform reads nothing out of it, so this hook only moves
 * the bytes and confirms the upload — there is no metadata to apply and
 * no field of the record to fill in.
 */
export function useRecordUpload(): RecordUpload {
  const [file, setFile] = useState<File>();
  const [uploadId, setUploadId] = useState<string>();
  const [phase, setPhase] = useState<RecordUploadPhase>('selected');
  const [progress, setProgress] = useState(0);
  const active = useRef<AbortController | null>(null);

  function remove() {
    active.current?.abort();
    active.current = null;
    setFile(undefined);
    setUploadId(undefined);
    setPhase('selected');
    setProgress(0);
  }

  async function upload(next: File): Promise<string | undefined> {
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    const { signal } = request;

    setFile(next);
    setUploadId(undefined);
    setPhase('uploading');
    setProgress(0);

    const mimeType = recordFileMimeType(next);
    if (!mimeType) {
      setPhase('failed');
      active.current = null;
      return undefined;
    }

    try {
      const sha256 = await computeSha256Hex(await next.arrayBuffer());
      signal.throwIfAborted();

      const ticket = await recordCreationUploadControllerCreateUpload(
        {
          fileName: next.name,
          mimeType,
          sizeBytes: next.size,
          sha256,
        },
        undefined,
        signal,
      );

      await uploadBytesToPresignedUrl(
        ticket.uploadUrl,
        ticket.headers,
        next,
        (value) => {
          if (!signal.aborted) setProgress(value);
        },
        signal,
      );

      const verified = await recordCreationUploadControllerConfirmUpload(
        ticket.uploadId,
        undefined,
        signal,
      );

      if (signal.aborted) return undefined;

      if (verified.status !== 'VERIFIED') {
        setPhase('failed');
        active.current = null;
        return undefined;
      }

      setUploadId(verified.uploadId);
      setPhase('ready');
      active.current = null;
      return verified.uploadId;
    } catch {
      if (!signal.aborted) {
        setPhase('failed');
        active.current = null;
      }
      return undefined;
    }
  }

  return { file, uploadId, phase, progress, remove, upload };
}
