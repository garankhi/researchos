'use client';

import { Box, Stack, Text } from '@chakra-ui/react';
import { useFormatter, useTranslations } from 'next-intl';
import type {
  AssistantEvidenceDto,
  AssistantPdfClaimDto,
} from '@/lib/api/models';
import { PdfPage } from './assistant-pdf';
import type { comparisonRows } from './pdf-comparison';

type Sources = AssistantEvidenceDto['sources'];

function Finding({
  claim,
  sources,
}: {
  claim: AssistantPdfClaimDto;
  sources: Sources;
}) {
  return (
    <Text>
      {claim.text}{' '}
      {claim.refs.map((ref) => (
        <PdfPage key={ref} source={sources[ref - 1]}>
          {`[${ref}]`}
        </PdfPage>
      ))}
    </Text>
  );
}

export function AssistantComparison({
  rows,
  sources,
}: {
  rows: NonNullable<ReturnType<typeof comparisonRows>>;
  sources: Sources;
}) {
  const t = useTranslations('assistant.pdf');
  const format = useFormatter();
  return (
    <Box minW="0" css={{ containerType: 'inline-size' }}>
      <Box
        as="table"
        aria-label={t('comparisonTable')}
        width="full"
        tableLayout="fixed"
        borderCollapse="collapse"
        fontSize="sm"
        overflowWrap="anywhere"
        css={{
          '& :is(th, td)': {
            borderWidth: '1px',
            textAlign: 'start',
            verticalAlign: 'top',
            p: '3',
          },
          '& th': { fontWeight: 'semibold' },
          '& thead th': { bg: 'bg.muted' },
          '& thead th:first-of-type': { width: '21%' },
          '& [data-paper-title]': { display: 'none' },
          // A narrow conversation pane can occur on desktop beside the history.
          '@container (max-width: 36rem)': {
            '& thead': {
              position: 'absolute',
              clipPath: 'inset(50%)',
              width: '1px',
              height: '1px',
              overflow: 'hidden',
            },
            '&, & tbody, & tr, & th, & td': { display: 'block' },
            '& tr': { borderWidth: '1px', mb: '3' },
            '& :is(th, td)': { borderWidth: '0', p: '2' },
            '& th': { bg: 'bg.muted' },
            '& td + td': { borderTopWidth: '1px' },
            '& [data-paper-title]': { display: 'block' },
          },
        }}
      >
        <thead>
          <tr>
            <th scope="col">{t('criterion')}</th>
            {rows.titles.map((title, index) => (
              <th scope="col" key={index}>
                {title}
              </th>
            ))}
          </tr>
        </thead>
        {rows.criteria.map(({ aspect, cells, shared }) => (
          <tbody key={aspect}>
            <tr>
              <th scope="row">{t(`aspects.${aspect}`)}</th>
              {cells.map((findings, column) => (
                <td key={column}>
                  <Text
                    data-paper-title=""
                    aria-hidden="true"
                    fontWeight="medium"
                    mb="1"
                  >
                    {rows.titles[column]}
                  </Text>
                  {findings.length ? (
                    <Stack gap="3">
                      {findings.map((claim, i) => (
                        <Finding key={i} claim={claim} sources={sources} />
                      ))}
                    </Stack>
                  ) : (
                    <Text color="fg.muted">{t('noSeparateFindings')}</Text>
                  )}
                </td>
              ))}
            </tr>
            {shared.length > 0 && (
              <tr>
                <th scope="row">{t('shared')}</th>
                <td colSpan={rows.titles.length}>
                  <Stack gap="3">
                    {shared.map(({ titles, claim }, i) => (
                      <Box key={i}>
                        <Text fontWeight="medium" mb="1">
                          {format.list(titles)}
                        </Text>
                        <Finding claim={claim} sources={sources} />
                      </Box>
                    ))}
                  </Stack>
                </td>
              </tr>
            )}
          </tbody>
        ))}
      </Box>
    </Box>
  );
}
