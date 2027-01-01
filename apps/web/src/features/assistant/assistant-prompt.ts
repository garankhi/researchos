const searchPrefix = '/search ';
const noPdfPrefix = '/nopdf ';
const noPdfPattern = /^\s*\/nopdf\s+/i;

type Choices = { search: boolean; noPdf: boolean };

/**
 * Stores the composer choices with the question. The server enforces them, and
 * a retry after a reload keeps them because it resends the stored question.
 */
export function composePrompt(content: string, { search, noPdf }: Choices) {
  const text =
    search && !/^\/(?:search|pdf|nopdf)(?:\s|$)/i.test(content)
      ? searchPrefix + content
      : content;
  return noPdf && !noPdfPattern.test(text) ? noPdfPrefix + text : text;
}

export function promptPrefixLength({ search, noPdf }: Choices) {
  return (search ? searchPrefix.length : 0) + (noPdf ? noPdfPrefix.length : 0);
}

export function readPrompt(stored: string) {
  const text = stored.replace(noPdfPattern, '');
  return { noPdf: text !== stored, text };
}
