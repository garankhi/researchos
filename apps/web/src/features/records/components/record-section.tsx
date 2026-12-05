'use client';

import { Box, Heading, Stack, Text } from '@chakra-ui/react';
import type { ReactNode } from 'react';

/**
 * A panel with a heading and a body — the shape every section of the
 * record detail screen shares.
 */
export function RecordSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <Box bg="bg.panel" boxShadow="xs">
      <Box
        px={{ base: '4', md: '6' }}
        py="4"
        borderBottomWidth="1px"
        borderColor="border"
      >
        <Heading as="h2" size="md" fontWeight="bold">
          {title}
        </Heading>
      </Box>
      <Box p={{ base: '4', md: '6' }}>
        <Stack gap="5">{children}</Stack>
      </Box>
    </Box>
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
