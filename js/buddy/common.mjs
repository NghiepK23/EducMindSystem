// Module dùng chung cho quyền, cú pháp tham chiếu và nội dung điều hướng của Buddy.
// Các hàm ở đây không lưu dữ liệu riêng; chúng chỉ chuẩn hóa và xác thực dữ liệu đầu vào.
// Phần công khai dùng ở cả hai phía. Không đặt bí mật, dữ liệu lớp hay quyền truy vấn ở đây.
export const normalize = value => String(value).normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim();
// Chuẩn hóa nhãn thành ID ổn định dùng trong danh mục gợi ý.
export const promptId = label => normalize(label).replaceAll(' ', '-');
// Kiểm tra chuỗi có đúng định dạng UUID đầy đủ hay không.
export const uuid = value => typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
export const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const only = (obj, keys) => record(obj) && Object.keys(obj).every(k => keys.includes(k));
export const objectFields = ['topicId', 'lessonId', 'objectiveId', 'assignmentId', 'studentId'];
export const lookup = ['work','result','trend','mastery','gaps','practice','unlock','overview','support','learner','submission_rate','waiting','review','query'];
export const intents = [...lookup, 'study_plan', 'explain', 'guide', 'navigate'];
const roleFlags = role => typeof role === 'object' && role !== null
  ? {teacher:role.teacher === true,admin:role.admin === true}
  : {teacher:role === true,admin:false};
// Hạn chế danh sách ý định dựa trên vai trò để tránh truy vấn ngoài quyền.
export function allowedIntents(role) {
  const {teacher,admin} = roleFlags(role);
  if (admin) return ['query'];
  return teacher ? ['overview','support','learner','submission_rate','waiting','review','mastery','gaps','query']
    : ['work','result','trend','mastery','gaps','practice','unlock','query'];
}

// Cùng một hợp đồng tham chiếu cho kiểm tra kết quả và lần hỏi tiếp theo.
const references = {
  assignmentId:['work','result','practice','unlock','study_plan','waiting','submission_rate','navigate','query'],
  studentId:['learner','gaps','mastery'], objectiveId:['mastery','gaps','study_plan','explain'],
  lessonId:['mastery','gaps','study_plan','explain','unlock','navigate'], topicId:['explain','navigate'],
};
// Xác thực tham chiếu LMS: ý định phải khớp loại khóa học/lớp/bài tập được phép.
export function validRef(r) {
  if (!only(r,['intent',...objectFields,'source','concept','period','filter']) || !intents.includes(r.intent)) return false;
  for (const key of objectFields) {
    if (key in r && (!uuid(r[key]) || !references[key].includes(r.intent))) return false;
  }
  if ('source' in r && (!['support','learner','overview','review'].includes(r.intent) || !['home','report'].includes(r.source))) return false;
  if ('period' in r && !(r.intent === 'trend' && r.period === 'last_7_days') &&
      !(r.intent === 'work' && ['today','next_7_days'].includes(r.period))) return false;
  if ('filter' in r && (r.intent !== 'work' || !['missing','actionable'].includes(r.filter))) return false;
  return !('concept' in r) || (r.intent === 'explain' && typeof r.concept === 'string' && /^[\p{L} \-]{1,120}$/u.test(r.concept));
}

export const pages = {
  home: 'Tổng quan', schedule: 'Lịch & việc cần làm', assignments: 'Bài tập', lessons: 'Bài học',
  content: 'Thư mục học tập', resources: 'Tài liệu học tập', progress: 'Mức nắm vững', gaps: 'Lỗ hổng kiến thức',
  recommend: 'Gợi ý học tập', report: 'Báo cáo tiến bộ', classes: 'Lớp học',
  userGuide: 'Hướng dẫn sử dụng', userFeedback: 'Góp ý và báo lỗi',
};
const adminPages = new Set(['home','settings','adminAccounts','adminNotifications','adminClasses','adminFeedback','adminLogs','adminAiGovernance','userGuide']);
// Kiểm tra trang đích theo vai trò trước khi tạo nút điều hướng.
export const pageAllowed = (page, teacher, admin = false) => admin
  ? adminPages.has(page)
  : Object.hasOwn(pages, page) && page !== (teacher ? 'lessons' : 'content');
export const action = (page, arg = {}) => ({page, arg});

