'use client';

import { useRef, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  chakra,
  Input,
  Menu,
  Portal,
  Stack,
  Tabs,
  Text,
} from '@chakra-ui/react';
import { ChevronDown, CirclePlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { CreationFileCard } from '@/components/ui/creation-file-card';
import { CreationIllustration } from '@/components/ui/creation-illustration';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { recordFileDownloadControllerDownloadFile } from '@/lib/api';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { useRecordFileMutations } from '../hooks/use-record-file-mutations';
import { useRecordUpload } from '../hooks/use-record-upload';
import type { RecordDetail, RecordFile } from '../types';
import { isValidRecordFile, RECORD_FILE_ACCEPT } from '../utils/record-file';

/**
 * The documents attached to a record.
 *
 * The attachment is the evidence the claim was written from, so the card
 * names each document and says how big it is — nothing is read out of
 * it.
 *
 * The shape is the output's full-text card without the audience tabs: a
 * document inherits the audience of the record that carries it, so
 * there is nothing to choose.
 */
export function RecordFiles({ record }: { record: RecordDetail }) {
  const t = useTranslations('records');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const input = useRef<HTMLInputElement>(null);
  const upload = useRecordUpload();
  const files = useRecordFileMutations({ recordId: record.id });
  const [removing, setRemoving] = useState<string>();
  const [replacing, setReplacing] = useState<string>();
  const [failure, setFailure] = useState<string>();

  const isOwner = record.isOwner;

  function pickFile() {
    input.current?.click();
  }

  async function onPicked(event: React.ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0];
    event.target.value = '';
    if (!next) return;
    if (!isValidRecordFile(next)) {
      showSnackbar({ severity: 'error', message: t('fileInvalid') });
      setReplacing(undefined);
      return;
    }

    const uploadId = await upload.upload(next);
    if (!uploadId) {
      showSnackbar({ severity: 'error', message: t('fileUploadFailed') });
      setReplacing(undefined);
      return;
    }

    try {
      await files.attach(uploadId);
      /*
       * A replacement is a swap, not a second document: the old one is
       * detached once the new one is in place, so the record is never
       * left without its evidence because the upload failed.
       */
      if (replacing) {
        await files.remove(replacing);
      }
      showSnackbar({ severity: 'success', message: t('fileAttached') });
    } catch (error) {
      showSnackbar({
        severity: 'error',
        message: resolveErrorCode(
          tErrors,
          apiErrorCode(error),
          t('fileAttachFailed'),
          'domain',
        ),
      });
    } finally {
      setReplacing(undefined);
    }
  }

  async function confirmRemove() {
    if (!removing) return;
    setFailure(undefined);
    try {
      await files.remove(removing);
      setRemoving(undefined);
      showSnackbar({ severity: 'success', message: t('fileRemoved') });
    } catch (error) {
      setFailure(
        resolveErrorCode(
          tErrors,
          apiErrorCode(error),
          t('fileRemoveFailed'),
          'domain',
        ),
      );
    }
  }

  return (
    <Box bg="bg.panel" boxShadow="xs" minW="0">
      <Tabs.Root
        defaultValue="documents"
        variant="line"
        colorPalette="blue"
        size="sm"
      >
        <Tabs.List
          gap={{ base: '5', md: '7' }}
          px={{ base: '4', md: '6' }}
          alignItems="stretch"
        >
          <Tabs.Trigger value="documents" height="12" px="0">
            {t('filesTitle')}
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="documents" pt="0">
          <Stack gap="4" p={{ base: '4', md: '5' }}>
            {record.files.map((file) => (
              <RecordFileCard
                key={file.id}
                record={record}
                file={file}
                isOwner={isOwner}
                onReplace={() => {
                  setReplacing(file.id);
                  pickFile();
                }}
                onRemove={() => {
                  setFailure(undefined);
                  setRemoving(file.id);
                }}
              />
            ))}

            {isOwner ? (
              <chakra.button
                type="button"
                display="flex"
                flexDirection="column"
                w="full"
                borderWidth="1px"
                borderStyle="dashed"
                borderColor="border.emphasized"
                alignItems="center"
                gap="3"
                p={{ base: '4', md: '6' }}
                textAlign="center"
                focusVisibleRing="outside"
                cursor="button"
                _hover={{ bg: 'bg.subtle', borderColor: 'blue.solid' }}
                onClick={() => {
                  setReplacing(undefined);
                  pickFile();
                }}
              >
                <Box as="span" display="inline-flex" position="relative">
                  <CreationIllustration kind="file" />
                  <Box
                    as="span"
                    position="absolute"
                    bottom="0"
                    insetEnd="-1"
                    color="blue.fg"
                    bg="bg.panel"
                    borderRadius="50%"
                  >
                    <CirclePlus size={20} aria-hidden />
                  </Box>
                </Box>
                <Text
                  as="span"
                  color="blue.fg"
                  fontWeight="semibold"
                  textStyle="sm"
                >
                  {t('fileAdd')}
                </Text>
                <Text
                  as="span"
                  textStyle={{ base: 'xs', md: 'sm' }}
                  color="fg.muted"
                >
                  {t('fileAddHint')}
                </Text>
              </chakra.button>
            ) : record.files.length === 0 ? (
              <Text textStyle="sm" color="fg.muted">
                {t('noFiles')}
              </Text>
            ) : null}
          </Stack>
        </Tabs.Content>
      </Tabs.Root>

      <Input
        hidden
        type="file"
        accept={RECORD_FILE_ACCEPT}
        aria-label={t('fileSelect')}
        ref={input}
        onChange={(event) => void onPicked(event)}
      />

      <ConfirmationModal
        open={Boolean(removing)}
        onClose={() => setRemoving(undefined)}
        title={t('fileRemoveDialogTitle')}
        description={t('fileRemoveDialogDesc')}
        confirmLabel={t('fileRemove')}
        colorPalette="red"
        isConfirming={files.isRemoving}
        onConfirm={() => void confirmRemove()}
        body={
          failure ? (
            <Text role="alert" color="fg.error">
              {failure}
            </Text>
          ) : null
        }
      />
    </Box>
  );
}

