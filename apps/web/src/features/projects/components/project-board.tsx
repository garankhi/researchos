'use client';

import { useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  closestCorners,
  useDroppable,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Box, Button, Flex, Heading, Stack, Text } from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { apiErrorCode, apiFieldErrorCodes } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { ErrorState } from '@/components/ui/feedback';
import { FormModal } from '@/components/ui/form-modal';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { FormSelect, FormTextField, FormTextarea } from '@/components/ui/form';
import { getProjectMilestonesControllerFindAllQueryKey } from '@/lib/api';
import {
  applyStageMove,
  groupMilestonesByStage,
  nextStage,
  useProjectMilestoneMove,
  useProjectMilestoneMutations,
} from '../hooks/use-project-hub';
import {
  PROJECT_HEALTHS,
  PROJECT_STAGES,
  type ProjectMember,
  type ProjectMilestone,
  type ProjectStage,
} from '../types';
import { ProjectBoardColumn } from './project-board-column';
import { ProjectBoardSkeleton } from './project-skeletons';

/**
 * The droppable id of a stage column.
 *
 * A column is a drop target in its own right, so a card dropped on the
 * empty space below the cards lands at the end of that column. The prefix
 * keeps the column ids apart from the card ids.
 */
function columnId(stage: ProjectStage): string {
  return `column:${stage}`;
}

/**
 * The project board.
 *
 * Eight columns, one per lifecycle stage, in the fixed pipeline order.
 * A card is dragged from a column to the next one, and the move is
 * applied to the query cache first: the card changes column immediately
 * and the request follows. A failed move is reverted and the failure is
 * rendered next to the board, because a snackbar auto-hides and an error
 * the user did not read is an error they will repeat.
 */
