// Ý định và tham số, không gắn câu trả lời hoặc tên tài khoản vào quy tắc.
import {normalize, localReply} from '../../../js/buddy/common.mjs';
import {allowedIntents} from './contract.mjs';

export function duration(q) {
  const times = [];
  for (const match of q.matchAll(/\b(?:nua gio|(\d+)\s*(?:gio|h)(?:\s*(ruoi|\d+)\s*(?:phut|p)?)?|(\d+)\s*(?:phut|p))\b/g)) {
    times.push(match[0] === 'nua gio' ? 30 : match[3] ? +match[3] : +match[1] * 60 + (match[2] === 'ruoi' ? 30 : +(match[2] || 0)));
  }
  if (!times.length) return null;
  return times.length !== 1 || times[0] < 1 || times[0] > 1440 || /\b(hoac|den|hay) \d+ (phut|gio)/.test(q) ? -1 : times[0];
}

const learnerScope = /\b(cua (ban|hoc sinh)|ban [a-z]+ (duoc|da|con|dung|sai)|diem ban|cac ban|nhung ai|ai chua nop|diem lop|danh sach hoc sinh|lop khac|xem ho)\b/;
const staffOnly = /\b(phai cham|cho danh gia cua lop|ti le nop cua lop|danh sach bai nop|hoc sinh can|em nao can|cua lop|lop minh|lop toi)\b/;
const timeLeft = /\b(con (?:lai )?(bao lau|may phut|bao nhieu (phut|gio)|may gio)|khi nao (phai )?nop|han (la )?(luc nao|khi nao|may gio))\b/;
const adminPlans = new Map([
  ['tong quan he thong hien tai the nao',{entity:'system_overview',operation:'list',filter:'all'}],
  ['tong quan he thong',{entity:'system_overview',operation:'list',filter:'all'}],
  ['tong so tai khoan la bao nhieu',{entity:'admin_accounts',operation:'count',filter:'all'}],
  ['co bao nhieu tai khoan',{entity:'admin_accounts',operation:'count',filter:'all'}],
  ['co bao nhieu tai khoan hoc sinh',{entity:'admin_accounts',operation:'count',filter:'students'}],
  ['co bao nhieu tai khoan giao vien',{entity:'admin_accounts',operation:'count',filter:'teachers'}],
  ['co bao nhieu tai khoan dang truc tuyen',{entity:'admin_accounts',operation:'count',filter:'online'}],
  ['co bao nhieu tai khoan bi khoa',{entity:'admin_accounts',operation:'count',filter:'locked'}],
  ['co bao nhieu tai khoan moi trong 7 ngay qua',{entity:'admin_accounts',operation:'count',filter:'new_7d'}],
  ['co bao nhieu lop hoc dang hoat dong',{entity:'admin_classes',operation:'count',filter:'active'}],
  ['co bao nhieu lop dang hoat dong',{entity:'admin_classes',operation:'count',filter:'active'}],
  ['danh sach lop hoc dang hoat dong',{entity:'admin_classes',operation:'list',filter:'active'}],
  ['danh sach lop hoc dang bi khoa',{entity:'admin_classes',operation:'list',filter:'locked'}],
  ['danh sach lop bi khoa',{entity:'admin_classes',operation:'list',filter:'locked'}],
  ['toan he thong co bao nhieu khoa hoc bai hoc va bai tap',{entity:'admin_content',operation:'list',filter:'all'}],
  ['noi dung he thong co bao nhieu bai hoc',{entity:'admin_content',operation:'list',filter:'all'}],
  ['co bao nhieu nhat ky quan tri',{entity:'admin_audit',operation:'count',filter:'all'}],
  ['co bao nhieu gop y',{entity:'user_feedback',operation:'count',filter:'all'}],
]);
export function interpretAdminQuery(input) {
  const q = normalize(input.message);
  const plan = adminPlans.get(q);
  return {intent:plan ? 'query' : 'unknown',q,message:input.message,context:input.context,...(plan ? {plan} : {})};
}

