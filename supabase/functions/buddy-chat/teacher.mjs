import {action} from '../../../js/buddy/common.mjs';
import {assignmentButton, brief, byId, classStats, fraction, lines, nameOf, objectiveRows, pct} from './facts.mjs';
import {resolveAssignment, resolveStudent} from './resolve.mjs';

const label = source => source === 'report' ? 'Báo cáo tiến bộ' : 'Tổng quan';
const format = stats => fraction(stats.submitted,stats.total);
const panel = source => ({sources:[source],actions:[action(source)],ref:{source}});

export function overview(d,p) {
  const home = classStats(d,'home');
  const students = `Lớp ${d.actor.classroom.name} · ${home.people.length} học sinh`;
  if (/tong quan/.test(p.q) && /bao cao/.test(p.q)) {
    const report = classStats(d,'report');
    return {answer:`${students}.\n• Tổng quan: ${home.scope.length} bài đã xuất bản, nộp ${format(home)}, nắm vững ${pct(home.avg)} (trung bình mọi dòng có dữ liệu).\n• Báo cáo: ${report.scope.length} bài, gồm cả ${report.scope.length-home.published} bài nháp, nộp ${format(report)}, nắm vững ${pct(report.avg)} (trung bình từng em trước).\nHai màn hình dùng tập bài và cách tính trung bình khác nhau.`,
      sources:['home','report'],actions:[action('home'),action('report')]};
  }
  const report = p.source === 'report';
  const stats = report ? classStats(d,p.source) : home;
  const info = report ? `Tính ${stats.scope.length} bài, trong đó ${stats.scope.length-stats.published} bài nháp.` : `Có ${stats.published} bài đã xuất bản.`;
  return {...panel(p.source),answer:`${students} · ${label(p.source)}. ${info}\n• Đã nộp: ${format(stats)}.\n• Câu đúng: ${stats.right.label}.\n• Mức nắm vững trung bình: ${pct(stats.avg)}.\n• ${stats.waiting} bài nộp còn chờ đánh giá.\n• ${stats.watch.length} học sinh cần ${report ? 'quan tâm' : 'hỗ trợ'}.`};
}

export function support(d,p) {
  const {watch} = classStats(d,p.source);
  const report = p.source === 'report';
  const criteria = report ? 'Đúng dưới 50%, có từ 3 lỗ hổng mở hoặc nộp dưới 70%.' : 'Có ít nhất 1 lỗ hổng mở.';
  return {...panel(p.source),code:watch.some(s => s.gaps.length) ? 'OPEN_GAP' : null,
    answer:`${label(p.source)} · ${watch.length} học sinh cần ${report ? 'quan tâm' : 'hỗ trợ'}. ${criteria}\n${lines(watch,s => `${brief(s.name)}: ${s.reasons.join('; ')}.`)}`,
    advice:watch.length ? 'Thầy/cô có thể mở Báo cáo tiến bộ, chọn từng em ở “Xem theo” để kiểm tra thêm.' : null,
    actions:[action('report'),action('gaps')]};
}

export function learner(d,p) {
  const person = resolveStudent(d,p,true);
  if (person.reply) return person.reply;
  const stats = classStats(d,p.source);
  const s = byId(stats.people,person.student.id);
  const gaps = s.gaps.map(g => byId(d.objectives,g.objective_id));
  const more = d.objectives.length - s.scores;
  return {sources:[p.source,'progress','gaps'],actions:[action('report')],ref:{source:p.source,studentId:s.id},
    answer:`${brief(s.name)} · ${label(p.source)}\n• Đã nộp: ${fraction(s.submitted,stats.scope.length)}.\n• Câu đúng: ${s.right.label}.\n• Nắm vững: ${pct(s.avg)}${more ? `, chưa có kết quả ở ${more} mục tiêu` : ''}.\n${gaps.length ? `Có ${gaps.length} mục tiêu cần ôn:\n${lines(gaps,nameOf)}` : 'Không có lỗ hổng đang mở.'}`,
    advice:'Trong Báo cáo tiến bộ, thầy/cô chọn đúng học sinh ở mục “Xem theo”.'};
}

