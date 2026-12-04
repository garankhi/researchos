'use client';

import { useId, useMemo, useState } from 'react';
import {
  Avatar,
  Box,
  Combobox,
  createListCollection,
  Field,
  Flex,
  IconButton,
  Portal,
  Stack,
  Text,
} from '@chakra-ui/react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useController, useFormContext } from 'react-hook-form';
import { usePeopleSearch, type PeopleOption } from '../hooks/use-people-search';
import type { ArticleBasics } from './article-basics';

/**
 * The byline of an article.
 *
 * The byline is a list of names in publication order, and every name may
 * be an account on the platform or a name that belongs to nobody here —
 * a co-author abroad, a supervisor who has not signed up.
 *
 * The picker therefore has two halves. The combobox finds the accounts:
 * it searches the researchers by name and shows each of them with their
 * avatar, so two people who share a name are told apart by their face.
 * The list below holds the byline itself, in the order it will be
 * published, and every row can be moved or taken back.
 *
 * @example
 * ```tsx
 * <ArticleAuthorsField userId={userId} />
 * ```
 */
export function ArticleAuthorsField({
  userId,
  onEdit,
}: {
  /** The caller, whose permissions decide which researchers are found. */
  userId?: string;
  /** Called when the byline changes, so the screen can mark it as edited. */
  onEdit?: () => void;
}) {
  const t = useTranslations('articleBasics');
  const errors = useTranslations('errors.codes.fields');
  const { control } = useFormContext<ArticleBasics>();
  const { field, fieldState } = useController({ name: 'authors', control });
  const id = useId();

  const [inputValue, setInputValue] = useState('');
  const [open, setOpen] = useState(false);

  /*
   * The avatars of the accounts that were picked.
   *
   * A picked researcher falls out of the results of the current term, so
   * the picture has to be kept with the byline — otherwise the row would
   * lose its face the moment the researcher typed the next letter.
   */
  const [pickedAvatars, setPickedAvatars] = useState<
    Record<string, string | null>
  >({});
  const search = usePeopleSearch({
    search: inputValue,
    enabled: open,
    userId,
  });

  /*
   * A researcher who is already on the byline is not offered again: the
   * byline lists each person once.
   */
  const chosen = useMemo(
    () =>
      field.value
        .map((author) => author.userId)
        .filter((userId): userId is string => Boolean(userId)),
    [field.value],
  );
  const items = useMemo<PeopleOption[]>(
    () => search.people.filter((person) => !chosen.includes(person.userId)),
    [search.people, chosen],
  );

  const collection = useMemo(
    () =>
      createListCollection({
        items,
        itemToString: (person) => person.displayName,
        itemToValue: (person) => person.userId,
      }),
    [items],
  );

  function change(rows: ArticleBasics['authors']) {
    onEdit?.();
    field.onChange(rows);
  }

  function pick(person: PeopleOption) {
    setPickedAvatars((previous) => ({
      ...previous,
      [person.userId]: person.avatarUrl,
    }));
    change([
      ...field.value,
      { displayName: person.displayName, userId: person.userId },
    ]);
    setInputValue('');
  }

  function move(index: number, offset: number) {
    const rows = [...field.value];
    const target = index + offset;
    [rows[index], rows[target]] = [rows[target], rows[index]];
    change(rows);
  }

  return (
    <Field.Root invalid={fieldState.invalid}>
      <Field.Label htmlFor={id}>{t('authors')}</Field.Label>
      <Stack w="full" bg="bg.subtle" p="3" gap="2">
        {field.value.map((author, index) => (
          <Flex key={index} align="center" gap="2" bg="bg.panel" px="2" py="1">
            <AuthorAvatar
              name={author.displayName}
              avatarUrl={
                author.userId ? (pickedAvatars[author.userId] ?? null) : null
              }
            />
            <Text flex="1" minW="0" overflowWrap="anywhere">
              {author.displayName}
            </Text>
            <IconButton
              type="button"
              size="xs"
              variant="ghost"
              disabled={!index}
              aria-label={t('up', { name: author.displayName })}
              onClick={() => move(index, -1)}
            >
              <ArrowUp />
            </IconButton>
            <IconButton
              type="button"
              size="xs"
              variant="ghost"
              disabled={index === field.value.length - 1}
              aria-label={t('down', { name: author.displayName })}
              onClick={() => move(index, 1)}
            >
              <ArrowDown />
            </IconButton>
            <IconButton
              type="button"
              size="xs"
              variant="ghost"
              aria-label={t('removeAuthor', { name: author.displayName })}
              onClick={() => change(field.value.filter((_, i) => i !== index))}
            >
              <X />
            </IconButton>
          </Flex>
        ))}
        <Combobox.Root
          collection={collection}
          variant="subtle"
          open={open}
          openOnClick
          value={[]}
          selectionBehavior="clear"
          inputValue={inputValue}
          onOpenChange={({ open: next }) => setOpen(next)}
          onInputValueChange={({ inputValue: next }) => {
            setInputValue(next);
            onEdit?.();
          }}
          onValueChange={({ value: [userId] }) => {
            const person = items.find(
              (candidate) => candidate.userId === userId,
            );
            if (person) pick(person);
          }}
        >
          <Combobox.Control>
            <Combobox.Input
              id={id}
              placeholder={t('authorPlaceholder')}
              aria-label={t('authorPlaceholder')}
            />
          </Combobox.Control>
          <Portal>
            <Combobox.Positioner>
              <Combobox.Content
                maxH="64"
                overflowY="auto"
                overflowX="hidden"
                p="1"
              >
                <Combobox.Empty>
                  <Box px="3" py="2" textStyle="sm" color="fg.muted">
                    {t(
                      search.isFailed
                        ? 'accountSearchFailed'
                        : search.isLoading
                          ? 'searchingAccounts'
                          : inputValue.trim().length < 2
                            ? 'authorSearchHint'
                            : 'noPeopleFound',
                    )}
                  </Box>
                </Combobox.Empty>
                {items.map((person) => (
                  <Combobox.Item
                    key={person.userId}
                    item={person}
                    flex="none"
                    alignItems="center"
                    gap="3"
                    px="3"
                    py="2"
                  >
                    <AuthorAvatar
                      name={person.displayName}
                      avatarUrl={person.avatarUrl}
                    />
                    <Combobox.ItemText truncate fontWeight="medium">
                      {person.displayName}
                    </Combobox.ItemText>
                  </Combobox.Item>
                ))}
              </Combobox.Content>
            </Combobox.Positioner>
          </Portal>
        </Combobox.Root>
      </Stack>
      {fieldState.invalid && (
        <Field.ErrorText>{errors('article_authors_invalid')}</Field.ErrorText>
      )}
    </Field.Root>
  );
}

/**
 * The face of a researcher.
 *
 * A researcher without an avatar is shown by their initials, so every
 * row of the list has a picture of some kind and the list reads as a
 * list of people rather than a list of words.
 */
function AuthorAvatar({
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
