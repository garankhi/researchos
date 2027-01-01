'use client';

import {
  Box,
  Button,
  Dialog,
  Drawer,
  Flex,
  Heading,
  IconButton,
  Menu,
  Portal,
  Progress,
  Stack,
  Text,
} from '@chakra-ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  History,
  Library,
  MessageSquare,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { ErrorState } from '@/components/ui/feedback';
import LocalLink from '@/components/ui/link';
import { FormSubmitButton, FormTextField } from '@/components/ui/form';
import { useSession } from '@/features/identity';
import {
  assistantClient,
  type Conversation,
  type Usage,
} from './assistant-client';
import {
  AssistantAccess,
  UsageAdvisory,
  useAssistantUsage,
} from './assistant-access';
import { AssistantSkeleton } from './assistant-skeleton';
import { AssistantThread } from './assistant-thread';

type Action = 'create' | 'rename' | 'delete' | 'archive' | 'restore';

export function AssistantPage() {
  const { user } = useSession();
  return user ? <Workspace key={user.id} account={user.id} /> : null;
}

function SidebarUsage({ stats }: { stats: Usage }) {
  const t = useTranslations('assistant');
  const format = useFormatter();
  const [expanded, setExpanded] = useState(Boolean(stats.costAlertReached));
  const hasMonthly = stats.monthlyLimit != null && stats.monthlyUsed != null;
  const ratio =
    hasMonthly && stats.monthlyLimit! > 0
      ? Math.min(1, stats.monthlyUsed! / stats.monthlyLimit!)
      : 0;
  const hasDetails =
    stats.inputTokens > 0 ||
    stats.outputTokens > 0 ||
    stats.estimatedUsd != null ||
    stats.unknownCalls > 0 ||
    stats.unpricedCalls > 0;
  if (!hasMonthly && !hasDetails) return null;
  return (
    <Stack
      borderTopWidth="1px"
      borderColor="border.subtle"
      pt="3"
      gap="2"
      fontSize="xs"
      color="fg.muted"
      maxH="45%"
      overflowY="auto"
    >
      {hasMonthly && (
        <Stack gap="1.5">
          <Flex justify="space-between" align="baseline" gap="2">
            <Text color="fg" fontWeight="medium" truncate>
              {t('monthlyUsage', {
                used: stats.monthlyUsed!,
                limit: stats.monthlyLimit!,
              })}
            </Text>
          </Flex>
          <Progress.Root
            value={Math.min(stats.monthlyUsed!, stats.monthlyLimit!)}
            max={Math.max(1, stats.monthlyLimit!)}
            size="xs"
            colorPalette={ratio >= 0.8 ? 'orange' : 'blue'}
          >
            <Progress.Track>
              <Progress.Range />
            </Progress.Track>
          </Progress.Root>
        </Stack>
      )}
      {hasDetails && (
        <Stack gap="1">
          <Button
            type="button"
            variant="plain"
            size="xs"
            h="auto"
            px="0"
            py="0.5"
            justifyContent="space-between"
            color="fg.muted"
            _hover={{ color: 'fg' }}
            aria-expanded={expanded}
            onClick={() => setExpanded((current) => !current)}
          >
            <Text>{t('ui.usageDetails')}</Text>
            {expanded ? (
              <ChevronDown size={13} aria-hidden />
            ) : (
              <ChevronRight size={13} aria-hidden />
            )}
          </Button>
          {expanded && (
            <Stack gap="0.5" pt="1">
              <Text fontWeight="medium" color="fg">
                {t('usage')}
              </Text>
              <Text fontVariantNumeric="tabular-nums">
                {t('tokens', {
                  input: stats.inputTokens,
                  output: stats.outputTokens,
                })}
              </Text>
              {stats.estimatedUsd != null && (
                <Text>
                  {t(
                    stats.unknownCalls || stats.unpricedCalls
                      ? 'partialCost'
                      : 'cost',
                    {
                      amount: format.number(stats.estimatedUsd, {
                        maximumSignificantDigits: 6,
                      }),
                    },
                  )}
                </Text>
              )}
              {stats.estimatedUsd == null &&
                !!(stats.unknownCalls || stats.unpricedCalls) && (
                  <Text>{t('missingCost')}</Text>
                )}
              {!!stats.unpricedCalls && (
                <Text>{t('unpriced', { count: stats.unpricedCalls })}</Text>
              )}
              {!!stats.unknownCalls && (
                <Text>{t('unknown', { count: stats.unknownCalls })}</Text>
              )}
            </Stack>
          )}
        </Stack>
      )}
    </Stack>
  );
}

