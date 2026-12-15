import {action, normalize} from '../../../js/buddy/common.mjs';
import {assignmentButton, brief, byId, clarify, dueText, lessonButton, lines, minute, nameOf, objectiveRows, pct, pick, workItems} from './facts.mjs';
import {blocked, resolveLesson, resolveObjectives} from './resolve.mjs';

export function studyPlan(d,p) {
  const scope = resolveObjectives(d,p);
  if (scope.reply) return scope.reply;
  const onlyReview = /\b(chi (muon )?on|on (tap )?(?:bai (?:\d+|nay)|lo\s*\d+)|khong (muon )?lam bai)\b/.test(p.q);
  const items = workItems(d).filter(a => a.actionable && !onlyReview &&
    (!scope.lesson || (!p.term && scope.lesson.id === a.lesson_id) || scope.rows.some(o => a.objectiveIds.includes(o.id))));
  const blocking = d.lessons.map(l => l.state).filter(s => s?.block_reason === 'WAITING_SUBMISSION').map(s => s.blocking_assignment_id);
  const priority = items.find(a => a.urgent) || items.find(a => blocking.includes(a.id));
  const related = (o,a) => !!a && (a.objectiveIds.length ? a.objectiveIds.includes(o.id) : o.lesson_id === a.lesson_id);
  const ids = new Set(scope.rows.map(o => o.id));
  const allowed = objectiveRows(d,d.actor.id).filter(o => ids.has(o.id));
  const focus = o => Number(related(o,priority)) * 2 + Number(o.lesson_id === d.context.lessonId);
  const ranked = allowed.filter(o => o.gaps || o.rec || p.term || onlyReview).sort((a,b) =>
    b.gaps-a.gaps || focus(b)-focus(a) || (a.avg ?? Infinity)-(b.avg ?? Infinity) ||
    d.lessons.indexOf(a.lesson)-d.lessons.indexOf(b.lesson) || a.code.localeCompare(b.code) || a.id.localeCompare(b.id));
  const task = priority || (ranked.length ? null : items[0]);
  const target = task ? ranked.find(o => related(o,task)) : ranked[0];
  const t = p.minutes;
  const answer = [], actions = [], sources = [], ref = {};
  let advice;
  if (d.lessons.some(l => l.state?.block_reason === 'WAITING_GRADING')) {
    answer.push('Một bài cần để học tiếp vẫn đang chờ đánh giá. Em không cần nộp lại.');
    sources.push('lessons');
  }
  if (task) {
    answer.push(`Em còn bài “${brief(task.title)}” chưa nộp, ${dueText(d,task)}.`);
    if (blocking.includes(task.id)) answer.push('Bài này cũng đang chặn bước học tiếp theo.');
    ref.assignmentId = task.id;
    sources.push('assignments');
  }
  const enough = !task || !t || task.end - d.now >= t*minute;
  const prepare = target && (!task || (enough && (!t || t >= 10)));
  if (prepare) {
    const reason = target.gaps ? 'có lỗ hổng đang mở' : target.rec ? 'có gợi ý học tập' : 'nằm trong phần em muốn ôn';
    answer.push(`${nameOf(target)} (${brief(target.lesson.title)}) ${reason}${target.n ? `, mức nắm vững ${pct(target.avg)}` : ''}.`);
    sources.push(target.gaps ? 'gaps' : target.rec ? 'recommend' : 'lessons');
    ref.lessonId = target.lesson_id;
    ref.objectiveId = target.id;
    actions.push(lessonButton(d,target.lesson));
  }
  if (task) {
    actions.push(assignmentButton(task));
    const prep = Math.floor(t/4);
    if (prepare) advice = t ? `${prep} phút đầu: xem lại ${target.code}.\n${t-prep} phút tiếp: làm bài “${brief(task.title)}” và kiểm tra trước khi nộp.` :
      `Ôn nhanh ${target.code} trước, sau đó làm bài “${brief(task.title)}”.`;
    else if (!enough) advice = `Ưu tiên bài này ngay vì thời gian còn lại ngắn hơn ${t} phút. Mốc đóng: ${d.cal.label(task.end)}.`;
    else advice = `${t ? `Dành ${t} phút` : 'Bắt đầu bằng việc'} đọc yêu cầu và làm bài “${brief(task.title)}”.`;
  } else if (target) {
    advice = `${t ? `Dành ${t} phút` : 'Em thử'} đọc lại ${target.code}, sau đó gấp tài liệu và tự giải thích bằng một ví dụ.`;
  } else {
    const lesson = scope.lesson || d.lessons.find(l => l.open);
    if (!lesson) return {status:'empty',answer:'Mình chưa tìm thấy việc hoặc bài học đã mở để đề xuất.',sources:['lessons','assignments']};
    answer.push(`Em có thể bắt đầu từ “${brief(lesson.title)}”. Đây là điểm bắt đầu, không phải đánh giá điểm yếu.`);
    actions.push(lessonButton(d,lesson));
    sources.push('lessons');
    ref.lessonId = lesson.id;
    advice = `${t ? `Dành ${t} phút` : 'Em thử'} đọc mục tiêu của bài và kể lại một ý bằng lời của mình.`;
  }
  if (d.partial) answer.push('Mình chưa kiểm tra đủ tiến độ và gợi ý, nên kế hoạch này chỉ dựa trên phần đã xác nhận.');
  return {status:d.partial ? 'partial' : 'ok',answer:answer.join(' '),advice,sources:[...new Set(sources)],actions,ref};
}

