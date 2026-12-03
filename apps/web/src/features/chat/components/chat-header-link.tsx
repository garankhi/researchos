'use client';

import { Badge, Box, IconButton } from '@chakra-ui/react';
import { useQueryClient } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useRef } from 'react';
import NextLink from '@/components/ui/link';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { useSession } from '@/features/identity';
import { usePathname, useRouter } from '@/i18n/navigation';
import {
  getChatControllerListConversationsQueryKey,
  useChatControllerListConversations,
} from '@/lib/api';
import { useChatSocket } from '../hooks/use-chat-socket';
import type { ChatMessagePayload } from '../types';

const TOAST_THROTTLE_MS = 4000;

export function ChatHeaderLink() {
  const t = useTranslations('nav');
  const tChat = useTranslations('chat');
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { showSnackbar } = useSnackbar();
  const { user } = useSession();
  const userId = user?.id;
  const lastToastAtRef = useRef(0);

  const listKey = getChatControllerListConversationsQueryKey({
    includeArchived: false,
  });

  const conversations = useChatControllerListConversations(
    { includeArchived: false },
    {
      query: {
        enabled: Boolean(userId),
        staleTime: 15_000,
      },
    },
  );

  const unreadCount = useMemo(
    () =>
      (conversations.data ?? []).reduce(
        (sum, conv) => sum + (conv.unreadCount ?? 0),
        0,
      ),
    [conversations.data],
  );

  const handlers = useMemo(
    () => ({
      onConversationUpdated: () => {
        void queryClient.invalidateQueries({ queryKey: listKey });
      },
      onMessageCreated: (msg: ChatMessagePayload) => {
        void queryClient.invalidateQueries({ queryKey: listKey });
        if (!userId || msg.senderId === userId) return;
        if (pathname === `/chat/${msg.conversationId}`) return;
        const now = Date.now();
        if (now - lastToastAtRef.current < TOAST_THROTTLE_MS) return;
        lastToastAtRef.current = now;
        const sender = msg.sender?.fullName ?? tChat('title');
        const preview = msg.body
          .replace(/@\[([^\]]+)\](?:\([0-9a-f-]{36}\))?/gi, '@$1')
          .trim();
        const text = preview
          ? `${sender}: ${preview.length > 60 ? `${preview.slice(0, 57)}...` : preview}`
          : tChat('newMessageToast', { sender });
        showSnackbar({
          severity: 'info',
          message: text,
          actionLabel: tChat('viewAction'),
          onAction: () => router.push(`/chat/${msg.conversationId}`),
        });
      },
    }),
    [listKey, pathname, queryClient, router, showSnackbar, tChat, userId],
  );

  useChatSocket({
    enabled: Boolean(userId),
    handlers,
  });

  return (
    <IconButton
      asChild
      variant="ghost"
      size="sm"
      position="relative"
      data-header-icon="compact"
      aria-label={
        unreadCount > 0
          ? t('messagesUnread', { count: unreadCount })
          : t('messages')
      }
      title={t('messages')}
    >
      <NextLink
        href="/chat"
        aria-current={pathname.startsWith('/chat') ? 'page' : undefined}
      >
        <Mail aria-hidden />
        {unreadCount > 0 && (
          <Box position="absolute" top="0" insetEnd="0" aria-hidden>
            <Badge colorPalette="blue" size="xs">
              {unreadCount > 99 ? '99+' : unreadCount}
            </Badge>
          </Box>
        )}
      </NextLink>
    </IconButton>
  );
}