export function ProjectBoard({
  projectId,
  milestones,
  members,
  canManage,
  canEdit,
  isLoading,
}: {
  projectId: string;
  milestones: ProjectMilestone[];
  members: ProjectMember[];
  /** Whether the reader may add and delete cards. */
  canManage: boolean;
  /** Whether the reader may edit a card. */
  canEdit: boolean;
  isLoading: boolean;
}) {
  const t = useTranslations('projects');
  const errors = useTranslations('errors');
  const client = useQueryClient();
  const queryKey = getProjectMilestonesControllerFindAllQueryKey(projectId);
  const move = useProjectMilestoneMove(projectId);
  const { create, update, remove } = useProjectMilestoneMutations(projectId);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<unknown>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ProjectMilestone | null>(null);
  const [deleting, setDeleting] = useState<ProjectMilestone | null>(null);
  const [focusStage, setFocusStage] = useState<ProjectStage | null>(null);
  /*
   * The editor's own failure.
   *
   * The move mutation's error is not read here: it holds the last drag's
   * failure, and a drag that failed hours ago has nothing to say about
   * the dialog the reader is looking at now.
   */
  const [editError, setEditError] = useState<unknown>(null);

  const columnRefs = useRef(new Map<ProjectStage, HTMLDivElement | null>());
  const stripRefs = useRef(new Map<ProjectStage, HTMLButtonElement | null>());

  const columns = useMemo(
    () => groupMilestonesByStage(milestones),
    [milestones],
  );

  // A skeleton is for the initial fetch. Once the board has data, a
  // refetch must not blank it — the board renders from the cache and the
  // move is a mutation on top of it.
  if (isLoading && milestones.length === 0) return <ProjectBoardSkeleton />;

  const activeMilestone = activeId
    ? milestones.find((milestone) => milestone.id === activeId)
    : undefined;

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
    setMoveError(null);
  }

  /**
   * The stage a dropped card lands in.
   *
   * The drop target is either a card or a column. A card gives its stage
   * and the slot it holds; a column gives the stage and the end of it.
   */
  function resolveTarget(
    overId: string,
  ): { stage: ProjectStage; position: number } | null {
    if (overId.startsWith('column:')) {
      const stage = overId.slice('column:'.length) as ProjectStage;
      if (!PROJECT_STAGES.includes(stage)) return null;
      return { stage, position: columns[stage].length };
    }

    const target = milestones.find((milestone) => milestone.id === overId);
    if (!target) return null;
    const index = columns[target.stage].findIndex(
      (milestone) => milestone.id === target.id,
    );
    return { stage: target.stage, position: Math.max(0, index) };
  }

  async function handleDragEnd(event: DragEndEvent) {
    setActiveId(null);
    const { active, over } = event;
    if (!over) return;
    const milestoneId = String(active.id);
    const target = resolveTarget(String(over.id));
    if (!target) return;

    const current = milestones.find(
      (milestone) => milestone.id === milestoneId,
    );
    if (!current) return;
    if (
      current.stage === target.stage &&
      current.position === target.position
    ) {
      return;
    }

    /*
     * The server advances a milestone one stage at a time and never
     * moves it backwards, so a drop that skips a column is not a move
     * the API would accept. Rather than let the request fail, the board
     * refuses the drop and the card stays where it is.
     */
    const allowed = nextStage(current.stage);
    if (target.stage !== current.stage && target.stage !== allowed) {
      return;
    }

    // The snapshot is what a failed move is reverted from.
    const snapshot = milestones;

    client.setQueryData(queryKey, (cached: ProjectMilestone[] | undefined) =>
      cached
        ? applyStageMove(cached, milestoneId, target.stage, target.position)
        : cached,
    );
    setMoveError(null);

    try {
      await move.mutateAsync({
        milestoneId,
        stage: target.stage,
        position: target.position,
      });
    } catch (error) {
      client.setQueryData(queryKey, snapshot);
      setMoveError(error);
    }
  }

  /**
   * The keyboard move.
   *
   * A card advances one stage, which is the only move the server allows.
   */
  async function advance(milestone: ProjectMilestone) {
    const stage = nextStage(milestone.stage);
    if (!stage) return;

    const snapshot = milestones;
    const position = columns[stage].length;

    client.setQueryData(queryKey, (cached: ProjectMilestone[] | undefined) =>
      cached ? applyStageMove(cached, milestone.id, stage, position) : cached,
    );
    setMoveError(null);

    try {
      await move.mutateAsync({
        milestoneId: milestone.id,
        stage,
        position,
      });
    } catch (error) {
      client.setQueryData(queryKey, snapshot);
      setMoveError(error);
    }
  }

  /**
   * The stage strip's keyboard navigation.
   *
   * The strip is the board's index: the arrow keys move along the
   * pipeline, and activating a stage brings its column into view. Without
   * it a keyboard user cannot tell where they are on a board of eight
   * columns.
   *
   * The strip is a toolbar, so it follows the toolbar pattern: one stop
   * in the tab order, and the arrow keys move between the stages. A row
   * of eight buttons would put eight stops in the tab order and eight
   * separate things to tab through on the way to the board.
   */
  function onStripKeyDown(event: React.KeyboardEvent, stage: ProjectStage) {
    const index = PROJECT_STAGES.indexOf(stage);
    let next: number | null = null;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = Math.min(index + 1, PROJECT_STAGES.length - 1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = Math.max(index - 1, 0);
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = PROJECT_STAGES.length - 1;
    }

    if (next === null) return;
    event.preventDefault();
    const target = PROJECT_STAGES[next];
    setFocusStage(target);
    // The focus stays on the strip: moving it to the column would take
    // the reader out of the index they are using.
    stripRefs.current.get(target)?.focus();
  }

  /**
   * Activating a stage.
   *
   * It scrolls the column into view rather than moving the focus there:
   * the column is a list of cards, and the reader who used the index
   * wants to see that column, not to be dropped into it.
   */
  function revealStage(stage: ProjectStage) {
    setFocusStage(stage);
    columnRefs.current.get(stage)?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'nearest',
    });
  }

  return (
    <Box>
      <Flex
        align="center"
        justify="space-between"
        gap="3"
        flexWrap="wrap"
        mb="3"
      >
        <Stack gap="1" minW="0">
          <Heading as="h2" size="md" fontWeight="bold">
            {t('board')}
          </Heading>
          <Text textStyle="xs" color="fg.muted">
            {t('boardHint')}
          </Text>
        </Stack>
        {canManage ? (
          <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
            {t('addMilestone')}
          </Button>
        ) : null}
      </Flex>

      {/*
       * The stage strip: the board's keyboard index.
       *
       * It is a toolbar rather than a tablist, because it does not switch
       * a panel — it brings a column into view, and the column stays
       * visible afterwards. A tablist that never changes what is
       * selected would be a lie to a screen reader.
       *
       * The strip carries the same eight stage names as the column
       * headers below it, so it is labelled in words: without a label it
       * reads as a second set of headers and the reader wonders why the
       * board names its stages twice.
       */}
      <Flex
        role="toolbar"
        aria-label={t('stageStrip')}
        align="center"
        gap="2"
        mb="3"
        overflowX="auto"
        pb="1"
      >
        <Text textStyle="xs" color="fg.muted" flexShrink={0}>
          {t('stageStripLabel')}
        </Text>
        {PROJECT_STAGES.map((stage, index) => (
          <Button
            key={stage}
            ref={(element: HTMLButtonElement | null) => {
              stripRefs.current.set(stage, element);
            }}
            size="xs"
            variant={focusStage === stage ? 'solid' : 'outline'}
            aria-current={focusStage === stage ? 'step' : undefined}
            // The roving tabindex: only the active stage is a tab stop,
            // so the reader tabs onto the strip once and then walks it
            // with the arrow keys.
            tabIndex={
              focusStage === null
                ? index === 0
                  ? 0
                  : -1
                : focusStage === stage
                  ? 0
                  : -1
            }
            onKeyDown={(event) => onStripKeyDown(event, stage)}
            onClick={() => revealStage(stage)}
          >
            {t(`stages.${stage}`)}
          </Button>
        ))}
      </Flex>

      {/*
       * The failure sits next to the board rather than in a snackbar: a
       * toast hides itself, and an error nobody read is an error they
       * will repeat.
       */}
      {moveError ? (
        <Box mb="3">
          <ErrorState
            title={t('moveError')}
            message={resolveErrorCode(
              errors,
              apiErrorCode(moveError),
              t('moveErrorFallback'),
            )}
            onRetry={() => setMoveError(null)}
          />
        </Box>
      ) : null}

      <DndContext
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={(event) => void handleDragEnd(event)}
        onDragCancel={() => setActiveId(null)}
      >
        {/*
         * One set of columns, laid out two ways.
         *
         * On a wide screen the eight columns sit side by side and the
         * board scrolls sideways; on a narrow one they stack. The columns
         * are the same elements either way, so a card's drag registration
         * and the stage strip's focus target are the same node in both
         * layouts.
         */}
        <Flex
          gap="3"
          pb="2"
          overflowX={{ base: 'visible', lg: 'auto' }}
          flexDirection={{ base: 'column', lg: 'row' }}
        >
          {PROJECT_STAGES.map((stage) => (
            <BoardColumn
              key={stage}
              stage={stage}
              milestones={columns[stage]}
              members={members}
              canEdit={canEdit}
              canDelete={canManage}
              canAdvance={canManage}
              onAdvance={(milestone) => void advance(milestone)}
              onEdit={setEditing}
              onDelete={setDeleting}
              registerRef={(element: HTMLDivElement | null) => {
                columnRefs.current.set(stage, element);
              }}
            />
          ))}
        </Flex>

        <DragOverlay>
          {activeMilestone ? (
            <Box
              bg="bg.panel"
              borderWidth="1px"
              borderColor="border"
              p="3"
              shadow="overlayPanel"
              maxW="13rem"
            >
              <Text textStyle="sm" fontWeight="medium" lineClamp={2}>
                {activeMilestone.title}
              </Text>
            </Box>
          ) : null}
        </DragOverlay>
      </DndContext>

      <MilestoneEditor
        open={creating}
        onClose={() => setCreating(false)}
        title={t('addMilestone')}
        submitLabel={t('addMilestone')}
        members={members}
        onSubmit={async (values) => {
          await create.mutateAsync({
            title: values.title,
            dueDate: values.dueDate,
            stage: values.stage,
            status: values.status,
            ownerId: values.ownerId || null,
            notes: values.notes || null,
          });
          setCreating(false);
        }}
        isSubmitting={create.isPending}
        error={create.error}
      />

      <MilestoneEditor
        open={Boolean(editing)}
        onClose={() => {
          setEditing(null);
          setEditError(null);
        }}
        title={t('editMilestone')}
        submitLabel={t('save')}
        members={members}
        milestone={editing}
        onSubmit={async (values) => {
          if (!editing) return;
          setEditError(null);
          try {
            await update.mutateAsync({
              milestoneId: editing.id,
              title: values.title,
              dueDate: values.dueDate,
              status: values.status,
              ownerId: values.ownerId || null,
              notes: values.notes || null,
            });
            /*
             * The stage is not part of the edit.
             *
             * A stage change is a move, and a move is the one write the
             * server guards: a card advances one column at a time and
             * never moves backwards. So the stage the reader picked is
             * applied through the move endpoint, which enforces that
             * rule, rather than through the edit, which does not know
             * about stages.
             */
            if (values.stage !== editing.stage) {
              await move.mutateAsync({
                milestoneId: editing.id,
                stage: values.stage,
                position: columns[values.stage].length,
              });
            }
            setEditing(null);
          } catch (error) {
            // The dialog stays open with the failure on it, so the
            // reader can correct the card and try again.
            setEditError(error);
          }
        }}
        isSubmitting={update.isPending || move.isPending}
        error={editError}
      />

      <ConfirmationModal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title={t('deleteMilestone')}
        body={
          <Text textStyle="sm" color="fg.muted">
            {t('deleteMilestoneNotice', { title: deleting?.title ?? '' })}
          </Text>
        }
        confirmLabel={t('deleteMilestone')}
        cancelLabel={t('cancel')}
        colorPalette="red"
        role="alertdialog"
        isConfirming={remove.isPending}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove.mutateAsync({ milestoneId: deleting.id });
            setDeleting(null);
          } catch {
            // The card stays on the board: the mutation failed, so the
            // board still shows it.
          }
        }}
      />
      {remove.isError ? (
        <Box mt="3">
          <ErrorState
            title={t('saveError')}
            message={resolveErrorCode(
              errors,
              apiErrorCode(remove.error),
              errors('unknown'),
            )}
          />
        </Box>
      ) : null}
    </Box>
  );
}

