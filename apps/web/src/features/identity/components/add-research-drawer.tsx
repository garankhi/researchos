'use client';

import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import {
  Box,
  Button,
  Drawer,
  HStack,
  Icon,
  IconButton,
  Portal,
  Stack,
  Text,
  VisuallyHidden,
} from '@chakra-ui/react';
import {
  ChevronLeft,
  ChevronRight,
  Circle,
  ClipboardList,
  Code,
  File,
  FileText,
  FolderKanban,
  NotebookPen,
  ScrollText,
  Stamp,
  Table2,
  X,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  ON_PLATFORM_OUTPUT_TYPES,
  type OnPlatformOutputType,
} from '@/utils/on-platform-output-type';

const researchTypes = [
  { key: 'published', icon: File, hasMore: true },
  { key: 'preprint', icon: ClipboardList, hasMore: false },
  { key: 'records', icon: NotebookPen, hasMore: false },
] as const;

/**
 * The icon that names each kind of work in the submenu.
 *
 * The five kinds are the ones the platform creates from inside, and each
 * gets its own mark so the submenu reads as a list of kinds rather than
 * five lines of text.
 */
const outputTypeIcons: Record<OnPlatformOutputType, typeof File> = {
  ARTICLE: FileText,
  DATASET: Table2,
  SOFTWARE: Code,
  REPORT: ScrollText,
  PATENT: Stamp,
};

