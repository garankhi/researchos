import { renderToStaticMarkup } from 'react-dom/server';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';
import { citationNodes } from './citation-nodes';

/** Reference and place of each citation, from the real parser. */
function cites(text: string) {
  const found: string[] = [];
  renderToStaticMarkup(
    <Markdown
      remarkPlugins={[remarkGfm, citationNodes]}
      skipHtml
      disallowedElements={['img', 'a', 'input']}
      unwrapDisallowed
      components={{
        cite: ({ node }) => {
          found.push(
            `${node?.properties.dataRef}@${node?.properties.dataPlace}`,
          );
          return null;
        },
      }}
    >
      {text}
    </Markdown>,
  );
  return found;
}

describe('citationNodes', () => {
  it.each([
    ['nested text', 'An [1] **B [2]**\n\n- Hiring [1] [3]', '1@0 2@1 1@2 3@3'],
    ['tables', '| A | B |\n| - | - |\n| x [1] | y [2] |', '1@0 2@1'],
    ['inline code', 'See `x[1]` and [2]', '2@1'],
    ['a code block', '```py [7]\nx[0] = y[1]\n```\n\nSo [1]', '1@3'],
    ['image text', '![logo [1]](u) then [2]', '2@1'],
    ['a link target', '[a](/x "[1]") then [2]', '2@1'],
    ['a number that is too high to be a source', 'x [100] y [1]', '100@0 1@1'],
  ])('finds the place in the answer after %s', (_, text, expected) => {
    expect(cites(text).join(' ')).toBe(expected);
  });

  it('keeps the text around a citation', () => {
    expect(
      renderToStaticMarkup(
        <Markdown remarkPlugins={[citationNodes]}>A [1], B.</Markdown>,
      ).replace(/<cite[^>]*>/, '<cite>'),
    ).toBe('<p>A <cite>[1]</cite>, B.</p>');
  });
});
