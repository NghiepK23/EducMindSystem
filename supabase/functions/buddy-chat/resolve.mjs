import {normalize, action} from '../../../js/buddy/common.mjs';
import {byId, clarify, pick, refused, lessonOf, brief} from './facts.mjs';

const contains = (q, word) => !!word && ` ${q} `.includes(` ${word} `);
export const named = (q,rows) => rows.filter(r => contains(q,normalize(r.title)));
const recent = /\b(vua (noi|nhac|hoi)|bai (do|ay)|em ay|ban ay|muc tieu do|phan do)\b/;
const demonstrative = /\bbai (?:tap |hoc )?nay\b/;
const prefersHistory = p => recent.test(p.q) || (p.continuation && !demonstrative.test(p.q));
const choice = (rows,field,question) => ({reply:clarify(question,pick(rows,field))});
export const blocked = () => refused('Mình không thể cung cấp nội dung hoặc mở bài đang khóa. Em có thể hỏi về điều kiện mở bài.');

// “Bài này” bám theo màn hình; “bài vừa nói” không được ngầm lấy bài đầu tiên trong danh sách.
export function resolveAssignment(d,p,rows,required = false) {
  const explicit = named(p.q,rows);
  const ask = d.actor.teacher ? 'Thầy/cô muốn xem bài tập nào?' : 'Em muốn xem bài tập nào?';
  if (explicit.length > 1) {
    const item = byId(explicit,d.context.assignmentId);
    return item ? {item} : choice(explicit,'assignmentId',ask);
  }
  if (explicit.length) return {item:explicit[0]};
  const focus = d.context.assignmentId;
  const last = p.previous?.assignmentId;
  const specific = required || p.timeLeft || demonstrative.test(p.q) || recent.test(p.q);
  if (!specific) return {};
  const id = prefersHistory(p) ? last || focus : focus || last;
  const item = byId(rows,id);
  if (item) return {item};
  if (rows.length === 1 && required && !p.timeLeft && !recent.test(p.q)) return {item:rows[0]};
  const candidates = p.timeLeft && p.previous?.intent === 'work' ? rows.filter(a => !a.submission) : rows;
  return choice(candidates,'assignmentId',ask);
}

export function resolveLesson(d,p,required = false,unlock = false) {
  const prev = p.previous;
  const open = d.lessons.filter(l => unlock || l.open);
  const ask = `${d.actor.teacher ? 'Thầy/cô' : 'Em'} muốn xem bài học nào?`;
  const matches = p.lesson ? d.lessons.filter(l => contains(normalize(l.title),`bai ${p.lesson}`)) : named(p.q,d.lessons);
  if (p.lesson && !matches.length) return choice(open,'lessonId',ask);
  let lesson = matches.length === 1 ? matches[0] : byId(matches,d.context.lessonId);
  if (matches.length > 1 && !lesson) return choice(matches.filter(l => unlock || l.open),'lessonId',ask);
  const last = byId(d.lessons,prev?.lessonId);
  const current = byId(d.lessons,d.context.lessonId);
  if (!lesson && (required || demonstrative.test(p.q) || recent.test(p.q) || p.term || d.context.objectiveId || (p.intent === 'explain' && p.continuation))) {
    lesson = prefersHistory(p) ? last || current : current || (recent.test(p.q) ? last : undefined);
  }
  if (!lesson && (required || demonstrative.test(p.q) || recent.test(p.q))) return choice(open,'lessonId',ask);
  if (lesson && !lesson.open && !unlock) return {reply:blocked()};
  return {lesson};
}

export function resolveObjectives(d,p) {
  const scope = resolveLesson(d,p);
  if (scope.reply) return scope;
  let rows = d.objectives.filter(o => !scope.lesson || scope.lesson.id === o.lesson_id);
  const continued = recent.test(p.q) || (p.continuation && !p.term && !p.lesson && p.previous?.intent === p.intent);
  const selected = d.context.objectiveId || (continued && p.previous?.objectiveId);
  if (p.term) rows = rows.filter(o => normalize(o.code) === normalize(p.term));
  if (selected && byId(rows,selected)) rows = [byId(rows,selected)];
  if (p.term && rows.length > 1) return {reply:clarify(`${d.actor.teacher ? 'Thầy/cô' : 'Em'} muốn xem ${p.term} trong bài nào?`,
    pick(rows,'objectiveId',o => `${brief(lessonOf(d,o).title)} · ${o.code}`))};
  if (p.term && !rows.length) return {reply:clarify('Mình chưa xác định được mục tiêu. Hãy chọn bài học và kiểm tra lại mã LO.',pick(d.lessons.filter(l => l.open),'lessonId'))};
  return {lesson:scope.lesson || (rows.length === 1 && (p.term || selected) ? lessonOf(d,rows[0]) : undefined),rows};
}

export function resolveStudent(d,p,required = false) {
  const ask = {reply:{...clarify('Thầy/cô chọn học sinh trong Báo cáo tiến bộ → Xem theo rồi hỏi lại nhé.'),actions:[action('report')]}};
  if (/\b(ca lop|cua lop|toan lop|trung binh lop|lop (?:minh|toi|nay|\d+[a-z]\d+))\b/.test(p.q)) return required ? ask : {};
  // Ưu tiên tên đầy đủ, có dấu. Khi người hỏi chỉ nêu tên gọi, không đoán theo thứ tự danh sách.
  const signed = s => s.normalize('NFC').toLocaleLowerCase('vi').replace(/[^\p{L}0-9]+/gu,' ').trim();
  const pointing = /\b(?:hoc sinh|em|ban) (?:nay|ay|do|dang (?:xem|chon))\b/.test(p.q);
  const queries = pointing ? [] : [[signed(p.message),signed],[p.q,normalize]];
  for (const [q,canon] of queries) {
    const full = d.students.filter(s => s.name.trim().includes(' ') && contains(q,canon(s.name)));
    const matches = full.length ? full : d.students.filter(s => {
      const short = canon(s.name).split(' ').at(-1);
      // Không nhầm “nắm vững”, “trung bình”, “chỉ tính” với tên Nam, Bình, Chi.
      const words = canon === normalize ? q.replace(/\b(nam vung|trung binh|chi tinh|chi xem)\b/g,'') : q;
      return contains(words,short);
    });
    if (matches.length > 1) return ask;
    if (matches.length === 1) return {student:matches[0]};
  }
  const unnamed = p.q.replace(/\b(?:cua |cho )?(?:hoc sinh|em|ban) (?:nay|ay|do|dang (?:xem|chon))\b/g,'');
  if (/\b(?:cua|cho|hoc sinh|hs|ban|em) (?!lop|bai|lo\d|muc|nay|do|ay|nao|can|trong)\w+/.test(unnamed) ||
      (required && !/\b(hoc sinh nay|em nay|ban nay|em ay|ban ay|hien tai|dang (xem|chon))\b/.test(p.q) && /^(?!ket qua|tinh hinh|tien do|diem|ho tro|bao cao|con |the )\w+ (tien bo|hoc|the nao|dat|dung|da |can (?:ho tro|quan tam|chu y))/.test(p.q)))
    return {reply:refused()};
  const id = prefersHistory(p) ? p.previous?.studentId || d.context.studentId : d.context.studentId;
  const student = byId(d.students,id);
  if (student) return {student};
  return required ? ask : {};
}
