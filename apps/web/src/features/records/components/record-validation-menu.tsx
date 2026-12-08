'use client';

import { useState } from 'react';
import { Button } from '@chakra-ui/react';
import { ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { RecordValidationDialog } from './record-validation-dialog';

/**
 * The "Validate" control of the validations section.
 *
 * The control appears only when the backend says the viewer may
 * validate — the authority depends on the kind of check and on the
 * viewer's standing, so the screen asks rather than guesses.
 */
export function RecordValidationMenu({ recordId }: { recordId: string }) {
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
        <ShieldCheck aria-hidden />
        {t('validationAction')}
      </Button>

      <RecordValidationDialog
        open={open}
        onClose={() => setOpen(false)}
        recordId={recordId}
      />
    </>
  );
}
