/* EducMind · js/db/17-user-support.js
   Các trang hỗ trợ của người dùng: gửi góp ý/báo lỗi kèm tệp và hướng dẫn thao tác
   theo từng vai trò. Tệp được kiểm tra dung lượng, loại MIME rồi tải lên trước khi ghi bản ghi góp ý. */

DB_PAGES.userFeedback = {
  title: 'Góp ý và báo lỗi',
  sub: 'Gửi câu hỏi, đề xuất hoặc báo lỗi trực tiếp đến quản trị viên.',
  noClass: true,
  load() {
    if (!dbIsTeacher() && !dbIsStudent()) throw new Error('Chức năng này chỉ dành cho giáo viên và học sinh.');
    return {};
  },
  view() {
    return `<section class="panel db-user-feedback-panel">
      <div class="db-user-feedback-heading">
        <h2>Góp ý và báo lỗi</h2>
        ${dbInfo('Mô tả rõ vấn đề hoặc đề xuất của bạn. Quản trị viên có thể xem nội dung và tệp đính kèm.', 'Hướng dẫn gửi góp ý')}
      </div>
      <form class="db-admin-broadcast db-user-feedback-form" data-act="submitUserFeedback" novalidate>
        <label class="db-admin-broadcast-wide">Tiêu đề<input name="title" maxlength="200" required></label>
        <label class="db-admin-broadcast-wide">Nội dung<textarea name="content" rows="5" maxlength="5000" required></textarea></label>
        <label class="db-admin-broadcast-wide">Tệp đính kèm<input name="attachment_files" type="file" multiple accept="image/*,audio/*,video/*"></label>
        <p class="muted db-admin-broadcast-wide">Tối đa ${DB_ADMIN_NOTIFICATION_MAX_FILES} ảnh, âm thanh hoặc video; tổng dung lượng không quá 50 MB.</p>
        ${dbFormError()}
        <button type="submit" class="btn primary">Gửi phản hồi</button>
      </form>
    </section>`;
  },
};

