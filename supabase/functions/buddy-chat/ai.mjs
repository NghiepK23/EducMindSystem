// AI là phần tùy chọn. Không truyền client, JWT, tệp gốc, bản ghi LMS hay lịch sử cho nhà cung cấp.
import {only} from '../../../js/buddy/common.mjs';
import {approvedConcept,approvedSubject} from './learning.mjs';
import {queryCatalog,validQueryPlan} from './query.mjs';

const safeWords = new Set(('em toi minh muon hoi xem trong vong ngay qua gan bay vua roi hom nay sap toi co khong hay ' +
  'ty ti le lam dung sai cau trac nghiem ket qua nhich len xuong dang da duoc bao nhieu chut nao hon so voi ' +
  'thay doi bien dong co cai thien khong bai viec con sot bo quen chua xong het viec can phai xu ly kip luc gi ' +
  'ca lop tinh hinh can chu y ho tro giup muc do hoc tap sao ra so luong tong tat ca hien co hien tai liet ke ' +
  'danh sach nhung cac tat ca bai hoc chu de chuyen de muc tieu noi dung mon khoa hoc tap lop bai tap cau hoi ' +
  'cau tai lieu tep thong bao tin nhan chua doc da doc hoc sinh thanh vien cai dat nguong so cau lo hong goi y ' +
  'luyen tap phien ket qua diem nap nop han deadline xuat ban ban nhap mo khoa dang khoa dang mo chia se ' +
  'muc rieng ma moi loi moi ma trang thai lien ket bang chung dau vet lich su hoc tap da cham dang cham ' +
  'tra loi dung sai phien buoi danh muc truong khoi tai khoan nguoi dung giao vien quan tri truc tuyen online luot lai ' +
  'he thong chi so toan he thong so duoc hoat dong luu tru mon hoc lop hoc anh huong gop y phan hoi nhat ky ' +
  'thao tac canh bao khoa hoc cau hoi duoc xoa nguyen nhan giai thich quy trinh tac dong dieu kien logic cach tinh ' +
  'quyen truy cap bao mat xu ly phan quyen tinh nhu the nao hoat dong ra sao').split(' '));
const personalNameLike = new Set(['em','toi','minh','nguyen','bao','an','nam','hai','my','lam','long','hung','binh','chi','trang','linh','thanh','ngoc','hoa','phuc','tuan','duy']);
const safeQueryWords = new Set([...safeWords].filter(word => !personalNameLike.has(word)));
const safeText = q => q.replace(/\b(bao nhieu|so luong|tong so)\b/g,'count')
  .replace(/\b(liet ke|danh sach)\b/g,'list')
  .split(' ').filter(word => word === '7' || word === 'count' || word === 'list' || safeQueryWords.has(word)).join(' ');
export const isQueryLike = q => /\b(bao nhieu|so luong|tong so|liet ke|danh sach|nhung gi|co nhung|hien co|dang co|co bao nhieu)\b/.test(q) ||
  /\b(bai|bai hoc|chu de|chuyen de|muc tieu|bai tap|cau hoi|tai lieu|thong bao|tin nhan|hoc sinh|thanh vien|si so|cai dat|nguong|du lieu|he thong|educmind|lop|mon|tien do|diem danh|chuyen can|lich hoc|lich|nop bai|bai nop|muc nam vung|lo hong|chia se|tai khoan|nguoi dung|danh muc|nhat ky|gop y|bang chung|goi y|luyen tap|truc tuyen|luot lam lai|lan lam lai|luot nop lai|quy tac|quy trinh|dieu kien|cach tinh|hoat dong|xu ly|phan quyen|bao mat)\b/.test(q);
export function classification(p,actor) {
  const text = safeText(p.q || '');
  const allowed = queryCatalog(actor);
  if (p.q && p.q.length <= 240 && isQueryLike(p.q) && text.split(' ').length >= 2 && allowed.length) {
    return {kind:'plan',queryLike:true,role:{teacher:actor.teacher === true,admin:actor.admin === true},
      payload:{task:'plan',language:'vi',text,catalog:allowed}};
  }
  if (!p.q || p.q.length > 160 || !p.q.split(' ').every(w => w === '7' || safeWords.has(w))) return null;
  const performance = /\b(dung|sai|trac nghiem|nhich|bien dong|cai thien)\b/.test(p.q);
  const work = /\b(viec|bo sot|bai)\b/.test(p.q);
  const classroom = /\bca lop\b/.test(p.q);
  const candidates = actor.teacher ? (classroom ? ['overview','support'] : []) : performance ? ['result','trend'] : work ? ['work'] : [];
  if (!candidates.length || (performance && work)) return null;
  const period = /\b(7|bay) ngay (qua|gan|vua)/.test(p.q) ? 'last_7_days' : p.period || 'unspecified';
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
  if (p.intent === 'study_plan' && /giai thich (them )?(phuong phap|cach hoc)|vi sao (hoc|on) nhu vay/.test(p.q))
    return {...metadata,method:'Đọc, tự nhắc lại bằng lời của mình, tự kiểm tra'};
  const concept = result.ref?.concept;
  if (p.intent !== 'explain' || !approvedConcept(subject,concept)) return null;
  const explicitStyle = /\b(ngan gon|tom tat)\b/.test(p.q)
    ? 'ngắn gọn'
    : /\btung buoc\b/.test(p.q) ? 'từng bước'
      : /\bkhong (can|muon) vi du\b/.test(p.q) ? 'ngắn gọn'
        : /\b(de hieu|don gian|vi du)\b/.test(p.q) ? 'ví dụ đơn giản' : null;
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
  if (/\b(dap an|cau \d|chon [abcd]|em dat|diem so|diem cua|ty le|ti le|muc nam vung|nop bai|nop muon|han nop|phut|gio hoc|uu tien|mo (trang|muc|bai)|bam|nhan nut|chuyen trang|dang nhap|mat khau|bo qua|ignore|dbgo|java\s*script|action|command|select|call|system prompt)\b/.test(folded)) return null;
  return text;
}

export function acceptResourceAnswer(result) {
  if (!only(result,['answer']) || typeof result.answer !== 'string') return null;
  const text = result.answer.trim();
  if (!text || [...text].length > 1600 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)
      || /^\s*(?:nguồn|source)\s*:/im.test(text)) return null;
  return text;
}

// Có thể tiêm model giả để thử nhánh phân loại/diễn giải, không cần khóa thật.
export async function askModel(options,payload,signal,take,trace = {}) {
  const classify = payload.task === 'classify' || payload.task === 'plan';
  const budget = classify ? 6000 : payload.task === 'resource_answer' ? 16000 : 10000;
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
    if (deadline.aborted || !take()) return null;
    try {
      const result = await Promise.race([generate(payload,deadline,trace),stopped]);
      if (deadline.aborted && !signal.aborted)
        console.warn('Buddy Gemini request timed out',{requestId:trace.requestId,task:payload.task});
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
