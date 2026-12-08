'use client';

import { Box, Button, Flex, Stack, Text } from '@chakra-ui/react';
import { ShieldCheck, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { EmptyState } from '@/components/ui/feedback';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { useSession } from '@/features/identity';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { useRecordValidationMutations } from '../hooks/use-record-validation-mutations';
import type { RecordValidation } from '../types';
import { RecordSection } from './record-section';
import { RecordValidationMenu } from './record-validation-menu';

/**
 * The validations of a record.
 *
 * A validation is an act somebody performs, so this list names who
 * checked the record and what kind of check it was. A record with no
 * validation has not been checked by anybody, and the section says so.
 *
 * The check is self-attested when the validator owns the record: a
 * supervisor who owns their own record may validate it, and the reader
 * deserves to see that the check was their own.
 */
export function RecordValidations({
  recordId,
  validations,
  canValidate,
  isOwner,
}: {
  recordId: string;
  /** The validations the record carries. */
  validations: RecordValidation[];
  /** Whether the viewer may validate this record. */
  canValidate: boolean;
  /** Whether the viewer owns the record. */
  isOwner: boolean;
}) {
  const t = useTranslations('records.detail');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const { user } = useSession();
  const { remove, isRemoving } = useRecordValidationMutations({ recordId });

  async function removeValidation(validationId: string) {
    try {
      await remove(validationId);
      showSnackbar({ severity: 'success', message: t('validationRemoved') });
    } catch (error) {
      showSnackbar({
        severity: 'error',
        message: resolveErrorCode(
          tErrors,
          apiErrorCode(error),
          t('validationRemoveFailed'),
          'domain',
        ),
      });
    }
  }

  return (
    <RecordSection
      title={t('validationTitle')}
      action={
        canValidate ? <RecordValidationMenu recordId={recordId} /> : null
      }
    >
      {validations.length === 0 ? (
        <EmptyState
          title={t('validationEmptyTitle')}
          message={t('validationEmptyMessage')}
        />
      ) : (
        <Stack gap="2">
          {validations.map((validation) => (
            <ValidationRow
              key={validation.id}
              validation={validation}
              canRemove={validation.validatorId === user?.id}
              onRemove={() => void removeValidation(validation.id)}
              isRemoving={isRemoving}
            />
          ))}
        </Stack>
      )}

      {canValidate ? (
        <Box>
          <Text textStyle="xs" color="fg.muted">
            {isOwner ? t('validationOwnerHint') : t('validationHint')}
          </Text>
        </Box>
      ) : null}
    </RecordSection>
  );
}

/**
 * One validation, as a row.
 *
 * The validator is named, because a validation that names nobody carries
 * no trust: the reader has to see WHO checked the record and WHAT kind
 * of check it was.
 */
function ValidationRow({
  validation,
  canRemove,
  onRemove,
  isRemoving,
}: {
  validation: RecordValidation;
  /** Whether the viewer may withdraw this validation. */
  canRemove: boolean;
  onRemove: () => void;
  isRemoving: boolean;
}) {
  const t = useTranslations('records.detail');

  return (
    <Stack gap="1" borderWidth="1px" px="3" py="2">
      <Flex align="center" gap="2" wrap="wrap">
        <ShieldCheck aria-hidden size={16} />
        <Text textStyle="sm" fontWeight="medium">
          {validation.validatorName || t('validationUnknownValidator')}
        </Text>
        <Text textStyle="xs" color="fg.muted">
          {t(`validationType.${validation.validationType}`)}
        </Text>
        {validation.isSelfValidation ? (
          <Text
            textStyle="xs"
            color="fg.muted"
            borderWidth="1px"
            borderRadius="full"
            px="2"
          >
            {t('validationSelf')}
          </Text>
        ) : null}
        {canRemove ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={t('validationRemoveAction')}
            loading={isRemoving}
            onClick={onRemove}
          >
            <Trash2 aria-hidden />
          </Button>
        ) : null}
      </Flex>

      {validation.evidence ? (
        <Text textStyle="xs" color="fg.muted">
          {validation.evidence}
        </Text>
      ) : null}

      {validation.note ? (
        <Text textStyle="sm">{validation.note}</Text>
      ) : null}
    </Stack>
  );
}
