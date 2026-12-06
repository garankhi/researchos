'use client';

import { useMemo, useState } from 'react';
import {
  Avatar,
  Box,
  Combobox,
  createListCollection,
  Field,
  Portal,
} from '@chakra-ui/react';
import { usePeopleDirectory } from '../hooks/use-people-directory';
import {
  usePeopleCandidates,
  type PeopleCandidate,
} from '../hooks/use-people-candidates';

/**
 * The picker of a researcher for a group or a project.
 *
 * The platform knows its researchers by name, not by an identifier a
 * researcher could be expected to remember, so the screens that add a
 * member search for the person instead of asking for their id. The
 * people come from the search index, so they are the same people the
 * discovery tab finds by name, and the current members of the
 * container are left out by the API.
 *
 * The picker is a single select: one person is picked, their name stays
 * in the input, and their picture is shown beside it. The name and the
 * picture are kept even when the researcher falls out of the results of
 * the current term, so the input never loses the face of the person it
 * holds.
 *
 * Every string is a prop: the picker is shared by the group and the
 * project screens, and each of them words its own surface.
 *
 * @example
 * ```tsx
 * <PeopleCombobox
 *   container="group"
 *   containerId={groupId}
 *   value={userId}
 *   onValueChange={(id, name) => setUserId(id)}
 *   label={t('researcher')}
 *   placeholder={t('searchResearcher')}
 *   searchFailedLabel={t('researcherSearchFailed')}
 *   noResultsLabel={t('noResearcherFound')}
 *   loadingLabel={t('searchingResearchers')}
 *   searchHintLabel={t('researcherSearchHint')}
 * />
 * ```
 */
export function PeopleCombobox(props: PeopleComboboxProps) {
  const {
    value,
    onValueChange,
    label,
    placeholder,
    searchFailedLabel,
    noResultsLabel,
    loadingLabel,
    searchHintLabel,
    disabled = false,
    errorMessage,
  } = props;

  /*
   * Where the people come from.
   *
   * A group or a project that already exists offers its candidates
   * through its own endpoint, which leaves the people who are already on
   * the roster out. The creation flows have no container yet, so they
   * read the researcher directory instead.
   */
  const directory = props.source === 'directory';

  /*
   * The container the person is added to. It is meaningless for the
   * directory, so it falls back to a group — the query never runs in
   * that case.
   */
  const container = props.source === 'directory' ? 'group' : props.container;
  const containerId =
    props.source === 'directory' ? undefined : props.containerId;

  const [open, setOpen] = useState(false);

  /*
   * The term the researcher typed.
   *
   * `null` means the input is not being used for a search — it holds
   * the name of the picked researcher instead. The name is therefore
   * never searched for, and the next search starts from an empty field.
   */
  const [term, setTerm] = useState<string | null>(null);

  /*
   * The people that were picked, kept as they are picked.
   *
   * A picked researcher falls out of the results of the current term,
   * so the name and the picture are kept with the picker — otherwise
   * the input would lose the face of the person it holds.
   */
  const [picked, setPicked] = useState<
    Record<string, { fullName: string; avatarUrl: string | null }>
  >({});

  /*
   * The candidates of the chosen source.
   *
   * The directory is searched as the researcher types; the container's
   * candidates are read from the container's own endpoint. Only one of
   * the two queries ever runs.
   */
  const directoryCandidates = usePeopleDirectory({
    search: term ?? '',
    enabled: open && directory,
  });

  const containerCandidates = usePeopleCandidates({
    container,
    containerId,
    search: term ?? '',
    enabled: open && !directory,
  });

  const candidates = directory ? directoryCandidates : containerCandidates;

  const collection = useMemo(
    () =>
      createListCollection({
        items: candidates.people,
        itemToString: (person) => person.fullName,
        itemToValue: (person) => person.id,
      }),
    [candidates.people],
  );

  /*
   * The picked researcher, as the picker knows them: from the pick
   * itself, or from the results when the caller set the value itself.
   */
  const pickedPerson: PeopleCandidate | undefined = value
    ? picked[value]
      ? {
          id: value,
          fullName: picked[value].fullName,
          avatarUrl: picked[value].avatarUrl,
        }
      : candidates.people.find((person) => person.id === value)
    : undefined;

  /*
   * The text of the input: the term the researcher typed, or the name
   * of the person they picked.
   */
  const inputValue = term ?? pickedPerson?.fullName ?? '';

  function pick(person: PeopleCandidate | undefined) {
    if (!person) {
      setPicked((previous) => {
        const next = { ...previous };
        delete next[value ?? ''];
        return next;
      });
      setTerm(null);
      onValueChange(null, '');
      return;
    }

    setPicked((previous) => ({
      ...previous,
      [person.id]: { fullName: person.fullName, avatarUrl: person.avatarUrl },
    }));
    /*
     * The term is cleared so the next search starts from an empty
     * field, and the name of the picked researcher takes its place.
     */
    setTerm(null);
    onValueChange(person.id, person.fullName);
  }

  function handleValueChange({ value: next }: { value: string[] }) {
    const id = next[0] ?? null;
    if (!id) {
      pick(undefined);
      return;
    }
    const person =
      candidates.people.find((candidate) => candidate.id === id) ??
      (picked[id]
        ? { id, fullName: picked[id].fullName, avatarUrl: picked[id].avatarUrl }
        : undefined);
    pick(person);
  }

  return (
    <Field.Root invalid={Boolean(errorMessage)}>
      <Combobox.Root
        collection={collection}
        value={value ? [value] : []}
        selectionBehavior="preserve"
        inputValue={inputValue}
        disabled={disabled}
        open={open}
        openOnClick
        onOpenChange={({ open: next }) => setOpen(next)}
        onInputValueChange={({ inputValue: next }) => setTerm(next)}
        onValueChange={handleValueChange}
      >
        {label ? <Combobox.Label>{label}</Combobox.Label> : null}
        <Combobox.Control>
          {/*
           * The picture belongs to the name in the input, so it is shown
           * while the input holds the name of the picked researcher and
           * hidden while the researcher is typing a new search.
           */}
          {term === null && pickedPerson ? (
            <Box
              position="absolute"
              insetStart="2"
              top="50%"
              zIndex="1"
              transform="translateY(-50%)"
            >
              <PeopleAvatar
                name={pickedPerson.fullName}
                avatarUrl={pickedPerson.avatarUrl}
              />
            </Box>
          ) : null}
          <Combobox.Input
            placeholder={placeholder}
            aria-label={label ?? placeholder}
            ps={term === null && pickedPerson ? '11' : undefined}
            /*
             * The input holds the name of the picked researcher, so the
             * name is selected when the field is focused: typing replaces
             * it rather than appending to it.
             */
            onFocus={(event) => event.currentTarget.select()}
          />
        </Combobox.Control>
        <Portal>
          <Combobox.Positioner>
            <Combobox.Content
              maxH="64"
              overflowY="auto"
              overflowX="hidden"
              p="1"
              onScroll={(event) => {
                const element = event.currentTarget;
                const atEnd =
                  element.scrollHeight -
                    element.scrollTop -
                    element.clientHeight <
                  8;
                if (
                  atEnd &&
                  candidates.hasNextPage &&
                  !candidates.isFetchingNextPage
                ) {
                  void candidates.fetchNextPage();
                }
              }}
            >
              <Combobox.Empty>
                <Box px="3" py="2" textStyle="sm" color="fg.muted">
                  {candidates.isFailed
                    ? searchFailedLabel
                    : candidates.isLoading
                      ? loadingLabel
                      : (term ?? '').trim().length < 2
                        ? searchHintLabel
                        : noResultsLabel}
                </Box>
              </Combobox.Empty>
              {candidates.people.map((person) => (
                <Combobox.Item
                  key={person.id}
                  item={person}
                  flex="none"
                  alignItems="center"
                  gap="3"
                  px="3"
                  py="2"
                >
                  <PeopleAvatar
                    name={person.fullName}
                    avatarUrl={person.avatarUrl}
                  />
                  <Combobox.ItemText truncate fontWeight="medium">
                    {person.fullName}
                  </Combobox.ItemText>
                </Combobox.Item>
              ))}
              {candidates.isFetchingNextPage ? (
                <Box px="3" py="2" textStyle="sm" color="fg.muted">
                  {loadingLabel}
                </Box>
              ) : null}
            </Combobox.Content>
          </Combobox.Positioner>
        </Portal>
      </Combobox.Root>
      {errorMessage ? <Field.ErrorText>{errorMessage}</Field.ErrorText> : null}
    </Field.Root>
  );
}

