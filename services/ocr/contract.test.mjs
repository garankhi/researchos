import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { BlockList, connect } from "node:net";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const fixture = Buffer.from(
  readFileSync(
    new URL(
      "../../apps/api/test/fixtures/scanned-article-vi.pdf.base64",
      import.meta.url,
    ),
    "utf8",
  ),
  "base64",
);
const compose = (args, options) =>
  execFileSync("docker", ["compose", "--profile", "ocr", ...args], {
    encoding: "utf8",
    timeout: 90_000,
    ...options,
  }).trim();

const address = compose(["port", "ocr-proxy", "8884"]);
assert.match(address, /^127\.0\.0\.1:\d+$/);
const origin = `http://${address}`;
const maxPdfBytes = 50 * 1024 * 1024;

function ocrUrl(pages = "1", language = "vie+eng") {
  const url = new URL("/v1/ocr", origin);
  url.searchParams.set("pages", pages);
  url.searchParams.set("lang", language);
  return url;
}

function post(url = ocrUrl(), body = fixture) {
  return fetch(url, {
    method: "POST",
    body,
    headers: { "content-type": "application/pdf" },
    signal: AbortSignal.timeout(90_000),
  });
}

async function readPages(response) {
  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-type"),
    /^application\/x-ndjson\b/,
  );
  return (await response.text()).trim().split("\n").map(JSON.parse);
}

function jobDirectories() {
  const output = compose([
    "exec",
    "-T",
    "ocr",
    "node",
    "-e",
    "process.stdout.write(JSON.stringify(require('node:fs').readdirSync('/tmp').filter(s => s.startsWith('ocr-'))))",
  ]);
  return JSON.parse(output);
}

async function waitFor(predicate, message) {
  const end = Date.now() + 10_000;
  do {
    if (predicate()) return;
    await delay(50);
  } while (Date.now() < end);
  assert.fail(message);
}

function openUpload(t, headers = {}) {
  let continued = false;
  const client = request(ocrUrl(), {
    method: "POST",
    agent: false,
    headers,
  });
  const connected = new Promise((resolve) => {
    client.once("socket", (socket) => socket.once("connect", resolve));
  });
  const response = new Promise((resolve, reject) => {
    client.once("continue", () => {
      continued = true;
    });
    client.once("response", (incoming) => {
      incoming.resume();
      resolve(incoming.statusCode);
    });
    client.once("error", reject);
  });
  // Some tests intentionally destroy a connection without reading a response.
  void response.catch(() => {});
  t.after(() => client.destroy());
  client.flushHeaders();
  return { client, response, connected, continued: () => continued };
}

test("host worker address and exact vie+eng recognize a scanned Vietnamese page", async () => {
  assert.equal((await fetch(new URL("/healthz", origin))).status, 200);
  const languages = compose([
    "exec",
    "-T",
    "ocr",
    "tesseract",
    "--list-langs",
  ]).split(/\r?\n/);
  assert.ok(languages.includes("vie") && languages.includes("eng"));
  const pages = await readPages(await post(ocrUrl("1,2")));
  assert.equal(pages.length, 2);
  const [page, missing] = pages;
  assert.equal(page.page, 1);
  assert.equal(page.status, "ok");
  assert.match(page.text.normalize("NFKC").toLowerCase(), /nghiên cứu/);
  assert.deepEqual(missing, { page: 2, status: "error", text: "" });
  assert.deepEqual(jobDirectories(), []);
});

test("invalid pages and incorrectly encoded language return 400", async () => {
  for (const pages of ["", "0", "1,", "1,1", "1e1", "-1", "2147483648"]) {
    assert.equal((await post(ocrUrl(pages))).status, 400, pages);
  }
  assert.equal((await post(ocrUrl("1", "eng"))).status, 400);
  assert.equal(
    (await post(new URL("/v1/ocr?pages=1&lang=vie+eng", origin))).status,
    400,
  );
  assert.deepEqual(jobDirectories(), []);
});

test("corrupt PDF yields one error row per requested page", async () => {
  assert.deepEqual(
    await readPages(await post(ocrUrl("8,1"), Buffer.from("%PDF-1.4 broken"))),
    [
      { page: 8, status: "error", text: "" },
      { page: 1, status: "error", text: "" },
    ],
  );
  assert.deepEqual(jobDirectories(), []);
});

