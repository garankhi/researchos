# ResearchOS database v4.3

Cập nhật ngày 30/10/2026. Bản 4.3 sửa bàn giao khi INSERT bị bỏ qua do trùng ID, chuẩn hóa whitespace đầu/cuối DOI, thêm khóa/chặn tạo session cho tài khoản inactive và partial index phục vụ thu hồi session/lịch sử bàn giao. Giữ policy STAFF/ADMIN, quyền researcher, công trình cá nhân độc lập group, taxonomy Other, đăng nhập LOCAL và OIDC cho tương lai. Đây là schema khởi tạo cho database mới, không phải migration và không áp dụng vào database đang có dữ liệu.

## File để dùng

- [DB-FLOWS.vi.md](DB-FLOWS.vi.md): giải thích dễ đọc theo thao tác người dùng, ví dụ xuyên suốt, bảng đọc/ghi và các phiên bản đang hiển thị. Nên đọc trước nếu mới tìm hiểu database.
- [ResearchOS.sql](ResearchOS.sql): **nguồn sự thật của schema**. SQL đầy đủ, gồm bảng, enum, FK, CHECK, partial index, view, function và trigger. Sửa trực tiếp file này khi đổi schema.
- [schema-smoke.sql](schema-smoke.sql): kiểm tra nghiệp vụ, tự rollback fixtures.
- [schema-auth-smoke.sql](schema-auth-smoke.sql): kiểm tra STAFF/ADMIN, grant MANUAL/SYSTEM, credentials, session LOCAL/OIDC và không vượt quyền tài nguyên; tự rollback fixtures.
- [schema-policy-smoke.sql](schema-policy-smoke.sql): kiểm tra policy, DOI gồm tab/CR/LF, group singleton của sinh viên researcher, giữ nội dung khi inactive, bàn giao và conflict không gây đổi người thiếu lịch sử; tự rollback fixtures.
- [schema-search-smoke.sql](schema-search-smoke.sql): kiểm tra phần F0 mới: `output_import_state`, `field_provenance`, `search_index` (4 loại entity) và `owner_output_versions`; tự rollback fixtures.
- [schema-search-rebuild-smoke.sql](schema-search-rebuild-smoke.sql): kiểm tra `rebuild_search_index()` — dựng lại index bị mất, idempotent, xoá dòng thừa, và cho kết quả giống hệt index do trigger tạo; tự rollback fixtures.
- [schema-concurrency.py](schema-concurrency.py): kiểm tra bằng hai kết nối thật; **chỉ dùng database thử nghiệm**, fixtures được giữ lại.

Toàn bộ các file `schema-*-smoke.sql` được chạy tự động bằng `pnpm db:smoke`: lệnh dựng database tạm từ **cả hai** bản dựng schema — `ResearchOS.sql` và chuỗi migration trong `packages/database/prisma/migrations/` — chạy test trên cả hai rồi xoá database tạm. CI chạy lệnh này ở job `db-smoke`.

## Workflow: SQL là nguồn sự thật

Trước đây schema được sinh từ `ResearchOS.dbml` + `postgres-features.sql` bằng `build-schema.ps1`. Cả hai file đó **đã bị xoá**: DBML không biểu diễn được partial index, trigger, view và function, nên exporter luôn phải vá thêm bằng tay — và chính những phần vá đó đã lệch. Giờ **`ResearchOS.sql` là nguồn sự thật duy nhất** và được sửa trực tiếp.

Khi đổi schema, làm đủ ba việc:

1. **Sửa `docs/database/ResearchOS.sql`.** Đây là bản dựng cho database mới.
2. **Thêm một migration** trong `packages/database/prisma/migrations/`. Database đang chạy được nâng cấp bằng migration, không bằng file SQL. Đừng sửa migration đã áp dụng.
3. **Cập nhật `packages/database/prisma/schema.prisma`** nếu model Prisma thay đổi (bảng, cột, enum, quan hệ). Chạy `pnpm db:drift` để kiểm tra; lệnh dựng database tạm từ SQL rồi so với datamodel bằng `prisma migrate diff`.

Hai lệnh kiểm tra trong CI:

| Lệnh | So sánh gì | Bắt được lỗi gì |
|---|---|---|
| `pnpm db:drift` | `ResearchOS.sql` ↔ `schema.prisma` | Model Prisma lệch với SQL |
| `pnpm db:smoke` | SQL ↔ chuỗi migration | Migration thiếu thay đổi trong SQL, và hành vi trigger/view/function sai |

`db:drift` chỉ nhìn bảng, cột, enum và quan hệ — Prisma không có khái niệm function, view hay trigger, nên `db:smoke` mới là lớp kiểm tra thứ hai.

### Vì sao bỏ DBML

DBML không biểu diễn được partial index (`WHERE`), view, function, trigger, cũng không biểu diễn được `DEFERRABLE` hay tên ràng buộc FK tùy ý. Mỗi lần export phải chèn thêm phần PostgreSQL bằng tay, và phần chèn đó không được kiểm tra bởi bất kỳ công cụ nào — nên nó trôi dần khỏi SQL thật. Cụ thể:

- Toàn bộ domain chat (RES-166) — 8 bảng, 19 FK, 3 function, 7 trigger — có trong SQL và migration nhưng **không** có trong DBML, nên lần export lại sẽ xoá sạch nó.
- `has_group_management_authority` chỉ có trong migration; API gọi trực tiếp hàm này. Thiếu nó thì database dựng từ SQL **lỗi 500** ở endpoint đó.

Xem [docs/database-prisma-sync.md](../database-prisma-sync.md) cho quy trình đồng bộ Prisma.

### Sửa thông báo nullable trong dbdiagram — 30/10/2026

Đã đổi 36 quan hệ tùy chọn từ `>` sang `>?`, gồm các FK đơn nullable và ba FK ghép có toàn bộ cột nullable. Giữ nguyên định nghĩa cột, FK, CHECK và quy tắc nghiệp vụ. Ví dụ `revoked_by` được NULL trước khi thu hồi quyền; `released_by` được NULL khi revision còn nháp; opportunity cá nhân vẫn không bắt buộc group/project.

Lịch sử: các quan hệ này từng được viết bằng cú pháp DBML, nên thông báo nullable của dbdiagram được sửa ở bản 4.0. Nay schema nằm trong SQL nên không còn bước kiểm tra diagnostics của DBML editor; nullability được kiểm soát bằng `db:smoke` và `db:drift`.