// Chỉ các thuật ngữ duyệt trước mới có thể thành concept gửi ra ngoài. Không có cặp hỏi/đáp.
// Thêm thuật ngữ theo môn ở đây sau khi duyệt; đoạn giải thích không AI lấy từ mô tả được phép đọc.
const vocabulary = {
  'Tin học': [
    ['mạng LAN và Internet',/\blan\b.*\binternet\b|\binternet\b.*\blan\b/,/\blan\b.*\binternet\b/],
    ['mạng có dây và không dây',/\b(co day|khong day)\b/,/\b(co day|khong day)\b/],
    ['Wi-Fi',/\b(wifi|wi fi)\b/,/\b(wifi|wi fi)\b/],
    ['mạng LAN',/\blan\b/,/\blan\b/],
    ['Internet',/\binternet\b/,/\binternet la\b/],
    ['mạng máy tính',/\bmang may tinh\b/,/\bmang (may tinh|lan)\b/],
    ['thuật toán',/\bthuat toan\b/,/\bthuat toan\b/],
    ['biến trong lập trình',/\bbien (trong lap trinh|la gi)\b/,/\bbien\b/],
  ],
  'Toán': [['phân số',/\bphan so\b/,/\bphan so\b/],['số nguyên',/\bso nguyen\b/,/\bso nguyen\b/]],
};
export const approvedSubject = title => Object.keys(vocabulary).find(subject => normalize(subject) === normalize(title));
export const approvedConcept = (subject,concept) => vocabulary[subject]?.some(([label]) => label === concept);

const retrievalStopWords = new Set('la gi nao mot nhung cac cua va voi trong tren duoi ve vi sao cho em minh thay co giai thich noi dung bai hoc'.split(' '));
const words = text => normalize(text).match(/[a-z0-9]+/g) || [];
const resourceExcerpt = (text,max = 650) => {
  const plain = String(text || '').replace(/\r\n?/g,'\n')
    .split('\n').map(line => line.replace(/[ \t]+/g,' ').trim()).filter(Boolean).join('\n');
  return plain.length > max ? plain.slice(0,max - 1).trimEnd() + '…' : plain;
};
export function readableResourceText(content) {
  const text = String(content || '').normalize('NFC').replace(/\s+/g,' ').trim();
  const tokens = text.match(/[\p{L}\p{N}]+/gu) || [];
  const letters = [...text].filter(char => /\p{L}/u.test(char)).length;
  if (!letters) return false;
  if (tokens.length < 12) return true;
  const visible = [...text].filter(char => !/\s/u.test(char)).length;
  const singleLetterTokens = tokens.filter(token =>
    /\p{L}/u.test(token) && [...token].length === 1).length;
  const suspiciousMarks = [...text].filter(char => /[¬€»‹|<>]/u.test(char)).length;
  const numericTokens = tokens.filter(token => /\p{N}/u.test(token)).length;
  const poorSignals = [
    letters / Math.max(visible,1) < 0.48,
    singleLetterTokens / tokens.length > 0.3,
    suspiciousMarks >= 3 && suspiciousMarks / Math.max(visible,1) > 0.025,
    numericTokens / tokens.length > 0.28,
  ].filter(Boolean).length;
  return poorSignals < 2;
}
export function rankLessonEvidence(data,query,lessonId = null) {
  const searchQuery = normalize(query).replace(/\b(vai tro|the nao)\b/g,' ');
  const terms = [...new Set(words(searchQuery).filter(word => word.length > 1 && !retrievalStopWords.has(word)))];
  if (!terms.length) return [];
  const topics = new Map((data.topics || []).map(topic => [topic.id,topic]));
  const ranked = (data.lessons || [])
    .filter(lesson => lesson.open && lesson.status === 'PUBLISHED' && (!lessonId || lesson.id === lessonId)
      && topics.get(lesson.topic_id)?.status === 'PUBLISHED')
    .map(lesson => {
      const topic = topics.get(lesson.topic_id);
      const text = `${topic.description || ''}\n${lesson.description || ''}`;
      const sentences = text.split(/\n+|(?<=[.!?])\s+/).filter(Boolean);
      const match = text => {
        const present = new Set(words(text));
        return terms.filter(term => present.has(term)).length;
      };
      const sentence = sentences.map(text => ({text,count:match(text)}))
        .sort((a,b) => b.count-a.count || a.text.length-b.text.length)[0];
      const count = sentence?.count || 0;
      return {lesson,sentence:sentence?.text || '',count,coverage:count/terms.length};
    })
    .filter(item => item.count > 0 && item.coverage >= (terms.length === 1 ? 1 : 0.5))
    .sort((a,b) => b.coverage-a.coverage || b.count-a.count ||
      a.lesson.title.localeCompare(b.lesson.title) || a.lesson.id.localeCompare(b.lesson.id));
  return ranked.map(item => ({
    lesson:item.lesson,
    excerpt:brief(item.sentence || item.lesson.description,500),
    citation:`${topics.get(item.lesson.topic_id).title} · ${item.lesson.title}`,
  }));
}

