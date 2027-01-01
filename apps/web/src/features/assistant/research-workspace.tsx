'use client';

import {
  Box,
  Button,
  Flex,
  Heading,
  NativeSelect,
  Stack,
  Tabs,
  Text,
} from '@chakra-ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BookOpen, Library, Plus, Trash2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ErrorState } from '@/components/ui/feedback';
import LocalLink from '@/components/ui/link';
import { useSession } from '@/features/identity';
import { useRouter } from '@/i18n/navigation';
import {
  researchWorkspaceControllerDetail,
  researchWorkspaceControllerRemove,
  researchWorkspaceControllerUnpin,
} from '@/lib/api';
import type { ResearchPaperDto } from '@/lib/api/models';
import {
  AssistantAccess,
  UsageAdvisory,
  useAssistantUsage,
} from './assistant-access';
import {
  LibrarySkeleton,
  WorkspaceCreator,
  WorkspaceDialog,
  libraryKey,
  useLibrary,
} from './workspace-library';
import { PaperHeading } from './ranked-papers';
import { ResearchDiscovery } from './research-discovery';
import { ResearchReview } from './research-review';
import { WorkspaceNotes } from './workspace-notes';

export function ResearchWorkspace() {
  const { user } = useSession();
  return user ? <WorkspaceHome key={user.id} account={user.id} /> : null;
}

function WorkspaceHome({ account }: { account: string }) {
  const t = useTranslations('assistant.workspace');
  const lib = useLibrary(account);
  const router = useRouter();
  const params = useSearchParams();
  const [creating, setCreating] = useState(false);
  const current = params.get('id');
  const selected =
    lib.data?.find((item) => item.id === current) ?? lib.data?.[0];
  const reviewSelection =
    current === selected?.id && params.get('review') === 'selected';
  const select = (id?: string) => {
    setCreating(false);
    router.replace(
      id
        ? '/assistant/research?id=' + encodeURIComponent(id)
        : '/assistant/research',
    );
  };
  return (
    <Box
      as="main"
      bg="bg.subtle"
      minH="calc(100dvh - 109px)"
      pb="20"
      fontSize="sm"
    >
      <Stack maxW="1120px" mx="auto" p={{ base: 3, md: 6 }} gap="5">
        <Button asChild variant="plain" alignSelf="start" px="0" size="sm">
          <LocalLink href="/assistant">
            <ArrowLeft aria-hidden />
            {t('back')}
          </LocalLink>
        </Button>
        <Flex align="center" gap="3" wrap="wrap">
          <Box bg="blue.subtle" color="blue.fg" p="3">
            <Library aria-hidden />
          </Box>
          <Stack gap="1" flex="1" minW="12rem">
            <Heading as="h1" size="xl">
              {t('heading')}
            </Heading>
            <Text color="fg.muted">{t('subtitle')}</Text>
          </Stack>
          {selected && (
            <Button
              variant="outline"
              bg="bg.panel"
              onClick={() => setCreating(true)}
            >
              <Plus aria-hidden />
              {t('create')}
            </Button>
          )}
        </Flex>
        {creating && (
          <WorkspaceDialog
            title={t('create')}
            busy={false}
            onClose={() => setCreating(false)}
          >
            <WorkspaceCreator account={account} onCreated={select} />
          </WorkspaceDialog>
        )}
        {lib.isError ? (
          <ErrorState title={t('failure')} onRetry={() => void lib.refetch()} />
        ) : !lib.data ? (
          <LibrarySkeleton />
        ) : !selected ? (
          <Stack
            maxW="640px"
            bg="bg.panel"
            p="6"
            w="full"
            mx="auto"
            gap="4"
            borderWidth="1px"
          >
            <Heading size="lg">{t('first')}</Heading>
            <Text color="fg.muted">{t('intro')}</Text>
            <WorkspaceCreator account={account} onCreated={select} />
          </Stack>
        ) : (
          <Flex gap="5" direction={{ base: 'column', lg: 'row' }} align="start">
            <Stack as="aside" w="256px" flexShrink="0" hideBelow="lg" gap="1">
              <Text color="fg.muted" fontWeight="medium" mb="1">
                {t('choose')}
              </Text>
              {lib.data.map((row) => (
                <Button
                  key={row.id}
                  justifyContent="start"
                  variant="ghost"
                  layerStyle="interactiveRow"
                  aria-current={selected.id === row.id ? 'page' : undefined}
                  bg={selected.id === row.id ? 'bg.emphasized' : undefined}
                  onClick={() => select(row.id)}
                >
                  <BookOpen aria-hidden />
                  <Text truncate>{row.title}</Text>
                </Button>
              ))}
            </Stack>
            <NativeSelect.Root hideFrom="lg" bg="bg.panel">
              <NativeSelect.Field
                aria-label={t('choose')}
                value={selected.id}
                onChange={(event) => select(event.target.value)}
              >
                {lib.data.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.title}
                  </option>
                ))}
              </NativeSelect.Field>
              <NativeSelect.Indicator />
            </NativeSelect.Root>
            <Stack
              bg="bg.panel"
              borderWidth="1px"
              minW="0"
              w="full"
              p={{ base: 3, md: 6 }}
              gap="5"
              overflowWrap="anywhere"
            >
              <WorkspaceDetail
                key={selected.id + ':' + reviewSelection}
                account={account}
                id={selected.id}
                reviewSelection={reviewSelection}
                onRemove={() => select()}
              />
            </Stack>
          </Flex>
        )}
      </Stack>
    </Box>
  );
}

