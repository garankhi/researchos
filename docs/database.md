# Database và Prisma

Ngày cập nhật: 07/11/2026.

Prisma 7.10.1 đã được cài đặt trong `packages/database`. Package này giữ
schema, migration và client dùng chung cho cả `apps/api` và `apps/worker`.

Liên quan: [architecture.md](./architecture.md), [api-convention.md](./api-convention.md),
[ADR-0001](./adr/0001-modular-monolith-and-vps-worker.md).

---

## 1. Vì sao Prisma nằm ở `packages/database`

`apps/api` và `apps/worker` dùng chung một database PostgreSQL. Đặt Prisma ở
một package riêng giữ đúng ranh giới đã nêu trong `architecture.md`:

- Không app nào import source của app kia.
- Worker và API dùng cùng một schema và cùng một client.
- Khi schema đổi, chỉ một chỗ cần cập nhật.

Cấu trúc:

```text
packages/database/
  prisma/
    schema.prisma        Model, enum, index
    migrations/          Migration do Prisma tạo ra, phải commit
  prisma.config.ts       Cấu hình Prisma CLI (Prisma 7)
  src/
    prisma.service.ts    PrismaService của NestJS
    prisma.module.ts     PrismaModule, đăng ký global
    index.ts             Public surface của package
    generated/           Client do Prisma sinh ra, KHÔNG commit
  scripts/
    setup.mjs            Dựng database: tạo DB, áp migration, seed taxonomy
    setup-database.ps1   Tạo database và chạy migration
    seed.mjs             Seed: taxonomy từ snapshot + tài khoản dev + dữ liệu demo
    seed-online.mjs      Seed: taxonomy tải từ OpenAlex + tài khoản dev + dữ liệu demo
    export-taxonomy.mjs  Làm mới snapshot taxonomy
    drift-check.mjs      Kiểm tra schema khớp với SQL nguồn
    data/
      openalex-taxonomy.json   Snapshot taxonomy, phải commit
```

## 2. Yêu cầu

- Docker Desktop đang chạy; Compose dùng PostgreSQL 18.6.
- Node.js 24, pnpm 12.15.0.

## 3. Thiết lập lần đầu

Bước 1 — tạo file `.env` ở root. File này chứa biến dùng chung cho API,
worker và Prisma CLI:

```powershell
Copy-Item .env.example .env
```

Bước 2 — chạy PostgreSQL/Redis bằng Docker và áp dụng migration đã commit:

```powershell
pnpm install --frozen-lockfile
pnpm infra:up
pnpm db:migrate:deploy
```

Bản mẫu `.env` đã khớp với Docker: PostgreSQL ở `localhost:55432` để tránh
trùng PostgreSQL cài sẵn, database `researchos`, một tài khoản `postgres`
cho local. Không cần tạo các database dev/test/staging riêng.

```dotenv
DATABASE_URL="postgresql://postgres:postgres@localhost:55432/researchos?schema=public"
```

Nếu đổi `POSTGRES_PASSWORD`/`POSTGRES_PORT`, sửa `DATABASE_URL` cho khớp.
`POSTGRES_PASSWORD` chỉ thiết lập mật khẩu khi volume còn rỗng; đổi biến
này không tự đổi mật khẩu trong database đã có dữ liệu.

Bước 3 — kiểm tra và chạy app:

```powershell
pnpm db:status
pnpm dev
```

Ở terminal khác:

```powershell
Invoke-WebRequest 'http://localhost:4000/health/ready' | Select-Object -ExpandProperty Content
```

Kết quả mong đợi là `"status":"ok"`. Nếu là `"degraded"`, xem mục "Xử lý sự cố".

`pnpm infra:down` dừng container và giữ volume. Khi deploy, server có
Docker và volume riêng, dùng credentials riêng. Chưa cần tách tài khoản
migration hoặc tự chỉnh connection pool cho local.

Migration init tạo enum và `audit_logs`; migration domain
`20261101185146_domain_schema` tạo schema nghiệp vụ. Cả hai đã được áp dụng
ở local. Model Prisma đã introspect và sửa back-relation do Prisma 7.10.1
sinh sai. Khi introspect lại cần review, validate rồi generate trước khi
tạo migration tiếp theo. Compose không tự import SQL. Chi tiết và lưu ý
P1012: [đồng bộ schema vào Prisma](./database-prisma-sync.md).

Nếu vẫn muốn dùng PostgreSQL cài trực tiếp trên máy, script
`packages/database/scripts/setup-database.ps1` vẫn dùng được; cập nhật
`DATABASE_URL` theo host/cổng/mật khẩu của bản cài đó.

## 4. Lệnh thường dùng

Chạy từ root:

| Lệnh | Tác dụng |
| --- | --- |
| `pnpm setup` | Thiết lập toàn bộ máy local: `.env`, dependency, Docker, database, build, codegen |
| `pnpm db:setup` | Dựng database từ đầu: tạo database, áp migration, seed taxonomy |
| `pnpm db:reset` | Xoá database hiện tại, dựng lại từ đầu rồi seed lại (offline) — **xoá sạch dữ liệu**, chỉ dùng ở máy dev |
| `pnpm db:generate` | Sinh lại client từ `schema.prisma` |
| `pnpm db:migrate` | Tạo và áp dụng migration (chỉ khi dev) |
| `pnpm db:migrate:deploy` | Áp dụng migration đã có (CI, production) |
| `pnpm db:status` | Trạng thái migration |
| `pnpm db:drift` | Kiểm tra `schema.prisma` còn khớp với SQL nguồn |
| `pnpm db:smoke` | Chạy các smoke test SQL trên cả schema nguồn và chuỗi migration |
| `pnpm db:seed` | Nhập taxonomy OpenAlex từ snapshot có sẵn trong repo, tạo tài khoản development, và ghi dữ liệu demo (profile, group, opportunity, publication) |
| `pnpm db:seed:demo` | Chỉ ghi dữ liệu demo, bỏ qua taxonomy — dùng khi taxonomy đã có sẵn |
| `pnpm db:seed:online` | Nhập taxonomy bằng cách tải trực tiếp từ OpenAlex, tạo tài khoản development, và ghi dữ liệu demo |
| `pnpm db:studio` | Prisma Studio để xem và sửa dữ liệu |

`pnpm db:setup` là lệnh onboarding cho phần database: nó tạo database nếu chưa
có, áp dụng migration và nhập taxonomy từ snapshot đã commit trong repo, kèm
tài khoản development cho local login. Lệnh
**không cần mạng và không cần OpenAlex API key**, nên máy mới dựng được database
chỉ với `pnpm infra:up` rồi `pnpm db:setup`.

Lệnh `pnpm setup` ở root làm nhiều hơn thế: nó gọi `pnpm db:setup` cùng với
việc tạo `.env`, cài dependency, bật Docker, build và sinh client API. Xem
[README](../README.md).

### Dựng lại database: `pnpm db:reset`

`pnpm db:setup` chỉ tạo database khi nó chưa tồn tại. Khi database đã tồn tại
nhưng dữ liệu bị bẩn — migration lệch, seed chạy lỗi giữa chừng, hay chỉ muốn
bắt đầu lại từ con số không — dùng `pnpm db:reset`:

```powershell
pnpm db:reset
```

Lệnh này **xoá sạch** database hiện tại: mọi dòng dữ liệu đều mất, kể cả
những dòng mà seed không bao giờ ghi. Các bước chạy theo thứ tự:

