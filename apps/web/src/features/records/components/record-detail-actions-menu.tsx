'use client';

import { useState } from 'react';
import {
  IconButton,
  Menu,
  Portal,
  RadioGroup,
  Stack,
  Text,
} from '@chakra-ui/react';
import { Archive, BadgeCheck, Ellipsis, Eye, Pencil } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ConfirmationModal } from '@/components/ui/confirmation-modal';
import { ErrorState } from '@/components/ui/feedback';
import { useSnackbar } from '@/components/providers/snackbar-provider';
import { apiErrorCode } from '@/lib/api-error';
import { resolveErrorCode } from '@/utils/error-messages';
import { useRecordLifecycle } from '../hooks/use-record-lifecycle';
import type { RecordDetail, RecordVisibility } from '../types';
import { VISIBILITY_ORDER } from '../utils/record-visibility';
import { RecordEditDialog } from './record-edit-dialog';
import { RecordValidationDialog } from './record-validation-dialog';

/**
 * The action menu on the record detail page.
 *
 * The menu is the record's operation container, so it stays mounted —
 * more operations will live here. Each entry carries its own
 * permission: a reader sees nothing, and the owner sees the operations
 * their record's state allows.
 *
 * The lifecycle entries are the ones that move the record forward or
 * out of the way. They live in the menu rather than beside the title
 * because they are rare, deliberate acts, not the reader's next click.
 */
