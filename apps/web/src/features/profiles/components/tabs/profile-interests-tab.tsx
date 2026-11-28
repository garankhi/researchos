'use client';

import { useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Flex,
  Heading,
  IconButton,
  Text,
} from '@chakra-ui/react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { TopicCombobox } from '@/features/taxonomy';
import { useProfileInterests } from '../../hooks/use-profile-interests';
import type { ProfileInterestResponseDto } from '../../types';
import { ProfileTabSkeleton } from '../profile-skeletons';

export function ProfileInterestsTab({
  userId,
  isOwner,
}: {
  userId?: string;
  isOwner?: boolean;
}) {
  const t = useTranslations('profile');
  const tInterestStatus = useTranslations('profile.interestStatus');
  const tCommon = useTranslations('common');
  const { showSnackbar } = useSnackbar();

  const {
    interests,
    isLoading,
    isFailed,
    refetch,
    createInterest,
    isCreating,
    updateStatus,
    removeInterest,
  } = useProfileInterests({ userId });

  const [openAddDialog, setOpenAddDialog] = useState(false);
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [inlineActionError, setInlineActionError] = useState<string | null>(
    null,
  );

  const handleAddInterest = async () => {
    if (selectedTopicIds.length === 0) return;
    setInlineActionError(null);
    try {
      for (const topicId of selectedTopicIds) {
        await createInterest(topicId);
      }
      showSnackbar({
        message: t('interestsTab.interestAdded'),
        severity: 'success',
      });
      setOpenAddDialog(false);
      setSelectedTopicIds([]);
    } catch {
      setInlineActionError(t('interestsTab.interestAddError'));
    }
  };

  const handleUpdateStatus = async (
    interest: ProfileInterestResponseDto,
    status: 'ACTIVE' | 'REJECTED',
  ) => {
    setInlineActionError(null);
    try {
      await updateStatus(interest.id, status);
      showSnackbar({
        message:
          status === 'ACTIVE'
            ? t('interestsTab.interestAccepted')
            : t('interestsTab.interestRejected'),
        severity: 'success',
      });
    } catch {
      setInlineActionError(t('updateError'));
    }
  };

  const handleRemoveInterest = async (interest: ProfileInterestResponseDto) => {
    setInlineActionError(null);
    try {
      await removeInterest(interest.id);
      showSnackbar({
        message: t('interestsTab.interestRemoved'),
        severity: 'success',
      });
    } catch {
      setInlineActionError(t('updateError'));
    }
  };

  if (isLoading) {
    return (
      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
        <ProfileTabSkeleton tab="interests" isOwner={isOwner} />
      </Box>
    );
  }

  if (isFailed) {
    return (
      <Box bg="bg.panel" boxShadow="xs" p={{ base: '4', md: '6' }}>
        <ErrorState title={t('loadError')} onRetry={refetch} />
      </Box>
    );
  }

  const displayInterests = isOwner
    ? interests
    : interests.filter((item) => item.status === 'ACTIVE');

  return (
    <Box bg="bg.panel" boxShadow="xs">
      <Flex
        px={{ base: '4', md: '6' }}
        py="4"
        borderBottomWidth="1px"
        borderColor="border"
        justify="space-between"
        align="center"
        gap="3"
        flexWrap="wrap"
      >
        <Heading as="h2" size="md" fontWeight="bold">
          {t('interestsTab.title')} ({displayInterests.length})
        </Heading>

        {isOwner ? (
          <Button
            size="xs"
            onClick={() => {
              setInlineActionError(null);
              setSelectedTopicIds([]);
              setOpenAddDialog(true);
            }}
          >
            <Plus />
            {t('interestsTab.addInterest')}
          </Button>
        ) : null}
      </Flex>

      {inlineActionError && !openAddDialog ? (
        <Box px={{ base: '4', md: '6' }} pt="4">
          <ErrorState title={t('updateError')} message={inlineActionError} />
        </Box>
      ) : null}

      {displayInterests.length === 0 ? (
        <Box p={{ base: '4', md: '6' }}>
          <EmptyState
            title={t('interestsTab.emptyTitle')}
            message={t('interestsTab.emptyMessage')}
          />
        </Box>
      ) : (
        <Box>
          {displayInterests.map((interest, idx) => {
            const { field, subfield, topic } = interest.topicPath;
            const hierarchy = [field?.name, subfield?.name]
              .filter(Boolean)
              .join(' › ');

            return (
              <Box
                key={interest.id}
                py="4"
                px={{ base: '4', md: '6' }}
                borderBottomWidth={
                  idx < displayInterests.length - 1 ? '1px' : '0'
                }
                borderColor="border"
              >
                <Flex
                  direction={{ base: 'column', sm: 'row' }}
                  gap="3"
                  justify="space-between"
                  align={{ base: 'flex-start', sm: 'center' }}
                >
                  <Box flex="1" minW="0">
                    <Flex align="center" gap="2" wrap="wrap">
                      <Text textStyle="sm" fontWeight="semibold">
                        {topic?.name}
                      </Text>
                      {isOwner ? (
                        <Badge
                          variant="subtle"
                          colorPalette={
                            interest.status === 'ACTIVE'
                              ? 'green'
                              : interest.status === 'SUGGESTED'
                                ? 'blue'
                                : 'gray'
                          }
                        >
                          {tInterestStatus(interest.status)}
                        </Badge>
                      ) : null}
                    </Flex>

                    {hierarchy ? (
                      <Text textStyle="xs" color="fg.muted" mt="0.5">
                        {hierarchy}
                      </Text>
                    ) : null}
                  </Box>

                  {isOwner ? (
                    <Flex gap="1" align="center" flexShrink={0}>
                      {interest.status === 'SUGGESTED' ? (
                        <>
                          <IconButton
                            size="xs"
                            variant="outline"
                            colorPalette="green"
                            aria-label={t('interestsTab.acceptInterest')}
                            onClick={() =>
                              void handleUpdateStatus(interest, 'ACTIVE')
                            }
                          >
                            <Check />
                          </IconButton>
                          <IconButton
                            size="xs"
                            variant="outline"
                            colorPalette="red"
                            aria-label={t('interestsTab.rejectInterest')}
                            onClick={() =>
                              void handleUpdateStatus(interest, 'REJECTED')
                            }
                          >
                            <X />
                          </IconButton>
                        </>
                      ) : (
                        <IconButton
                          size="xs"
                          variant="ghost"
                          colorPalette="gray"
                          aria-label={t('interestsTab.removeInterest')}
                          onClick={() => void handleRemoveInterest(interest)}
                        >
                          <Trash2 />
                        </IconButton>
                      )}
                    </Flex>
                  ) : null}
                </Flex>
              </Box>
            );
          })}
        </Box>
      )}

      <ConfirmationModal
        open={openAddDialog}
        onClose={() => setOpenAddDialog(false)}
        title={t('interestsTab.addInterestDialogTitle')}
        description={t('interestsTab.addInterestDialogDesc')}
        body={
          <>
            {inlineActionError && openAddDialog ? (
              <ErrorState
                title={t('interestsTab.interestAddError')}
                message={inlineActionError}
              />
            ) : null}

            <TopicCombobox
              multiple
              value={selectedTopicIds}
              onValueChange={(value) => setSelectedTopicIds(value)}
              placeholder={t('interestsTab.selectTopic')}
              searchFailedLabel={t('interestsTab.searchFailed')}
              noResultsLabel={t('interestsTab.emptyMessage')}
              loadingLabel={t('interestsTab.loadingMore')}
              removeLabel={t('interestsTab.removeInterest')}
            />
          </>
        }
        confirmLabel={tCommon('add')}
        colorPalette="blue"
        isConfirming={isCreating}
        isConfirmDisabled={selectedTopicIds.length === 0}
        onConfirm={() => void handleAddInterest()}
      />
    </Box>
  );
}
