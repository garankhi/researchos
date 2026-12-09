'use client';

import { useState, type ReactNode } from 'react';
import { Box, Flex, Heading, IconButton } from '@chakra-ui/react';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  AffiliationEntry,
  type AffiliationEntryProps,
} from './affiliation-entry';

/**
 * The card that lists the affiliations.
 *
 * The profile card and the onboarding timeline show the same thing in
 * the same way, so the card is written once here: the panel, the
 * header and the rows.
 *
 * The card opens in view mode, where the history is read and nothing
 * can be changed. The pencil in the header turns the card into edit
 * mode, and then the controls that change the history — add, edit and
 * remove — are shown. The check leaves edit mode again.
 */
export interface AffiliationCardLabels {
  /** The name of the pencil control in the header. */
  editMode: string;
  /** The name of the check control in the header. */
  doneEditing: string;
  /** The name of the add control. */
  add: string;
  /** The name of the edit control on a row. */
  edit: string;
  /** The name of the remove control on a row. */
  remove: string;
}

export interface AffiliationCardProps {
  /** The card's heading. */
  title: string;
  /** The rows the card lists. */
  entries: AffiliationCardEntry[];
  /** Shown in place of the rows when there are none. */
  emptyContent: ReactNode;
  /** The names of the controls. */
  labels: AffiliationCardLabels;
  /** Opens the modal that adds a row. */
  onAdd: () => void;
  /** Opens the modal that edits a row. */
  onEdit: (entry: AffiliationCardEntry, index: number) => void;
  /** Removes a row. */
  onRemove: (entry: AffiliationCardEntry, index: number) => void;
}

/**
 * One row of the card.
 *
 * The row's own data is the institution's; the card adds the key and
 * leaves the controls to itself.
 */
export interface AffiliationCardEntry extends Omit<
  AffiliationEntryProps,
  'action'
> {
  /** The key of the row. */
  key: string;
}

/**
 * The card that lists the affiliations.
 */
export function AffiliationCard({
  title,
  entries,
  emptyContent,
  labels,
  onAdd,
  onEdit,
  onRemove,
}: AffiliationCardProps) {
  const [isEditMode, setIsEditMode] = useState(false);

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
          {title}
          {entries.length > 0 ? ` (${entries.length})` : ''}
        </Heading>

        {isEditMode ? (
          <Flex gap="1" align="center" flexShrink={0}>
            <IconButton
              variant="plain"
              size="xs"
              aria-label={labels.add}
              onClick={onAdd}
            >
              <Plus />
            </IconButton>
            <IconButton
              variant="plain"
              size="xs"
              aria-label={labels.doneEditing}
              onClick={() => setIsEditMode(false)}
            >
              <Check />
            </IconButton>
          </Flex>
        ) : (
          <IconButton
            variant="plain"
            size="xs"
            aria-label={labels.editMode}
            onClick={() => setIsEditMode(true)}
          >
            <Pencil />
          </IconButton>
        )}
      </Flex>

      {entries.length === 0 ? (
        <Box p={{ base: '4', md: '6' }}>{emptyContent}</Box>
      ) : (
        <Box>
          {entries.map((entry, index) => (
            <AffiliationCardRow
              key={entry.key}
              entry={entry}
              showBottomBorder={index < entries.length - 1}
              isEditMode={isEditMode}
              labels={labels}
              onEdit={() => onEdit(entry, index)}
              onRemove={() => onRemove(entry, index)}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}

/**
 * One stint of the history.
 */
function AffiliationCardRow({
  entry,
  showBottomBorder,
  isEditMode,
  labels,
  onEdit,
  onRemove,
}: {
  entry: AffiliationCardEntry;
  /** Whether a separator is drawn under the row. */
  showBottomBorder: boolean;
  /** Whether the card is in edit mode. */
  isEditMode: boolean;
  /** The names of the controls. */
  labels: AffiliationCardLabels;
  /** Opens the modal for this stint. */
  onEdit: () => void;
  /** Removes this stint. */
  onRemove: () => void;
}) {
  const fields: AffiliationEntryProps = {
    name: entry.name,
    logoUrl: entry.logoUrl,
    city: entry.city,
    countryCode: entry.countryCode,
    startMonth: entry.startMonth,
    yearStart: entry.yearStart,
    endMonth: entry.endMonth,
    yearEnd: entry.yearEnd,
    isCurrent: entry.isCurrent,
    positionName: entry.positionName,
    departmentName: entry.departmentName,
    description: entry.description,
  };

  return (
    <Flex
      px={{ base: '4', md: '6' }}
      py="4"
      align="flex-start"
      justify="space-between"
      borderBottomWidth={showBottomBorder ? '1px' : '0'}
      borderColor="border"
    >
      <AffiliationEntry
        {...fields}
        action={
          isEditMode ? (
            <Flex gap="1" flexShrink={0} align="flex-start">
              <IconButton
                variant="plain"
                size="xs"
                colorPalette="red"
                aria-label={labels.remove}
                onClick={onRemove}
              >
                <Trash2 />
              </IconButton>
              <IconButton
                variant="plain"
                size="xs"
                aria-label={labels.edit}
                onClick={onEdit}
              >
                <Pencil />
              </IconButton>
            </Flex>
          ) : null
        }
      />
    </Flex>
  );
}
