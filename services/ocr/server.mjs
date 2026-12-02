import { spawn } from "node:child_process";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const port = 8884;
const maxPdfBytes = 50 * 1024 * 1024;
const maxTextLength = 100_000;
const maxWaiting = 2;
const uploadTimeoutMs = 60_000;
const headersTimeoutMs = 60_000;
const drainTimeoutMs = 60_000;
const pageTimeoutMs = Number(
  process.env.ARTICLE_FULL_TEXT_OCR_PAGE_TIMEOUT_MS ?? 60_000,
);
if (
  !Number.isInteger(pageTimeoutMs) ||
  pageTimeoutMs < 1 ||
  pageTimeoutMs > 2_147_483_647
) {
  throw new Error("Invalid ARTICLE_FULL_TEXT_OCR_PAGE_TIMEOUT_MS");
}

const uploadTimeout = new Error("Upload timeout");
const pdfTooLarge = new Error("PDF too large");
const waiting = [];
let active = false;

function reject(response, status) {
  response.writeHead(status, { Connection: "close" }).end();
}

function runTool(command, args, signal, capture = "none") {
  signal.throwIfAborted();
  return new Promise((resolve, rejectTool) => {
    const child = spawn(command, args, {
      env: { ...process.env, LC_ALL: "C", OMP_THREAD_LIMIT: "1" },
      signal,
      killSignal: "SIGKILL",
      stdio: ["ignore", capture === "none" ? "ignore" : "pipe", "ignore"],
    });
    let text = "";
    let failure;
    child.on("error", (error) => {
      failure = error;
    });
    if (child.stdout) {
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        if (capture === "tail") text = (text + chunk).slice(-maxTextLength);
        else text += chunk.slice(0, maxTextLength - text.length);
      });
    }
    // Wait for close even on abort so cleanup never races a subprocess or its pipes.
    child.once("close", (code) => {
      if (failure || code !== 0 || signal.aborted) {
        rejectTool(
          signal.reason ??
            failure ??
            new Error(`${command} exited with code ${code}`),
        );
      } else {
        resolve(text);
      }
    });
  });
}

async function recognizePage(directory, pdf, page, language, requestSignal) {
  const raster = join(directory, "page");
  const image = `${raster}.pgm`;
  const deadline = AbortSignal.timeout(pageTimeoutMs);
  const signal = AbortSignal.any([requestSignal, deadline]);
  try {
    const range = ["-f", String(page), "-l", String(page)];
    const info = await runTool("pdfinfo", [...range, pdf], signal, "tail");
    // Page dimensions follow PDF-supplied metadata in pdfinfo's output.
    const sizes = [
      ...info.matchAll(/^Page +(\d+) +size: +(\S+) x (\S+) pts\b/gm),
    ];
    const size = sizes.at(-1);
    if (!size || Number(size[1]) !== page)
      return { page, status: "error", text: "" };
    // Poppler's -scale-to also upscales smaller pages, so apply it only above the cap.
    const maxSideAt300Dpi =
      (Math.max(Number(size[2]), Number(size[3])) * 300) / 72;
    if (!Number.isFinite(maxSideAt300Dpi) || maxSideAt300Dpi <= 0) {
      return { page, status: "error", text: "" };
    }
    const resolution =
      Math.ceil(maxSideAt300Dpi) >= 4000
        ? ["-scale-to", "4000"]
        : ["-r", "300"];
    await runTool(
      "pdftoppm",
      [
        ...range,
        ...resolution,
        "-cropbox",
        "-gray",
        "-singlefile",
        pdf,
        raster,
      ],
      signal,
    );
    const text = await runTool(
      "tesseract",
      [image, "stdout", "-l", language],
      signal,
      "head",
    );
    return { page, status: "ok", text };
  } catch {
    requestSignal.throwIfAborted();
    return { page, status: deadline.aborted ? "timeout" : "error", text: "" };
  } finally {
    await rm(image, { force: true });
  }
}