Theo [cú pháp quan hệ DBML](https://dbml.dbdiagram.io/docs/#relationships--foreign-key-definitions), `>?` biểu diễn parent tùy chọn. Với FK ghép, bộ kiểm tra editor xét nullability của tuple; những tuple có cột bắt buộc giữ `>` nếu không có thông báo không khớp. SQL vẫn giữ hành vi FK PostgreSQL và các CHECK đi kèm.

Lịch sử kiểm tra: bộ diagnostics editor báo 75 vị trí (nhiều vị trí cùng trỏ tới một quan hệ), trong khi parser/export cũ vẫn chạy được. Riêng lần sửa cú pháp v4.0 đã kiểm chứng: 75 diagnostics trước sửa → **0 sau sửa**, SQL giữ nguyên khi bỏ comment/khoảng trắng. Kiểm chứng qua API diagnostics chính thức, chưa thao tác trên giao diện website.

## Thay đổi identity/auth ở v4.1

| Thành phần | Thay đổi | Ý nghĩa |
|---|---|---|
| `user_type` | Thêm STAFF | Nhân viên không tự thành researcher hoặc admin |
| `access_role` | Thêm ADMIN | Quyền quản trị tài khoản, độc lập RESEARCHER |
| `role_grant_source` | Thêm MANUAL / SYSTEM | Phân biệt người cấp với quy trình server tin cậy |
| `authentication_method` | Thêm LOCAL / OIDC | Session dùng chung, ghi rõ phương thức xác thực |
| `users.fptu_guid` | Nullable + unique | Chưa có mã trường đã xác minh thì để NULL |
| `users.email` | Trigger chuẩn hóa lower/trim, giữ unique | Định danh đăng nhập LOCAL duy nhất, không sao chép sang credentials |
| `users.academic_degree` | Thêm varchar(100) | Học vị ThS/TS; `academic_title` vẫn là học hàm GS/PGS |
| `users.academic_rank` | Thay `academic_title` (varchar) bằng enum `academic_rank` | Học hàm: `NONE` / `ASSOC_PROF` / `PROF`. Lưu **mã**, không lưu nhãn; nhãn được phân giải theo locale khi hiển thị |
| `users.academic_degree` | Đổi varchar(100) → enum `academic_degree` | Học vị: `NONE` / `BACHELOR` / `MASTER` / `PHD` / `DSC`. Độc lập với học hàm: học vị là điều đạt được, học hàm là điều được bổ nhiệm |
| `researcher_profile_majors` | Bảng mới | Lĩnh vực chuyên môn (research **subfield**), FK tới `research_subfields`. Khác `research_interests` (research **topic**, có status/provenance) |
| `user_role_assignments.role` | Bỏ default, phải ghi rõ | Không vô tình cấp RESEARCHER khi thiếu role |
| `user_role_assignments.grant_source` | NOT NULL, default MANUAL | Client không được tự chọn SYSTEM |
| `user_role_assignments.granted_by` | Nullable, FK `>?` | MANUAL bắt buộc có actor khác người nhận; SYSTEM bắt buộc NULL |
| `uq_active_researcher_grant` | Đổi thành `uq_unrevoked_user_role` | Một grant chưa thu hồi mỗi user/role, áp dụng cả ADMIN |
| `local_credentials` | Bảng mới, `user_id` PK/FK | Hash mật khẩu, mốc đổi mật khẩu, cờ bắt buộc đổi và timestamps |
| `user_sessions.auth_method` | NOT NULL, không default | Caller phải chỉ rõ LOCAL hay OIDC |
| `user_sessions.identity_id` | Nullable theo CHECK phương thức | LOCAL phải NULL; OIDC phải có identity đúng user |
| `user_sessions.user_id` | Thêm FK trực tiếp tới users | FK ghép OIDC không kiểm tra tuple khi identity NULL, nên cần FK này cho LOCAL |
| `effective_user_access` | Thêm `is_admin` | Cả hai quyền đều false khi inactive; chỉ tính grant đã tới ngày hiệu lực |
| Helper `is_admin(actor)` | Thêm | Dành cho policy quản trị; không được thêm bypass vào các helper owner/group/file |
| Trigger credentials | Stamp khi đổi hash + revoke session | Đổi/reset hash thu hồi mọi session chưa revoke của user, gồm LOCAL và OIDC |

Trong v4.1 không thêm bảng invitation/password-reset hoặc đăng ký công khai; những thay đổi v4.2 được mô tả dưới đây.

## Policy đã chốt và thay đổi v4.2

Giữ STAFF vì đây là loại tài khoản nhân viên, không phải role. STAFF active không có grant chỉ là guest; STAFF có ADMIN quản trị tài khoản, STAFF có RESEARCHER tham gia nghiên cứu, có thể được cấp cả hai. Không đổi nhân viên IT thành FACULTY để giải quyết quyền đăng nhập.

| Thao tác | Người được phép / quy tắc đã chốt |
|---|---|
| Tạo group | Mọi researcher active, gồm sinh viên/nhân viên đã được cấp quyền. Backend ghi chính actor thành hàng `group_members` với `role='GROUP_LEADER'`; SQL kiểm tra leader là researcher active. Không yêu cầu thành viên tối thiểu |
| Cấp tài khoản | ADMIN dựa trên thông tin đã xác minh; user không tự chọn FACULTY/ADMIN |
| Sửa email, user_type, đơn vị | ADMIN kiểm tra căn cứ và ghi người/lý do ở log quản trị của backend. Đổi sang FACULTY tự phát sinh baseline researcher nên không dùng thay thao tác grant |
| Cấp/thu hồi RESEARCHER và ADMIN | ADMIN có thể cấp cho người khác, giữ lịch sử MANUAL; không tự cấp role; SYSTEM chỉ command server tin cậy |
| Khóa/mở tài khoản, revoke session, reset mật khẩu | ADMIN xác minh yêu cầu. Khóa tài khoản tự revoke session bằng trigger; mở lại không hồi sinh session cũ. Reset không cho đọc mật khẩu gốc |
| Bàn giao owner/Leader | ADMIN thực hiện theo đồng ý của người đang phụ trách hoặc xác nhận có thẩm quyền khi họ không còn phụ trách; người nhận phải là researcher active. Không tự chuyển tài nguyên về admin thực hiện |
| Xem application/private, sửa/phát hành bài, duyệt bài cho group | ADMIN không có quyền vượt policy tài nguyên. Application vẫn chỉ người gửi/người quản lý opportunity; bài/file/group vẫn kiểm tra owner/visibility/Leader |
| Duyệt taxonomy | Không có; Other tạo LOCAL hoạt động ngay. ADMIN không thêm một bước duyệt taxonomy |

Khi tài khoản inactive: giữ công trình đã chia sẻ, phiên bản, claim, group và các liên kết; không tự archive bài, tự xóa hay tự chuyển owner/Leader. Người khác vẫn đọc nội dung SHARED theo visibility. Người inactive không tiếp tục quản lý. Backend bàn giao có kiểm soát nếu cần tiếp tục vận hành tài nguyên.

MVP chỉ mở thao tác researcher chủ động thêm công trình mình có quyền quản lý, owner lấy từ actor xác thực. Tự động nhập hàng loạt công trình chưa có owner thuộc phase sau; giữ khả năng owner NULL cho thiết kế tương lai nhưng không cho SHARED. Claim tác giả không tự giao ownership.

### DOI trùng và công trình chưa có DOI

SQL chuyển các chữ cái ASCII trong DOI về chữ thường, bỏ khoảng trắng đầu cuối và bỏ tiền tố `doi:` nếu có. Với URL trên `doi.org` hoặc `dx.doi.org`, SQL lấy phần path, bỏ query và fragment, rồi giải mã percent-encoding một lần. DOI nhập dưới dạng mã giữ các ký tự bên trong, kể cả dấu phần trăm. Chuỗi chỉ chứa khoảng trắng thành NULL. Unique constraint áp dụng cho cả INSERT và UPDATE. Backend dùng cùng quy tắc trước khi tính fingerprint và ghi dữ liệu, nên `10.1000/res#test` và `https://doi.org/10.1000/res%23test` đối chiếu cùng một DOI. Khi tạo Article với DOI trùng, API trả `409` cùng mã `output_doi_conflict`. OpenAlex có thể dùng lại công trình trong luồng claim riêng. Quyền sở hữu thay đổi qua các thao tác có thẩm quyền dành cho công trình đó. [DOI Foundation](https://www.doi.org/the-identifier/resources/factsheets/doi-resolution-documentation/#encoding)

Không có DOI thì chỉ cảnh báo nghi trùng theo dữ liệu có sẵn; MVP không tự merge theo tên gần giống. Chuẩn hóa DOI không xác minh bài có tồn tại, không tải metadata hoặc gọi dịch vụ ngoài.

### Bàn giao và lịch sử

Bảng mới `resource_handovers` lưu một lần chuyển **owner của công trình hoặc Leader group**, với đúng một `output_id`/`group_id`; FK rõ ràng, không dùng ID đích đa hình không có FK. Ghi `previous_user_id`, `new_user_id`, `performed_by`, `performed_at`, `reason`, `basis` và `authorization_reference`.

- `HOLDER_CONSENT`: đồng ý đã xác minh của người đang phụ trách active.
- `INSTITUTIONAL_AUTHORIZATION`: xác nhận có thẩm quyền; bắt buộc dùng khi người cũ inactive. Backend xác minh căn cứ, không tin chuỗi reference do client tự gửi.
- INSERT vào bảng là thao tác bàn giao nguyên tử: `BEFORE INSERT` chỉ chuẩn hóa căn cứ/lý do và ghi thời gian DB. Row-level `AFTER INSERT` khóa hàng công trình/group bằng `FOR NO KEY UPDATE`, đối chiếu người cũ, kiểm tra actor khai báo là ADMIN active và người nhận researcher active, rồi cập nhật người phụ trách. Khóa này tuần tự hóa việc đổi người mà không xung đột với khóa `KEY SHARE` do FK của lịch sử lấy trên tài nguyên. Lỗi ở bất kỳ bước nào rollback cả việc đổi người và lịch sử.
- `ON CONFLICT(id) DO NOTHING` bỏ qua dòng lịch sử thì không chạy phần đổi owner/Leader. Đây chỉ là no-op an toàn ở DB, không phải xác nhận yêu cầu mới đã thành công: nếu API hỗ trợ retry theo ID, phải đối chiếu payload với log cũ và trả conflict khi cùng ID nhưng khác nội dung. Không dùng `DO UPDATE` để ghi đè lịch sử.
- UPDATE/DELETE lịch sử bị từ chối. Hai request có cùng người cũ: chỉ request đầu có thể thành công; request sau nhận lỗi người phụ trách đã đổi. Không tự retry bằng cách âm thầm thay người cũ.
- Chỉ đổi người phụ trách. Giữ nguyên revision, visibility, các link group, tác giả và claim. Với group, người nhận được nâng lên `GROUP_LEADER` và các Leader cũ bị hạ xuống `MEMBER`; bàn giao không thêm người cũ vào membership và không thêm recipient vào project. Người mới quản lý theo vai trò vừa nhận; admin thực hiện không nhận quyền tài nguyên/private.
- Backend bắt buộc đi qua thao tác này khi thay một owner/Leader đã có; không UPDATE trực tiếp `owner_id` hay role Leader trong `group_members` rồi ghi log rời rạc. SQL caller có quyền ghi trực tiếp vẫn có thể bypass luồng này: runtime DB roles/endpoint authorization chưa được triển khai. Không có trigger tự tạo log cho mọi UPDATE thủ công, cũng không phải audit tổng quát cho mọi thay đổi tài khoản.

```sql
-- Các tham số do backend xác thực/kiểm tra; không nhận actor hay căn cứ tùy ý.
INSERT INTO resource_handovers(output_id, previous_user_id, new_user_id,
  performed_by, basis, authorization_reference, reason)
VALUES (:output_id, :expected_owner, :recipient_id, :admin_id,
  'HOLDER_CONSENT', :verified_consent_reference, :reason);
-- Bàn giao group: dùng group_id thay output_id, người cũ là một Leader hiện tại.
-- Bàn giao nâng người mới lên GROUP_LEADER và hạ các Leader cũ xuống MEMBER.
```

### Không làm mất admin active cuối cùng

Backend phải bảo vệ cả thu hồi ADMIN, khóa/xóa tài khoản admin và những thao tác khác làm mất quyền admin hiệu lực. Một grant tương lai hoặc grant trên tài khoản inactive không được tính là admin thay thế. Admin cuối cùng phải bổ nhiệm admin active khác trước.

SQL cung cấp `assert_admin_removal_allowed(target_user)` lấy transaction advisory lock `(1920233327,1)` và kiểm tra còn admin active khác. Backend gọi **trước mutation trong cùng transaction READ COMMITTED**; mọi thao tác cấp/thu hồi ADMIN, đổi trạng thái tài khoản có ADMIN đều dùng cùng mutex, xác thực operator và kiểm tra lại quyền sau khi lấy khóa. Nếu dùng isolation cao hơn, cần xử lý retry phù hợp. Lời gọi helper tách khỏi transaction hoặc chỉ COUNT rồi UPDATE không bảo vệ được race.

```sql
BEGIN;
SELECT assert_admin_removal_allowed(:target_user);
-- Backend rechecks authenticated ADMIN permission while holding the mutex.
UPDATE user_role_assignments SET revoked_by=:admin_id, revoked_at=clock_timestamp()
WHERE user_id=:target_user AND role='ADMIN' AND revoked_at IS NULL;
COMMIT;
```

Đây là helper và hợp đồng transaction đã kiểm thử, **chưa phải API quản trị hoặc trigger tự chặn mọi raw SQL**. Bootstrap admin đầu tiên vẫn là command server tin cậy, không có endpoint công khai. Bảng grant giữ lịch sử cấp/thu hồi; các chỉnh sửa tài khoản/đơn vị và chứng cứ quản trị khác cần log backend khi triển khai, không được coi `resource_handovers` là sổ audit cho các thao tác đó.

## Mô hình chính và các quyết định

```mermaid
flowchart LR
    U[User + quyền researcher] --> O[research_outputs: danh tính và owner]
    O --> R[output_revisions: bản nháp / bản đã phát hành]
    O --> P[current_release_id: bản cá nhân đang hiển thị]
    O --> G[group_output_links: mỗi group một liên kết]
    G --> A[accepted_revision_id: bản group đã chấp nhận]
    F[research_fields] --> S[research_subfields] --> T[research_topics]
    R --> OT[output_topics] --> T
    U --> I[research_interests] --> T
```

- Giáo viên active mặc định là researcher, không cần grant SYSTEM và không mặc định ADMIN. Sinh viên/nhân viên active mặc định là guest đã xác thực; grant RESEARCHER có hiệu lực cho họ cùng tính năng researcher như giáo viên. Thu hồi grant RESEARCHER bổ sung của giáo viên không loại bỏ quyền mặc định từ FACULTY.
- ADMIN phục vụ quản lý tài khoản/cấp và thu hồi role theo policy backend, không tự có RESEARCHER. Một người có thể có cả hai. ADMIN không tự là owner/Leader và không được bỏ qua visibility PRIVATE.
- Guest chỉ tìm kiếm/xem nội dung được phép; không follow, bật digest, tạo topic, đăng bài/cơ hội hoặc apply. Membership/profile không cấp researcher. Leader cũng không mặc nhiên có quyền cấp researcher cho người khác.
- MVP dùng **một owner quản lý mỗi công trình**, ở `research_outputs.owner_id`. `created_by` ghi nguồn tạo; `output_authors`/`publication_claims` ghi tác giả. Ba ý nghĩa này độc lập. Đồng tác giả không tự có quyền chỉnh sửa. Nếu sau này cần nhiều người cùng biên tập mới bổ sung ACL, hiện chưa thêm bảng này.
- Leader của group là một hàng `group_members` với `role='GROUP_LEADER'`; không còn cột riêng nào chỉ định Leader được chọn. Một group được phép có nhiều Leader, mọi Leader đều có cùng quyền. Leader xuất hiện trên roster thành viên. Backend không cho xoá hạ cấp Leader cuối cùng của một group đang hoạt động.
- `group_directions` là hướng hoạt động có tiêu đề/mô tả riêng của nhóm, có thể gắn Topic; không đồng nhất direction với taxonomy.
- Không có Area Owner, hàng chờ duyệt taxonomy, hoặc duyệt bài toàn trường.
- Các module project/circle/research record/graph được giữ cho phase sau; không thêm chat, message hoặc vector storage.

## Đối chiếu schema cũ → mới

| Trước v4 | Sau v4 | Tác động |
|---|---|---|
| `major_research_areas` | `research_fields` | OpenAlex Field, không phải Domain |
| `research_areas` | `research_subfields` | OpenAlex Subfield |
| `research_areas.major_area_id` | `research_subfields.field_id` | FK Subfield → Field |
| `research_topics.area_id` | `research_topics.subfield_id` | FK Topic → Subfield |
| `code` ở hai cấp cha | `internal_code` | Mã nội bộ tùy chọn, khác ID nguồn |
| `name_en` ở hai cấp cha | `name` | Nhãn chính; giữ `name_vi` tùy chọn |
| Metadata nguồn thiếu ở Field/Subfield | `source`, `external_id`, `source_updated_at`, `last_synced_at` ở cả ba cấp | Nhận diện nhập liệu bằng `(source, external_id)` |
| `taxonomy_source = LOCAL/SCOPUS/OPENALEX` | `LOCAL/OPENALEX` | Hai nguồn hỗ trợ trong thiết kế hiện tại; thêm enum khi thực sự tích hợp nguồn khác |
| Unique tên Topic toàn bộ nguồn | Partial unique `(subfield_id, lower(name)) WHERE source='LOCAL'` | Chống trùng LOCAL; không merge hai ID nguồn hoặc LOCAL/imported chỉ vì trùng nhãn |
| Chưa có OIDC/session | `oidc_identities`, `oidc_login_attempts`, `user_sessions` | Danh tính SSO, giao dịch đăng nhập ngắn hạn và session ứng dụng |
| Metadata bài đặt tại `research_outputs` | Metadata chuyển vào `output_revisions` | Tách bản đang sửa khỏi bản đã đăng |
| Chưa có chủ thể quản lý riêng | `research_outputs.owner_id` | Owner + quyền researcher mới quản lý được bài |
| `research_outputs.publication_status` | `output_revisions.publication_status` | Trạng thái xuất bản học thuật của từng phiên bản |
| Chưa có trạng thái chia sẻ độc lập | `research_outputs.sharing_status` | DRAFT / SHARED / ARCHIVED, khác UNPUBLISHED / PUBLISHED trên tạp chí |
| Submission gắn group là cửa đăng bài | `output_revisions` + `current_release_id` | Phát hành cá nhân không cần group |
| `output_submissions` / `submission_status` | `group_output_links` / `group_output_status` | Chỉ xác nhận xuất hiện trên trang group; không chỉ đổi `group_id` thành nullable |
| Snapshot JSON submission | Metadata revision + `authors_snapshot`, `output_topics`, `output_revision_files` | Bản đã phát hành bất biến; topic/file phải thuộc đúng công trình |
| `output_topics(output_id, topic_id)` | `(revision_id, topic_id)` + `output_id` và composite FK | Topic nháp không lọt vào tìm kiếm bản đang chia sẻ |
| File chỉ gắn công trình | Thêm `output_revision_files` và scope file | Một file bất biến có thể dùng trong nhiều revision; tải file kiểm tra cả hai scope |
| `approved_output_releases` | `released_output_versions`, `group_output_releases` | Discovery cá nhân không còn JOIN bắt buộc group approval |
| `research_opportunities.type` / `opportunity_type` | `opportunity_kind` | 4 mục đích cơ hội, độc lập đối tượng |
| Chưa tách đối tượng | `target_audience` | FACULTY / STUDENT / ANY_RESEARCHER; chỉ lọc/matching |
| Opportunity `expected_role` enum | `varchar(255)` nullable | Tự nhập, chuẩn hóa khoảng trắng; không cấp quyền |
| `project_members.role` | Giữ `expected_role_type` | Không thay role của project thành text tự do |
| Cột Lead trên `research_groups` và `research_projects` | Bỏ hẳn; Leadership nằm trong bảng membership (`group_members.role='GROUP_LEADER'`, `project_members.membership_role='PROJECT_LEADER'`) | Một hàng duy nhất cho cả quyền và vai trò; group cho phép nhiều Leader cùng quyền; project có thêm `membership_role` tách khỏi `role` (vai trò đóng góp). Bảo đảm "luôn có Leader" do ứng dụng thực thi: Leader cuối cùng không bị xoá hay hạ cấp |
| `expiration_date` | `application_deadline timestamptz` | Mốc nhận đơn chính xác, khác hạn phản hồi |
| Unique application cả lịch sử | Partial unique khi `status <> 'WITHDRAWN'` | Rút rồi nộp lại tạo hàng mới; đã phản hồi vẫn chặn nộp lại |
| `email_digest_queue` | `digest_deliveries` | Ledger theo user/kỳ tuần, có retry/lease/kết quả |
| Payload email tổng hợp khó truy vết | `research_updates`, `digest_items` | Sự kiện có ý nghĩa + nội dung/nguồn khớp, chống trùng công trình |
| `digest_frequency` / preference frequency | Bỏ, MVP cố định hàng tuần | Không còn lựa chọn ngày/tháng |
| Seminar chưa có mốc đăng | `research_seminars.published_at` | Phân biệt tạo nháp với đăng seminar |

Các FK, index, TableGroup và test đã dùng tên mới. `output_external_ids.source` vẫn có thể ghi nguồn metadata bài như SCOPUS/OPENALEX; đây không phải enum nguồn taxonomy.

## Flow đăng bài và liên kết group

### Trạng thái và phiên bản

`research_outputs` là một công trình duy nhất. `sharing_status` thể hiện việc chia sẻ trong trường:

| Trạng thái | Ý nghĩa |
|---|---|
| DRAFT | Chưa chia sẻ; chưa xuất hiện trong Discovery |
| SHARED | Có `current_release_id`, owner và `first_shared_at`; hiển thị theo visibility |
| ARCHIVED | Gỡ khỏi Discovery và mọi trang group, vẫn giữ dữ liệu và lịch sử phiên bản |

`output_revisions.released_at IS NULL` là bản sửa được. Khi owner phát hành, backend kiểm tra quyền, snapshot danh sách tác giả, hoàn thiện topic/file, rồi đặt `released_at/released_by` và đổi `current_release_id` **trong cùng transaction**. DB khóa metadata, topic và file associations của revision đã phát hành. Unique partial cho phép tối đa một bản nháp đang sửa trên mỗi công trình.

Khi sửa bài đã đăng, tạo revision mới bằng cách sao chép nội dung cần sửa và các liên kết topic/file. Giữ `sharing_status=SHARED` và con trỏ hiện tại. Sau phát hành mới, con trỏ cá nhân đổi; con trỏ của từng group vẫn giữ nguyên. `output_authors` dùng cho mapping/claim hiện tại; trang bài đã phát hành đọc `authors_snapshot`, không đọc danh sách mutable để hiển thị tác giả của phiên bản cũ.

`publication_status=UNPUBLISHED/PUBLISHED` trong revision nói về tạp chí/hội nghị; một preprint UNPUBLISHED vẫn có thể SHARED nội bộ. DOI là danh tính công trình dùng chung. Sửa DOI, owner và mapping nguồn là thao tác metadata có kiểm soát ở backend, không phải sửa nội dung revision.

### A. Researcher không thuộc group

1. A tạo `research_outputs(owner_id=A, sharing_status=DRAFT)` và revision 1; không cần group.
2. A thêm topic có sẵn hoặc tạo LOCAL qua Other, upload file và chọn visibility.
3. A bấm đăng: backend xác thực A là owner + researcher, phát hành revision 1 và đặt `current_release_id`.
4. Bài có thể xuất hiện trong Discovery nội bộ ngay nếu visibility cho phép. Không tạo `group_output_links`.

### B. Thành viên đề nghị đưa bài vào group

1. Thành viên có quyền researcher chọn một revision **đã phát hành** của bài đang SHARED và mình được xem.
2. Tạo/cập nhật `group_output_links(output_id, group_id)` với `requested_revision_id`, `requested_by`, `status=PENDING`. Bản thiết kế cho phép thành viên đề nghị một bài được xem, dù không phải owner; đề nghị không cấp quyền sửa bài.
3. Leader chấp nhận: ghi `accepted_revision_id=requested_revision_id`, người/thời điểm chấp nhận và `status=ACCEPTED`.
4. Nếu yêu cầu cập nhật sang revision mới còn PENDING hoặc bị REJECTED, giữ pin đã chấp nhận trước đó. Vì thế truy vấn trang group xét **accepted_revision_id khác NULL**, không chỉ `status=ACCEPTED`.

### C. Leader của group một người

Leader đăng bài cá nhân như A. Nếu đó là bài mình quản lý, Leader có thể tạo liên kết ACCEPTED trực tiếp với chính group mình dẫn dắt. Không phải gửi đơn rồi tự duyệt, không cần thêm thành viên giả.

### D. Một bài trong hai group

Một hàng `research_outputs`, nhiều hàng `group_output_links`, khóa chính `(output_id, group_id)`. Group G1 có thể giữ revision 1, G2 giữ revision 2. Từ chối cập nhật ở G1 không làm G2 đổi phiên bản. Gỡ khỏi G1 đặt REMOVED và xóa pin được chấp nhận của **liên kết G1**, không DELETE công trình hoặc liên kết G2.

Đây là mô hình lưu **trạng thái hiện tại** của yêu cầu mỗi group, không phải sổ mọi lần quyết định. Giữ danh tính revision và sự kiện chấp nhận trong `research_updates`; chưa thêm bảng lịch sử toàn bộ review/rejection. Các thao tác đổi trạng thái phải dùng điều kiện so sánh revision/status hiện tại để tránh thao tác từ màn hình cũ ghi đè quyết định mới.

### Visibility và Discovery

Scope hiện tại của công trình áp dụng cho mọi revision, kể cả revision group đang giữ. `RESEARCH_GROUP` dùng `access_group_id` rõ ràng; link sang group khác không cấp quyền xem. `PRIVATE` chỉ owner được xem. Group Leader không tự xem được file riêng của owner. Archive công trình ẩn ở mọi group nhưng giữ các pin, nên khôi phục SHARED sẽ làm các pin hợp lệ hiển thị lại theo visibility.

Các view nền **không tự lọc theo người đang đăng nhập**. Backend dùng actor lấy từ session đã xác thực với các hàm sau; không nhận actor tùy ý từ request:

```sql
-- Bài cá nhân đã đăng, lọc quyền xem; không phụ thuộc group approval.
SELECT * FROM visible_output_releases(:actor_id);

-- Lọc taxonomy CHỈ trên revision đang hiển thị.
SELECT r.* FROM visible_output_releases(:actor_id) r
WHERE EXISTS (SELECT 1 FROM output_topics ot
              WHERE ot.revision_id=r.revision_id AND ot.topic_id=:topic_id);

-- Trang group đọc revision đã chấp nhận, vẫn kiểm tra visibility bài.
SELECT * FROM visible_group_output_releases(:actor_id, :group_id);

-- Chỉ tạo signed URL ngắn hạn khi kết quả true.
SELECT can_view_output_file(:actor_id, :file_id);
```

File cần thuộc revision cá nhân đang hiển thị hoặc một pin group đang hoạt động, trừ owner xem file nháp của mình; đồng thời phải được phép ở cả scope công trình và scope file, `is_available=true`. Storage phải giữ private, không dùng URL công khai bỏ qua kiểm tra. File không được thay payload/storage_key tại chỗ; upload file mới cho revision mới.

## Taxonomy và interest

Chọn ba cấp cuối trong [taxonomy OpenAlex](https://help.openalex.org/data/topics/): **Field → Subfield → Topic**. Không đưa Domain vào cây chính.

Mỗi cấp có UUID nội bộ, `source`, `external_id`, `source_updated_at`, `last_synced_at`. `source_updated_at` để NULL khi nguồn không cung cấp timestamp tin cậy. `internal_code` ở hai cấp cha là mã FPTU tùy chọn, không dùng làm ID OpenAlex. Quy ước worker: lưu external_id dạng canonical URL OpenAlex đầy đủ; không trộn URL và ID rút gọn của cùng đối tượng.

Flow đồng bộ thiết kế:

1. Upsert Field theo `(source, external_id)`, lấy UUID nội bộ.
2. Upsert Subfield bằng ID nguồn, resolve `field_id` từ ID Field do nguồn trả về.
3. Upsert Topic bằng ID nguồn, resolve `subfield_id` tương tự.
4. Cập nhật tên/metadata/timestamp trên hàng đó; không lookup tên để chọn hàng update. Lặp lại không tạo thêm node.
5. Nguồn mất một node thì đánh dấu inactive theo chính sách sync, không hard-delete. FK RESTRICT ngăn xóa node đang được tham chiếu. Không cascade xóa cây.
6. Mọi câu lệnh đồng bộ giới hạn `source='OPENALEX'`. Không UPDATE/DELETE LOCAL, không tự merge theo tên. Trigger bảo vệ không đổi source/external_id của đối tượng đã tồn tại; quyền database cho worker cần giới hạn khi triển khai, không dùng tài khoản owner schema.

Ví dụ upsert Topic, sau khi worker resolve đúng parent:

```sql
INSERT INTO research_topics(subfield_id,name,source,external_id,last_synced_at,source_updated_at)
VALUES (:subfield_uuid,:name,'OPENALEX',:openalex_url,clock_timestamp(),:upstream_updated_at)
ON CONFLICT(source,external_id) DO UPDATE
SET subfield_id=EXCLUDED.subfield_id, name=EXCLUDED.name,
    last_synced_at=EXCLUDED.last_synced_at, source_updated_at=EXCLUDED.source_updated_at;
```

Other: researcher chọn Subfield, nhập tên; tạo Topic LOCAL với `created_by`, không có external_id. Trigger chuẩn hóa khoảng trắng, từ chối tên rỗng và creator không có researcher, cho hoạt động ngay. Partial unique chống trùng LOCAL không phân biệt hoa/thường trong cùng Subfield. Hai researcher tạo cùng tên đồng thời: một insert thành công, insert kia nhận unique violation; API trả topic đã có để người dùng chọn.

LOCAL và imported cùng tên được giữ riêng. Hai imported có ID khác nhau nhưng cùng tên cũng được giữ riêng. UI hiển thị nguồn/parent để phân biệt và có thể gợi ý dùng topic sẵn có, không merge tự động. Đây là cách tránh việc sync đổi tên vô tình bị chặn hoặc ghi đè LOCAL. Chuẩn hóa Unicode NFC và gợi ý gần giống thuộc backend; DB hiện chuẩn hóa whitespace + lower, không bỏ dấu để nhập nhằng các tên khác nhau.

`output_topics` mô tả nội dung revision, còn `research_interests` mô tả người dùng:

| Tình huống | source_type | status |
|---|---|---|
| Người dùng tự chọn bất kỳ Topic, kể cả từ OpenAlex | DECLARED | ACTIVE |
| Hệ thống suy luận từ công trình | INFERRED | SUGGESTED |
| Người dùng chấp nhận suy luận | Giữ INFERRED | ACTIVE |
| Người dùng từ chối | Giữ nguồn suy luận | REJECTED |

Không xóa negative feedback để tránh suy luận lại liên tục. Onboarding researcher không có publication vẫn hoàn tất sau khi xác nhận không có bài phù hợp và chọn ít nhất một interest ACTIVE. Guest chỉ xem; backend không ép guest thực hiện bước ghi interest dành cho researcher.

**Chưa có worker OpenAlex hoặc suy luận interest trong thay đổi này.** Schema và test dùng dữ liệu giả, không gọi API OpenAlex.

## Đăng nhập LOCAL cho MVP, OIDC cho tương lai

Các bảng phục vụ các vòng đời khác nhau:

| Bảng | Nội dung | Khóa/ràng buộc chính |
|---|---|---|
| `users` | Tài khoản được cấp sẵn/mời, email chuẩn hóa và loại tài khoản | UUID nội bộ; email unique; fptu_guid nullable + unique |
| `local_credentials` | Hash mật khẩu, yêu cầu đổi mật khẩu ban đầu/reset | `user_id` PK/FK, không lặp email/username |
| `oidc_identities` | Mapping tài khoản FPTU tới OIDC issuer/subject | Unique `(issuer,subject)`; không dùng email để định danh SSO |
| `oidc_login_attempts` | Lần bắt đầu login, sống ngắn | Hash state/nonce/browser binding; verifier PKCE mã hóa; hạn dùng và mốc consumed |
| `user_sessions` | Phiên ứng dụng cho cả LOCAL và OIDC | FK user trực tiếp, composite FK identity/user; CHECK auth_method; hash token unique; hạn tuyệt đối/idle và thu hồi |

### Cấp tài khoản và đăng nhập LOCAL

1. Người có thẩm quyền tạo `users` theo danh sách/mời đã xác minh; server kiểm soát `user_type`. Người dùng không tự chọn FACULTY/ADMIN. Chưa biết `fptu_guid` thì để NULL, không bịa mã. Email được SQL chuẩn hóa lowercase/trim; backend áp dụng cùng chuẩn hóa khi lookup và kiểm tra định dạng email.
2. Backend tạo mật khẩu tạm ngẫu nhiên, dùng thư viện hash mật khẩu một chiều có salt và chi phí phù hợp, chỉ ghi **password_hash** vào `local_credentials`. Không ghi mật khẩu gốc, mật khẩu mã hóa có thể giải mã, log hoặc response tùy ý. Schema không thể chứng minh một chuỗi là hash an toàn: việc hash/verify thuộc thư viện backend.
3. `must_change_password=true` mặc định. Quy trình cấp/mời gửi thông tin ban đầu qua kênh được kiểm soát; chưa triển khai seed, invitation delivery hoặc bảng token reset trong phạm vi này.
4. Khi nhập email/mật khẩu, backend bắt đầu transaction READ COMMITTED, khóa `users` trước rồi `local_credentials` theo hợp đồng bên dưới, kiểm tra active và verify hash vừa đọc. Sai tài khoản/mật khẩu không tạo session. Cần rate limit, phản hồi lỗi thống nhất và bảo vệ bí mật ở backend.
5. Xác thực thành công mới tạo `user_sessions(auth_method='LOCAL', identity_id=NULL)` và cookie opaque. Không tạo một OIDC identity giả. Chỉ lưu hash token trong DB; TTL tuyệt đối/idle do server thiết lập.
6. Với LOCAL có `must_change_password=true`, session chỉ được vào flow đổi mật khẩu/đăng xuất cần thiết; middleware chặn các API nghiệp vụ và quản trị cho đến khi đổi xong. View `active_user_sessions` chỉ kiểm tra hiệu lực session/tài khoản, **không thay middleware bắt buộc đổi mật khẩu**.
7. Mỗi request lấy actor từ session hợp lệ rồi đọc quyền hiện tại. Không cache role trong session, không suy ra quyền từ đuôi email.

### Đổi, reset mật khẩu và logout

- Đổi tự phục vụ: backend xác minh mật khẩu hiện tại hoặc tái xác thực theo policy, kiểm tra mật khẩu mới, ghi hash mới và `must_change_password=false` trong transaction. Trigger ghi `password_changed_at`, cập nhật timestamp và revoke mọi session chưa thu hồi của user, kể cả session đang thực hiện và session OIDC nếu có. Sau commit yêu cầu đăng nhập lại.
- Reset có thẩm quyền: admin/procedure server kiểm tra policy, tạo hash mới và đặt `must_change_password=true`; cùng trigger thu hồi session cũ. ADMIN được khởi động quy trình reset theo policy nhưng không được đọc mật khẩu gốc (DB không lưu nó). Chưa có endpoint reset thực tế.
- Logout: cập nhật `revoked_at` và lý do trên session hiện tại, xóa cookie; logout tất cả cập nhật mọi session của user. Đổi mật khẩu không thể chỉ xóa cookie trên một thiết bị.
- Inactive: view session và hai helper role không cho sử dụng sau khi deactivation commit dù session chưa tới hạn. Trigger revoke session trong cùng transaction khi `is_active` đổi true → false, giữ lý do ACCOUNT_DEACTIVATED. `BEFORE INSERT` trên session lấy khóa `users FOR SHARE`, đọc lại active sau khi chờ và từ chối user inactive cho cả LOCAL/OIDC. Với READ COMMITTED: nếu login insert trước thì deactivation chờ rồi revoke phiên đó; nếu deactivation trước thì insert chờ rồi bị từ chối. Mở lại tài khoản không hồi sinh phiên cũ.
- Tránh race login/reset: backend lấy khóa theo thứ tự **users → local_credentials → user_sessions**, giữ đến commit. Đọc và verify hash sau khi lấy khóa credentials; đổi/reset mật khẩu cũng tuân thủ thứ tự này. Không verify bên ngoài transaction rồi insert session bằng kết quả cũ. Session guard không tự chứng minh mật khẩu đúng hoặc hash chưa đổi.
- Hash rehash cũng kích hoạt revoke vì DB nhận diện bằng thay đổi hash. Nếu sau này muốn tối ưu policy rehash thì cần thiết kế rõ; hiện ưu tiên hành vi nhất quán.

### Hợp đồng transaction cho login và quản trị tài khoản

Các flow này dùng **READ COMMITTED**; chưa bảo đảm hành vi tương đương nếu đổi sang REPEATABLE READ chỉ bằng cách retry. Các thao tác quản trị ảnh hưởng ADMIN lấy mutex admin trước, sau đó mới khóa user. Khi khóa nhiều user, dùng thứ tự UUID nhất quán. LOCAL login/đổi/reset mật khẩu dùng cùng thứ tự khóa dưới đây:

```sql
BEGIN ISOLATION LEVEL READ COMMITTED;
SELECT id, is_active FROM users WHERE id=:user_id FOR UPDATE;
-- Backend từ chối nếu không có user hoặc inactive.
SELECT password_hash, must_change_password FROM local_credentials
WHERE user_id=:user_id FOR UPDATE;
-- Backend verify hash vừa đọc; thất bại thì ROLLBACK, không tạo session.
-- Thành công: INSERT user_sessions với hash token và TTL do server tạo.
COMMIT;
```

OIDC xác minh token/state/identity trước theo flow SSO, rồi trong transaction khóa user, kiểm tra active, consume attempt và tạo session; không cần tạo/khóa credentials giả. Đổi/reset mật khẩu khóa user trước credentials và UPDATE hash; deactivation khóa user qua UPDATE và revoke sessions. Guard session `FOR SHARE` là lớp bảo vệ cuối cho INSERT, không thay các bước verify, authorization hoặc thứ tự khóa của backend. Chưa triển khai API login/reset/OIDC thực tế.

### Index phục vụ session và bàn giao

| Index PostgreSQL | Mục đích |
|---|---|
| `idx_unrevoked_sessions_user (user_id) WHERE revoked_at IS NULL` | Tìm các phiên cần revoke mà không quét toàn bộ lịch sử của user; giữ index `(user_id, expires_at)` cho tra cứu theo hạn |
| `idx_handover_output_history (output_id, performed_at) WHERE output_id IS NOT NULL` | Lịch sử công trình, không chứa các dòng bàn giao group |
| `idx_handover_group_history (group_id, performed_at) WHERE group_id IS NOT NULL` | Lịch sử group, không chứa các dòng bàn giao công trình |

Hai index lịch sử partial thay hai index toàn bảng tương ứng, không tạo thêm bản sao. Định nghĩa thực nằm trong `ResearchOS.sql`. Đây là lựa chọn theo điều kiện truy vấn, chưa phải kết quả benchmark tải. Khi có dữ liệu đại diện, dùng `EXPLAIN (ANALYZE, BUFFERS)` để đánh giá; không thêm index hàng loạt chỉ vì có FK.

### ADMIN và grant MANUAL/SYSTEM

`effective_user_access` cung cấp `is_researcher` và `is_admin` độc lập. Inactive làm cả hai false. Grant chỉ có hiệu lực khi `granted_at <= CURRENT_TIMESTAMP` và chưa revoked; revoke giữ hàng lịch sử. Một hàng grant ADMIN không được dùng thay `can_manage_output`, `can_manage_group` hoặc `can_view_output_file`.

MANUAL bắt buộc actor khác user nhận; backend lấy actor từ session ADMIN đủ quyền và kiểm tra policy cấp/thu hồi role (bao gồm ADMIN). CHECK chỉ xác nhận hình dạng dữ liệu, **không xác thực người kết nối SQL thực sự là admin**. Client không được điều khiển `granted_by`, `grant_source`, `granted_at` hoặc tự cấp role.

SYSTEM dành cho command/seed server tin cậy, ví dụ bootstrap admin đầu tiên: tạo user theo loại tài khoản thực tế, credentials tạm nếu đăng nhập LOCAL, rồi grant `role=ADMIN, grant_source=SYSTEM, granted_by=NULL`. Không có endpoint bootstrap công khai. Seed/command này chưa được triển khai. Không tạo SYSTEM RESEARCHER cho toàn bộ giáo viên vì FACULTY đã có baseline researcher.

Khi revoke, ghi người thực hiện và thời gian; hệ thống yêu cầu `revoked_by` khác NULL nếu đã revoke, kể cả grant ban đầu được SYSTEM cấp. ADMIN không tự được quyền researcher và STAFF không tự được ADMIN. Quyền cấp ADMIN và hợp đồng chống mất admin cuối cùng theo policy v4.2 phía trên; endpoint xác thực và quy trình reset vẫn cần backend triển khai.

### OIDC sau này dùng cùng tài khoản

Flow dự kiến dùng Authorization Code + PKCE S256 theo [OIDC Core](https://openid.net/specs/openid-connect-core-1_0.html) và [RFC 7636](https://www.rfc-editor.org/rfc/rfc7636):

1. Backend tạo state/nonce/verifier ngẫu nhiên, browser binding và giao dịch login ngắn hạn. Khóa mã hóa verifier nằm ngoài database; issuer/client ID/secret/redirect URI nằm trong cấu hình server tin cậy.
2. Callback xác minh browser binding và atomically consume giao dịch chưa hết hạn; trả 0 hàng nghĩa là hết hạn/đã dùng/sai binding. Consume trước bước exchange, lỗi exchange yêu cầu bắt đầu login lại.
3. Đổi authorization code tại token endpoint; kiểm tra issuer, chữ ký/JWKS, audience/azp khi áp dụng, expiry và nonce. Liên kết identity đã xác minh vào **users.id hiện có**, giữ chung hồ sơ/công trình với LOCAL. Không tự tạo user thứ hai chỉ vì bật SSO, không tự link theo email trùng; trường hợp chưa mapping phải qua quy trình xác minh/provisioning được phép.
4. Tạo `user_sessions(auth_method='OIDC', identity_id=...)`; identity phải thuộc đúng user qua composite FK. Tạo opaque cookie, chỉ lưu hash. Cookie HttpOnly/Secure/SameSite phù hợp callback; CSRF protection cho thao tác ghi. Không lưu raw authorization code, ID/access/refresh token trong schema này.
5. Mỗi request kiểm tra session còn hạn/không bị revoke, user active và quyền hiện tại từ `effective_user_access`. Grant/revoke có hiệu lực ngay, không cache role trong session. Logout revoke; rotation tạo session mới và revoke session cũ.

```sql
-- Sau khi kiểm tra callback/browser binding; tất cả tham số do backend quản lý.
UPDATE oidc_login_attempts SET consumed_at=clock_timestamp()
WHERE state_hash=:state_hash AND browser_binding_hash=:binding_hash
  AND consumed_at IS NULL AND expires_at>clock_timestamp()
RETURNING issuer,redirect_uri,pkce_verifier_ciphertext,encryption_key_id,nonce_hash;
```

`active_user_sessions` hỗ trợ truy vấn hiệu lực cho cả hai phương thức; backend tra theo hash cookie, không cung cấp nguyên view cho client. Có `idp_sid` để tích hợp logout của IdP sau này. TTL, IdP FPTU/client registration, claim mapping, token validation, cookie và cleanup attempts/sessions là cấu hình/logic triển khai. **Chưa có API login LOCAL, password hashing/verification thực tế, bootstrap admin hoặc tích hợp SSO thật.**

## Opportunity và application

- Tạo DRAFT, kể cả cá nhân không có group/project. DB không cho insert trực tiếp OPEN; publish bằng update sau kiểm tra dữ liệu, hạn nhận còn tương lai và chưa archive.
- **Opportunity là tin tuyển dụng công khai.** Mọi researcher đọc được mọi opportunity không phải DRAFT và chưa archive, kể cả opportunity của nhóm khác: nhóm đăng tin để *mời người ngoài vào nhóm*, nên phạm vi của bản ghi mô tả ai đăng chứ không thu hẹp ai được xem. Vì vậy dòng search index của `OPPORTUNITY` luôn là `FPTU_COMMUNITY` với `access_group_id IS NULL` (`sync_opportunity_search_index`), khớp với API.
- Cá nhân: creator quản lý. Có group: phải có quyền quản lý group. Có project: phải là Leader của project active, tức là có hàng `project_members` với `membership_role='PROJECT_LEADER'`; có cả hai thì kiểm tra cả hai và project phải thuộc đúng group. `creator_id` không vượt qua scope. MVP chưa có ủy quyền quản lý bổ sung.
- `opportunity_kind`: RESEARCH_COLLABORATION / PROJECT_FORMATION / DATA_METHOD_EXCHANGE / FUNDING_CALL. `target_audience` là bộ lọc/matching; không cấp quyền researcher và không chặn theo user_type thay cho quyền thật.
- `expected_role` tự nhập tối đa 255 ký tự, nullable; chuẩn hóa whitespace, chuỗi rỗng thành NULL. `required_expertise_tags` riêng biệt. Role project giữ enum cũ.
- Insert application khóa hàng opportunity `FOR SHARE`, kiểm tra OPEN, cutoff, archive và researcher. Khóa này phối hợp với thao tác đóng để không insert dựa vào trạng thái OPEN đã cũ.
- `applied_at` lấy thời gian DB; `response_due_at` chụp SLA theo **ngày lịch** tại Asia/Ho_Chi_Minh, gồm cuối tuần/ngày lễ. Sửa SLA sau này không thay deadline đơn cũ.
- Chỉ PENDING chuyển một lần sang WITHDRAWN / INVITED_TO_DISCUSS / DECLINED. Đã terminal không sửa lại hoặc xóa. Chỉ applicant được rút: backend bắt buộc actor trùng applicant trong WHERE.
- Rút rồi gửi lại tạo **ID mới**, timestamp/SLA/note mới, giữ hàng WITHDRAWN cũ. Partial unique `(opportunity_id,applicant_id) WHERE status<>'WITHDRAWN'` ngăn hai đơn chưa rút; INVITED_TO_DISCUSS/DECLINED vẫn chiếm khóa này.
- Đóng/hết hạn không auto-decline; người có quyền vẫn phản hồi đơn đang PENDING. INVITED_TO_DISCUSS không tự thêm membership. Archive giữ lịch sử.
- `visible_opportunity_applications(actor)` chỉ trả đơn của người gửi hoặc người có quyền xử lý đang là researcher. API không trả inbox/application từ bảng gốc cho người khác. Email phản hồi là thông báo giao dịch độc lập digest; chưa triển khai delivery của thông báo này.

```sql
-- Rút đúng lần nộp, chỉ chính applicant; actor do backend xác thực.
UPDATE opportunity_applications SET status='WITHDRAWN'
WHERE id=:application_id AND applicant_id=:actor_id AND status='PENDING'
RETURNING id;

-- Phản hồi đúng ID hiện tại, không update theo opportunity+applicant chung chung.
UPDATE opportunity_applications
SET status='INVITED_TO_DISCUSS',responded_by=:actor_id,response_note=:note
WHERE id=:application_id AND status='PENDING'
RETURNING id;
```

Hai thao tác đồng thời: row lock + điều kiện PENDING khiến chỉ một update thắng; bên còn lại nhận 0 hàng. API trả trạng thái mới cho client, không coi 0 hàng là thành công. Các kiểm tra quyền cần chạy trong transaction ghi; nếu thay owner/leader/grant đồng thời, backend khóa các hàng quyền liên quan theo thứ tự nhất quán hoặc dùng isolation/retry phù hợp.

## Follow, sự kiện và digest

`user_follows` giữ đích đa hình RESEARCHER/GROUP/TOPIC/PROJECT/OUTPUT. Không có FK tới từng đích: backend phải kiểm tra tồn tại, quyền xem, module đã mở và xử lý archive/xóa. Follow không cấp quyền xem.

`research_updates` lưu các hành động chia sẻ có ý nghĩa. Trigger ghi job, outbox và payload có FK trong `pending_research_updates` cùng transaction nghiệp vụ khi chia sẻ cá nhân lần đầu, đổi revision đã phát hành, chấp nhận pin group, mở opportunity lần đầu hoặc đăng seminar. Sau commit, worker chuyển payload sang ledger và giữ `occurred_at` gốc. Unique `event_key` chống trùng khi replay, mở lại cùng opportunity hoặc gỡ/rồi gắn lại cùng group+revision. Event project thuộc module project.

`digest_deliveries` có unique user/kỳ, trạng thái, attempts 0..5, next_attempt_at, locked_until và kết quả nhà cung cấp. `digest_items` unique `(delivery_id,subject_type,subject_id)` nên một bài khớp nhiều group/topic/researcher/follow chỉ có một item. Trigger suy ra subject từ event; worker hợp nhất `matched_reasons`, chọn event/phiên bản phù hợp và giữ `content_snapshot` cho truy vết. Chỉ một event đại diện/item, không lưu bảng riêng cho mọi event đã gộp.

Worker khi triển khai phải thực hiện:

1. Theo tuần lịch và timezone preference, dùng cửa sổ nửa mở `[period_start,period_end)`, dựa `occurred_at`, không dựa ngày tạo bài. Matching bằng **topic của revision đã phát hành**, group pin và các đối tượng theo dõi thực sự. Không tự đưa private/draft vào payload.
2. Lọc đúng quyền, active researcher, opt-in. Không có item phù hợp thì không tạo delivery. Dựng delivery/items trong transaction; unique window tránh job tạo trùng.
3. Claim job bằng `FOR UPDATE SKIP LOCKED` hoặc conditional update trên PENDING/FAILED đến hạn; tăng attempts, đặt lease tương lai. Không claim lease PROCESSING chưa hết hạn. DB không thay thế scheduler.
4. Ngay trước gửi, kiểm tra lại quyền tài khoản/opt-out/visibility và revision được phép xem, prune item không còn hợp lệ, làm mới snapshot nếu cần. Nếu rỗng thì CANCELLED, không gửi email rỗng. DB kiểm tra role, opt-in và item ở lúc PROCESSING. SENT ghi nhận thư đã được provider chấp nhận. Nội dung JSON và quyền nội dung từng item vẫn thuộc worker.
5. Dùng delivery UUID làm idempotency key nếu provider hỗ trợ. Khi chưa rõ provider đã nhận thư, luồng production cần đối soát kết quả trước khi gửi lại. Bản demo Gmail SMTP chấp nhận khả năng gửi trùng khi mất phản hồi hoặc worker dừng trước lúc ghi SENT. Nếu Gmail đã xác nhận nhận thư và database gặp lỗi tạm thời, worker thử ghi SENT thêm một lần bằng kết quả đã nhận.
6. Retry có backoff và tối đa 5 lượt xử lý mỗi delivery. Worker có thể phục hồi sau khi lease hết hạn, theo quy tắc đối soát của luồng production hoặc chính sách retry của bản demo Gmail ở trên. SENT/CANCELLED là terminal, item không sửa sau terminal. Serialize việc chuẩn bị payload để một worker không đổi snapshot trong khi worker khác đang gửi.
7. Cần reconciliation cho event commit muộn quanh ranh giới kỳ gửi; không dùng mỗi `MAX(occurred_at)` làm watermark tuyệt đối. Nếu kỳ đã gửi, chuyển các event muộn chưa thực sự được giao sang kỳ kế tiếp sau đối soát item/snapshot. Quy trình này chưa được triển khai/test end-to-end trong schema.

Opt-out/quyền thay đổi sau khi email đã gửi không thể thu hồi email. Thời điểm gửi phải recheck và chọn nội dung tối thiểu cần thiết; retry không tự khắc phục mọi cửa sổ lỗi mạng.

## Vai trò từng bảng

| Nhóm | Bảng | Trách nhiệm |
|---|---|---|
| Identity | `users` | FACULTY/STUDENT/STAFF, email đăng nhập, active, mã trường tùy chọn, học hàm/học vị |
| Identity | `user_role_assignments` | Lịch sử grant/revoke RESEARCHER/ADMIN, nguồn MANUAL/SYSTEM; partial unique mỗi user/role |
| Identity | `local_credentials` | Hash mật khẩu cho MVP, mốc đổi, cờ bắt buộc đổi mật khẩu ban đầu/reset |
| Identity | `researcher_profiles` | Hồ sơ, ORCID, onboarding; không cấp quyền |
| Identity | `oidc_identities` | Mapping issuer/subject đã xác minh |
| Identity | `oidc_login_attempts` | Giao dịch login ngắn hạn, chống replay bằng consume có điều kiện |
| Identity | `user_sessions` | Session LOCAL/OIDC dùng chung, hạn và revoke; không snapshot role |
| Taxonomy | `research_fields` | OpenAlex Field |
| Taxonomy | `research_subfields` | Subfield thuộc một Field |
| Taxonomy | `research_topics` | Topic thuộc một Subfield; LOCAL/OPENALEX |
| Taxonomy | `research_interests` | Quan tâm của user, nguồn khai báo/suy luận và phản hồi |
| Publications | `research_outputs` | Một danh tính công trình, owner, visibility, current release; các bản ghi nó viết ra nằm ở `record_output_links` |
| Publications | `output_revisions` | Nội dung phiên bản, authors snapshot, mốc phát hành |
| Publications | `output_external_ids` | ID metadata công trình tại các nguồn ngoài |
| Publications | `output_authors` | Tác giả nội/ngoại bộ và mapping tài khoản hiện tại |
| Publications | `publication_claims` | Xác nhận/từ chối gợi ý tác giả; không cấp quyền sửa |
| Publications | `output_topics` | Topic của một revision |
| Publications | `output_files` | File storage bất biến, scope và availability |
| Publications | `output_figures` | Hình tác giả upload cho bài đã đăng; ai xem được bài thì xem được hình, tối đa 20 hình mỗi bài |
| Publications | `output_revision_files` | File thuộc revision nào, composite FK cùng công trình |
| Publications | `group_output_links` | Đề nghị và pin revision đã chấp nhận của từng group |
| Publications | `output_links` | Quan hệ **giữa hai công trình**: preprint ↔ bản đã xuất bản, dataset bổ trợ, bản dẫn xuất |
| Publications | `achievement_posts` | Tin/thành tựu; không thay cơ chế phát hành bài |
| Groups | `research_groups` | Profile group; thông tin chung của group, không cột Leader riêng |
| Groups | `group_members` | Thành viên group và vai trò trong group; `role='GROUP_LEADER'` là Leader; không cấp researcher |
| Groups | `group_directions` | Hướng nghiên cứu riêng của group, có thể gắn Topic |
| Opportunities | `research_opportunities` | Cơ hội cá nhân/group/project, cutoff và SLA |
| Opportunities | `opportunity_applications` | Mỗi lần apply/rút/phản hồi, giữ lịch sử |
| Seminars | `research_seminars` | Seminar, organizer là user, affiliation group tùy chọn |
| Administration | `resource_handovers` | Lịch sử bất biến và thao tác bàn giao owner/Leader nguyên tử, kèm căn cứ đã xác minh |
| Follow/digest | `user_follows` | Follow đích đa hình |
| Follow/digest | `digest_preferences` | Opt-in hàng tuần, timezone/ngôn ngữ |
| Follow/digest | `research_updates` | Sự kiện chia sẻ có ý nghĩa cho matching |
| Follow/digest | `digest_deliveries` | Một lượt gửi mỗi user/kỳ và trạng thái retry |
| Follow/digest | `digest_items` | Nội dung được chọn, event đại diện, nhiều lý do khớp |
| Phase sau | `research_projects` | Project, trạng thái và group/direction tùy chọn; Leader nằm trong `project_members` |
| Phase sau | `project_members` | Thành viên project độc lập group membership; `role` là vai trò đóng góp, `membership_role` là quyền |
| Phase sau | `project_milestones` | Mốc công việc của project |
| Phase sau | `mentoring_records` | Hướng dẫn sinh viên/đề tài |
| Phase sau | `interest_circles` | Nhóm quan tâm sơ khởi, có thể nâng thành group |
| Phase sau | `interest_circle_members` | Thành viên circle |
| Phase sau | `research_records` | Ghi chép nghiên cứu có cấu trúc, không phải publication; **bản ghi**, không phải công trình |
| Phase sau | `record_files` | File bằng chứng đính kèm của một record; visibility không được rộng hơn record |
| Phase sau | `record_creation_uploads` | Phiên upload tạm cho file bằng chứng của record, owner-scoped, hết hạn 24 giờ |
| Phase sau | `record_lineage` | Liên hệ kế thừa giữa record |
| Phase sau | `knowledge_graph_edges` | Quan hệ tri thức đa hình; không bắt buộc cho AI search |

## Database bảo vệ gì, backend còn phải làm gì?

| Database hiện bảo vệ | Backend/worker phải thực hiện |
|---|---|
| FK/unique/CHECK, đúng parent và đúng output của revision/file/claim | Xác thực actor từ session; mọi request ghi đều kiểm tra quyền, không tin UUID trong payload |
| Unique email/credential; session đúng user/phương thức/identity; INSERT khóa user và chặn inactive; hạn hợp lệ; đổi hash revoke session | Cấp tài khoản/mật khẩu tạm, hash/verify, bắt buộc đổi mật khẩu, reset có thẩm quyền; READ COMMITTED và thứ tự khóa user → credentials → session; OIDC tương lai, cookie/CSRF và TTL |
| Tính researcher/admin độc lập; CHECK nguồn/actor, partial unique grant | Policy ADMIN cấp/revoke role, SYSTEM chỉ server; bootstrap có kiểm soát; không bypass quyền owner/leader/private |
| Helper khóa/kiểm tra admin cuối cùng; log bàn giao có FK, bất biến, đổi người nguyên tử | Gọi helper trong transaction cho mọi thao tác liên quan; xác thực admin, chứng cứ bàn giao, recipient; không UPDATE holder trực tiếp; log các thao tác quản trị khác |
| DOI được chuẩn hóa trước unique; group leader mới là researcher active; inactive revoke session | Đặt owner từ actor và ghi hàng Leader trong bảng membership lúc tạo, cảnh báo bài không DOI, xử lý xung đột không lộ PRIVATE; khóa user khi login/inactive đồng thời |
| Chống trùng LOCAL, khóa source identity, FK giữ node referenced | Canonical source ID, upsert đúng nguồn/cha, Unicode NFC, không overwrite/delete LOCAL |
| Khóa revision đã phát hành và topic/file associations | Chỉ owner được sửa draft, snapshot tác giả đúng, giao dịch release+pointer, storage bất biến |
| Pin release hợp lệ/cùng bài; actor quyết định khai báo là leader đủ quyền | Xác thực người thật ra quyết định; điều kiện chống quyết định stale; log ứng dụng nếu cần mọi lần review |
| Helper truy vấn bài/file/application theo actor | Không expose view/bảng nền trực tiếp; Discovery, signed URL, digest và AI tương lai áp dụng cùng policy |
| Application partial unique, parent lock, cutoff/role, SLA snapshot và terminal transitions | Chỉ applicant rút; API lấy responded_by từ session; rate limit; response notification; quyền theo transaction |
| Event cùng transaction, dedup item/window, attempts/lease shape, terminal delivery | Schedule/matching, lease ownership, payload authorization, retries/provider reconciliation, xử lý late events |
| Các polymorphic type có tập giá trị hợp lệ | Target tồn tại/quyền xem/archive cleanup cho follow/graph; chưa có FK đa hình |

Các function đều chạy theo quyền SQL caller mặc định; **chưa bật RLS, chưa tạo runtime DB roles hoặc API phân quyền**. Trường `created_by/released_by/decided_by` là dữ liệu, không chứng minh danh tính người kết nối. Không cấp truy cập SQL trực tiếp cho user cuối; backend phải kiểm tra actor và dùng tài khoản DB tối thiểu quyền. Các test helper quyền xác nhận predicate, không chứng minh API đã an toàn.

## Phần F0 mới: import state, provenance và search index — 31/10/2026

Ba nhóm object này trước đây được thêm trực tiếp vào `ResearchOS.sql`, rồi chuyển sang DBML và `postgres-features.sql` để tránh sửa tay file sinh ra. Nay cả hai nguồn đó đã bị xoá: **`ResearchOS.sql` là nguồn sự thật duy nhất** và được sửa trực tiếp (xem mục "Workflow: SQL là nguồn sự thật").

| Thành phần | Loại | Ghi chú |
|---|---|---|
| `output_import_state` | enum | NONE / CANDIDATE / ACCEPTED — trạng thái **của công trình**, không phải của người review; xem mục "Từ chối theo từng researcher" bên dưới |
| `research_outputs.import_state` + `ck_output_import_owner` | cột + CHECK | ACCEPTED bắt buộc có `owner_id` |
| `field_provenance` | bảng | PK 4 cột `(entity_type, entity_id, field_name, source_ref)` để giữ lịch sử khi ghi đè; `ck_field_provenance_ref` chặn `source_ref` trắng |
| `search_entity_type` | enum | 5 giá trị: OUTPUT / RESEARCHER / GROUP / OPPORTUNITY / RESEARCH_RECORD |
| `search_index` | bảng | PK `(entity_type, entity_id)`; `entity_id` đa hình nên không có FK, trigger `guard_search_index_entity` canh giữ |
| `owner_output_versions` + `visible_owner_output_versions` | view + function | Bản làm việc của owner: công trình ACCEPTED chưa publish, không vào Discovery/Search |
| `visible_search_index` | view | Lọc quyền theo đúng `can_view_output` cho cả 5 loại entity, kể cả điều kiện tài khoản active |
| `sync_search_index` + trigger | function + trigger | Index là bảng thường nên publish thấy ngay, không chờ lịch refresh |
| `sync_search_index_output` | function | Hàm dựng lại dòng index OUTPUT cho một bài; dùng chung cho nhánh publish, cho thay đổi tác giả và cho rebuild |
| `sync_researcher_search_index`, `sync_group_search_index`, `sync_opportunity_search_index` | function | Hàm dựng lại dòng index cho một researcher / group / opportunity; trigger và rebuild cùng gọi |
| `rebuild_search_index` | function | Dựng lại toàn bộ index từ bảng nguồn; dùng chung hàm phụ với trigger nên hai đường không lệch nhau; giữ `updated_at` của dòng không đổi |
| `sync_search_index_authors` | trigger | Trigger `output_authors` insert/update/delete → dựng lại document của bài |
| `sync_search_index_profile_del` | trigger | Trigger `researcher_profiles` delete → xoá dòng index RESEARCHER kể cả khi account còn lại |
| `idx_revision_fts`, `idx_output_visibility_lookup`, `idx_search_index_*` | index | GIN FTS, GIN trigram và index lọc theo scope |

`search_index.entity_type` dùng enum `search_entity_type` riêng, không dùng lại enum `entity_types` cũ: enum cũ có `PROJECT` và `TOPIC` nhưng thiếu `OPPORTUNITY`, nên tập giá trị không khớp. `ck_search_index_entity_type` được giữ lại như một ràng buộc tường minh, trùng với enum nhưng vẫn trả lỗi `23514` như thiết kế cũ.

## Sửa 3 lỗi review của PR #1 — 01/11/2026

Ba nhận xét review trên PR #1 (RES-152) được sửa trong `ResearchOS.sql`.

| Vấn đề | Sửa |
|---|---|
| `visible_search_index` thiếu điều kiện tài khoản active mà `can_view_output` có | Thêm `JOIN users u ON u.id=actor AND u.is_active`; actor `NULL`, không tồn tại hoặc inactive thì không thấy dòng nào, kể cả dòng `PRIVATE` của chính mình |
| Đổi tác giả làm document tìm kiếm cũ | Tách nhánh OUTPUT thành hàm `sync_search_index_output`; trigger `sync_search_index_authors` gọi hàm đó khi `output_authors` insert/update/delete |
| Xoá profile researcher còn lại dòng index | Thêm trigger `sync_search_index_profile_del` trên `researcher_profiles` delete, dùng `OLD.user_id` |

Mỗi lỗi có một khối assert riêng trong `schema-search-smoke.sql`, và cả ba khối đều **fail** khi thao tác tạm thời gỡ lại fix — đã kiểm tra trên PostgreSQL 18.6.

## Dựng lại search index — 07/11/2026 (RES-94)

Trigger `sync_search_index` chỉ nhìn thấy dòng được ghi **sau khi** nó tồn tại. Dòng đã có sẵn trong database từ trước khi trigger được tạo — hoặc được ghi lúc trigger đang thiếu — nằm ngoài index mãi mãi. `rebuild_search_index()` là đường đưa chúng trở lại:

```sql
SELECT rebuild_search_index();
```

Hàm xoá các dòng index không còn dựa trên bản ghi nguồn hợp lệ, rồi dựng lại mọi dòng hợp lệ cho cả 4 loại entity. Mỗi lần gọi là upsert theo khoá `(entity_type, entity_id)`, nên gọi hai lần cho kết quả giống nhau.

**Không tự viết lại luật index.** `rebuild_search_index()` gọi đúng các hàm mà trigger gọi — `sync_search_index_output`, `sync_researcher_search_index`, `sync_group_search_index`, `sync_opportunity_search_index` — và trigger `sync_search_index()` được viết lại để chỉ rẽ nhánh theo bảng rồi gọi hàm tương ứng. Luật "dòng này có được index hay không" nằm trong một chỗ cho mỗi loại entity, nên đường trigger và đường rebuild không thể lệch nhau.

Thay đổi này **không** đổi schema: không bảng, cột, index hay ràng buộc nào bị đụng, nên `schema.prisma` không đổi. Migration `20261107160000_search_index_rebuild` chỉ dùng `CREATE OR REPLACE` cho các hàm, nên áp lên database đang có là an toàn.

Smoke test mới `schema-search-rebuild-smoke.sql` kiểm tra: rebuild trên database rỗng không tạo dòng nào; index bị xoá hết thì rebuild dựng lại đủ; gọi hai lần cho kết quả giống nhau; dòng của bản nháp, tài khoản bị vô hiệu hoá, group đã archive và opportunity đã đóng đều bị gỡ; index do trigger tạo giống hệt index do rebuild tạo; và **rebuild không đụng vào `updated_at` của một dòng mà nội dung không đổi**.

### Rebuild không đụng vào mốc thời gian — 05/12/2026

`updated_at` của dòng `search_index` là thời điểm **nội dung** thay đổi lần cuối, và Search sắp xếp theo nó. Các hàm phụ tự ghi `updated_at = clock_timestamp()` trong câu upsert, nên tắt trigger `touch_updated_at` không đủ để giữ mốc cũ — giá trị do câu lệnh ghi, không phải do trigger.

Vì vậy `rebuild_search_index()` chụp lại index trước khi dựng lại, rồi trả lại mốc cũ cho mọi dòng mà nội dung không đổi. Dòng mà nội dung có đổi thì giữ mốc mới, vì thời điểm nó được sửa là thời điểm nội dung của nó thay đổi.

Lý do sửa: migration `20261205000000_research_record_output_link` gọi `rebuild_search_index()` lần đầu tiên trên database thật, biến hạn chế đã biết thành lỗi thật — mọi công trình đã xuất bản bị đẩy lên đầu Search, và e2e `preserves the Discovery timestamp when migrating a shared PAPER revision` fail.

## Từ chối theo từng researcher — 09/11/2026 (RES-13)

`output_import_state` từng có `REJECTED` và `DISMISSED`. Cả hai đều là **trạng thái của công trình**, và cả hai đều sai: một công trình có nhiều tác giả, nên một researcher nói "không phải của tôi" không nói gì về việc một đồng tác giả khác có thể claim hay không. `DISMISSED` và `REJECTED` còn là cùng một ý ("đừng gợi ý lại cho tôi") với hai cái tên.

Quyết định của một researcher giờ nằm ở `publication_claims.status = 'REJECTED'` — đúng bảng vốn đã có hình dạng một dòng cho mỗi (công trình, researcher). Cột `import_state` chỉ còn `NONE` / `CANDIDATE` / `ACCEPTED`, và một bài bị từ chối **vẫn là `CANDIDATE`**.

| Thành phần | Loại | Ghi chú |
|---|---|---|
| `output_import_state` | enum | NONE / CANDIDATE / ACCEPTED |
| `can_view_candidate` | function | Candidate không có owner và không được share, nên `can_view_output` không mở được cho nó. Quy tắc riêng: researcher có claim cho bài đó, hoặc chính researcher đó pull bài đó |
| `visible_candidate_reviews(actor)` | function | Toàn bộ candidate mà actor được xem |
| `visible_candidate_suggestions(actor)` | function | Trên, trừ claim `REJECTED` — bài đã từ chối thì không còn hiện để gợi ý |
| `visible_rejected_candidates(actor)` | function | Rejection list — bài vẫn tìm được và accept lại được, vì dòng claim không bao giờ bị xoá |
| `publication_claims (user_id, status)` | index | Index phục vụ cả hai danh sách, không phải quét mọi claim của một công trình |

Mỗi function join claim **của riêng actor**, nên một công trình là **một dòng** trong mỗi danh sách dù bao nhiêu researcher cùng claim nó, và việc một người từ chối không ảnh hưởng tới người khác.

`owner_output_versions` loại `CANDIDATE` — candidate không phải bản làm việc của owner, vì chưa ai sở hữu nó. Candidate không bao giờ lọt vào Discovery hay Search: `released_output_versions` chỉ lấy `sharing_status = 'SHARED'` và `sync_search_index_output` chỉ index bài đã share.

Migration `20261109090000_per_researcher_rejection` dựng lại kiểu enum (Postgres không có `ALTER TYPE ... DROP VALUE`), nên nó phải bỏ `ck_output_import_owner`, `owner_output_versions` và `visible_owner_output_versions` trước rồi tạo lại. `ResearchOS.sql` và `schema.prisma` được sinh lại từ nguồn.

## Phát hiện và công trình: hai thứ khác nhau — 05/12/2026

`research_outputs` và `research_records` từ trước tới nay dùng chung một ý niệm "kết quả nghiên cứu", nhưng chúng là hai thứ khác nhau, và schema giờ nói rõ điều đó:

| | `research_outputs` | `research_records` |
|---|---|---|
| Là gì | **Tác phẩm**: bài báo, dataset, phần mềm, poster | **Phát hiện**: điều đã học được |
| Cột đặc trưng | DOI, venue, năm, file | `problem_statement`, `research_questions`, `methodology`, `claim`, `evidence`, `finding`, khai báo AI, trạng thái kiểm chứng |
| Quan hệ | một record có thể sinh ra **nhiều** tác phẩm | một tác phẩm có thể viết ra **nhiều** record |

| Thành phần | Loại | Ghi chú |
|---|---|---|
| `record_output_links` | bảng | Quan hệ **nhiều-nhiều** giữa bản ghi và công trình: một bản ghi sinh ra nhiều tác phẩm, một tác phẩm viết ra nhiều bản ghi |
| `output_links` | bảng | Quan hệ **giữa hai tác phẩm**: preprint ↔ bản đã xuất bản, dataset bổ trợ, bản dẫn xuất |
| `output_link_type` | enum | PREPRINT_OF / PUBLISHED_VERSION_OF / SUPPLEMENTS / SUPPLEMENTED_BY / DERIVED_FROM / CONCURRENT_WITH |
| `search_entity_type` | enum | Thêm `RESEARCH_RECORD` — record cũng tìm kiếm được |
| `entity_types` | enum | Thêm `RESEARCH_RECORD` — record cũng theo dõi được |

**Vì sao liên kết nằm ở bảng riêng.** Quan hệ nhiều-nhiều không vừa trong một cột FK, nên nó nằm ở `record_output_links`: một hàng là **một khẳng định** "tác phẩm này viết ra bản ghi này", và cặp `(output_id, record_id)` là duy nhất nên cùng một khẳng định không thể nói hai lần. Cả hai chiều "thiếu" đều bình thường:

- Tác phẩm import từ OpenAlex không có record nào đứng sau: không có gì được học bên trong ResearchOS, bài báo chỉ đơn giản là tồn tại.
- Record được kiểm chứng **trước khi** có bài báo nào viết ra nó. Một bản ghi đang được viết thành công trình có record và chưa có tác phẩm.

Vì vậy FK là `ON DELETE CASCADE` ở cả hai đầu: tác phẩm sống lâu hơn record của nó. Xoá record thì mất liên kết, còn bài bài vẫn còn và vẫn đọc được — một bài đã xuất bản không biến mất chỉ vì ghi chú nội bộ phía sau nó bị xoá. Liên kết **không cấp quyền gì**: cả hai đầu giữ audience, owner và luật truy cập riêng.

**Vì sao `output_links` là bảng riêng.** Nó chứa quan hệ **giữa các tác phẩm** — vòng đời vật lý của một công trình, không phải tri thức mà nó mang:

| Từ vựng | Nghĩa |
|---|---|
| `PREPRINT_OF` / `PUBLISHED_VERSION_OF` | Cùng một công trình ở hai phiên bản |
| `SUPPLEMENTS` / `SUPPLEMENTED_BY` | Dataset đi kèm một bài báo |
| `DERIVED_FROM` | Công trình này dựng từ công trình kia |
| `CONCURRENT_WITH` | Hai công trình cùng xuất hiện, không cái nào dẫn xuất từ cái nào |

Đây **không** phải quan hệ tri thức. Một record trích dẫn record khác nằm ở `record_lineage`; một công trình trích dẫn công trình khác nằm ở `knowledge_graph_edges`. Trộn hai thứ vào một chỗ sẽ làm "là preprint của" không còn phân biệt được với "được trích dẫn bởi" — cái thứ nhất là một sự thật về hai phiên bản của một việc, cái thứ hai là một tuyên bố về nội dung.

Hướng của một dòng nói lên điều người khai đã khẳng định: `source` là công trình sau hoặc chứa, `target` là công trình trước hoặc bị chứa. Chiều ngược lại là một dòng **khác** với từ nghịch đảo, vì "bản preprint của" và "bản đã xuất bản của" là hai tuyên bố khác nhau. Một liên kết **không cấp quyền gì**: cả hai công trình giữ audience, owner và luật truy cập riêng.

`ck_output_link_not_self` chặn tự liên kết, `uq_output_link` chặn lặp cùng một cặp và cùng loại, `ck_output_link_note` chặn ghi chú rỗng. Cả hai đầu FK tới `research_outputs` với `ON DELETE CASCADE` — xoá một tác phẩm thì các quan hệ nhắc tới nó cũng đi, vì liên kết tới một tác phẩm đã xoá mô tả không còn gì.

**Vì sao record cũng tìm kiếm được.** Một bản ghi chỉ tới được qua tác phẩm báo cáo nó thì thực chất là không tới được. `search_entity_type` và `entity_types` vì vậy cùng học thêm `RESEARCH_RECORD`. Search index có thêm một loại entity thứ năm:

- `sync_research_record_search_index` giữ luật index của record: record đã archive thì rời index; record private vẫn ở lại với audience `PRIVATE`, nên chính owner tìm thấy bản nháp của mình — y như owner tìm thấy bài private của mình.
- `audience` được chép từ `visibility` của record, nên phần lọc quyền không cần join ngược về `research_records`. `FPTU_COMMUNITY` là tầng trên cùng của trục visibility: sản phẩm nội bộ FPTU, nên không có tầng nào cao hơn.
- `visible_search_index` phải biết record là **tác phẩm có scope** như output: record thuộc group thì người ngoài group không đọc được. Cùng cơ chế `CONTAINER` với group/project.
- `rebuild_search_index()` biết loại entity thứ năm, nên đường rebuild và đường trigger không lệch nhau.

Migration `20261205000000_research_record_output_link` thêm hai giá trị enum trong **một transaction riêng**, trước phần còn lại. PostgreSQL không cho dùng giá trị enum mới trong đúng transaction thêm nó ("unsafe use of new value"), mà các ràng buộc CHECK bên dưới lại phải nêu tên giá trị mới, nên giá trị phải được commit trước rồi mới tạo bảng, cột, ràng buộc và trigger.

## Một bản ghi có thể mang theo tài liệu — 05/12/2026

Trước đây chỉ **tác phẩm** mới mang được file: `output_files` đòi `output_id`, và luồng upload PDF của bài báo kết thúc ở `output_files`. Nhưng một record là **bản ghi**, và bằng chứng của một bản ghi rất có thể là một tài liệu. Vì vậy có hai bảng mới:

| Bảng | Vai trò |
|---|---|
| `record_files` | Dòng bền vững của tài liệu đính kèm: payload viết một lần, sau đó chỉ `visibility` và `is_available` được đổi |
| `record_creation_uploads` | Phiên upload tạm, owner-scoped, hết hạn sau 24 giờ; khi được xác minh và tiêu thụ thì sinh ra một dòng `record_files` |

`record_files` sao chép cột của `output_files` (`storage_key` unique, `file_name`, `mime_type`, `size_bytes`, `sha256`, `visibility`, `access_group_id`, `is_available`, `uploaded_at`) và đổi chủ sở hữu từ `output_id` sang `record_id`. FK tới `research_records(id)` là `ON DELETE CASCADE` — xoá bản ghi thì tài liệu của nó đi theo, vì tài liệu chỉ có nghĩa là bằng chứng **của bản ghi đó**. FK tới `users(id)` và `research_groups(id)` là `ON DELETE RESTRICT`, đúng như `output_files`.

`ck_record_file_access_scope` chép lại luật của `ck_file_access_scope`: `RESEARCH_GROUP` thì phải có `access_group_id`, `PRIVATE` thì không được có. Nhưng **luật quan trọng nhất không nằm trong database**: file không được rộng hơn record mang nó. `PRIVATE` chỉ mang được file `PRIVATE`; record `RESEARCH_GROUP` mang được file `RESEARCH_GROUP` hoặc `PRIVATE`; record `FPTU_COMMUNITY` mang được file ở cả ba tầng. Database không so được hai cột của hai dòng khác nhau, nên API kiểm tra luật này trong service.

Không có giá trị enum nào được thêm: `visibility_level` đã có đúng ba tầng mà sản phẩm mô hình hoá, và `FPTU_COMMUNITY` là tầng trên cùng. Migration `20261205120000_record_files` vì vậy chỉ cần **một** transaction — không gặp ràng buộc "unsafe use of new value" của PostgreSQL.

`idx_record_creation_uploads_cleanup` chép nguyên văn index dọn dẹp của `article_creation_uploads`: một phiên upload đã hết hạn mà chưa được tiêu thụ thì object trong storage bị xoá.

## Kiểm chứng thực tế và cách tái chạy

Đã kiểm tra lại bản 4.3 ngày 30/10/2026:

- Khởi tạo toàn bộ SQL trong PostgreSQL **18.4** cục bộ, cluster thử nghiệm riêng: thành công. Thiết kế nhắm PostgreSQL 15+; chưa chạy bộ test trên 15/16/17.
- `schema-auth-smoke.sql`: PASS A–J theo yêu cầu mới: FACULTY baseline; STUDENT/STAFF guest; ADMIN độc lập RESEARCHER; future grant/revoke/inactive; CHECK MANUAL/SYSTEM/actor và role không default; email/mã trường/credentials; session LOCAL/OIDC đúng user; hết hạn/idle/logout; đổi/reset hash revoke session; ADMIN không bypass owner/group/PRIVATE ngay cả khi có cả RESEARCHER.
- `schema-policy-smoke.sql`: PASS helper admin cuối cùng, sinh viên researcher tạo group singleton, DOI nhiều cách viết gồm tab/CR/LF bị chặn trùng (INSERT/UPDATE và blank → NULL), inactive giữ nội dung và revoke session, bàn giao owner/Leader nguyên tử, ON CONFLICT no-op cho cả output/group, căn cứ, request cũ, lịch sử bất biến và không mở quyền cho admin thực hiện.
- `schema-smoke.sql`: PASS các nhóm identity/session, taxonomy/interest, publication A–D, opportunity/application, follow/digest. Bao gồm FK, unique, normalization, upsert, LOCAL/imported cùng tồn tại, immutable release, scope file, private/group, SLA, withdrawal/resubmission, opt-out và terminal delivery.
- `schema-search-smoke.sql` (mới, 31/10/2026; mở rộng 01/11/2026): PASS `output_import_state` mặc định NONE và chặn ACCEPTED không owner; `field_provenance` giữ một dòng cho mỗi `source_ref` và chặn ref trắng; `search_index` chặn `RESEARCH_GROUP` thiếu `access_group_id`, chặn entity đa hình trỏ về bản ghi không tồn tại, index/không index theo vòng đời DRAFT → SHARED → ARCHIVED, và payload FTS tra được; `owner_output_versions` hiện bản làm việc của owner nhưng không phải released version, chỉ owner thấy, và không có trong search index. Ba khối mới: `visible_search_index` yêu cầu tài khoản active (actor NULL / không tồn tại / inactive thì không thấy dòng nào, kể cả dòng PRIVATE của chính mình); `output_authors` insert/update/delete dựng lại document ngay (tên thêm vào tra được, tên xoá không còn khớp); xoá `researcher_profiles` xoá dòng index RESEARCHER nhưng account vẫn còn.
- `schema-concurrency.py`: hai kết nối thực; chỉ một đơn chưa rút khi nộp trùng; rút/phản hồi chỉ một bên thắng; insert chờ đóng rồi bị từ chối; hai bàn giao cùng người cũ chỉ một lần thành công; hai transaction dùng helper khóa admin giữ admin cuối cùng. Bổ sung LOCAL/OIDC login–deactivation theo cả hai thứ tự, mở lại tài khoản không hồi sinh phiên; login–reset theo thứ tự khóa user → credentials, login đọc hash mới hoặc session vừa tạo bị revoke. Hash trong test là dữ liệu giả, không phải kiểm thử xác thực mật khẩu.
- `schema-search-rebuild-smoke.sql` (mới, 07/11/2026; mở rộng 05/12/2026): PASS rebuild trên index rỗng, dựng lại sau khi xoá sạch index, idempotent khi gọi hai lần, gỡ dòng của bản nháp/tài khoản bị vô hiệu hoá/group đã archive/opportunity đã đóng, cho index giống hệt index do trigger tạo, và **giữ `updated_at` của dòng mà nội dung không đổi** (dòng nội dung có đổi thì mốc mới được giữ).
- `pnpm db:smoke` (mới, 07/11/2026): PASS toàn bộ 5 file smoke test trên **cả hai** bản dựng schema — `ResearchOS.sql` và chuỗi migration — trên PostgreSQL 18.3. Migration mới `20261107160000_search_index_rebuild` áp sạch trên database trống, và `rebuild_search_index()` tồn tại sau khi áp chuỗi migration.
- **Kiểm tra âm:** gỡ vòng lặp `OPPORTUNITY` trong `rebuild_search_index()` rồi sửa `ResearchOS.sql` làm smoke test **fail** với `Assertion failed: the rebuild indexes the open opportunity`. Cùng lúc đó, bản dựng từ chuỗi migration vẫn pass — đúng như mong đợi, vì migration không bị đổi. Đây là lý do `pnpm db:smoke` phải chạy cả hai bản dựng.
- Chưa chạy giao diện dbdiagram.io; xác nhận bằng parser chính thức, không khẳng định đã thao tác trên website.
- Không chạy vào database có dữ liệu của dự án. Chỉ dùng dữ liệu giả trong cluster mới riêng biệt, không chạy verify mật khẩu/login/API, không gọi IdP/OpenAlex/email/AI. Test quyền là test predicate/ràng buộc DB, không khẳng định API quản trị đã hoạt động. Cluster thử nghiệm được dừng sau kiểm tra.

> **Lưu ý về PostgreSQL 18.** Trước PostgreSQL 18, `ON DELETE RESTRICT` trả SQLSTATE `23503` (`foreign_key_violation`); từ PostgreSQL 18 nó trả `23001` (`restrict_violation`). `schema-smoke.sql` khẳng định `23001`, nên file này **chỉ** chạy được trên PostgreSQL 18 trở lên. CI dùng `postgres:18.6-alpine`.

```powershell
# Chạy toàn bộ smoke test trên cả schema nguồn và chuỗi migration.
# Lệnh tự dựng và tự xoá database thử; không đụng database dev.
pnpm db:smoke

# So sánh ResearchOS.sql với schema.prisma.
pnpm db:drift

# Chỉ chạy với database rỗng ở cluster thử nghiệm của bạn.
psql -X -h 127.0.0.1 -p 55440 -U schema_test -v ON_ERROR_STOP=1 -d researchos_test -f docs/database/ResearchOS.sql
psql -X -h 127.0.0.1 -p 55440 -U schema_test -v ON_ERROR_STOP=1 -d researchos_test -f docs/database/schema-auth-smoke.sql
psql -X -h 127.0.0.1 -p 55440 -U schema_test -v ON_ERROR_STOP=1 -d researchos_test -f docs/database/schema-smoke.sql
psql -X -h 127.0.0.1 -p 55440 -U schema_test -v ON_ERROR_STOP=1 -d researchos_test -f docs/database/schema-policy-smoke.sql
psql -X -h 127.0.0.1 -p 55440 -U schema_test -v ON_ERROR_STOP=1 -d researchos_test -f docs/database/schema-search-smoke.sql
psql -X -h 127.0.0.1 -p 55440 -U schema_test -v ON_ERROR_STOP=1 -d researchos_test -f docs/database/schema-search-rebuild-smoke.sql
python docs/database/schema-concurrency.py --psql 'C:/Program Files/PostgreSQL/18/bin/psql.exe' --port 55440 --database researchos_test --user schema_test --confirm-disposable
```

`ResearchOS.sql` chạy trong một transaction và không có DROP schema cũ. UUID dùng `gen_random_uuid()` của PostgreSQL, không cần `uuid-ossp`; tìm kiếm tên/title dùng extension `pg_trgm`. GIN hiện hỗ trợ tìm từ khóa theo chuỗi; chưa triển khai search engine, AI hoặc semantic retrieval.
