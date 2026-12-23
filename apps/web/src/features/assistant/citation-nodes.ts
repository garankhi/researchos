type Node = {
  type: string;
  value?: string;
  children?: Node[];
  position?: { start: { offset?: number } };
  data?: { hName: string; hProperties: Record<string, string> };
};

const count = (text: string) => text.match(/\[\d+\]/g)?.length ?? 0;

/**
 * Turns each “[N]” in the text into a `cite` element with its position in the
 * answer, which selects the tab in `citationTabs`. The server counts every
 * “[N]” of the raw answer, also in code or image text, so this counts there too.
 */
export function citationNodes() {
  return (tree: Node, file: unknown) => {
    const answer = String(file);
    const visit = (node: Node) => {
      node.children = node.children?.flatMap((child) => {
        if (child.type !== 'text' || !child.value) {
          visit(child);
          return [child];
        }
        let place = count(answer.slice(0, child.position?.start.offset ?? 0));
        return child.value.split(/(\[\d+\])/).flatMap((value, i): Node[] => {
          if (i % 2 === 0) return value ? [{ type: 'text', value }] : [];
          return [
            {
              type: 'citation',
              data: {
                hName: 'cite',
                hProperties: {
                  dataRef: value.slice(1, -1),
                  dataPlace: String(place++),
                },
              },
              children: [{ type: 'text', value }],
            },
          ];
        });
      });
    };
    visit(tree);
  };
}
