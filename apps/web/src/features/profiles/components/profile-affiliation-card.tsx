'use client';

import { useState } from 'react';
import { Box, Button, Flex, Heading, IconButton, Text } from '@chakra-ui/react';
import { Pencil, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { EmptyState, ErrorState } from '@/components/ui/feedback';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import type { ProfileAffiliationResponseDto } from '../types';
import { useProfileAffiliations } from '../hooks/use-profile-affiliations';
import type { AffiliationFormValues } from '../schemas/affiliation-form.schema';
import { AffiliationDialog, toAffiliationPayload } from './affiliation-dialog';

/**
 * The affiliation history of the researcher.
 *
 * The list is the caller's own, so it is read from the caller's
 * endpoints rather than from the profile of a user id. A visitor sees
 * the profile without it.
 */
export function ProfileAffiliationCard() {
  const t = useTranslations('profile.affiliationsTab');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();

  const {
    affiliations,
    isFailed,
    refetch,
    createAffiliation,
    updateAffiliation,
  } = useProfileAffiliations();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ProfileAffiliationResponseDto | null>(
    null,
  );
  const [submitError, setSubmitError] = useState<string | null>(null);

  const openAdd = () => {
    setEditing(null);
    setSubmitError(null);
    setDialogOpen(true);
  };

  const openEdit = (affiliation: ProfileAffiliationResponseDto) => {
    setEditing(affiliation);
    setSubmitError(null);
    setDialogOpen(true);
  };

  const onSubmit = async (values: AffiliationFormValues) => {
    setSubmitError(null);

    try {
      const payload = toAffiliationPayload(values);

      if (editing) {
        await updateAffiliation(editing.id, payload);
      } else {
        await createAffiliation(payload);
      }

      showSnackbar({ message: t('saved'), severity: 'success' });
      setDialogOpen(false);
      await refetch();
    } catch (error) {
      const code = apiErrorCode(error);
      setSubmitError(
        code
          ? resolveErrorCode(tErrors, code, t('failed'), 'domain')
          : t('failed'),
      );
    }
  };

  return (
    <Box bg="bg.panel" boxShadow="xs">
      <Flex
        px={{ base: '4', md: '6' }}
        py="4"
        borderBottomWidth="1px"
        borderColor="border"
        align="center"
        justify="space-between"
        gap="3"
      >
        <Heading as="h2" size="md" fontWeight="bold">
          {t('title')}
          {affiliations.length > 0 ? ` (${affiliations.length})` : ''}
        </Heading>
        <IconButton
          variant="plain"
          size="xs"
          aria-label={t('add')}
          onClick={openAdd}
        >
          <Plus />
        </IconButton>
      </Flex>

      {isFailed ? (
        <Box p={{ base: '4', md: '6' }}>
          <ErrorState
            title={t('failed')}
            message={t('failed')}
            onRetry={() => void refetch()}
          />
        </Box>
      ) : affiliations.length === 0 ? (
        <Box p={{ base: '4', md: '6' }}>
          <EmptyState title={t('emptyTitle')} message={t('emptyMessage')} />
        </Box>
      ) : (
        <Box>
          {affiliations.map((affiliation, index) => (
            <AffiliationRow
              key={affiliation.id}
              affiliation={affiliation}
              showBottomBorder={index < affiliations.length - 1}
              onEdit={openEdit}
            />
          ))}
        </Box>
      )}

      <AffiliationDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        affiliation={editing}
        onSubmit={onSubmit}
        submitError={submitError}
      />
    </Box>
  );
}

/**
 * One stint of the history.
 */
function AffiliationRow({
  affiliation,
  showBottomBorder,
  onEdit,
}: {
  affiliation: ProfileAffiliationResponseDto;
  /** Whether a separator is drawn under the row. */
  showBottomBorder: boolean;
  /** Opens the modal for this stint. */
  onEdit: (affiliation: ProfileAffiliationResponseDto) => void;
}) {
  const t = useTranslations('profile.affiliationsTab');

  /*
   * The department and the position vary from one stint to the next,
   * so they are shown as one line rather than as two.
   */
  const details = [affiliation.departmentName, affiliation.positionName].filter(
    (value): value is string => Boolean(value),
  );

  return (
    <Flex
      px={{ base: '4', md: '6' }}
      py="4"
      gap="3"
      align="flex-start"
      justify="space-between"
      borderBottomWidth={showBottomBorder ? '1px' : '0'}
      borderColor="border"
    >
      <Box minW="0">
        <Text textStyle="sm" fontWeight="semibold" truncate>
          {affiliation.name}
        </Text>

        {details.length > 0 ? (
          <Text textStyle="xs" color="fg.muted" truncate>
            {details.join(' · ')}
          </Text>
        ) : null}

        <Text textStyle="xs" color="fg.muted">
          {formatPeriod(affiliation, t('present'))}
        </Text>

        {affiliation.description ? (
          <Text textStyle="xs" color="fg.muted" mt="1">
            {affiliation.description}
          </Text>
        ) : null}
      </Box>

      <Button
        variant="plain"
        size="xs"
        layerStyle="researchTextLink"
        px="0"
        flexShrink={0}
        onClick={() => onEdit(affiliation)}
      >
        <Pencil />
        {t('edit')}
      </Button>
    </Flex>
  );
}

/**
 * The period of a stint, as it is read.
 */
function formatPeriod(
  affiliation: ProfileAffiliationResponseDto,
  present: string,
): string {
  const start =
    affiliation.yearStart !== null ? String(affiliation.yearStart) : null;
  const end =
    affiliation.yearEnd !== null ? String(affiliation.yearEnd) : present;

  if (start === null) {
    return end;
  }

  return `${start} – ${end}`;
}
