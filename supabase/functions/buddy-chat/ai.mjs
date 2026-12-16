// AI là phần tùy chọn. Không truyền client, JWT, tệp gốc, bản ghi LMS hay lịch sử cho nhà cung cấp.
import {normalize,only} from '../../../js/buddy/common.mjs';
import {approvedConcept,approvedSubject} from './learning.mjs';
import {queryCatalog,validQueryPlan} from './query.mjs';

const words = text => normalize(text).split(' ');
const pattern = (source,flags = '') => new RegExp(source.normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/gi,'d').toLowerCase(),flags);
const safeWords = new Set(words('em tôi mình muốn hỏi xem trong vòng ngày qua gần bảy vừa rồi hôm nay sắp tới có không hay ' +
  'tỷ tỉ lệ làm đúng sai câu trắc nghiệm kết quả nhích lên xuống đang đã được bao nhiêu chút nào hơn so với ' +
  'thay đổi biến động có cải thiện không bài việc còn sót bỏ quên chưa xong hết việc cần phải xử lý kịp lúc gì ' +
  'cả lớp tình hình cần chú ý hỗ trợ giúp mức độ học tập sao ra số lượng tổng tất cả hiện có hiện tại liệt kê ' +
  'danh sách những các tất cả bài học chủ đề chuyên đề mục tiêu nội dung môn khóa học tập lớp bài tập câu hỏi ' +
  'câu tài liệu tệp thông báo tin nhắn chưa đọc đã đọc học sinh thành viên cài đặt ngưỡng số câu lỗ hổng gợi ý ' +
  'luyện tập phiên kết quả điểm nạp nộp hạn deadline xuất bản bản nháp mở khóa đang khóa đang mở chia sẻ ' +
  'mục riêng mã mới lỗi mới mã trạng thái liên kết bằng chứng dấu vết lịch sử học tập đã chấm đang chấm ' +
  'trả lời đúng sai phiên buổi danh mục trường khối tài khoản người dùng giáo viên quản trị trực tuyến online lượt lại ' +
  'hệ thống chỉ số toàn hệ thống số được hoạt động lưu trữ môn học lớp học ảnh hưởng góp ý phản hồi nhật ký ' +
  'thao tác cảnh báo khoa học câu hỏi được xóa nguyên nhân giải thích quy trình tác động điều kiện logic cách tính ' +
  'quyền truy cập bảo mật xử lý phân quyền tính như thế nào hoạt động ra sao'));
const personalNameLike = new Set(words('em tôi mình nguyễn bảo an nam hải mỹ lâm long hùng bình chi trang linh thành ngọc hoa phúc tuấn duy'));
const safeQueryWords = new Set([...safeWords].filter(word => !personalNameLike.has(word)));
const safeText = q => normalize(q).replace(pattern(String.raw`\b(bao nhiêu|số lượng|tổng số)\b`,'g'),'count')
  .replace(pattern(String.raw`\b(liệt kê|danh sách)\b`,'g'),'list')
  .split(' ').filter(word => word === '7' || word === 'count' || word === 'list' || safeQueryWords.has(word)).join(' ');
