'use client';

import {
  Button,
  Checkbox,
  CloseButton,
  Dialog,
  NativeSelect,
  Portal,
  Stack,
  Switch,
  Text,
  chakra,
} from '@chakra-ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { FieldError } from '@/components/ui/feedback';
import {
  notificationsControllerPreferences,
  notificationsControllerUpdatePreferences,
} from '@/lib/api';
import type {
  NotificationType,
  UpdateNotificationPreferencesDto,
} from '@/lib/api/models';
import { browserPushConfigured, registerBrowserPush } from './browser-push';

const FALLBACK_TIMEZONES = [
  'Asia/Ho_Chi_Minh',
  'Asia/Bangkok',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Shanghai',
  'Europe/London',
  'Europe/Paris',
  'America/New_York',
  'America/Los_Angeles',
  'UTC',
];

export function NotificationPreferencesModal({
  open,
  onClose,
  queryKey,
  userId,
}: {
  open: boolean;
  onClose: () => void;
  queryKey: readonly string[];
  userId: string;
}) {
  const t = useTranslations('notifications');
  const locale = useLocale();
  const queryClient = useQueryClient();
  const [error, setError] = useState(false);

  const preferences = useQuery({
    queryKey: [...queryKey, 'preferences'],
    queryFn: () => notificationsControllerPreferences(),
    enabled: Boolean(userId) && open,
  });

  const action = useMutation({
    mutationFn: (operation: () => Promise<unknown>) => operation(),
    onSuccess: () => {
      setError(false);
      return queryClient.invalidateQueries({ queryKey });
    },
    onError: () => setError(true),
  });

  const timezones = useMemo(() => {
    const supported =
      typeof Intl !== 'undefined' && 'supportedValuesOf' in Intl
        ? Intl.supportedValuesOf('timeZone')
        : FALLBACK_TIMEZONES;
    const current = preferences.data?.timezone;
    const list = new Set<string>(['Asia/Ho_Chi_Minh', ...supported]);
    if (current) list.add(current);
    return Array.from(list);
  }, [preferences.data?.timezone]);

  function updatePreferences(values: UpdateNotificationPreferencesDto) {
    action.mutate(() => notificationsControllerUpdatePreferences(values));
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(details) => {
        if (!details.open) onClose();
      }}
      size="md"
      scrollBehavior="inside"
    >
      <Portal>
        <Dialog.Backdrop bg="drawerBackdrop" />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>{t('preferences')}</Dialog.Title>
              <Dialog.CloseTrigger asChild>
                <CloseButton size="sm" />
              </Dialog.CloseTrigger>
            </Dialog.Header>
            <Dialog.Body pb="6">
              {error && (
                <Stack mb="3">
                  <FieldError>{t('actionFailed')}</FieldError>
                </Stack>
              )}
              {preferences.isPending ? (
                <Text role="status">{t('loading')}</Text>
              ) : preferences.isError ? (
                <Text role="alert">{t('loadFailed')}</Text>
              ) : (
                <Stack gap="5">
                  <Switch.Root
                    checked={preferences.data.pushEnabled}
                    disabled={action.isPending}
                    onCheckedChange={({ checked }) =>
                      updatePreferences({ pushEnabled: checked })
                    }
                  >
                    <Switch.HiddenInput />
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                    <Switch.Label>{t('push')}</Switch.Label>
                  </Switch.Root>

                  {browserPushConfigured && (
                    <Button
                      size="sm"
                      alignSelf="start"
                      variant="outline"
                      disabled={action.isPending}
                      onClick={() =>
                        action.mutate(() => registerBrowserPush(locale))
                      }
                    >
                      {t('registerDevice')}
                    </Button>
                  )}

                  <Stack gap="1.5">
                    <chakra.label
                      htmlFor="notification-modal-timezone"
                      fontWeight="medium"
                      textStyle="sm"
                    >
                      {t('timezone')}
                    </chakra.label>
                    <NativeSelect.Root size="sm" disabled={action.isPending}>
                      <NativeSelect.Field
                        id="notification-modal-timezone"
                        value={preferences.data.timezone}
                        onChange={(e) => {
                          const nextTz = e.currentTarget.value;
                          if (nextTz && nextTz !== preferences.data?.timezone) {
                            updatePreferences({ timezone: nextTz });
                          }
                        }}
                      >
                        {timezones.map((tz) => (
                          <option key={tz} value={tz}>
                            {tz}
                          </option>
                        ))}
                      </NativeSelect.Field>
                      <NativeSelect.Indicator />
                    </NativeSelect.Root>
                  </Stack>

                  <chakra.fieldset disabled={action.isPending}>
                    <Text
                      as="legend"
                      fontWeight="semibold"
                      textStyle="sm"
                      mb="2"
                    >
                      {t('mutedTypes')}
                    </Text>
                    <Stack gap="2">
                      {(Object.keys(t.raw('types')) as NotificationType[]).map(
                        (type) => (
                          <Checkbox.Root
                            key={type}
                            size="sm"
                            checked={preferences.data.mutedTypes.includes(type)}
                            disabled={action.isPending}
                            onCheckedChange={({ checked }) => {
                              const current = preferences.data.mutedTypes;
                              updatePreferences({
                                mutedTypes:
                                  checked === true
                                    ? [...current, type]
                                    : current.filter((item) => item !== type),
                              });
                            }}
                          >
                            <Checkbox.HiddenInput />
                            <Checkbox.Control>
                              <Checkbox.Indicator />
                            </Checkbox.Control>
                            <Checkbox.Label>
                              {t(`types.${type}`)}
                            </Checkbox.Label>
                          </Checkbox.Root>
                        ),
                      )}
                    </Stack>
                  </chakra.fieldset>
                </Stack>
              )}
            </Dialog.Body>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
