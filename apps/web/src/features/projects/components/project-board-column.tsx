'use client';

import {
  SortableContext,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { Box, Flex, Heading, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import type { ProjectMember, ProjectMilestone, ProjectStage } from '../types';
import { ProjectMilestoneCard } from './project-milestone-card';

/**
 * One stage column of the board.
 *
 * The column is a drop target as well as a list: the cards inside it are
 * sortable, and the column itself accepts a card that is dropped on its
 * empty space. That is why the droppable id is the stage and not a card.
 */
export function ProjectBoardColumn({
  stage,
  milestones,
  members,
  canEdit,
  canDelete,
  canAdvance,
  onAdvance,
  onEdit,
  onDelete,
}: {
  stage: ProjectStage;
  milestones: ProjectMilestone[];
  members: ProjectMember[];
  /** Whether the reader may edit a card. */
  canEdit: boolean;
  /** Whether the reader may delete a card. */
  canDelete: boolean;
  /** Whether a card may advance a stage. */
  canAdvance: boolean;
  onAdvance: (milestone: ProjectMilestone) => void;
  onEdit: (milestone: ProjectMilestone) => void;
  onDelete: (milestone: ProjectMilestone) => void;
}) {
  const t = useTranslations('projects');

  return (
    <Box
      bg="bg.panel"
      borderWidth="1px"
      borderColor="border"
      minW="13rem"
      w="13rem"
      flexShrink={0}
      display="flex"
      flexDirection="column"
    >
      <Flex
        px="3"
        py="2.5"
        borderBottomWidth="1px"
        borderColor="border"
        align="center"
        justify="space-between"
        gap="2"
      >
        <Heading as="h3" size="xs" fontWeight="bold" lineClamp={1}>
          {t(`stages.${stage}`)}
        </Heading>
        <Text textStyle="xs" color="fg.muted">
          {milestones.length}
        </Text>
      </Flex>

      <SortableContext
        items={milestones.map((milestone) => milestone.id)}
        strategy={verticalListSortingStrategy}
      >
        <Stack gap="2" p="2" minH="4rem">
          {milestones.map((milestone) => (
            <ProjectMilestoneCard
              key={milestone.id}
              milestone={milestone}
              owner={members.find(
                (member) => milestone.ownerId === member.userId,
              )}
              canEdit={canEdit}
              canDelete={canDelete}
              canAdvance={canAdvance}
              onAdvance={() => onAdvance(milestone)}
              onEdit={() => onEdit(milestone)}
              onDelete={() => onDelete(milestone)}
            />
          ))}
        </Stack>
      </SortableContext>
    </Box>
  );
}
