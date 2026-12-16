/* EducMind · js/db/12-schedule.js
   Trang “Lịch & việc cần làm”: danh sách việc TỰ ĐỘNG lấy từ dữ liệu của lớp đang chọn
   (hạn nộp bài tập, bài nộp còn câu chưa đánh giá, lỗ hổng kiến thức) —
   không có bảng “việc cần làm” riêng, không nhập tay. Kèm lịch tháng với các mốc sự kiện. */

const DB_SCHED_PRIO = ['Quá hạn', 'Hôm nay', 'Sắp tới', 'Nhắc lịch'];
const dbSchedDay = (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
let DB_SCHED_SEL = '';   // ngày đang chọn trên lịch ('' = mọi ngày)
let DB_SCHED_MONTH = ''; // tháng đang xem (YYYY-MM; '' = tháng hiện tại)
let DB_SCHED_TAB = 'calendar'; // tab đang xem: calendar, tasks
let DB_SCHED_DONE = new Set();
let DB_SCHED_DELETED = new Set();
let DB_SCHED_CURRENT_KEYS = [];

function dbSchedScope() {
  // Trạng thái hoàn tất/xóa chỉ áp dụng trong lớp hiện tại, không lẫn việc giữa các lớp.
  return DB.classId || '';
}
function dbSchedLoadState() {
  const saved = window.EducMindUserPreferences.get('schedule_state', {})[dbSchedScope()] || {};
  DB_SCHED_DONE = new Set(Array.isArray(saved.done) ? saved.done : []);
  DB_SCHED_DELETED = new Set(Array.isArray(saved.deleted) ? saved.deleted : []);
}
async function dbSchedSaveState() {
  const state = {...window.EducMindUserPreferences.get('schedule_state', {})};
  state[dbSchedScope()] = {done:[...DB_SCHED_DONE],deleted:[...DB_SCHED_DELETED]};
  await window.EducMindUserPreferences.set({schedule_state:state});
}
function dbSchedEmpty(text) {
  return `<div class="db-sched-empty-actions">${dbBtn('Xóa', 'schedDeleteAll', {}, 'light mini danger-soft db-sched-empty-delete')}</div>
    <div class="empty db-empty db-sched-empty"><span>${h(text)}</span></div>`;
}

DB_PAGES.schedule = {
  title: 'Lịch & việc cần làm',
  sub: () => 'Việc cần làm tự động cập nhật từ bài tập và tiến độ học tập của lớp.',
  async load() {
    if (!DB.classId) return {};
    const content = await dbLoadContent();
    const assignments = DB.course ? await dbCall(EducMindDB.listAssignments(DB.course.id)) : [];
    // Danh sách việc được suy ra từ bài tập, bài nộp, mastery và gaps; roster chỉ cần cho giáo viên.
    const [submissions, mastery, gaps, roster] = await Promise.all([
      dbCallIn(EducMindDB.listSubmissions, assignments.map((a) => a.id)),
      dbCallIn(EducMindDB.listMastery, content.objectives.map((o) => o.id)), dbCallIn(EducMindDB.listGaps, content.objectives.map((o) => o.id)),
      dbIsTeacher() ? dbLoadRoster() : { members: [], profiles: {} },
    ]);
    return { ...content, assignments, submissions, mastery, gaps, ...roster };
  },
  view(d) {
    if (!DB.classId) return `<section class="panel">${dbEmpty('Hãy chọn một lớp để xem lịch.')}</section>`;
    dbSchedLoadState();
    const allItems = dbIsTeacher() ? dbSchedTeacher(d) : dbSchedStudent(d);
    DB_SCHED_CURRENT_KEYS = allItems.map((x) => x.key);
    const items = allItems
      .filter((x) => !DB_SCHED_DELETED.has(x.key))
      .sort((x, y) => x.prio - y.prio || x.at - y.at);
    const taskCount = items.filter((x) => !DB_SCHED_DONE.has(x.key)).length;
    const visibleItems = DB_SCHED_SEL
      ? items.filter((x) => Number.isFinite(x.at) && dbSchedDay(x.at) === DB_SCHED_SEL)
      : items;
    return `<div class="folder-tabs split-2 db-settings-tabs db-progress-tabs db-sched-tabs" role="tablist" aria-label="Nội dung lịch và việc cần làm">
      <button id="db-sched-tab-calendar" type="button" role="tab" aria-selected="${dbUiTab('selectScheduleTab', DB_SCHED_TAB) === 'calendar'}" aria-controls="db-sched-panel-calendar" data-act="selectScheduleTab" data-tab="calendar">Lịch</button>
      <button id="db-sched-tab-tasks" type="button" class="db-sched-task-tab" role="tab" aria-selected="${dbUiTab('selectScheduleTab', DB_SCHED_TAB) === 'tasks'}" aria-controls="db-sched-panel-tasks" data-act="selectScheduleTab" data-tab="tasks" aria-label="Việc cần làm, ${taskCount} việc">Việc cần làm${taskCount ? `<span class="nb" aria-hidden="true">${taskCount}</span>` : ''}</button>
    </div>
    <div class="db-schedule-layout db-sched-tabs-layout">${dbSchedCalendar(items)}
    <section id="db-sched-panel-tasks" class="panel db-sched-tasks db-settings-tab-panel" role="tabpanel" aria-labelledby="db-sched-tab-tasks" ${dbUiTab('selectScheduleTab', DB_SCHED_TAB) !== 'tasks' ? 'hidden' : ''}>
      <header class="db-sched-tasks-head">
        <span class="db-sched-heading-icon is-tasks">${ic('assignments', 19)}</span>
        <div><h2 id="db-h-sch">Việc cần làm</h2></div>
      </header>
      <div class="db-sched-list">${visibleItems.map((x) => dbSchedItem(x, DB_SCHED_DONE.has(x.key))).join('') || dbSchedEmpty(DB_SCHED_SEL ? 'Không có việc nào trong ngày đang chọn.' : 'Chưa có việc cần làm.')}</div>
    </section></div>`;
  },
};

/* --- suy ra việc cần làm từ dữ liệu sẵn có --- */
/* Mức ưu tiên là bậc sắp xếp, không lưu trên máy chủ:
   0 quá hạn, 1 hôm nay, 2 trong ba ngày tới, 3 các sự kiện xa hơn. */
function dbSchedPrio(at) {
  const now = dbNow(), day = 86400000;
  if (at < now) return 0;
  if (dbSchedDay(at) === dbSchedDay(now)) return 1;
  if (at <= now + 3 * day) return 2;
  return 3;
}
function dbSchedStudent(d) {
  // Học sinh chỉ thấy bài đã xuất bản chưa nộp; bài quá hạn vẫn được liệt kê để thể hiện
  // khả năng nộp bù (nếu được phép), và mỗi lỗ hổng mở tạo một việc ôn theo mục tiêu.
  const mine = Object.fromEntries(d.submissions.map((s) => [s.assignment_id, s]));
  const items = [];
  for (const a of d.assignments) {
    if (a.status !== 'PUBLISHED' || mine[a.id]) continue;
    const w = dbAssignmentWindow(a), at = new Date(a.due_at).getTime();
    if (w === 'CLOSED') items.push({ key: 'assignment:' + a.id + ':late', prio: 0, at, title: 'Bài tập quá hạn: ' + a.title, meta: 'Hạn ' + dbDateTime(a.due_at) + ' — cần nộp bổ sung nếu giáo viên cho phép', page: 'assignments', arg: { id: a.id }, label: 'Nộp bù' });
    else items.push({ key: 'assignment:' + a.id + ':submit', prio: dbSchedPrio(at), at, title: 'Nộp bài tập: ' + a.title, meta: 'Hạn ' + dbDateTime(a.due_at), page: 'assignments', arg: { id: a.id }, label: 'Làm bài' });
  }
  const byObj = dbById(d.objectives);
  for (const g of d.gaps.filter((x) => x.status === 'OPEN')) {
    const o = byObj[g.objective_id]; if (!o) continue;
    items.push({ key: 'gap:' + g.objective_id, prio: 3, at: new Date(g.opened_at).getTime(), title: 'Ôn tập lỗ hổng: ' + dbFormatObjectiveCode(o.code), meta: h(o.description) + ' — kết quả mới nhất dưới ' + Math.round(Number(DB.course?.gap_open_threshold ?? 0.4) * 100) + '%', page: 'progress', arg: {}, label: 'Xem tiến độ' });
  }
  return items;
}
function dbSchedTeacher(d) {
  // Giáo viên cần đánh giá mọi bài nộp chưa chấm và theo dõi các hạn sắp đến;
  // bản nháp được gộp thành một nhắc việc duy nhất.
  const subsBy = dbGroup(d.submissions, 'assignment_id'), items = [];
  for (const a of d.assignments) {
    const subs = subsBy[a.id] || [], un = subs.filter((s) => s.graded_at == null);
    const at = new Date(a.due_at).getTime();
    if (un.length) items.push({ key: 'assignment:' + a.id + ':grading', prio: 1, at, title: 'Đánh giá câu trả lời: ' + a.title, meta: un.length + ' bài nộp còn câu chờ đánh giá', page: 'assignments', arg: { id: a.id }, label: 'Đánh giá' });
    if (a.status === 'PUBLISHED' && at > dbNow() && at < dbNow() + 7 * 86400000) items.push({ key: 'assignment:' + a.id + ':deadline', prio: dbSchedPrio(at), at, title: 'Bài tập sắp đến hạn: ' + a.title, meta: 'Hạn ' + dbDateTime(a.due_at) + ' · ' + subs.length + '/' + d.members.length + ' đã nộp', page: 'assignments', arg: { id: a.id }, label: 'Xem' });
  }
  const drafts = d.assignments.filter((a) => a.status === 'DRAFT').length + d.lessons.filter((l) => l.status === 'DRAFT').length;
  if (drafts) items.push({ key: 'drafts', prio: 3, at: dbNow(), title: 'Hoàn thiện nội dung còn nháp', meta: drafts + ' bài tập / bài học đang là bản nháp', page: 'content', arg: {}, label: 'Mở' });
  return items;
}
function dbSchedItem(x, done) {
  return `<div class="db-sched-item prio-${x.prio}" data-day="${x.at ? dbSchedDay(x.at) : ''}" data-act="schedOpen" data-sched-key="${h(x.key)}" data-page="${h(x.page)}"${x.arg.id ? ` data-id="${h(x.arg.id)}"` : ''}>
    <span class="db-sched-badge">${DB_SCHED_PRIO[x.prio]}</span>
    <div class="db-sched-body"><div class="db-sched-title"><span class="db-sched-status ${done ? 'is-done' : 'is-pending'}" aria-label="${done ? 'Đã xong' : 'Chưa xong'}" title="${done ? 'Đã xong' : 'Chưa xong'}">${ic(done ? 'check' : 'clock', 16)}</span><b>${h(x.title)}</b></div><div class="muted">${x.meta}</div></div>
    ${dbBtn(x.label, 'schedOpen', { page: x.page, 'sched-key': x.key, ...x.arg }, 'light mini')}
    ${dbBtn('Xóa', 'schedDelete', { 'sched-key': x.key }, 'light mini danger-soft db-sched-delete')}</div>`;
}
DB_ACT.schedOpen = async (el) => {
  const key = el.dataset.schedKey;
  if (key && !DB_SCHED_DONE.has(key)) {
    // Đánh dấu hoàn tất trước khi điều hướng; nếu lưu sở thích lỗi thì khôi phục từ bản đã lưu.
    DB_SCHED_DONE.add(key);
    try { await dbSchedSaveState(); }
    catch (error) { dbSchedLoadState(); throw error; }
  }
  const { act, schedKey, page, ...arg } = el.dataset;
  return dbGo(page, arg);
};
DB_ACT.schedDelete = async (el) => {
  const key = el.dataset.schedKey;
  if (key) {
    DB_SCHED_DELETED.add(key);
    try { await dbSchedSaveState(); }
    catch (error) { dbSchedLoadState(); throw error; }
  }
  render();
};
DB_ACT.schedDeleteAll = async () => {
  DB_SCHED_CURRENT_KEYS.forEach((key) => DB_SCHED_DELETED.add(key));
  try { await dbSchedSaveState(); }
  catch (error) { dbSchedLoadState(); throw error; }
  render();
};
/* Lịch tháng: ô ngày có mốc sự kiện thì tô màu; bấm ngày để lọc danh sách việc. */
function dbSchedVisibleMonth() {
  if (!DB_SCHED_MONTH) { const now = new Date(); return new Date(now.getFullYear(), now.getMonth(), 1); }
  const [year, month] = DB_SCHED_MONTH.split('-').map(Number);
  return new Date(year, month - 1, 1);
}
function dbSchedMoveMonth(delta) {
  const month = dbSchedVisibleMonth();
  const next = new Date(month.getFullYear(), month.getMonth() + delta, 1);
  DB_SCHED_MONTH = next.getFullYear() + '-' + String(next.getMonth() + 1).padStart(2, '0');
  DB_SCHED_SEL = '';
  render();
}
function dbSchedCalendar(items) {
  const now = new Date(), month = dbSchedVisibleMonth(), y = month.getFullYear(), m = month.getMonth();
  const first = new Date(y, m, 1), startDow = (first.getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate();
  const byDay = {};
  items.forEach((x) => {
    if (Number.isFinite(x.at)) {
      const key = dbSchedDay(x.at);
      (byDay[key] = byDay[key] || []).push(x);
    }
  });
  const cells = [];
  for (let i = 0; i < startDow; i++) cells.push('<div class="db-cal-cell empty"></div>');
  for (let day = 1; day <= days; day++) {
    const key = y + '-' + String(m + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0'), ev = byDay[key] || [];
    cells.push(`<button type="button" class="db-cal-cell${ev.length ? ' has-ev' : ''}${DB_SCHED_SEL === key ? ' sel' : ''}${key === dbSchedDay(now) ? ' today' : ''}" data-act="schedDay" data-day="${key}" aria-label="Ngày ${day}/${m + 1}/${y}, ${ev.length} việc" aria-pressed="${DB_SCHED_SEL === key}" title="${ev.length} sự kiện"><span class="db-cal-num">${day}</span>${ev.length ? `<span class="db-cal-dot">${ev.length}</span>` : ''}</button>`);
  }
  return `<section id="db-sched-panel-calendar" class="panel db-sched-calendar db-settings-tab-panel" role="tabpanel" aria-labelledby="db-sched-tab-calendar" ${dbUiTab('selectScheduleTab', DB_SCHED_TAB) !== 'calendar' ? 'hidden' : ''}>
    <div class="db-sched-info-row">${dbInfo('Chọn một ngày để xem việc cần làm. Dấu tròn cho biết số sự kiện trong ngày.', 'Cách sử dụng lịch')}</div>
    <div class="db-sched-month-bar">
      <h2 id="db-h-cal"><span class="db-sched-heading-icon">${ic('calendar', 19)}</span><span>Lịch tháng ${m + 1}/${y}</span></h2>
      <div class="db-sched-month-actions">
        <button type="button" class="btn light mini" data-act="schedMonthPrev" aria-label="Tháng trước" title="Tháng trước">‹</button>
        <button type="button" class="btn light mini" data-act="schedMonthNext" aria-label="Tháng sau" title="Tháng sau">›</button>
        ${dbBtn('Tháng hiện tại', 'schedMonthToday', {}, 'light mini')}
        ${DB_SCHED_SEL ? dbBtn('Bỏ lọc ngày', 'schedAll', {}, 'light mini') : ''}
      </div>
    </div>
    <div class="db-cal">${['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((x) => `<div class="db-cal-head">${x}</div>`).join('')}${cells.join('')}</div>
  </section>`;
}
DB_ACT.schedDay = (el) => {
  DB_SCHED_SEL = DB_SCHED_SEL === el.dataset.day ? '' : el.dataset.day;
  render();
};
DB_ACT.schedAll = () => { DB_SCHED_SEL = ''; render(); };
DB_ACT.schedMonthPrev = () => dbSchedMoveMonth(-1);
DB_ACT.schedMonthNext = () => dbSchedMoveMonth(1);
DB_ACT.schedMonthToday = () => { DB_SCHED_MONTH = ''; DB_SCHED_SEL = ''; render(); };
DB_ACT.selectScheduleTab = (el) => {
  if (!['calendar', 'tasks'].includes(el.dataset.tab)) return;
  DB_SCHED_TAB = el.dataset.tab;
  render();
};
