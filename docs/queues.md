# Redis và BullMQ

`apps/api` gửi job bằng `JobsService`. Redis lưu queue. `apps/worker` chạy
bằng `NestFactory.createApplicationContext` và nhận job qua `ProbeProcessor`.
Worker không mở HTTP port. API và worker chỉ dùng chung `packages/queue`,
không import source của nhau.

Queue `system-checks`, job `probe` là kiểm tra hạ tầng nội bộ. Job trả
`requestId`, PID worker, lần xử lý và thời điểm hoàn thành; không ghi bảng
nghiệp vụ, gửi email hoặc gọi dịch vụ ngoài. CLI này tiếp tục hoạt động độc lập
với API job bền vững bên dưới.

## Job bền vững và API polling (RES-27)

PostgreSQL là nguồn trạng thái: `background_jobs` giữ owner, loại job,
idempotency key, payload, kết quả và số lần thực thi; `outbox` giữ các lần phát
`WORK`/`DLQ`. Schema nguồn nằm trong `docs/database/ResearchOS.sql`; hai migration
additive bổ sung các bảng và queue scope.
Chạy `pnpm db:migrate:deploy` trước khi khởi động code mới.

Các endpoint đều dùng session cookie và envelope tiêu chuẩn:

| Endpoint | Quyền | Kết quả |
| --- | --- | --- |
| `POST /jobs/probes` | ADMIN | `202`, `{ id, status, attempts, statusUrl }` |
| `GET /jobs/:id` | Chủ job hoặc ADMIN với research update | `200`, trạng thái lưu trong PostgreSQL |
| `POST /jobs/:id/retry` | ADMIN, giới hạn theo chủ job trừ research update | `202`, tạo generation mới cho job FAILED |

Body submit: `{ "idempotencyKey": "<UUID-v4>", "failuresBeforeSuccess": 0 }`.
Owner lấy từ session, không nhận trong body. Cùng owner/type/key và input trả
lại cùng job; input khác trả `409`. Truy cập job ngoài phạm vi cho phép trả `404`.
Chưa đăng nhập trả `401`; probe/retry thiếu ADMIN trả `403`.

`status` là `PENDING` (gồm đang chờ, đang xử lý, đang retry), `COMPLETED` hoặc
`FAILED`. `attempts` là số lượt xử lý tích lũy của digest, tối đa 5. Với các job
khác, đó là số lần thực thi trong generation hiện tại. Poll theo
`statusUrl`, ví dụ mỗi giây, dừng ở trạng thái cuối; endpoint không trả payload,
stack trace hay thông tin process. Chưa có màn hình polling; client Orval đã có
contract để các feature dùng lại.

Worker chạy dispatcher mỗi 500ms, lấy tối đa 10 outbox bằng `FOR UPDATE SKIP
LOCKED`. Dispatcher chờ Redis tối đa 5 giây trước khi giữ khóa SQL, dùng
connection producer fail nhanh. Nếu publish lỗi thì rollback và thử lại. Crash
sau `Queue.add` nhưng trước commit sẽ phát lại cùng transport ID
`<logical-job-id>-<generation>`. API/worker phải dùng cùng `QUEUE_PREFIX`; scope
này cũng được lưu trong database để worker khác prefix không lấy nhầm job.

Probe trên queue `background-jobs` có tối đa 3 attempts, backoff exponential.
Handler ghi DB khóa bản ghi job và commit kết quả cùng thay đổi nghiệp vụ
trong một transaction. Redelivery sau khi Redis đã dọn job cũng không lặp
side effect DB.
Sau 30 giây, dispatcher kiểm tra lại các job PENDING đã phát: Redis mất job thì
phát lại; BullMQ đã đánh failed ngoài handler (ví dụ stalled quá giới hạn) thì
ghi FAILED và tạo outbox DLQ. `dead-letter-jobs` giữ tham chiếu job/generation,
không có consumer tự retry vô hạn. FAILED + payload vẫn nằm trong PostgreSQL
để có thể kiểm tra và retry ngay cả khi Redis mất dữ liệu.

