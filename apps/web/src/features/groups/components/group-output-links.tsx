'use client';

import { GroupLineSkeleton } from './group-skeletons';

import { useForm, useWatch } from 'react-hook-form';
import {
  Badge,
  Box,
  Button,
  Heading,
  HStack,
  Stack,
  Text,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { useCurrentUser } from '@/features/identity';
import {
  OutputCard,
  toOutputCardData,
  toRequestablePdf,
} from '@/features/outputs';
import {
  useOutputsControllerFindOne,
  useOutputsControllerFindRevisions,
  outputsControllerFindAll,
  groupOutputLinksControllerList,
  groupOutputLinksControllerRequest,
  groupOutputLinksControllerDecide,
  groupOutputLinksControllerRemove,
} from '@/lib/api';
import { ErrorState } from '@/components/ui/feedback';
import { FormSelect } from '@/components/ui/form';
import { useHubCollection } from '../hooks/use-group-hub';
import type { OutputLink } from '../types';
import {
  HubAction,
  HubEditor,
  HubList,
  HubMenu,
  HubSection,
} from './hub-controls';

/**
 * The curation panel built on the group output links.
 *
 * The group's showcase no longer curates — it lists every work that names
 * the group (see `group-outputs.tsx`). This panel is the earlier,
 * link-based curation: a researcher asks a group to carry a work, the
 * group's lead accepts or rejects it, and an accepted work is pinned to
 * one specific revision.
 *
 * The link endpoints, the link table and the rules they enforce are all
 * still in place. This panel is what remains of the frontend side of
 * them, kept intact so the curation flow can be brought back — or
 * extended — without rebuilding it.
 */

/**
 * One linked work inside the curation panel.
 *
 * The card itself is shared with the profile page — see
 * `features/outputs/components/output-card.tsx`. The group contributes
 * two things the profile does not have: the link's status, and the
 * review decision.
 */
function GroupOutputCard({
  groupId,
  link,
  review,
  canManage,
}: {
  groupId: string;
  link: OutputLink;
  review: boolean;
  canManage: boolean;
}) {
  const t = useTranslations('groups');
  const output = useOutputsControllerFindOne(link.outputId);
  const revisions = useOutputsControllerFindRevisions(link.outputId, {
    query: { enabled: Boolean(output.data) },
  });
  const revisionId = review
    ? link.requestedRevisionId
    : link.acceptedRevisionId;
  const revision = revisions.data?.find((row) => row.id === revisionId);
  // Never substitute the current release for the revision accepted by the group.
  return (
    <Box
      position="relative"
      borderBottomWidth="1px"
      borderColor="border"
      pb="4"
    >
      {output.isPending || (output.isSuccess && revisions.isPending) ? (
        <GroupLineSkeleton />
      ) : output.isError || revisions.isError ? (
        <ErrorState
          title={t('outputUnavailable')}
          onRetry={() => {
            void output.refetch();
            void revisions.refetch();
          }}
        />
      ) : !revision ? (
        <ErrorState
          title={t('revisionUnavailable')}
          onRetry={() => void revisions.refetch()}
        />
      ) : (
        <OutputCard
          data={toOutputCardData({
            id: output.data?.id ?? link.outputId,
            title: revision.title,
            outputType: revision.outputType,
            abstract: revision.abstract,
            venue: revision.venue,
            publisher: revision.publisher,
            releasedAt: revision.releasedAt,
            firstSharedAt: output.data?.firstSharedAt,
            publicationYear: revision.publicationYear,
            doi: output.data?.doi,
            externalUrl: revision.externalUrl,
            sharingStatus: output.data?.sharingStatus,
            audience: output.data?.audience,
            authors: output.data?.authors,
            topics: output.data?.topics,
            downloadablePdf: output.data?.downloadablePdf,
            requestablePdf: toRequestablePdf(output.data?.requestableFiles),
            group: output.data?.group,
          })}
          showBottomBorder={false}
          flush
          headerSlot={
            <HStack gap="2">
              <Badge
                variant="subtle"
                colorPalette={
                  link.status === 'ACCEPTED'
                    ? 'green'
                    : link.status === 'PENDING'
                      ? 'orange'
                      : 'gray'
                }
              >
                {t(`statuses.${review ? link.status : 'ACCEPTED'}`)}
              </Badge>
              {canManage ? (
                <HubMenu positioned>
                  {review ? (
                    <>
                      <HubAction
                        groupId={groupId}
                        label={t('accept')}
                        action={() =>
                          groupOutputLinksControllerDecide(
                            groupId,
                            link.outputId,
                            {
                              status: 'ACCEPTED',
                            },
                          )
                        }
                      />
                      <HubAction
                        groupId={groupId}
                        label={t('reject')}
                        confirm
                        danger
                        action={() =>
                          groupOutputLinksControllerDecide(
                            groupId,
                            link.outputId,
                            {
                              status: 'REJECTED',
                            },
                          )
                        }
                      />
                    </>
                  ) : (
                    <HubAction
                      groupId={groupId}
                      label={t('removeOutput')}
                      confirm
                      danger
                      action={() =>
                        groupOutputLinksControllerRemove(groupId, link.outputId)
                      }
                    />
                  )}
                </HubMenu>
              ) : null}
            </HStack>
          }
          footerSlot={
            link.decisionNote ? (
              <Text textStyle="sm" color="fg.muted">
                {link.decisionNote}
              </Text>
            ) : null
          }
        />
      )}
    </Box>
  );
}

/**
 * The form that asks a group to carry a work.
 */
function LinkOutput({ groupId }: { groupId: string }) {
  const t = useTranslations('groups');
  const user = useCurrentUser();
  const selection = useForm({ defaultValues: { outputId: '' } });
  const outputId = useWatch({ control: selection.control, name: 'outputId' });
  const revisions = useOutputsControllerFindRevisions(outputId, {
    query: { enabled: Boolean(outputId) },
  });
  const outputs = useHubCollection(
    ['group-hub', user?.id, groupId, 'linkable-outputs'],
    Boolean(user),
    (page, signal) =>
      outputsControllerFindAll({ limit: 20, page }, undefined, signal),
  );
  const available =
    outputs.data?.filter(
      (output) =>
        output.sharingStatus === 'SHARED' && output.currentRevision?.releasedAt,
    ) ?? [];

  // The revisions are the submitted fields, and they only exist once an
  // output is chosen. Until then the editor has nothing to submit.
  const revisionFields = revisions.data
    ? [
        {
          name: 'revisionId',
          label: t('chooseRevision'),
          required: true,
          options: [
            { value: '', label: t('chooseRevision') },
            ...revisions.data
              .filter((revision) => revision.releasedAt)
              .map((revision) => ({
                value: revision.id,
                label:
                  t('revision', { number: revision.revisionNo }) +
                  ': ' +
                  revision.title,
              })),
          ],
        },
        {
          name: 'decisionNote',
          label: t('note'),
          type: 'textarea' as const,
          max: 2000,
        },
      ]
    : [];

  return (
    <HubEditor
      groupId={groupId}
      label={t('linkOutput')}
      title={t('linkOutput')}
      fields={revisionFields}
      resetKey={outputId}
      submit={(values) =>
        groupOutputLinksControllerRequest(groupId, {
          outputId,
          revisionId: values.revisionId,
          decisionNote: values.decisionNote || null,
        })
      }
    >
      <Stack gap="3">
        <FormSelect
          name="outputId"
          control={selection.control}
          label={t('output')}
        >
          <option value="">{t('chooseOutput')}</option>
          {available.map((output) => (
            <option key={output.id} value={output.id}>
              {output.currentRevision?.title ?? output.id}
            </option>
          ))}
        </FormSelect>
        {outputs.hasNextPage ? (
          <Button
            variant="outline"
            loading={outputs.isFetchingNextPage}
            onClick={() => void outputs.fetchNextPage()}
          >
            {t('loadMore')}
          </Button>
        ) : null}
        {outputId && revisions.isPending ? <GroupLineSkeleton /> : null}
        {outputId && revisions.isError ? (
          <ErrorState
            title={t('loadError')}
            onRetry={() => void revisions.refetch()}
          />
        ) : null}
      </Stack>
    </HubEditor>
  );
}

/**
 * The curation panel: the works the group accepted, and the requests
 * waiting for its decision.
 */
export function GroupOutputLinks({
  groupId,
  canManage,
}: {
  groupId: string;
  canManage: boolean;
}) {
  const t = useTranslations('groups');
  const user = useCurrentUser();
  const key = ['group-hub', user?.id, groupId, 'output-links'];
  const links = useHubCollection<OutputLink>(
    [...key, 'ACCEPTED'],
    Boolean(user),
    (page, signal) =>
      groupOutputLinksControllerList(
        groupId,
        { page, limit: 20, status: 'ACCEPTED' },
        undefined,
        signal,
      ),
  );
  const pendingLinks = useHubCollection<OutputLink>(
    [...key, 'PENDING'],
    Boolean(user && canManage),
    (page, signal) =>
      groupOutputLinksControllerList(
        groupId,
        { page, limit: 20, status: 'PENDING' },
        undefined,
        signal,
      ),
  );

  return (
    <HubSection
      title={t('outputs')}
      action={canManage ? <LinkOutput groupId={groupId} /> : null}
    >
      <HubList
        query={{
          ...links,
          data: links.data?.filter((link) => link.status === 'ACCEPTED'),
        }}
      >
        {(items) =>
          items.map((link) => (
            <GroupOutputCard
              key={link.outputId}
              groupId={groupId}
              link={link}
              review={false}
              canManage={canManage}
            />
          ))
        }
      </HubList>
      {canManage ? (
        <>
          <Heading as="h3" size="md">
            {t('reviewQueue')}
          </Heading>
          <HubList
            query={{
              ...pendingLinks,
              data: pendingLinks.data?.filter(
                (link) => link.status === 'PENDING',
              ),
            }}
          >
            {(items) =>
              items.map((link) => (
                <GroupOutputCard
                  key={link.outputId}
                  groupId={groupId}
                  link={link}
                  review
                  canManage
                />
              ))
            }
          </HubList>
        </>
      ) : null}
    </HubSection>
  );
}