function Workspace({ account }: { account: string }) {
  const t = useTranslations('assistant');
  const client = useQueryClient();
  const { showSnackbar } = useSnackbar();
  const key = ['assistant', account, 'sidebar'];
  const list = useQuery({
    queryKey: [...key, 'list'],
    queryFn: ({ signal }) => assistantClient.list(signal),
    gcTime: 0,
  });
  const usage = useAssistantUsage(account);
  const [activeId, setActiveId] = useState<string>();
  const [drawer, setDrawer] = useState(false);
  const [archived, setArchived] = useState(false);
  // Keep a background history refresh from changing the target of a confirmation.
  const [confirmation, setDialog] = useState<{
    action: 'rename' | 'delete';
    row: Conversation;
  }>();
  const dialog = confirmation?.action;
  const form = useForm<{ title: string }>({ defaultValues: { title: '' } });
  const rows = list.data?.filter((row) => row.archived === archived) ?? [];
  const active = rows.find((row) => row.id === activeId) ?? rows[0];
  const change = useMutation({
    mutationFn: async ({
      action,
      row,
      title,
    }: {
      action: Action;
      row?: Conversation;
      title?: string;
    }) => {
      if (action === 'create') return assistantClient.create(t('newTitle'));
      if (!row) throw new Error('missing_conversation');
      if (action === 'delete') {
        await assistantClient.remove(row.id);
        return null;
      }
      return assistantClient.update(
        row.id,
        action === 'rename' ? { title } : { archived: action === 'archive' },
      );
    },
    onSuccess: async (saved, { row }) => {
      await client.cancelQueries({ queryKey: [...key, 'list'] });
      client.setQueryData<Conversation[]>([...key, 'list'], (current = []) => {
        const others = current.filter((item) => item.id !== row?.id);
        return saved ? [saved, ...others] : others;
      });
      setDialog(undefined);
      setDrawer(false);
      if (saved) {
        setActiveId(saved.id);
        setArchived(saved.archived);
      } else setActiveId(undefined);
      showSnackbar({ message: t('saved'), severity: 'success' });
    },
    onError: () => showSnackbar({ message: t('failure'), severity: 'error' }),
  });
  if (!list.data || !usage.data) {
    return list.isError || usage.isError ? (
      <ErrorState
        title={t('loadError')}
        onRetry={() => {
          void list.refetch();
          void usage.refetch();
        }}
      />
    ) : (
      <AssistantSkeleton />
    );
  }
  const stats = usage.data;
  const access = {
    checking: usage.isFetching,
    onCheck: () => void usage.refetch(),
  };
  const create = (
    <Button
      variant="outline"
      onClick={() => change.mutate({ action: 'create' })}
      disabled={change.isPending || !!stats.blockedReason}
    >
      <Plus />
      {t('create')}
    </Button>
  );
  const sidebar = (
    <Stack gap="2" h="full">
      {create}
      <Flex gap="1" my="3">
        {([false, true] as const).map((value) => (
          <Button
            key={String(value)}
            variant={archived === value ? 'subtle' : 'ghost'}
            size="xs"
            flex="1"
            aria-pressed={archived === value}
            onClick={() => {
              setArchived(value);
              setActiveId(undefined);
            }}
          >
            {t(value ? 'archives' : 'history')}
          </Button>
        ))}
      </Flex>
      <Stack gap="1" overflowY="auto" flex="1">
        {rows.map((row) => (
          <Button
            key={row.id}
            variant="ghost"
            layerStyle="interactiveRow"
            justifyContent="start"
            aria-current={active?.id === row.id ? 'page' : undefined}
            bg={active?.id === row.id ? 'bg.emphasized' : undefined}
            onClick={() => {
              setActiveId(row.id);
              setDrawer(false);
            }}
          >
            <MessageSquare />
            <Text truncate>{row.title}</Text>
          </Button>
        ))}
        {!rows.length && (
          <Text color="fg.muted" p="2">
            {t('empty')}
          </Text>
        )}
      </Stack>
      <SidebarUsage stats={stats} />
    </Stack>
  );
  return (
    <Flex
      as="main"
      h={{ base: 'calc(100dvh - 109px)', lg: 'calc(100dvh - 67px)' }}
      minH="320px"
      bg="bg.panel"
      fontSize="sm"
    >
      <Box
        as="aside"
        bg="bg.subtle"
        borderRightWidth="1px"
        w="274px"
        p="4"
        pb="16"
        hideBelow="lg"
      >
        {sidebar}
      </Box>
      <Flex direction="column" flex="1" minW="0">
        <Flex
          align="center"
          borderBottomWidth="1px"
          px={{ base: 2, md: 5 }}
          gap="3"
          minH="58px"
        >
          <IconButton
            hideFrom="lg"
            variant="ghost"
            aria-label={t('history')}
            onClick={() => setDrawer(true)}
          >
            <History />
          </IconButton>
          <Sparkles size={18} aria-hidden />
          <Heading as="h1" size="md" flex="1" truncate>
            {active?.title ?? t('name')}
          </Heading>
          <Button asChild variant="outline" size="sm">
            <LocalLink href="/assistant/research">
              <Library aria-hidden />
              {t('workspace.open')}
            </LocalLink>
          </Button>
          {active && (
            <Menu.Root positioning={{ placement: 'bottom-end' }}>
              <Menu.Trigger asChild>
                <IconButton
                  variant="ghost"
                  aria-label={t('actions')}
                  disabled={change.isPending}
                >
                  <Ellipsis />
                </IconButton>
              </Menu.Trigger>
              <Portal>
                <Menu.Positioner>
                  <Menu.Content boxShadow="overlayPanel">
                    <Menu.Item
                      layerStyle="interactiveRow"
                      value="rename"
                      onSelect={() => {
                        form.reset({ title: active.title });
                        setDialog({ action: 'rename', row: active });
                      }}
                    >
                      <Pencil />
                      {t('rename')}
                    </Menu.Item>
                    <Menu.Item
                      layerStyle="interactiveRow"
                      value="archive"
                      onSelect={() =>
                        change.mutate({
                          action: archived ? 'restore' : 'archive',
                          row: active,
                        })
                      }
                    >
                      {archived ? <ArchiveRestore /> : <Archive />}
                      {t(archived ? 'restore' : 'archive')}
                    </Menu.Item>
                    <Menu.Item
                      layerStyle="interactiveRow"
                      value="delete"
                      color="fg.error"
                      onSelect={() =>
                        setDialog({ action: 'delete', row: active })
                      }
                    >
                      <Trash2 />
                      {t('delete')}
                    </Menu.Item>
                  </Menu.Content>
                </Menu.Positioner>
              </Portal>
            </Menu.Root>
          )}
        </Flex>
        <UsageAdvisory usage={stats} />
        {active ? (
          <AssistantThread
            key={active.id}
            account={account}
            conversation={active}
            usage={stats}
            access={access}
          />
        ) : (
          <Stack
            m="auto"
            align="center"
            textAlign="center"
            gap="4"
            p="6"
            maxW="480px"
          >
            <Box bg="blue.subtle" color="blue.fg" p="3">
              <Sparkles size={26} aria-hidden />
            </Box>
            <Heading size="xl">{t(archived ? 'empty' : 'welcome')}</Heading>
            {stats.blockedReason ? (
              <AssistantAccess reason={stats.blockedReason} {...access} />
            ) : (
              <>
                <Text color="fg.muted">{t(stats.mode)}</Text>
                {create}
              </>
            )}
          </Stack>
        )}
      </Flex>
      <Drawer.Root
        placement="start"
        open={drawer}
        onOpenChange={(e) => setDrawer(e.open)}
      >
        <Portal>
          <Drawer.Backdrop bg="drawerBackdrop" />
          <Drawer.Positioner>
            <Drawer.Content shadow="overlayPanel">
              <Drawer.Header>
                <Drawer.Title>{t('name')}</Drawer.Title>
              </Drawer.Header>
              <Drawer.Body>{sidebar}</Drawer.Body>
              <Drawer.CloseTrigger asChild>
                <IconButton variant="ghost" aria-label={t('close')}>
                  <X />
                </IconButton>
              </Drawer.CloseTrigger>
            </Drawer.Content>
          </Drawer.Positioner>
        </Portal>
      </Drawer.Root>
      {confirmation && dialog && (
        <Dialog.Root
          open
          placement="center"
          onOpenChange={(e) => {
            if (!e.open) setDialog(undefined);
          }}
        >
          <Portal>
            <Dialog.Backdrop />
            <Dialog.Positioner>
              <Dialog.Content shadow="overlayPanel" mx="4">
                <Dialog.Header>
                  <Dialog.Title>{t(dialog)}</Dialog.Title>
                </Dialog.Header>
                <form
                  onSubmit={form.handleSubmit(({ title }) => {
                    if (dialog === 'rename' && !title.trim()) {
                      form.setError('title', { message: 'required' });
                      return;
                    }
                    change.mutate({
                      action: dialog,
                      row: confirmation.row,
                      title: title.trim(),
                    });
                  })}
                >
                  <Dialog.Body>
                    {dialog === 'rename' ? (
                      <FormTextField
                        name="title"
                        control={form.control}
                        label={t('title')}
                        required
                        maxLength={200}
                        resolveFieldError={() => t('required')}
                      />
                    ) : (
                      <Text overflowWrap="anywhere">
                        {t('confirm', { title: confirmation.row.title })}
                      </Text>
                    )}
                  </Dialog.Body>
                  <Dialog.Footer>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setDialog(undefined)}
                    >
                      {t('close')}
                    </Button>
                    <FormSubmitButton
                      mutation={change}
                      label={t(dialog)}
                      colorPalette={dialog === 'delete' ? 'red' : 'blue'}
                    />
                  </Dialog.Footer>
                </form>
              </Dialog.Content>
            </Dialog.Positioner>
          </Portal>
        </Dialog.Root>
      )}
    </Flex>
  );
}
