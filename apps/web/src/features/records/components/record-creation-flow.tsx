'use client';

import { useEffect, useRef, useState } from 'react';
import { Box, Button, Flex, Heading, Stack } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { apiErrorCode, apiFieldErrorCodes } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { useCreateRecord } from '../hooks/use-create-record';
import { useRecordUpload } from '../hooks/use-record-upload';
import type { RecordContainerSelection } from './record-container-picker';
import { RecordCreationDetails } from './record-creation-details';
import {
  toRecordPayload,
  type RecordDetailsValues,
} from './record-details-fields';
import { RecordFileField } from './record-file-field';
import { RecordCreationSuccess } from './record-creation-success';

type Success = {
  recordId: string;
  addedAt: string;
  hasAttachment: boolean;
};

/**
 * The record creation flow.
 *
 * Two steps, and the FILE comes first: a record's attachment is the
 * evidence the claim is written from, so it is attached before the
 * knowledge is written down.
 *
 * Unlike the outputs flow, the attachment step reads nothing out of the
 * file — no field of the record is filled in from it, and nothing is
 * suggested.
 */
export function RecordCreationFlow() {
  const t = useTranslations('recordDetails');
  const tErrors = useTranslations('errors');
  const [step, setStep] = useState<'file' | 'details' | 'success'>('file');
  const [result, setResult] = useState<Success>();
  const [submitError, setSubmitError] = useState<string>();
  const activeScreen = useRef<HTMLElement>(null);
  const upload = useRecordUpload();
  const { create, isPending } = useCreateRecord();

  useEffect(() => {
    const visibleHeading = [
      ...(activeScreen.current?.querySelectorAll('h1') ?? []),
    ].find((item) => !item.closest('[hidden]'));
    if (visibleHeading) {
      visibleHeading.tabIndex = -1;
      visibleHeading.focus();
    }
  }, [step]);

  async function publish(
    details: RecordDetailsValues,
    container: RecordContainerSelection,
  ) {
    setSubmitError(undefined);
    try {
      const record = await create({
        ...toRecordPayload(details),
        ...(container.groupId && { groupId: container.groupId }),
        ...(container.projectId && { projectId: container.projectId }),
        ...(container.topicId && { topicId: container.topicId }),
        ...(upload.uploadId && {
          uploadId: upload.uploadId,
          // The file may never be more widely visible than the record,
          // and a record is created private.
          fileVisibility: 'PRIVATE',
        }),
      });
      if (!record) return;
      setResult({
        recordId: record.id,
        addedAt: new Date().toISOString(),
        hasAttachment: Boolean(upload.uploadId),
      });
      setStep('success');
    } catch (error) {
      const fieldError = Object.values(
        apiFieldErrorCodes(error) ?? {},
      ).flat()[0];
      setSubmitError(
        resolveErrorCode(
          tErrors,
          fieldError ?? apiErrorCode(error),
          t('submitFailed'),
        ),
      );
    }
  }

  return (
    <main ref={activeScreen}>
      {step === 'success' && result ? (
        <RecordCreationSuccess
          {...result}
          onAddMore={() => {
            upload.remove();
            setResult(undefined);
            setStep('file');
          }}
        />
      ) : (
        <>
          <div hidden={step !== 'file'}>
            <Box minH="100dvh" bg="home.background" color="fg">
              <Box bg="bg.panel" borderBottomWidth="1px" px="4">
                <Box maxW="3xl" mx="auto" py="4">
                  <Heading as="h1" size="xl">
                    {t('header')}
                  </Heading>
                </Box>
              </Box>
              <Box px={{ base: '3', md: '6' }} py={{ base: '4', md: '8' }}>
                <RecordFileStep
                  upload={upload}
                  onContinue={() => setStep('details')}
                  onSkip={() => {
                    upload.remove();
                    setStep('details');
                  }}
                />
              </Box>
            </Box>
          </div>
          <div hidden={step !== 'details'}>
            <RecordCreationDetails
              isSubmitting={isPending}
              submitError={submitError}
              onBack={() => setStep('file')}
              onSubmit={(details, container) =>
                void publish(details, container)
              }
            />
          </div>
        </>
      )}
    </main>
  );
}

/**
 * The first step: attach an evidence document, or skip.
 */
function RecordFileStep({
  upload,
  onContinue,
  onSkip,
}: {
  upload: ReturnType<typeof useRecordUpload>;
  onContinue: () => void;
  onSkip: () => void;
}) {
  const t = useTranslations('recordBasics');
  return (
    <Stack gap="4">
      <Box bg="bg.panel" maxW="3xl" mx="auto">
        <RecordFileField
          upload={upload}
          onUpload={(file) => void upload.upload(file)}
          onRemove={upload.remove}
        />
        <Flex
          borderTopWidth="1px"
          p="4"
          direction={{ base: 'column', sm: 'row' }}
          align={{ base: 'stretch', sm: 'center' }}
          justify="space-between"
          gap="3"
        >
          <Button type="button" variant="ghost" onClick={onSkip}>
            {t('skip')}
          </Button>
          {upload.phase === 'ready' && upload.uploadId ? (
            <Button type="button" onClick={onContinue}>
              {t('next')}
            </Button>
          ) : null}
        </Flex>
      </Box>
    </Stack>
  );
}
