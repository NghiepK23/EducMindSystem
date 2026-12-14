import {action} from '../../../js/buddy/common.mjs';
import {assignmentButton, byId, brief, clarify, correctness, day, dueText, fraction, lessonButton, level, lines,
  mean, minute, nameOf, objectiveRows, pct, trendRows, workItems} from './facts.mjs';
import {blocked, resolveAssignment, resolveLesson, resolveObjectives, resolveStudent} from './resolve.mjs';

const pendingText = s => s && !s.graded_at ? ', còn chờ đánh giá' : '';
export function work(d,p) {
  const rows = workItems(d);
  const {item,reply} = resolveAssignment(d,p,rows);
  if (reply) return reply;
  const ref = {filter:p.filter, ...(p.period ? {period:p.period} : {})};
  const base = {ref,sources:['assignments'],actions:[action('assignments')]};
  if (item) {
    ref.assignmentId = item.id;
    if (item.open) base.actions = [assignmentButton(item)];
    const elapsed = item.end - d.now;
    const remaining = !item.submission && item.actionable && p.timeLeft ? ` Còn ${elapsed < minute ? 'dưới 1 phút' : `${Math.floor(elapsed / minute)} phút`}.` : '';
    const status = item.submission ? `đã nộp chính${pendingText(item.submission)}` : 'chưa nộp chính';
    return {...base,answer:`${brief(item.title)}: ${status}; ${dueText(d,item)}.${remaining}`, code:item.urgent ? 'DUE_SOON' : null};
  }
  let missing = rows.filter(a => !a.submission);
  let when = '';
  if (p.period === 'today') {
    missing = missing.filter(a => d.cal.key(a.due_at) === d.cal.today);
    when = ' đến hạn hôm nay';
  } else if (p.period === 'next_7_days') {
    missing = missing.filter(a => Date.parse(a.due_at) >= d.now && Date.parse(a.due_at) <= d.now + 7*day);
    when = ` đến hạn trong 7 ngày tới (đến ${d.cal.format(d.now + 7*day)})`;
  }
  const now = p.filter === 'actionable';
  const list = now ? missing.filter(a => a.actionable) : missing;
  if (!list.length) {
    const pending = rows.filter(a => a.submission && !a.submission.graded_at);
    const note = !now && !p.period && pending.length ? ` ${pending.length === 1 ? brief(pending[0].title) : `${pending.length} bài`} đã nộp, còn chờ đánh giá.` : '';
    return {...base,answer:`Em không còn bài ${now ? 'có thể nộp chính ngay' : 'chưa nộp'}${when}.${note}`};
  }
  if (list.length === 1) {
    ref.assignmentId = list[0].id;
    if (list[0].open) base.actions = [assignmentButton(list[0])];
  }
  const count = list.filter(a => a.actionable).length;
  const extra = !now && count < list.length ? ` Có thể nộp ngay: ${count}.` : '';
  const title = `Em còn ${list.length} bài ${now ? 'có thể nộp chính ngay' : 'chưa nộp'}${when}.${extra}`;
  return {...base,answer:`${title}\n${lines(list,a => `${brief(a.title)} · ${dueText(d,a)}.`)}`,
    code:list.some(a => a.urgent) ? 'DUE_SOON' : null};
}

export function result(d,p) {
  const scope = resolveAssignment(d,p,workItems(d),!!d.context.assignmentId && !/tong|tat ca/.test(p.q));
  if (scope.reply) return scope.reply;
  const a = scope.item;
  if (a && !a.open) return blocked();
  const options = {ref:a ? {assignmentId:a.id} : {},sources:a ? ['assignments'] : ['home'],actions:[assignmentButton(a)]};
  if (a && !a.submission) return {...options,answer:`Em chưa nộp bài chính “${brief(a.title)}”. Bài ${dueText(d,a)}.`};
  let subs = a ? [a.submission] : d.submissions;
  if (p.period === 'today') subs = subs.filter(s => s.graded_at && d.cal.key(s.graded_at) === d.cal.today);
  const right = correctness(subs);
  const scopeName = a ? brief(a.title) : p.period === 'today' ? 'Các bài đánh giá xong hôm nay' : 'Bài nộp chính';
  const pending = subs.filter(s => !s.graded_at).length;
  const waiting = pending ? ` Có ${pending} bài còn chờ đánh giá. Chỉ các câu đã được đánh giá mới được tính.` : '';
  if (!right.count) return {...options,status:'empty',answer:`${scopeName}: chưa có câu nào được đánh giá để tính tỷ lệ đúng.${waiting}`};
  return {...options,answer:`${scopeName}: em trả lời đúng ${right.label} câu đã đánh giá.${a ? ' Bài đã nộp.' : ''}${waiting}`};
}

