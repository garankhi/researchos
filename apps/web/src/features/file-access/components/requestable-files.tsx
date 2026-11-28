'use client';

import { useState } from 'react';
import { Button, Flex, Link, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import NextLink from '@/components/ui/link';
import type { RequestableFile } from '../types';
import { canRequest, requestState } from '../utils/request-state';
import { RequestFileDialog } from './request-file-dialog';

/**
 * The Private files of a work that the reader has to ask for, each with
 * where the reader's own request stands.
 *
 * The dialog keeps the chosen file in its own state. A refused request
 * reloads the list, and the reason has to stay on screen even when the
 * file is no longer in it.
 */
export function RequestableFiles({
  files,
  onRequest,
}: {
  files: RequestableFile[];
  onRequest: (fileId: string, message: string) => Promise<void>;
}) {
  const t = useTranslations('fileAccess');
  const [selected, setSelected] = useState<RequestableFile | null>(null);

  return (
    <>
      {files.map((file) => (
        <Flex
          key={file.id}
          direction={{ base: 'column', sm: 'row' }}
          gap="2"
          align={{ base: 'flex-start', sm: 'center' }}
          justify="space-between"
          borderWidth="1px"
          borderColor="border"
          p="3.5"
          bg="bg.subtle"
        >
          <Flex direction="column" gap="0.5" minW="0" maxW="full">
            <Text textStyle="sm" fontWeight="medium" truncate>
              {file.fileName}
            </Text>
            <Text textStyle="xs" color="fg.muted">
              {t(`state.${requestState(file)}`)}
            </Text>
          </Flex>
          {canRequest(file) ? (
            <Button
              size="xs"
              variant="outline"
              layerStyle="researchAccess"
              flexShrink={0}
              aria-label={t('requestFileNamed', { fileName: file.fileName })}
              onClick={() => setSelected(file)}
            >
              {t('requestFile')}
            </Button>
          ) : (
            <Link asChild textStyle="sm" flexShrink={0}>
              <NextLink href="/requests?tab=sent">{t('myRequests')}</NextLink>
            </Link>
          )}
        </Flex>
      ))}
      <RequestFileDialog
        file={selected}
        onClose={() => setSelected(null)}
        onSubmit={onRequest}
      />
    </>
  );
}
