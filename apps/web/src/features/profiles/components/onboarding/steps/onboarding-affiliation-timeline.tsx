'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Flex, Heading, IconButton, Text } from '@chakra-ui/react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { OnboardingAffiliationDto } from '@/lib/api/models';
import {
  openAlexInstitutionType,
  sameAffiliationValues,
} from '../../../schemas/onboarding-affiliation.schema';
import {
  affiliationDefaults,
  toMonth,
  toYear,
  type AffiliationFormValues,
} from '../../../schemas/affiliation-form.schema';
import { OnboardingAffiliationDialog } from './onboarding-affiliation-dialog';

/**
 * The affiliation timeline the researcher edits.
 *
 * The timeline is the one part of the OpenAlex record that is the
 * researcher's own business. The counts, the byline spellings and the
 * topics stay read-only.
 */
export interface OnboardingAffiliationTimelineProps {
  /**
   * The affiliations OpenAlex reports for the confirmed author.
   */
  affiliations: ReadonlyArray<{
    institutionId: string;
    name: string;
    ror?: string | null;
    countryCode?: string | null;
    institutionType?: string | null;
    yearStart?: number | null;
    yearEnd?: number | null;
  }>;
  /**
   * The timeline the researcher edited, or null when they never touched
   * it.
   *
   * Null is not the same as an empty list: null means the finalize
   * call says nothing about the affiliations, so the rows the OpenAlex
   * sync wrote stay as they are.
   */
  values: OnboardingAffiliationDto[] | null;
  /** Records the edited timeline. */
  onChange: (values: OnboardingAffiliationDto[] | null) => void;
}

/**
 * One affiliation, as it is being edited.
 *
 * The years and the months are strings here, not numbers: "the year is
 * unknown" is an empty field rather than a null.
 */
interface AffiliationRow {
  /** The key the row is stored under. */
  institutionId: string;
  /** The institution name, as the researcher spells it. */
  name: string;
  /** The ROR id of the institution, when it has one. */
  ror: string | null;
  /** The ISO country code of the institution. */
  countryCode: string | null;
  /** The kind of institution. */
  institutionType: OnboardingAffiliationDto['institutionType'];
  /** The internal id of the institution in the reference table. */
  institutionRefId: string | null;
  /** The internal id of the department. */
  departmentId: string | null;
  /** The department's name, when it was typed. */
  departmentName: string | null;
  /** The internal id of the position. */
  positionId: string | null;
  /** The position's name, when it was typed. */
  positionName: string | null;
  /** The month the affiliation started. Empty means unknown. */
  startMonth: string;
  /** The first year the affiliation held. Empty means unknown. */
  yearStart: string;
  /** The month the affiliation ended. Empty means still running. */
  endMonth: string;
  /** The last year the affiliation held. Empty means still running. */
  yearEnd: string;
  /** Whether the researcher is still there. */
  isCurrent: boolean;
  /** What the researcher did there. */
  description: string | null;
}

/**
 * The prefix of an institution id the researcher made up.
 *
 * The prefix marks the id as synthetic, so the server can leave the
 * OpenAlex column empty for it.
 */
export const MANUAL_INSTITUTION_ID_PREFIX = 'manual-';

/**
 * The id of an affiliation the researcher added by hand.
 */
function manualInstitutionId(): string {
  return `${MANUAL_INSTITUTION_ID_PREFIX}${crypto.randomUUID()}`;
}

/**
 * An OpenAlex affiliation, as an editable row.
 */
function toRow(affiliation: {
  institutionId: string;
  name: string;
  ror?: string | null;
  countryCode?: string | null;
  institutionType?: string | null;
  yearStart?: number | null;
  yearEnd?: number | null;
}): AffiliationRow {
  return {
    institutionId: affiliation.institutionId,
    name: affiliation.name,
    ror: affiliation.ror ?? null,
    countryCode: affiliation.countryCode ?? null,
    institutionType: openAlexInstitutionType(affiliation.institutionType),
    institutionRefId: null,
    departmentId: null,
    departmentName: null,
    positionId: null,
    positionName: null,
    startMonth: '',
    yearStart:
      affiliation.yearStart == null ? '' : String(affiliation.yearStart),
    endMonth: '',
    yearEnd: affiliation.yearEnd == null ? '' : String(affiliation.yearEnd),
    isCurrent: affiliation.yearEnd == null,
    description: null,
  };
}