/**
 * A column of the board, with its own droppable.
 *
 * The droppable is on the column rather than on the cards, so a card
 * dropped on the empty space of a column still lands in that column.
 */
function BoardColumn({
  stage,
  milestones,
  members,
  canEdit,
  canDelete,
  canAdvance,
  onAdvance,
  onEdit,
  onDelete,
  registerRef,
}: {
  stage: ProjectStage;
  milestones: ProjectMilestone[];
  members: ProjectMember[];
  canEdit: boolean;
  canDelete: boolean;
  canAdvance: boolean;
  onAdvance: (milestone: ProjectMilestone) => void;
  onEdit: (milestone: ProjectMilestone) => void;
  onDelete: (milestone: ProjectMilestone) => void;
  registerRef: (element: HTMLDivElement | null) => void;
}) {
  const { setNodeRef } = useDroppable({ id: columnId(stage) });

  return (
    <Box
      ref={(element: HTMLDivElement | null) => {
        setNodeRef(element);
        registerRef(element);
      }}
      tabIndex={-1}
      outline="none"
    >
      <ProjectBoardColumn
        stage={stage}
        milestones={milestones}
        members={members}
        canEdit={canEdit}
        canDelete={canDelete}
        canAdvance={canAdvance}
        onAdvance={onAdvance}
        onEdit={onEdit}
        onDelete={onDelete}
      />
    </Box>
  );
}

