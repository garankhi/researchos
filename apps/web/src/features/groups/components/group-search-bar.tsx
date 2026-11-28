'use client';

import { Box, Flex, IconButton, Input, InputGroup, Stack } from '@chakra-ui/react';
import { Search, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { FieldError } from '@/components/ui/feedback';
import {
  isSearchableGroupTerm,
  MIN_GROUP_SEARCH_LENGTH,
} from '../group-discovery-parameters';

/**
 * The search field of the groups screen.
 *
 * The term is submitted, not typed: the reader presses the search icon
 * or the Enter key, and only then does the term travel to the server.
 * A keystroke does not search — it would send a request per letter and
 * fill the history with half-typed words.
 *
 * The term lives in the URL, so the screen a reader lands on and the
 * term they searched for are the same thing — the result is shareable
 * and the back button steps through the searches.
 */
export function GroupSearchBar({
  term,
  onSearch,
}: {
  /** The term in effect, as the URL holds it. */
  term: string;
  /** Called with the term to put in the URL. */
  onSearch: (term: string) => void;
}) {
  const t = useTranslations('groups.discovery');
  const errorId = useId();
  const [draft, setDraft] = useState(term);
  const [previousTerm, setPreviousTerm] = useState(term);
  /**
   * The URL is the source of truth. When it changes from the outside —
   * the reader pressed back, or cleared the field on another screen —
   * the draft follows it.
   */
  if (term !== previousTerm) {
    setPreviousTerm(term);
    setDraft(term);
  }

  const trimmed = draft.trim();
  const tooShort = trimmed.length > 0 && !isSearchableGroupTerm(trimmed);
  /**
   * The callback is held in a ref so a new one on every render does
   * not restart anything the reader is in the middle of.
   */
  const onSearchRef = useRef(onSearch);
  onSearchRef.current = onSearch;

  return (
    <Stack gap="1">
      <Box
        as="form"
        role="search"
        aria-label={t('searchLabel')}
        onSubmit={(event) => {
          event.preventDefault();
          if (tooShort) return;
          onSearchRef.current(trimmed);
        }}
      >
        <InputGroup
          startElement={
            <Box color="fg.muted" px="2">
              <Search size={18} aria-hidden />
            </Box>
          }
          endElement={
            <Flex align="center" gap="0">
              {draft ? (
                <IconButton
                  type="button"
                  aria-label={t('clearSearch')}
                  variant="ghost"
                  size="sm"
                  color="fg.muted"
                  onClick={() => {
                    setDraft('');
                    /**
                     * Clearing takes the screen back to the default
                     * catalogue — it searches with no term rather than
                     * with an empty one, so the URL carries the browsing
                     * state and not a term that matches nothing.
                     */
                    onSearchRef.current('');
                  }}
                >
                  <X size={18} aria-hidden />
                </IconButton>
              ) : null}
              <IconButton
                type="submit"
                aria-label={t('submitSearch')}
                variant="ghost"
                size="sm"
                color="fg.muted"
                disabled={tooShort}
              >
                <Search size={18} aria-hidden />
              </IconButton>
            </Flex>
          }
        >
          <Input
            type="search"
            value={draft}
            size="md"
            variant="outline"
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchLabel')}
            aria-invalid={Boolean(tooShort)}
            aria-describedby={tooShort ? errorId : undefined}
            css={{ '&::-webkit-search-cancel-button': { display: 'none' } }}
            onChange={(event) => setDraft(event.target.value)}
          />
        </InputGroup>
      </Box>
      {tooShort ? (
        <FieldError id={errorId}>
          {t('searchTooShort', { count: MIN_GROUP_SEARCH_LENGTH })}
        </FieldError>
      ) : null}
    </Stack>
  );
}