function WorkspaceDetail({
  account,
  id,
  reviewSelection,
  onRemove,
}: {
  account: string;
  id: string;
  reviewSelection: boolean;
  onRemove: () => void;
}) {
  const t = useTranslations('assistant.workspace');
  const client = useQueryClient();
  const usage = useAssistantUsage(account);
  const blockedReason = usage.data?.blockedReason;
  const [question, setQuestion] = useState('');
  const [deleting, setDeleting] = useState(false);
  const key = [...libraryKey(account), id];
  const detail = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      researchWorkspaceControllerDetail(id, undefined, signal),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: 'always',
  });
  const refresh = () => client.invalidateQueries({ queryKey: key });
  const remove = useMutation({
    mutationFn: () => researchWorkspaceControllerRemove(id),
    onSuccess: async () => {
      setDeleting(false);
      await client.invalidateQueries({
        queryKey: libraryKey(account),
        exact: true,
      });
      onRemove();
    },
  });
  if (detail.isError)
    return (
      <ErrorState title={t('failure')} onRetry={() => void detail.refetch()} />
    );
  const workspace = detail.data;
  if (!workspace) return <LibrarySkeleton />;
  return (
    <>
      <Flex gap="3" align="center" wrap="wrap">
        <Heading flex="1" minW="0" as="h2" size="lg">
          {workspace.title}
        </Heading>
        <Button
          size="xs"
          variant="ghost"
          colorPalette="red"
          onClick={() => {
            remove.reset();
            setDeleting(true);
          }}
        >
          <Trash2 aria-hidden />
          {t('delete')}
        </Button>
      </Flex>
      {deleting && (
        <WorkspaceDialog
          title={t('delete')}
          busy={remove.isPending}
          onClose={() => setDeleting(false)}
        >
          <Stack gap="3" align="start">
            <Text overflowWrap="anywhere">
              {t('confirmDelete', { title: workspace.title })}
            </Text>
            {remove.isError && (
              <Text color="fg.error" role="alert">
                {t('failure')}
              </Text>
            )}
            <Button
              colorPalette="red"
              loading={remove.isPending}
              onClick={() => remove.mutate()}
            >
              {t('delete')}
            </Button>
          </Stack>
        </WorkspaceDialog>
      )}
      {usage.data && <UsageAdvisory usage={usage.data} workspace />}
      {blockedReason && (
        <AssistantAccess
          reason={blockedReason}
          checking={usage.isFetching}
          onCheck={() => void usage.refetch()}
        />
      )}
      <Tabs.Root
        colorPalette="blue"
        defaultValue={
          reviewSelection
            ? 'reviewTab'
            : workspace.papers.length
              ? 'papers'
              : 'find'
        }
        lazyMount
      >
        <Tabs.List flexWrap="wrap">
          {(['find', 'papers', 'notes', 'reviewTab'] as const).map((tab) => (
            <Tabs.Trigger
              key={tab}
              value={tab}
              fontSize="sm"
              px={{ base: 2, md: 4 }}
            >
              {t(tab)}
              {tab === 'papers' && ' (' + workspace.papers.length + ')'}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="find">
          <ResearchDiscovery
            id={id}
            account={account}
            blocked={!!blockedReason}
            papers={workspace.papers}
            refresh={refresh}
            question={question}
            onQuestion={setQuestion}
          />
        </Tabs.Content>
        <Tabs.Content value="papers">
          <SavedPapers id={id} papers={workspace.papers} refresh={refresh} />
        </Tabs.Content>
        <Tabs.Content value="notes">
          <WorkspaceNotes workspace={workspace} refresh={refresh} />
        </Tabs.Content>
        <Tabs.Content value="reviewTab">
          <ResearchReview
            workspace={workspace}
            reviewSelection={reviewSelection}
            blocked={!!blockedReason}
            refresh={refresh}
            account={account}
            question={question}
          />
        </Tabs.Content>
      </Tabs.Root>
    </>
  );
}

function SavedPapers({
  id,
  papers,
  refresh,
}: {
  id: string;
  papers: ResearchPaperDto[];
  refresh: () => Promise<void>;
}) {
  const t = useTranslations('assistant.workspace');
  const [target, setTarget] = useState<string>();
  const remove = useMutation({
    mutationFn: (paperId: string) =>
      researchWorkspaceControllerUnpin(id, paperId),
    onSuccess: async () => {
      await refresh();
      setTarget(undefined);
    },
  });
  return (
    <Stack gap="4">
      {!papers.length && <Text color="fg.muted">{t('emptyPapers')}</Text>}
      {papers.map((paper) => (
        <Flex
          key={paper.id}
          as="article"
          gap="3"
          justify="space-between"
          align="start"
          direction={{ base: 'column', md: 'row' }}
          borderBottomWidth="1px"
          pb="4"
        >
          <PaperHeading paper={paper} />
          <Button
            variant="outline"
            size="xs"
            onClick={() => {
              remove.reset();
              setTarget(paper.id);
            }}
          >
            {t('unpin')}
          </Button>
        </Flex>
      ))}
      {target && (
        <WorkspaceDialog
          title={t('unpin')}
          busy={remove.isPending}
          onClose={() => setTarget(undefined)}
        >
          <Stack gap="3" align="start">
            <Text>{t('confirmUnpin')}</Text>
            {remove.isError && (
              <Text color="fg.error" role="alert">
                {t('failure')}
              </Text>
            )}
            <Button
              colorPalette="red"
              loading={remove.isPending}
              onClick={() => remove.mutate(target)}
            >
              {t('unpin')}
            </Button>
          </Stack>
        </WorkspaceDialog>
      )}
    </Stack>
  );
}
