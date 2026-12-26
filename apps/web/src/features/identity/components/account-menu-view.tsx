'use client';

import { Avatar, Button, Icon, Menu, Portal } from '@chakra-ui/react';
import { BadgeCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import NextLink from '@/components/ui/link';
import { resolveApiUrl } from '@/lib/api-url';
import type { CurrentUser } from '../types';

const HOVER_CLOSE_DELAY_MS = 150;

/**
 * The picture of the account in the header.
 *
 * The avatar of the signed-in researcher is served by the API under the
 * session cookie, so it is a path resolved against the API origin — never
 * a bucket URL. A signed-out visitor has no account and therefore no
 * picture, so the placeholder is all there is to show.
 *
 * The fallback is the person icon rather than the initials. The button
 * that holds the picture is named by its own label, and initials drawn
 * inside it would be a second, visible name for the button — a name that
 * its label does not carry.
 */
export function AccountAvatar({
  avatarUrl,
  fullName,
}: {
  /** The path of the avatar, or `null` when there is none. */
  avatarUrl?: string | null;
  /** The account's name, used as the alternative text of the picture. */
  fullName?: string;
}) {
  return (
    <Avatar.Root size="full">
      {avatarUrl ? (
        <Avatar.Image
          src={resolveApiUrl(avatarUrl) ?? ''}
          alt={fullName ?? ''}
        />
      ) : null}
      <Avatar.Fallback />
    </Avatar.Root>
  );
}

export function AccountMenuView({
  user,
  isLoggingOut,
  onLogout,
}: {
  user: Pick<CurrentUser, 'fullName' | 'avatarUrl'>;
  isLoggingOut: boolean;
  onLogout: () => void;
}) {
  const t = useTranslations('nav');
  const label = t('accountOfCurrentUser', { name: user.fullName });
  const [openMode, setOpenMode] = useState<'hover' | 'trigger' | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => () => clearTimeout(closeTimer.current), []);

  function cancelHoverClose() {
    clearTimeout(closeTimer.current);
  }

  function scheduleHoverClose() {
    cancelHoverClose();
    closeTimer.current = setTimeout(() => {
      if (menu.current?.contains(document.activeElement)) return;
      setOpenMode((mode) => (mode === 'hover' ? null : mode));
    }, HOVER_CLOSE_DELAY_MS);
  }

  return (
    <Menu.Root
      open={openMode !== null}
      // Keyboard opening finds the first enabled item during the transition.
      lazyMount={false}
      unmountOnExit={false}
      onOpenChange={({ open }) => {
        cancelHoverClose();
        setOpenMode(open ? 'trigger' : null);
      }}
      positioning={{ placement: 'bottom-end', gutter: 10 }}
    >
      <Menu.Trigger asChild>
        <Button
          variant="ghost"
          boxSize="11"
          minW="11"
          p="0"
          aria-label={label}
          onPointerMove={(event) => {
            cancelHoverClose();
            if (event.pointerType === 'mouse') {
              setOpenMode((mode) => mode ?? 'hover');
            }
          }}
          onPointerLeave={scheduleHoverClose}
          onClickCapture={(event) => {
            if (openMode === 'hover') {
              event.preventDefault();
              setOpenMode('trigger');
              menu.current?.focus();
            }
          }}
        >
          <AccountAvatar avatarUrl={user.avatarUrl} fullName={user.fullName} />
        </Button>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content
            ref={menu}
            minW="min(14.5rem, 90vw)"
            p="0"
            fontFamily="sans"
            boxShadow="overlayPanel"
            onPointerEnter={cancelHoverClose}
            onPointerLeave={scheduleHoverClose}
          >
            <Menu.Item
              value="verify-affiliation"
              disabled
              px="6"
              py="4"
              textStyle="sm"
            >
              <Icon as={BadgeCheck} color="blue.solid" aria-hidden />
              {t('verifyAffiliation')}
            </Menu.Item>
            <Menu.Separator my="0" />
            <Menu.Item
              value="my-profile"
              asChild
              layerStyle="interactiveRow"
              px="6"
              py="4"
              textStyle="sm"
            >
              <NextLink href="/profile/my-profile">{t('yourProfile')}</NextLink>
            </Menu.Item>
            <Menu.Item
              value="assistant"
              asChild
              layerStyle="interactiveRow"
              px="6"
              py="4"
              textStyle="sm"
            >
              <NextLink href="/assistant">{t('assistant')}</NextLink>
            </Menu.Item>
            <Menu.Item value="saved-list" disabled px="6" py="4" textStyle="sm">
              {t('savedList')}
            </Menu.Item>
            <Menu.Separator my="0" />
            <Menu.Item value="settings" disabled px="6" py="4" textStyle="sm">
              {t('settings')}
            </Menu.Item>
            <Menu.Item
              value="help-center"
              disabled
              px="6"
              py="4"
              textStyle="sm"
            >
              {t('helpCenter')}
            </Menu.Item>
            <Menu.Separator my="0" />
            <Menu.Item
              value="logout"
              disabled={isLoggingOut}
              onSelect={onLogout}
              layerStyle="interactiveRow"
              px="6"
              py="4"
              textStyle="sm"
            >
              {t('logout')}
            </Menu.Item>
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
}