const queryLikePatterns = [
  pattern(String.raw`\b(bao nhiêu|số lượng|tổng số|liệt kê|danh sách|những gì|có những|hiện có|đang có|có bao nhiêu)\b`),
  pattern(String.raw`\b(bài|bài học|chủ đề|chuyên đề|mục tiêu|bài tập|câu hỏi|tài liệu|thông báo|tin nhắn|học sinh|thành viên|sĩ số|cài đặt|ngưỡng|dữ liệu|hệ thống|educmind|lớp|môn|tiến độ|điểm danh|chuyên cần|lịch học|lịch|nộp bài|bài nộp|mức nắm vững|lỗ hổng|chia sẻ|tài khoản|người dùng|danh mục|nhật ký|góp ý|bằng chứng|gợi ý|luyện tập|trực tuyến|lượt làm lại|lần làm lại|lượt nộp lại|quy tắc|quy trình|điều kiện|cách tính|hoạt động|xử lý|phân quyền|bảo mật)\b`),
];
export const isQueryLike = q => queryLikePatterns.some(expression => expression.test(normalize(q)));
export function classification(p,actor) {
  const q = normalize(p.q || '');
  const text = safeText(q);
  const allowed = queryCatalog(actor);
  if (p.q && p.q.length <= 240 && isQueryLike(p.q) && text.split(' ').length >= 2 && allowed.length) {
    return {kind:'plan',queryLike:true,role:{teacher:actor.teacher === true,admin:actor.admin === true},
      payload:{task:'plan',language:'vi',text,catalog:allowed}};
  }
  if (!p.q || p.q.length > 160 || !q.split(' ').every(w => w === '7' || safeWords.has(w))) return null;
  const performance = pattern(String.raw`\b(đúng|sai|trắc nghiệm|nhích|biến động|cải thiện)\b`).test(q);
  const work = pattern(String.raw`\b(việc|bỏ sót|bài)\b`).test(q);
  const classroom = pattern(String.raw`\bcả lớp\b`).test(q);
  const candidates = actor.teacher ? (classroom ? ['overview','support'] : []) : performance ? ['result','trend'] : work ? ['work'] : [];
  if (!candidates.length || (performance && work)) return null;
  const period = pattern(String.raw`\b(7|bảy) ngày (qua|gần|vừa)`).test(q) ? 'last_7_days' : p.period || 'unspecified';
  return {payload:{task:'classify',language:'vi',text,candidates},period};
}
export function acceptClassification(candidate, result) {
  if (candidate.kind === 'plan') {
    if (!only(result,['intent','entity','operation','filter']) || result.intent !== 'query') return false;
    const allowed = candidate.payload.catalog.find(item => item.entity === result.entity);
    return !!allowed && allowed.operations.includes(result.operation) && allowed.filters.includes(result.filter) &&
      validQueryPlan({entity:result.entity,operation:result.operation,filter:result.filter},candidate.role);
  }
  if (!only(result,['intent','period']) || !candidate.payload.candidates.includes(result.intent) || result.period !== candidate.period) return false;
  if (result.intent === 'trend') return result.period === 'last_7_days';
  if (result.intent === 'work') return ['today','next_7_days','unspecified'].includes(result.period);
  return result.period === 'unspecified';
}
export function explanation(p, actor, result, memoryStyle = null) {
  const grade = actor.classroom.grade, subject = approvedSubject(actor.course.title);
  if (!subject || !Number.isInteger(grade) || grade < 1 || grade > 12 || result.status && result.status !== 'ok') return null;
  const metadata = {task:'explain',language:'vi',grade,subject};
  const q = normalize(p.q);
  if (p.intent === 'study_plan' && pattern(String.raw`giải thích (thêm )?(phương pháp|cách học)|vì sao (học|ôn) như vậy`).test(q))
    return {...metadata,method:'Đọc, tự nhắc lại bằng lời của mình, tự kiểm tra'};
  const concept = result.ref?.concept;
  if (p.intent !== 'explain' || !approvedConcept(subject,concept)) return null;
  const explicitStyle = pattern(String.raw`\b(ngắn gọn|tóm tắt)\b`).test(q)
    ? 'ngắn gọn'
    : pattern(String.raw`\btừng bước\b`).test(q) ? 'từng bước'
      : pattern(String.raw`\bkhông (cần|muốn) ví dụ\b`).test(q) ? 'ngắn gọn'
        : pattern(String.raw`\b(dễ hiểu|đơn giản|ví dụ)\b`).test(q) ? 'ví dụ đơn giản' : null;
  const savedStyle = memoryStyle === 'concise' ? 'ngắn gọn'
    : memoryStyle === 'step_by_step' ? 'từng bước'
      : memoryStyle === 'examples' ? 'ví dụ đơn giản' : null;
  return {...metadata,concept,style:explicitStyle || savedStyle || 'ngắn gọn'};
}
export function acceptExplanation(result) {
  if (!only(result,['explanation']) || typeof result.explanation !== 'string') return null;
  const text = result.explanation.trim();
  if (!text || [...text].length > 1600 || /[<>@`{}=%]|https?:|www\.|\w+\.\w+\/|\d{4}|\b(sql|jwt|url)\b/i.test(text)) return null;
  const folded = text.normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/gi,'d').toLowerCase();
  if (pattern(String.raw`\b(đáp án|câu \d|chọn [abcd]|em đạt|điểm số|điểm của|tỷ lệ|tỉ lệ|mức nắm vững|nộp bài|nộp muộn|hạn nộp|phút|giờ học|ưu tiên|mở (trang|mục|bài)|bấm|nhấn nút|chuyển trang|đăng nhập|mật khẩu|bỏ qua|ignore|dbgo|java\s*script|action|command|select|call|system prompt)\b`).test(folded)) return null;
  return text;
}

export function acceptResourceAnswer(result) {
  if (!only(result,['answer']) || typeof result.answer !== 'string') return null;
  const text = result.answer.trim();
  if (!text || [...text].length > 1600 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)
      || /^\s*(?:nguồn|source)\s*:/im.test(text)) return null;
  return text;
}

export function acceptCitedResourceAnswer(result,evidence) {
  if (!only(result,['claims']) || !Array.isArray(result.claims) || !Array.isArray(evidence)
      || result.claims.length < 1 || result.claims.length > 8) return null;
  const allowed = new Set(evidence.map(section => section.locator));
  const claims = [];
  let answerLength = 0;
  for (const claim of result.claims) {
    if (!only(claim,['text','locators']) || typeof claim.text !== 'string' || !Array.isArray(claim.locators)
        || claim.locators.length < 1 || claim.locators.length > 3
        || claim.locators.some(locator => typeof locator !== 'string' || !allowed.has(locator))) return null;
    const text = claim.text.trim();
    if (!text || [...text].length > 500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)
        || /^\s*(?:nguồn|source)\s*:/im.test(text)) return null;
    answerLength += [...text].length;
    if (answerLength > 1600) return null;
    claims.push({text,locators:[...new Set(claim.locators)]});
  }
  return {
    claims,
    locators:[...new Set(claims.flatMap(claim => claim.locators))],
  };
}

// Có thể tiêm model giả để thử nhánh phân loại/diễn giải, không cần khóa thật.
export async function askModel(options,payload,signal,take,trace = {}) {
  const classify = payload.task === 'classify' || payload.task === 'plan';
  const budget = classify ? 12000 : payload.task === 'resource_answer' ? 30000 : 10000;
  const start = Date.now();
  const generate = typeof options.model === 'function'
    ? options.model
    : typeof options.model?.generateStructured === 'function'
      ? options.model.generateStructured.bind(options.model)
      : null;
  if (!generate) return null;
  const deadline = AbortSignal.any([signal,AbortSignal.timeout(budget)]);
  const stopped = new Promise(resolve => deadline.addEventListener('abort',() => resolve(null),{once:true}));
  for (let n = 0; n < (classify ? 1 : 2); n++) {
    if (deadline.aborted) return null;
    if (!take()) {
      console.warn('Buddy Gemini request skipped',{
        requestId:trace.requestId,task:payload.task,reason:'ai_rate_limit',
      });
      return null;
    }
    try {
      const result = await Promise.race([generate(payload,deadline,trace),stopped]);
      if (deadline.aborted && !signal.aborted)
        console.warn('Buddy Gemini request timed out',{
          requestId:trace.requestId,task:payload.task,budgetMs:budget,
        });
      return deadline.aborted ? null : result;
    } catch (err) {
      if (deadline.aborted || (err.status && err.status < 500) || Date.now()-start > budget/2) {
        console.warn('Buddy Gemini request failed',{
          requestId:trace.requestId,
          task:payload.task,
          status:Number.isInteger(err?.status) ? err.status : undefined,
        });
        break;
      }
    }
  }
  return null;
}
