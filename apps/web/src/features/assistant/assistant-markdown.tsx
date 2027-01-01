'use client';

import { Box, Link } from '@chakra-ui/react';
import type { ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import LocalLink from '@/components/ui/link';
import { PdfPage } from './assistant-pdf';
import { entityHref } from '@/features/discovery';
import type {
  AssistantEvidenceDto,
  AssistantSourceDto,
} from '@/lib/api/models';
import { citationNodes } from './citation-nodes';

export function sourceHref({ kind, id }: AssistantSourceDto) {
  return kind === 'RESEARCH_RECORD' ? '/records/' + id : entityHref(kind, id);
}

export function AssistantMarkdown({
  text,
  sources = [],
  tabs,
}: {
  text: string;
  sources?: AssistantSourceDto[];
  /** The tab of a lab page for each “[N]” of the text, in order. */
  tabs?: AssistantEvidenceDto['citationTabs'];
}) {
  // Model-authored URLs never become links. Only the current, server-checked
  // source list can supply an internal destination for a citation.
  function cite(ref: number, place: number, label: ReactNode) {
    const source = sources[ref - 1];
    const page = source && sourceHref(source);
    if (!page) return label;
    if (source.kind === 'OUTPUT' && source.fileId && source.page)
      return <PdfPage source={source}>{label}</PdfPage>;
    const tab = tabs?.[place];
    const href =
      source.kind === 'GROUP' && tab && tab !== 'overview'
        ? `${page}?tab=${tab}`
        : page;
    return (
      <Link asChild color="blue.fg" fontWeight="semibold">
        <LocalLink
          href={href}
          prefetch={false}
          title={source.title}
          aria-label={`[${ref}] ${source.title}`}
        >
          {label}
        </LocalLink>
      </Link>
    );
  }
  return (
    <Box
      minW="0"
      maxW="full"
      lineHeight="tall"
      overflowWrap="anywhere"
      css={{
        '& > * + *': { mt: '3' },
        '& :is(h1,h2,h3,h4,h5,h6)': { fontSize: 'md', fontWeight: 'semibold' },
        '& ul': { listStyleType: 'disc', ps: '5' },
        '& ol': { listStyleType: 'decimal', ps: '5' },
        '& li + li': { mt: '1' },
        '& blockquote': {
          borderInlineStartWidth: '2px',
          ps: '3',
          color: 'fg.muted',
        },
        '& pre': { overflowX: 'auto', bg: 'bg.muted', p: '3' },
        '& code': { bg: 'bg.muted', fontSize: 'sm' },
        '& table': {
          width: 'full',
          fontSize: 'sm',
          borderCollapse: 'collapse',
        },
        '& :is(th,td)': {
          textAlign: 'start',
          borderWidth: '1px',
          p: '2',
          minW: '28',
          verticalAlign: 'top',
        },
        '& th': { bg: 'bg.muted', fontWeight: 'semibold' },
      }}
    >
      <Markdown
        remarkPlugins={[remarkGfm, citationNodes]}
        skipHtml
        disallowedElements={['img', 'a', 'input']}
        unwrapDisallowed
        components={{
          cite: ({ node, children }) =>
            cite(
              Number(node?.properties.dataRef),
              Number(node?.properties.dataPlace),
              children,
            ),
          table: ({ children }) => (
            <Box overflowX="auto" maxW="full">
              <table>{children}</table>
            </Box>
          ),
        }}
      >
        {text}
      </Markdown>
    </Box>
  );
}
