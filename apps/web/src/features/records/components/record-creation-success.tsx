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
    <Box bg="home.background" minH="100dvh" color="fg">
      <Box bg="bg.panel" borderBottomWidth="1px" px="4">
        <HStack maxW="3xl" mx="auto" py="4" gap="3">
          <Text fontSize="xl" fontWeight="semibold">
            {t('header')}
          </Text>
        </HStack>
      </Box>
      <Box px={{ base: '3', md: '6' }} py={{ base: '4', md: '8' }}>
        <Box maxW="3xl" mx="auto" bg="bg.panel">
          <Stack
            align="center"
            textAlign="center"
            gap="4"
            p={{ base: '5', md: '10' }}
          >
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
        </Box>
      </Box>
    </Box>
  );
}
