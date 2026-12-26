'use client';

import {
  AssistantRuntimeProvider,
  ComposerPrimitive,
  ThreadPrimitive,
  useAui,
  useAuiState,
  useLocalRuntime,
} from '@assistant-ui/react';
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  Drawer,
  Flex,
  Heading,
  IconButton,
  Portal,
  Stack,
  Text,
} from '@chakra-ui/react';
import {
  ArrowUp,
  BookOpen,
  FileText,
  History,
  MessageSquare,
  Plus,
  ScanText,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { useLocale } from 'next-intl';
import { createContext, useContext, useState } from 'react';
import { comparison, labels, papers, type Paper } from './sample-papers';

function useLanguage() {
  return useLocale() === 'vi' ? 'vi' : 'en';
}

const Preview = createContext<(paper: Paper) => void>(() => {});

function Message() {
  const show = useContext(Preview);
  const copy = labels[useLanguage()];
  const own = useAuiState((s) => s.message.role === 'user');
  const content = useAuiState((s) => s.message.content);
  const body = content
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('');
  if (own)
    return (
      <Box
        alignSelf="end"
        bg="bg.muted"
        px="4"
        py="3"
        maxW="90%"
        overflowWrap="anywhere"
      >
        {body}
      </Box>
    );
  return (
    <Stack gap="4" lineHeight="tall">
      <Flex align="center" gap="2" color="blue.fg" fontWeight="semibold">
        <Sparkles size={18} />
        {copy.name}
      </Flex>
      {body.split('\n').map((line, index) => {
        const id = line.match(/ \[(\d+)\]$/);
        const paper = papers.find((p) => p.id === Number(id?.[1]));
        if (!paper || !id)
          return (
            <Text
              key={index}
              fontWeight={index ? 'normal' : 'semibold'}
              color={index ? 'fg.muted' : 'fg'}
            >
              {line}
            </Text>
          );
        return (
          <Box key={paper.id}>
            <Text as="span">{line.slice(0, -id[0].length)} </Text>
            <Button
              size="2xs"
              variant="subtle"
              colorPalette="blue"
              aria-label={copy.view + ' ' + paper.id}
              onClick={() => show(paper)}
            >
              [{paper.id}]
            </Button>
          </Box>
        );
      })}
    </Stack>
  );
}

function Thread({ select, count }: { select: () => void; count: number }) {
  const t = labels[useLanguage()];
  const aui = useAui();
  const running = useAuiState((s) => s.thread.isRunning);
  const empty = useAuiState((s) => s.thread.messages.length === 0);
  return (
    <ThreadPrimitive.Root asChild>
      <Flex direction="column" h="full" minH="0">
        <ThreadPrimitive.Viewport asChild>
          <Flex
            flex="1"
            overflowY="auto"
            direction="column"
            px={{ base: 4, md: 8 }}
          >
            {empty && (
              <Stack
                m="auto"
                py="8"
                maxW="480px"
                align="center"
                textAlign="center"
                gap="4"
              >
                <Box bg="blue.subtle" color="blue.fg" p="3">
                  <Sparkles size={26} />
                </Box>
                <Heading size="2xl">{t.home}</Heading>
                <Text color="fg.muted">{t.hint}</Text>
                <Button
                  variant="outline"
                  onClick={() => aui.thread().append(t.ask)}
                >
                  <ScanText />
                  {t.compare}
                </Button>
              </Stack>
            )}
            <Stack mx="auto" w="full" maxW="720px" gap="6" py={empty ? 0 : 7}>
              <ThreadPrimitive.Messages components={{ Message }} />
            </Stack>
          </Flex>
        </ThreadPrimitive.Viewport>
        <Box
          w="full"
          maxW="776px"
          mx="auto"
          px={{ base: 3, md: 7 }}
          pb="3"
          pt="2"
        >
          <ComposerPrimitive.Root asChild>
            <Box
              as="form"
              borderWidth="1px"
              borderColor="border.emphasized"
              p="3"
              _focusWithin={{ borderColor: 'blue.focusRing' }}
            >
              <ComposerPrimitive.Input
                aria-label={t.placeholder}
                placeholder={t.placeholder}
                minRows={2}
                maxRows={6}
                style={{
                  width: '100%',
                  resize: 'none',
                  outline: 'none',
                  background: 'transparent',
                }}
              />
              <Flex justify="space-between" align="center">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={select}
                >
                  <BookOpen />
                  {count ? count + ' ' + t.selected : t.all}
                </Button>
                {running ? (
                  <ComposerPrimitive.Cancel asChild>
                    <IconButton aria-label={t.stop} size="sm">
                      <Square />
                    </IconButton>
                  </ComposerPrimitive.Cancel>
                ) : (
                  <ComposerPrimitive.Send asChild>
                    <IconButton
                      aria-label={t.send}
                      colorPalette="blue"
                      size="sm"
                    >
                      <ArrowUp />
                    </IconButton>
                  </ComposerPrimitive.Send>
                )}
              </Flex>
            </Box>
          </ComposerPrimitive.Root>
          <Text textAlign="center" color="fg.muted" fontSize="xs" mt="2">
            {t.sample}
          </Text>
        </Box>
      </Flex>
    </ThreadPrimitive.Root>
  );
}

function Session({
  active,
  seed,
  ids,
  select,
}: {
  active: boolean;
  seed: boolean;
  ids: number[];
  select: () => void;
}) {
  const lang = useLanguage();
  const t = labels[lang];
  const runtime = useLocalRuntime(
    {
      async *run({ messages, abortSignal }) {
        const question =
          messages.at(-1)?.content.find((p) => p.type === 'text')?.text ?? '';
        const lines =
          /solar|panel|compare|method|tấm pin|so sánh|phương pháp/i.test(
            question,
          )
            ? comparison(ids, lang)
            : [t.unknown];
        let text = '';
        for (const line of lines) {
          await new Promise((resolve) => setTimeout(resolve, 300));
          if (abortSignal.aborted) return;
          text += (text ? '\n' : '') + line;
          yield { content: [{ type: 'text', text }] };
        }
      },
    },
    {
      initialMessages: seed
        ? [
            { role: 'user', content: t.ask },
            { role: 'assistant', content: comparison([1, 2], lang).join('\n') },
          ]
        : [],
    },
  );
  // Preserve the in-memory runtime without rendering inactive transcripts.
  if (!active) return null;
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Thread count={ids.length} select={select} />
    </AssistantRuntimeProvider>
  );
}