Retry thủ công chỉ áp dụng FAILED, khóa bản ghi, tăng generation, reset attempts
và tạo outbox mới trong cùng transaction; giữ logical id và idempotency key.
Hai lệnh retry đồng thời chỉ một lệnh thắng. DLQ cũ giữ lại làm lịch sử.
Probe generation 0 cho phép mô phỏng 0–3 lỗi; generation sau thành công để thử
luồng recovery. Đây là hành vi riêng của diagnostic, không phải policy retry
của các job nghiệp vụ.

Feature ghi DB từ application code rồi phát job dùng helper chung
`BackgroundJobsService.submitInTransaction(tx, ownerId, kind, key, payload)`
trong chính transaction ghi nghiệp vụ. Helper không enqueue Redis. Worker chỉ
thấy outbox sau commit; rollback xóa cả thay đổi nghiệp vụ lẫn job/outbox.
`submit(...)` là dạng tiện dụng khi chỉ cần tạo job. Feature dùng chung
`background-jobs` đăng ký handler ghi DB theo `kind` trong
`BackgroundJobRunner`. Tác vụ gọi dịch vụ ngoài dùng business idempotency
key khi nhà cung cấp hỗ trợ.

Outbox định tuyến `digest-send` sang `digest-jobs`
trong cùng `QUEUE_PREFIX`. Chỉ worker bật SMTP mới nhận queue đó. Digest khóa
delivery trước background job, cùng thứ tự với producer. Worker nhả khóa SQL
trước khi gọi SMTP và dùng ledger để điều phối retry. Khi SMTP đã nhận thư
nhưng mất phản hồi, lần retry có thể gửi trùng. Xem
[hướng dẫn worker](../apps/worker/README.md).

Trigger RES-113 ghi job `research-update`, outbox và payload vào PostgreSQL
trong cùng transaction nghiệp vụ. PostgreSQL gán namespace khi tạo job. Chỉ
dispatcher có `QUEUE_PREFIX` tương ứng mới phát job vào queue `research-updates`.
Worker chuyển payload sang `research_updates` sau commit, giữ timestamp gốc
và dùng `event_key` để xử lý replay.

Với `QUEUE_PREFIX` tùy chỉnh, đặt cùng giá trị cho database trước khi bật
luồng research update, rồi mở lại các kết nối ghi đang dùng thiết lập cũ.
Thiết lập áp dụng cả cho API và SQL trực tiếp.

```sql
ALTER DATABASE researchos SET researchos.research_updates_queue_prefix = 'my-prefix';
```

Khi đổi prefix, giữ worker ở prefix cũ cho đến khi các research update đã
gán vào prefix đó hoàn tất, kể cả các job cần reprocess.

Rollout RES-113 theo thứ tự migration trước, worker sau. Job research update
chờ trong PostgreSQL cho tới khi dispatcher mới nhận. Worker cũ tiếp tục xử lý
queue `background-jobs`. Khi job research update vào DLQ, admin có thể lấy ID
từ mục DLQ và dùng `POST /jobs/:id/retry` để tạo generation mới.

Outbox/job/DLQ được giữ để phục vụ idempotency và điều tra; chưa có chính sách
prune tự động. Khi bổ sung retention cần quyết định rõ thời hạn idempotency,
không chỉ xóa theo retention của BullMQ.

### Trích xuất metadata PDF Article (RES-178)

Xác nhận upload tạo job `article-pdf-metadata` trong cùng transaction với
trạng thái upload. Dispatcher dùng một scope riêng trong PostgreSQL, suy ra
từ `QUEUE_PREFIX`, rồi phát job vào queue `article-pdf-metadata`. API và
worker phải dùng cùng `QUEUE_PREFIX`. Nếu API mới lên trước worker, job chờ
trong outbox tới khi dispatcher mới chạy. Dispatcher và consumer cũ vẫn
phục vụ các queue hiện tại và không nhận job PDF. Job PDF thất bại dùng
`dead-letter-jobs` và cơ chế retry theo generation hiện có.

