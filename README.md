# EducMind — Hệ thống quản lý dạy và học

EducMind là ứng dụng web quản lý lớp học, nội dung, bài tập, bài kiểm tra, tiến độ học tập và báo cáo.
Dự án chạy hoàn toàn bằng HTML, CSS và JavaScript thuần; không có bước build hay package manager.
Supabase cung cấp PostgreSQL, xác thực, REST/RPC, Realtime và Storage.

Giao diện hỗ trợ khối lớp **3 đến 12**. Giáo viên có thể quản lý chủ đề, bài học, mục tiêu, tài liệu,
lớp học, bài tập, ngân hàng câu hỏi, bài kiểm tra và báo cáo. Học sinh có thể vào lớp, xem tài liệu,
nộp bài, làm bài kiểm tra, luyện tập và theo dõi kết quả của mình.

## Công nghệ và thư viện

- **Frontend:** HTML5, CSS3, JavaScript thuần.
- **Backend:** Supabase (PostgreSQL, Auth, REST/RPC, Storage, Realtime).
- **Supabase JavaScript:** ghim trong `js/vendor/supabase-js.min.js`.
- **Excel/CSV:** SheetJS tải từ CDN khi cần đọc tệp; trang có bộ đọc .xlsx/.xls/.csv dự phòng
  bằng mã JavaScript để giảm phụ thuộc mạng.
- **Word:** Mammoth tải từ CDN để đọc .docx; trang cũng có bộ đọc/suy ra nội dung Office dự phòng
  cho một số trường hợp.
- **Xuất báo cáo:** mã trong ứng dụng tự tạo tệp Excel OOXML và Word/HTML để tải xuống; không cần
  thư viện build.
- **Không có** `package.json`, React/Vue/Angular, lệnh build hoặc thư mục build.

Do thư viện Excel và Word được nạp từ CDN trong `index.html`, khi tải trang ngoài mạng, phần đọc
Excel/Word có thể cần kết nối mạng. Tệp Supabase client thì được lưu trực tiếp trong repository.

## Chạy website

Trang là ứng dụng tĩnh. Dùng một máy chủ tệp bất kỳ để nạp các tệp JavaScript theo thứ tự trong
`index.html`, ví dụ:

```bash
python3 -m http.server 5500
# hoặc
npx serve -l 5500
```

Sau đó mở `http://localhost:5500/`. Có thể dùng Live Server trong VS Code bằng cách mở
`index.html` và chạy **Open with Live Server**.

Để đổi sang cổng hoặc tên miền khác, phải cập nhật URL website trong Supabase Auth.
Repository hiện không khai báo `site_url`/redirect trong `supabase/config.toml`; cấu hình Auth
được lưu trong dự án Supabase đang kết nối.

## Kết nối Supabase

Cấu hình Supabase hiện tại nằm trong `js/03-supabase.js`:

```javascript
const SUPABASE_URL = 'https://jzjaxxhvhfzjkinbbuxf.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'khóa publishable công khai';
```

Chỉ dùng publishable key trong trình duyệt. Không đặt service role key, App Password hoặc khóa bí mật
của nhà cung cấp AI trong mã frontend.

Để triển khai dự án mới:

1. Tạo một dự án Supabase.
2. Chạy lần lượt toàn bộ migration trong `supabase/migrations/` theo thứ tự thời gian trong tên tệp.
   Có thể dùng Supabase SQL Editor hoặc CLI:

   ```bash
   supabase db push
   ```

3. Sửa `SUPABASE_URL` và `SUPABASE_PUBLISHABLE_KEY` trong `js/03-supabase.js`.
4. Trong Supabase Authentication, cấu hình URL website và redirect của môi trường chạy ứng dụng.
5. Cho phép/giữ hai Storage bucket do migration tạo:
   - `educmind-resources`: tài liệu bài học.
   - `educmind-submissions`: tệp bài nộp.

