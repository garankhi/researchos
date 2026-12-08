'use client';

import { Box, Flex, Heading, Stack, Text } from '@chakra-ui/react';
import type { ReactNode } from 'react';

/**
 * A panel with a heading and a body — the shape every section of the
 * record detail screen shares.
 *
 * The optional `action` sits on the right of the heading, so a section
 * that has something to add can offer it without moving the heading out
 * of the way.
 */
export function RecordSection({
  title,
  action,
  children,
}: {
  title: string;
  /** Rendered on the right of the heading, in the header row. */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Flex direction="column" bg="bg.panel" boxShadow="xs">
      <Flex
        align="center"
        justify="space-between"
        gap="3"
        px={{ base: '4', md: '6' }}
        py="4"
        borderBottomWidth="1px"
        borderColor="border"
      >
        <Heading as="h2" size="md" fontWeight="bold">
          {title}
        </Heading>
        {action ? <Box flexShrink={0}>{action}</Box> : null}
      </Flex>
      <Stack gap="5" p={{ base: '4', md: '6' }}>
        {children}
      </Stack>
    </Flex>
  );
}

/**
 * A labelled block of prose inside a section.
 */
export function RecordField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <Box>
      <Text
        textStyle="xs"
        color="fg.muted"
        textTransform="uppercase"
        letterSpacing="wide"
      >
        {label}
      </Text>
      <Text textStyle="sm" mt="1" whiteSpace="pre-wrap">
        {children}
      </Text>
    </Box>
  );
}

/**
 * The label of a group of rows inside a section.
 */
export function RecordFieldLabel({ children }: { children: ReactNode }) {
  return (
    <Text
      textStyle="xs"
      color="fg.muted"
      textTransform="uppercase"
      letterSpacing="wide"
    >
      {children}
    </Text>
  );
}
