// The OCR container sits on an internal network, which cannot publish ports. This
// forwarder is its only way in. It copies bytes and never reads the PDF.
import { connect, createServer } from "node:net";

const port = 8884;

createServer((client) => {
  const upstream = connect(port, "ocr");
  client.pipe(upstream);
  upstream.pipe(client);
  client.on("error", () => upstream.destroy());
  upstream.on("error", () => client.destroy());
  // A client that goes away must reach OCR, which then stops its subprocesses.
  client.on("close", () => upstream.destroy());
  // Do not wait for a client that never closes its half.
  upstream.on("close", () => client.end(() => client.destroy()));
}).listen(port, "0.0.0.0");
