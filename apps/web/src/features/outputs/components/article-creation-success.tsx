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
import type { OnPlatformOutputType } from '@/utils/on-platform-output-type';

type ArticleCreationSuccessProps = {
  outputId: string;
  addedAt: string;
  hasOptionalDetails: boolean;
  /** The kind of work that was created. */
  outputType?: OnPlatformOutputType;
  onAddMore: () => void;
};

/**
 * The screen that says the work is published.
 *
 * The wording names the kind of the work rather than always saying
 * "article": the drawer offers five kinds, and a researcher who added a
 * Dataset should not be told they added an article.
 */
export function ArticleCreationSuccess({
  outputId,
  addedAt,
  hasOptionalDetails,
  outputType = 'ARTICLE',
  onAddMore,
}: ArticleCreationSuccessProps) {
  const t = useTranslations('articleCreationSuccess');
  const types = useTranslations('outputs.types');
  const format = useFormatter();
  const typeName = types(outputType);
  const DetailsIcon = hasOptionalDetails ? CircleCheck : CircleMinus;

  return (
    <CreationPage>
      <CreationHeader
        title={t('headerFor', { type: typeName })}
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
              {t('titleFor', { type: typeName })}
            </Heading>
            <Text>{t('visibilityFor', { type: typeName })}</Text>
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
                  {hasOptionalDetails ? t('detailsAdded') : t('detailsSkipped')}
                </Text>
                <Text color="fg.muted" fontSize="sm">
                  {hasOptionalDetails
                    ? t('editHintFor', { type: typeName })
                    : t('addHintFor', { type: typeName })}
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
              <LocalizedLink href={`/outputs/${outputId}`}>
                {t('viewFor', { type: typeName })}
              </LocalizedLink>
            </Button>
            <Button onClick={onAddMore}>{t('addMore')}</Button>
          </Flex>
        </CreationPanel>
      </CreationBody>
    </CreationPage>
  );
}
