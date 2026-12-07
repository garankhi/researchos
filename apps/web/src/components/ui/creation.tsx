'use client';

import {
  Box,
  Flex,
  Grid,
  Heading,
  HStack,
  Stack,
  Text,
} from '@chakra-ui/react';
import type { ReactNode, RefObject } from 'react';

/**
 * The layout of a creation screen.
 *
 * Every screen that creates something — an Article, a research record —
 * has the same shape: a page on the home background, a header bar that
 * names the thing being created, and a panel that holds the work.
 *
 * The primitives live here rather than in a feature, because both the
 * outputs and the records flows draw the same screen. A feature that
 * grows a third creation flow would use them too.
 */

/**
 * The page a creation screen lives on.
 *
 * The background is the home background, and the panel below the header
 * sits on it — the header is the only part that is not.
 */
export function CreationPage({ children }: { children: ReactNode }) {
  return (
    <Box minH="100dvh" bg="home.background" color="fg">
      {children}
    </Box>
  );
}

/**
 * The header bar of a creation screen.
 *
 * The title is a heading when the step owns the page title — the first
 * step, where the screen names the thing being created. The later steps
 * pass a plain title, because their own panel carries the heading.
 */
export function CreationHeader({
  title,
  illustration,
  width = '3xl',
  heading = true,
  headingRef,
}: {
  title: ReactNode;
  /** The illustration shown beside the title. */
  illustration?: ReactNode;
  /** The width of the header's content, matching the panel below it. */
  width?: string;
  /** Whether the title is the page's `h1`. */
  heading?: boolean;
  /** The ref of the title, for the focus that moves between steps. */
  headingRef?: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <Box bg="bg.panel" borderBottomWidth="1px" px="4">
      <HStack maxW={width} mx="auto" py="4" gap="3">
        {illustration}
        {heading ? (
          <Heading as="h1" ref={headingRef} tabIndex={-1} size="xl">
            {title}
          </Heading>
        ) : (
          <Text fontSize="xl" fontWeight="semibold">
            {title}
          </Text>
        )}
      </HStack>
    </Box>
  );
}

/**
 * The padded area the panel lives in.
 */
export function CreationBody({ children }: { children: ReactNode }) {
  return (
    <Box px={{ base: '3', md: '6' }} py={{ base: '4', md: '8' }}>
      {children}
    </Box>
  );
}

/**
 * The panel that holds the work of a step.
 *
 * The width follows the step: the form steps are narrow and read as a
 * column, while the step that writes the basics of a work is wide
 * enough to sit beside a discovery panel.
 */
export function CreationPanel({
  children,
  width = '3xl',
}: {
  children: ReactNode;
  width?: string;
}) {
  return (
    <Box bg="bg.panel" maxW={width} mx="auto">
      {children}
    </Box>
  );
}

/**
 * The stack of fields inside a panel.
 *
 * The layer style gives the labels their weight and the inputs their
 * edge, so the fields read as a form rather than as a list of inputs.
 */
export function CreationPanelFields({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <Stack layerStyle="formFields" gap="6" p={{ base: '5', md: '8' }}>
      {children}
    </Stack>
  );
}

export function CreationSection({
  title,
  description,
  divided = true,
  children,
}: {
  title: ReactNode;
  /** A line that says what the section is for. */
  description?: ReactNode;
  /** Whether a hairline separates this section from the one above. */
  divided?: boolean;
  children: ReactNode;
}) {
  return (
    <Stack
      gap="4"
      borderTopWidth={divided ? '1px' : undefined}
      pt={divided ? '6' : undefined}
    >
      <Stack gap="1">
        <Heading
          as="h2"
          size="md"
          fontFamily="heading"
          fontWeight="bold"
          letterSpacing="-0.01em"
        >
          {title}
        </Heading>
        {description ? (
          <Text textStyle="sm" color="fg.muted">
            {description}
          </Text>
        ) : null}
      </Stack>
      <Stack gap="5">{children}</Stack>
    </Stack>
  );
}

/**
 * The action row at the foot of a panel.
 *
 * The row is separated from the fields by a divider, because the task
 * changes there: the fields are the work, the row is what to do with it.
 */
export function CreationPanelFooter({
  children,
  stack = false,
}: {
  children: ReactNode;
  /** Stack the actions on narrow screens, as the file step does. */
  stack?: boolean;
}) {
  return (
    <Flex
      borderTopWidth="1px"
      p="4"
      gap="3"
      justify="space-between"
      direction={stack ? { base: 'column', sm: 'row' } : undefined}
      align={stack ? { base: 'stretch', sm: 'center' } : undefined}
    >
      {children}
    </Flex>
  );
}

/**
 * The two-column grid of the step that writes the basics of a work.
 *
 * The form takes three columns and the discovery panel one, so the
 * form is still the wide one on a large screen and the whole grid
 * collapses to a single column on a narrow one.
 */
export function CreationFormGrid({ children }: { children: ReactNode }) {
  return (
    <Grid
      maxW="6xl"
      mx="auto"
      alignItems="start"
      gap="5"
      templateColumns={{
        base: 'minmax(0,1fr)',
        lg: 'minmax(0,3fr) minmax(0,1fr)',
      }}
    >
      {children}
    </Grid>
  );
}

/**
 * The panel beside the form, which explains what the work is for.
 */
export function CreationAside({ children }: { children: ReactNode }) {
  return (
    <Stack
      as="aside"
      hideBelow="lg"
      bg="bg.panel"
      align="center"
      textAlign="center"
      py="8"
      px="5"
      gap="4"
    >
      {children}
    </Stack>
  );
}