async function saveUpload(request, pdf, signal) {
  let total = 0;
  const limit = new Transform({
    transform(chunk, _encoding, callback) {
      total += chunk.length;
      if (total > maxPdfBytes) callback(pdfTooLarge);
      else callback(null, chunk);
    },
  });
  // Keep the socket out of the pipeline so we can return 413 or 408 on failure.
  const upload = pipeline(
    limit,
    createWriteStream(pdf, { flags: "wx", mode: 0o600 }),
    { signal },
  );
  request.pipe(limit);
  try {
    await upload;
  } finally {
    request.unpipe(limit);
    request.pause();
  }
}

async function processJob(job) {
  const { request, response, controller, expectContinue, pages, language } =
    job;
  const { signal } = controller;
  let directory;
  try {
    signal.throwIfAborted();
    directory = await mkdtemp(join(tmpdir(), "ocr-"));
    signal.throwIfAborted();
    if (expectContinue) response.writeContinue();
    const pdf = join(directory, "input.pdf");
    // The deadline covers the transfer only, not the time in the queue.
    const timer = setTimeout(
      () => controller.abort(uploadTimeout),
      uploadTimeoutMs,
    );
    try {
      await saveUpload(request, pdf, signal);
    } finally {
      clearTimeout(timer);
    }
    signal.throwIfAborted();
    response.writeHead(200, {
      "Content-Type": "application/x-ndjson; charset=utf-8",
    });
    for (const page of pages) {
      const result = await recognizePage(
        directory,
        pdf,
        page,
        language,
        signal,
      );
      signal.throwIfAborted();
      if (!response.write(`${JSON.stringify(result)}\n`)) {
        // A client that stops reading must not hold the only slot.
        await once(response, "drain", {
          signal: AbortSignal.any([
            signal,
            AbortSignal.timeout(drainTimeoutMs),
          ]),
        });
      }
    }
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
  }
}

async function drainQueue() {
  if (active) return;
  active = true;
  try {
    while (waiting.length > 0) {
      const job = waiting.shift();
      const { response, controller } = job;
      try {
        await processJob(job);
        response.end();
      } catch (error) {
        if (response.destroyed) continue;
        if (response.headersSent) response.destroy();
        else if (error === pdfTooLarge) reject(response, 413);
        else if (controller.signal.reason === uploadTimeout)
          reject(response, 408);
        else reject(response, 500);
      } finally {
        job.dispose();
      }
    }
  } finally {
    active = false;
  }
}

function handleRequest(request, response, expectContinue = false) {
  let url;
  try {
    url = new URL(request.url, "http://localhost");
  } catch {
    return reject(response, 400);
  }
  if (request.method === "GET" && url.pathname === "/healthz") {
    response.writeHead(200).end("ok\n");
    return;
  }
  if (request.method !== "POST" || url.pathname !== "/v1/ocr")
    return reject(response, 404);

  if (waiting.length >= maxWaiting) return reject(response, 503);
  const rawPages = url.searchParams.get("pages") ?? "";
  const language = url.searchParams.get("lang");
  if (
    url.searchParams.getAll("pages").length !== 1 ||
    url.searchParams.getAll("lang").length !== 1 ||
    !/^[1-9]\d*(?:,[1-9]\d*)*$/.test(rawPages) ||
    language !== "vie+eng"
  ) {
    return reject(response, 400);
  }
  const pages = rawPages.split(",").map(Number);
  if (
    pages.some((page) => page > 2_147_483_647) ||
    new Set(pages).size !== pages.length
  ) {
    return reject(response, 400);
  }
  if (Number(request.headers["content-length"]) > maxPdfBytes)
    return reject(response, 413);

  const controller = new AbortController();
  const disconnect = () => {
    controller.abort(new Error("Client disconnected"));
    const index = waiting.indexOf(job);
    if (index !== -1) {
      waiting.splice(index, 1);
      job.dispose();
    }
  };
  const job = {
    request,
    response,
    controller,
    expectContinue,
    pages,
    language,
    dispose() {
      response.off("close", disconnect);
    },
  };
  response.once("close", disconnect);
  waiting.push(job);
  void drainQueue();
}

// requestTimeout 0 would also turn the header deadline off unless it is set.
const server = createServer(
  {
    requestTimeout: 0,
    headersTimeout: headersTimeoutMs,
    connectionsCheckingInterval: 5_000,
  },
  handleRequest,
);
server.on("checkContinue", (request, response) =>
  handleRequest(request, response, true),
);
server.listen(port, "0.0.0.0");
