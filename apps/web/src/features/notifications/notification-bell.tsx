'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Flex,
  Heading,
  IconButton,
  Popover,
  Portal,
  Stack,
  Text,
} from '@chakra-ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  NOTIFICATION_NAMESPACE,
  NotificationSocketEvent,
} from '@researchos/chat';
import { Bell, CheckCheck, Settings } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { io } from 'socket.io-client';
import NextLink from '@/components/ui/link';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { useSession } from '@/features/identity';
import { useRouter } from '@/i18n/navigation';
import {
  notificationsControllerArchive,
  notificationsControllerList,
  notificationsControllerRead,
  notificationsControllerReadAll,
  notificationsControllerUnread,
} from '@/lib/api';
import type { NotificationDto } from '@/lib/api/models';
import { NotificationItemRow } from './notification-item-row';
import { NotificationPreferencesModal } from './notification-preferences-modal';

const TOAST_THROTTLE_MS = 4000;

export function notificationQueryKey(userId: string) {
  return ['notification-inbox', userId] as const;
}

function isSafeRelativeLink(link: string): boolean {
  return link.startsWith('/') && !link.startsWith('//') && !link.includes('\\');
}

export function NotificationBell() {
  const t = useTranslations('notifications');
  const router = useRouter();
  const { showSnackbar } = useSnackbar();
  const { user } = useSession();
  const userId = user?.id;
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [prefsOpen, setPrefsOpen] = useState(false);
  const lastToastAtRef = useRef(0);

  const baseKey = notificationQueryKey(userId ?? '');

  const unread = useQuery({
    queryKey: [...baseKey, 'unread'],
    queryFn: () => notificationsControllerUnread(),
    enabled: Boolean(userId),
  });

  const dropdownList = useQuery({
    queryKey: [...baseKey, 'dropdown', filter],
    queryFn: () =>
      notificationsControllerList({
        page: 1,
        limit: 12,
        ...(filter === 'unread' ? { unreadOnly: true } : {}),
      }),
    enabled: Boolean(userId) && open,
  });

  const action = useMutation({
    mutationFn: (operation: () => Promise<unknown>) => operation(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: baseKey }),
  });

  useEffect(() => {
    if (!userId) return;
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
    const socket = io(apiUrl.replace(/\/+$/, '') + NOTIFICATION_NAMESPACE, {
      withCredentials: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10_000,
    });
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: baseKey });
    };
    const handleCreated = async () => {
      refresh();
      const now = Date.now();
      if (now - lastToastAtRef.current < TOAST_THROTTLE_MS) return;
      lastToastAtRef.current = now;
      try {
        const latestPage = await notificationsControllerList({
          page: 1,
          limit: 1,
        });
        const latest = latestPage.items[0];
        if (!latest) return;
        const text =
          latest.body && latest.body !== latest.title
            ? latest.body
            : latest.title;
        showSnackbar({
          severity: 'info',
          message: text,
          actionLabel: t('viewAction'),
          onAction: () => {
            if (!latest.readAt) {
              void notificationsControllerRead(latest.id).then(refresh);
            }
            if (isSafeRelativeLink(latest.link)) {
              router.push(latest.link);
            }
          },
        });
      } catch {
        // Ignore toast fetch error; badge already invalidated.
      }
    };
    socket.on(NotificationSocketEvent.READY, refresh);
    socket.on(NotificationSocketEvent.CREATED, handleCreated);
    return () => {
      socket.disconnect();
    };
  }, [baseKey, queryClient, router, showSnackbar, t, userId]);

  if (!userId) return null;
  const count = unread.data?.count ?? 0;

  function handleOpenNotification(item: NotificationDto) {
    setOpen(false);
    action.mutate(async () => {
      if (!item.readAt) await notificationsControllerRead(item.id);
      if (isSafeRelativeLink(item.link)) {
        router.push(item.link);
      }
    });
  }

  return (
    <>
      <Popover.Root
        open={open}
        onOpenChange={(details) => setOpen(details.open)}
        positioning={{ placement: 'bottom-end', gutter: 8 }}
      >
        <Popover.Trigger asChild>
          <IconButton
            type="button"
            size="sm"
            variant="ghost"
            position="relative"
            data-header-icon="compact"
            aria-label={t('bell', { count })}
            title={t('title')}
          >
            <Bell aria-hidden />
            {count > 0 && (
              <Box position="absolute" top="0" insetEnd="0" aria-hidden>
                <Badge colorPalette="blue" size="xs">
                  {count > 99 ? '99+' : count}
                </Badge>
              </Box>
            )}
          </IconButton>
        </Popover.Trigger>

        <Portal>
          <Popover.Positioner>
            <Popover.Content
              w={{ base: 'calc(100vw - 24px)', sm: '390px' }}
              maxW="400px"
              p="0"
              borderRadius="12px"
              boxShadow="overlayPanel"
              overflow="hidden"
            >
              <Stack gap="0">
                <Flex
                  align="center"
                  justify="space-between"
                  px="4"
                  pt="3.5"
                  pb="2"
                >
                  <Heading as="h2" size="md">
                    {t('title')}
                  </Heading>
                  <Flex align="center" gap="1">
                    {count > 0 && (
                      <IconButton
                        type="button"
                        size="xs"
                        variant="ghost"
                        borderRadius="9999px"
                        aria-label={t('readAll')}
                        title={t('readAll')}
                        disabled={action.isPending}
                        onClick={() =>
                          action.mutate(notificationsControllerReadAll)
                        }
                      >
                        <CheckCheck size={16} />
                      </IconButton>
                    )}
                    <IconButton
                      type="button"
                      size="xs"
                      variant="ghost"
                      borderRadius="9999px"
                      aria-label={t('preferences')}
                      title={t('preferences')}
                      onClick={() => {
                        setOpen(false);
                        setPrefsOpen(true);
                      }}
                    >
                      <Settings size={16} />
                    </IconButton>
                  </Flex>
                </Flex>

                <Flex gap="2" px="4" pb="2.5">
                  <Button
                    type="button"
                    size="xs"
                    borderRadius="9999px"
                    variant={filter === 'all' ? 'solid' : 'ghost'}
                    colorPalette={filter === 'all' ? 'blue' : undefined}
                    onClick={() => setFilter('all')}
                  >
                    {t('all')}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    borderRadius="9999px"
                    variant={filter === 'unread' ? 'solid' : 'ghost'}
                    colorPalette={filter === 'unread' ? 'blue' : undefined}
                    onClick={() => setFilter('unread')}
                  >
                    {t('unreadTab')}
                  </Button>
                </Flex>

                <Box
                  maxH="400px"
                  overflowY="auto"
                  px="1.5"
                  pb="1.5"
                  borderTopWidth="1px"
                  borderColor="border.subtle"
                >
                  {dropdownList.isPending ? (
                    <Text role="status" p="4" textStyle="sm" color="fg.muted">
                      {t('loading')}
                    </Text>
                  ) : dropdownList.isError ? (
                    <Text role="alert" p="4" textStyle="sm" color="fg.error">
                      {t('loadFailed')}
                    </Text>
                  ) : dropdownList.data.items.length === 0 ? (
                    <Text
                      p="6"
                      textAlign="center"
                      textStyle="sm"
                      color="fg.muted"
                    >
                      {filter === 'unread' ? t('emptyUnread') : t('empty')}
                    </Text>
                  ) : (
                    <Stack gap="0.5" pt="1.5">
                      {dropdownList.data.items.map((item) => (
                        <NotificationItemRow
                          key={item.id}
                          item={item}
                          compact
                          disabled={action.isPending}
                          onOpen={handleOpenNotification}
                          onMarkRead={(target) =>
                            action.mutate(() =>
                              notificationsControllerRead(target.id),
                            )
                          }
                          onArchive={(target) =>
                            action.mutate(() =>
                              notificationsControllerArchive(target.id),
                            )
                          }
                        />
                      ))}
                    </Stack>
                  )}
                </Box>

                <Box borderTopWidth="1px" borderColor="border.subtle" p="2">
                  <Button
                    asChild
                    size="sm"
                    variant="ghost"
                    w="full"
                    colorPalette="blue"
                    onClick={() => setOpen(false)}
                  >
                    <NextLink href="/notifications">{t('seeAll')}</NextLink>
                  </Button>
                </Box>
              </Stack>
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      </Popover.Root>

      <NotificationPreferencesModal
        open={prefsOpen}
        onClose={() => setPrefsOpen(false)}
        queryKey={baseKey}
        userId={userId}
      />
    </>
  );
}