/**
 * One attached document, with the actions the owner has on it.
 *
 * The document's audience is shown as a badge rather than a tab: it is
 * the record's own audience, and the owner widens the record, not the
 * document.
 */
function RecordFileCard({
  record,
  file,
  isOwner,
  onReplace,
  onRemove,
}: {
  record: RecordDetail;
  file: RecordFile;
  isOwner: boolean;
  onReplace: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations('records');

  return (
    <CreationFileCard file={{ name: file.fileName, size: file.sizeBytes }}>
      <Badge>{t(`badges.${file.visibility}`)}</Badge>
      <RecordFileDownloadButton
        recordId={record.id}
        fileId={file.id}
        fileName={file.fileName}
      />
      {isOwner ? (
        <Menu.Root>
          <Menu.Trigger asChild>
            <Button size="sm" variant="outline" ms="auto">
              {t('fileActions')}
              <ChevronDown aria-hidden />
            </Button>
          </Menu.Trigger>
          <Portal>
            <Menu.Positioner>
              <Menu.Content shadow="overlayPanel">
                <Menu.Item
                  value="replace"
                  layerStyle="interactiveRow"
                  onSelect={onReplace}
                >
                  {t('fileReplace')}
                </Menu.Item>
                <Menu.Item
                  value="remove"
                  layerStyle="interactiveRow"
                  onSelect={onRemove}
                >
                  {t('fileRemove')}
                </Menu.Item>
              </Menu.Content>
            </Menu.Positioner>
          </Portal>
        </Menu.Root>
      ) : null}
    </CreationFileCard>
  );
}

/**
 * The button that downloads an attached document.
 *
 * The document is served by the API, which verifies the stored bytes
 * against what was recorded when the file was uploaded before a single
 * byte reaches the reader.
 */
function RecordFileDownloadButton({
  recordId,
  fileId,
  fileName,
}: {
  recordId: string;
  fileId: string;
  fileName: string;
}) {
  const t = useTranslations('records');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const [downloading, setDownloading] = useState(false);

  async function handleDownload() {
    setDownloading(true);
    try {
      const blob = await recordFileDownloadControllerDownloadFile(
        recordId,
        fileId,
      );
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName || 'download';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      showSnackbar({ severity: 'success', message: t('fileDownloaded') });
    } catch (error) {
      showSnackbar({
        severity: 'error',
        message: resolveErrorCode(
          tErrors,
          apiErrorCode(error),
          t('fileDownloadFailed'),
          'domain',
        ),
      });
    } finally {
      setDownloading(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      loading={downloading}
      onClick={() => void handleDownload()}
    >
      {t('fileDownload')}
    </Button>
  );
}