1. `DROP DATABASE` rồi `CREATE DATABASE` — các phiên kết nối còn treo được
   đóng trước, vì database đang có session thì không xoá được.
2. `prisma migrate deploy` — áp dụng migration.
3. `node scripts/seed.mjs` — nhập taxonomy từ snapshot có sẵn trong repo, tạo
   tài khoản development và ghi dữ liệu demo.

Bước 3 là seed **offline**: taxonomy đọc từ snapshot đã commit
(`packages/database/scripts/data/openalex-taxonomy.json`), không tải từ
OpenAlex. Nên lệnh **không cần mạng và không cần OpenAlex API key**. Muốn
nạp taxonomy từ nguồn thật thì chạy `pnpm db:seed:online` sau đó.

Lệnh cần database user có quyền `CREATEDB` (thường là `postgres`). Chỉ dùng ở
máy dev — không chạy trên production.

`pnpm db:seed` đọc taxonomy từ snapshot
(`packages/database/scripts/data/openalex-taxonomy.json`), nên chạy nhanh và
offline. `pnpm db:seed:online` tải trực tiếp từ OpenAlex, cần mạng và mất
khoảng 90 giây. Cả hai dùng chung phần ghi vào database, nên cho ra cùng kết
quả, và cả hai cũng tạo tài khoản development.
Chi tiết: [đồng bộ schema vào Prisma](./database-prisma-sync.md).

Cả ba lệnh seed nằm trong **một file** (`packages/database/scripts/seed.mjs`).
Việc tách taxonomy, tài khoản và dữ liệu demo ra ba file chỉ thêm rắc rối:
dữ liệu demo trỏ tới topic taxonomy và tài khoản đã seed, nên thứ tự chạy
luôn là bắt buộc. File này seed theo thứ tự này:

1. Taxonomy (`research_fields` → `research_subfields` → `research_topics`).
2. Tài khoản (`users`, `local_credentials`, `user_role_assignments`).
3. Profile (`researcher_profiles`), group (`research_groups`, `group_members`),
   hướng nghiên cứu (`group_directions`), sở thích (`research_interests`).
4. Opportunity (`research_opportunities`) và publication
   (`research_outputs`, `output_revisions`, `output_authors`, `output_topics`).

`search_index` **không** được seed trực tiếp. Trigger `sync_search_index`
tự đồng bộ từ các dòng nguồn, nên index có dữ liệu đúng ngay khi dữ liệu
demo được ghi. Đây là điểm quan trọng: quyền xem của search index được lọc
bằng SQL (`visible_search_index`), nên mock HTTP sẽ không bao giờ kiểm chứng
được phần lọc quyền này.

`pnpm db:seed:demo` bỏ qua bước 1 và chỉ ghi lại dữ liệu demo. Lệnh này
nhanh hơn nhiều (dưới 1 giây so với khoảng 4 giây) và là fixture mà e2e
suite dùng.

Cả hai lệnh seed đều **idempotent**: chạy hai lần cho ra cùng số dòng, với
cùng id. Mỗi bảng được ghi bằng `upsert` trên đúng danh tính mà schema định
nghĩa cho bảng đó. Riêng `output_revisions` không dùng `upsert`, vì schema có
partial unique index `uq_output_editable_draft` trên `(output_id) WHERE
released_at IS NULL` và Prisma sẽ chọn index đó làm đích `ON CONFLICT` —
PostgreSQL không dùng được partial index làm đích `ON CONFLICT`.

`pnpm db:migrate` tương đương `prisma migrate dev`: nó tạo file migration mới
khi schema đổi và áp dụng các migration chưa chạy. **Chỉ dùng ở máy dev.**

`pnpm db:migrate:deploy` tương đương `prisma migrate deploy`: chỉ áp dụng
migration đã tồn tại, không sinh file mới. Dùng ở CI và production.

`pnpm db:drift` dựng một database tạm từ `docs/database/ResearchOS.sql`,
so sánh với `schema.prisma` đã commit, rồi xoá database tạm. Lệnh chỉ đọc,
không đụng vào database dev. Nếu SQL nguồn đã đổi mà `schema.prisma` chưa
được introspect lại, lệnh báo lỗi và in ra phần diff cần sửa. Chi tiết quy
trình đồng bộ: [đồng bộ schema vào Prisma](./database-prisma-sync.md).

`pnpm db:smoke` chạy các smoke test SQL trong `docs/database/`. Lệnh dựng
database tạm **hai lần** — một lần từ `docs/database/ResearchOS.sql`, một lần
từ chuỗi migration trong `packages/database/prisma/migrations/` — rồi chạy
toàn bộ smoke test trên cả hai, rồi xoá database tạm.

Cần cả hai vì `db:drift` chỉ so **hình dạng** schema, còn smoke test kiểm tra
**hành vi**: một trigger ngừng bảo trì `search_index`, hoặc một hàm trả về
sai dòng, vẫn qua kiểm tra drift. Và cần cả hai bản dựng vì database đang chạy
được nâng cấp bằng migration: đổi SQL nguồn mà không mirror sang migration
thì database đã deploy vẫn giữ hành vi cũ.

Các file smoke test là SQL thuần, tự mở transaction và tự rollback, nên
chạy lại nhiều lần không để lại dữ liệu.

## 5. Quy tắc schema

Các quy tắc này bắt buộc và được kiểm tra khi review.

### 5.1 Ba trục trạng thái độc lập

`validationStatus`, `visibility` và `publicationStatus` là ba trục độc lập.
Không gộp thành một cột `status`. Lý do: một bản ghi có thể đã được xác
minh (`VERIFIED`) nhưng vẫn là `DRAFT` và chỉ hiện với `PRIVATE`. Gộp ba trục
lại sẽ mất thông tin và làm mọi truy vấn lọc phải suy đoán.

Cùng nguyên tắc đó áp cho milestone của project: `stage` và `status` là hai
trục, không phải một. `status` (`milestone_status`) là **sức khoẻ** của
milestone do researcher báo cáo: `ON_TRACK`, `DELAYED`, `BLOCKED`,
`COMPLETED`. `stage` (`milestone_stage`) là **vị trí** của milestone trong
pipeline ý nghĩa: `IDEA`, `PROPOSAL`, `APPROVED`, `IN_PROGRESS`, `FINDING`,
`OUTPUT`, `PUBLICATION`, `FOLLOW_UP`.

Milestone đi `ON_TRACK → DELAYED` là **không tiến**, mà là bắt đầu trễ. Milestone
đi `IN_PROGRESS → FINDING` là tiến, nhưng vẫn có thể `ON_TRACK`. Gộp hai trục
lại thì board phải đoán `status` mang ý nghĩa nào, và một trong hai thông tin
bị mất.

Vì `stage` là một pipeline, database chặn nó: trigger `guard_milestone_stage`
cho phép stage tiến **mỗi lần đúng một bước** và không bao giờ lùi. Từ chối
trả về SQLSTATE `23514` với message bắt đầu bằng
`project_milestone_stage_invalid` — đó là mã API ánh xạ sang.

#### 5.1.1 Accept ≠ Publish: bài từ F0 khi nào lọt vào Discovery

Quy trình một bài được nghiệp thu từ F0:

```
user pull OpenAlex → candidate → user REVIEW
                                          ├── REJECT → claim REJECTED (bài vẫn CANDIDATE, ẩn với riêng user này)
                                          └── ACCEPT → claim CONFIRMED + import_state=ACCEPTED
                                                        ↓ system hỏi "có share ngay không?"
                                                  DRAFT + PRIVATE (giữ riêng)  hoặc  PUBLISH
                                                                              ↓
                                                          release revision + SHARED + visibility
                                                                              ↓
                                                              Discovery + Search + Follow/Digest
```