export function trend(d) {
  const rows = trendRows(d.submissions,d.cal), filled = rows.filter(r => r.count);
  const answer = [`Tỷ lệ câu đúng · ${rows[0].date} – ${rows.at(-1).date}: có kết quả ${filled.length}/7 ngày.`];
  if (filled.length) answer.push(filled.map(r => `${r.date}: ${r.label}`).join(' · '));
  if (filled.length > 1) {
    const first = filled[0], last = filled.at(-1), diff = Math.round((last.value-first.value)*100);
    answer.push(`Từ ${first.date} đến ${last.date}, tỷ lệ ${diff ? `${diff > 0 ? 'tăng' : 'giảm'} ${Math.abs(diff)} điểm phần trăm` : 'không đổi sau khi làm tròn'}.`);
  } else answer.push('Cần ít nhất hai ngày có kết quả để so sánh.');
  answer.push('Chỉ tính bài chính đã đánh giá xong. Ngày chưa có kết quả không tính là 0%.');
  return {status:filled.length ? 'ok' : 'empty',answer:answer.join('\n'),sources:['home'],ref:{period:'last_7_days'},actions:[action('home')]};
}

// Cùng bộ xử lý mục tiêu cho hai vai trò, nhưng luôn tách kết quả cá nhân và cả lớp.
export function progress(d,p) {
  const selected = resolveObjectives(d,p);
  if (selected.reply) return selected.reply;
  const teacher = d.actor.teacher;
  const person = teacher ? resolveStudent(d,p) : {student:d.students[0]};
  if (person.reply) return person.reply;
  const individual = person.student;
  if (teacher && !individual && !/\blop\b/.test(p.q)) {
    const ref = selected.rows.length === 1 ? {lessonId:selected.rows[0].lesson_id,objectiveId:selected.rows[0].id} : {};
    return {...clarify('Thầy/cô muốn xem cả lớp hay một học sinh cụ thể?'),ref};
  }
  const title = teacher ? (individual ? individual.name : `Cả lớp ${d.actor.classroom.name}`) : 'Em';
  const ids = new Set(selected.rows.map(o => o.id));
  const rows = objectiveRows(d,individual?.id).filter(o => ids.has(o.id));
  const ref = teacher && individual ? {studentId:individual.id} : {};
  if (selected.lesson) ref.lessonId = selected.lesson.id;
  if (rows.length === 1) Object.assign(ref,{lessonId:rows[0].lesson_id,objectiveId:rows[0].id});
  const label = o => `${nameOf(o)} (${brief(o.lesson.title)})`;
  const isGap = p.intent === 'gaps';
  const page = isGap ? 'gaps' : 'progress';
  const base = {sources:[page],ref,actions:[action(page)]};
  if (p.plan?.entity === 'knowledge_gaps' && /\b(yeu|lo hong|can on)\b/.test(p.q) && /\b(vung|manh)\b/.test(p.q)) {
    const weak = rows.filter(o => o.gaps || (o.avg != null && level(d.actor.course,o.avg) === 'Cần ôn'));
    const strong = rows.filter(o => o.avg != null && level(d.actor.course,o.avg) === 'Vững');
    const describe = o => `${label(o)} · ${pct(o.avg)}${o.gaps ? ` · ${o.gaps} lỗ hổng mở` : ''}`;
    return {...base,sources:['progress','gaps'],actions:[action('progress'),action('gaps')],
      answer:`${title} · các mục tiêu cần ôn (${weak.length}):\n${lines(weak,describe) || 'Chưa có mục tiêu cần ôn trong phạm vi này.'}\n` +
        `Các mục tiêu vững (${strong.length}):\n${lines(strong,describe) || 'Chưa có đủ kết quả để xác định mục tiêu vững.'}`};
  }
  if (isGap) {
    const gaps = rows.filter(o => o.gaps);
    if (!gaps.length) return {...base,answer:`${title} hiện không có lỗ hổng đang mở trong phạm vi này.`};
    if (gaps.length === 1) base.actions.push(lessonButton(d,gaps[0].lesson));
    const count = gaps.reduce((sum,o) => sum + o.gaps,0);
    return {...base,code:'OPEN_GAP',answer:`${title} có ${count} lỗ hổng đang mở ở ${gaps.length} mục tiêu:\n${lines(gaps,o =>
      `${label(o)} · ${individual ? '' : `${o.gaps} lỗ hổng · `}nắm vững ${pct(o.avg)}`)}`,
      advice:teacher ? 'Xem chi tiết từng mục tiêu trước khi chọn hình thức hỗ trợ.' : 'Em thử đọc lại phần này, rồi nói bằng lời của mình và lấy một ví dụ nhé.'};
  }
  const withScores = rows.filter(o => o.n);
  if (!withScores.length) return {...base,status:'empty',answer:`${title} chưa có dữ liệu nắm vững${rows.length === 1 ? ` cho ${label(rows[0])}` : ''}.`};
  const strong = /\b(da vung|vung (muc|phan)|dat muc vung)\b/.test(p.q);
  const shown = strong ? withScores.filter(o => level(d.actor.course,o.avg) === 'Vững') : rows;
  const avg = mean(d.mastery.filter(m => ids.has(m.objective_id) && (!individual || individual.id === m.student_id)).map(m => m.mastery_score));
  const intro = strong ? `${title} có ${shown.length} mục tiêu ở mức Vững.` : `${title} có dữ liệu ở ${withScores.length}/${rows.length} mục tiêu. Mức nắm vững trung bình: ${pct(avg)}.`;
  const detail = lines(shown,o => `${label(o)} · ${pct(o.avg)}${o.n ? ` – ${level(d.actor.course,o.avg)}` : ''}${individual ? '' : ` (${o.n}/${d.students.length} học sinh)`}`);
  const milestone = !teacher && shown.find(o => o.id === d.milestone && o.n && level(d.actor.course,o.avg) === 'Vững');
  if (milestone) Object.assign(ref,{objectiveId:milestone.id,lessonId:milestone.lesson_id});
  return {...base,code:milestone ? 'MASTERY_REACHED' : null, answer:[intro,detail,milestone && `Em vừa đạt mức Vững ở ${milestone.code}!`].filter(Boolean).join('\n')};
}