### Đánh chỉ mục toàn văn PDF Article (RES-179)

Khi tạo Article, thêm hoặc thay PDF đã xác minh, API ghi file, extraction
`pdfjs-1`, job `article-full-text` và outbox WORK trong cùng transaction.
Job mang `fileId` và chạy trên `article-full-text-v1`. API và worker dùng cùng
`QUEUE_PREFIX`. Dispatcher cũ bỏ qua scope dành riêng cho queue này. Text
được lưu theo trang và chunk trong PostgreSQL để phục vụ tìm kiếm nội bộ.

Worker nhận PDF đã xác minh và đối chiếu lại kích thước, SHA-256 trước khi parse.
Lỗi tài liệu, gồm quá giới hạn số trang hoặc ký tự, đánh dấu extraction FAILED
và job COMPLETED. Lỗi tạm thời tự thử tối đa 3 lượt, với backoff exponential
bắt đầu từ 10 giây. Vượt RAM hoặc thời hạn parse đưa job vào DLQ ngay. Khi job
FAILED, admin có thể gọi `POST /jobs/:id/retry` kể cả khi chủ job là người khác.
Quyền đọc trạng thái vẫn theo chủ job. File đã gỡ hoặc extraction đã bị thay thế
bởi phiên bản mới sẽ từ chối retry.

Backfill chạy khi khởi động và sau mỗi 10 giây, chọn PDF còn khả dụng đã được
consume từ luồng xác minh và gắn với revision ARTICLE, ở mọi visibility.
Đặt `ARTICLE_FULL_TEXT_BACKFILL_WINDOW=0` để tắt backfill. Khi có ít nhất 3 lỗi
`unavailable` trong 5 phút trên cùng scope, worker tạm ngừng enqueue backfill.
Dọn extraction của job FAILED vẫn chạy khi backfill tắt, đang tạm ngừng hoặc
worker thiếu cấu hình S3.

**Rollout** theo thứ tự migration `20261130000000_article_full_text`, worker,
API. Migration tạo index trên `output_revision_files(file_id)` trong
transaction. Lên lịch phù hợp với kích thước và lưu lượng ghi của bảng này,
vào lúc ít thao tác tạo, thay hoặc gỡ file: migration có thể deadlock với các
transaction đó. PostgreSQL hủy một bên. Nếu bên bị hủy là migration,
transaction rollback toàn bộ; đánh dấu bằng `prisma migrate resolve
--rolled-back 20261130000000_article_full_text` rồi chạy lại.

Chunk chứa nội dung PDF, kể cả file private. Nếu PostgreSQL ghi log câu lệnh
chậm hoặc câu lệnh lỗi, đặt `log_parameter_max_length = 0` và
`log_parameter_max_length_on_error = 0` để tham số không vào log.

**Rollback** bằng cách lùi bản triển khai API và worker, giữ migration,
bảng, index và trigger. Trigger vẫn xóa chunk và vô hiệu hóa extraction khi
file chuyển sang không khả dụng. Job v1 còn lại nằm trong PostgreSQL và có thể
được xử lý tiếp khi triển khai lại worker tương thích. Trong lúc rollback,
không retry job full-text: API cũ không đặt lại số lượt của extraction, nên
worker mới sẽ đánh fail ngay. Nếu đã lỡ retry, retry lại sau khi triển khai lại.

Phiên bản OCR ở PR 2 dùng version, rank và queue mới. Text v1 tiếp tục có thể
tìm được tới khi bản rank cao hơn publish thành công. PR 2 chịu trách nhiệm
dọn các job v1 còn dở. Dịch vụ OCR production cần nằm trong mạng riêng chỉ
worker có thể truy cập.


Để chạy e2e full-text, build API và worker, nạp `DATABASE_URL`, `REDIS_URL`
và cấu hình `S3_*` loopback từ `.env`, rồi đặt
`ARTICLE_UPLOAD_E2E_STORAGE=seaweedfs`. Chạy
`pnpm --filter api test:e2e test/article-creation.e2e-spec.ts` và kiểm tra
Vitest báo 0 test bị skip. Suite tạo database tạm và dùng Redis prefix riêng.