export function AssistantPrototype({
  startEmpty = false,
}: {
  startEmpty?: boolean;
}) {
  const lang = useLanguage();
  const t = labels[lang];
  const [sessions, setSessions] = useState(
    startEmpty ? [[1, 2], []] : [[1, 2]],
  );
  const [active, setActive] = useState(startEmpty ? 1 : 0);
  const [drawer, setDrawer] = useState<'history' | 'sources'>();
  const [preview, setPreview] = useState<Paper>();
  const selected = sessions[active];
  const choose = (id: number) =>
    setSessions((previous) =>
      previous.map((ids, index) =>
        index !== active
          ? ids
          : ids.includes(id)
            ? ids.filter((item) => item !== id)
            : [...ids, id],
      ),
    );
  const switchTo = (id: number) => {
    setActive(id);
    setDrawer(undefined);
  };
  const history = (
    <Stack gap="2">
      <Button
        variant="outline"
        onClick={() => {
          setSessions([...sessions, []]);
          switchTo(sessions.length);
        }}
      >
        <Plus />
        {t.create}
      </Button>
      <Text color="fg.muted" fontSize="xs" fontWeight="semibold" mt="5" mb="1">
        {t.history}
      </Text>
      {sessions.map((_, index) => (
        <Button
          layerStyle="interactiveRow"
          key={index}
          variant="ghost"
          justifyContent="start"
          aria-current={active === index ? 'page' : undefined}
          bg={active === index ? 'bg.emphasized' : undefined}
          onClick={() => switchTo(index)}
        >
          <MessageSquare />
          <Text truncate>{index ? t.newTitle + ' ' + index : t.topic}</Text>
        </Button>
      ))}
    </Stack>
  );
  const sources = (
    <Stack gap="0">
      <Flex justify="space-between" align="center" mb="4">
        <Heading size="md">{t.sources}</Heading>
        <Text color="fg.muted" fontSize="sm">
          {selected.length ? selected.length + ' ' + t.selected : t.all}
        </Text>
      </Flex>
      {papers.map((paper) => (
        <Stack key={paper.id} borderTopWidth="1px" py="4" gap="2">
          <Checkbox.Root
            colorPalette="blue"
            size="sm"
            alignItems="start"
            checked={selected.includes(paper.id)}
            onCheckedChange={() => choose(paper.id)}
          >
            <Checkbox.HiddenInput />
            <Checkbox.Control mt="1">
              <Checkbox.Indicator />
            </Checkbox.Control>
            <Checkbox.Label lineHeight="tall" cursor="pointer">
              {paper.title}
            </Checkbox.Label>
          </Checkbox.Root>
          <Flex align="center" gap="1" color="fg.muted" ml="6" fontSize="xs">
            <FileText size={13} />
            {paper.year} · PDF
            <Button
              ml="auto"
              size="2xs"
              variant="plain"
              colorPalette="blue"
              onClick={() => setPreview(paper)}
            >
              {t.page} {paper.page}
            </Button>
          </Flex>
        </Stack>
      ))}
    </Stack>
  );
  return (
    <Preview.Provider value={setPreview}>
      <Flex
        h="100dvh"
        direction="column"
        bg="bg.panel"
        color="fg"
        fontSize="sm"
      >
        <Flex
          align="center"
          gap="3"
          px={{ base: 3, md: 5 }}
          h="60px"
          flexShrink={0}
          borderBottomWidth="1px"
        >
          <IconButton
            hideFrom="lg"
            variant="ghost"
            aria-label={t.history}
            onClick={() => setDrawer('history')}
          >
            <History />
          </IconButton>
          <Text
            hideBelow="md"
            fontWeight="bold"
            fontSize="lg"
            letterSpacing="tight"
          >
            ResearchOS
          </Text>
          <Box hideBelow="md" borderLeftWidth="1px" h="5" />
          <Heading size="md">{t.name}</Heading>
          <Text ml="auto" fontSize="xs" color="fg.muted">
            {t.demo}
          </Text>
          <IconButton
            hideFrom="xl"
            variant="ghost"
            aria-label={t.sources}
            onClick={() => setDrawer('sources')}
          >
            <BookOpen />
          </IconButton>
        </Flex>
        <Flex flex="1" minH="0">
          <Box
            as="aside"
            hideBelow="lg"
            w="238px"
            overflowY="auto"
            bg="bg.subtle"
            borderRightWidth="1px"
            p="4"
          >
            {history}
          </Box>
          <Box as="main" minW="0" flex="1">
            {sessions.map((ids, index) => (
              <Session
                key={lang + index}
                active={index === active}
                seed={index === 0}
                ids={ids}
                select={() => setDrawer('sources')}
              />
            ))}
          </Box>
          <Box
            as="aside"
            hideBelow="xl"
            w="310px"
            overflowY="auto"
            p="5"
            borderLeftWidth="1px"
          >
            {sources}
          </Box>
        </Flex>
      </Flex>
      <Drawer.Root
        open={!!drawer}
        placement={drawer === 'history' ? 'start' : 'end'}
        onOpenChange={(e) => {
          if (!e.open) setDrawer(undefined);
        }}
      >
        <Portal>
          <Drawer.Backdrop bg="drawerBackdrop" />
          <Drawer.Positioner>
            <Drawer.Content shadow="overlayPanel">
              <Drawer.Header>
                <Drawer.Title>
                  {drawer === 'history' ? t.history : t.select}
                </Drawer.Title>
              </Drawer.Header>
              <Drawer.Body>
                {drawer === 'history' ? history : sources}
              </Drawer.Body>
              <Drawer.CloseTrigger asChild>
                <IconButton aria-label={t.close} variant="ghost">
                  <X />
                </IconButton>
              </Drawer.CloseTrigger>
            </Drawer.Content>
          </Drawer.Positioner>
        </Portal>
      </Drawer.Root>
      <Dialog.Root
        open={!!preview}
        placement="center"
        onOpenChange={(e) => {
          if (!e.open) setPreview(undefined);
        }}
      >
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content shadow="overlayPanel" mx="4">
              <Dialog.Header>
                <Dialog.Title pr="8">{preview?.title ?? t.view}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body pb="6">
                <Text mb="3" color="fg.muted">
                  {t.source} [{preview?.id}] · {t.page} {preview?.page} ·{' '}
                  {t.demo}
                </Text>
                <Box
                  as="blockquote"
                  lang="en"
                  borderLeftWidth="3px"
                  borderColor="blue.solid"
                  pl="4"
                  lineHeight="tall"
                >
                  {preview?.quote}
                </Box>
              </Dialog.Body>
              <Dialog.CloseTrigger asChild>
                <IconButton aria-label={t.close} variant="ghost">
                  <X />
                </IconButton>
              </Dialog.CloseTrigger>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    </Preview.Provider>
  );
}
