'use client';

import { useRef, useState } from 'react';
import {
  Avatar,
  Box,
  Button,
  Flex,
  Input,
  Stack,
  Text,
  VisuallyHidden,
} from '@chakra-ui/react';
import { Camera, Trash2, Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { FieldError } from '@/components/ui/feedback';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { resolveApiUrl } from '@/lib/api-url';
import { redrawableImageTypes } from '@/lib/webp-image';
import { resolveErrorCode } from '@/utils/error-messages';
import { useAvatarUpload } from '../hooks/use-avatar-upload';

/**
 * The avatar of the signed-in researcher, with the controls that change it.
 *
 * ## Why the picture is streamed rather than signed
 *
 * The image is served by `GET /profiles/:userId/avatar`, which the API
 * answers with a stream under the caller's session cookie. A presigned
 * GET would hand out a URL that works without a session and cannot be
 * revoked, and an avatar is read on every screen that shows a person —
 * a feed, a search result, a byline — so a URL would have to be minted
 * per render. The proxy keeps the visibility rule in one place: the
 * avatar of an unconfirmed profile is visible to its owner alone.
 *
 * ## Why the browser normalizes the image
 *
 * The bytes are re-encoded to WebP in the browser before they are sent,
 * which also drops the metadata a phone camera writes into a picture —
 * its location, its device, the moment it was taken. The original file
 * never reaches the platform's storage.
 */
export function ProfileAvatarEditor({
  avatarUrl,
  fullName,
}: {
  /** The path of the current avatar, or `null` when there is none. */
  avatarUrl: string | null;
  /** The researcher's name, used for the fallback initials. */
  fullName: string;
}) {
  const t = useTranslations('profile.avatar');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const upload = useAvatarUpload();

  const fileInput = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);

  const handleFile = async (file: File) => {
    const ok = await upload.upload(file);
    if (ok) {
      showSnackbar({ message: t('updated'), severity: 'success' });
    }
  };

  const handleRemove = async () => {
    const ok = await upload.remove();
    setConfirmRemoveOpen(false);
    if (ok) {
      showSnackbar({ message: t('removed'), severity: 'success' });
    } else {
      requestAnimationFrame(() => trigger.current?.focus());
    }
  };

  const errorMessage = upload.errorCode
    ? resolveErrorCode(tErrors, upload.errorCode, t('uploadFailed'))
    : null;

  return (
    <Stack gap="3">
      <Flex gap="4" align="center">
        <Box
          flexShrink={0}
          w={{ base: '20', sm: '25' }}
          h={{ base: '20', sm: '25' }}
          borderRadius="50%"
          overflow="hidden"
          position="relative"
        >
          {avatarUrl ? (
            <Avatar.Root size="full">
              <Avatar.Image
                src={resolveApiUrl(avatarUrl) ?? ''}
                alt={fullName}
              />
              <Avatar.Fallback name={fullName} />
            </Avatar.Root>
          ) : (
            <Avatar.Root size="full">
              <Avatar.Fallback name={fullName} />
            </Avatar.Root>
          )}

          {/*
           * The camera sits on the picture rather than beside it: the
           * control and the thing it changes are the same object on
           * screen, and the avatar is small.
           */}
          <Button
            position="absolute"
            inset="0"
            borderRadius="50%"
            variant="ghost"
            bg="blackAlpha.600"
            color="white"
            _hover={{ bg: 'blackAlpha.700' }}
            aria-label={t('change')}
            loading={upload.isBusy}
            onClick={() => fileInput.current?.click()}
          >
            <Camera aria-hidden />
          </Button>
        </Box>

        <Stack gap="2" flex="1" minW="0">
          <Text textStyle="sm" color="fg.muted">
            {t('hint')}
          </Text>

          <Flex gap="2" wrap="wrap">
            <Button
              ref={trigger}
              type="button"
              variant="outline"
              size="sm"
              disabled={upload.isBusy}
              onClick={() => fileInput.current?.click()}
            >
              <Upload aria-hidden />
              {avatarUrl ? t('replace') : t('upload')}
            </Button>

            {avatarUrl ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                colorPalette="red"
                disabled={upload.isBusy}
                onClick={() => setConfirmRemoveOpen(true)}
              >
                <Trash2 aria-hidden />
                {t('remove')}
              </Button>
            ) : null}
          </Flex>
        </Stack>
      </Flex>

      {upload.isBusy ? (
        <Text role="status" textStyle="sm" color="fg.muted">
          {upload.phase === 'removing'
            ? t('removing')
            : t('uploading', { percent: upload.progress })}
        </Text>
      ) : null}

      {errorMessage ? <FieldError>{errorMessage}</FieldError> : null}

      <Input
        hidden
        type="file"
        accept={redrawableImageTypes.join(',')}
        ref={fileInput}
        aria-label={t('select')}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void handleFile(file);
        }}
      />

      <ConfirmationModal
        open={confirmRemoveOpen}
        onClose={() => setConfirmRemoveOpen(false)}
        title={t('removeTitle')}
        description={t('removeDescription')}
        confirmLabel={t('remove')}
        isConfirming={upload.phase === 'removing'}
        onConfirm={() => void handleRemove()}
      />

      <VisuallyHidden role="status">
        {upload.isBusy ? t('uploading', { percent: upload.progress }) : ''}
      </VisuallyHidden>
    </Stack>
  );
}
