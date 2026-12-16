import {objectFields, only, pages, promptId, uuid, validAction, validRef, intents, lookup, allowedIntents} from './common.mjs?v=buddy-dynamic-prompts-1';

// Tạo phần tử DOM an toàn, nội dung gợi ý, thông báo và khối chức năng dùng chung của giao diện.
// Luôn dùng textContent cho dữ liệu động để tránh chèn HTML từ tên người dùng hoặc phản hồi.
export function el(tag,cls = '',text = '') {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}
// Tạo icon SVG tham chiếu đến symbol đã khai báo trong layout, không chèn markup động.
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use = document.createElementNS(svg.namespaceURI,'use');
  svg.setAttribute('aria-hidden','true');
  use.setAttribute('href','#' + name);
  svg.append(use);
  return svg;
}
// Tạo nút kiểu button với type mặc định và callback click an toàn.
export function button(label,cls,click) {
  const b = el('button',cls,label);
  b.type = 'button';
  b.addEventListener('click',click);
  return b;
}
// Cập nhật đồng thời title và aria-label để tooltip/icon kiểm soát phục vụ truy cập.
export function tool(b,name,label) {
  b.title = label;
  b.setAttribute('aria-label',label);
  b.querySelector('use').setAttribute('href','#' + name);
}

// Xây lời chào và lời mời theo vai trò, danh xưng cấu hình và tên hiển thị.
export function greetingCopy(scope) {
  const name = String(scope.display || '').trim();
  const honorific = String(scope.honorific || '').trim();
  const configured = scope.honorificConfigured ?? (!!honorific && (!scope.admin || honorific !== 'Quản trị viên'));
  if (scope.admin) {
    const title = configured && honorific && honorific !== 'Quản trị viên'
      ? `Quản trị viên ${honorific}`
      : 'Quản trị viên';
    const suffix = configured && honorific && honorific !== 'Quản trị viên' ? '' : (name ? ` ${name}` : '');
    return {greeting:`Chào ${title}${suffix}!`,invitation:'Hôm nay bạn muốn tra cứu gì?'};
  }
  const fallback = scope.teacher ? 'Thầy/cô' : scope.student ? 'Em' : '';
  const title = honorific || fallback;
  if (title) {
    const isDefault = scope.honorificIsDefault ?? (scope.teacher ? ['Thầy', 'Cô', 'Thầy/cô'].includes(title)
      : scope.student ? title === 'Em' : false);
    const suffix = !configured || isDefault ? (name ? ` ${name}` : '') : '';
    const invitation = title.toLocaleLowerCase('vi') === 'em'
      ? 'Hôm nay em muốn xem gì nào?'
      : `Hôm nay ${title} muốn xem gì ạ?`;
    return {greeting:`Chào ${title}${suffix}!`,invitation};
  }
  return {greeting:`Chào${name ? ` ${name}` : ''}!`,invitation:'Hôm nay bạn muốn tra cứu gì?'};
}

// Thay danh xưng mặc định “Thầy/cô” trong văn bản bằng danh xưng thực tế của giáo viên.
export function personalizeTeacherText(text,honorific) {
  const title = String(honorific || '').trim();
  if (typeof text !== 'string' || !title || title.toLocaleLowerCase('vi') === 'thầy/cô') return text;
  const lowerTitle = title.toLocaleLowerCase('vi');
  return text.replace(/thầy\/cô(?:\/em)?/giu,match =>
    match[0] === match[0].toLocaleUpperCase('vi') ? title : lowerTitle);
}

