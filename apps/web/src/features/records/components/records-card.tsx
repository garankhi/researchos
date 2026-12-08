'use client';

import {
  Avatar,
  Badge,
  Box,
  Flex,
  Heading,
  Link,
  Stack,
  Text,
} from '@chakra-ui/react';
import { useFormatter, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import NextLink from '@/components/ui/link';
import { EntityLink } from '@/features/discovery';
import { resolveApiUrl } from '@/lib/api-url';
import type { RecordLinkedResponseDto } from '@/lib/api/models';
import { RecordStatusBadge, RecordVisibilityBadge } from './record-header';

/**
 * The card shape, normalised.
 *
 * The card is presentational: the caller maps its payload into this view
 * model and the card renders it. That keeps the mapping — where the
 * generated nullables are read — in one place, and lets the same card
 * serve a list of records however that list was fetched.
 */
export interface RecordsCardData {
  /** The record id — used for the link to the detail page. */
  id: string;
  title: string;
  /** The short statement of what the record says, or `null`. */
  claim: string | null;
  /** The lifecycle stage, as the API stores it. */
  recordStatus: string;
  /** The audience, as the API stores it. */
  visibility: string;
  /** The researcher who owns the record. */
  ownerId: string;
  /** The display name of the researcher who owns the record. */
  ownerName: string;
  /** The path of the owner's avatar, or `null` when they have no picture. */
  ownerAvatarUrl: string | null;
  /** Whether a shared work reports this record to the world. */
  published: boolean;
  /** ISO date the record was created. */
  createdAt: string;
  /** ISO date the record was last changed. */
  updatedAt: string;
}

/**
 * The text of a field the API may send as a string or as null.
 *
 * The generated model types a nullable string as a record, so the value
 * is read through this helper: a value that is not a string is no value.
 */
function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Builds the card view model from a linked record.
 *
 * The mapper is the presentational boundary: the card never sees the
 * generated nullable shapes.
 */
export function toRecordsCardData(
  dto: RecordLinkedResponseDto,
): RecordsCardData {
  return {
    id: dto.id,
    title: dto.title,
    claim: asText(dto.claim),
    recordStatus: dto.recordStatus,
    visibility: dto.visibility,
    ownerId: dto.ownerId,
    ownerName: dto.ownerName ?? '',
    ownerAvatarUrl: asText(dto.ownerAvatarUrl),
    published: dto.published === true,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
  };
}

/**
 * The card of a record.
 *
 * It shows the same facts the record's own screen shows — where it
 * stands, who may read it, who owns it, when it changed — in the shape
 * a list needs: the badges first, then the title as a way in, then the
 * claim and the dates.
 */
export function RecordsCard({
  data,
  action,
}: {
  data: RecordsCardData;
  /**
   * An action the reader may take on this record.
   *
   * The card is presentational, so it does not decide what the action
   * does — the panel that owns the list passes the control in, and the
   * card gives it a place in its own header row.
   */
  action?: ReactNode;
}) {
  const t = useTranslations('records');
  const format = useFormatter();

  const createdAt = format.dateTime(new Date(data.createdAt), {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
  const updatedAt =
    data.updatedAt !== data.createdAt
      ? format.dateTime(new Date(data.updatedAt), {
          dateStyle: 'medium',
          timeZone: 'UTC',
        })
      : null;

  return (
    <Box as="article" minW="0" overflowWrap="anywhere">
      <Stack gap="2.5">
        <Flex gap="2" align="center" flexWrap="wrap">
          <RecordStatusBadge status={data.recordStatus} />
          <RecordVisibilityBadge visibility={data.visibility} />
          {data.published ? (
            <Badge variant="subtle" colorPalette="teal">
              {t('publishedBadge')}
            </Badge>
          ) : null}
          {action ? (
            <Box marginLeft="auto" flexShrink={0}>
              {action}
            </Box>
          ) : null}
        </Flex>

        <Heading as="h3" size="md" fontWeight="bold" lineHeight="1.35">
          <Link asChild layerStyle="researchTextLink">
            <NextLink href={`/records/${data.id}`}>{data.title}</NextLink>
          </Link>
        </Heading>

        {data.claim ? (
          <Text textStyle="sm" color="fg.muted" lineClamp={2} lineHeight="1.55">
            {data.claim}
          </Text>
        ) : (
          <Text textStyle="sm" color="fg.muted">
            {t('claimExcerptFallback')}
          </Text>
        )}

        <Flex gap="3" align="center" flexWrap="wrap">
          <Text textStyle="sm" color="fg.muted">
            {t('ownerLabel')}
          </Text>
          {/*
           * The owner is named, and their picture stands beside the name
           * — the same byline shape the work header and the profile
           * sidebar use. A reader recognises a person by their face
           * before they read their name, and a card that only offers a
           * link to a profile makes the reader go looking for it.
           *
           * A researcher with no picture falls back to their initials.
           */}
          <Flex align="center" gap="2" minW="0">
            <Box flexShrink={0} boxSize="6">
              <Avatar.Root size="full">
                {data.ownerAvatarUrl ? (
                  <Avatar.Image
                    src={resolveApiUrl(data.ownerAvatarUrl) ?? ''}
                    alt={data.ownerName}
                  />
                ) : null}
                <Avatar.Fallback name={data.ownerName} />
              </Avatar.Root>
            </Box>
            {data.ownerName ? (
              <EntityLink
                entityType="RESEARCHER"
                entityId={data.ownerId}
                href={`/profile/${data.ownerId}`}
              >
                {data.ownerName}
              </EntityLink>
            ) : (
              <Text as="span" textStyle="sm" fontWeight="medium">
                {t('ownerUnknown')}
              </Text>
            )}
          </Flex>
        </Flex>

        <Flex gap="3" align="center" flexWrap="wrap">
          <Text textStyle="sm" color="fg.muted">
            {t('createdOn', { date: createdAt })}
          </Text>
          {updatedAt ? (
            <Text textStyle="sm" color="fg.muted">
              {t('updatedOn', { date: updatedAt })}
            </Text>
          ) : null}
        </Flex>
      </Stack>
    </Box>
  );
}
