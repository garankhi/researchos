'use client';

import { useState } from 'react';
import { Box, Button, Heading, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import {
  groupDirectionsControllerCreate,
  groupDirectionsControllerUpdate,
  groupDirectionsControllerRemove,
  groupDirectionsControllerRestore,
} from '@/lib/api';
import { TopicCombobox } from '@/features/taxonomy';
import type { Direction } from '../types';
import type { HubArchive } from '../hooks/use-group-hub';
import {
  HubAction,
  HubEditor,
  HubList,
  HubMenu,
  HubSection,
} from './hub-controls';

function DirectionEditor({
  groupId,
  direction,
}: {
  groupId: string;
  direction?: Direction;
}) {
  const t = useTranslations('groups');
  const [topicId, setTopicId] = useState<string | null>(
    direction?.topicId ?? null,
  );
  const [topicLabel, setTopicLabel] = useState(
    direction?.topicPath?.topic.name ?? '',
  );

  return (
    <HubEditor
      groupId={groupId}
      label={direction ? t('edit') : t('publishDirection')}
      title={direction ? t('editDirection') : t('publishDirection')}
      fields={[
        {
          name: 'title',
          label: t('title'),
          initial: direction?.title,
          required: true,
          max: 255,
        },
        {
          name: 'description',
          label: t('description'),
          initial: direction?.description ?? '',
          type: 'textarea',
          max: 10000,
        },
      ]}
      submit={(values) => {
        const data = {
          title: values.title,
          description: values.description || null,
          topicId,
        };
        return direction
          ? groupDirectionsControllerUpdate(groupId, direction.id, data)
          : groupDirectionsControllerCreate(groupId, data);
      }}
    >
      {/*
       * A direction points at one topic, so the picker is single
       * select: the list closes on the pick and the direction carries
       * that one topic.
       */}
      <TopicCombobox
        multiple={false}
        value={topicId ? [topicId] : []}
        onValueChange={(value, names) => {
          const next = value[0] ?? null;
          setTopicId(next);
          setTopicLabel(next ? (names[next] ?? '') : '');
        }}
        selectedNames={
          topicId && topicLabel ? { [topicId]: topicLabel } : undefined
        }
        placeholder={t('searchTopics')}
        searchFailedLabel={t('loadError')}
        noResultsLabel={t('noTopic')}
        loadingLabel={t('loadMore')}
      />
      <Text>
        {t('selectedTopic', {
          topic: topicLabel || t('noTopic'),
        })}
      </Text>
      <Button
        variant="ghost"
        alignSelf="start"
        onClick={() => {
          setTopicId(null);
          setTopicLabel('');
        }}
      >
        {t('clearTopic')}
      </Button>
    </HubEditor>
  );
}

export function GroupDirections({
  groupId,
  canPublish,
  canEdit,
  query,
  archive,
}: {
  groupId: string;
  canPublish: boolean;
  canEdit: boolean;
  query: Parameters<typeof HubList<Direction>>[0]['query'];
  archive?: HubArchive<Direction>;
}) {
  const t = useTranslations('groups');

  /*
   * One direction row.
   *
   * The archived directions are read in the archive dialog, and their
   * row offers the restore rather than the edit.
   */
  const renderRow = (
    direction: Direction,
    index: number,
    total: number,
    archived: boolean,
  ) => (
    <Box
      key={direction.id}
      position="relative"
      borderBottomWidth={index < total - 1 ? '1px' : '0'}
      borderColor="border"
      pb={index < total - 1 ? '4' : '0'}
    >
      <Stack gap="3">
        <Heading as="h3" size="md" pe={canEdit ? '8' : '0'}>
          {direction.title}
        </Heading>
        {direction.topicPath ? (
          <Text textStyle="sm" color="fg.muted">
            {[
              direction.topicPath.field.name,
              direction.topicPath.subfield.name,
              direction.topicPath.topic.name,
            ].join(' / ')}
          </Text>
        ) : null}
        {direction.description ? (
          <Text textStyle="sm" color="fg.muted" lineClamp={3}>
            {direction.description}
          </Text>
        ) : null}
        {canEdit && archived ? (
          <HubMenu positioned>
            <HubAction
              groupId={groupId}
              label={t('restoreDirection')}
              confirm
              action={() =>
                groupDirectionsControllerRestore(groupId, direction.id)
              }
            />
          </HubMenu>
        ) : canEdit ? (
          <HubMenu positioned>
            <DirectionEditor groupId={groupId} direction={direction} />
            <HubAction
              groupId={groupId}
              label={t('removeDirection')}
              confirm
              danger
              action={() =>
                groupDirectionsControllerRemove(groupId, direction.id)
              }
            />
          </HubMenu>
        ) : null}
      </Stack>
    </Box>
  );

  return (
    <HubSection
      title={t('directions')}
      action={canPublish ? <DirectionEditor groupId={groupId} /> : null}
      archive={
        archive
          ? {
              showing: archive.showing,
              toggle: archive.toggle,
              close: archive.close,
              title: t('archivedDirections'),
              content: (
                <HubList query={archive.query} archived>
                  {(directions) =>
                    directions.map((direction, index) =>
                      renderRow(direction, index, directions.length, true),
                    )
                  }
                </HubList>
              ),
            }
          : undefined
      }
    >
      <HubList query={query}>
        {(directions) =>
          directions.map((direction, index) =>
            renderRow(direction, index, directions.length, false),
          )
        }
      </HubList>
    </HubSection>
  );
}