/**
 * An editable row, in the API's shape.
 *
 * The institution id is carried through untouched: it is the key the
 * row is stored under.
 */
function toValue(row: AffiliationRow): OnboardingAffiliationDto {
  return {
    institutionId: row.institutionId,
    name: row.name.trim(),
    ror: row.ror,
    countryCode: row.countryCode,
    institutionType: row.institutionType,
    institutionRefId: row.institutionRefId,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    positionId: row.positionId,
    positionName: row.positionName,
    startMonth: toMonth(row.startMonth),
    yearStart: toYear(row.yearStart),
    endMonth: toMonth(row.endMonth),
    yearEnd: toYear(row.yearEnd),
    isCurrent: row.isCurrent,
    description: row.description,
  };
}

/**
 * An editable row, in the form's shape.
 */
function toFormValues(row: AffiliationRow): AffiliationFormValues {
  return affiliationDefaults({
    institutionId: row.institutionId,
    name: row.name,
    institutionRefId: row.institutionRefId,
    institutionRor: row.ror,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    positionId: row.positionId,
    positionName: row.positionName,
    startMonth: toMonth(row.startMonth),
    yearStart: toYear(row.yearStart),
    endMonth: toMonth(row.endMonth),
    yearEnd: toYear(row.yearEnd),
    isCurrent: row.isCurrent,
    description: row.description,
  });
}

/**
 * The affiliation timeline the researcher edits.
 */
export function OnboardingAffiliationTimeline({
  affiliations,
  values,
  onChange,
}: OnboardingAffiliationTimelineProps) {
  const t = useTranslations('onboarding.profileStep.affiliations');

  /*
   * The rows the researcher is editing.
   *
   * The state is seeded once, because the component is remounted when
   * the confirmed author changes.
   */
  const [rows, setRows] = useState<AffiliationRow[]>(() =>
    (values ?? affiliations).map((affiliation) => toRow(affiliation)),
  );

  /*
   * The values the last publish sent.
   *
   * They are the baseline: a timeline that still equals the one the
   * editor started with has not been edited, and the finalize call
   * then says nothing about the affiliations at all.
   */
  const published = useRef<OnboardingAffiliationDto[]>(
    (values ?? affiliations)
      .map((affiliation) => toRow(affiliation))
      .map(toValue),
  );

  /*
   * The pending publish.
   *
   * The recording is immediate rather than debounced: the timeline is
   * edited in a modal, and a modal's save is one event rather than a
   * stream of keystrokes.
   */
  const pending = useRef<OnboardingAffiliationDto[] | null>(null);

  /*
   * The callback is kept in an effect rather than in a ref that is
   * written during render: the flush always calls the current callback.
   */
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const publish = (next: OnboardingAffiliationDto[]) => {
    pending.current = next;

    if (sameAffiliationValues(next, published.current)) {
      return;
    }

    published.current = next;
    onChangeRef.current(next);
  };

  /*
   * The flush on the way out.
   *
   * The step unmounts when the researcher moves to another one, and a
   * pending write would be dropped with it.
   */
  useEffect(() => {
    return () => {
      const due = pending.current;
      pending.current = null;

      if (due !== null && !sameAffiliationValues(due, published.current)) {
        published.current = due;
        onChangeRef.current(due);
      }
    };
  }, []);

  const updateRow = (index: number, patch: Partial<AffiliationRow>) => {
    const next = rows.map((row, position) =>
      position === index ? { ...row, ...patch } : row,
    );
    setRows(next);
    publish(next.map(toValue));
  };

  const removeRow = (index: number) => {
    const next = rows.filter((_, position) => position !== index);
    setRows(next);
    publish(next.map(toValue));
  };

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  const openAdd = () => {
    setEditingIndex(null);
    setDialogOpen(true);
  };

  const openEdit = (index: number) => {
    setEditingIndex(index);
    setDialogOpen(true);
  };

  const editing = editingIndex === null ? null : (rows[editingIndex] ?? null);

  const details = useMemo(
    () =>
      rows.map((row) =>
        [row.departmentName, row.positionName].filter(Boolean).join(' · '),
      ),
    [rows],
  );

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
          {rows.length > 0 ? ` (${rows.length})` : ''}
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

      {rows.length === 0 ? (
        <Box p={{ base: '4', md: '6' }}>
          <Text textStyle="sm" color="fg.muted">
            {t('empty')}
          </Text>
        </Box>
      ) : (
        <Box>
          {rows.map((row, index) => (
            <AffiliationRow
              key={row.institutionId}
              affiliation={row}
              detail={details[index]}
              showBottomBorder={index < rows.length - 1}
              onEdit={() => openEdit(index)}
              onRemove={() => removeRow(index)}
            />
          ))}
        </Box>
      )}

      <OnboardingAffiliationDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        values={editing ? toFormValues(editing) : null}
        onSubmit={(values) => {
          const patch: Partial<AffiliationRow> = {
            name: values.name ?? '',
            ror: values.institutionRor ?? null,
            institutionRefId: values.institutionRefId ?? null,
            departmentId: values.departmentId ?? null,
            departmentName: values.departmentName ?? null,
            positionId: values.positionId ?? null,
            positionName: values.positionName ?? null,
            startMonth: values.startMonth,
            yearStart: values.yearStart,
            endMonth: values.endMonth,
            yearEnd: values.yearEnd,
            isCurrent: values.isCurrent,
            description: values.description ?? null,
          };

          if (editingIndex === null) {
            const next = [
              ...rows,
              {
                ...toRow({
                  institutionId: manualInstitutionId(),
                  name: values.name ?? '',
                  ror: values.institutionRor ?? null,
                  countryCode: null,
                  institutionType: null,
                  yearStart: null,
                  yearEnd: null,
                }),
                ...patch,
              },
            ];
            setRows(next);
            publish(next.map(toValue));
          } else {
            updateRow(editingIndex, patch);
          }

          setDialogOpen(false);
        }}
      />
    </Box>
  );
}