Năm điểm phải giữ đúng:

1. **Accept chỉ set `import_state = 'ACCEPTED'`**, không đụng `sharing_status`
   (vẫn `DRAFT`) và không set `current_release_id`. Lý do: `guard_output_release`
   chỉ cho phép `current_release_id` trỏ tới một revision **đã release**
   (`released_at IS NOT NULL`), nên set sớm sẽ vi phạm trigger.

2. **Reject không đụng tới bài.** Quyết định của một researcher nằm ở
   `publication_claims.status = 'REJECTED'`, **không** phải ở
   `research_outputs.import_state`. Lý do: một bài có nhiều tác giả — một
   researcher nói "không phải của tôi" không nói gì về việc một đồng tác giả
   khác có thể claim hay không. Vì vậy `output_import_state` chỉ còn ba giá
   trị: `NONE` (không phải từ nguồn ngoài), `CANDIDATE` (đã pull, chờ quyết
   định), `ACCEPTED` (đã có người claim, `owner_id` được set).

   Không có `DISMISSED`: nó và `REJECTED` là cùng một ý ("đừng gợi ý lại cho
   tôi"), chỉ khác tên. Một trạng thái đảo ngược duy nhất là đủ, và nó nằm ở
   claim.

   Bài bị reject **vẫn được lưu** và **vẫn là `CANDIDATE`**. Người dùng xem
   được nó trong *rejection list* (`visible_rejected_candidates`) và có thể
   accept lại bất cứ lúc nào — quyết định không bao giờ bị xoá.

3. **Bài DRAFT hiện cho chính owner, không hiện cho ai khác.** View
   `owner_output_versions` + function `visible_owner_output_versions(actor)` lấy
   các output có `sharing_status <> 'SHARED'` của đúng owner đó. View
   `released_output_versions` — nguồn của Discovery và Search — vẫn chỉ lấy
   `sharing_status = 'SHARED'`, nên bài DRAFT không lọt ra ngoài.

3. **Visibility mặc định khi accept là `PRIVATE`.** Người dùng tự đổi qua
   profile edit. Search chỉ trả về bài đã publish, nên bài DRAFT của chính
   user **không** xuất hiện trong kết quả tìm kiếm — nó chỉ hiện trong hồ sơ
   cá nhân. Đây là hai danh sách tách biệt, không phải một danh sách có điều kiện.

4. **Publish là bước kế tiếp của luồng accept, và nó nằm trong MVP.** Sau khi
   accept, hệ thống **hỏi** user có muốn share ngay không. Publish là hành động
   `POST /outputs/:outputId/publish`, thực hiện trong **một transaction**:

   | Bước | Thay đổi | Ràng buộc bảo vệ |
   | --- | --- | --- |
   | 1 | release revision draft: `released_at`, `released_by` | trigger `guard_revision` — chỉ researcher quản lý được release, title không rỗng |
   | 2 | `research_outputs.current_release_id` → revision vừa release | trigger `guard_output_release` — `current_release_id` chỉ trỏ tới revision đã release |
   | 3 | `sharing_status = 'SHARED'`, `first_shared_at = now()` | check `ck_shared_output` — cần đủ owner + current release + first shared |
   | 4 | `visibility` = giá trị user chọn | check `ck_output_access_scope` — `RESEARCH_GROUP` thì `access_group_id` phải NOT NULL; `FPTU_COMMUNITY` thì phải NULL |
   | 5 | revision `publication_status = 'PUBLISHED'` | — |

   **Publish nhận `visibility` làm tham số, không hardcode.** `PRIVATE` **không**
   phải một lựa chọn publish: `PRIVATE` nghĩa là chưa share, và publish là
   hành động share. Hai giá trị hợp lệ:

   | `visibility` | `access_group_id` | Ai thấy |
   | --- | --- | --- |
   | `FPTU_COMMUNITY` | NULL | toàn bộ cộng đồng FPTU |
   | `RESEARCH_GROUP` | group của user | các thành viên group đó |

   **Chỉ owner được publish.** Quyền kiểm tra là `can_manage_output(actor,
   output)`, tức `owner_id = actor`. Đồng tác giả trên `output_authors` không
   có quyền publish — `owner_id` là người claim đầu tiên, và việc đồng tác giả
   không chuyển quyền sở hữu.

   Publish **không** đổi `import_state` — bài vẫn là `ACCEPTED`. Import state
   ghi nguồn gốc, sharing status ghi trạng thái hiện tại. Publish cũng không
   gọi lại nguồn ngoài và không sửa metadata nào — người dùng sửa trước, publish
   sau.

   Trigger `emit_research_update` tự ghi event `OUTPUT_SHARED` vào
   `research_updates`; Follow/Digest ở Main flow 3 đọc từ đó.

#### 5.1.2 Luồng review: ba danh sách, một nguồn dữ liệu

Candidate có **không có owner** và **không được share**, nên `can_view_output`
không mở được cho nó — predicate đó chỉ mở cho owner hoặc cho bài đã share.
Luồng review cần một quy tắc riêng, và quy tắc đó là `can_view_candidate`:

```sql
can_view_candidate(actor, output)
  = is_researcher(actor)
    AND output.import_state = 'CANDIDATE'
    AND (output.created_by = actor          -- user tự pull
         OR có publication_claims của actor) -- user được gợi ý bài này
```

Ba danh sách đọc từ cùng một nguồn (`publication_claims`), khác nhau ở
`status`:

| Hàm | Điều kiện | Ý nghĩa |
| --- | --- | --- |
| `visible_candidate_reviews(actor)` | claim của actor **hoặc** actor tự pull | toàn bộ candidate mà actor được xem |
| `visible_candidate_suggestions(actor)` | trên, **trừ** claim `REJECTED` | danh sách gợi ý — bài đã reject thì không hiện nữa |
| `visible_rejected_candidates(actor)` | claim của actor là `REJECTED` | rejection list — bài vẫn tìm được, accept lại được |

Một candidate có thể được nhiều researcher claim cùng lúc. Mỗi function join
claim **của riêng actor**, nên một bài là **một dòng** trong mỗi danh sách, và
việc một người reject không ảnh hưởng tới người khác.

Candidate **không bao giờ** lọt vào Discovery hay Search: `released_output_versions`
chỉ lấy `sharing_status = 'SHARED'`, `sync_search_index_output` chỉ index bài
đã share, và `owner_output_versions` đã loại `CANDIDATE` (candidate không
phải bản làm việc của owner — chưa ai sở hữu nó).

Bảng tổng kết:

| Giai đoạn | `import_state` | `sharing_status` | `released_at` | Ai thấy |
| --- | --- | --- | --- | --- |
| Candidate, chờ quyết định | `CANDIDATE` | `DRAFT` | NULL | researcher có claim (màn hình review) |
| Candidate, đã reject | `CANDIDATE` | `DRAFT` | NULL | researcher đã reject — qua rejection list, không qua suggestion |
| Accepted, chưa publish | `ACCEPTED` | `DRAFT` | NULL | chỉ owner (hồ sơ cá nhân) |
| Published | `ACCEPTED` | `SHARED` | có | theo `visibility` — Discovery + Search |

> **Ngoài MVP:** hành động "correct" — sửa metadata của bài gợi ý (tiêu đề,
> tác giả, venue) khi OpenAlex ghi sai. Trong MVP, user sửa metadata *sau khi
> accept*, trên bản draft của mình.
>
> **Ngoài MVP:** tạo publication mới từ đầu bên trong platform rồi publish nó.
> Trong MVP, chỉ bài đã đi qua luồng ingest từ bên ngoài (OpenAlex) mới
> có đường publish này.

### 5.2 Mọi dữ liệu có nguồn gốc

Dữ liệu trong hệ thống đến từ nhiều chỗ, nên "nguồn" được chia thành **ba
trục độc lập**, không gộp làm một.

#### 5.2.1 `provenance` — ai đứng sau nội dung

`data_provenance_type` phân loại **chủ thể khẳng định giá trị**, không phải
kênh truyền dữ liệu.

| Giá trị | Nghĩa | Ví dụ |
| --- | --- | --- |
| `PAPER` | Được một công trình khoa học đã công bố khẳng định | `title`, `abstract`, danh sách tác giả của một bài báo |
| `AI_TRACE` | AI tạo ra **và có thể phát lại** (có Langfuse trace) | `research_records` có `trace_id` + `ai_task_description` |
| `AI_INF` | AI suy luận/đề xuất, **không** có trace | interest suy ra từ công bố; cạnh knowledge-graph do AI gợi ý |
| `HUMAN` | Do một con người chủ động khai/nhập | tiểu sử, sở thích do giảng viên nhập |
| `EXT` | Sự thật đã được đăng ký của một bên có thẩm quyền bên ngoài | HR (`department_unit`), OpenAlex (`venue`, `publication_year`, taxonomy) |
| `UNK` | **Có dữ liệu nhưng không truy được nguồn gốc** | dữ liệu migrate từ hệ thống cũ, bản ghi không rõ ai nhập |

Hai quy tắc phân định dễ nhầm:

- **AI không có trace là `AI_INF`, không phải `UNK`.** `AI_INF` biết chủ thể (AI)
  nhưng thiếu vết; `UNK` là **không biết** chủ thể.
- **`EXT` không phải "mọi API bên ngoài".** Hỏi "ai là người đóng dấu lên sự
  thật này": HR đóng dấu → `EXT`; người dùng tự gõ lại → `HUMAN` (dù
  `sourceRef` vẫn trỏ về HR).

