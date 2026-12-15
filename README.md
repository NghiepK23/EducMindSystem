# EducMind

EducMind là ứng dụng web hỗ trợ giáo viên tổ chức lớp học, xây dựng học liệu và bài tập, đồng thời
giúp học sinh theo dõi tiến độ học tập. Quản trị viên quản lý tài khoản, lớp học và thông tin dùng
chung của hệ thống.

Ứng dụng là website tĩnh viết bằng HTML, CSS và JavaScript thuần; dữ liệu, xác thực và phân quyền
được xử lý qua Supabase. Không có quy trình build frontend hoặc dữ liệu giả lập để chạy độc lập.
Phiên bản triển khai công khai hiện tại: [https://educmindsystem.vercel.app](https://educmindsystem.vercel.app),
được phát hành dưới dạng website tĩnh trên Vercel.

## Chức năng

### Giáo viên

- Tạo và quản lý lớp, môn học, năm học, mã tham gia và danh sách học sinh; thêm học sinh bằng email,
  nhập danh sách từ Excel hoặc tạo tài khoản học sinh.
- Tổ chức nội dung theo **Chủ đề → Bài học → Mục tiêu**, đính kèm tài liệu và xuất bản bài học.
- Tạo bài tập từ ngân hàng câu hỏi hoặc nhập câu hỏi từ tệp; thiết lập hạn nộp, lượt làm và ngưỡng mở
  bài học tiếp theo; xem bài nộp và đánh giá câu trả lời ngắn.
- Theo dõi lịch, kết quả, mức nắm vững, lỗ hổng kiến thức, gợi ý học tập và báo cáo tiến bộ của lớp.
- Chia sẻ chọn lọc thư mục học tập, bài tập hoặc câu hỏi với các lớp khác do mình phụ trách.
- Xuất báo cáo và dữ liệu sang Excel hoặc Word; nhận thông báo và gửi góp ý/báo lỗi cho quản trị viên.

### Học sinh

- Tham gia lớp bằng mã do giáo viên cung cấp; xem bài học đã xuất bản và tài liệu của lớp.
- Làm bài tập và xem trạng thái, kết quả, nhận xét của giáo viên.
- Theo dõi mức nắm vững, lỗ hổng, gợi ý học tập, lịch và việc cần làm; luyện tập theo câu hỏi gợi ý
  trong giao diện Đấu trường tri thức.
- Mở/tắt Buddy theo tài khoản, chọn cách Buddy gọi và dùng bộ nhớ phong cách giải thích trong Cài đặt.
- Tùy chỉnh giao diện tài khoản và cài đặt lần đăng nhập đầu tiên; một số tùy chọn được đồng bộ an toàn
  qua Supabase thay vì chỉ lưu trong trình duyệt.

### Quản trị viên

- Xem tổng quan hệ thống; quản lý tài khoản, lớp học và danh mục khối, lớp, môn học.
- Mời tài khoản, khóa/mở khóa hoặc xóa tài khoản; chuyển lớp khi xử lý tài khoản giáo viên.
- Kiểm tra trạng thái tài khoản khi khôi phục mật khẩu và ngăn trùng email trong cùng hệ thống.
- Cấu hình giao diện màn hình đăng nhập và lớp phủ giao diện chung của hệ thống.
- Khóa/mở khóa, chuyển hoặc xóa lớp; xem nhật ký quản trị.
- Gửi thông báo cho mọi người, theo vai trò hoặc các tài khoản được chọn; tiếp nhận và xử lý góp ý,
  báo lỗi từ giáo viên và học sinh.

## Kết quả học tập

Ngân hàng câu hỏi hỗ trợ sáu dạng: một lựa chọn, nhiều lựa chọn, đúng/sai, điền khuyết, ghép đôi và
trả lời ngắn. Năm dạng đầu được chấm tự động; câu trả lời ngắn do giáo viên đánh giá. Câu chưa được
đánh giá không tính vào tổng số câu đã đánh giá.

Mức nắm vững, lỗ hổng và gợi ý luyện tập được suy ra từ kết quả gắn với mục tiêu học tập. Giáo viên
có thể cấu hình các ngưỡng học tập theo lớp; tùy chọn học bài tuần tự sử dụng kết quả bài tập để
kiểm soát việc mở bài kế tiếp. Các chỉ số và báo cáo trong EducMind phục vụ hỗ trợ tiến độ học tập,
không thay thế điểm xếp loại học vụ.

## Công nghệ

- **Giao diện:** HTML5, CSS3 và JavaScript thuần; thứ tự nạp stylesheet và script được khai báo
  trong [index.html](./index.html).
- **Backend:** Supabase Database (PostgreSQL), Auth, RPC, Edge Functions, Storage và Realtime.
- **Thư viện trình duyệt:** Supabase JavaScript client được lưu tại `js/vendor/`; SheetJS và Mammoth
  được nạp từ CDN để đọc Excel/Word. Ứng dụng có bộ đọc dự phòng cho một số định dạng khi thư viện
  bên ngoài không tải được.
- **Nhập/xuất:** hỗ trợ nhập câu hỏi và dữ liệu từ Excel/CSV/Word; xuất báo cáo và bảng dữ liệu
  Excel/Word.
- **Tùy chỉnh tài khoản:** lưu theme, avatar, nền, xưng hô, lớp đã chọn, cài đặt lịch/báo cáo và âm
  thanh bài tập qua RPC/RLS. Tệp âm thanh tùy chỉnh được lưu trong bucket private riêng.
- **Giao diện:** quản trị viên có thể đặt nền và theme của màn hình đăng nhập; người dùng có thể ghi đè
  giao diện đăng nhập cho tài khoản của mình. Thay đổi giao diện hệ thống được phát bằng Realtime.

## Chạy cục bộ

Cần Python 3 (hoặc một máy chủ tệp tĩnh khác) và kết nối Internet để dùng Supabase cùng các thư viện
đọc Excel/Word từ CDN.

```bash
python3 -m http.server 5500
```

Mở [http://localhost:5500](http://localhost:5500). Không cần `npm install` hay lệnh build. Nếu chạy
ngoại tuyến, một số chức năng nhập Excel/Word có thể bị giới hạn.

## Cấu hình và triển khai Supabase

1. Tạo dự án Supabase. Trong [js/03-supabase.js](./js/03-supabase.js), cấu hình `SUPABASE_URL` và
   `SUPABASE_PUBLISHABLE_KEY` theo dự án. Trình duyệt chỉ được dùng publishable key.
2. Cài đặt Supabase CLI, đăng nhập và liên kết repository với dự án cần triển khai:

   ```bash
   supabase login
   supabase link --project-ref <project-ref>
   ```

3. Áp dụng các migration theo thứ tự tên tệp:

   ```bash
   supabase db push
   ```

   Migration nằm trong `supabase/migrations/`; các bucket Storage và policy liên quan được tạo/cấu
   hình bởi migration. Không chạy một migration đơn lẻ trên cơ sở dữ liệu mới; luôn kiểm tra staging
   và chạy `supabase db push` để áp dụng toàn bộ chuỗi migration mới nhất.
4. Triển khai Edge Function dùng cho các thao tác quản trị và mời tài khoản:

   ```bash
   supabase functions deploy admin-actions
   ```

   Đặt `APP_SITE_URL` thành URL gốc của website để liên kết trong email mời chuyển người dùng về
   đúng nơi:

   ```bash
   supabase secrets set APP_SITE_URL=https://ten-mien-cua-ban
   ```

5. Trong Supabase **Authentication → URL Configuration**, khai báo Site URL và các URL chuyển hướng
   phù hợp với môi trường triển khai. Cấu hình SMTP và mẫu email Auth nếu muốn dùng email xác nhận,
   khôi phục mật khẩu và thư mời.
6. Chỉ tài khoản có vai trò `ADMIN` mới truy cập được khu vực quản trị. Danh mục khối/lớp/môn học
   ban đầu và các giá trị của hệ thống được quản lý từ Supabase; quản trị viên có thể cập nhật danh
   mục trong **Cài đặt → Quản lý danh mục**.

### EducMind Buddy

Buddy chạy qua Edge Function `buddy-chat` và mặc định bị tắt. Chỉ bật sau khi đã kiểm tra quyền truy
cập trên môi trường thử nghiệm. Quy trình ban đầu nên giữ kill switch tắt:

```bash
supabase db lint
supabase db push
supabase functions deploy buddy-chat
supabase functions deploy buddy-resource-index
supabase secrets set BUDDY_ENABLED=false BUDDY_RESOURCE_EMBEDDINGS_ENABLED=false BUDDY_ALLOWED_ORIGINS=https://ten-mien-cua-ban
```

`BUDDY_ALLOWED_ORIGINS` phải là origin chính xác của website. Có thể đặt `BUDDY_CLASS_IDS` để giới
hạn các lớp được dùng Buddy; `BUDDY_DISABLED_TOOLS` nhận danh sách tool read-only cần tắt, phân cách
bằng dấu phẩy. Tên tool không hợp lệ sẽ làm cấu hình đóng an toàn khi khởi tạo function.

**Canary/rollback:** chỉ sau khi migration và Edge Function được xác minh trên staging, cấp quyền
governance và kiểm tra quyền theo role mới bật `BUDDY_ENABLED=true` cho một hoặc vài `BUDDY_CLASS_IDS`
đã chọn. Allowlist lớp không giới hạn ADMIN; giữ `BUDDY_ADMIN_ENABLED=false` trong canary nếu chưa
chủ động kiểm thử luồng này. Kiểm tra citation, feedback, memory, runtime kill switch và log trước
khi mở rộng allowlist.
Rollback ngay bằng `BUDDY_ENABLED=false`; không xóa ngược bảng production, hãy giữ migration forward
compatible và sửa bằng migration mới. Chưa thực hiện canary hoặc rollback rehearsal trên môi trường
thật từ repository này.

Tìm kiếm ngữ nghĩa dùng `gemini-embedding-001` (768 chiều) và pgvector; mặc định tắt. Sau khi được
duyệt chính sách dữ liệu và bật Buddy trong canary, bật embedding riêng ở phía server:

```bash
supabase secrets set BUDDY_ENABLED=true BUDDY_RESOURCE_EMBEDDINGS_ENABLED=true GEMINI_API_KEY=<server-secret>
```

Khi hai cờ này bật và chính sách runtime Buddy cho phép, quá trình lập chỉ mục gửi các đoạn văn bản
đã trích xuất sang Google để tạo embedding; truy vấn học liệu cũng gửi câu hỏi để tạo vector truy vấn.
Chỉ vector và nội dung chunk hiện có được lưu ở Supabase; không gửi tệp gốc. Tắt
`BUDDY_RESOURCE_EMBEDDINGS_ENABLED` sẽ quay về tìm kiếm từ khóa, còn Gemini tạo câu trả lời vẫn do các
cờ `BUDDY_AI_*` điều khiển riêng. Migration hybrid đánh dấu các chỉ mục cũ cần lập lại; các tài liệu
được xử lý dần khi giáo viên mở trang nội dung. Mỗi request embedding ghi log model, loại tác vụ,
số lượng đầu vào, số token nếu Google trả về và thời gian xử lý, không ghi nội dung tài liệu/câu hỏi.
Chi phí Gemini phụ thuộc khối lượng tài liệu và câu hỏi.

Function ghi log dạng JSON với `requestId`, operation, mã trạng thái và thời gian xử lý; khi Gemini
trả usage metadata, log thêm model/task và số token. Log không chứa nội dung chat, user ID, JWT hay
prompt. Chi phí chưa được ước tính; retention log tuân theo cấu hình của Supabase.

AI là tùy chọn. Chỉ cấu hình `BUDDY_AI_ENABLED`, `BUDDY_AI_INTENT_ENABLED`,
`BUDDY_AI_EXPLAIN_ENABLED`, `BUDDY_MODEL` và `GEMINI_API_KEY` ở phía server khi đã duyệt chính sách
dữ liệu với provider. Không đưa API key vào frontend hoặc repository. Các tool Buddy hiện tại chỉ
đọc dữ liệu; không bật chức năng ghi/publish bằng cách thêm tool tùy ý.

Bộ nhớ Buddy trong **Cài đặt** mặc định tắt và chỉ lưu phong cách giải thích do người dùng chọn.
Khi bật, lựa chọn được tự xóa sau 10 ngày; tắt bộ nhớ sẽ xóa lựa chọn ngay. Không lưu nội dung hội
thoại, bài tập, điểm số hoặc thông tin suy ra từ hoạt động học tập. Edge Function chỉ dùng lựa chọn
chưa hết hạn khi người dùng đã bật bộ nhớ; yêu cầu cụ thể trong câu hỏi hiện tại luôn được ưu tiên.
Bật/tắt Buddy ở cấp tài khoản được lưu riêng với tùy chọn bộ nhớ và xưng hô. Người dùng có thể thay
đổi tùy chọn này trong Cài đặt; Buddy không tự ghi lại tùy chọn tài khoản khi chưa có đăng nhập hợp lệ.

Tra cứu học liệu Buddy dùng mô tả bài học và các tệp đã lập chỉ mục trong khóa học được cấp quyền;
học sinh chỉ tìm thấy bài đã mở. Trong khung chat, gõ `@` để tìm tệp đã sẵn sàng, chọn một tệp rồi
hỏi riêng theo nội dung của tệp đó. Kết quả được giới hạn ở chỉ mục của tệp đã chọn, kèm tên nguồn và
vị trí trang/slide/sheet; nếu không có đoạn khớp, Buddy không tự chuyển sang tài liệu khác. Gemini
mặc định tắt trong luồng này. Người dùng có thể bật công tắc một lần để Gemini hỗ trợ khi tìm kiếm
nội bộ chưa đủ hoặc bật sau câu trả lời để hỏi lại ngay; công tắc tự tắt sau mỗi lần gửi. Khi cần,
câu hỏi và một số đoạn trích đã lập chỉ mục từ đúng tệp được gửi đến Gemini để tạo câu trả lời,
không gửi tệp gốc hay tài liệu khác. Việc này tách biệt với embedding ngữ nghĩa được bật riêng ở trên.
Nếu Gemini chưa được cấu hình, công tắc sẽ bị khóa và báo trạng thái; nếu Gemini không phản hồi hoặc
trả câu trả lời không có trích dẫn hợp lệ, Buddy chỉ hiển thị các trích đoạn đọc được. Đoạn OCR quá
nhiễu bị loại, và nếu không còn đoạn đủ rõ Buddy sẽ báo thay vì đưa văn bản lỗi ra câu trả lời.
Với câu hỏi tổng quát về nội dung, Buddy hiển thị một số trích đoạn
đầu đủ rõ của tài liệu đã lập chỉ mục. Áp dụng các migration
`20261213223000_buddy_resource_ingestion.sql`, `20261214000200_buddy_resource_ingestion_queue.sql`,
`20261214120000_buddy_resource_mentions.sql`, `20261214130000_buddy_resource_file_overview.sql` và
`20261215110000_buddy_resource_hybrid_search.sql`
trước khi triển khai frontend và Edge Function mới.
Văn bản từ DOCX, XLS/XLSX/CSV, PPTX, PDF có lớp văn bản, HTML và các tệp văn bản/code phổ biến
được trích xuất trong trình duyệt; PDF scan tối đa 20 trang và ảnh raster trong PPTX/DOCX tối đa 24
hình mỗi tệp được OCR tại chỗ. Âm thanh/video tối đa 10 phút mỗi tệp được tách lời thoại và, với
video, OCR tối đa 10 khung hình lấy cách nhau một phút. FFmpeg/WASM và Whisper đa ngôn ngữ chạy
trong trình duyệt; chỉ thư viện/mô hình được tải từ máy chủ phân phối, còn nội dung media không được
gửi đến dịch vụ AI hoặc máy chủ nhận dạng. Model được tải lần đầu và lưu cache trình duyệt. Chỉ các
đoạn trích và chỉ mục tìm kiếm được lưu trong bảng riêng có RLS trong Supabase; tệp gốc vẫn ở bucket
private. Liên kết web bên ngoài không được crawl hoặc lập chỉ mục; chỉ tệp HTML tải lên được hỗ trợ.
Các migration Buddy tài nguyên/lịch sử/tùy chọn tài khoản mới nhất phải đi cùng với
`supabase db push`; không áp dụng riêng từng migration trên cơ sở dữ liệu mới.
Các migration sau quản lý khôi phục tài khoản, trạng thái đăng nhập, tùy chọn tài khoản và giao diện
hệ thống; cần được áp dụng cùng chuỗi migration Buddy mới nhất:

```text
20261214140000_buddy_account_preference.sql
20261214150000_buddy_account_preference_rpcs.sql
20261214160000_password_recovery_account_lookup.sql
20261214162000_account_status_and_unique_email.sql
20261214170000_account_user_preferences.sql
20261214180000_login_appearance_settings.sql
20261214193000_system_appearance_overrides.sql
```

Luồng khôi phục mật khẩu kiểm tra email tồn tại và trạng thái khóa tài khoản mà không lộ thông tin vai
trò không cần thiết; hệ thống chặn email trùng trong Auth và hồ sơ. Giao diện đăng nhập có cấu hình
toàn hệ thống cho ADMIN cùng giao diện ghi đè theo tài khoản, với các giá trị được kiểm tra ở RPC.

Tệp mới ở định dạng hỗ trợ được ghi trạng thái chờ và upload kết thúc ngay; trình duyệt xử lý tuần tự
trong nền rồi lưu các đoạn trích vào Supabase. Khi giáo viên đóng trang giữa chừng, trạng thái chờ
được giữ lại và tiếp tục ở lần mở ứng dụng tiếp theo. Trong lúc chờ, Buddy chỉ có thể dùng nội dung
đã lập chỉ mục trước đó và metadata bài học; đoạn mới sẵn sàng sau khi trạng thái chuyển sang
**READY**. Giáo viên có thể bấm **Lập chỉ mục lại** cho tệp cũ; lỗi và giới hạn được hiển thị trong
thư mục học tập. Buddy chỉ truy xuất đoạn của bài đã xuất bản và đã mở theo RLS, kèm tên tệp cùng
trang, slide hoặc sheet làm citation. Trình tự rollout: kiểm tra cả hai migration trên staging, triển
khai migration, cập nhật frontend và kiểm thử quyền truy cập theo vai trò trước khi bật canary.

**AI Control Center** có quyền riêng `buddy_ai_governance_admins`, không tự cấp cho mọi tài khoản
ADMIN. Sau khi áp dụng migration, người vận hành cần cấp quyền cho đúng tài khoản ADMIN qua SQL
quản trị được kiểm soát (`insert into public.buddy_ai_governance_admins(user_id) values ('<auth.users.id>');`);
gỡ quyền bằng cách xóa dòng tương ứng. Các cờ trong giao diện chỉ có thể thu hẹp quyền do biến môi
trường triển khai đặt ra;
provider secrets không được hiển thị hoặc sửa tại đây. Nhật ký usage chỉ gồm request ID, provider/model,
task, latency và token, không gồm prompt hay user ID; dữ liệu được dọn sau 90 ngày. Chi phí chưa tính
cho đến khi bảng giá model được phê duyệt và cấu hình. Đánh giá hữu ích/chưa hữu ích chỉ được lưu khi
người dùng bấm chọn; bản ghi gắn với tài khoản để chống gửi lặp, không lưu nội dung câu hỏi và hết hạn
sau 90 ngày.

`supabase/config.toml` chứa cấu hình cơ bản cho Supabase CLI, không chứa thông tin xác thực của dự
án. Cấu hình kết nối frontend hiện được khai báo trong JavaScript; không đưa service-role key,
SMTP password hoặc bí mật phía máy chủ vào mã trình duyệt hay repository. Edge Function dùng các
biến môi trường Supabase phía máy chủ.

> **Nâng cấp từ phiên bản cũ:** nếu Storage còn tệp bài nộp trong bucket `educmind-submissions`,
> hãy xử lý các tệp này qua Supabase Storage API hoặc Dashboard trước khi áp dụng migration loại bỏ
> chức năng bài nộp tệp. Không xóa trực tiếp dữ liệu trong `storage.objects` bằng SQL.

## Cấu trúc dự án

```text
index.html
assets/                         Hình ảnh và âm thanh giao diện
css/                            Giao diện, bố cục và các màn hình
js/
  00-grade-config.js            Danh mục lớp/môn học phía giao diện
  02-state.js                   Trạng thái ứng dụng
  03-supabase.js                Kết nối Supabase và các lời gọi dữ liệu
  04-icons.js, 05-helpers.js, 06-shell.js, 08-theme.js
  09-render.js, 11-dialogs.js    Thành phần giao diện và điều hướng
  30/31/32/33/37/46              Xác thực, đăng nhập, avatar và bộ đọc tệp
  buddy/                        Màn chat, widget, lịch sử, resource picker và trạng thái Buddy
  db/
    01–06, 09–17                 Màn hình lớp, học liệu, bài tập, báo cáo, quản trị
    18-buddy.js                 Tương tác Buddy và AI Control Center
    19-buddy-resource-ingestion.js
                                Hàng đợi lập chỉ mục tài nguyên trong trình duyệt
  76-main.js                    Điểm khởi chạy; được nạp sau các module khác
  vendor/supabase-js.min.js      Supabase client được lưu trong repository
supabase/
  config.toml                    Cấu hình Supabase CLI
  functions/admin-actions/       Edge Function cho thao tác quản trị
  functions/buddy-chat/          Edge Function Buddy, runtime policy và công cụ truy xuất dữ liệu
  migrations/                    Lịch sử thay đổi schema, RPC, RLS và Storage
tests/
  buddy/
    authorization.test.mjs       Kiểm tra phân quyền và truy cập theo vai trò
    history.test.mjs             Kiểm tra lịch sử và xóa hội thoại
    ingestion.test.mjs           Kiểm tra trích xuất và hàng đợi lập chỉ mục
    provider.test.mjs            Kiểm tra provider Gemini và policy AI
    query.test.mjs               Kiểm tra truy vấn và retrieval
    resource-picker.test.mjs     Kiểm tra tìm và đính kèm tài nguyên
    view.test.mjs                Kiểm tra render và tài liệu hiển thị
```

`index.html` là nguồn chuẩn cho thứ tự nạp mã. Các module trong `js/db/` được nạp trước
`js/76-main.js`; khi thêm hoặc đổi thứ tự module, cần cập nhật entry point này.
`css/16-first-login-setup.css` chứa giao diện thiết lập lần đầu; `css/17-admin.css` chứa giao diện
quản trị và AI Control Center. Khi bổ sung stylesheet mới, nạp theo thứ tự ghi đè hợp lệ trong
`index.html` và kiểm tra theme sáng/tối cùng màn hình đăng nhập.

## Kiểm thử

Bộ kiểm thử Buddy dùng Node.js test runner và không yêu cầu bước build:

```bash
node --test tests/buddy/*.test.mjs
```

Chạy bộ kiểm thử sau mỗi thay đổi ở Edge Function, RPC, truy xuất học liệu hoặc pipeline lập chỉ mục.
Các migration, thay đổi giao diện và luồng đăng nhập vẫn cần được kiểm tra thêm trên trình duyệt với
Supabase staging trước khi triển khai production.

## Dữ liệu và bảo mật

- Hồ sơ, lớp, thành viên, nội dung, câu hỏi, bài tập, bài nộp, kết quả, thông báo và trạng thái quản
  trị được lưu trên Supabase. Một số tùy chọn giao diện và thông tin in báo cáo được lưu trong trình
  duyệt.
- Tùy chọn tài khoản như theme, avatar, nền, xưng hô, cài đặt lịch/báo cáo và âm thanh bài tập được
  lưu qua RPC `account_preferences_*` và bucket private `account-preference-files`.
- Row Level Security (RLS), RPC và Edge Function kiểm tra quyền ở backend. Việc ẩn nút trên giao
  diện không thay thế kiểm soát quyền ở cơ sở dữ liệu.
- Các bucket tài liệu và tệp đính kèm là private; quyền truy cập được kiểm soát bằng policy và URL
  ký hạn chế thời gian.
- Không đưa service-role key, mật khẩu, App Password hoặc token riêng tư vào frontend. Publishable
  key có thể được gửi tới trình duyệt; RLS phải được cấu hình đúng trước khi triển khai.
- Dữ liệu đang mở được cập nhật bằng Supabase Realtime; ứng dụng dùng polling làm phương án dự phòng
  khi Realtime không kết nối được.
z