## Chạy và thử thủ công

Sau khi có `.env` từ `.env.example`:

```powershell
pnpm install --frozen-lockfile
pnpm infra:up
pnpm dev:worker
```

Terminal khác:

```powershell
pnpm queue:probe
```

Lệnh probe tạo application context của API, gọi producer thật và chờ kết quả
tối đa 15 giây. JSON đầu ra chứa `producerPid` khác `workerPid`, xác nhận
job được xử lý ở process worker. Nếu chưa chạy worker, lệnh báo timeout.
API HTTP vẫn chạy bằng `pnpm dev:api` như trước.

## Kiểm thử tự động với Redis thật

```powershell
pnpm infra:up
pnpm test:queue
```

Lệnh tự build API/worker/package dùng chung và khởi động worker ở process
riêng. Test dùng một prefix Redis ngẫu nhiên. `DATABASE_URL` cần dùng tài khoản
PostgreSQL có quyền `CREATEDB` để suite digest và research update tạo và dọn
database tạm trên cùng máy chủ. Suite probe kết nối database hiện có nhưng
không ghi dữ liệu nghiệp vụ cho probe cũ. Bộ durable-job tạo user/session/job fixture riêng, dọn
chúng sau test và chỉ dùng queue prefix UUID của lần chạy. Test bao gồm:

1. API tạo job → Redis → worker xử lý → lưu kết quả và progress 100%.
2. Job lỗi tạm thời được retry rồi thành công.
3. Cùng job ID còn được lưu chỉ tạo một job.
4. Dừng sau ba lần thất bại, giữ job trong trạng thái failed.
5. Payload không hợp lệ bị đánh failed ngay, không retry.
6. API fail khởi động có thời hạn khi Redis không truy cập được.
7. HTTP 202/envelope, 401/403/404, validation và owner isolation bằng session thật.
8. Rollback nghiệp vụ + job + outbox; request idempotent đồng thời.
9. Redis lỗi lúc publication, dispatcher đồng thời, phát lại sau rollback.
10. Worker khởi động lại, Redis mất job, terminal transport failure, DLQ và retry generation mới.
11. Redelivery sau khi Redis dọn job không thay đổi kết quả đã commit.

Test dừng worker thử và chỉ xóa queue có prefix UUID của chính lần chạy.
`pnpm test` chạy unit test. `pnpm test:queue` chạy riêng các suite queue,
và CI chạy các suite này qua `pnpm test:e2e`.

## Cấu hình và giới hạn

- `REDIS_URL` bắt buộc cho API/worker; hỗ trợ `redis://`, `rediss://`,
  username/password và số database trong URL.
- `QUEUE_PREFIX` mặc định `researchos`; producer và consumer phải giống nhau.
- Producer fail nhanh khi enqueue lúc mất Redis; cả producer và consumer
  có thể reconnect. API chờ kết nối Redis tối đa 5 giây lúc khởi động.
- Worker concurrency 2; job mặc định ba attempts, backoff exponential từ 500ms.
- Chính sách dọn completed job: một giờ/100 job; failed job: một ngày/1000
  job. BullMQ dọn lazily khi có job kết thúc, đây không phải TTL tuyệt đối.
  Chống trùng bằng job ID chỉ có hiệu lực khi job đó còn được giữ.
- Docker Redis đã bật AOF/everysec và noeviction. Khi Redis đầy, cần xử lý
  lỗi enqueue; không bật eviction cho queue.
- Worker/API đăng ký shutdown hooks để đóng queue và kết nối khi nhận signal.

Khi thêm job nghiệp vụ thật, dùng helper outbox và processor riêng, kiểm tra
quyền và idempotency theo nghiệp vụ như phần trên.

Nguồn: [NestJS queues](https://docs.nestjs.com/techniques/queues),
[BullMQ connections](https://docs.bullmq.io/guide/connections).
