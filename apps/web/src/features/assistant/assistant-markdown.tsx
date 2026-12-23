'use client';

import { Box, Link } from '@chakra-ui/react';
import { Children, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import LocalLink from '@/components/ui/link';
import { PdfPage } from './assistant-pdf';
import { entityHref } from '@/features/discovery';
import type { AssistantSourceDto } from '@/lib/api/models';

export function sourceHref({ kind, id }: AssistantSourceDto) {
  return kind === 'RESEARCH_RECORD' ? '/records/' + id : entityHref(kind, id);
}

export function AssistantMarkdown({
  text,
  sources = [],
}: {
  text: string;
  sources?: AssistantSourceDto[];
}) {
  // Model-authored URLs never become links. Only the current, server-checked
  // source list can supply an internal destination for a citation.
  function cite(children: ReactNode) {
    if (!sources.length) return children;
    return Children.map(children, (child) => {
      if (typeof child !== 'string') return child;
      return child.split(/(\[[1-9]\d?\])/g).map((chunk, i) => {
        if (i % 2 === 0) return chunk;
        const source = sources[Number(chunk.slice(1, -1)) - 1];
        const href = source && sourceHref(source);
        if (!href) return chunk;
        if (source.kind === 'OUTPUT' && source.fileId && source.page)
          return (
            <PdfPage key={i} source={source}>
              {chunk}
            </PdfPage>
          );
        return (
          <Link asChild key={i} color="blue.fg" fontWeight="semibold">
            <LocalLink
              href={href}
              prefetch={false}
              title={source.title}
              aria-label={chunk + ' ' + source.title}
            >
              {chunk}
            </LocalLink>
          </Link>
        );
      });
    });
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
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={['img', 'a', 'input']}
        unwrapDisallowed
        components={{
          p: ({ children }) => <p>{cite(children)}</p>,
          li: ({ children }) => <li>{cite(children)}</li>,
          strong: ({ children }) => <strong>{cite(children)}</strong>,
          em: ({ children }) => <em>{cite(children)}</em>,
          th: ({ children }) => <th>{cite(children)}</th>,
          td: ({ children }) => <td>{cite(children)}</td>,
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
