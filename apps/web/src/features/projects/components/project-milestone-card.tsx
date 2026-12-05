'use client';

import { useSortable } from '@dnd-kit/sortable';
import {
  Badge,
  Box,
  Flex,
  Heading,
  IconButton,
  Menu,
  Portal,
  Stack,
  Text,
} from '@chakra-ui/react';
import { ChevronRight, Ellipsis, GripVertical } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ProjectHealth, ProjectMember, ProjectMilestone } from '../types';

/**
 * The health a milestone reports.
 *
 * The palette is the shared one, so the badge reads the same wherever a
 * health appears.
 */
const HEALTH_PALETTE: Record<ProjectHealth, string> = {
  ON_TRACK: 'green',
  DELAYED: 'orange',
  BLOCKED: 'red',
  COMPLETED: 'blue',
};

/**
 * One card of the board.
 *
 * The card carries the **health**, not the stage: the stage is the column
 * the card sits in, so a card states how it is going rather than where it
 * is. The title, the due date and the owner complete it.
 *
 * The card is draggable by its grip, and it is also reachable by
 * keyboard: the advance button moves the card to the next stage, which
 * is the only move the server allows. A mouse-only board is not an
 * accessible board, so the grip is not the only way to move a card.
 */
export function ProjectMilestoneCard({
  milestone,
  owner,
  canEdit,
  canDelete,
  canAdvance,
  onAdvance,
  onEdit,
  onDelete,
}: {
  milestone: ProjectMilestone;
  /** The member responsible for the milestone, when there is one. */
  owner?: ProjectMember;
  /** Whether the reader may edit the card. */
  canEdit: boolean;
  /** Whether the reader may delete the card. */
  canDelete: boolean;
  /** Whether the card may advance a stage. */
  canAdvance: boolean;
  /** Moves the card to the next stage. */
  onAdvance: () => void;
  /** Opens the editor for the card. */
  onEdit: () => void;
  /** Deletes the card. */
  onDelete: () => void;
}) {
  const t = useTranslations('projects');
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: milestone.id });

  // The drag offset is applied by hand rather than through a helper
  // package, so the card does not depend on a package the app does not
  // declare.
  const dragStyle = transform
    ? {
        transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scaleX(${transform.scaleX}) scaleY(${transform.scaleY})`,
      }
    : undefined;

  return (
    <Box
      ref={setNodeRef}
      style={{ ...dragStyle, transition }}
      bg="bg.panel"
      borderWidth="1px"
      borderColor="border"
      p="3"
      opacity={isDragging ? 0.6 : 1}
    >
      <Stack gap="2">
        <Flex gap="2" align="center" justify="space-between">
          <Badge
            variant="subtle"
            colorPalette={HEALTH_PALETTE[milestone.status]}
          >
            {t(`health.${milestone.status}`)}
          </Badge>

          <Flex gap="1">
            {/*
             * The keyboard path to the next stage. The drag is the mouse
             * path, and the button is the one that always works.
             */}
            {canAdvance ? (
              <IconButton
                size="xs"
                variant="ghost"
                aria-label={t('advanceStage')}
                onClick={onAdvance}
              >
                <ChevronRight />
              </IconButton>
            ) : null}
            {canEdit || canDelete ? (
              <Menu.Root positioning={{ placement: 'bottom-end' }}>
                <Menu.Trigger asChild>
                  <IconButton
                    size="xs"
                    variant="ghost"
                    aria-label={t('milestoneActions')}
                  >
                    <Ellipsis />
                  </IconButton>
                </Menu.Trigger>
                <Portal>
                  <Menu.Positioner>
                    <Menu.Content shadow="overlayPanel" borderRadius="0">
                      {canEdit ? (
                        <Menu.Item
                          value="edit"
                          layerStyle="interactiveRow"
                          onSelect={onEdit}
                        >
                          {t('editMilestone')}
                        </Menu.Item>
                      ) : null}
                      {canDelete ? (
                        <Menu.Item
                          value="delete"
                          layerStyle="interactiveRow"
                          color="fg.error"
                          onSelect={onDelete}
                        >
                          {t('deleteMilestone')}
                        </Menu.Item>
                      ) : null}
                    </Menu.Content>
                  </Menu.Positioner>
                </Portal>
              </Menu.Root>
            ) : null}
            {/*
             * The drag handle. The grip is its own control rather than
             * the whole card, so the card's buttons stay clickable and
             * the accessible name of the handle says what it does.
             */}
            <IconButton
              ref={setActivatorNodeRef}
              size="xs"
              variant="ghost"
              aria-label={t('dragCard')}
              cursor="grab"
              {...attributes}
              {...listeners}
            >
              <GripVertical />
            </IconButton>
          </Flex>
        </Flex>

        <Heading as="h3" size="sm" fontWeight="medium" lineClamp={3}>
          {milestone.title}
        </Heading>

        <Text textStyle="xs" color="fg.muted">
          {t('dueDate', { date: milestone.dueDate })}
        </Text>

        <Text textStyle="xs" color="fg.muted">
          {t('owner', { name: owner?.fullName ?? t('unowned') })}
        </Text>
      </Stack>
    </Box>
  );
}