// Các thẻ này chỉ điền câu hỏi. Mọi câu đều được xử lý như khi gõ vào ô soạn.
// Chọn tối đa các câu gợi ý phù hợp với trang, vai trò và đối tượng đang xem.
function basePrompts(scope) {
  const {context,teacher} = scope;
  if (scope.admin) return [
    ['overview','Tổng quan hệ thống','Tổng quan hệ thống hiện tại thế nào?'],
    ['people','Tài khoản','Tổng số tài khoản là bao nhiêu?'],
    ['people','Tài khoản học sinh','Có bao nhiêu tài khoản học sinh?'],
    ['people','Tài khoản giáo viên','Có bao nhiêu tài khoản giáo viên?'],
    ['progress','Đang trực tuyến','Có bao nhiêu tài khoản đang trực tuyến?'],
    ['people','Lớp hoạt động','Có bao nhiêu lớp học đang hoạt động?'],
    ['book','Lớp bị khóa','Danh sách lớp học đang bị khóa?'],
    ['work','Nội dung hệ thống','Toàn hệ thống có bao nhiêu khóa học, bài học và bài tập?'],
  ];
  if (!context) return [['people','Chọn lớp','Cách chọn lớp học?'],['book','Hướng dẫn','Mở hướng dẫn sử dụng']];
  if (scope.locked) return [
    ['work','Điều kiện mở bài','Vì sao bài này chưa mở?'],['work','Việc cần làm','Em còn bài nào chưa nộp?'],
    ['plan','Kế hoạch học','Em có 20 phút, nên học gì?'],['trend','Xu hướng 7 ngày','Tỷ lệ câu đúng 7 ngày qua?'],
    ['book','Lỗ hổng','Em còn lỗ hổng nào?'],['progress','Mức nắm vững','Em đã vững mục tiêu nào?'],
    ['query','Thông báo mới','Em có thông báo nào chưa xem?'],['query','Nội dung lớp','Trong lớp hiện có những gì?'],
  ];
  if (context.assignmentId) return teacher ? [
    ['progress','Tỷ lệ nộp','Tỷ lệ nộp bài này?'],['people','Chưa nộp','Bài này còn ai chưa nộp?'],
    ['work','Chờ đánh giá','Bài này có bao nhiêu bài nộp chờ đánh giá?'],['book','Hướng dẫn','Cách xem bài nộp?'],
  ] : [
    ['plan','Hạn nộp','Bài này còn hạn không?'],['progress','Kết quả','Bài này em đúng bao nhiêu câu?'],
    ['work','Luyện thêm','Em còn mấy lượt luyện thêm bài này?'],['book','Hướng dẫn','Xem kết quả ở đâu?'],
    ['trend','Xu hướng 7 ngày','Tỷ lệ câu đúng 7 ngày qua?'],['book','Lỗ hổng','Em còn lỗ hổng nào?'],
    ['query','Thông báo mới','Em có thông báo nào chưa xem?'],['query','Nội dung lớp','Trong lớp hiện có những gì?'],
  ];
  if (teacher && context.studentId) return [['people','Học sinh','Học sinh này cần hỗ trợ gì?'],['progress','Mục tiêu','Mức nắm vững của em này?']];
  if (teacher && context.page === 'report') return [
    ['progress','Báo cáo','Tỷ lệ nộp theo Báo cáo?'],['people','Cần quan tâm','Ai cần hỗ trợ theo Báo cáo?'],
    ['book','Ôn tập','Lớp nên ôn mục tiêu nào?'],['work','So sánh','Vì sao Tổng quan khác Báo cáo?'],
    ['progress','Chờ đánh giá','Bài nào đang chờ đánh giá?'],['people','Lỗ hổng mở','Học sinh nào có lỗ hổng?'],
    ['plan','Sĩ số lớp','Lớp đang có bao nhiêu học sinh?'],['work','Tình hình lớp','Tình hình lớp theo Báo cáo?'],
  ];
  if (teacher && context.lessonId) return [
    ['book','Bài đang xem','Giải thích mục tiêu của bài này'],['progress','Cả lớp','Mức nắm vững của cả lớp trong bài này?'],
    ['work','Phần cần ôn','Cả lớp còn lỗ hổng nào trong bài này?'],['people','Hỗ trợ học sinh','Ai cần hỗ trợ trên Tổng quan?'],
  ];
  if (teacher) return [
    ['progress','Tổng quan lớp','Tình hình lớp hiện tại thế nào?'],['people','Hỗ trợ học sinh','Em nào cần hỗ trợ?'],
    ['work','Bài nộp','Bài nào đang chờ đánh giá?'],['book','Củng cố kiến thức','Cả lớp nên ôn mục tiêu nào?'],
    ['book','Nội dung lớp','Trong lớp hiện có những gì?'],['work','Bài tập đã giao','Lớp đang có bài tập nào?'],
    ['progress','Tỷ lệ nộp','Tỷ lệ nộp theo Báo cáo?'],['people','Lỗ hổng mở','Học sinh nào có lỗ hổng?'],
  ];
  if (context.lessonId) return [
    ['book','Bài đang học','Giải thích mục tiêu của bài này'],['progress','Tiến độ','Mức nắm vững của bài này?'],
    ['work','Phần cần ôn','Bài này có lỗ hổng nào?'],['plan','Kế hoạch','Em có 20 phút để ôn bài này'],
    ['trend','Xu hướng 7 ngày','Tỷ lệ câu đúng 7 ngày qua?'],['practice','Luyện tập','Em còn mấy lượt luyện tập?'],
    ['query','Thông báo mới','Em có thông báo nào chưa xem?'],['query','Nội dung lớp','Trong lớp hiện có những gì?'],
  ];
  if (context.page === 'progress' || context.page === 'gaps' || context.page === 'recommend') return [
    ['progress','Mức nắm vững','Em đã vững mục tiêu nào?'],['book','Ôn tập','Em còn lỗ hổng nào?'],
    ['work','Gợi ý học tập','Em có gợi ý nào mới?'],['plan','Xu hướng','Kết quả 7 ngày qua?'],
    ['work','Việc cần làm','Em còn bài nào chưa nộp?'],['plan','Kế hoạch học','Em có 20 phút, nên học gì?'],
    ['query','Thông báo mới','Em có thông báo nào chưa xem?'],['query','Nội dung lớp','Trong lớp hiện có những gì?'],
  ];
  return [
    ['work','Việc cần làm','Em còn bài nào chưa nộp?'],['plan','Kế hoạch học','Em có 20 phút, nên học gì?'],
    ['book','Hỏi bài',scope.conceptPrompt || 'Em nên ôn phần nào?'],['progress','Tiến độ của em','Em đã vững mục tiêu nào?'],
    ['trend','Xu hướng 7 ngày','Tỷ lệ câu đúng 7 ngày qua?'],['practice','Luyện tập','Em còn mấy lượt luyện tập?'],
    ['query','Thông báo mới','Em có thông báo nào chưa xem?'],['query','Nội dung lớp','Trong lớp hiện có những gì?'],
  ];
}
const extraPrompts = scope => scope.admin ? [
  ['people','Tài khoản bị khóa','Có bao nhiêu tài khoản bị khóa?'],
  ['people','Tài khoản mới','Có bao nhiêu tài khoản mới trong 7 ngày qua?'],
  ['overview','Danh sách lớp hoạt động','Danh sách lớp học đang hoạt động?'],
  ['query','Nhật ký quản trị','Có bao nhiêu nhật ký quản trị?'],
  ['query','Góp ý','Có bao nhiêu góp ý?'],
] : scope.teacher ? [
  ['plan','Sĩ số lớp','Lớp đang có bao nhiêu học sinh?'],
  ['people','Cần quan tâm','Ai cần hỗ trợ theo Báo cáo?'],
] : scope.student ? [
  ['plan','Hạn sắp đến','Bài nào sắp hết hạn?'],
  ['plan','Hạn hôm nay','Bài nào đến hạn hôm nay?'],
  ['query','Thông báo chưa đọc','Em có bao nhiêu thông báo chưa đọc?'],
  ['work','Bài có thể nộp','Em còn bài nào có thể nộp ngay?'],
] : [];
// Hợp nhất gợi ý cơ bản/bổ sung rồi loại trùng theo promptId để tạo danh mục.
export function promptCatalog(scope) {
  const cards = [...basePrompts(scope),...extraPrompts(scope)];
  const seen = new Set();
  return cards.filter(([,label]) => {
    const id = promptId(label);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  }).map(([symbol,label,text]) => ({id:promptId(label),symbol,label,text}));
}
// Trả gợi ý thô hoặc ánh xạ danh sách ID đã được máy chủ đề xuất.
export function prompts(scope, ids = null) {
  if (ids === null) return basePrompts(scope);
  const catalog = new Map(promptCatalog(scope).map(card => [card.id,card]));
  return ids.map(id => catalog.get(id)).filter(Boolean)
    .map(({symbol,label,text}) => [symbol,label,text]);
}
// Sinh câu hỏi tiếp theo dựa trên ý định, trạng thái phản hồi và ranh giới vai trò.
export function nextQuestions(reply,teacher,admin = false) {
  if (reply.status === 'refused' || reply.mood || reply.choices?.length) return [];
  if (admin) {
    if (reply.status === 'clarify') return ['Tổng quan hệ thống?','Có bao nhiêu tài khoản?','Danh sách lớp bị khóa?'];
    if (reply.intent === 'query') return ['Tổng quan hệ thống?','Có bao nhiêu lớp đang hoạt động?','Nội dung hệ thống có bao nhiêu bài học?'];
    return ['Tổng quan hệ thống?','Cách quản lý tài khoản?','Hướng dẫn sử dụng?'];
  }
  const next = {
    work:[...(reply.ref?.assignmentId && reply.code === 'DUE_SOON' ? ['Còn bao lâu?'] : []),'Em có 20 phút, nên học gì?'],
    result:['Kết quả 7 ngày qua?','Em nên ôn phần nào?'],trend:['Tiến độ của em?','Em nên ôn phần nào?'],
    mastery:teacher ? ['Lớp nên ôn mục tiêu nào?'] : ['Em còn lỗ hổng nào?','Kết quả 7 ngày qua?'],
    study_plan:['Bài nào sắp hết hạn?','Tiến độ của em?'],explain:['Nói dễ hiểu hơn','Cho một ví dụ'],
    overview:['Em nào cần hỗ trợ?','Bài nào chờ đánh giá?'],support:[reply.ref?.source === 'report' ? 'Còn theo Tổng quan?' : 'Còn theo Báo cáo?','Lớp nên ôn mục tiêu nào?'],
    waiting:reply.ref?.assignmentId ? ['Bài này còn ai chưa nộp?'] : ['Tình hình lớp?'],
    submission_rate:['Bài này còn ai chưa nộp?','Bài nào chờ đánh giá?'],
  };
  if (reply.status === 'clarify') return teacher ? ['Tình hình lớp?','Ai cần hỗ trợ?'] : ['Tỷ lệ câu đúng 7 ngày qua?','Tiến độ của em?'];
  return next[reply.intent] || [];
}
// Chuyển hành động điều hướng thành nhãn nút ngắn, dễ hiểu cho vai trò hiện tại.
export function actionName(target,teacher,admin = false) {
  if (target.arg.detailTab) return 'Xem bài nộp';
  if (target.page === 'report') return 'Mở Báo cáo tiến bộ';
  if (target.page === 'classes') return teacher ? 'Lớp học phụ trách' : 'Lớp của em';
  if (target.page === 'userGuide' && admin) return 'Xem hướng dẫn quản trị';
  if (target.page === 'progress' && teacher) return 'Xem mức độ nắm vững';
  return 'Xem ' + pages[target.page].toLocaleLowerCase('vi');
}
export const messages = {
  NETWORK:'Mình chưa thể kết nối. Khi có mạng, hãy bấm Thử lại nhé.',
  LMS_UNAVAILABLE:'Mình chưa thể kiểm tra dữ liệu lớp lúc này. Hãy thử lại sau nhé.',
  AI_UNAVAILABLE:'Mình chưa thể giải thích thêm lúc này.',
  RESOURCE_INDEX_UNAVAILABLE:'Máy chủ chưa truy cập được chỉ mục trích đoạn của tệp đã chọn. Hãy báo quản trị viên cập nhật Buddy rồi thử lại.',
  INVALID_INPUT:'Mình chưa đọc được yêu cầu. Hãy kiểm tra lại câu hỏi và trang đang mở.',
  INPUT_TOO_LONG:'Câu hỏi quá dài. Vui lòng viết trong 1.500 ký tự.',
  RATE_LIMITED:'Đã đạt giới hạn gửi. Vui lòng chờ một chút trước khi thử lại.',
  TIMEOUT:'Mình mất nhiều thời gian hơn dự kiến. Hãy thử lại nhé.',
};
const fields = ['version','requestId','intent','intentSource','status','answer','advice','explanation','ref','sources','asOf','actions','choices','code'];
// Cú hóa và kiểm tra phản hồi API; từ chối schema sai, quyền sai hoặc mã trạng thái không hợp lệ.
export function validate(reply,requestId,role) {
  const fail = () => {throw new Error('LMS_UNAVAILABLE');};
  const teacher = typeof role === 'object' && role !== null ? role.teacher === true : role === true;
  const admin = typeof role === 'object' && role !== null ? role.admin === true : false;
  if (!only(reply,fields) || Object.keys(reply).length !== fields.length || reply.version !== 1 || reply.requestId !== requestId) fail();
  const {intent,intentSource,status,answer,advice,explanation,ref,sources,asOf,actions,choices,code} = reply;
  if ((!intents.includes(intent) && intent !== 'unknown') || (lookup.includes(intent) && !allowedIntents({teacher,admin}).includes(intent))
    || (teacher && intent === 'study_plan') || (intent === 'unknown') !== (intentSource === 'unresolved')
    || !['rules','assisted','unresolved'].includes(intentSource) || (intentSource === 'assisted'
      && !lookup.includes(intent) && !(intent === 'explain' && Array.isArray(sources) && sources.includes('resources')))
    || !['ok','empty','partial','refused','clarify'].includes(status) || typeof answer !== 'string' || !answer.trim()
    || typeof asOf !== 'string' || !Number.isFinite(Date.parse(asOf)) || (advice !== null && typeof advice !== 'string')
    || !Array.isArray(sources) || sources.some(key => !Object.hasOwn(pages,key))
    || !Array.isArray(actions) || actions.length > 2 || !actions.every(a => validAction(a,{teacher,admin}))
    || !Array.isArray(choices) || choices.length > 4 || (status !== 'clarify' && choices.length) || !choices.every(c =>
      only(c,['label','field','id']) && typeof c.label === 'string' && objectFields.includes(c.field) && (teacher || c.field !== 'studentId') && uuid(c.id))) fail();
  if (ref !== null && (!validRef(ref) || ref.intent !== intent || (!teacher && ref.studentId))) fail();
  if (status === 'refused' && (ref || explanation || advice || actions.length || sources.length || choices.length)) fail();
  if (explanation !== null && (!['explain','study_plan'].includes(intent) || intentSource === 'assisted' || typeof explanation !== 'string')) fail();
  if (code !== null && !(status === 'partial' && code === 'AI_UNAVAILABLE') && !(status === 'ok' && (
      (code === 'DUE_SOON' && intent === 'work') || (code === 'OPEN_GAP' && ['support','gaps'].includes(intent)) ||
      (code === 'MASTERY_REACHED' && !teacher && intent === 'mastery' && ref?.objectiveId)))) fail();
  return {requestId,intent,intentSource,status,answer,advice,explanation,ref,sources,asOf,actions,choices,code};
}
// Ghép tên trang nguồn với thời điểm asOf được định dạng theo múi giờ LMS.
export function sourceLine(reply,zone) {
  const time = new Intl.DateTimeFormat('en-GB',{timeZone:zone,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  return reply.sources.map(key => pages[key]).join(' · ') + ' · ' + time.format(new Date(reply.asOf)).replace(',','');
}

const resourceHeading = line => line.length <= 100 && /\p{L}/u.test(line) &&
  (line.endsWith(':') || (line === line.toLocaleUpperCase('vi') && /\p{Lu}/u.test(line)));
// Gom hai danh sách được đánh số thành các section khi tiêu đề khai báo đủ chính xác số phần tử.
function groupCountedResourceLists(blocks) {
  const headings = blocks.filter(block => block.type === 'heading').slice(0,2).map(block => block.text);
  let firstHeader, secondHeader;
  if (headings.length === 1) {
    const combined = headings[0].match(/^(\d{1,2}\s+.+?)\s+(\d{1,2}\s+NHÓM)$/iu);
    if (!combined) return blocks;
    [,firstHeader,secondHeader] = combined;
  } else if (headings.length === 2) [firstHeader,secondHeader] = headings;
  else return blocks;
  const first = firstHeader.match(/^(\d{1,2})\s+(.+)$/u);
  const second = secondHeader.match(/^(\d{1,2})\s+(.+)$/u);
  if (!first || !second) return blocks;
  const firstCount = Number(first[1]), secondCount = Number(second[1]);
  const allItems = blocks.filter(block => block.type === 'list').flatMap(block => block.items);
  if (allItems.length !== firstCount + secondCount) return blocks;
  const numbered = allItems.map(item => {
    const match = item.match(/^(\d{1,2})\.\s+/u);
    return match ? {number:Number(match[1]),item} : null;
  });
  if (numbered.some(item => !item)) return blocks;
  const section = (start,count) => numbered.slice(start,start + count).sort((a,b) => a.number-b.number);
  const firstItems = section(0,firstCount), secondItems = section(firstCount,secondCount);
  const complete = (items,count) => items.length === count && items.every((item,index) => item.number === index + 1);
  if (!complete(firstItems,firstCount) || !complete(secondItems,secondCount)) return blocks;
  const other = blocks.filter(block => block.type !== 'heading' && block.type !== 'list');
  return [
    {type:'heading',text:firstHeader},
    {type:'ordered-list',items:firstItems.map(item => item.item.replace(/^\d{1,2}\.\s+/u,''))},
    {type:'heading',text:secondHeader},
    {type:'ordered-list',items:secondItems.map(item => item.item.replace(/^\d{1,2}\.\s+/u,''))},
    ...other,
  ];
}
// Tách câu trả lời tài liệu thành nội dung, citation và block heading/list để render an toàn.
export function parseResourceAnswer(answer) {
  if (typeof answer !== 'string') return null;
  const match = answer.match(/(?:^|\n)Nguồn:\s*([^\r\n]+)\s*$/u);
  if (!match) return null;
  const content = answer.slice(0,match.index).trim();
  let normalized = content.replace(/\r\n?/g,'\n').split('\n')
    .map(line => line.replace(/[ \t]+/g,' ').trim()).filter(Boolean).join('\n');
  if (!normalized.includes('\n')) {
    const inlineNumbers = /\s(\d{1,2})\s+(?=[\p{Ll}]|[\p{Lu}][\p{Ll}])/gu;
    if ((normalized.match(inlineNumbers) || []).length >= 4) normalized = normalized.replace(inlineNumbers,'\n$1\n');
  }
  const lines = normalized.split('\n').filter(Boolean);
  if (/^\d{1,2}$/u.test(lines[0] || '') && resourceHeading(lines[1] || '')) lines.shift();
  const blocks = [], paragraphs = [], items = [];
  const flushParagraph = () => {
    if (paragraphs.length) blocks.push({type:'paragraph',text:paragraphs.splice(0).join(' ')});
  };
  const flushItems = () => {
    if (items.length) blocks.push({type:'list',items:items.splice(0)});
  };
  const appendNumberedItem = (number,text) => {
    const footer = text.match(/^(.*?)\s+(GV:\s*.+)$/u);
    items.push(`${number}. ${footer?.[1] || text}`);
    if (footer) {
      flushItems();
      paragraphs.push(footer[2]);
    }
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (resourceHeading(line)) {
      flushParagraph();
      flushItems();
      blocks.push({type:'heading',text:line});
      continue;
    }
    const numbered = line.match(/^(\d{1,2})[.)]\s+(.+)$/u);
    const numberOnly = line.match(/^(\d{1,2})$/u);
    const bullet = line.match(/^(?:[-*•▪]\s+)(.+)$/u);
    if (numbered || (numberOnly && lines[i + 1] && !resourceHeading(lines[i + 1]) &&
        !/^\d{1,2}$/u.test(lines[i + 1]))) {
      flushParagraph();
      const number = numbered?.[1] || numberOnly[1];
      const text = numbered?.[2] || lines[++i];
      appendNumberedItem(number,text);
      continue;
    }
    if (bullet) {
      flushParagraph();
      items.push(bullet[1]);
      continue;
    }
    flushItems();
    paragraphs.push(line);
  }
  flushParagraph();
  flushItems();
  return {content,citation:match[1].trim(),blocks:groupCountedResourceLists(blocks)};
}