`supabase/config.toml` hiện chỉ chứa `project_id = "educmind"`; nó không chứa cấu hình Auth URL,
SMTP, AI key hoặc khóa bí mật.

## Cấu trúc mã nguồn

```text
index.html                         Điểm vào và thứ tự nạp CSS/JavaScript
css/
  01-base.css … 14-educmind-system.css
js/
  00-grade-config.js               Dải khối lớp 3–12
  02-state.js … 74-data-exchange.js Mã giao diện, dữ liệu cục bộ, nhập/xuất và tích hợp
  db/                              Adapter và trang dữ liệu Supabase
  76-main.js                       Khởi tạo ứng dụng
  vendor/supabase-js.min.js        Supabase client ghim trong repo
supabase/
  migrations/                      Migration SQL nguồn cho cơ sở dữ liệu
  config.toml                      Cấu hình Supabase CLI cơ bản
assets/
  student-characters.png           Hình nhân vật dùng trong giao diện
```

Các tệp JavaScript được nạp theo số thứ tự, nhưng có một số ngoại lệ được cố ý đặt trước/sau để
bọc hoặc khởi tạo trạng thái. `index.html` là nguồn chuẩn cho thứ tự nạp thực tế.
Các màn hình nằm trong `js/db/` nạp sau phần giao diện dùng chung và trước `js/76-main.js`.

Thay đổi dải khối lớp tại `js/00-grade-config.js`. Nếu thay giới hạn trong mã, phải tạo migration
mới để cập nhật ràng buộc cơ sở dữ liệu; không chỉnh migration đã triển khai.

## Tài khoản và phân quyền

- Hệ thống dùng tài khoản Supabase Auth thật, xác nhận email và vai trò **TEACHER** hoặc **STUDENT**.
- Khi tạo tài khoản giáo viên, hệ thống có thể yêu cầu nhập hoặc bổ sung tên lớp và môn học.
- Giáo viên nhận/nhập mã lớp để quản lý học sinh.
- Học sinh có thể đăng ký bằng email, xác nhận tài khoản rồi vào lớp bằng mã lớp.
- Giáo viên cũng có thể tạo trực tiếp tài khoản học sinh trong trang lớp và đặt mật khẩu ban đầu.
- RLS và các RPC trong migration kiểm tra quyền cho thao tác trên cơ sở dữ liệu.
- Hồ sơ, lớp, thành viên, chủ đề, bài học, bài nộp, câu hỏi, điểm và thông báo được lưu trên
  Supabase thay vì lưu làm dữ liệu chính trong trình duyệt.

## Tính năng hiện có

### Giáo viên

- Tạo và quản lý lớp; đổi tên, khối, năm học và môn học; tạo lại hoặc thu hồi mã lớp.
- Thêm học sinh bằng email/mã lớp hoặc tạo tài khoản học sinh trực tiếp.
- Tạo khóa học, chủ đề, bài học, mục tiêu học tập.
- Tải tài liệu bài học lên Storage và thêm liên kết; hỗ trợ xem trước nội dung đa phương tiện,
  tài liệu PDF/ảnh/Office và mã nguồn theo khả năng của trình duyệt.
- Tạo bài tập theo tệp/văn bản hoặc bài tập câu hỏi.
- Cấu hình rubric, chấm theo từng tiêu chí, cho phép nộp lại và cấp thêm lượt làm.
- Quản lý ngân hàng câu hỏi gồm **7 dạng**:
  một lựa chọn, nhiều lựa chọn, đúng/sai, điền khuyết, ghép đôi, trả lời ngắn và tự luận.