export function retrieveLessonEvidence(data,query,lessonId = null) {
  return rankLessonEvidence(data,query,lessonId)[0] || null;
}

export function retrieveResourceEvidence(data,query,lessonId = null) {
  const terms = [...new Set(words(query).filter(word => word.length > 1 && !retrievalStopWords.has(word)))];
  if (!terms.length) return null;
  const topics = new Map((data.topics || []).map(topic => [topic.id,topic]));
  const lessons = new Map((data.lessons || []).map(lesson => [lesson.id,lesson]));
  const matches = (data.resourceChunks || []).filter(item => {
    const lesson = lessons.get(item.lesson_id);
    return lesson?.open && lesson.status === 'PUBLISHED' && (!lessonId || lesson.id === lessonId)
      && topics.get(lesson.topic_id)?.status === 'PUBLISHED';
  }).map(item => {
    const lesson = lessons.get(item.lesson_id);
    const topic = topics.get(lesson.topic_id);
    const matched = Number(item.matched_terms) || 0;
    const semantic = Number(item.semantic_score);
    return {
      ...item,lesson,matched,semantic,coverage:matched/terms.length,
      citation:`${topic.title} · ${lesson.title} · ${item.file_name}${item.source_locator ? ` · ${item.source_locator}` : ''}`,
    };
  }).filter(item => (item.matched > 0 && item.coverage >= (terms.length === 1 ? 1 : 0.5))
      || (Number.isFinite(item.semantic) && item.semantic >= 0.35))
    .sort((a,b) => (Number(b.hybrid_score)||0)-(Number(a.hybrid_score)||0)
      || b.coverage-a.coverage || b.matched-a.matched || b.semantic-a.semantic ||
      a.file_name.localeCompare(b.file_name) || a.resource_id.localeCompare(b.resource_id));
  const best = matches[0];
  return best ? {...best,excerpt:resourceExcerpt(best.content)} : null;
}

export function explain(d,p) {
  const subject = approvedSubject(d.actor.course.title);
  const vocabularyForCourse = vocabulary[subject] || [];
  const again = p.previous?.intent === 'explain' && /de hieu|don gian|vi du|noi lai|giai thich lai|ro hon/.test(p.q);
  const explicit = vocabularyForCourse.find(([,re]) => re.test(p.q));
  const term = explicit || (again && vocabularyForCourse.find(([label]) => label === p.previous.concept));
  const scope = p.term ? resolveObjectives(d,p) : resolveLesson(d,p);
  if (scope.reply) return scope.reply;
  const fallback = again && !explicit ? p.previous.lessonId : d.context.lessonId;
  const given = scope.lesson || byId(d.lessons,fallback);
  if (given && !given.open) return blocked();
  const possible = d.lessons.filter(l => l.open && (!given || given.id === l.id));
  const suggestions = () => clarify(`${d.actor.teacher ? 'Thầy/cô' : 'Em'} muốn tìm hiểu khái niệm nào trong bài học nào?`,pick(possible,'lessonId'));
  const fragments = possible.flatMap(l => l.description.split(/\n+/).filter(Boolean).map(text => ({l,text})));
  const match = term && fragments.find(({text}) => term[2].test(normalize(text)));
  const lesson = given || match?.l;
  if (!lesson && !term) return suggestions();
  const ref = {}, actions = [], sources = [];
  if (lesson) {
    ref.lessonId = lesson.id;
    actions.push(lessonButton(d,lesson));
    sources.push(d.actor.teacher ? 'content' : 'lessons');
  }
  if (term) ref.concept = term[0];
  const objectives = scope.rows || d.objectives.filter(o => o.lesson_id === lesson?.id &&
    (!again || !p.previous.objectiveId || o.id === p.previous.objectiveId));
  if (objectives.length === 1 && (p.term || again)) ref.objectiveId = objectives[0].id;
  let answer = '';
  if (match) {
    const sentences = match.text.split(/(?<=[.!?])\s+/);
    answer = again && sentences.length > 1 ? `Ví dụ gần gũi: ${brief(sentences.at(-1),420)}` : brief(match.text,580);
  } else if (lesson && !term && again && lesson.description) {
    answer = brief(lesson.description.split('\n')[0],420);
  } else if (lesson && !term && objectives.length) {
    const topic = byId(d.topics,lesson.topic_id);
    answer = `Chủ đề: ${brief(topic?.title)}\nBài học: ${brief(lesson.title)}\nMục tiêu của bài:\n${lines(objectives,nameOf)}`;
  } else if (lesson && !term && lesson.description) answer = brief(lesson.description,580);
  if (!answer && !term) return suggestions();
  return {answer:answer || 'Giải thích chung',ref,actions:actions.length ? actions : [action('userGuide')],sources};
}