DB_PAGES.userGuide = {
  title: 'Hướng dẫn sử dụng',
  sub: 'Hướng dẫn theo vai trò của bạn trong EducMind.',
  noClass: true,
  load() {
    if (!dbIsTeacher() && !dbIsStudent() && !dbIsAdmin()) throw new Error('Chức năng này chỉ dành cho tài khoản EducMind.');
    return {};
  },
  view() {
    const teacher = dbIsTeacher();
    const admin = dbIsAdmin();
    const sections = admin ? [
      ['Tổng quan hệ thống', `<p>Mở <b>Tổng quan</b> để xem tài khoản, lớp học, học liệu và cảnh báo toàn hệ thống. Các thẻ tổng quan là điểm vào nhanh đến trang quản trị liên quan.</p>`],
      ['Quản lý tài khoản', `<p>Trong <b>Tài khoản</b>, xem danh sách tài khoản, trạng thái hoạt động, vai trò và khóa/mở khóa tài khoản khi cần. Chỉ thực hiện thay đổi sau khi xác nhận chính xác tài khoản mục tiêu.</p>`],
      ['Quản lý lớp học', `<p>Trong <b>Lớp học</b>, xem trạng thái lớp, thành viên và cấu hình liên quan. Có thể khóa hoặc mở khóa lớp để kiểm soát quyền truy cập toàn hệ thống.</p>`],
      ['Thông báo và phản hồi', `<ol><li>Mở <b>Gửi thông báo</b> để tạo thông báo theo vai trò hoặc gửi đến tài khoản cụ thể.</li><li>Kiểm tra tiêu đề, người nhận và tệp đính kèm trước khi gửi.</li><li>Mở <b>Gợi ý và phản hồi</b> để xem góp ý hoặc báo lỗi do người dùng gửi.</li></ol>`],
      ['Nhật ký và kiểm tra an toàn', `<p>Trong <b>Nhật ký</b>, xem hoạt động quản trị và đối chiếu thời gian, tài khoản, hành động và kết quả. Không chia sẻ nhật ký chứa thông tin người dùng ra ngoài phạm vi vận hành.</p>`],
      ['AI Control Center', `<p>Mở <b>AI Control Center</b> để xem trạng thái chính sách Buddy, số liệu sử dụng 30 ngày và lịch sử phiên bản. Chỉ lưu chính sách mới kèm lý do thay đổi; khôi phục một phiên bản luôn tạo phiên bản mới thay vì ghi đè.</p>`],
      ['Cài đặt tài khoản', `<p>Mở <b>Cài đặt</b> để tùy chỉnh giao diện, ảnh nền và thông tin cá nhân. Danh xưng Buddy nên được thiết lập phù hợp vai trò quản trị để Buddy không gọi nhầm.</p>`],
    ] : teacher ? [
      ['Thiết lập tài khoản, lớp và môn học', `<p>Chọn lớp ở thanh trên để chuyển giữa các lớp. Trong <b>Tài khoản</b>, hoàn tất lớp và môn học để mở các công cụ dành cho giáo viên. Mục <b>Lớp học phụ trách</b> dùng để tạo lớp, quản lý mã tham gia và theo dõi thành viên.</p>`],
      ['Tổ chức nội dung học tập', `<p>Mở <b>Thư mục học tập</b> để tạo chủ đề, bài học, mục tiêu và tài liệu. Sắp xếp mục tiêu theo bài học để hệ thống có thể tổng hợp kết quả và gợi ý học tập chính xác.</p>`],
      ['Tạo và xuất bản bài tập', `<ol><li>Mở <b>Bài tập</b>, tạo bài mới và nhập tiêu đề, hướng dẫn, hạn nộp.</li><li>Chọn câu hỏi từ ngân hàng hoặc nhập từ tệp; dùng bộ lọc và nút chọn tất cả để thao tác nhanh.</li><li>Xem trước nội dung, kiểm tra câu hỏi và sau đó chọn <b>Xuất bản</b> để học sinh nhận bài.</li></ol>`],
      ['Theo dõi bài nộp và tiến độ', `<p>Trong <b>Bài tập</b>, mở bài đã giao để xem bài nộp. Câu tự luận ngắn cần được giáo viên đánh dấu đúng hoặc chưa đúng. Các mục <b>Mức độ nắm vững</b>, <b>Lỗ hổng kiến thức</b>, <b>Gợi ý học tập</b> và <b>Báo cáo tiến bộ</b> giúp theo dõi kết quả theo mục tiêu.</p>`],
      ['Nhận hỗ trợ', `<p>Dùng <b>Thông báo</b> trên thanh trên để đọc tin nhắn từ quản trị viên. Chọn <b>Góp ý và báo lỗi</b> để gửi tiêu đề, mô tả và tệp minh họa; chọn <b>Hướng dẫn sử dụng</b> để xem lại các bước này.</p>`],
    ] : [
      ['Tham gia lớp học', `<p>Mở <b>Lớp học</b> để tham gia bằng mã do giáo viên cung cấp. Nếu chưa thấy lớp hoặc nội dung, hãy kiểm tra bạn đã tham gia đúng lớp và liên hệ giáo viên.</p>`],
      ['Học bài và xem tài liệu', `<p>Mở <b>Bài học</b>, chọn chủ đề rồi mở bài cần học. Đọc nội dung và tài liệu đính kèm trước khi làm các nhiệm vụ liên quan.</p>`],
      ['Làm bài tập', `<ol><li>Mở <b>Bài tập</b> và chọn bài còn hạn.</li><li>Đọc kỹ hướng dẫn và từng câu hỏi; kiểm tra câu trả lời trước khi chốt hoặc nộp bài.</li><li>Mở lại bài tập để xem trạng thái, kết quả và nhận xét của giáo viên khi có.</li></ol>`],
      ['Xem kết quả và luyện tập', `<p>Các mục <b>Mức nắm vững</b>, <b>Lỗ hổng kiến thức</b>, <b>Gợi ý học tập</b> và <b>Báo cáo tiến bộ</b> giúp bạn biết nội dung nào đã vững và cần ôn thêm. Làm theo gợi ý để tiếp tục luyện tập.</p>`],
      ['Nhận hỗ trợ', `<p>Dùng <b>Thông báo</b> trên thanh trên để đọc tin nhắn từ giáo viên hoặc quản trị viên. Chọn <b>Góp ý và báo lỗi</b> để mô tả vấn đề, kèm ảnh hoặc video nếu cần; không gửi mật khẩu hay thông tin đăng nhập.</p>`],
    ];
    return `<section class="panel db-user-guide-panel">
      <h2>Hướng dẫn dành cho ${admin ? 'quản trị viên' : teacher ? 'giáo viên' : 'học sinh'}</h2>
      <p class="muted">Chọn từng mục để xem hướng dẫn chi tiết.</p>
      <div class="db-user-guide-sections">${sections.map(([title, content], index) => `<details${index === 0 ? ' open' : ''}>
        <summary>${title}</summary><div class="db-user-guide-content">${content}</div>
      </details>`).join('')}</div>
    </section>`;
  },
};