- Nhập câu hỏi/học sinh/mục tiêu từ Excel, CSV hoặc DOCX; xuất dữ liệu Excel/Word.
- Tạo bài kiểm tra, gắn câu hỏi, đặt cửa sổ mở/đóng, thời gian làm bài và số lượt.
- Chấm tự động một phần cho câu khách quan, chấm tay/chấp nhận kết quả đề xuất cho câu mở.
- Cấu hình mở bài tuần tự trong khóa học; theo dõi lịch, hạn nộp và việc cần làm.
- Xem tiến độ từng học sinh, mức nắm vững, lỗ hổng kiến thức và gợi ý luyện tập.
- Xuất báo cáo Excel/Word và bản in báo cáo.
- Xóa mềm chủ đề/bài học/bài tập/câu hỏi, xem thùng rác, khôi phục hoặc xóa vĩnh viễn theo
  migration xử lý phụ thuộc.
- Nhận thông báo; Realtime có cơ chế fallback polling.

### Học sinh

- Đăng ký vào lớp bằng mã; xem khóa học, chủ đề, bài học, mục tiêu và tài liệu đã xuất bản.
- Nộp/nộp lại bài tập bằng văn bản hoặc tệp; xem điểm, nhận xét và rubric.
- Làm bài kiểm tra có đồng hồ, tự lưu và tự nộp khi hết thời gian.
- Xem tiến độ, mức nắm vững, lỗ hổng kiến thức, gợi ý luyện tập và báo cáo cá nhân.
- Nhận thông báo; dữ liệu và trạng thái lượt làm được đồng bộ qua Supabase.

## Chấm bài và trợ năng học tập

Ứng dụng có luồng “đề xuất chấm” trong giao diện giáo viên:

- Câu khách quan có thể được chấm tự động.
- Câu tự luận/trả lời ngắn được ước lượng bằng so khớp từ khóa và độ dài nội dung trong mã
  frontend; kết quả này là đề xuất, không phải quyết định cuối cùng.
- Giáo viên xem lại, sửa điểm/nhận xét rồi xác nhận. Điểm chính thức được ghi sau khi xác nhận.
- Dự án không còn màn hình tạo câu hỏi bằng AI/Gemini; các migration mới đã vô hiệu hóa các RPC,
  bảng và thông tin khóa AI phục vụ sinh câu hỏi.
- Các thuật toán phân tích mức nắm vững, lỗ hổng và gợi ý luyện tập chạy trong ứng dụng và được
  bổ sung bằng dữ liệu/bằng chứng lưu trên Supabase.

## Tính năng bảo mật của backend

- Các thay đổi quan trọng đi qua Supabase RPC để kiểm tra quyền và ghi trong giao dịch.
- Tạo lớp, vào lớp, tạo tài khoản học sinh, bắt đầu/nộp bài kiểm tra, cấp lượt làm và thùng rác
  có RPC tương ứng.
- Server time được dùng cho đồng hồ và hạn nộp.
- RLS áp dụng cho bảng dữ liệu; dữ liệu do trigger/RPC quản lý không cho người dùng ghi trực tiếp.
- Tệp tài liệu và bài nộp được lưu trong Storage với policy do migration cấu hình.

## Gửi email xác nhận bằng Gmail

Supabase Auth vẫn tạo tài khoản, phát hành và kiểm tra mã OTP. Gmail chỉ là SMTP gửi thư.
Không gửi mật khẩu qua email hoặc lưu App Password trong frontend.

1. Bật xác minh 2 bước của Gmail và tạo App Password.
2. Trong Supabase Dashboard mở **Authentication → SMTP Settings**, bật custom SMTP:
   - Host: `smtp.gmail.com`
   - Port: `587`
   - Username: địa chỉ Gmail đầy đủ
   - Password: App Password
   - Sender email: chính Gmail đã xác thực
   - Sender name: `EducMind`
3. Trong **Authentication → Email Templates**, đặt template xác nhận đăng ký và đặt lại mật khẩu
   sử dụng `{{ .Token }}` để hiển thị mã OTP.
4. Giữ bật xác nhận email và kiểm tra rate limit của Supabase/Gmail.
5. Không lưu App Password trong repository, `supabase/config.toml` hoặc JavaScript trình duyệt.