test(
  "declared and streamed bodies above 50 MiB return 413",
  { timeout: 60_000 },
  async (t) => {
    const declared = openUpload(t, {
      "content-length": maxPdfBytes + 1,
      expect: "100-continue",
    });
    assert.equal(await declared.response, 413);
    assert.equal(declared.continued(), false);

    const streamed = openUpload(t);
    const chunk = Buffer.alloc(1024 * 1024);
    for (let index = 0; index < 50; index += 1) {
      await new Promise((resolve, reject) => {
        streamed.client.write(chunk, (error) =>
          error ? reject(error) : resolve(),
        );
      });
    }
    streamed.client.end(Buffer.from([0]));
    assert.equal(await streamed.response, 413);
    assert.deepEqual(jobDirectories(), []);
  },
);

test(
  "two waiting uploads are admitted in order, excess gets 503, and disconnects clean tmp",
  {
    timeout: 45_000,
  },
  async (t) => {
    const headers = {
      expect: "100-continue",
      "content-length": fixture.length,
    };
    const first = openUpload(t, headers);
    await waitFor(first.continued, "first upload did not start");
    first.client.write("incomplete PDF");
    const second = openUpload(t, headers);
    await second.connected;
    const third = openUpload(t, headers);
    await third.connected;
    // The server has accepted both sets of headers by the time a later request is rejected.
    const excess = openUpload(t, headers);
    assert.equal(await excess.response, 503);
    assert.equal(excess.continued(), false);
    assert.equal(second.continued(), false);
    assert.equal(third.continued(), false);
    assert.equal(jobDirectories().length, 1);

    first.client.destroy();
    await waitFor(
      second.continued,
      "second upload did not start after disconnect",
    );
    assert.equal(third.continued(), false);
    assert.equal(jobDirectories().length, 1);
    second.client.end(fixture);
    assert.equal(await second.response, 200);
    await waitFor(
      third.continued,
      "third upload did not start after second completed",
    );
    third.client.destroy();
    await waitFor(
      () => jobDirectories().length === 0,
      "aborted upload left temporary files",
    );
  },
);

test(
  "queue time does not count against the upload deadline, and unfinished headers time out",
  { timeout: 150_000 },
  async (t) => {
    const idle = connect({
      host: "127.0.0.1",
      port: Number(new URL(origin).port),
    });
    t.after(() => idle.destroy());
    let idleClosed = false;
    idle.on("error", () => {});
    idle.on("close", () => (idleClosed = true));
    idle.resume();
    idle.write("POST /v1/ocr?pages=1 HTTP/1.1\r\nHost: ocr\r\n");

    const headers = {
      expect: "100-continue",
      "content-length": fixture.length,
    };
    const first = openUpload(t, headers);
    await waitFor(first.continued, "first upload did not start");
    const second = openUpload(t, headers);
    await second.connected;
    const third = openUpload(t, headers);
    await third.connected;

    // Each holder stays below the 60 s deadline; the third waits for longer.
    await delay(40_000);
    first.client.destroy();
    await waitFor(second.continued, "second upload did not start");
    await delay(40_000);
    assert.equal(third.continued(), false);
    second.client.destroy();
    await waitFor(third.continued, "third upload expired in the queue");
    third.client.end(fixture);
    assert.equal(await third.response, 200);
    assert.ok(idleClosed, "a connection without full headers stayed open");
    await waitFor(
      () => jobDirectories().length === 0,
      "queued uploads left temporary files",
    );
  },
);