Cùng một lần đồng bộ OpenAlex sinh ra nhiều field khác nhau:

| Field | Nguồn chuẩn | `provenance` |
| --- | --- | --- |
| `output_revisions.venue` / `publication_year` | OpenAlex — nơi công bố được lập chỉ mục | `EXT` |
| `output_revisions.title` / `abstract`, `output_authors.*` | Tác giả bài báo | `PAPER` |
| `research_outputs.doi` | OpenAlex | `EXT` |

OpenAlex không có trường publisher, không có volume/issue/pages, và abstract
đến dưới dạng `abstract_inverted_index` (JSON) chứ không phải text thẳng —
nên phải khôi phục lại thành text trước khi ghi vào
`output_revisions.abstract`.

→ Provenance phải ở **mức field**, không phải mức dòng.

#### 5.2.2 `sourceKind` + `sourceRef` — dữ liệu đến bằng cách nào

- `sourceKind`: `SELF_DECLARED` | `IMPORTED` | `AI_INFERRED` | `SYSTEM`.
- `sourceRef`: trỏ về nguồn cụ thể (`OPENALEX:W2741809807`,
  `OPENALEX:10.1234/abc`, `HR:<employee id>`).

`sourceKind` là **kênh vận chuyển**, `provenance` là **chủ thể**. Hai trục
trực giao: dữ liệu từ OpenAlex vừa là `IMPORTED` vừa có `provenance = EXT`
(với `venue`) hoặc `PAPER` (với `title`).

#### 5.2.3 Bảng `field_provenance`

Vì provenance là mức field, nó nằm ở một bảng riêng thay vì một cột trên
mỗi bảng nghiệp vụ:

```
field_provenance(entity_type, entity_id, field_name,
                 source, source_ref, synced_at, verified_at, is_locked)
```

- Khóa chính gồm `source_ref`: khi một field bị ghi đè, **nguồn cũ không bị
  xóa** mà thêm một dòng. "Hệ thống từng đọc HR là đơn vị A, sau đó giảng viên
  đổi thành B" vẫn truy vết được.
- Chỉ **field tự động sinh** mới có dòng. Field người tự gõ là `HUMAN` theo
  định nghĩa nên không cần dòng.
- Bộ ghi provenance chạy **trong cùng transaction** với bộ ghi field. Field
  không có provenance là lỗi, không phải cảnh báo.
- `is_locked` được bật khi người dùng xác nhận một giá trị: **job đồng bộ
  không bao giờ ghi đè** field đã được xác nhận.

#### 5.2.4 Trạng thái xác minh

- `verificationStatus`: `UNVERIFIED` | `PENDING_REVIEW` | `VERIFIED` | `REJECTED`.

| `provenance` | Mặc định | Vào hàng chờ duyệt? |
| --- | --- | --- |
| `HUMAN` | `UNVERIFIED` (tự khai ≠ đã kiểm chứng) | trước lần công bố đầu tiên |
| `EXT` | `UNVERIFIED` (đáng tin hơn nhập tay) | lấy mẫu kiểm tra |
| `PAPER` | `PENDING_REVIEW` | có |
| `AI_TRACE` | `PENDING_REVIEW` | có |
| `AI_INF` | `PENDING_REVIEW` (bắt buộc) | có |
| `UNK` | `UNVERIFIED` | có — bắt buộc người phân xử |

Ba ràng buộc ở tầng database:

1. `AI_INF` **không bao giờ** được tự động nâng lên `VERIFIED`.
2. Field có `provenance = UNK` không được ở trạng thái `VERIFIED`.
3. Một field đã được người xác nhận thì job đồng bộ không ghi đè — chiều ưu
   tiên ghi đè là **một chiều**, con người thắng máy.

### 5.3 Đặt tên

- Tên bảng: số nhiều, snake_case (`research_groups`).
- Tên cột: snake_case. Prisma dùng `camelCase` trong model, map sang
  `snake_case` bằng `@map` để khớp quy ước SQL của Postgres.
- Tên trường quan hệ dùng số nhiều (`members`, `publications`); tên khóa ngoại
  dùng số ít (`groupId`, `publicationId`).

### 5.4 Chỉ mục và ràng buộc

- Mọi cột dùng để lọc theo quyền (`visibility`, `ownerId`, `groupId`) đều cần
  index.
- Ràng buộc duy nhất được đặt ở tầng database, không chỉ ở tầng ứng dụng.
- Dữ liệu nghiên cứu có xu hướng append-only: cân nhắc `createdAt` và
  `archivedAt` thay vì xoá cứng.
- Cột lọc của read model nào cũng cần index, và index đó bắt đầu bằng chính
  cột lọc đó. Read model của project hub lọc theo ba đường: hàng
  `project_members` có `membership_role='PROJECT_LEADER'`, hàng
  `project_members` bất kỳ (`project_members (user_id, project_id)` đã có
  sẵn), và thành viên của group sở hữu project.
- Thứ tự bên trong một cột là **best effort**: `position` của milestone
  không unique, và reader tie-break bằng `id`. Một unique index trên
  `(project_id, stage, position)` sẽ khiến một lần sắp xếp lại phải đấu với
  index thay vì với dữ liệu.

### 5.5 Audit trail

Bảng `audit_logs` đã có sẵn. Mọi thay đổi có ý nghĩa nên ghi một dòng vào
đó với `actorId`, `action`, `entity`, `entityId` và `payload`.

