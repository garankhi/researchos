'use client';

import {
  Box,
  Button,
  Container,
  Flex,
  Grid,
  Stack,
  Tabs,
} from '@chakra-ui/react';
import { LockKeyhole, SearchX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import NextLink from '@/components/ui/link';
import { ErrorState, RouteFeedback } from '@/components/ui/feedback';
import { FollowButton } from '@/features/follow';
import { useOutput } from '../hooks/use-output';
import { useOutputCapability } from '../hooks/use-output-capability';
import { useOutputFileAccess } from '../hooks/use-output-file-access';
import { useOutputFiles } from '../hooks/use-output-files';
import { useUpdateArticleAbstract } from '../hooks/use-update-article-abstract';
import { OutputAbstract } from './output-abstract';
import { OutputFigures } from './output-figures';
import { OutputFullTextSection } from './output-full-text-section';
import {
  OutputDownloadPrimaryButton,
  OutputShareButton,
} from './output-actions';
import { OutputDetailActionsMenu } from './output-detail-actions-menu';
import { OutputHeader } from './output-header';
import { OutputHistory } from './output-history';
import { OutputLinkedWorks } from './output-linked-works';
import { OutputLinkedRecords } from './output-linked-records';
import { OutputSidebar } from './output-sidebar';
import { OutputDetailSkeleton } from './output-skeletons';

export function OutputDetailShell({ outputId }: { outputId?: string }) {
  const t = useTranslations('outputs');
  const common = useTranslations('common');
  const {
    output,
    isLoading,
    isFailed,
    isForbidden,
    isNotFound,
    isEmpty,
    refetch,
  } = useOutput({ outputId });
  const filesQuery = useOutputFiles({ outputId });
  const updateAbstract = useUpdateArticleAbstract();
  const { request: requestFileAccess, refresh: refreshFileAccess } =
    useOutputFileAccess(outputId ?? '');
  const capability = useOutputCapability({
    ownerId: output?.ownerId,
    authorUserIds: output?.authors
      .map((author) => author.userId)
      .filter((id): id is string => Boolean(id)),
    scopeType: output?.scopeType,
    canChangeVisibility: output?.canChangeVisibility,
  });

  if (isLoading) {
    return <OutputDetailSkeleton />;
  }

  if (isFailed && !output) {
    return (
      <Box flex="1" bg="home.background">
        <Container
          maxW="64rem"
          px={{ base: '4', md: '6' }}
          py={{ base: '4', md: '8' }}
        >
          <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
            <ErrorState
              title={t('detail.loadError')}
              onRetry={() => void refetch()}
            />
          </Box>
        </Container>
      </Box>
    );
  }

  if (isForbidden) {
    return (
      <RouteFeedback
        icon={<LockKeyhole aria-hidden />}
        title={t('detail.accessDeniedTitle')}
        description={t('detail.accessDeniedMessage')}
        action={
          <Button asChild>
            <NextLink href="/">{common('backToHome')}</NextLink>
          </Button>
        }
      />
    );
  }

  if (isEmpty || isNotFound || !output) {
    return (
      <RouteFeedback
        icon={<SearchX aria-hidden />}
        title={t('detail.notFoundTitle')}
        description={t('detail.notFoundMessage')}
        action={
          <Button asChild>
            <NextLink href="/">{common('backToHome')}</NextLink>
          </Button>
        }
      />
    );
  }

  const revision = output.revision;
  const canManageArticle =
    capability.isOwner &&
    output.sharingStatus === 'SHARED' &&
    revision?.outputType === 'ARTICLE' &&
    Boolean(revision.releasedAt);
  const files = filesQuery.files;
  const primaryFile =
    revision?.outputType === 'ARTICLE'
      ? (files?.find(
          (file) =>
            file.isCurrentReleaseAttachment &&
            file.mimeType.toLowerCase() === 'application/pdf',
        ) ?? files?.[0])
      : files?.[0];

  /*
   * Who may change the relations of this work.
   *
   * A link is a claim about the work, so the work's owner makes it. The
   * backend refuses anyone else with `output_not_owner`.
   *
   * The two relations differ in one respect: a record may only be
   * linked to a work that is SHARED and has a release — the link is
   * written against that release, and a work that reports nothing to
   * the world has no release to write against. So the records panel
   * offers its controls only then, while naming an article is allowed
   * as soon as the work exists.
   */
  const canManageLinks = capability.isOwner;
  const canManageRecords =
    canManageLinks &&
    output.sharingStatus === 'SHARED' &&
    Boolean(output.currentReleaseId);
  return (
    <Tabs.Root
      as="main"
      flex="1"
      bg="home.background"
      defaultValue="overview"
      variant="line"
      colorPalette="blue"
    >
      {/* Full-bleed white ResearchGate-style publication hero banner */}
      <Box bg="bg.panel" borderBottomWidth="1px" borderColor="border">
        <Container
          maxW="64rem"
          px={{ base: '4', md: '6' }}
          pt={{ base: '5', md: '8' }}
        >
          <Stack gap="5" minW="0">
            <OutputHeader
              output={output}
              hasFullText={Boolean(files && files.length > 0)}
              followSlot={
                output.group ? (
                  <FollowButton entityType="GROUP" entityId={output.group.id} />
                ) : null
              }
            />

            <Flex
              direction={{ base: 'column', sm: 'row' }}
              gap="3"
              align={{ base: 'stretch', sm: 'center' }}
              justify="space-between"
            >
              <Tabs.List
                gap={{ base: '5', md: '7' }}
                borderBottomWidth="0"
                flexWrap="wrap"
              >
                <Tabs.Trigger value="overview" height="12" px="0">
                  {t('detail.tabsOverview')}
                </Tabs.Trigger>
                <Tabs.Trigger value="linked-works" height="12" px="0">
                  {t('detail.tabsLinkedWorks')}
                </Tabs.Trigger>
                <Tabs.Trigger value="history" height="12" px="0">
                  {t('detail.tabsHistory')}
                </Tabs.Trigger>
              </Tabs.List>

              <Flex
                gap="2"
                flexShrink={0}
                align="center"
                wrap="wrap"
                pb={{ base: '3', sm: '0' }}
              >
                {primaryFile && !filesQuery.isFailed ? (
                  <OutputDownloadPrimaryButton
                    file={primaryFile}
                    onDownloadError={() => void refreshFileAccess()}
                  />
                ) : null}
                <OutputShareButton />
                {capability.role !== 'reader' ? (
                  <OutputDetailActionsMenu
                    output={output}
                    capability={capability}
                  />
                ) : null}
              </Flex>
            </Flex>
          </Stack>
        </Container>
      </Box>

      {/* Two-column ResearchGate academic content area on #f6f6f6 canvas */}
      <Container
        maxW="64rem"
        px={{ base: '4', md: '6' }}
        py={{ base: '4', lg: '6' }}
      >
        <Grid
          templateColumns={{
            base: 'minmax(0, 1fr)',
            lg: 'minmax(0, 1.95fr) minmax(0, 1fr)',
          }}
          alignItems="start"
          gap="4"
        >
          <Box minW="0">
            <Tabs.Content value="overview" pt="0">
              <Stack gap="4">
                <Box bg="bg.panel" boxShadow="xs">
                  <OutputAbstract
                    abstract={revision?.abstract ?? null}
                    onSaveAbstract={
                      canManageArticle && revision
                        ? async (abstract) => {
                            await updateAbstract(
                              output.id,
                              revision.id,
                              abstract,
                            );
                          }
                        : undefined
                    }
                    figures={
                      canManageArticle || output.figures.length > 0 ? (
                        <OutputFigures
                          output={output}
                          canManage={capability.isOwner}
                          canUpload={canManageArticle}
                        />
                      ) : null
                    }
                  />
                </Box>

                <Box bg="bg.panel" boxShadow="xs">
                  <OutputFullTextSection
                    outputId={output.id}
                    revisionId={revision?.id ?? ''}
                    files={files}
                    canManageArticle={canManageArticle}
                    isFilesLoading={filesQuery.isLoading}
                    isFilesFailed={filesQuery.isFailed}
                    onRetryFiles={() => void filesQuery.refetch()}
                    requestableFiles={output.requestableFiles}
                    onRequestFileAccess={requestFileAccess}
                    onDownloadError={() => void refreshFileAccess()}
                  />
                </Box>
              </Stack>
            </Tabs.Content>

            {/*
             * The linked works tab holds two categories: the works this
             * one is linked to, and the records it reports. They are two
             * panels rather than two sections of one panel, so each keeps
             * the heading the panel shape carries — and so a failure in
             * one category never blanks the other.
             */}
            <Tabs.Content value="linked-works" pt="0">
              <Stack gap="4">
                <OutputLinkedWorks
                  outputId={output.id}
                  canManage={canManageLinks}
                />
                <OutputLinkedRecords
                  outputId={output.id}
                  canManage={canManageRecords}
                  expectedRevisionId={output.currentReleaseId}
                />
              </Stack>
            </Tabs.Content>

            <Tabs.Content value="history" pt="0">
              <OutputHistory outputId={output.id} />
            </Tabs.Content>
          </Box>

          <OutputSidebar output={output} />
        </Grid>
      </Container>
    </Tabs.Root>
  );
}
