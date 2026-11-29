'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Badge,
  Box,
  Button,
  Flex,
  Heading,
  Stack,
  Text,
} from '@chakra-ui/react';
import { useTranslations } from 'next-intl';
import { FormTextarea, FormTextField } from '@/components/ui/form';
import { ErrorState, EmptyState } from '@/components/ui/feedback';
import { TopicCombobox } from '@/features/taxonomy';
import {
  createGroupDirectionSchema,
  type CreateGroupDirectionInput,
} from '../../schemas/create-group.schema';
import type { CreateGroupDirectionDraft } from '../../store/create-group-draft-store';

/**
 * The props of the research directions step.
 */
export interface CreateGroupDirectionsStepProps {
  /** The directions the creator already published in the draft. */
  directions: CreateGroupDirectionDraft[];
  /** Adds a direction to the draft. */
  onAdd: (direction: CreateGroupDirectionDraft) => void;
  /** Removes a direction from the draft. */
  onRemove: (index: number) => void;
}

/**
 * The second step of the group creation flow: the research directions.
 *
 * The step is **optional**. A group with no published direction is
 * still a group — the directions are what make it discoverable, and the
 * creator may publish them later from the group's own page.
 *
 * ## Why the list is a list
 *
 * A group usually works across more than one direction, and each one
 * carries its own title, its own details and its own topic. One form
 * that appends to a list therefore beats a single pair of inputs: the
 * creator sees what they have published so far, and can take a
 * direction back before the group exists.
 *
 * The directions live in the draft until the group is created, so
 * nothing is written while the creator is still deciding.
 */
export function CreateGroupDirectionsStep({
  directions,
  onAdd,
  onRemove,
}: CreateGroupDirectionsStepProps) {
  const t = useTranslations('groups.create');

  const [topicId, setTopicId] = useState<string | null>(null);
  const [topicName, setTopicName] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    reset,
    formState: { isDirty },
  } = useForm<CreateGroupDirectionInput>({
    resolver: zodResolver(createGroupDirectionSchema),
    defaultValues: { title: '', description: '', topicId: null },
  });

  const submit = handleSubmit((values) => {
    setSubmitError(null);
    onAdd({
      title: values.title,
      description: values.description,
      topicId: values.topicId,
      topicName,
    });
    /*
     * The form is emptied so the next direction starts from a blank
     * title rather than from the one that was just published. The topic
     * is cleared with it: the direction it pointed at is already
     * recorded.
     */
    reset({ title: '', description: '', topicId: null });
    setTopicId(null);
    setTopicName('');
  });

  return (
    <Stack gap="5">
      <Box>
        <Heading as="h2" size="md" fontWeight="bold">
          {t('directionsStep.title')}
        </Heading>
        <Text textStyle="sm" color="fg.muted" mt="2">
          {t('directionsStep.description')}
        </Text>
      </Box>

      {/*
       * The directions the creator published so far. They are listed
       * rather than edited in place: a direction that was published can
       * be taken back, and the creator can add another one.
       */}
      {directions.length > 0 ? (
        <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '5' }}>
          <Heading as="h3" size="sm" fontWeight="bold" mb="3">
            {t('directionsStep.published', { count: directions.length })}
          </Heading>

          <Stack gap="4">
            {directions.map((direction, index) => (
              <Flex
                key={`${direction.title}-${index}`}
                direction={{ base: 'column', sm: 'row' }}
                gap="3"
                align="start"
                justify="space-between"
              >
                <Stack gap="1" minW="0">
                  <Text fontWeight="semibold">{direction.title}</Text>
                  {direction.description ? (
                    <Text textStyle="sm" color="fg.muted" lineClamp={2}>
                      {direction.description}
                    </Text>
                  ) : null}
                  {direction.topicName ? (
                    <Badge
                      variant="subtle"
                      colorPalette="blue"
                      alignSelf="start"
                    >
                      {direction.topicName}
                    </Badge>
                  ) : null}
                </Stack>

                <Button
                  variant="ghost"
                  size="sm"
                  flexShrink={0}
                  onClick={() => onRemove(index)}
                >
                  {t('directionsStep.remove')}
                </Button>
              </Flex>
            ))}
          </Stack>
        </Box>
      ) : null}

      {/*
       * The form that publishes one direction. It sits in its own panel
       * so the creator can tell the draft list apart from the form they
       * are still filling in.
       */}
      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '5' }}>
        <Heading as="h3" size="sm" fontWeight="bold" mb="3">
          {t('directionsStep.addTitle')}
        </Heading>

        {submitError ? (
          <Box mb="4">
            <ErrorState
              title={t('directionsStep.failed')}
              message={submitError}
            />
          </Box>
        ) : null}

        <form onSubmit={submit} noValidate>
          <Stack gap="4">
            <FormTextField
              name="title"
              label={t('directionsStep.directionTitle')}
              control={control}
              required
            />

            <FormTextarea
              name="description"
              label={t('description')}
              control={control}
              rows={3}
            />

            {/*
             * A direction points at one topic, so the picker is single
             * select: the list closes on the pick and the direction
             * carries that one topic.
             */}
            <Box>
              <Text textStyle="sm" fontWeight="medium" mb="1">
                {t('directionsStep.topic')}
              </Text>
              <TopicCombobox
                multiple={false}
                value={topicId ? [topicId] : []}
                onValueChange={(value, names) => {
                  const next = value[0] ?? null;
                  setTopicId(next);
                  setTopicName(next ? (names[next] ?? '') : '');
                }}
                selectedNames={
                  topicId && topicName ? { [topicId]: topicName } : undefined
                }
                placeholder={t('directionsStep.searchPlaceholder')}
                searchFailedLabel={t('loadError')}
                noResultsLabel={t('directionsStep.noTopic')}
                loadingLabel={t('loadMore')}
              />
            </Box>

            <Flex justify="flex-end">
              <Button type="submit" disabled={!isDirty}>
                {t('directionsStep.add')}
              </Button>
            </Flex>
          </Stack>
        </form>
      </Box>

      {directions.length === 0 ? (
        <EmptyState
          title={t('directionsStep.emptyTitle')}
          message={t('directionsStep.emptyMessage')}
        />
      ) : null}
    </Stack>
  );
}