### 5.6 Schema nghiệp vụ và thay đổi tiếp theo

Schema nghiệp vụ đã có trong migration domain và được introspect vào
`schema.prisma`. Các quyết định phạm vi chưa chốt trong `architecture.md`
vẫn cần được giải quyết riêng khi triển khai tính năng.

Chỉ khi cần thay đổi cấu trúc bảng tiếp theo, sửa model, validate và review
SQL migration. Không chạy migrate chỉ để sinh client hoặc khởi động app:

```powershell
pnpm --filter @researchos/database db:validate
pnpm --filter @researchos/database exec prisma migrate dev --create-only --name ten_thay_doi
```

### 5.6.1 Phát hiện và công trình: hai thứ khác nhau

`research_outputs` và `research_records` từ trước tới nay dùng chung một ý
niệm "kết quả nghiên cứu", nhưng chúng là hai thứ khác nhau:

| | `research_outputs` | `research_records` |
| --- | --- | --- |
| Là gì | **Tác phẩm**: bài báo, dataset, phần mềm, poster | **Phát hiện**: điều đã học được |
| Cột đặc trưng | DOI, venue, năm, file | `problem_statement`, `research_questions`, `methodology`, `claim`, `evidence`, `finding`, khai báo AI, trạng thái kiểm chứng |

Một phát hiện đã kiểm chứng có thể sinh ra **nhiều** tác phẩm. Và một tác phẩm
thường viết ra **nhiều** phát hiện — một bài báo thường dựa trên nhiều kết quả.
Quan hệ vì vậy là **nhiều-nhiều**, qua bảng nối `record_output_links`.

**FK `ON DELETE CASCADE` ở cả hai đầu.** Cả hai chiều "thiếu" đều bình thường:

- Tác phẩm import từ OpenAlex không có record nào đứng sau: không có gì được
  học bên trong ResearchOS, bài báo chỉ đơn giản là tồn tại.
- Record được kiểm chứng **trước khi** có bài báo nào viết ra nó.

Tác phẩm sống lâu hơn record của nó. Xoá record thì mất liên kết, còn bài vẫn
còn và vẫn đọc được — một bài đã xuất bản không biến mất chỉ vì ghi chú nội
bộ phía sau nó bị xoá. Liên kết **không cấp quyền truy cập**: cả hai đầu giữ
audience, owner và luật riêng của mình.

**`output_links` là bảng riêng, không dùng chung với quan hệ tri thức.** Nó
chứa quan hệ **giữa các tác phẩm** — vòng đời vật lý của một công trình:

| `link_type` | Nghĩa |
| --- | --- |
| `PREPRINT_OF` / `PUBLISHED_VERSION_OF` | Cùng một công trình ở hai phiên bản |
| `SUPPLEMENTS` / `SUPPLEMENTED_BY` | Dataset đi kèm một bài báo |
| `DERIVED_FROM` | Công trình này dựng ra từ công trình kia |
| `CONCURRENT_WITH` | Hai công trình cùng xuất hiện, không cái nào dẫn xuất từ cái nào |

Một record trích dẫn record khác nằm ở `record_lineage`; một công trình trích
dẫn công trình khác nằm ở `knowledge_graph_edges`. Trộn hai thứ vào một chỗ sẽ
làm "là preprint của" không còn phân biệt được với "được trích dẫn bởi" — cái
thứ nhất là một sự thật về hai phiên bản của một việc, cái thứ hai là một tuyên
bố về nội dung.

Hướng của một dòng nói lên điều người khai đã khẳng định: `source_output_id`
là công trình sau hoặc chứa, `target_output_id` là công trình trước hoặc bị
chứa. Chiều ngược lại là một dòng **khác** với từ nghịch đảo, vì "bản
preprint của" và "bản đã xuất bản của" là hai tuyên bố khác nhau.

Một liên kết **không cấp quyền gì**: cả hai công trình giữ audience, owner và
luật truy cập riêng. Ràng buộc: `ck_output_link_not_self` (chặn tự liên kết),
`uq_output_link` (chặn lặp cùng cặp và cùng loại), `ck_output_link_note`
(chặn ghi chú rỗng). Cả hai đầu FK tới `research_outputs` với
`ON DELETE CASCADE`.

Migration `20261205000000_research_record_output_link` thêm hai giá trị enum
trong **một transaction riêng**, trước phần còn lại. PostgreSQL không cho dùng
giá trị enum mới trong đúng transaction thêm nó (`unsafe use of new value`),
mà các ràng buộc CHECK bên dưới lại phải nêu tên giá trị mới, nên giá trị phải
được commit trước rồi mới tạo bảng, cột, ràng buộc và trigger.

### 5.6.2 Một phát hiện có thể mang theo tài liệu

Trước đây chỉ **tác phẩm** mới mang được file: `output_files` đòi `output_id`,
và luồng upload PDF của bài báo kết thúc ở `output_files`. Một record là
**phát hiện**, và bằng chứng của một phát hiện rất có thể là một tài liệu, nên
hai bảng mới được thêm vào:

| Bảng | Vai trò |
| --- | --- |
| `record_files` | Dòng bền vững của tài liệu đính kèm: payload viết một lần, sau đó chỉ `visibility` và `is_available` được đổi |
| `record_creation_uploads` | Phiên upload tạm, owner-scoped, hết hạn sau 24 giờ; khi được xác minh và tiêu thụ thì sinh ra một dòng `record_files` |

`record_files` sao chép cột của `output_files` và đổi chủ sở hữu từ `output_id`
sang `record_id`. FK tới `research_records(id)` là `ON DELETE CASCADE` — xoá
phát hiện thì tài liệu của nó đi theo, vì tài liệu chỉ có nghĩa là bằng chứng
**của phát hiện đó**. FK tới `users(id)` và `research_groups(id)` là
`ON DELETE RESTRICT`, đúng như `output_files`.

**Luật quan trọng nhất nằm ở API, không nằm ở database.** File không được rộng
hơn record mang nó:

| `research_records.visibility` | `record_files.visibility` được phép |
| --- | --- |
| `PRIVATE` | chỉ `PRIVATE` |
| `RESEARCH_GROUP` | `PRIVATE`, `RESEARCH_GROUP` |
| `FPTU_COMMUNITY` | `PRIVATE`, `RESEARCH_GROUP`, `FPTU_COMMUNITY` |

Database không so được hai cột của hai dòng khác nhau, nên API kiểm tra luật
này trong service trước khi ghi.

Không có giá trị enum nào được thêm: `visibility_level` đã có đúng ba tầng mà
sản phẩm mô hình hoá, và `FPTU_COMMUNITY` là tầng trên cùng. Migration
`20261205120000_record_files` vì vậy chỉ cần **một** transaction — không gặp
ràng buộc `unsafe use of new value` của PostgreSQL.

### 5.7 Search index

Bảng `search_index` là nguồn dữ liệu cho màn hình Search. Mô hình:

- **Bảng riêng, không phải materialized view.** Materialized view chỉ refresh
  theo lịch, nên một bài publish sẽ không xuất hiện trong Search ngay. Bảng
  riêng cho phép upsert tức thời theo từng dòng.
- **`doc` là `tsvector`**, lưu sẵn kết quả `to_tsvector('simple', ...)`.
  Cột `tsvector` không thể được truy vấn bằng GIN index nếu không lưu dạng
  cột thật — đây là lý do không dùng expression index như `idx_revision_fts`
  trên `output_revisions`.