/**
 * One stint of the timeline.
 */
function AffiliationRow({
  affiliation,
  detail,
  showBottomBorder,
  onEdit,
  onRemove,
}: {
  affiliation: AffiliationRow;
  /** The department and the position, on one line. */
  detail: string;
  /** Whether a separator is drawn under the row. */
  showBottomBorder: boolean;
  /** Opens the modal for this stint. */
  onEdit: () => void;
  /** Removes this stint. */
  onRemove: () => void;
}) {
  const t = useTranslations('onboarding.profileStep.affiliations');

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

        {detail ? (
          <Text textStyle="xs" color="fg.muted" truncate>
            {detail}
          </Text>
        ) : null}

        <Text textStyle="xs" color="fg.muted">
          {formatPeriod(affiliation, t('current'))}
        </Text>

        {affiliation.description ? (
          <Text textStyle="xs" color="fg.muted" mt="1">
            {affiliation.description}
          </Text>
        ) : null}
      </Box>

      <Flex gap="1" flexShrink={0}>
        <Button
          variant="plain"
          size="xs"
          layerStyle="researchTextLink"
          px="0"
          onClick={onEdit}
        >
          <Pencil />
          {t('edit')}
        </Button>
        <IconButton
          variant="plain"
          size="xs"
          aria-label={t('remove')}
          onClick={onRemove}
        >
          <Trash2 />
        </IconButton>
      </Flex>
    </Flex>
  );
}

/**
 * The period of a stint, as it is read.
 */
function formatPeriod(row: AffiliationRow, current: string): string {
  const start = row.yearStart.trim() === '' ? null : row.yearStart.trim();
  const end =
    row.isCurrent || row.yearEnd.trim() === '' ? current : row.yearEnd.trim();

  if (start === null) {
    return end;
  }

  return `${start} – ${end}`;
}
