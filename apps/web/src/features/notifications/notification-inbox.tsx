'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Box,
  Button,
  Container,
  Flex,
  Heading,
  Stack,
  Text,
} from '@chakra-ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { FieldError } from '@/components/ui/feedback';
import { useSession } from '@/features/identity';
import { useRouter } from '@/i18n/navigation';
import {
  notificationsControllerArchive,
  notificationsControllerList,
  notificationsControllerRead,
  notificationsControllerReadAll,
  notificationsControllerUpdatePreferences,
} from '@/lib/api';
import type { NotificationDto } from '@/lib/api/models';
import { notificationQueryKey } from './notification-bell';
import { NotificationItemRow } from './notification-item-row';
import { NotificationPreferencesModal } from './notification-preferences-modal';

export function NotificationInbox() {
  const t = useTranslations('notifications');
  const locale = useLocale();
  const { user } = useSession();
  const userId = user?.id ?? '';
  const router = useRouter();
  const queryClient = useQueryClient();
  const key = notificationQueryKey(userId);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [showPreferences, setShowPreferences] = useState(false);
  const [error, setError] = useState(false);

  const items = useQuery({
    queryKey: [...key, 'items', filter, page],
    queryFn: () =>
      notificationsControllerList({
        page,
        limit: 20,
        ...(filter === 'unread' ? { unreadOnly: true } : {}),
      }),
    enabled: Boolean(userId),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: key });
  const action = useMutation({
    mutationFn: (operation: () => Promise<unknown>) => operation(),
    onSuccess: () => {
      setError(false);
      return refresh();
    },
    onError: () => setError(true),
  });

  // The copy of a notification follows the locale the reader uses in the
  // app, so the language they browse in is the language they are told in.
  const syncedLocale = useRef<string | null>(null);
  useEffect(() => {
    if (!userId) return;
    const preference = locale === 'vi' ? 'vi' : 'en';
    if (syncedLocale.current === preference) return;
    syncedLocale.current = preference;
    notificationsControllerUpdatePreferences({ locale: preference }).catch(
      () => {
        // The stored locale only picks the copy of a future notification.
        syncedLocale.current = null;
      },
    );
  }, [locale, userId]);

  function open(notification: NotificationDto) {
    action.mutate(async () => {
      if (!notification.readAt)
        await notificationsControllerRead(notification.id);
      if (
        notification.link.startsWith('/') &&
        !notification.link.startsWith('//') &&
        !notification.link.includes('\\')
      ) {
        router.push(notification.link);
      }
    });
  }

  return (
    <Container as="main" maxW="3xl" py="6">
      <Stack gap="4">
        <Flex justify="space-between" align="center" wrap="wrap" gap="3">
          <Heading as="h1" size="xl">
            {t('title')}
          </Heading>
          <Flex gap="2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowPreferences(true)}
            >
              {t('preferences')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={action.isPending}
              onClick={() => action.mutate(notificationsControllerReadAll)}
            >
              {t('readAll')}
            </Button>
          </Flex>
        </Flex>

        <Flex gap="2">
          <Button
            type="button"
            size="xs"
            rounded="full"
            variant={filter === 'all' ? 'solid' : 'outline'}
            colorPalette={filter === 'all' ? 'blue' : undefined}
            onClick={() => {
              setFilter('all');
              setPage(1);
            }}
          >
            {t('all')}
          </Button>
          <Button
            type="button"
            size="xs"
            rounded="full"
            variant={filter === 'unread' ? 'solid' : 'outline'}
            colorPalette={filter === 'unread' ? 'blue' : undefined}
            onClick={() => {
              setFilter('unread');
              setPage(1);
            }}
          >
            {t('unreadTab')}
          </Button>
        </Flex>

        {error && <FieldError>{t('actionFailed')}</FieldError>}

        {items.isPending ? (
          <Text role="status">{t('loading')}</Text>
        ) : items.isError ? (
          <Text role="alert">{t('loadFailed')}</Text>
        ) : items.data.items.length === 0 ? (
          <Box borderWidth="1px" bg="bg.panel" p="6" rounded="lg">
            <Text color="fg.muted" textAlign="center">
              {filter === 'unread' ? t('emptyUnread') : t('empty')}
            </Text>
          </Box>
        ) : (
          <Stack
            gap="0"
            borderWidth="1px"
            bg="bg.panel"
            rounded="lg"
            overflow="hidden"
            divideY="1px"
          >
            {items.data.items.map((item) => (
              <NotificationItemRow
                key={item.id}
                item={item}
                disabled={action.isPending}
                onOpen={open}
                onMarkRead={(target) =>
                  action.mutate(() => notificationsControllerRead(target.id))
                }
                onArchive={(target) =>
                  action.mutate(async () => {
                    await notificationsControllerArchive(target.id);
                    if (page > 1 && items.data.items.length === 1)
                      setPage(page - 1);
                  })
                }
              />
            ))}
          </Stack>
        )}

        {items.data && (items.data.meta.hasNextPage || page > 1) && (
          <Flex justify="space-between" gap="2">
            <Button
              size="sm"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              {t('previous')}
            </Button>
            <Button
              size="sm"
              disabled={!items.data.meta.hasNextPage}
              onClick={() => setPage(page + 1)}
            >
              {t('next')}
            </Button>
          </Flex>
        )}
      </Stack>

      <NotificationPreferencesModal
        open={showPreferences}
        onClose={() => setShowPreferences(false)}
        queryKey={key}
        userId={userId}
      />
    </Container>
  );
}
