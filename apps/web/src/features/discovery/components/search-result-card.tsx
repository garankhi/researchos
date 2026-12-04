'use client';

import {
  Avatar,
  Box,
  Button,
  Flex,
  Heading,
  Stack,
  Text,
} from '@chakra-ui/react';
import { useFormatter, useTranslations } from 'next-intl';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { FieldError } from '@/components/ui/feedback';
import type { FollowTargetDto, SearchResultItemDto } from '@/lib/api/models';
import { resolveApiUrl } from '@/lib/api-url';
import { followKey } from '@/features/follow';
import { entityHref } from '../entity-href';
import { EntityLink } from './entity-link';
import { useChangeSearchFollow } from '../hooks/use-search-follows';

function FollowButton({
  item,
  target,
  userId,
  followed,
  ready,
}: {
  item: SearchResultItemDto;
  target: FollowTargetDto;
  userId: string;
  followed: boolean;
  ready: boolean;
}) {
  const t = useTranslations('search');
  const { showSnackbar } = useSnackbar();
  const { changeFollow, isSaving, isFailed } = useChangeSearchFollow(userId);

  async function toggleFollow() {
    try {
      await changeFollow({ target, follow: !followed });
      showSnackbar({
        severity: 'success',
        message: t(followed ? 'unfollowed' : 'followed', { title: item.title }),
      });
    } catch {
      // The mutation state keeps a localized error beside the action.
    }
  }

  return (
    <Stack gap="1" align="start">
      <Button
        size="sm"
        variant="plain"
        colorPalette="blue"
        color="blue.fg"
        px="0"
        disabled={!ready}
        loading={isSaving}
        aria-pressed={followed}
        onClick={() => void toggleFollow()}
      >
        {t(followed ? 'unfollow' : 'follow')}
      </Button>
      {isFailed && <FieldError>{t('followError')}</FieldError>}
    </Stack>
  );
}

export function SearchResultCard({
  item,
  userId,
  canFollow,
  follows,
  followsReady,
}: {
  item: SearchResultItemDto;
  userId: string;
  canFollow: boolean;
  follows: ReadonlySet<string>;
  followsReady: boolean;
}) {
  const format = useFormatter();
  const t = useTranslations('search');
  const { entityType, entityId } = item;
  const isResearcher = entityType === 'RESEARCHER';
  /**
   * Every kind of result has a screen of its own, so every title links
   * to it. A result the reader cannot open is a dead end.
   */
  const href = entityHref(entityType, entityId);
  /**
   * The subtitle names an entity too — a group's leader, or the group
   * that published an opportunity — so it links to that entity as well.
   *
   * The generated id type is a nullable uuid, which arrives as a plain
   * string on the wire; the same guard the output screens use keeps it
   * one. Both the type and the id are needed for the link, so they are
   * resolved together.
   */
  const subtitleEntityType = item.subtitleEntityType;
  const subtitleEntityId =
    typeof item.subtitleEntityId === 'string' ? item.subtitleEntityId : null;
  const subtitle =
    subtitleEntityType && subtitleEntityId
      ? {
          entityType: subtitleEntityType,
          entityId: subtitleEntityId,
          href: entityHref(subtitleEntityType, subtitleEntityId),
        }
      : null;
  const target: FollowTargetDto | undefined =
    canFollow &&
    (entityType === 'GROUP' || (isResearcher && entityId !== userId))
      ? { entityType, entityId }
      : undefined;

  return (
    <Stack as="article" bg="bg.panel" gap="3" p={{ base: '4', lg: '5' }}>
      <Flex justify="space-between" align="start" gap={{ base: '3', lg: '5' }}>
        <Stack gap="2" minW="0" flex="1">
          <Heading
            as="h3"
            size={{ base: 'sm', lg: 'md' }}
            overflowWrap="anywhere"
          >
            {href ? (
              <EntityLink
                entityType={entityType}
                entityId={entityId}
                href={href}
              >
                {item.title}
              </EntityLink>
            ) : (
              item.title
            )}
          </Heading>
          {typeof item.authorsText === 'string' &&
            item.authorsText &&
            item.authorsText !== item.title && (
              <Text textStyle="sm" color="fg.muted" overflowWrap="anywhere">
                {/*
                 * A group's subtitle names its leader and an
                 * opportunity's names the group that published it. Both
                 * are entities with a screen, so both link to it.
                 */}
                {entityType === 'GROUP' ? `${t('groupLeaderLabel')} ` : null}
                {subtitle?.href ? (
                  <EntityLink
                    entityType={subtitle.entityType}
                    entityId={subtitle.entityId}
                    href={subtitle.href}
                  >
                    {item.authorsText}
                  </EntityLink>
                ) : (
                  item.authorsText
                )}
              </Text>
            )}
          {typeof item.body === 'string' && item.body && (
            <Text
              whiteSpace="pre-line"
              overflowWrap="anywhere"
              lineClamp="3"
              textStyle="sm"
            >
              {item.body}
            </Text>
          )}
          <Text asChild textStyle="sm" color="fg.muted">
            <time dateTime={item.updatedAt}>
              {format.dateTime(new Date(item.updatedAt), {
                dateStyle: 'medium',
                timeZone: 'UTC',
              })}
            </time>
          </Text>
          {entityType === 'OUTPUT' && item.fullTextMatch && (
            <Text textStyle="sm" color="fg.muted">
              {t('fullTextMatch', {
                pages: item.fullTextMatch.pages.join(', '),
              })}
            </Text>
          )}
        </Stack>
        {isResearcher && (
          <Box flexShrink={0} boxSize={{ base: '12', lg: '16' }}>
            {/*
             * The avatar of a researcher is a private object, so the API
             * streams it under the session cookie. A researcher without
             * one falls back to their initials.
             */}
            <Avatar.Root size="full">
              {item.avatarUrl ? (
                <Avatar.Image
                  src={resolveApiUrl(item.avatarUrl) ?? ''}
                  alt={item.title}
                />
              ) : null}
              <Avatar.Fallback name={item.title} />
            </Avatar.Root>
          </Box>
        )}
      </Flex>
      {target && (
        <FollowButton
          item={item}
          target={target}
          userId={userId}
          ready={followsReady}
          followed={follows.has(followKey(target))}
        />
      )}
    </Stack>
  );
}