export function practice(d,p) {
  const extra = /luot|luyen them|sau han/.test(p.q);
  const selection = resolveAssignment(d,p,workItems(d),extra);
  if (selection.reply) return selection.reply;
  const a = selection.item;
  if (a && !a.open) return blocked();
  if (a && extra) {
    const spent = d.attempts.filter(s => s.assignment_id === a.id).length;
    const cap = a.post_deadline_attempts;
    if (!Number.isSafeInteger(cap) || cap < 0) return {status:'partial',sources:['assignments'],actions:[assignmentButton(a)],
      answer:`${brief(a.title)}: ${dueText(d,a)}. Mình chưa kiểm tra được số lượt luyện thêm.`};
    const quota = a.window !== 'CLOSED' ? 'Chỉ kiểm tra lượt luyện thêm sau khi đóng nhận bài chính.' :
      `Đã dùng ${spent}/${cap} lượt luyện thêm, còn ${Math.max(0,cap-spent)} lượt. Luyện thêm không thay cho nộp bài chính.`;
    return {sources:['assignments'],ref:{assignmentId:a.id},actions:[assignmentButton(a)],
      answer:`${brief(a.title)}: ${a.submission ? 'đã' : 'chưa'} nộp chính, ${dueText(d,a)}. ${quota}`};
  }
  const active = /tong quan|goi y (?:nao )?moi/.test(p.q);
  const rows = d.recs.filter(r => !active || r.status === 'ACTIVE');
  const detail = lines(rows,r => `${nameOf(byId(d.objectives,r.objective_id))} · ${r.status === 'ACTIVE' ? 'mới' : 'đã nhận'}`);
  const finished = d.sessions.filter(s => s.status === 'COMPLETED').length;
  return {sources:[active ? 'home' : 'recommend'],actions:[action('recommend')],ref:{},
    answer:`Em có ${rows.length} gợi ý ${active ? 'mới' : 'còn hiệu lực'}${detail ? ':\n' + detail : '.'}\nĐã hoàn thành ${finished} phiên luyện theo gợi ý. Đây không phải số lượt luyện thêm sau hạn.`};
}

export function unlock(d,p) {
  const scope = resolveLesson(d,p,true,true);
  if (scope.reply) return scope.reply;
  const l = scope.lesson, s = l.state;
  const ref = {lessonId:l.id};
  const base = {ref,sources:['lessons']};
  if (l.open) return {...base,answer:`${brief(l.title)} đã mở. Nếu vẫn không vào được, em thử tải lại trang hoặc báo lỗi nhé.`,actions:[lessonButton(d,l),action('userFeedback')]};
  const a = byId(workItems(d),s?.blocking_assignment_id);
  if (!a?.open || !['WAITING_SUBMISSION','WAITING_GRADING','BELOW_THRESHOLD'].includes(s?.block_reason))
    return {...base,status:'partial',answer:'Mình chưa thể xác nhận điều kiện mở bài. Em hãy kiểm tra lại với giáo viên.'};
  ref.assignmentId = a.id;
  const info = {...base,sources:['lessons','assignments'],actions:[assignmentButton(a)]};
  const title = brief(a.title);
  if (s.block_reason === 'WAITING_SUBMISSION') return {...info,answer:`Bài học chưa mở vì cần nộp bài chính “${title}”. Bài ${dueText(d,a)}.`,
    advice:a.actionable ? 'Em có thể xem lại yêu cầu trước khi làm và nộp.' : 'Em hãy trao đổi với giáo viên để được hướng dẫn.'};
  if (s.block_reason === 'WAITING_GRADING') return {...info,answer:`Em đã nộp “${title}”, nhưng vẫn còn câu chờ giáo viên đánh giá. Em không cần nộp lại.`};
  if (s.threshold == null) return {...base,status:'partial',answer:'Mình chưa thể xác nhận ngưỡng mở bài.'};
  const right = a.submission && correctness([a.submission]);
  return {...info,answer:`Bài chính “${title}” cần đạt tỷ lệ câu đúng ${pct(s.threshold)} để mở bài.${right?.count ? ` Kết quả hiện tại: ${fraction(right.correct,right.count)}.` : ''}`,
    advice:'Em xem lại phần đã được đánh giá và trao đổi với giáo viên nhé.'};
}
