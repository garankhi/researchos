'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  CloseButton,
  Dialog,
  Flex,
  Grid,
  Heading,
  Icon,
  IconButton,
  Link,
  Portal,
  SimpleGrid,
  Stack,
  Text,
  chakra,
} from '@chakra-ui/react';
import { ImagePlus, Pencil, Trash2 } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { EmptyState } from '@/components/ui/feedback';
import NextLink from '@/components/ui/link';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { useOutputFigures } from '../hooks/use-output-figures';
import type { OutputDetail } from '../types';
import type { OutputFigure } from '../utils/output-figure';
import { FigureCaptionForm } from './figure-caption-form';
import { FigureUpload } from './figure-upload';
import { OutputTypeBadge } from './output-badges';
import { OutputFigureImage } from './output-figure-image';
import { formatOutputPublicationDate } from './output-header';

/** How many thumbnails the page shows before it counts the rest. */
const visibleFigureCount = 4;

function UploaderLink({
  uploader,
  children,
}: {
  uploader: OutputFigure['uploadedBy'];
  children: React.ReactNode;
}) {
  return (
    <Link asChild textDecoration="underline" color="fg">
      <NextLink href={`/profile/${uploader.id}`}>{children}</NextLink>
    </Link>
  );
}

/**
 * The figures of a work on its detail page: a row of thumbnails, and the
 * dialog that shows each one with its caption.
 */
export function OutputFigures({
  output,
  canManage,
  canUpload,
}: {
  output: OutputDetail;
  /** Whether the viewer may caption and remove figures. */
  canManage: boolean;
  /** Whether the viewer may add figures, which only a published article takes. */
  canUpload: boolean;
}) {
  const t = useTranslations('outputs.figures');
  const { figures } = output;
  const manager = useOutputFigures(output.id);
  const [isOpen, setIsOpen] = useState(false);
  const [openedFigureId, setOpenedFigureId] = useState<string>();

  const hiddenCount = figures.length - visibleFigureCount;

  const open = (figureId?: string) => {
    setOpenedFigureId(figureId);
    setIsOpen(true);
  };

  const uploaders = [
    ...new Map(
      figures.map(({ uploadedBy }) => [uploadedBy.id, uploadedBy]),
    ).values(),
  ];

  return (
    <Box mt="6">
      {figures.length > 0 ? (
        <Stack gap="3">
          <SimpleGrid
            as="ul"
            listStyle="none"
            columns={visibleFigureCount}
            gap="2"
          >
            {figures.slice(0, visibleFigureCount).map((figure, index) => (
              <Box as="li" key={figure.id} minW="0">
                <chakra.button
                  type="button"
                  position="relative"
                  display="grid"
                  placeItems="center"
                  w="full"
                  aspectRatio="square"
                  overflow="hidden"
                  borderWidth="1px"
                  bg="bg.muted"
                  cursor="button"
                  focusVisibleRing="outside"
                  aria-label={
                    index === visibleFigureCount - 1 && hiddenCount > 0
                      ? t('openMore', {
                          number: index + 1,
                          count: hiddenCount,
                        })
                      : t('open', { number: index + 1 })
                  }
                  onClick={() => open(figure.id)}
                >
                  <OutputFigureImage
                    src={figure.thumbnailUrl}
                    alt=""
                    h="full"
                    w="full"
                    objectFit="cover"
                  />
                  {index === visibleFigureCount - 1 && hiddenCount > 0 ? (
                    <Box
                      aria-hidden="true"
                      position="absolute"
                      inset="0"
                      display="grid"
                      placeItems="center"
                      bg="blackAlpha.600"
                      color="white"
                      fontWeight="semibold"
                      fontSize={{ base: 'lg', md: '2xl' }}
                    >
                      +{hiddenCount}
                    </Box>
                  ) : null}
                </chakra.button>
              </Box>
            ))}
          </SimpleGrid>

          <Flex
            direction={{ base: 'column', sm: 'row' }}
            align="start"
            justify="space-between"
            gap="3"
          >
            {canManage ? (
              <Button
                variant="outline"
                size="xs"
                layerStyle="researchAccess"
                onClick={() => open()}
              >
                {t('manage')}
              </Button>
            ) : null}
            <Stack
              gap="1"
              ms={{ sm: 'auto' }}
              align={{ base: 'start', sm: 'end' }}
              textStyle="xs"
              color="fg.muted"
            >
              {uploaders.map((uploader) => (
                <Flex key={uploader.id} gap="2" align="center" wrap="wrap">
                  <Text>
                    {t.rich('contentUploadedBy', {
                      name: uploader.fullName,
                      link: (chunks) => (
                        <UploaderLink uploader={uploader}>
                          {chunks}
                        </UploaderLink>
                      ),
                    })}
                  </Text>
                  {output.authors.some(
                    ({ userId }) => userId === uploader.id,
                  ) ? (
                    <Badge variant="outline">{t('authorContent')}</Badge>
                  ) : null}
                </Flex>
              ))}
              <Text>{t('copyright')}</Text>
            </Stack>
          </Flex>
        </Stack>
      ) : canUpload ? (
        <chakra.button
          type="button"
          display="flex"
          flexDirection="column"
          alignItems="center"
          gap="2"
          w="full"
          p={{ base: '4', md: '6' }}
          textAlign="center"
          borderWidth="1px"
          borderStyle="dashed"
          borderColor="border.emphasized"
          cursor="button"
          focusVisibleRing="outside"
          _hover={{ bg: 'bg.subtle' }}
          onClick={() => open()}
        >
          <Icon as={ImagePlus} boxSize="6" color="fg.muted" aria-hidden />
          <Text as="span" fontWeight="semibold">
            {t('add')}
          </Text>
          <Text as="span" textStyle="sm" color="fg.muted">
            {t('addHint')}
          </Text>
        </chakra.button>
      ) : null}

      <FiguresDialog
        output={output}
        canManage={canManage}
        canUpload={canUpload}
        manager={manager}
        open={isOpen}
        onOpenChange={setIsOpen}
        openedFigureId={openedFigureId}
      />
    </Box>
  );
}