- **Chỉ revision đã release của output đã publish mới được index.** Trigger
  `sync_search_index` tự đồng bộ:

  | Sự kiện | Hành động |
  | --- | --- |
  | `output_revisions` insert/update | index nếu revision đó là `current_release_id` **và** output `SHARED` |
  | `research_outputs` update → `SHARED` | index revision `current_release_id` |
  | `research_outputs` update → không còn `SHARED` (archive) | xoá khỏi index |
  | `output_authors` insert/update/delete | dựng lại document của bài đó |
  | `researcher_profiles` delete | xoá dòng index `RESEARCHER` (kể cả khi account còn lại) |

  Draft của chính owner (`sharing_status = 'DRAFT'`) **không** vào index —
  đúng với nguyên tắc ở §5.1.1: bài DRAFT chỉ hiện ở hồ sơ cá nhân.
  Luật index của mỗi loại entity nằm trong một hàm phụ riêng
  (`sync_search_index_output`, `sync_researcher_search_index`,
  `sync_group_search_index`, `sync_opportunity_search_index`); trigger chỉ
  rẽ nhánh rồi gọi hàm, nên đường trigger và đường dựng lại index dùng chung
  một luật — xem §5.7.4.
- **`visibility` và `access_group_id` được copy vào index** để lọc quyền
  ngay tại bảng index, không cần join ngược về `research_outputs`. Check
  `ck_search_index_scope` giữ đúng quy tắc của `ck_output_access_scope`.
- **Tên tác giả lấy từ `output_authors`** (`author_name_string` theo
  `author_order`), fallback sang `authors_snapshot` nếu có key `name`.
  `authors_snapshot` là JSON tự do nên không có schema cố định để truy vấn.
  Vì tên tác giả nằm trong document, mọi thay đổi ở `output_authors` phải dựng
  lại document — trigger `sync_search_index_authors` gọi chung hàm
  `sync_search_index_output` với nhánh publish, nên hai đường không lệch nhau.
  Nếu không có trigger này, tên mới thêm vào sẽ không tra được và tên đã xoá
  vẫn còn khớp cho tới lần update bài sau đó.

#### 5.7.1 Sáu loại entity trong một index

`search_index` phục vụ **6 tab** của màn hình Search, nên `entity_type` có 6
giá trị. Kiểu dữ liệu là enum `search_entity_type`
(`OUTPUT` / `RESEARCHER` / `GROUP` / `PROJECT` / `OPPORTUNITY` /
`RESEARCH_RECORD`); check
`ck_search_index_entity_type` giữ thêm một ràng buộc tường minh và trả lỗi
`23514` khi có giá trị lạ.

Enum này tách riêng, không dùng lại `entity_types` cũ (có `PROJECT` và `TOPIC`
nhưng thiếu `OPPORTUNITY`), vì tập giá trị của hai bảng khác nhau.

| `entity_type` | Nguồn | Điều kiện được index | `visibility` | `owner_id` |
| --- | --- | --- | --- | --- |
| `OUTPUT` | `research_outputs` + `output_revisions` | `sharing_status = 'SHARED'`, revision = `current_release_id` | theo `research_outputs.visibility` | `research_outputs.owner_id` |
| `RESEARCHER` | `users` + `researcher_profiles` | tài khoản active **và** `profile_confirmed_at` đã set | `FPTU_COMMUNITY` | chính người dùng |
| `GROUP` | `research_groups` | `is_active` và chưa `archived_at` | `FPTU_COMMUNITY` | Leader chính của group, lấy từ `group_members` (`role='GROUP_LEADER'`, `joined_at` cũ nhất) |
| `PROJECT` | `research_projects` | chưa `archived_at` và `status <> 'CANCELLED'` | `FPTU_COMMUNITY` | Leader chính của project, lấy từ `project_members` (`membership_role='PROJECT_LEADER'`, `joined_at` cũ nhất) |
| `OPPORTUNITY` | `research_opportunities` | `status = 'OPEN'` và chưa `archived_at` | `FPTU_COMMUNITY` (luôn) | `creator_id` |
| `RESEARCH_RECORD` | `research_records` | `record_status <> 'ARCHIVED'` | theo `research_records.visibility` | `research_records.owner_id` |

> **`RESEARCH_RECORD` là loại thứ sáu, thêm vào 05/12/2026.** Một phát hiện
> chỉ tới được qua tác phẩm báo cáo nó thì thực chất là không tới được, nên
> record cũng phải là một tab của Search. `entity_types` (enum follow) cũng học
> thêm `RESEARCH_RECORD` cho cùng lý do.

`owner_id` của dòng `GROUP` không còn đọc từ một cột chỉ định Leader: Leadership của
group nằm trong `group_members`, nên dòng index lấy Leader chính — hàng
`role='GROUP_LEADER'` có `joined_at` cũ nhất. Dòng `PROJECT` (enum
`search_entity_type` đã có `PROJECT`) theo cùng quy tắc: owner là Leader
chính của project, lấy từ `project_members` có
`membership_role='PROJECT_LEADER'` và `joined_at` cũ nhất. Một group/project
có nhiều Leader thì tất cả đều được tính là tác giả của dòng index; dòng
index chỉ gắn một owner là Leader chính.

Ba điểm phải giữ:

1. **`entity_id` đa dạng nên không có foreign key.** Một FK cứng
   (`entity_id → research_outputs`) sẽ loại được 5 loại còn lại. Thay vào đó:
   - trigger `guard_search_index_entity` kiểm tra entity tồn tại trước khi insert/update
   - trigger `sync_search_index_delete` xoá dòng index khi dòng nguồn bị xoá
   - `entity_type` ràng buộc bởi enum `search_entity_type` và check `ck_search_index_entity_type`

2. **Ba entity không có cột `visibility` thật.** `researcher_profiles`,
   `research_groups`, `research_opportunities` không có cột này — quyền phải
   **suy ra** từ trạng thái:
   - researcher: profile đã xác nhận → công khai; chưa xác nhận → không index
   - group: đang active → công khai
   - opportunity: `OPEN` → công khai. **Luôn công khai**, kể cả khi có
     `group_id`: một opportunity là *tin tuyển dụng*, nhóm đăng để mời
     người ngoài vào nhóm, nên phạm vi của bản ghi mô tả ai đăng chứ không
     thu hẹp ai được xem. Vì vậy `access_group_id` của dòng index
     `OPPORTUNITY` luôn `NULL`, và `RESEARCH_GROUP` chỉ còn dùng cho
     `OUTPUT` — xem migration
     `20261108120000_opportunity_public_visibility`.

   > `RESEARCH_RECORD` là ngoại lệ thứ tư: record **có** cột `visibility`
   > thật của riêng nó, nên audience của dòng index được chép thẳng từ
   > record. Record `PRIVATE` vẫn được index với audience `PRIVATE`, nên
   > chính owner tìm thấy bản nháp của mình — y như owner tìm thấy bài
   > private của mình.

3. **Một bảng, một hàm lọc quyền.** Cả 6 loại dùng chung bộ ba giá trị
   visibility, nên `visible_search_index(actor)` áp cùng một quy tắc cho tất cả.
   `RESEARCH_RECORD` còn có scope group/project, nên nó được lọc y như
   `OUTPUT`: `ck_search_index_scope` phải kiểm tra nó cùng `OUTPUT`, và
   `visible_search_index` phải xử lý `entity_type IN ('OUTPUT',
   'RESEARCH_RECORD')` chứ không chỉ `OUTPUT`.

