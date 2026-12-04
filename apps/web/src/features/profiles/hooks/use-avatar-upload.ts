'use client';

import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  avatarsControllerConfirmUpload,
  avatarsControllerPrepareUpload,
  avatarsControllerRemoveAvatar,
  getAuthControllerMeQueryKey,
  getProfilesControllerGetMyProfileQueryKey,
  getProfilesControllerGetProfileByIdQueryKey,
} from '@/lib/api';
import { apiErrorCode } from '@/lib/api-error';
import { prepareImageForUpload } from '@/lib/image-prepare';
import { uploadBytesToPresignedUrl } from '@/lib/presigned-upload';

/**
 * The largest avatar the API accepts, in bytes.
 *
 * The number is duplicated from the API's own limit on purpose: the
 * browser can refuse a file before a byte is sent, and a refusal that
 * happens instantly is a better experience than a rejected upload.
 */
export const maxAvatarBytes = 2 * 1024 * 1024;

/**
 * The type the API accepts for an avatar.
 *
 * The browser re-encodes every avatar to WebP before sending it, so the
 * file the user picked may be a JPEG or a PNG — but the bytes that reach
 * the bucket are always WebP.
 */
export const avatarMimeType = 'image/webp';

export type AvatarUploadPhase =
  'idle' | 'preparing' | 'uploading' | 'confirming' | 'removing';

/**
 * Narrows the signed headers of a prepared upload to strings.
 *
 * The generated model types the header bag as `unknown` values, because
 * the API does not constrain what a bucket signs. Every header the API
 * returns is a string in practice, and a header that is not one cannot be
 * sent — so it is dropped rather than stringified.
 */
function stringHeaders(
  headers: Record<string, unknown>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === 'string') result[key] = value;
  }
  return result;
}

/**
 * The upload of an avatar image.
 *
 * ## The shape of the flow
 *
 * The bytes never travel through the API. The browser prepares the image
 * locally — it is re-encoded to WebP, which also strips the metadata a
 * phone camera writes into a picture — then asks the API for a presigned
 * PUT URL, sends the bytes straight to the object storage, and asks the
 * API to confirm. The confirmation makes the API verify the object
 * against the declared size, type and checksum before the key is
 * recorded.
 *
 * The alternative — posting the image to the API and letting it forward
 * it — would put every avatar through the application process for no
 * benefit, and it is the pattern the output files and the chat
 * attachments already avoid.
 */
export function useAvatarUpload() {
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<AvatarUploadPhase>('idle');
  const [progress, setProgress] = useState(0);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  /**
   * Writes the confirmed profile into the cache.
   *
   * The confirmation answers with the updated profile, so the screens
   * that show the avatar do not have to wait for a refetch to see the
   * new picture.
   */
  const applyProfile = useCallback(
    (profile: { userId: string } | undefined) => {
      if (!profile) return;
      queryClient.setQueryData(
        getProfilesControllerGetMyProfileQueryKey(),
        profile,
      );
      queryClient.setQueryData(
        getProfilesControllerGetProfileByIdQueryKey(profile.userId),
        profile,
      );
      void queryClient.invalidateQueries({
        queryKey: getAuthControllerMeQueryKey(),
      });
    },
    [queryClient],
  );

  const upload = useCallback(
    async (file: File): Promise<boolean> => {
      setErrorCode(null);

      try {
        setPhase('preparing');
        setProgress(0);

        const prepared = await prepareImageForUpload(file, {
          maxDimension: 1024,
          quality: 0.86,
          targetMimeType: avatarMimeType,
        });

        if (prepared.mimeType !== avatarMimeType) {
          setErrorCode('profile_avatar_invalid_type');
          setPhase('idle');
          return false;
        }

        if (prepared.sizeBytes > maxAvatarBytes) {
          setErrorCode('profile_avatar_size_exceeded');
          setPhase('idle');
          return false;
        }

        setPhase('uploading');
        setProgress(5);

        const ticket = await avatarsControllerPrepareUpload({
          fileName: prepared.fileName,
          mimeType: prepared.mimeType,
          sizeBytes: prepared.sizeBytes,
          sha256: prepared.sha256,
        });

        await uploadBytesToPresignedUrl(
          ticket.uploadUrl,
          stringHeaders(ticket.headers),
          prepared.blob,
          (percent) => setProgress(percent),
        );

        setPhase('confirming');
        setProgress(100);

        const confirmed = await avatarsControllerConfirmUpload({
          uploadToken: ticket.uploadToken,
        });

        applyProfile(confirmed);
        setPhase('idle');
        setProgress(0);
        return true;
      } catch (error) {
        setErrorCode(apiErrorCode(error) ?? 'server_error');
        setPhase('idle');
        setProgress(0);
        return false;
      }
    },
    [applyProfile],
  );

  const remove = useCallback(async (): Promise<boolean> => {
    setErrorCode(null);

    try {
      setPhase('removing');
      const profile = await avatarsControllerRemoveAvatar();
      applyProfile(profile);
      setPhase('idle');
      return true;
    } catch (error) {
      setErrorCode(apiErrorCode(error) ?? 'server_error');
      setPhase('idle');
      return false;
    }
  }, [applyProfile]);

  return {
    phase,
    progress,
    errorCode,
    isBusy: phase !== 'idle',
    upload,
    remove,
    clearError: () => setErrorCode(null),
  };
}