// Run the real image with a one-millisecond deadline without modifying the running service.
async function checkTimeoutInContainer() {
  const { default: assert } = await import("node:assert/strict");
  const { spawn } = await import("node:child_process");
  const { readdir } = await import("node:fs/promises");
  const { buffer } = await import("node:stream/consumers");
  const { setTimeout: delay } = await import("node:timers/promises");
  const fixture = await buffer(process.stdin);
  const child = spawn(process.execPath, ["server.mjs"], {
    stdio: ["ignore", "inherit", "inherit"],
  });
  try {
    const base = "http://127.0.0.1:8884";
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const health = await fetch(`${base}/healthz`).catch(() => null);
      if (health?.ok) break;
      await delay(100);
    }
    const response = await fetch(`${base}/v1/ocr?pages=1&lang=vie%2Beng`, {
      method: "POST",
      body: fixture,
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(JSON.parse(await response.text()), {
      page: 1,
      status: "timeout",
      text: "",
    });
    assert.deepEqual(
      (await readdir("/tmp")).filter((name) => name.startsWith("ocr-")),
      [],
    );
  } finally {
    child.kill();
  }
}

test("page timeout in the OCR image cleans tmp", () => {
  compose(
    [
      "run",
      "--rm",
      "-T",
      "--no-deps",
      "-e",
      "ARTICLE_FULL_TEXT_OCR_PAGE_TIMEOUT_MS=1",
      "ocr",
      "node",
      "-e",
      `(${checkTimeoutInContainer.toString()})().catch(error => { console.error(error); process.exitCode = 1 })`,
    ],
    { input: fixture },
  );
});

function inspect(id) {
  return JSON.parse(
    execFileSync("docker", ["inspect", id], {
      encoding: "utf8",
      timeout: 10_000,
    }),
  )[0];
}

test("OCR has no route to the infrastructure, the host or the internet", () => {
  const container = (service) => {
    const id = compose(["ps", "-q", service]);
    assert.ok(
      id,
      `Start ${service} with pnpm infra:up before testing isolation`,
    );
    return inspect(id);
  };
  const ocrNetworks = Object.keys(container("ocr").NetworkSettings.Networks);
  assert.equal(ocrNetworks.length, 1);
  assert.match(ocrNetworks[0], /_ocr$/);
  const network = inspect(ocrNetworks[0]);
  assert.equal(network.Internal, true);
  assert.equal(
    network.Options["com.docker.network.bridge.gateway_mode_ipv4"],
    "isolated",
  );
  // With --network host the container sees the interfaces of the Docker host.
  // No interface there may hold an address inside the OCR subnet.
  const hostAddresses = JSON.parse(
    execFileSync(
      "docker",
      [
        "run",
        "--rm",
        "--network",
        "host",
        container("ocr").Image,
        "node",
        "-e",
        "process.stdout.write(JSON.stringify(Object.values(require('node:os').networkInterfaces()).flat().filter(a => a.family === 'IPv4').map(a => a.address)))",
      ],
      { encoding: "utf8", timeout: 30_000 },
    ),
  );
  assert.ok(hostAddresses.includes("127.0.0.1"));
  const [base, bits] = network.IPAM.Config[0].Subnet.split("/");
  const subnet = new BlockList();
  subnet.addSubnet(base, Number(bits));
  assert.deepEqual(
    hostAddresses.filter((address) => subnet.check(address)),
    [],
  );
  // Docker Desktop routes between bridge networks and to the host, so a separate
  // network alone is not enough.
  const targets = [["1.1.1.1", 443]];
  for (const [service, port] of [
    ["postgres", 5432],
    ["redis", 6379],
    ["seaweedfs", 8333],
  ]) {
    const dependency = container(service);
    assert.equal(dependency.State.Health?.Status, "healthy", service);
    const networks = dependency.NetworkSettings.Networks;
    for (const [network, { IPAddress }] of Object.entries(networks)) {
      assert.ok(
        !ocrNetworks.includes(network),
        `${service} shares ${network} with OCR`,
      );
      assert.ok(IPAddress, `Missing ${service} address on ${network}`);
      targets.push([IPAddress, port]);
    }
    targets.push([service, port]);
    const published = dependency.NetworkSettings.Ports[`${port}/tcp`];
    assert.ok(published?.length, `${service} publishes no port ${port}`);
    targets.push(["host.docker.internal", Number(published[0].HostPort)]);
  }
  compose([
    "exec",
    "-T",
    "ocr",
    "node",
    "-e",
    `const { connect } = require('node:net');
    for (const [host, port] of ${JSON.stringify(targets)}) {
      const socket = connect({ host, port });
      socket.setTimeout(2000, () => socket.destroy());
      socket.on('error', (error) => {
        if (!['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT'].includes(error.code)) {
          throw error;
        }
      });
      socket.on('connect', () => {
        console.error('Unexpected connection to', host, port);
        process.exitCode = 1;
        socket.destroy();
      });
    }`,
  ]);
});