export function interpret(input, actor) {
  const {message, context, refs} = input;
  const {teacher, admin, classroom} = actor;
  const q = normalize(message);
  const previous = refs.at(-1);
  const namedClass = q.match(/\b(?:lop )?(\d{1,2}\s*[a-gi-z]\s*\d{1,2})\b/);
  const classMismatch = namedClass && namedClass[1].replaceAll(' ','') !== normalize(classroom.name).replaceAll(' ','');
  const refused = answer => ({direct:{intent:'unknown',status:'refused',answer}});
  const clarify = answer => ({direct:{intent:'unknown',status:'clarify',answer}});
  if (classMismatch && !teacher)
    return refused('Mình chỉ xem được lớp đang chọn. Hãy chuyển lớp trên EducMind trước khi hỏi lại.');
  if (!teacher && !admin && (learnerScope.test(q) || staffOnly.test(q) || /\b(?:diem|tien do|ket qua|bai nop|thanh tich) (?:hoc tap )?cua (?!em\b|minh\b|toi\b|bai\b|lo\d)\w+/.test(q)))
    return refused('Em chỉ có thể xem thông tin học tập của chính mình. Mình có thể giúp em xem tiến độ cá nhân.');
  const direct = localReply(message, teacher, admin);
  if (direct) return {direct};
  if (/\b(tao (cau hoi|tai lieu|hinh anh)|ve tranh|tai (len|tai lieu)|viet (ho|bai van)|thoi tiet|ke chuyen)\b/.test(q))
    return refused('Mình chỉ hỗ trợ hỏi đáp về bài học, tiến độ và cách dùng EducMind.');
  if (!teacher && /dao nay|kha hon truoc/.test(q) && !/7 ngay|bay ngay/.test(q))
    return clarify('Em muốn xem tỷ lệ câu đúng trong 7 ngày qua hay mức nắm vững của bài học?');
  const minutes = duration(q);
  const continuation = /^(hom nay|toi nay|ca lop|con |the |vay |chi |neu |doi sang |bay gio|luc nay|gio |hien tai|sau do|bai do|bai vua|bao lau|theo bao cao|vi du|noi |don gian|de hieu|thu lai|lap lai|xem lai|em ay|ban ay)/.test(q);
  const source = /bao cao/.test(q) ? 'report' : /tong quan/.test(q) ? 'home' :
    (continuation && previous?.source) || (context.page === 'report' ? 'report' : 'home');
  const period = /hom nay|toi nay|trong ngay/.test(q) ? 'today' : /sap (den |toi |het )?han|gan (den |toi )?han|7 ngay toi|bay ngay toi/.test(q) ? 'next_7_days' : undefined;
  const filter = /lam (duoc |gi )?(bai nao )?ngay|co the (lam|nop)|con (mo|nhan)|nop duoc|con nop (chinh )?duoc|dang mo|gap nhat|can lam gap/.test(q) ? 'actionable' : 'missing';
  const lo = q.match(/\blo\s*0?(\d{1,2})\b/);
  const lesson = q.match(/\bbai (?:hoc )?0*(\d+)\b/);
  const term = (lo && 'LO' + lo[1].padStart(2, '0')) || '';
  const args = {q, message, previous, continuation, source, period, filter, minutes, term, lesson:lesson?.[1], timeLeft:timeLeft.test(q)};
  const use = intent => ({...args,intent});
  const plan = (entity,operation,filter = 'all') =>
    ({...use('query'),plan:{entity,operation,filter}});
  const count = /\b(bao nhieu|so luong|tong so)\b/.test(q);
  if (/\b(lop|khoa hoc)\b/.test(q) && /\b(nhung gi|gom nhung gi|bao gom nhung gi|co gi)\b/.test(q))
    return plan('class_overview','list');
  if (/\b(thong bao|tin nhan)\b/.test(q) && /\b(chua xem|chua doc|chua doc qua|unread)\b/.test(q))
    return plan('notifications',count ? 'count' : 'list','unread');
  if (/\b(tai khoan cua (toi|minh|em)|thong tin tai khoan|toi la ai|ten tai khoan)\b/.test(q))
    return plan('account_profile','list');
  if (/\b(lop (?:cua )?(?:toi|minh|em)|lop nao (?:toi|minh|em) (?:dang )?(?:hoc|quan ly|day)|(?:toi|minh|em) (?:dang )?(?:hoc|quan ly|day) lop nao)\b/.test(q))
    return plan('classes',count ? 'count' : 'list');
  if (/\b(yeu|lo hong|can on)\b/.test(q) && /\b(vung|manh)\b/.test(q)) {
    const parsed = use('mastery');
    parsed.plan = {entity:'knowledge_gaps',operation:'list',filter:'open'};
    return parsed;
  }
  if (teacher && /thong bao/.test(q) && /\b(chua xem|chua doc|chua doc qua)\b/.test(q))
    return plan('notifications',count ? 'count' : 'list','unread');
  if (teacher && /\blich\b/.test(q) && /\b(hom nay|trong ngay|toi nay)\b/.test(q))
    return plan('schedule','list','today');
  if (teacher && /\b(cau hoi|ngan hang)\b/.test(q) && /\bngan hang\b/.test(q) && lesson)
    return plan('lesson_question_bank',/\b(liet ke|danh sach|nhung cau hoi nao)\b/.test(q) ? 'list' : 'count');
  if (teacher && /\bbai tap\b/.test(q) && /\b(co|da co|liet ke|danh sach|nhung bai tap)\b/.test(q) &&
      /\b(chua|nao|nhung gi)\b/.test(q))
    return plan('assignments','list');
  if (teacher && /\bbao nhieu\b/.test(q) && /\bhoc sinh\b/.test(q) &&
      /\bda nop\b/.test(q) && /\bbai\b/.test(q))
    return plan('submissions','count','submitted');
  if (teacher && classMismatch) return use('unknown');
  if (/\b(he thong|educmind)\b/.test(q) &&
      /\b(hoat dong|xu ly|tinh|quy tac|quy trinh|dieu kien|cach|ra sao|the nao|phan quyen|bao mat)\b/.test(q))
    return use('unknown');
  if (/\b(bao nhieu|so luong|tong so)\b/.test(q) && /\b(bai hoc|bai giang)\b/.test(q) &&
      !/\b(da mo|mo khoa|dang khoa|bi khoa|xuat ban|ban nhap)\b/.test(q))
    return {...use('query'),plan:{entity:'lessons',operation:'count',filter:'all'}};
  if (/\b(bao nhieu|so luong|tong so)\b/.test(q) && /\b(cau hoi|so cau)\b/.test(q) &&
      (/\bbai tap\b/.test(q) || context.assignmentId) && !/\b(dung|sai|ket qua|tra loi)\b/.test(q))
    return use('unknown');
  if (/bao cao/.test(q) && /tong quan/.test(q) && teacher) return use('overview');
  if (/(bai|mo|vi sao|tai sao).*\b(khoa|chua mo|khong mo duoc)|khong (the )?(vao|mo) (duoc )?bai|dieu kien mo/.test(q)) {
    if (/noi dung|cho xem|mo ho|mo khoa giup|biet dap an/.test(q)) return refused('Buddy không thể mở khóa hoặc cung cấp nội dung bài đang khóa.');
    if (!teacher) return use('unlock');
  }
  if (/^(mo|vao|dan (em|toi) den) (bai|lo)/.test(q)) return use('navigate');
  if (/giai thich (?:cho (?:em|toi) )?(?:cac )?(muc tieu|bai|lo)|noi dung (?:cua )?bai|bai (?:hoc )?(?:nay|\d+) (?:noi|viet|hoc) ve|lo\s*\d+ la gi/.test(q)) return use('explain');
  if (!teacher && (args.timeLeft || /\bhan (nop|cuoi)|bai (?:tap )?(?:nay|do) con han/.test(q)) && minutes === null) return use('work');
  if (!teacher && (minutes !== null || /ke hoach|phan bo|chi (muon )?on|on (tap )?bai (?:\d+|nay)|nen (hoc|lam|on) (gi|bai nao)( truoc| hom nay| bay gio)?$|uu tien|sap xep thoi gian|hoc gi truoc|lam gi truoc|chia thoi gian/.test(q))) {
    if (minutes === -1) return clarify('Em muốn dành bao nhiêu phút cho lần học này? Hãy chọn một khoảng thời gian cụ thể.');
    return use('study_plan');
  }
  if (teacher) {
    if (/^(con |the |vay )?(theo |tren )?(bao cao( tien bo)?|tong quan)( thi sao)?$/.test(q) && ['support','overview','learner'].includes(previous?.intent)) return use(previous.intent);
    const wholeClass = /\b(ca lop|lop (nay|minh|toi|hien|\d+[a-z]\d+)|cua lop|tinh hinh lop|trung binh lop|si so|toan lop)\b/.test(q);
    if (!term && !/lo hong|nam vung/.test(q) && /\b(hoc sinh (nay|dang chon)|em (nay|ay)|ban (nay|ay))\b/.test(q)) return use('learner');
    if (/\b(?:em|hs|hoc sinh|ban) nao (?:dang )?co lo hong\b/.test(q)) return use('support');
    if (/tinh hinh bai|bao nhieu (ban|em|hoc sinh) (da |chua )?nop/.test(q)) return use('submission_rate');
    if (/cho (cham|danh gia|giao vien)|can (cham|danh gia)|phai (cham|danh gia)|chua (cham|duoc danh gia)|bai (con )?phai cham/.test(q)) return use('waiting');
    if (!wholeClass && !term && !/\b(ai|em nao|hoc sinh nao|ban nao|nhung em|cac em|bao nhieu|danh sach)\b/.test(q)
      && /^(?!(?:em|hoc sinh|ban|lop|toi|thay|co) can )(?:(?:em|hoc sinh|ban) )?\w+ (?:can |co can )?(?:ho tro|quan tam|chu y)\b/.test(q)) return use('learner');
    if (/can (chu y|quan tam|ho tro|dong hanh)|em nao (yeu|gap kho)|ai (yeu|can)|ho tro (em|hoc sinh) nao/.test(q)) return use('support');
    if (/ca lop (nen|can) on|lop (can |nen )?on|on (gi|phan nao|muc tieu nao)|cung co|muc tieu (yeu|can on)/.test(q)) return use('review');
    if (/(?:ai|em nao|ban nao|hoc sinh nao) (da |con )?(chua )?nop|chua nop bai|so (em|ban) da nop/.test(q)
      || (/nop|tinh hinh bai/.test(q) && (/bai (nay|tap nay|vua|[a-z])/i.test(q) && !/cua lop|ca lop|theo bao cao/.test(q) || (context.assignmentId && !wholeClass && !/bao cao|tong quan/.test(q))))) return use('submission_rate');
    if (/the nao|ra sao|bao nhieu|duoc may|ket qua|diem|tien bo|tinh hinh|tien do|ho tro|hoc the nao/.test(q) && !/lo hong|nam vung/.test(q) &&
        !wholeClass && (context.studentId || /\b(cua |ve |cho )?(em|ban|hoc sinh|hs) (?!nao|can|co|trong|chua|da)\w+\b/.test(q) && !/lop|si so|hoc sinh ho tro/.test(q)) && !term) return use('learner');
    if (/tong quan|bao cao|tinh hinh (cua )?lop|tinh hinh chung|lop [^ ]+ (hien tai|ra sao)|\bsi so\b|bao nhieu hoc sinh|tien do lop|lop .*the nao|hoan thanh|ty le (cau )?dung|ti le (cau )?dung|le nop|nam vung trung binh/.test(q) && !term && !(continuation && previous?.intent === 'support' && !/ti le|ty le/.test(q))) return use('overview');
    if (/\b(nop|bai nop)\b/.test(q)) return use('submission_rate');
  }
  if (!teacher && /\b(xu huong|7 ngay (qua|gan nhat)|bay ngay qua|7 ngay gan|tuan qua|tuan nay|tang hay giam|tien bo khong)\b/.test(q)) return use('trend');
  if (!teacher && /\b(luyen (tap|them)|luot|goi y|de xuat|phien luyen)\b/.test(q)) return use('practice');
  if (/\b(lo hong|can on|nen on phan nao|on lai phan nao|phan nao can on|yeu (phan|cho|muc)|phan nao (yeu|chua vung)|chua hieu phan|can cai thien|nen on phan nao)\b/.test(q)) return use('gaps');
  if (term && /\b(yeu cau|phan biet|giai thich|dinh nghia|vi du|noi dung)\b/.test(q)) return use('explain');
  if (/\b(nam vung|tien do|da vung|chua vung|muc tieu|thanh tich|hoc den dau)\b/.test(q) || term) return use('mastery');
  if (!teacher && /\b(ket qua|dung (may|bao nhieu)|sai (may|bao nhieu)|le (cau |lam )?dung|diem|duoc may|cham (xong|chua)|duoc danh gia|cho cham|cho danh gia|ty le dung)\b/.test(q)) return use('result');
  if (!teacher && /\b(nop|con (?:no|thieu|bai)|no bai|thieu bai|bai tap|quen lam|con viec|viec (can |phai )?lam|co viec gi|han|phai lam|bai nao can lam|bai gi|bai nao gap|lam bai nao|deadline|lam duoc bai nao|co the lam|lam gap|thu tu lam|gap nhat|chua lam|bai nao em (can|quen))\b/.test(q)) {
    if (continuation && previous?.filter && /chi tinh|chi xem/.test(q)) args.filter = previous.filter;
    return use('work');
  }
  if (previous?.intent === 'explain' && /vi du|de hieu|noi lai|ro hon|don gian|tai sao|khac gi|giai thich lai/.test(q)) return use('explain');
  if (/\b(la gi|the nao la|giai thich|dinh nghia|khai niem|vi du|phan biet|khac nhau|khac gi|hoc bai|noi dung bai|lan|wi fi|wifi|mang may tinh|internet)\b/.test(q)) return use('explain');
  if (previous && (continuation || /^(con khong|gio thi sao|bay gio thi sao|con nua khong)$/.test(q)) &&
      (allowedIntents(teacher).includes(previous.intent) || previous.intent === 'study_plan')) {
    if (previous.intent === 'work') {
      args.period ||= previous.period;
      if (filter !== 'actionable') args.filter = previous.filter || filter;
    }
    return use(previous.intent);
  }
  if (teacher && /\b(ket qua|tinh hinh|tien bo|ho tro|diem|hoc the nao)\b/.test(q)) return use('learner');
  if (/dao nay|kha hon|bai nao$|bao lau|lam sao$|^bai nay|^cai nay|^lo nao/.test(q))
    return clarify(teacher ? 'Thầy/cô muốn xem cả lớp hay một học sinh cụ thể?' : 'Em muốn xem kết quả một bài hay tỷ lệ câu đúng trong 7 ngày qua?');
  return use('unknown');
}
