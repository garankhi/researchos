function buildPdf(objects: string[], trailer = ''): Uint8Array {
  let document = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f \n'];
  for (const [index, object] of objects.entries()) {
    offsets.push(`${String(document.length).padStart(10, '0')} 00000 n \n`);
    document += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const crossRef = document.length;
  document += `xref\n0 ${offsets.length}\n${offsets.join('')}trailer\n<< /Root 1 0 R /Size ${offsets.length}${trailer} >>\nstartxref\n${crossRef}\n%%EOF\n`;
  return new TextEncoder().encode(document);
}

function stream(content: string): string {
  return `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
}

export function embeddedTextPdf(pages: string[]): Uint8Array {
  const glyphs = new Map<string, string>();
  let nextGlyph = 128;
  const distinctPages = new Set(pages);
  for (const page of distinctPages) {
    for (const character of page) {
      if (glyphs.has(character)) continue;
      const firstUnit = character.charCodeAt(0);
      const glyph =
        firstUnit >= 32 && firstUnit <= 126 ? firstUnit : nextGlyph++;
      if (glyph > 255) throw new Error('Too many glyphs for the fixture font');
      glyphs.set(character, glyph.toString(16).padStart(2, '0'));
    }
  }
  const mappings = [...glyphs].map(([character, glyph]) => {
    const units = character
      .split('')
      .map((unit) => unit.charCodeAt(0).toString(16).padStart(4, '0'));
    return `<${glyph}> <${units.join('')}>`;
  });
  const toUnicode = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CMapName /FixtureUnicode def
/CMapType 2 def
1 begincodespacerange
<00> <ff>
endcodespacerange
${mappings.length} beginbfchar
${mappings.join('\n')}
endbfchar
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
  const widths = Array<number>(256).fill(500).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${index + 5} 0 R`).join(' ')}] >>`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 4 0 R /FirstChar 0 /LastChar 255 /Widths [${widths}] >>`,
    stream(toUnicode),
  ];
  const streams = new Map<string, number>();
  for (const page of distinctPages) {
    const glyphRun = Array.from(page, (character) =>
      glyphs.get(character),
    ).join('');
    streams.set(page, pages.length + objects.length + 1);
    objects.push(stream(`BT /F1 1 Tf 10 790 Td <${glyphRun}> Tj ET`));
  }
  objects.splice(
    4,
    0,
    ...pages.map(
      (page) =>
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200000 800] /Resources << /Font << /F1 3 0 R >> >> /Contents ${streams.get(page)} 0 R >>`,
    ),
  );
  return buildPdf(objects);
}

export function encryptedPdf(requiresUserPassword: boolean): Uint8Array {
  // Fixed Standard security revision 2 entries for owner password "owner"
  // and user password "reader" or the empty string.
  const [owner, user] = requiresUserPassword
    ? [
        '93fe0d5254ab4c9644693f33c07cb54f587dce1e2682fe9ecea6107a1ef630dd',
        'c586292f76728b4ef343a9f831c38f8c728b429fe9fa399587d47c4775b3c278',
      ]
    : [
        'c92422687facee686e373f10b5c7d04738053152f7e2ee30e11c69ec442576ab',
        '8e17548e890bebba8686da0ce23d20c6acba4cebbd2961e668f3bcb3143b6acc',
      ];
  const id = '11111111111111111111111111111111';
  return buildPdf(
    [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>',
      `<< /Filter /Standard /V 1 /R 2 /P -4 /O <${owner}> /U <${user}> >>`,
    ],
    ` /Encrypt 4 0 R /ID [<${id}> <${id}>]`,
  );
}