function FiguresDialog({
  output,
  canManage,
  canUpload,
  manager,
  open,
  onOpenChange,
  openedFigureId,
}: {
  output: OutputDetail;
  canManage: boolean;
  canUpload: boolean;
  manager: ReturnType<typeof useOutputFigures>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The figure the dialog opens at. */
  openedFigureId?: string;
}) {
  const t = useTranslations('outputs.figures');
  const detail = useTranslations('outputs.detail');
  const common = useTranslations('common');
  const errors = useTranslations('errors');
  const format = useFormatter();
  const { showSnackbar } = useSnackbar();
  const { figures, revision } = output;
  const content = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [figureToRemove, setFigureToRemove] = useState<OutputFigure>();
  const [isRemoving, setIsRemoving] = useState(false);

  const removeFigure = async (figure: OutputFigure) => {
    setIsRemoving(true);
    try {
      await manager.remove(figure.id);
      showSnackbar({ severity: 'success', message: t('removed') });
    } catch (error) {
      showSnackbar({
        severity: 'error',
        message: resolveErrorCode(
          errors,
          apiErrorCode(error),
          t('removeFailed'),
        ),
      });
    } finally {
      setIsRemoving(false);
      setFigureToRemove(undefined);
      // The button that opened the confirmation may be gone with its row.
      requestAnimationFrame(() => title.current?.focus());
    }
  };

  return (
    <>
      <Dialog.Root
        open={open}
        onOpenChange={(details) => onOpenChange(details.open)}
        size="xl"
        placement="center"
        scrollBehavior="inside"
        initialFocusEl={() =>
          content.current?.querySelector<HTMLElement>(
            `[data-figure="${openedFigureId ?? ''}"]`,
          ) ?? title.current
        }
        lazyMount
        unmountOnExit
      >
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content
              ref={content}
              bg="bg.panel"
              shadow="overlayPanel"
              mx={{ base: '2', md: '4' }}
            >
              <Dialog.Header>
                <Dialog.Title ref={title} tabIndex={-1}>
                  {t('title', { count: figures.length })}
                </Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Stack gap="4">
                  <Stack gap="3" p="4" borderWidth="1px">
                    <Text fontWeight="semibold" overflowWrap="anywhere">
                      {revision?.title ?? detail('untitled')}
                    </Text>
                    <Flex gap="2" align="center" wrap="wrap">
                      <OutputTypeBadge
                        outputType={revision?.outputType ?? 'ARTICLE'}
                      />
                      <Text textStyle="sm" color="fg.muted">
                        {formatOutputPublicationDate(format, output)}
                      </Text>
                    </Flex>
                    {canUpload ? (
                      <FigureUpload
                        manager={manager}
                        figureCount={figures.length}
                      />
                    ) : null}
                  </Stack>

                  {figures.length === 0 ? (
                    <EmptyState title={t('empty')} />
                  ) : (
                    <Stack as="ul" listStyle="none" gap="4">
                      {figures.map((figure, index) => (
                        <FigureRow
                          key={figure.id}
                          figure={figure}
                          number={index + 1}
                          isOpened={figure.id === openedFigureId}
                          canManage={canManage}
                          onSaveCaption={(caption) =>
                            manager.saveCaption(figure.id, caption)
                          }
                          onRemove={() => setFigureToRemove(figure)}
                        />
                      ))}
                    </Stack>
                  )}
                </Stack>
              </Dialog.Body>
              <Dialog.CloseTrigger asChild>
                <CloseButton size="sm" aria-label={common('close')} />
              </Dialog.CloseTrigger>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>

      <ConfirmationModal
        role="alertdialog"
        open={Boolean(figureToRemove)}
        onClose={() => setFigureToRemove(undefined)}
        title={t('removeTitle')}
        description={t('removeDescription')}
        confirmLabel={t('removeAction')}
        isConfirming={isRemoving}
        onConfirm={() => {
          if (figureToRemove) void removeFigure(figureToRemove);
        }}
      />
    </>
  );
}

