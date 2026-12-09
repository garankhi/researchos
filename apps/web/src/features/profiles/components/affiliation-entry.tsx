'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Box, Flex, Heading, Image, Stack, Text } from '@chakra-ui/react';
import { Landmark } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { resolveApiUrl } from '@/lib/api-url';

/**
 * One stint of the affiliation history.
 *
 * The profile card and the onboarding timeline both show the same
 * thing, so the row is written once here: the icon of the institution
 * on the left, and the text of the stint on the right.
 */
export interface AffiliationEntryProps {
  /** The name of the institution. */
  name: string;
  /** The API path serving the institution's cached logo. */
  logoUrl?: string | null;
  /** The city of the institution. */
  city?: string | null;
  /** The ISO 3166-1 alpha-2 country code of the institution. */
  countryCode?: string | null;
  /** The month the stint started, 1 to 12. */
  startMonth?: number | null;
  /** The year the stint started. */
  yearStart?: number | null;
  /** The month the stint ended, 1 to 12. */
  endMonth?: number | null;
  /** The year the stint ended. */
  yearEnd?: number | null;
  /** Whether the stint is still running. */
  isCurrent?: boolean;
  /** The position held. */
  positionName?: string | null;
  /** The department the position was held in. */
  departmentName?: string | null;
  /** What the researcher did there. */
  description?: string | null;
  /** The controls shown at the end of the row. */
  action?: ReactNode;
}

/**
 * The row of one stint.
 *
 * The text is a column, so the parts of a stint are read in the order
 * they matter: who, where, when, what role, and what was done there.
 */
export function AffiliationEntry({
  name,
  logoUrl,
  city,
  countryCode,
  startMonth,
  yearStart,
  endMonth,
  yearEnd,
  isCurrent,
  positionName,
  departmentName,
  description,
  action,
}: AffiliationEntryProps) {
  const format = useFormatter();
  const locale = useLocale();
  const t = useTranslations('profile.affiliationsTab');
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
  const resolvedLogoUrl = logoUrl ? resolveApiUrl(logoUrl) : null;
  const showLogo = Boolean(
    resolvedLogoUrl && failedLogoUrl !== resolvedLogoUrl,
  );

  const location = useMemo(
    () => formatLocation(city, countryCode, locale),
    [city, countryCode, locale],
  );

  const period = useMemo(() => {
    const start = formatMonthYear(startMonth, yearStart, format);
    const end = isCurrent
      ? t('present')
      : formatMonthYear(endMonth, yearEnd, format);

    if (start && end) {
      return `${start} – ${end}`;
    }

    return start ?? end ?? '';
  }, [startMonth, yearStart, endMonth, yearEnd, isCurrent, format, t]);

  const role = [positionName, departmentName]
    .filter((value): value is string => Boolean(value))
    .join(' · ');

  return (
    <Flex
      gap="3"
      align="flex-start"
      justify="space-between"
      w="full"
      flex="1"
      minW="0"
    >
      {/*
       * The institution's mark.
       *
       * A square of light gray with a white classical building on it:
       * the building reads as an institution rather than as a workplace.
       */}
      {showLogo && resolvedLogoUrl ? (
        <Box
          bg="white"
          borderWidth="1px"
          borderColor="border"
          w="10"
          h="10"
          p="1"
          flexShrink={0}
          display="flex"
          alignItems="center"
          justifyContent="center"
          overflow="hidden"
        >
          <Image
            src={resolvedLogoUrl}
            alt={name}
            maxW="full"
            maxH="full"
            objectFit="contain"
            onError={() => setFailedLogoUrl(resolvedLogoUrl)}
          />
        </Box>
      ) : (
        <Box
          bg="bg.muted"
          color="white"
          w="10"
          h="10"
          flexShrink={0}
          display="flex"
          alignItems="center"
          justifyContent="center"
        >
          <Landmark size={20} aria-hidden="true" />
        </Box>
      )}

      <Stack gap="1" minW="0" flex="1">
        <Heading as="h3" size="md">
          {name}
        </Heading>

        {location ? (
          <Text textStyle="xs" color="fg.muted">
            {location}
          </Text>
        ) : null}

        {period ? (
          <Text textStyle="xs" color="fg.muted">
            {period}
          </Text>
        ) : null}

        {role ? (
          <Text textStyle="sm" color="fg">
            {role}
          </Text>
        ) : null}

        {description ? (
          <Text textStyle="sm" color="fg">
            {description}
          </Text>
        ) : null}
      </Stack>

      {action}
    </Flex>
  );
}

/**
 * The place of an institution, as "City, Country".
 *
 * The country is a code in the data, so it is resolved through the
 * locale rather than through a table of the codes: the reader gets the
 * name in their own language.
 */
function formatLocation(
  city: string | null | undefined,
  countryCode: string | null | undefined,
  locale: string,
): string {
  const country = countryName(countryCode, locale);
  const parts = [city, country].filter((value): value is string =>
    Boolean(value),
  );

  return parts.join(', ');
}

/**
 * The name of a country, in the reader's language.
 */
function countryName(
  countryCode: string | null | undefined,
  locale: string,
): string | null {
  const code = countryCode?.trim().toUpperCase();

  if (!code) {
    return null;
  }

  try {
    const names = new Intl.DisplayNames([locale], { type: 'region' });

    return names.of(code) ?? null;
  } catch {
    // A runtime without the region database falls back to the code.
    return code;
  }
}

/**
 * A month and a year, as "February 2025".
 *
 * A stint OpenAlex prefilled has no month, so the year is shown alone.
 */
function formatMonthYear(
  month: number | null | undefined,
  year: number | null | undefined,
  format: ReturnType<typeof useFormatter>,
): string | null {
  if (year === null || year === undefined) {
    return null;
  }

  const date = new Date(
    Date.UTC(year, month === null || month === undefined ? 0 : month - 1, 1),
  );

  return format.dateTime(
    date,
    month === null || month === undefined
      ? { year: 'numeric', timeZone: 'UTC' }
      : { month: 'long', year: 'numeric', timeZone: 'UTC' },
  );
}
