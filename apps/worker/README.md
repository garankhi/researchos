<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ pnpm install
```

## Compile and run the project

```bash
# development
$ pnpm run start

# watch mode
$ pnpm run start:dev

# production mode
$ pnpm run start:prod
```

## Run tests

```bash
# unit tests
$ pnpm run test

# e2e tests
$ pnpm run test:e2e

# test coverage
$ pnpm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ pnpm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Observability

In production applications, observability is essential for understanding how your system behaves, detecting issues early, and maintaining reliable performance.

[NestJS Observe](https://observe.nestjs.com) automatically instruments your NestJS application, giving you deep visibility into your system with minimal setup:

- **Distributed tracing:** Follow requests across services and understand how they flow through your system.
- **Waterfall analysis:** Visualize request execution and identify slow operations, bottlenecks, and unexpected delays.
- **Performance analysis:** Analyze application performance in real time and quickly pinpoint areas that need optimization.
- **Metrics:** Track key application and infrastructure metrics to understand system health and performance trends.
- **Logging:** Centralize and correlate logs with traces and other telemetry to make debugging easier.
- **Error tracking:** Detect errors quickly and investigate their root causes with the surrounding context.
- **SLA monitoring:** Track service-level objectives and identify when your application is approaching or exceeding defined thresholds.
- **Alarms and alerts:** Set up alerts for critical errors, performance degradation, SLA violations, and other anomalies so your team can react quickly.

To add it to this project, run this and approve the code it prints at [observe.nestjs.com/link](https://observe.nestjs.com/link) - signing up for free if you have no account:

```bash
$ npx @nestjs/observe link
```

It installs `@nestjs/observe`, wires it into `AppModule` and `main.ts`, and writes the app key and secret into `.env`, which every `nest start` script (`start`, `start:dev`, `start:debug`) then loads. In production, set `OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` in the environment instead.

Or do it by hand:

```bash
$ pnpm install @nestjs/observe
```

Then follow the [setup guide](https://docs.nestjs.com/observability/sdk) - it takes a single import and an app key.

The free plan needs no payment details and covers 300,000 events a month. You can also browse the [live demo](https://www.observe-demo.nestjs.com/dashboard) first - the whole dashboard over a busy service's data, with nothing to install.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Auto-instrument your application with [NestJS Observe](https://observe.nestjs.com). Distributed tracing, metrics, and logging made easy. Error tracking and performance monitoring for your NestJS applications.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
# Gmail SMTP digest (RES-67)

The worker accepts prepared digest deliveries through the durable `digest-send`
job kind. The producer writes the delivery and items and calls this helper in
the same transaction, using the recipient as the job owner:

```ts
await backgroundJobs.submitInTransaction(tx, recipientId, DIGEST_SEND_JOB, deliveryId, {
  deliveryId,
});
```

Import `DIGEST_SEND_JOB` from `@researchos/queue`. A producer rollback removes
the delivery and its job/outbox record together. The job carries only the
delivery reference. RES-31 owns preferences, preparation and history.

## Enable demo mail

Set `DIGEST_SMTP_ENABLED=true`, `DIGEST_SMTP_USER` (the demo Gmail address),
and `DIGEST_SMTP_APP_PASSWORD` in the worker's environment or its ignored local
`.env`. Enable Google 2-Step Verification and create an App Password on the demo
account. The worker uses the authenticated address as the sender and requires
STARTTLS to `smtp.gmail.com:587`. Verify outbound access from the worker host.
`pnpm dev:worker` forwards the environment through Turbo's `dev` task.
Digest work uses the `digest-jobs` queue in the same Redis prefix as other
durable jobs. SMTP-enabled workers publish and consume this queue. Other workers
can share the prefix and continue processing probes. CI uses a provider double
and supplies its own isolated Redis prefix and test database.

The sender rechecks eligibility, opt-in, recipient address and visibility after
committing the prepared snapshot. If any inputs change before submission, it
cancels an ineligible or empty delivery and reschedules other changes within
the attempt limit. It prunes unsupported items and uses only current released
`OUTPUT` titles. Templates are packaged from
`src/modules/notifications/templates/`. English is the default and fallback.
An explicit `vi` preference selects Vietnamese.

## Retry and investigation

- The SQL claim lasts two minutes and increments the lifetime attempt counter
  once. SMTP I/O runs after the claim commits. The attempt number fences
  completion after a later worker takes the lease.
- Transient failures, sender authentication failures (`smtp_auth`) and unknown
  outcomes retry after 1, 2, 4 and 8 minutes. Fix SMTP credentials before the
  remaining attempts are exhausted. A worker crash leaves the lease and
  schedules recovery after lease expiry plus
  the corresponding delay. An expired fifth lease is finalized as failed.
- Each digest BullMQ job is one wake-up and is removed after completion or
  failure. The outbox republishes a missing wake-up for an eligible SQL row.
  Published work is checked again after 30 seconds. The generic job stays
  `PENDING` while the ledger has a scheduled retry. The probe keeps its own
  transport retry policy.
- `SENT` records Gmail SMTP acceptance. `provider_message_id` stores the
  outgoing Message-ID returned by the transport. After confirmed acceptance,
  the worker retries the database write once on a transient database error.
  A lost SMTP response or an interruption before `SENT` is recorded can leave
  acceptance unknown. A later delivery attempt may send a duplicate demo message.
- On terminal failure, inspect `digest_deliveries.last_error` and `attempts`,
  then correlate `background_jobs` and the DLQ using the job ID and generation.
  A generic retry does not reset the digest's five-attempt limit or reopen a
  permanently rejected delivery.
## Article Topic suggestions

Apply the database migrations, deploy all workers, then deploy the API. Earlier
worker versions route unknown jobs to the general queue, so restart those workers
before the API can submit Topic suggestions.

For a local worker running on the host, start the optional private Ollama service
and provision Qwen.

```powershell
docker compose --profile topic-suggestions up -d ollama
docker compose exec ollama ollama pull qwen3-embedding:0.6b
(Invoke-RestMethod http://127.0.0.1:11434/api/tags).models |
  Where-Object name -EQ 'qwen3-embedding:0.6b' |
  Select-Object name,digest
```

Set `OLLAMA_EMBEDDING_DIGEST` to the reported digest before starting the worker.
For containerized deployment, keep Ollama on a private service network and set
`OLLAMA_BASE_URL` to its internal address. The Compose profile binds Ollama to
loopback and disables cloud features. The model is stored in a dedicated volume.

The first worker with a new configured digest seeds the queue of active Topics.
It publishes the index once those rows have been processed. An input that fails
three times is excluded from ranking until the Topic is edited. Model outages
leave the affected batch queued for retry. Topic writes enqueue
only the affected IDs through the database trigger. Older versions are retained
for rollback. When retiring an index version, remove its row from
`topic_embedding_indexes` to cascade its derived embeddings. Coordinate a model
upgrade by stopping the current embedding worker before replacing the Ollama tag,
then restart with the newly provisioned model digest.

The authenticated suggestion route returns a request ID. Poll the status route
until it reports `ready` or `unavailable`. Workers with a configured Ollama
model consume the suggestion queue. The worker clears the draft text on
completion. The API sweeps expired draft text even during a worker outage and
clears result records after ten minutes. Before production, measure end-to-end
p95 from submit to result and Hit@5 on reviewed Vietnamese and English abstracts
with internal Topic IDs. Record cold and warm runs separately on the intended server.

## Chỉ mục toàn văn PDF Article (RES-179)

Các giới hạn đang dùng là PDF tối đa 50 MiB, 1.000 trang, 5 triệu ký tự,
20.000 ký tự mỗi chunk và concurrency 1. Worker tải PDF trong tối đa 30 giây.
Parser chạy ở process riêng với heap V8 tối đa 256 MiB và thời hạn 120 giây,
không nhận biến môi trường chứa thông tin DB, Redis hoặc S3.

| Biến | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `ARTICLE_FULL_TEXT_MAX_RSS_MB` | `768` | Trần RSS tính theo MiB cho parser. Worker ghi trần và RAM phát hiện được khi khởi động, cảnh báo khi RAM thấp hơn hai lần trần. |
| `ARTICLE_FULL_TEXT_BACKFILL_WINDOW` | `20` | Số job PENDING tối đa khi backfill, nhận số nguyên từ 0 đến 100. Đặt 0 để ngừng enqueue backfill. |

Mọi worker cùng queue cần cấu hình S3. Worker thiếu cấu hình vẫn nhận job và
tính một lượt `unavailable`.

Khi job vào DLQ do vượt giới hạn tài nguyên, kiểm tra log theo ID job và giới
hạn đã chạm. Chỉ trần RSS chỉnh được bằng cấu hình. Trần heap và thời hạn parse
là hằng số trong code. Sau khi tăng trần RSS và khởi động lại worker, admin có
thể retry để chạy bằng generation mới. Xem quy trình rollout
và rollback tại [tài liệu queue](../../docs/queues.md).

### Bật OCR cho trang scan

```bash
docker compose --profile ocr up -d --build --wait ocr-proxy
```

Đặt `ARTICLE_FULL_TEXT_OCR_URL=http://127.0.0.1:8884` cho worker chạy trên
máy host rồi khởi động lại. OCR worker publish và consume
`article-full-text-v2`. Kết quả PARTIAL vẫn tìm được trong lúc sweep xử lý
lại các lỗi OCR đủ điều kiện. Để tắt, bỏ URL trên mọi replica đã bật rồi
khởi động lại. Production dùng mạng OCR riêng, chỉ worker được truy cập và
chặn egress của OCR. Xem bảng cấu hình, PARTIAL, rollout và rollback trong
[tài liệu queue](../../docs/queues.md#ocr-cho-trang-scan).