function FigureRow({
  figure,
  number,
  isOpened,
  canManage,
  onSaveCaption,
  onRemove,
}: {
  figure: OutputFigure;
  number: number;
  /** Whether the reader picked this figure to open the dialog. */
  isOpened: boolean;
  canManage: boolean;
  onSaveCaption: (caption: string) => Promise<void>;
  onRemove: () => void;
}) {
  const t = useTranslations('outputs.figures');
  const [isEditing, setIsEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const row = useRef<HTMLDivElement>(null);

  // The dialog moves the focus to the picked figure without scrolling to it.
  useEffect(() => {
    if (isOpened) row.current?.scrollIntoView({ block: 'start' });
  }, [isOpened]);

  const name = t('figure', { number });

  const stopEditing = () => {
    editButton.current?.focus();
    setIsEditing(false);
  };

  return (
    <Grid
      as="li"
      ref={row}
      data-figure={figure.id}
      scrollMarginTop="2"
      tabIndex={-1}
      aria-label={name}
      templateColumns={{
        base: 'minmax(0, 1fr)',
        md: 'minmax(0, 1.6fr) minmax(0, 1fr)',
      }}
      gap="4"
      p="4"
      borderWidth="1px"
    >
      <Link
        href={figure.imageUrl}
        target="_blank"
        rel="noopener noreferrer"
        display="grid"
        placeItems="center"
        minH="24"
        bg="bg.muted"
        aria-label={t('openFullSize', { number })}
      >
        <OutputFigureImage
          src={figure.imageUrl}
          alt={figure.caption ?? name}
          // The final size, known before the image loads, so the images above
          // the picked figure do not push it away as they arrive.
          w={`min(100%, ${figure.width}px, calc(28rem * ${figure.width / figure.height}))`}
          h="auto"
          aspectRatio={figure.width / figure.height}
        />
      </Link>

      <Stack gap="3" minW="0">
        <Flex align="center" justify="space-between" gap="2">
          <Heading as="h3" size="md">
            {name}
          </Heading>
          {canManage ? (
            <Flex gap="1">
              <IconButton
                ref={editButton}
                variant="outline"
                size="xs"
                aria-label={t('editCaption', { number })}
                aria-expanded={isEditing}
                onClick={() => setIsEditing(true)}
              >
                <Pencil aria-hidden />
              </IconButton>
              <IconButton
                variant="outline"
                size="xs"
                aria-label={t('remove', { number })}
                onClick={onRemove}
              >
                <Trash2 aria-hidden />
              </IconButton>
            </Flex>
          ) : null}
        </Flex>

        {isEditing ? (
          <FigureCaptionForm
            caption={figure.caption}
            onSave={onSaveCaption}
            onClose={stopEditing}
          />
        ) : figure.caption || canManage ? (
          <Stack gap="1" textStyle="sm">
            <Text fontWeight="semibold">{t('caption')}</Text>
            <Text
              color={figure.caption ? 'fg' : 'fg.muted'}
              whiteSpace="pre-line"
              overflowWrap="anywhere"
            >
              {figure.caption ?? t('noCaption')}
            </Text>
          </Stack>
        ) : null}

        <Stack
          gap="1"
          p="3"
          borderWidth="1px"
          textStyle="xs"
          color="fg.muted"
          overflowWrap="anywhere"
        >
          <Text>
            {t.rich('figureUploadedBy', {
              name: figure.uploadedBy.fullName,
              link: (chunks) => (
                <UploaderLink uploader={figure.uploadedBy}>
                  {chunks}
                </UploaderLink>
              ),
            })}
          </Text>
          <Text>{t('copyright')}</Text>
        </Stack>
      </Stack>
    </Grid>
  );
}
