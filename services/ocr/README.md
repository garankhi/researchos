# Article PDF OCR

Start the local service with `docker compose --profile ocr up -d --build --wait ocr-proxy`.
OCR itself runs on an internal network with no published port, because Docker
Desktop lets a container on an ordinary network reach other containers, the host
and the internet. `ocr-proxy` forwards TCP to it and is the only published port.
The OCR network also uses the `isolated` gateway mode, which gives the host no
address on that bridge. It needs Docker Engine 28 or newer. Compose does not
change an existing network, so after an upgrade run
`docker compose --profile ocr down ocr ocr-proxy` first.
Point the host worker at `ARTICLE_FULL_TEXT_OCR_URL=http://127.0.0.1:8884`.
Set `OCR_PORT` to change the published port. The per-page deadline defaults to
60 seconds and is configured on the service with `ARTICLE_FULL_TEXT_OCR_PAGE_TIMEOUT_MS`.

Send the PDF body once to `POST /v1/ocr?pages=3,7&lang=vie%2Beng`. Page numbers
are one-based. Use `URLSearchParams.set` to encode `vie+eng`. The response streams
NDJSON in the requested order, with one `{page,status,text}` row per page. The
status is `ok`, `timeout`, or `error`. The upload deadline is 60 seconds and
starts when the service reads the body, not while the request waits. Request
headers and a client that stops reading also have 60 seconds. A
body over 50 MiB returns HTTP 413. When one request is active and two are
waiting, the service rejects further requests with HTTP 503.

Start Postgres, Redis, and SeaweedFS with `pnpm infra:up` before running
`pnpm test:ocr`. The suite uses the host loopback port for HTTP assertions,
starts a disposable container for the short-deadline case, and checks that the
running OCR container cannot open TCP connections to the infrastructure, the host
or the internet.

To create an image-only fixture, render the reference text in
`scanned-article-vi.txt` as a one-page PDF with a Vietnamese-capable font such
as Arial, then run `node services/ocr/generate-scanned-fixture.mjs source.pdf`
with Poppler on PATH. The script rasterizes page one at 300 DPI and writes
`apps/api/test/fixtures/scanned-article-vi.pdf.base64`.
The reference text contains the five accented terms `nghiên`, `nước`, `sông`,
`nhiệt`, and `thượng` for the S7 search check.

In production, place OCR on a private network reachable only from the worker
and deny OCR egress. Rebuild the image regularly for Debian security updates
and rerun the contract suite.