export function RecordDetailActionsMenu({ record }: { record: RecordDetail }) {
  const t = useTranslations('records.detail');
  const tLifecycle = useTranslations('records.lifecycle');
  const tErrors = useTranslations('errors');
  const { showSnackbar } = useSnackbar();
  const lifecycle = useRecordLifecycle();

  const [editing, setEditing] = useState(false);
  const [audienceOpen, setAudienceOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [validationOpen, setValidationOpen] = useState(false);
  const [selection, setSelection] = useState<RecordVisibility>(
    record.visibility,
  );
  const [inlineError, setInlineError] = useState<string | null>(null);

  const isOwner = record.isOwner;
  const isArchived = record.recordStatus === 'ARCHIVED';

  // A group audience only exists when the record belongs to a group.
  const audiences = VISIBILITY_ORDER.filter(
    (visibility) => visibility !== 'RESEARCH_GROUP' || Boolean(record.groupId),
  );

  /**
   * Runs a lifecycle action and reports the outcome.
   *
   * The action either moves the record forward or is refused. A refusal
   * is not a crash: the backend answers with a code that names what is
   * missing, and the screen shows it.
   *
   * @returns Whether the action succeeded.
   */
  async function run(
    action: 'confirm' | 'archive',
    successMessage: string,
  ): Promise<boolean> {
    setInlineError(null);
    try {
      if (action === 'confirm') {
        await lifecycle.confirm(record.id);
      } else {
        await lifecycle.archive(record.id);
      }
      showSnackbar({ severity: 'success', message: successMessage });
      return true;
    } catch (error) {
      const message = resolveErrorCode(
        tErrors,
        apiErrorCode(error),
        tLifecycle('refused'),
        'domain',
      );
      setInlineError(message);
      return false;
    }
  }

  async function saveAudience() {
    if (selection === record.visibility || lifecycle.isUpdating) {
      setAudienceOpen(false);
      return;
    }
    setInlineError(null);
    try {
      await lifecycle.update(record.id, { visibility: selection });
      showSnackbar({
        severity: 'success',
        message: t('audienceUpdated'),
      });
      setAudienceOpen(false);
    } catch (error) {
      setInlineError(
        resolveErrorCode(
          tErrors,
          apiErrorCode(error),
          t('audienceUpdateFailed'),
          'domain',
        ),
      );
    }
  }

  if (!isOwner) {
    return null;
  }

  return (
    <>
      <Menu.Root positioning={{ placement: 'bottom-end' }}>
        <Menu.Trigger asChild>
          <IconButton
            variant="ghost"
            size="sm"
            aria-label={t('actionsMenuLabel')}
          >
            <Ellipsis />
          </IconButton>
        </Menu.Trigger>
        <Portal>
          <Menu.Positioner>
            <Menu.Content boxShadow="overlayPanel">
              <Menu.Item
                value="edit"
                layerStyle="interactiveRow"
                onSelect={() => setEditing(true)}
                disabled={isArchived}
              >
                <Pencil />
                {t('editAction')}
              </Menu.Item>

              <Menu.Item
                value="audience"
                layerStyle="interactiveRow"
                onSelect={() => {
                  setSelection(record.visibility);
                  setAudienceOpen(true);
                }}
                disabled={isArchived}
              >
                <Eye />
                {t('audienceAction')}
              </Menu.Item>

              {!isArchived ? (
                <Menu.Item
                  value="change-status"
                  layerStyle="interactiveRow"
                  disabled={
                    record.recordStatus === 'RESEARCHER_CONFIRMED' &&
                    !record.canValidate
                  }
                  onSelect={() => {
                    setInlineError(null);
                    if (record.recordStatus === 'DRAFT') {
                      setConfirmOpen(true);
                    } else if (record.recordStatus === 'RESEARCHER_CONFIRMED') {
                      setValidationOpen(true);
                    } else {
                      setArchiveOpen(true);
                    }
                  }}
                >
                  <BadgeCheck />
                  {tLifecycle('changeStatus')}
                </Menu.Item>
              ) : null}

              {!isArchived ? (
                <Menu.Item
                  value="archive"
                  layerStyle="interactiveRow"
                  onSelect={() => setArchiveOpen(true)}
                >
                  <Archive />
                  {tLifecycle('archive')}
                </Menu.Item>
              ) : null}
            </Menu.Content>
          </Menu.Positioner>
        </Portal>
      </Menu.Root>

      <RecordEditDialog
        open={editing}
        record={record}
        onClose={() => setEditing(false)}
      />

      <ConfirmationModal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={tLifecycle('changeStatus')}
        description={tLifecycle('confirmDescription')}
        body={
          inlineError ? (
            <ErrorState title={tLifecycle('refused')} message={inlineError} />
          ) : null
        }
        confirmLabel={tLifecycle('advanceToConfirmed')}
        colorPalette="blue"
        isConfirming={lifecycle.isConfirming}
        onConfirm={async () => {
          if (await run('confirm', tLifecycle('confirmed'))) {
            setConfirmOpen(false);
          }
        }}
      />

      <RecordValidationDialog
        open={validationOpen}
        onClose={() => setValidationOpen(false)}
        recordId={record.id}
      />

      <ConfirmationModal
        open={audienceOpen}
        onClose={() => setAudienceOpen(false)}
        title={t('audienceDialogTitle')}
        description={t('audienceDialogDesc')}
        body={
          <>
            {inlineError ? (
              <ErrorState
                title={t('audienceUpdateFailed')}
                message={inlineError}
              />
            ) : null}

            <RadioGroup.Root
              value={selection}
              onValueChange={(details) =>
                setSelection(details.value as RecordVisibility)
              }
            >
              <Stack gap="3">
                {audiences.map((visibility) => (
                  <RadioGroup.Item key={visibility} value={visibility}>
                    <RadioGroup.ItemHiddenInput />
                    <RadioGroup.ItemIndicator />
                    <Stack gap="0">
                      <RadioGroup.ItemText>
                        {t(`audience${visibility}`)}
                      </RadioGroup.ItemText>
                      <Text textStyle="sm" color="fg.muted">
                        {t(`audience${visibility}Desc`)}
                      </Text>
                    </Stack>
                  </RadioGroup.Item>
                ))}
              </Stack>
            </RadioGroup.Root>
          </>
        }
        confirmLabel={t('audienceSave')}
        colorPalette="blue"
        isConfirming={lifecycle.isUpdating}
        isConfirmDisabled={selection === record.visibility}
        onConfirm={() => void saveAudience()}
      />

      <ConfirmationModal
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title={t('archiveDialogTitle')}
        description={t('archiveDialogDesc')}
        body={
          inlineError ? (
            <ErrorState title={t('archiveFailed')} message={inlineError} />
          ) : null
        }
        confirmLabel={tLifecycle('archive')}
        isConfirming={lifecycle.isArchiving}
        onConfirm={async () => {
          /*
           * The dialog stays open when the archive is refused, so the
           * reason the backend gave is still on screen when the reader
           * closes it — and the reader does not have to guess whether
           * the archive happened.
           */
          const archived = await run('archive', tLifecycle('archived'));
          if (archived) {
            setArchiveOpen(false);
          }
        }}
      />
    </>
  );
}
