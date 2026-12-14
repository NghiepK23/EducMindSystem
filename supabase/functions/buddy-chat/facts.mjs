// Hàm tính thuần: đối chiếu dbAssignmentWindow, dbStudentCorrectnessTrend, tier,
// dbHomeTeacher và dbRepClassStats. Chỉ làm tròn khi hiển thị.
import {action} from '../../../js/buddy/common.mjs';
import {BuddyError} from './contract.mjs';

export const minute = 60000, day = 1440 * minute;
export const ratio = (n, count) => count > 0 ? n / count : null;
export const pct = value => value == null ? 'chưa có dữ liệu' : `${Math.round(100 * value)}%`;
export const fraction = (n, total) => total > 0 ? `${n}/${total} (${pct(n / total)})` : 'chưa có dữ liệu';
export const mean = numbers => ratio(numbers.reduce((sum,n) => sum + Number(n),0),numbers.length);
export const brief = (text, n = 160) => {
  const plain = String(text || '').replace(/\s+/g,' ').trim();
  return plain.length > n ? plain.slice(0,n - 1) + '…' : plain;
};
export const lines = (rows, describe) => rows.slice(0,5).map(r => '• ' + describe(r)).join('\n')
  + (rows.length > 5 ? `\nCòn ${rows.length - 5} mục. Xem danh sách đầy đủ bên dưới.` : '');
export const byId = (rows,id) => rows.find(r => r.id === id);
export const nameOf = o => `${o.code} · ${brief(o.description)}`;
export const lessonOf = (d,o) => byId(d.lessons,o.lesson_id);
export const lessonButton = (d,l) => action(d.actor.teacher ? 'content' : 'lessons', l?.open ? {topicId:l.topic_id,lessonId:l.id} : {});
export const assignmentButton = (a, teacher = false) => action('assignments', a?.open ? {id:a.id,...(teacher ? {detailTab:'submissions'} : {})} : {});
export const refused = (answer = 'Mình chỉ hỗ trợ thông tin được phép xem trong lớp đang chọn.') => ({status:'refused',answer});
export const clarify = (answer,choices = []) => ({status:'clarify',answer,choices});
export const pick = (rows,field,label = r => r.title) => rows.slice(0,4).map(r => ({id:r.id,field,label:brief(label(r),80)}));
export function unavailable() { throw new BuddyError(503,'LMS_UNAVAILABLE'); }

// Dùng ngày lịch theo IANA; không lấy 24 giờ trước làm ngày hôm qua khi đổi giờ mùa hè.
export function calendar(timeZone, now) {
  const date = new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
  const time = new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const key = t => date.format(new Date(t));
  const today = key(now);
  const format = t => `${key(t).split('-').reverse().join('/')} ${time.format(new Date(t))}`;
  const label = t => key(t) === today ? `${time.format(new Date(t))} hôm nay` : format(t);
  const days = Array.from({length:7}, (_,i) => new Date(Date.parse(today + 'T00:00:00Z') - (6-i)*day).toISOString().slice(0,10));
  return {key,today,format,label,days};
}

export function windowOf(a, now) {
  const due = Date.parse(a.due_at), late = Date.parse(a.late_close_at);
  if (!Number.isFinite(due) || (a.allow_late && a.late_close_at && !Number.isFinite(late))) unavailable();
  if (now <= due) return 'OPEN';
  if (a.allow_late && now <= late) return 'LATE';
  return 'CLOSED';
}
export function workItems(d) {
  const subs = new Map(d.submissions.map(s => [s.assignment_id,s]));
  return d.assignments.map(a => {
    const window = windowOf(a,d.now);
    const submission = subs.get(a.id);
    const end = Date.parse(window === 'LATE' ? a.late_close_at : a.due_at);
    const actionable = !submission && a.open && window !== 'CLOSED';
    const urgent = actionable && (window === 'LATE' || end - d.now <= day);
    return {...a,window,end,submission,actionable,urgent};
  }).sort((a,b) => Number(b.actionable)-Number(a.actionable) || a.end-b.end || a.id.localeCompare(b.id));
}
export function dueText(d,a) {
  const due = `hạn ${d.cal.label(a.due_at)}`;
  if (a.window === 'CLOSED') return `${due}, đã đóng nhận bài chính`;
  const state = a.window === 'LATE' ? `nhận muộn đến ${d.cal.label(a.end)}` : 'còn nhận đúng hạn';
  return `${due}, ${state}${a.open ? '' : ' nhưng bài chưa mở'}`;
}
export function correctness(subs) {
  let correct = 0, count = 0;
  for (const s of subs) {
    if (!Number.isInteger(s.correct_count) || !Number.isInteger(s.evaluated_count) || s.correct_count < 0 || s.correct_count > s.evaluated_count) unavailable();
    correct += s.correct_count;
    count += s.evaluated_count;
  }
  return {correct,count,value:ratio(correct,count),label:fraction(correct,count)};
}
export function trendRows(subs,cal) {
  const groups = new Map(cal.days.map(k => [k,[]]));
  for (const s of subs) if (s.graded_at && s.evaluated_count > 0) groups.get(cal.key(s.graded_at))?.push(s);
  return Array.from(groups, ([k,entries]) => ({date:k.slice(5).split('-').reverse().join('/'),...correctness(entries)}));
}
export function level(course,score) {
  const need = course.mastery_need_threshold, good = course.mastery_good_threshold;
  if (need == null || good == null || !(need >= 0 && need < good && good <= 1)) unavailable();
  return score < need ? 'Cần ôn' : score < good ? 'Đang tiến bộ' : 'Vững';
}
export function objectiveRows(d, studentId) {
  return d.objectives.map(o => {
    const matches = r => r.objective_id === o.id && (!studentId || r.student_id === studentId);
    const scores = d.mastery.filter(matches).map(m => m.mastery_score);
    const gaps = d.gaps.filter(matches);
    const lesson = lessonOf(d,o);
    return {...o,lesson,avg:mean(scores),n:scores.length,gaps:gaps.length,rec:d.recs.some(matches)};
  });
}
export function classStats(d,source) {
  const report = source === 'report';
  const scope = d.assignments.filter(a => report || a.status === 'PUBLISHED');
  const ids = new Set(scope.map(a => a.id));
  const subs = d.submissions.filter(s => ids.has(s.assignment_id));
  const people = d.students.map(student => {
    const mine = row => row.student_id === student.id;
    const own = subs.filter(mine);
    const gaps = d.gaps.filter(mine);
    const scores = d.mastery.filter(mine);
    const avg = mean(scores.map(row => row.mastery_score));
    const right = correctness(own);
    const rate = ratio(own.length,scope.length);
    const reasons = [];
    if (report && right.value != null && right.value < .5) reasons.push(`đúng ${right.label}, dưới 50%`);
    if (gaps.length >= (report ? 3 : 1)) reasons.push(`${gaps.length} lỗ hổng mở`);
    if (report && rate != null && rate < .7) reasons.push(`nộp ${fraction(own.length,scope.length)}, dưới 70%`);
    return {...student,gaps,avg,right,reasons,submitted:own.length,scores:scores.length};
  });
  const avg = report ? mean(people.map(s => s.avg).filter(m => m != null)) : mean(d.mastery.map(m => m.mastery_score));
  const total = people.length * scope.length;
  return {scope,people,avg,submitted:subs.length,total,right:correctness(subs),watch:people.filter(s => s.reasons.length),
    waiting:subs.filter(s => !s.graded_at).length,published:scope.filter(a => a.status === 'PUBLISHED').length};
}