export function AddResearchDrawer({
  inHeader = false,
  open,
  onOpenChange,
  finalFocusEl,
  onSelectArticle,
  onSelectRecord,
  onSelectProject,
}: {
  inHeader?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  finalFocusEl?: ComponentProps<typeof Drawer.Root>['finalFocusEl'];
  /**
   * Called with the kind of work the researcher picked.
   *
   * The five kinds are the ones the platform creates from inside, and the
   * kind travels with the request — the creation screen sets it on the
   * payload and names it in the header.
   */
  onSelectArticle?: (outputType: OnPlatformOutputType) => void;
  /** Called when the researcher picks a research record. */
  onSelectRecord?: () => void;
  /**
   * Called when the researcher picks a research project.
   *
   * The project is not a publication, but it is the other thing a
   * researcher creates: the drawer is the platform's one "create
   * something" menu, and a project that could only be started from a
   * page nobody lands on would be a project nobody starts.
   */
  onSelectProject?: () => void;
}) {
  const t = useTranslations('addResearch');
  const common = useTranslations('common');
  const types = useTranslations('outputs.types');
  const [publishedOpen, setPublishedOpen] = useState(false);
  const [preprintSelected, setPreprintSelected] = useState(false);
  const publishedButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const returningToCategories = useRef(false);

  useLayoutEffect(() => {
    if (publishedOpen) {
      backButton.current?.focus();
    } else if (returningToCategories.current) {
      returningToCategories.current = false;
      publishedButton.current?.focus();
    }
  }, [publishedOpen]);

  return (
    <Drawer.Root
      placement="end"
      open={open}
      onOpenChange={({ open }) => {
        if (!open) {
          setPublishedOpen(false);
          setPreprintSelected(false);
        }
        onOpenChange?.(open);
      }}
      finalFocusEl={finalFocusEl}
    >
      <Drawer.Trigger asChild>
        <Button
          size="xs"
          borderRadius="9999px"
          fontFamily="sans"
          fontSize="sm"
          fontWeight="normal"
          px="3.5"
          ms={inHeader ? '2' : undefined}
          hideBelow={inHeader ? 'lg' : undefined}
        >
          {t('trigger')}
        </Button>
      </Drawer.Trigger>
      <Portal>
        <Drawer.Backdrop bg="drawerBackdrop" />
        <Drawer.Positioner>
          <Drawer.Content
            maxW="min(100vw, 20rem)"
            fontFamily="sans"
            boxShadow="overlayPanel"
          >
            <Drawer.Header
              alignItems="center"
              borderBottomWidth="1px"
              ps="6"
              pe="3"
              py="6"
            >
              {publishedOpen ? (
                <>
                  <VisuallyHidden asChild>
                    <Drawer.Title>{t('published.label')}</Drawer.Title>
                  </VisuallyHidden>
                  <HStack gap="2">
                    <Icon as={ChevronLeft} boxSize="4" aria-hidden />
                    <Button
                      ref={backButton}
                      type="button"
                      variant="plain"
                      size="sm"
                      minW="0"
                      px="0"
                      color="fg"
                      fontWeight="normal"
                      _hover={{
                        textDecoration: 'underline',
                        textUnderlineOffset: '3px',
                      }}
                      onClick={() => {
                        returningToCategories.current = true;
                        setPublishedOpen(false);
                      }}
                    >
                      {t('goBack')}
                    </Button>
                  </HStack>
                </>
              ) : (
                <Drawer.Title fontFamily="heading" textStyle="2xl">
                  {t('title')}
                </Drawer.Title>
              )}
              <Drawer.CloseTrigger asChild>
                <IconButton
                  position="static"
                  type="button"
                  variant="plain"
                  size="sm"
                  ms="auto"
                  w="11"
                  flexShrink={0}
                  borderRadius="9999px"
                  color="fg"
                  _hover={{ bg: 'bg.inverted', color: 'fg.inverted' }}
                  aria-label={common('close')}
                >
                  <X aria-hidden />
                </IconButton>
              </Drawer.CloseTrigger>
            </Drawer.Header>
            <Drawer.Body p="0">
              {publishedOpen ? (
                <Stack as="ul" gap="0" listStyleType="none" py="2">
                  {ON_PLATFORM_OUTPUT_TYPES.map((outputType) => (
                    <Box as="li" key={outputType}>
                      {/*
                       * An action trigger, not a close trigger.
                       *
                       * A close trigger stamps its own id and its own
                       * absolute positioning onto whatever it wraps,
                       * which belongs to the header's close button. A
                       * row carrying them lands on top of the header
                       * and turns invisible — and every row would
                       * carry the same id, so the reference would
                       * name the last one.
                       */}
                      <Drawer.ActionTrigger asChild>
                        <Button
                          position="static"
                          type="button"
                          variant="ghost"
                          layerStyle="interactiveRow"
                          w="full"
                          minH="12"
                          px="6"
                          justifyContent="start"
                          gap="3"
                          textStyle="md"
                          fontWeight="normal"
                          onClick={() => onSelectArticle?.(outputType)}
                        >
                          <Icon
                            as={outputTypeIcons[outputType]}
                            boxSize="4"
                            aria-hidden
                          />
                          {types(outputType)}
                        </Button>
                      </Drawer.ActionTrigger>
                    </Box>
                  ))}
                </Stack>
              ) : (
                <Stack gap="0" borderBottomWidth="1px">
                  {researchTypes.map(({ key, icon: TypeIcon, hasMore }) => (
                    <Button
                      key={key}
                      ref={key === 'published' ? publishedButton : undefined}
                      onClick={
                        key === 'published'
                          ? () => setPublishedOpen(true)
                          : key === 'preprint'
                            ? () => setPreprintSelected(true)
                            : onSelectRecord
                              ? () => onSelectRecord()
                              : undefined
                      }
                      type="button"
                      variant="ghost"
                      layerStyle="interactiveRow"
                      justifyContent="start"
                      textAlign="start"
                      whiteSpace="normal"
                      gap="4"
                      minH="20"
                      h="auto"
                      px="6"
                      py="4"
                      borderBottomWidth={
                        key === 'published' ? '1px' : undefined
                      }
                      aria-expanded={
                        key === 'published' ? publishedOpen : undefined
                      }
                    >
                      <Box
                        position="relative"
                        display="inline-grid"
                        placeItems="center"
                        boxSize="9"
                        flexShrink={0}
                      >
                        <Icon
                          as={Circle}
                          position="absolute"
                          boxSize="9"
                          strokeWidth={1}
                          aria-hidden
                        />
                        <Icon as={TypeIcon} boxSize="4" aria-hidden />
                      </Box>
                      <Stack as="span" gap="1" align="start">
                        <Text
                          as="span"
                          display="inline-flex"
                          alignItems="center"
                          gap="2"
                          textStyle="md"
                        >
                          {t(`${key}.label`)}
                          {hasMore && (
                            <Icon as={ChevronRight} boxSize="4" aria-hidden />
                          )}
                        </Text>
                        <Text as="span" textStyle="sm" color="fg.muted">
                          {t(`${key}.description`)}
                        </Text>
                      </Stack>
                    </Button>
                  ))}

                  {/*
                   * The project entry is not a publication, so it sits
                   * below the research kinds rather than among them.
                   *
                   * The row is an action trigger: choosing the project
                   * leaves the drawer behind, because the drawer is the
                   * menu the researcher came from and the creation
                   * screen is where the work continues. A drawer left
                   * open over the new screen would be a second thing
                   * asking for attention.
                   *
                   * An action trigger closes the drawer without the
                   * close trigger's chrome, which belongs to the
                   * header's close button and nowhere else.
                   */}
                  {onSelectProject ? (
                    <Drawer.ActionTrigger asChild>
                      <Button
                        variant="ghost"
                        layerStyle="interactiveRow"
                        justifyContent="start"
                        textAlign="start"
                        whiteSpace="normal"
                        gap="4"
                        minH="20"
                        h="auto"
                        px="6"
                        py="4"
                        onClick={onSelectProject}
                      >
                        <Box
                          position="relative"
                          display="inline-grid"
                          placeItems="center"
                          boxSize="9"
                          flexShrink={0}
                        >
                          <Icon
                            as={Circle}
                            position="absolute"
                            boxSize="9"
                            strokeWidth={1}
                            aria-hidden
                          />
                          <Icon as={FolderKanban} boxSize="4" aria-hidden />
                        </Box>
                        <Stack as="span" gap="1" align="start">
                          <Text as="span" textStyle="md">
                            {t('project.label')}
                          </Text>
                          <Text as="span" textStyle="sm" color="fg.muted">
                            {t('project.description')}
                          </Text>
                        </Stack>
                      </Button>
                    </Drawer.ActionTrigger>
                  ) : null}
                </Stack>
              )}
              {/*
               * The Preprint entry has no screen behind it yet.
               *
               * A button that silently does nothing is worse than one
               * that says so: the researcher clicks it and waits for a
               * form that never opens. So the entry is a real, enabled,
               * focusable button that states plainly that the screen is
               * not here yet.
               */}
              {preprintSelected && !publishedOpen ? (
                <Box
                  role="status"
                  borderTopWidth="1px"
                  px="6"
                  py="4"
                  bg="bg.muted"
                >
                  <Text textStyle="sm">{t('preprint.comingSoon')}</Text>
                </Box>
              ) : null}
            </Drawer.Body>
          </Drawer.Content>
        </Drawer.Positioner>
      </Portal>
    </Drawer.Root>
  );
}
