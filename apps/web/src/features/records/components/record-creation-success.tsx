'use client';

import {
  Box,
  Button,
  Flex,
  Heading,
  HStack,
  Stack,
  Text,
} from '@chakra-ui/react';
import { CircleCheck, CircleMinus } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import {
  CreationBody,
  CreationHeader,
  CreationPage,
  CreationPanel,
} from '@/components/ui/creation';
import { CreationIllustration } from '@/components/ui/creation-illustration';
import LocalizedLink from '@/components/ui/link';

type RecordCreationSuccessProps = {
  recordId: string;
  addedAt: string;
  hasAttachment: boolean;
  onAddMore: () => void;
};

export function RecordCreationSuccess({
  recordId,
  addedAt,
  hasAttachment,
  onAddMore,
}: RecordCreationSuccessProps) {
  const t = useTranslations('recordCreationSuccess');
  const format = useFormatter();
  const DetailsIcon = hasAttachment ? CircleCheck : CircleMinus;

  return (
    <CreationPage>
      <CreationHeader
        title={t('header')}
        illustration={<CreationIllustration kind="header" />}
        heading={false}
      />
      <CreationBody>
        <CreationPanel>
          <Stack
            align="center"
            textAlign="center"
            gap="4"
            p={{ base: '5', md: '10' }}
          >
            <CreationIllustration kind="published" />
            <Heading as="h1" size={{ base: 'xl', md: '2xl' }}>
              {t('title')}
            </Heading>
            <Text>{t('visibility')}</Text>
            <Text
              as="span"
              bg="teal.subtle"
              color="teal.fg"
              px="3"
              py="1"
              fontSize="sm"
            >
              {t('addedOn', {
                date: format.dateTime(new Date(addedAt), {
                  dateStyle: 'medium',
                  timeZone: 'UTC',
                }),
              })}
            </Text>
            <HStack
              align="start"
              textAlign="start"
              gap="3"
              w="full"
              mt="3"
              p="4"
              borderWidth="1px"
            >
              <Box color="fg.muted" flexShrink={0}>
                <DetailsIcon aria-hidden size={24} />
              </Box>
              <Box>
                <Text fontWeight="semibold">
                  {hasAttachment
                    ? t('attachmentAdded')
                    : t('attachmentSkipped')}
                </Text>
                <Text color="fg.muted" fontSize="sm">
                  {hasAttachment ? t('editHint') : t('addHint')}
                </Text>
              </Box>
            </HStack>
          </Stack>
          <Flex
            borderTopWidth="1px"
            p="4"
            gap="3"
            justify="flex-end"
            direction={{ base: 'column', sm: 'row' }}
          >
            <Button variant="outline" asChild>
              <LocalizedLink href={`/records/${recordId}`}>
                {t('view')}
              </LocalizedLink>
            </Button>
            <Button onClick={onAddMore}>{t('addMore')}</Button>
          </Flex>
        </CreationPanel>
      </CreationBody>
    </CreationPage>
  );
}
