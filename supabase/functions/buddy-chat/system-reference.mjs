const facts = {
  access: [
    'Học sinh chỉ tra cứu dữ liệu học tập của chính mình trong lớp đã tham gia.',
    'Giáo viên chỉ tra cứu lớp do mình phụ trách; dữ liệu học sinh được giới hạn trong lớp đó.',
    'Quản trị viên Buddy chỉ tra cứu các danh mục và số liệu tổng hợp được cho phép, không xem hồ sơ tài khoản riêng lẻ.',
  ],
  content: [
    'Học sinh chỉ xem nội dung đã xuất bản; phần mô tả bài học chỉ được đọc khi bài đã mở.',
    'Giáo viên quản lý nội dung trong lớp mình phụ trách, bao gồm cả bản nháp.',
    'Trạng thái mở bài và tài liệu gắn với bài được kiểm tra lại phía máy chủ trước khi trả lời.',
  ],
  assessment: [
    'Buddy có thể tóm tắt trạng thái nộp và số câu đúng đã được chấm trong phạm vi được phép.',
    'Học sinh chỉ xem câu hỏi bài tập sau khi bài được mở; câu trả lời tự do và đáp án chuẩn không được Buddy cung cấp.',
    'Lời nhắn phản hồi tự do trong bài nộp không nằm trong nguồn trả lời của Buddy.',
  ],
  learning: [
    'Tiến độ, mức nắm vững và lỗ hổng được tính từ bằng chứng học tập đã xác nhận, không suy ra từ lời người dùng kể trong chat.',
    'Ngưỡng nắm vững, mở bài, lỗ hổng và số câu luyện tập lấy từ cấu hình khóa học đang chọn.',
    'Giáo viên chỉ xem kết quả học tập của học sinh trong lớp mình phụ trách; học sinh chỉ xem dữ liệu của bản thân.',
  ],
  practice: [
    'Gợi ý luyện tập thích ứng có các loại ôn lại nội dung, luyện tập có mục tiêu và hoạt động nâng cao.',
    'Số câu của từng loại luyện tập lấy từ cấu hình khóa học; câu hỏi được chọn phía máy chủ từ ngân hàng câu hỏi phù hợp.',
    'Buddy chỉ tóm tắt số câu và kết quả phiên luyện tập; không đọc mã câu hỏi, đáp án hoặc câu trả lời của từng lượt.',
  ],
  sharing: [
    'Cấu hình chia sẻ nội dung được giới hạn theo lớp nguồn và giáo viên phụ trách lớp đó.',
    'Buddy có thể nêu lớp nhận, trạng thái chia sẻ và loại mục được chia sẻ; không trả mã lớp hoặc đường dẫn tệp.',
  ],
  backend: [
    'Trong truy vấn dữ liệu LMS, Gemini chỉ chọn một truy vấn trong danh mục được phép theo vai trò; backend mới đọc dữ liệu bằng bảng, cột và bộ lọc đã định nghĩa.',
    'Gemini không được cấp JWT, quyền truy cập cơ sở dữ liệu hoặc khả năng tạo và chạy SQL.',
    'Trong truy vấn LMS, câu hỏi gửi cho Gemini được chuẩn hóa và lọc; bản ghi học tập, email, mã định danh và câu trả lời không được gửi.',
    'Chỉ khi người dùng bật Gemini để hỏi đáp theo tài liệu, Buddy mới gửi câu hỏi và một số đoạn trích đã lập chỉ mục từ đúng tệp được chọn; không gửi tệp gốc.',
  ],
};

export function systemReference(section) {
  const rows = facts[section];
  return rows ? [...rows] : [];
}
