import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { deflateSync } from "node:zlib";

const [source] = process.argv.slice(2);
if (!source)
  throw new Error(
    "Usage: node services/ocr/generate-scanned-fixture.mjs <source.pdf>",
  );
const dpi = 300;
const target = new URL(
  "../../apps/api/test/fixtures/scanned-article-vi.pdf.base64",
  import.meta.url,
);

function readGraymap(pgm) {
  const header = /^P5\s+(?:#[^\n]*\n\s*)*(\d+)\s+(\d+)\s+255\r?\n/.exec(
    pgm.subarray(0, 1024).toString("latin1"),
  );
  if (!header) throw new Error("Expected an 8-bit binary graymap (P5)");
  const width = Number(header[1]);
  const height = Number(header[2]);
  const pixels = pgm.subarray(header[0].length);
  if (pixels.length !== width * height)
    throw new Error("Graymap size does not match its header");
  return { width, height, pixels };
}

function pdfStream(dictionary, data) {
  return Buffer.concat([
    Buffer.from(`<< ${dictionary} /Length ${data.length} >>\nstream\n`),
    data,
    Buffer.from("\nendstream"),
  ]);
}

function imageOnlyPdf({ width, height, pixels }) {
  const pageWidth = (width * 72) / dpi;
  const pageHeight = (height * 72) / dpi;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Scan 4 0 R >> >> /Contents 5 0 R >>`,
    pdfStream(
      `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`,
      deflateSync(pixels),
    ),
    pdfStream(
      "",
      Buffer.from(`q ${pageWidth} 0 0 ${pageHeight} 0 0 cm /Scan Do Q\n`),
    ),
  ];
  const chunks = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1")];
  const offsets = ["0000000000 65535 f \n"];
  let offset = chunks[0].length;
  for (const [index, object] of objects.entries()) {
    offsets.push(`${String(offset).padStart(10, "0")} 00000 n \n`);
    const chunk = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`),
      Buffer.from(object),
      Buffer.from("\nendobj\n"),
    ]);
    chunks.push(chunk);
    offset += chunk.length;
  }
  chunks.push(
    Buffer.from(
      `xref\n0 ${offsets.length}\n${offsets.join("")}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(chunks);
}

const directory = mkdtempSync(join(tmpdir(), "ocr-fixture-"));
try {
  const raster = join(directory, "scan");
  execFileSync(
    "pdftoppm",
    [
      "-f",
      "1",
      "-l",
      "1",
      "-r",
      String(dpi),
      "-gray",
      "-singlefile",
      resolve(source),
      raster,
    ],
    { stdio: "inherit" },
  );
  const pdf = imageOnlyPdf(readGraymap(readFileSync(`${raster}.pgm`)));
  writeFileSync(
    target,
    `${pdf
      .toString("base64")
      .match(/.{1,76}/g)
      .join("\n")}\n`,
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
}