> Trước khi mở rộng, index chỉ có `OUTPUT`. Đó là lý do RES-85 và RES-95
> (4 tab) không khớp với schema — xem §5.7.2.

- **Quan hệ với các view ở `ResearchOS.sql` (dòng ~1550-1577).** Đây là ba
  view cùng nói về "bài nào đã công bố", và chúng **không thay thế nhau**:

  | View | Lấy bài nào | Dùng cho |
  | --- | --- | --- |
  | `released_output_versions` | output `SHARED`, revision = `current_release_id` | Discovery, danh sách bài đã đăng |
  | `group_output_releases` | revision mà **group đã ghim** (`accepted_revision_id`) | trang bên trong group |
  | `owner_output_versions` | output **chưa** `SHARED` — bản nháp của chính chủ | hồ sơ cá nhân |
  | `search_index` (bảng) | output `SHARED`, revision = `current_release_id` | Search |

  Ba điểm phải giữ đúng:

  1. **`search_index` bám `current_release_id`, không bám revision ghim của
     group.** Một group có thể ghim revision cũ (`accepted_revision_id` khác
     `current_release_id`) — group vẫn hiện bản cũ trong `group_output_releases`,
     còn Search hiện bản mới nhất. Đây là chủ ý: Search là bản đọc công khai
     của công trình, còn group là bản trình bày riêng.

  2. **`search_index` và `released_output_versions` cùng nguồn.** Cùng một
     điều kiện (`SHARED` + `current_release_id` + `released_at IS NOT NULL`),
     nên hai nguồn không lệch nhau. `search_index` chỉ thêm phần *tìm kiếm*.

  3. **`owner_output_versions` là vùng riêng, không phải nguồn của Search.**
     Bài `DRAFT` của owner nằm ở view này và **không** vào `search_index`.

  → Bảng `search_index` **không** thay thế `released_output_versions`. Nếu
  sau này bỏ bảng index, Discovery vẫn chạy; nếu bỏ view, Search vẫn chạy.

Index liên quan:

```sql
CREATE INDEX idx_search_index_doc ON search_index USING gin(doc);
CREATE INDEX idx_search_index_title_trgm ON search_index USING gin(title gin_trgm_ops);
CREATE INDEX idx_search_index_scope ON search_index(visibility, access_group_id);
CREATE INDEX idx_search_index_type ON search_index(entity_type);
```

Query mẫu — **luôn** đi qua `visible_search_index(actor)`, không tự viết
điều kiện visibility:

```sql
-- Một tab: lọc theo entity_type
SELECT v.entity_type, v.entity_id, v.title, ts_rank(v.doc, q) AS rank
FROM visible_search_index($1) v, websearch_to_tsquery('simple', $2) q
WHERE v.doc @@ q
  AND v.entity_type = $3
ORDER BY rank DESC;
```

`visible_search_index` lặp lại đúng logic của `can_view_output`:

| `visibility` | Ai thấy |
| --- | --- |
| `PRIVATE` | chỉ owner (`s.owner_id = actor`) |
| `RESEARCH_GROUP` | thành viên của `access_group_id` |
| `FPTU_COMMUNITY` | mọi người |

> **Điều kiện tài khoản active áp cho mọi nhánh.** `can_view_output` bắt buộc
> actor phải là tài khoản active (`JOIN users u ON u.id=actor AND u.is_active`).
> `visible_search_index` phải giữ đúng điều kiện đó: actor `NULL`, không có
> trong hệ thống, hoặc đã bị vô hiệu hoá thì **không thấy dòng nào** — kể cả
> dòng `FPTU_COMMUNITY`, và kể cả dòng `PRIVATE` của chính mình. Thiếu điều
> kiện này là lỗ hổng: một tài khoản bị vô hiệu hoá vẫn tra được kết quả
> công khai, và owner bị vô hiệu hoá vẫn thấy bài riêng của mình.

> **Vì sao cần nhánh `owner`:** một bài `SHARED` nhưng `visibility = 'PRIVATE'`
> vẫn phải tìm được bởi chính chủ. `released_output_versions` cũng đưa bài đó
> vào, và `can_view_output` cho owner quyền xem — nếu query Search chỉ lọc
> theo `FPTU_COMMUNITY`/`RESEARCH_GROUP` thì owner **không** tìm được bài của
> mình. Đây là điểm dễ sai, và cũng là lý do các hàm `visible_*` có sẵn thay
> vì để service tự viết điều kiện.

#### 5.7.2 Mâu thuẫn đã gặp: 4 tab nhưng index chỉ có OUTPUT

RES-85 ghi "FTS + trigram over outputs, researchers, groups and opportunities"
và RES-95 yêu cầu 4 tab (`research`, `people`, `group`, `opportunity`), nhưng
bảng `search_index` ban đầu chỉ chứa OUTPUT — và FK cứng
`entity_id → research_outputs` khiến 3 loại còn lại không thể vào.

Đã giải quyết bằng cách bỏ FK cứng, thêm check `entity_type` và trigger
kiểm tra toàn vẹn (xem §5.7.1). Ba entity không có cột `visibility` nên quyền
được suy ra từ trạng thái.

> `search_index` phủ 6 loại trên. Seminar và topic chưa vào Search trong MVP.

#### 5.7.3 Dựng lại index: `rebuild_search_index()` (RES-94)

Trigger chỉ nhìn thấy những dòng được ghi **sau khi** nó tồn tại. Một dòng
đã có trong database từ trước khi trigger được tạo — hoặc được ghi lúc
trigger đang thiếu — sẽ nằm ngoài index mãi mãi, và không có đường nào đưa
nó trở lại. `rebuild_search_index()` là đường đó:

```sql
SELECT rebuild_search_index();
```

Hàm làm hai việc, theo thứ tự:

1. **Xoá dòng không còn được index.** Một dòng `search_index` không còn dựa
   trên bản ghi nguồn hợp lệ (output đã archive, tài khoản bị vô hiệu hoá,
   group đã archive, opportunity đã đóng) là dòng thừa, bất kể ai đã ghi
   nó.
2. **Dựng lại mọi dòng hợp lệ** từ bảng nguồn, cho cả 6 loại entity.

Mỗi lần gọi là **upsert** theo khoá `(entity_type, entity_id)`, nên gọi hai
lần cho kết quả giống nhau — hàm idempotent, có thể chạy lại an toàn.

#### 5.7.3.1 `updated_at` của dòng index không bị rebuild đụng vào

`updated_at` trên dòng `search_index` là **thời điểm nội dung thay đổi lần
cuối**, và màn hình Search sắp xếp theo nó. Nếu rebuild mà đụng vào mọi
dòng, thì mọi công trình sẽ bị đẩy lên đầu danh sách như vừa được sửa —
và công trình sẽ mất thời điểm "đã xuất bản" mà nó giữ từ lúc được đăng.

Các hàm phụ **tự** ghi `updated_at = clock_timestamp()` trong câu upsert của
chúng, nên tắt trigger `touch_updated_at` không đủ để giữ mốc cũ: giá trị
do câu lệnh ghi, không phải do trigger. Vì vậy `rebuild_search_index()`:

1. Chụp lại index trước khi dựng lại.
2. Dựng lại như bình thường.
3. Trả lại mốc cũ cho mọi dòng mà **nội dung không đổi**.

Một dòng mà nội dung **có** đổi thì giữ mốc mới: rebuild tìm thấy nó sai,
và thời điểm nó được sửa chính là thời điểm nội dung của nó thay đổi. So
sánh nằm trên đúng các cột mà hàm phụ ghi, nên một dòng vốn đã đúng được
giữ nguyên y hệt.