export function submissionRate(d,p) {
  if (!d.assignments.length) return {status:'empty',sources:['assignments'],answer:'Chưa có bài tập trong môn này.',actions:[action('assignments')]};
  const scope = resolveAssignment(d,p,d.assignments,true);
  if (scope.reply) return scope.reply;
  const a = scope.item;
  const subs = d.submissions.filter(s => s.assignment_id === a.id);
  const ids = new Set(subs.map(s => s.student_id));
  const missing = d.students.filter(s => !ids.has(s.id));
  const waiting = subs.filter(s => !s.graded_at).map(s => byId(d.students,s.student_id));
  const details = /\b(ai|em nao|hoc sinh nao|ten|danh sach|ban nao)\b/.test(p.q);
  const list = /\b(da nop|da gui)\b/.test(p.q) && !/chua nop/.test(p.q) ? d.students.filter(s => ids.has(s.id)) : missing;
  const draft = a.status !== 'PUBLISHED';
  const title = brief(a.title);
  const answer = draft ? `${title} đang ở bản nháp, chưa giao cho lớp.` :
    `${title}: đã nộp ${fraction(ids.size,d.students.length)}. Còn ${missing.length} em chưa nộp và ${waiting.length} bài nộp đang chờ đánh giá.`;
  const names = !draft && details && list.length ? `\n${list === missing ? 'Chưa nộp' : 'Đã nộp'}:\n${lines(list,s => brief(s.name))}` : '';
  const hold = !draft && details && waiting.length ? `\nChờ đánh giá: ${waiting.slice(0,5).map(s => brief(s.name)).join(', ')}.` : '';
  return {answer:answer+names+hold,sources:['assignments'],ref:{assignmentId:a.id},actions:[assignmentButton(a,!draft)]};
}

export function waiting(d,p) {
  const scope = resolveAssignment(d,p,d.assignments);
  if (scope.reply) return scope.reply;
  const items = scope.item ? [scope.item] : d.assignments;
  const groups = items.map(a => ({a,subs:d.submissions.filter(s => s.assignment_id === a.id && !s.graded_at)})).filter(g => g.subs.length);
  const total = groups.reduce((sum,g) => sum + g.subs.length,0);
  const names = /\b(ai|ten|em nao|danh sach)\b/.test(p.q);
  const summary = lines(groups,g => `${brief(g.a.title)} · ${g.subs.length} bài${names ? ` (${g.subs.slice(0,5).map(s => brief(byId(d.students,s.student_id).name)).join(', ')})` : ''}`);
  return {answer:`Thầy/cô còn ${total} bài nộp chờ đánh giá${summary ? `:\n${summary}` : '.'}`,
    sources:['assignments'],ref:groups.length === 1 ? {assignmentId:groups[0].a.id} : {},
    actions:groups.length ? [assignmentButton(groups[0].a,true),...(groups.length > 1 ? [action('assignments')] : [])] : [action('assignments')]};
}

export function review(d) {
  const rows = objectiveRows(d).filter(o => o.avg != null);
  const low = rows.filter(o => o.avg < .8).sort((a,b) => a.avg-b.avg || a.code.localeCompare(b.code));
  const prefix = !rows.length ? 'Chưa có kết quả nắm vững để chọn mục tiêu ôn chung.' : `Báo cáo có ${low.length} mục tiêu dưới 80%.`;
  const detail = lines(low,o => `${brief(o.lesson.title)} · ${nameOf(o)}: ${pct(o.avg)} (${o.n}/${d.students.length} học sinh có dữ liệu), ${o.gaps} lỗ hổng mở.`);
  const first = low[0];
  return {...panel('report'),status:rows.length ? 'ok' : 'empty',answer:[prefix,detail].filter(Boolean).join('\n'),
    advice:first ? `Ưu tiên ${first.code} vì có mức trung bình thấp nhất. ${first.n < d.students.length
      ? 'Nên bổ sung dữ liệu đánh giá cho các em chưa có kết quả trước khi quyết định nội dung ôn chung.'
      : 'Nên tổ chức hoạt động ôn tập chung cho mục tiêu này bằng ví dụ minh họa, sau đó đánh giá lại mức độ nắm vững của lớp.'}` : null};
}