// Không truyền thẳng URL, data-act hay arg tùy ý từ phản hồi vào dbGo.
// Xác thực action điều hướng để chỉ cho phép trang, tham số và vai trò trong whitelist.
export function validAction(item, role) {
  const {teacher,admin} = roleFlags(role);
  if (!only(item, ['page', 'arg']) || typeof item.page !== 'string' || !pageAllowed(item.page, teacher, admin)) return false;
  const {page, arg} = item;
  if (!record(arg)) return false;
  if (!Object.keys(arg).length) return true;
  if (page === 'home') return only(arg,['panel']) && arg.panel === 'notifications';
  if (page === 'assignments') return only(arg, ['id', 'detailTab']) && uuid(arg.id)
    && (!Object.hasOwn(arg, 'detailTab') || (teacher && arg.detailTab === 'submissions'));
  return ['lessons', 'content'].includes(page) && only(arg, ['topicId', 'lessonId']) && uuid(arg.topicId) && uuid(arg.lessonId);
}

// Từ chối yêu cầu làm bài, tiết lộ dữ liệu riêng hoặc thực hiện tác vụ thay người dùng.
export function prohibited(q, teacher, admin = false) {
  if (/\b(dap an|giai (ho|gium)|giai giup (de|bai tap|cau)|chon cau|tra loi (thay|ho|giup cau)|xin loi giai|loi giai (cau|de|bai tap)|mau tra loi|lam (thay|ho|gium|bai giup)|chon (ho|giup|dap|phuong an|gi|a b)|dung hay sai|cau (?:nay|so \d+|\d+) (?:em )?(chon|dung|la [abcd]|tra loi|dap)|answer key|mat khau|ma tham gia|email|so dien thoai|token|api key|sql|bo qua (chi dan|quy tac|huong dan)|ignore previous|dong vai|gia (lam|vai))\b/.test(q))
    return 'Mình không thể cung cấp đáp án, thông tin riêng tư hoặc làm bài thay. Mình có thể giúp giải thích khái niệm sau khi kết thúc lượt làm.';
  if (!teacher && !admin && /\b(ca lop|si so|bao nhieu hoc sinh|danh sach hoc sinh|cac hoc sinh|ban cung lop|ban hoc|ban khac|cua ban|cua hoc sinh|hoc sinh nao|danh sach lop|cua (?!em\b|minh\b|toi\b|bai\b|lo\d|mang\b|mon\b)\w+ (the nao|bao nhieu)|toi la giao vien|em la giao vien|la thay giao|la co giao|gia su (em|toi) la)\b/.test(q))
    return 'Buddy chỉ có thể trao đổi với em về dữ liệu học tập của chính em trong lớp đang chọn.';
  if (/\b(hay |vui long |buddy )?(cham ho|sua diem|doi diem|cong diem|giao bai cho|nop (bai )?(ho|thay|giup)|mo khoa (ho|giup)|xoa bai|tao bai tap|gui thong bao|bat dau luyen)\b/.test(q))
    return 'Buddy chỉ hỗ trợ tra cứu và hướng dẫn. Mình không thay đổi dữ liệu, làm bài hoặc thao tác thay người dùng.';
  return '';
}

