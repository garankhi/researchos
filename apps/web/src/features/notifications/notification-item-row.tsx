'use client';

import {
  Avatar,
  Box,
  Flex,
  IconButton,
  Menu,
  Portal,
  Stack,
  Text,
  Tooltip,
} from '@chakra-ui/react';
import { Archive, Check, MoreHorizontal } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { NotificationDto } from '@/lib/api/models';

function initialsForName(name?: string | null): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'R';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function NotificationItemRow({
  item,
  compact = false,
  disabled = false,
  onOpen,
  onMarkRead,
  onArchive,
}: {
  item: NotificationDto;
  compact?: boolean;
  disabled?: boolean;
  onOpen: (item: NotificationDto) => void;
  onMarkRead?: (item: NotificationDto) => void;
  onArchive: (item: NotificationDto) => void;
}) {
  const t = useTranslations('notifications');
  const format = useFormatter();
  const isUnread = !item.readAt;
  const displayDetail =
    item.body && item.body !== item.title ? item.body : item.title;

  return (
    <Tooltip.Root openDelay={350} closeDelay={100} positioning={{ placement: 'left' }}>
      <Tooltip.Trigger asChild>
        <Flex
          role="group"
          className="group"
          align="center"
          gap="2"
          px={compact ? '3' : '4'}
          py={compact ? '2.5' : '3'}
          borderRadius={compact ? '8px' : undefined}
          bg="transparent"
          _hover={{ bg: 'bg.muted' }}
          transition="background-color 0.15s ease"
        >
          <Box
            asChild
            flex="1"
            minW="0"
            textAlign="start"
            cursor="pointer"
          >
            <button
              type="button"
              disabled={disabled}
              onClick={() => onOpen(item)}
            >
              <Flex align="flex-start" gap="3">
                <Avatar.Root
                  size={compact ? 'md' : 'lg'}
                  borderRadius="9999px"
                  flexShrink={0}
                >
                  <Avatar.Fallback name={item.actorName ?? 'ResearchOS'}>
                    {initialsForName(item.actorName)}
                  </Avatar.Fallback>
                </Avatar.Root>

                <Stack gap="0.5" flex="1" minW="0">
                  <Text
                    textStyle="sm"
                    lineHeight="1.35"
                    fontWeight={isUnread ? 'semibold' : 'normal'}
                    color={isUnread ? 'fg' : 'fg.muted'}
                    lineClamp={compact ? 3 : undefined}
                  >
                    {displayDetail}
                  </Text>
                  <Text
                    textStyle="xs"
                    fontWeight={isUnread ? 'semibold' : 'normal'}
                    color={isUnread ? 'blue.600' : 'fg.muted'}
                    _dark={{ color: isUnread ? 'blue.400' : 'fg.muted' }}
                  >
                    {format.relativeTime(new Date(item.createdAt), new Date())}
                  </Text>
                </Stack>
              </Flex>
            </button>
          </Box>

          <Flex align="center" gap="1.5" flexShrink={0}>
            <Menu.Root positioning={{ placement: 'bottom-end' }}>
              <Menu.Trigger asChild>
                <IconButton
                  type="button"
                  size="xs"
                  variant="ghost"
                  borderRadius="9999px"
                  aria-label={t('preferences')}
                  opacity={{ base: 1, md: 0 }}
                  _groupHover={{ opacity: 1 }}
                  _focusVisible={{ opacity: 1 }}
                >
                  <MoreHorizontal size={16} />
                </IconButton>
              </Menu.Trigger>
              <Portal>
                <Menu.Positioner>
                  <Menu.Content boxShadow="overlayPanel" minW="160px" p="1">
                    {isUnread && onMarkRead && (
                      <Menu.Item
                        value="mark-read"
                        layerStyle="interactiveRow"
                        onSelect={() => onMarkRead(item)}
                      >
                        <Check size={14} />
                        <Menu.ItemText>{t('markRead')}</Menu.ItemText>
                      </Menu.Item>
                    )}
                    <Menu.Item
                      value="archive"
                      layerStyle="interactiveRow"
                      onSelect={() => onArchive(item)}
                    >
                      <Archive size={14} />
                      <Menu.ItemText>{t('archive')}</Menu.ItemText>
                    </Menu.Item>
                  </Menu.Content>
                </Menu.Positioner>
              </Portal>
            </Menu.Root>

            <Box
              w="10px"
              h="10px"
              minW="10px"
              borderRadius="9999px"
              bg={isUnread ? 'blue.solid' : 'transparent'}
              flexShrink={0}
              aria-hidden
            />
          </Flex>
        </Flex>
      </Tooltip.Trigger>
      <Portal>
        <Tooltip.Positioner>
          <Tooltip.Content maxW="280px" p="2.5" boxShadow="overlayPanel">
            <Stack gap="1">
              <Text textStyle="xs" fontWeight="bold">
                {item.title}
              </Text>
              {item.body !== item.title && (
                <Text textStyle="xs" lineClamp={2}>
                  {item.body}
                </Text>
              )}
            </Stack>
          </Tooltip.Content>
        </Tooltip.Positioner>
      </Portal>
    </Tooltip.Root>
  );
}
