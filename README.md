# EducMind

EducMind là ứng dụng web hỗ trợ giáo viên tổ chức lớp học, xây dựng học liệu và bài tập, đồng thời
giúp học sinh theo dõi tiến độ học tập. Quản trị viên quản lý tài khoản, lớp học và thông tin dùng
chung của hệ thống.

Ứng dụng là website tĩnh viết bằng HTML, CSS và JavaScript thuần; dữ liệu, xác thực và phân quyền
được xử lý qua Supabase. Không có quy trình build frontend hoặc dữ liệu giả lập để chạy độc lập.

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

### Quản trị viên

- Xem tổng quan hệ thống; quản lý tài khoản, lớp học và danh mục khối, lớp, môn học.
- Mời tài khoản, khóa/mở khóa hoặc xóa tài khoản; chuyển lớp khi xử lý tài khoản giáo viên.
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
   hình bởi migration. Không chạy một migration đơn lẻ trên cơ sở dữ liệu mới.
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
  db/
    01–06, 09–17                 Màn hình lớp, học liệu, bài tập, báo cáo, quản trị
  76-main.js                    Điểm khởi chạy; được nạp sau các module khác
  vendor/supabase-js.min.js      Supabase client được lưu trong repository
supabase/
  config.toml                    Cấu hình Supabase CLI
  functions/admin-actions/       Edge Function cho thao tác quản trị
  migrations/                    Lịch sử thay đổi schema, RPC, RLS và Storage
```

`index.html` là nguồn chuẩn cho thứ tự nạp mã. Các module trong `js/db/` được nạp trước
`js/76-main.js`; khi thêm hoặc đổi thứ tự module, cần cập nhật entry point này.

## Dữ liệu và bảo mật

- Hồ sơ, lớp, thành viên, nội dung, câu hỏi, bài tập, bài nộp, kết quả, thông báo và trạng thái quản
  trị được lưu trên Supabase. Một số tùy chọn giao diện và thông tin in báo cáo được lưu trong trình
  duyệt.
- Row Level Security (RLS), RPC và Edge Function kiểm tra quyền ở backend. Việc ẩn nút trên giao
  diện không thay thế kiểm soát quyền ở cơ sở dữ liệu.
- Các bucket tài liệu và tệp đính kèm là private; quyền truy cập được kiểm soát bằng policy và URL
  ký hạn chế thời gian.
- Không đưa service-role key, mật khẩu, App Password hoặc token riêng tư vào frontend. Publishable
  key có thể được gửi tới trình duyệt; RLS phải được cấu hình đúng trước khi triển khai.
- Dữ liệu đang mở được cập nhật bằng Supabase Realtime; ứng dụng dùng polling làm phương án dự phòng
  khi Realtime không kết nối được.