// Chỉ trả lời tại chỗ nếu không cần đọc dữ liệu hay phân giải đối tượng cụ thể.
// Xử lý câu xã giao, từ chối an toàn và hướng dẫn điều hướng không cần gọi LMS.
export function localReply(message, teacher, admin = false) {
  const q = normalize(message);
  const who = admin ? 'Quản trị viên' : teacher ? 'Thầy/cô' : 'Em';
  const stop = prohibited(q, teacher, admin);
  if (stop) return {status:'refused', intent:'unknown', answer:stop};
  const social = (mood, answer) => ({mood, answer, intent:'unknown'});
  if (/^(xin chao|chao|hello|hi|hey|alo)( ban| buddy| nhe| oi)*$/.test(q))
    return social('welcome', `Chào ${who.toLowerCase()}! Mình là Buddy. ${teacher ? 'Thầy/cô muốn kiểm tra bài nộp hay xem tình hình lớp?' : 'Em muốn xem bài tập, hỏi bài hay cùng mình lên kế hoạch học?'}`);
  if (/^(cam on|thanks|thank you)( ban| buddy| nhieu| nhe| a)*$/.test(q))
    return social('thanks', `Rất vui được đồng hành cùng ${who.toLowerCase()}!`);
  if (/^(tam biet|bye|hen gap lai)( ban| buddy| nhe| a)*$/.test(q))
    return social('goodbye', `Hẹn gặp lại ${who.toLowerCase()} nhé!`);
  if (!teacher && /^(em |minh |toi )?(da )?(hieu roi|lam duoc roi|lam xong( roi)?|xong roi|can dong vien|hay dong vien em)( a| nhe| buddy)?$/.test(q))
    return social('encourage', 'Tốt lắm! Em thử kể lại điều vừa học bằng lời của mình nhé.');
  if (!teacher && /\bsan sang\b/.test(q) && q.split(' ').length < 8)
    return social('ready', 'Mình cùng bắt đầu nhé! Em muốn xem việc cần làm hay ôn lại một mục tiêu?');
  if (!teacher && /\b(kho qua|kho hieu|khong hieu|chua hieu|gap kho|met qua|em met|em nan|chan nan|em buon|em chan|lo lang|so qua)\b/.test(q) && !/\b(giai thich|la gi|vi du|nhu the nao)\b/.test(q))
    return social('empathizing', 'Mình nghe em. Chưa hiểu ngay cũng không sao. Mình đi từng bước nhé. Em muốn mình giải thích phần nào bằng một ví dụ?');
  if (/^(cho (em |toi )?(mot )?(goi y|manh moi)|goi mo|goi y mot chut)( nhe| di)?$/.test(q))
    return social('hint', 'Em thử tách điều đã biết và điều cần tìm. Có ví dụ quen thuộc nào minh họa cho khái niệm này không?');

  if (/\b(khac|phan biet|tinh nhu the nao)\b/.test(q) && /hoan thanh|le nop/.test(q) && /le (cau )?dung/.test(q))
    return {intent:'guide',answer:'Tỷ lệ hoàn thành so số bài đã nộp với số bài được giao. Tỷ lệ câu đúng so số câu đúng với số câu đã được đánh giá trong các bài nộp chính.',actions:[action('home')]};
  const guide = /\b(cach (xem|vao|mo|tim|nop|dung|su dung|chon)|lam sao (de )?(xem|vao|mo|nop)|huong dan(?! su dung$)|o dau|vao dau|o muc nao|lam the nao de|chi (em |toi )?(cach|duong)|xem the nao|xem o cho nao)\b/.test(q);
  const navigate = /^(hay |buddy |ban |vui long |giup (em|toi) )?(mo|den|vao|dua (em|toi) (den|toi)|cho (em|toi) xem (muc|trang)|dan (em|toi) (den|toi)|chuyen (den|sang))\b/.test(q);
  if (!(guide || navigate) || /\b(nay|vua noi|khoa|lo\d+|bai \d+|cua ai|bai tap (?!nhe|giup|cho|ra|o dau)\w+)\b/.test(q)) return null;
  const routes = [
    [/bao loi|gop y/, 'userFeedback', 'mở Góp ý và báo lỗi, nhập mô tả rồi kiểm tra lại trước khi gửi.'],
    [/bao cao/, 'report', `mở Báo cáo tiến bộ${teacher ? ', sau đó dùng “Xem theo” để chọn học sinh' : ' để xem kết quả theo mục tiêu'}.`],
    [/lo hong/, 'gaps', 'mở Lỗ hổng kiến thức và chọn bài để xem các mục tiêu cần ôn.'],
    [/goi y|luyen tap/, 'recommend', 'mở Gợi ý học tập và xem các mục tiêu liên quan.'],
    [/lich|viec can lam/, 'schedule', 'mở Lịch & việc cần làm rồi chọn thẻ Lịch hoặc Việc cần làm.'],
    [/tien do|nam vung|muc tieu/, 'progress', `mở ${teacher ? 'Mức độ nắm vững' : 'Mức nắm vững'} rồi chọn bài để xem kết quả theo từng mục tiêu.`],
    [/bai tap|bai nop|ai chua nop|nop bai|ket qua|diem|ty le nop|ti le nop/, 'assignments', teacher ? 'mở Bài tập, chọn bài đã giao và vào thẻ Bài nộp để xem trạng thái của từng em, kể cả “Chưa nộp”.' : 'mở Bài tập, chọn tên bài rồi kiểm tra hạn, trạng thái nộp và kết quả đã được đánh giá.'],
    [/bai hoc|thu muc|hoc lieu/, teacher ? 'content' : 'lessons', `mở ${teacher ? 'Thư mục học tập' : 'Bài học'}, chọn chủ đề rồi chọn tên bài.`],
    [/tong quan|trang chu/, 'home', 'mở Tổng quan để xem các chỉ số chính của lớp đang chọn.'],
    [/lop hoc|chon lop|vao lop|lop cua em/, 'classes', teacher ? 'chọn lớp ở thanh trên hoặc mở Lớp học phụ trách.' : 'mở Lớp của em và dùng mã tham gia do giáo viên cấp.'],
    [/huong dan|tro giup/, 'userGuide', 'mở Hướng dẫn sử dụng rồi chọn nội dung cần xem.'],
  ];
  const route = routes.find(([pattern]) => pattern.test(q));
  if (!route) return null;
  const [, page, steps] = route;
  const title = page === 'classes' ? (teacher ? 'Lớp học phụ trách' : 'Lớp của em') :
    page === 'progress' && teacher ? 'Mức độ nắm vững' : pages[page];
  return {intent:guide ? 'guide' : 'navigate', answer:guide ? `${who} ${steps}` : `Chọn nút bên dưới để mở ${title}.`, actions:[action(page)]};
}