> **Sửa 05/12/2026.** Trước đây rebuild ghi đè mốc của mọi dòng, và
> `docs/database.md` ghi lại đó là hạn chế đã biết. Migration
> `20261205000000_research_record_output_link` gọi `rebuild_search_index()`
> lần đầu tiên trên database thật, nên hạn chế đó biến thành lỗi thật:
> mọi công trình đã xuất bản bị đẩy lên đầu Search, và e2e
> `preserves the Discovery timestamp when migrating a shared PAPER revision`
> fail. Hàm nay tự giữ mốc cũ cho dòng không đổi.

#### 5.7.4 Vì sao trigger và hàm rebuild không lệch nhau

`rebuild_search_index()` **không** tự viết lại luật index. Nó gọi đúng các
hàm mà trigger gọi:

| Hàm | Phạm vi |
| --- | --- |
| `sync_search_index_output(target uuid)` | một công trình (`OUTPUT`) |
| `sync_researcher_search_index(target uuid)` | một tài khoản (`RESEARCHER`) |
| `sync_group_search_index(target uuid)` | một group (`GROUP`) |
| `sync_opportunity_search_index(target uuid)` | một cơ hội (`OPPORTUNITY`) |
| `sync_research_record_search_index(target uuid)` | một phát hiện (`RESEARCH_RECORD`) |

Trigger `sync_search_index()` chỉ còn làm việc rẽ nhánh theo bảng và gọi
đúng hàm tương ứng. Luật "dòng này có được index hay không" nằm trong **một**
chỗ cho mỗi loại entity, nên đường trigger và đường rebuild không thể lệch
nhau: sửa luật ở hàm thì cả hai đường đổi theo.

Một hàm phụ cũng xoá dòng index khi entity **không** được index (bản nháp,
tài khoản inactive, group đã archive, opportunity đã đóng). Nhờ vậy
rebuild cũng sửa được một index đang chứa dòng sai, chứ không chỉ bổ sung
dòng thiếu.

Hàm rebuild chỉ đọc bảng nguồn và ghi vào `search_index`, nên nó **không** kích
hoạt trigger bảo trì và không đổi dữ liệu nào khác.

> **Giới hạn:** `rebuild_search_index()` dựng lại toàn bộ index trong một
> lệnh. Với dữ liệu lớn thì đây là thao tác nặng; chạy nó khi index lệch, không
> phải định kỳ. Nó cũng không gọi lại từng trigger theo đúng thứ tự thời gian,
> nên với một dòng mà nội dung **có** đổi, `updated_at` là thời điểm rebuild
> sửa lại nó, không phải thời điểm dòng nguồn thay đổi lần cuối. Với một dòng
> mà nội dung không đổi, mốc cũ được giữ nguyên (xem 5.7.3.1).

## 6. Truy cập dữ liệu trong code

Service dùng `PrismaService` được inject qua constructor:

```typescript
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@researchos/database';

@Injectable()
export class OpportunitiesService {
  constructor(private readonly prisma: PrismaService) {}

  async findOne(id: string): Promise<Opportunity> {
    const opportunity = await this.prisma.opportunity.findUnique({ where: { id } });

    if (!opportunity) {
      throw new NotFoundException('Opportunity not found');
    }

    return opportunity;
  }
}
```

`PrismaModule` đã đăng ký global, nên feature module không cần `imports` nó.

Quy tắc:

- Không tạo `PrismaClient` mới ở bất kỳ đâu.
- Không truyền `PrismaService` làm tham số hàm; dùng DI.
- Ghi nhiều bảng liên quan dùng `$transaction`.
- Không import trực tiếp từ `packages/database/src/generated/...`. Import từ
  `@researchos/database` để đường dẫn generated là chi tiết nội bộ.

## 7. Quy ước biến môi trường

| Biến | Dùng ở đâu | Bắt buộc |
| --- | --- | --- |
| `DATABASE_URL` | Prisma CLI, API, worker | Có (khi cần database) |
| `POSTGRES_PASSWORD` | Docker PostgreSQL local | Có |
| `POSTGRES_PORT` | Cổng PostgreSQL trên máy local, mặc định 55432 | Không |
| `REDIS_PORT` | Cổng Redis trên máy local, mặc định 6379 | Không |
| `REDIS_URL` | API producer và BullMQ worker | Có |
| `QUEUE_PREFIX` | Namespace Redis dùng chung API/worker | Không |
| `SHADOW_DATABASE_URL` | `prisma migrate dev` | Không |
| `WEB_ORIGIN` | CORS của API | Không |
| `PORT` | Cổng lắng nghe | Không |

File `.env` ở root chứa biến dùng chung. Mỗi app có thể có `.env` riêng để
ghi đè. Biến trong môi trường thật luôn thắng cả hai.

Cơ chế này dùng chung cho NestJS và Prisma CLI, nằm trong
`packages/config` (`resolveEnvFilePaths`). Lý do cần package riêng:
`@nestjs/config` phân giải `envFilePath` theo `process.cwd()`, mà dưới
Turborepo cwd của `apps/api` là thư mục app, nên file `.env` ở root không
bao giờ được đọc.

## 8. Xử lý sự cố

**`/health/ready` trả `degraded`.** Xem log của API: thường là sai mật khẩu
hoặc database chưa được tạo. Kiểm tra bằng:

```powershell
pnpm db:status
```

**`DATABASE_URL is not set`.** File `.env` ở root chưa có, hoặc chạy lệnh từ
thư mục khác root. File `.env` phải ở root workspace.

**`database "researchos" does not exist`.** Chạy `pnpm infra:up`, kiểm tra
`DATABASE_URL` trỏ đúng Docker ở cổng `55432`.

**`Error: P1001: Can't reach database server`.** Kiểm tra Docker Desktop đang
chạy, rồi dùng `pnpm infra:status` và `pnpm infra:logs`.

**Sau khi đổi `schema.prisma`, app báo lỗi type.** Chạy `pnpm db:generate`.
Client được sinh lại tự động trước mỗi lần build của package database, nhưng
IDE cần chạy lệnh này để cập nhật type.

**Migration bị lệch.** `pnpm db:reset` xoá và dựng lại database từ đầu. Chỉ dùng
ở máy dev.

**`The database user in DATABASE_URL may not create databases`.** Lệnh
`pnpm db:reset` cần user có quyền `CREATEDB` để `DROP DATABASE` và
`CREATE DATABASE`. Grant quyền đó cho user trong `DATABASE_URL`, hoặc trỏ
`DATABASE_URL` sang một tài khoản admin.

## 9. Migration và production

- `prisma/migrations/` phải được commit. Migration là mã, không phải artefact.
- Production chạy `pnpm db:migrate:deploy` trước khi khởi động app.
- Không chạy `prisma migrate dev` ở production: lệnh này có thể sinh
  migration mới và hỏi xoá dữ liệu.
- Migration phải tương thích ngược: ứng dụng phiên bản cũ vẫn phải chạy
  được với schema mới. Thêm cột thì an toàn; xoá hoặc đổi kiểu cột thì cần
  migration nhiều bước.

## 10. Tài liệu chính thức

- [Prisma ORM 7](https://www.prisma.io/docs/orm/v7)
- [Prisma 7 upgrade guide](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7)
- [Prisma PostgreSQL connector](https://www.prisma.io/docs/orm/overview/databases/postgresql)
- [Prisma migrations](https://www.prisma.io/docs/orm/prisma-migrate/understanding-prisma-migrate)
