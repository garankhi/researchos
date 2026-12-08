import type { ReactNode } from 'react';
import { CreationFileCard } from '@/components/ui/creation-file-card';

/**
 * The card that shows an attached PDF.
 *
 * The card is the shared one — an Article's PDF and a research record's
 * document are the same picture of the same thing.
 */
export function ArticlePdfFileCard({
  file,
  children,
}: {
  file: { name: string; size: number };
  children?: ReactNode;
}) {
  return <CreationFileCard file={file}>{children}</CreationFileCard>;
}