/**
 * The props of the picker.
 *
 * The source decides where the people come from: a container that
 * already exists, or the researcher directory for a roster that is
 * still being written. The union is what makes the two sources distinct
 * at the type level: a caller that asks for the directory cannot pass a
 * container id by accident.
 */
export type PeopleComboboxProps = {
  /** The id of the picked researcher, or `null` when none is picked. */
  value: string | null;
  /**
   * Called with the picked researcher.
   *
   * The name travels with the id, so a screen that shows the choice
   * elsewhere does not have to look the name up in a result list that
   * may no longer hold it. Clearing the choice calls back with a
   * `null` id and an empty name.
   */
  onValueChange: (id: string | null, name: string) => void;
  /** The label of the picker. It names the search field as well. */
  label?: string;
  /** The input's placeholder. */
  placeholder: string;
  /** Shown when the people cannot be reached. */
  searchFailedLabel: string;
  /** Shown when nothing matches the term. */
  noResultsLabel: string;
  /** Shown while the people are on their way. */
  loadingLabel: string;
  /** Shown while the term is too short to be a search. */
  searchHintLabel: string;
  /** Whether the picker is read only. */
  disabled?: boolean;
  /** The message shown under the picker when the choice is not valid. */
  errorMessage?: string;
} & (
  | {
      /**
       * Where the people come from.
       *
       * `container` reads the candidates of a group or a project that
       * already exists; `directory` reads the researcher directory,
       * which is what a roster that is still being written needs.
       */
      source?: 'container';
      /** The kind of container the person is added to. */
      container: 'group' | 'project';
      /** The id of the group or the project. */
      containerId: string | undefined;
    }
  | {
      /** Where the people come from. */
      source: 'directory';
    }
);

/**
 * The face of a researcher.
 *
 * A researcher without an avatar is shown by their initials, so every
 * row of the list has a picture of some kind and the list reads as a
 * list of people rather than a list of words.
 */
function PeopleAvatar({
  name,
  avatarUrl,
}: {
  name: string;
  avatarUrl: string | null;
}) {
  return (
    <Avatar.Root size="xs" flexShrink={0}>
      {avatarUrl ? (
        /*
         * The picture fills the frame the root defines. The recipe
         * already sizes it to the root, and an explicit width or height
         * would outrank the recipe and stretch the picture out of its
         * round frame.
         */
        <Avatar.Image src={avatarUrl} alt={name} />
      ) : null}
      <Avatar.Fallback name={name} />
    </Avatar.Root>
  );
}