DB_ACT.submitUserFeedback = (form) => dbRun(form, async (values) => {
  if (!dbIsTeacher() && !dbIsStudent()) throw new Error('Chức năng này chỉ dành cho giáo viên và học sinh.');
  const title = String(values.title || '').trim();
  const content = String(values.content || '').trim();
  const files = [...(form.querySelector('[name="attachment_files"]')?.files || [])];
  if (!title || title.length > 200) throw new Error('Tiêu đề phải có từ 1 đến 200 ký tự.');
  if (!content || content.length > 5000) throw new Error('Nội dung phải có từ 1 đến 5000 ký tự.');
  if (files.length > DB_ADMIN_NOTIFICATION_MAX_FILES) throw new Error(`Tối đa ${DB_ADMIN_NOTIFICATION_MAX_FILES} tệp đính kèm.`);
  if (files.some((file) => !dbAdminNotificationMime(file))) throw new Error('Chỉ hỗ trợ ảnh, âm thanh và video.');
  if (files.some((file) => file.size <= 0)) throw new Error('Tệp đính kèm không được để trống.');
  if (files.reduce((sum, file) => sum + file.size, 0) > DB_ADMIN_NOTIFICATION_MAX_SIZE) throw new Error('Tổng dung lượng tệp đính kèm tối đa 50 MB.');

  const feedbackId = crypto.randomUUID();
  const uploadedPaths = [];
  try {
    const attachments = [];
    for (const file of files) {
      const mimeType = dbAdminNotificationMime(file);
      const safeName = file.name.normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '').slice(0, 120) || 'media';
      const path = `${String(DB.me.id).toLowerCase()}/${feedbackId}/${crypto.randomUUID()}-${safeName}`;
      await dbCall(EducMindDB.uploadUserFeedbackFile(path, file, mimeType));
      uploadedPaths.push(path);
      attachments.push({
        kind: mimeType.split('/')[0],
        storage_path: path,
        file_name: file.name.slice(0, 200),
        mime_type: mimeType,
        size: file.size,
      });
    }
    await dbCall(EducMindDB.submitUserFeedback(feedbackId, title, content, attachments));
  } catch (error) {
    if (uploadedPaths.length) {
      try {
        await dbCall(EducMindDB.removeUserFeedbackFiles(uploadedPaths));
      } catch (cleanupError) {
        throw new Error(`${error.message || error} Không dọn được tệp đã tải lên: ${cleanupError.message || cleanupError}`);
      }
    }
    throw error;
  }
}, 'Đã gửi góp ý đến quản trị viên.');