/**
 * The milestone editor.
 *
 * The same dialog creates a card and edits one, so the fields cannot
 * drift apart.
 */
function MilestoneEditor({
  open,
  onClose,
  title,
  submitLabel,
  members,
  milestone,
  onSubmit,
  isSubmitting,
  error,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  submitLabel: string;
  members: ProjectMember[];
  milestone?: ProjectMilestone | null;
  onSubmit: (values: {
    title: string;
    dueDate: string;
    stage: ProjectStage;
    status: ProjectMilestone['status'];
    ownerId: string;
    notes: string;
  }) => Promise<void>;
  isSubmitting: boolean;
  error: unknown;
}) {
  const t = useTranslations('projects');
  const errors = useTranslations('errors');

  /*
   * The stages the dropdown offers.
   *
   * A card advances one column at a time and never moves backwards, so
   * the dropdown offers the card's own stage and the next one. Anything
   * else would be a move the server refuses, and offering a choice that
   * cannot be taken is worse than not offering it.
   *
   * A card in the last stage has no next stage, so it has no move to
   * make: the dropdown offers its own stage alone.
   */
  const stageOptions = useMemo(() => {
    if (!milestone) return PROJECT_STAGES;
    const current = PROJECT_STAGES.indexOf(milestone.stage);
    const next = PROJECT_STAGES[current + 1];
    return next ? [milestone.stage, next] : [milestone.stage];
  }, [milestone]);

  const schema = z.object({
    title: z
      .string()
      .trim()
      .min(1, 'title_required')
      .max(255, 'title_too_long'),
    dueDate: z.string().trim().min(1, 'title_required'),
    stage: z.enum(PROJECT_STAGES),
    status: z.enum(PROJECT_HEALTHS),
    ownerId: z.string().trim(),
    notes: z.string().trim().max(2000, 'title_too_long'),
  });

  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={title}
      submitLabel={submitLabel}
      cancelLabel={t('cancel')}
      resolver={zodResolver(schema)}
      defaultValues={{
        title: milestone?.title ?? '',
        dueDate: milestone?.dueDate ?? '',
        stage: milestone?.stage ?? PROJECT_STAGES[0],
        status: milestone?.status ?? PROJECT_HEALTHS[0],
        ownerId: milestone?.ownerId ?? '',
        notes: milestone?.notes ?? '',
      }}
      onSubmit={onSubmit}
      onSubmitError={(failure, setFieldError) => {
        const codes = apiFieldErrorCodes(failure);
        for (const [name, messages] of Object.entries(codes ?? {})) {
          if (messages[0]) setFieldError(name, messages[0]);
        }
      }}
      isSubmitting={isSubmitting}
    >
      <Stack gap="4">
        <FormTextField name="title" label={t('milestoneTitle')} required />
        <FormTextField
          name="dueDate"
          label={t('dueDateLabel')}
          type="date"
          required
        />
        <FormSelect
          name="stage"
          label={t('stage')}
          helperText={milestone ? t('stageHint') : undefined}
        >
          {stageOptions.map((stage) => (
            <option key={stage} value={stage}>
              {t(`stages.${stage}`)}
            </option>
          ))}
        </FormSelect>
        <FormSelect name="status" label={t('healthLabel')}>
          {PROJECT_HEALTHS.map((health) => (
            <option key={health} value={health}>
              {t(`health.${health}`)}
            </option>
          ))}
        </FormSelect>
        <FormSelect name="ownerId" label={t('ownerLabel')}>
          <option value="">{t('unowned')}</option>
          {members.map((member) => (
            <option key={member.userId} value={member.userId}>
              {member.fullName}
            </option>
          ))}
        </FormSelect>
        <FormTextarea name="notes" label={t('notes')} />
      </Stack>
      {error ? (
        <ErrorState
          title={t('saveError')}
          message={resolveErrorCode(
            errors,
            apiErrorCode(error),
            errors('unknown'),
          )}
        />
      ) : null}
    </FormModal>
  );
}
