'use client';

import { useState } from 'react';
import { Button } from '@chakra-ui/react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { RecordLineageDialog } from './record-lineage-dialog';

/**
 * The "Add" control of the lineage section.
 *
 * Only the owner of the record may write its lineage — the backend
 * refuses anyone else — so the control appears for the owner alone.
 */
export function RecordLineageMenu({ recordId }: { recordId: string }) {
  const t = useTranslations('records.detail');
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        gap="1.5"
        onClick={() => setOpen(true)}
      >
        <Plus aria-hidden />
        {t('addLineage')}
      </Button>

      <RecordLineageDialog
        open={open}
        onClose={() => setOpen(false)}
        recordId={recordId}
      />
    </>
  );
}
