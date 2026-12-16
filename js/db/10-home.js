/* EducMind · js/db/10-home.js
   Trang Tổng quan của giáo viên và học sinh. */

/* Chỉ nạp dữ liệu của lớp đang chọn; quản trị viên dùng API tổng quan toàn hệ thống
   và không cần chuỗi truy vấn bài tập, nội dung hay học sinh của một lớp cụ thể. */
DB_PAGES.home = {
  title: 'Tổng quan',
  async load() {
    if (dbIsAdmin()) return await dbCall(EducMindDB.adminOverview());
    if (!DB.classId) return {};
    const content = await dbLoadContent();
    const assignments = DB.course ? await dbCall(EducMindDB.listAssignments(DB.course.id)) : [];
    const objIds = content.objectives.map((o) => o.id);
    const [submissions, mastery, gaps, recsAll, roster] = await Promise.all([
      dbCallIn(EducMindDB.listSubmissions, assignments.map((a) => a.id)),
      dbCallIn(EducMindDB.listMastery, objIds), dbCallIn(EducMindDB.listGaps, objIds),
      dbIsTeacher() ? [] : dbCall(EducMindDB.listRecommendations()), dbIsTeacher() ? dbLoadRoster() : { members: [], profiles: {} },
    ]);
    const objSet = new Set(objIds);
    return { ...content, assignments, submissions, mastery, gaps, ...roster, recs: recsAll.filter((r) => r.objective_id && objSet.has(r.objective_id)) };
  },
  view(d) { return dbIsAdmin() ? dbAdminHome(d) : dbIsTeacher() ? dbHomeTeacher(d) : dbHomeStudent(d); },
};
const dbTodo = (title, meta, page, arg, label) => `<div class="item"><div><b>${title}</b><div class="muted">${meta}</div></div>${dbBtn(label, 'go', { page, ...arg }, 'light mini')}</div>`;

function dbHomeActivities(d) {
  const assignments = dbById(d.assignments || []), profiles = d.profiles || {};
  const events = [];
  (d.submissions || []).forEach((s) => {
    const a = assignments[s.assignment_id], title = a ? a.title : 'Bài tập';
    const who = dbIsTeacher() ? `${dbName(profiles[s.student_id])} · ` : '';
    if (s.submitted_at) events.push({ at: s.submitted_at, title: `${who}${title}`, detail: 'Đã nộp bài tập', page: 'assignments', id: s.assignment_id });
    if (s.evaluated_count > 0 && s.graded_at) events.push({ at: s.graded_at, title: `${who}${title}`, detail: `Đã đánh giá · ${s.correct_count}/${s.evaluated_count} câu đúng`, page: 'assignments', id: s.assignment_id });
  });
  return events.map((e) => ({ ...e, time: new Date(e.at).getTime() })).filter((e) => Number.isFinite(e.time)).sort((a, b) => b.time - a.time).slice(0, 5);
}

function dbHomeEventRows(d) {
  const rows = dbHomeActivities(d);
  return rows.length ? rows.map((e) => {
    const graded = e.detail.startsWith('Đã đánh giá');
    const tone = graded ? 'is-good' : '';
    const icon = graded ? 'check' : 'assignments';
    return `<div class="td-activity-row"><span class="td-activity-icon ${tone}">${ic(icon, 16)}</span><span><b>${h(e.title)}</b><small>${h(e.detail)} · ${dbDateTime(e.at)}</small></span>${dbBtn('Mở', 'go', { page: e.page, id: e.id }, 'light mini')}</div>`;
  }).join('') : `<div class="td-empty">Chưa có hoạt động gần đây để hiển thị.</div>`;
}

function dbStudentCorrectnessTrend(d) {
  const today = new Date(dbNow());
  today.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(today);
    date.setDate(date.getDate() - 6 + i);
    return date;
  });
  const keyOf = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  const counts = new Map(days.map((date) => [keyOf(date), { correct: 0, evaluated: 0 }]));
  (d.submissions || []).forEach((submission) => {
    const correct = Number(submission.correct_count), evaluated = Number(submission.evaluated_count);
    if (!submission.graded_at || evaluated <= 0 || !Number.isFinite(correct) || !Number.isFinite(evaluated)) return;
    const date = new Date(submission.graded_at);
    const key = Number.isFinite(date.getTime()) ? keyOf(date) : '';
    if (counts.has(key)) {
      const daily = counts.get(key);
      daily.correct += correct;
      daily.evaluated += evaluated;
    }
  });
  return days.map((date) => ({
    label: ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][date.getDay()],
    value: counts.get(keyOf(date)).evaluated ? counts.get(keyOf(date)).correct / counts.get(keyOf(date)).evaluated * 100 : null,
  }));
}

function dbHomeTrend(d) {
  const today = new Date(dbNow());
  today.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(today);
    date.setDate(date.getDate() - 6 + i);
    return date;
  });
  const keyOf = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  const counts = (rows) => {
    const byDay = new Map(days.map((date) => [keyOf(date), 0]));
    rows.forEach((row) => {
      if (!row.submitted_at) return;
      const date = new Date(row.submitted_at);
      if (!Number.isFinite(date.getTime())) return;
      const key = keyOf(date);
      if (byDay.has(key)) byDay.set(key, byDay.get(key) + 1);
    });
    return days.map((date) => byDay.get(keyOf(date)));
  };
  return {
    labels: days.map((date) => ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][date.getDay()]),
    assignments: counts(d.submissions || []),
  };
}

function dbHomeTrendChart(d) {
  const trend = dbHomeTrend(d), allValues = trend.assignments;
  if (!allValues.some((value) => value > 0)) {
    return `<div class="td-chart-empty"><span>${ic('trend', 20)}</span><b>Chưa có hoạt động trong 7 ngày qua</b><small>Số lượt nộp bài tập sẽ xuất hiện tại đây.</small></div>`;
  }
  const left = 42, right = 660, top = 18, bottom = 178, height = bottom - top;
  const maxValue = Math.max(...allValues);
  const max = maxValue <= 4 ? Math.max(1, maxValue) : Math.ceil(maxValue / 4) * 4;
  const x = (index) => left + index * (right - left) / 6;
  const y = (value) => bottom - value * height / max;
  const path = (values) => values.map((value, i) => {
    const px = x(i).toFixed(1), py = y(value).toFixed(1);
    if (!i) return `M${px} ${py}`;
    const previousX = x(i - 1), previousY = y(values[i - 1]), midX = ((previousX + x(i)) / 2).toFixed(1);
    return `C${midX} ${previousY.toFixed(1)} ${midX} ${py} ${px} ${py}`;
  }).join(' ');
  const area = (values) => `${path(values)} L${right} ${bottom} L${left} ${bottom} Z`;
  const grid = (max === 1 ? [0, max] : [0, Math.ceil(max / 2), max]).map((value) => {
    const yy = y(value);
    return `<line class="td-chart-grid-line" x1="${left}" y1="${yy}" x2="${right}" y2="${yy}"></line><text class="td-chart-axis-label" x="${left - 10}" y="${yy + 4}" text-anchor="end">${value}</text>`;
  }).join('');
  const points = (values, tone, name) => values.map((value, i) => `<circle class="td-chart-point ${tone}" cx="${x(i)}" cy="${y(value)}" r="3.5"><title>${name} · ${trend.labels[i]}: ${value} lượt</title></circle>`).join('');
  const dayLabels = trend.labels.map((label, i) => `<text class="td-chart-axis-label" x="${x(i)}" y="207" text-anchor="middle">${label}</text>`).join('');
  return `<svg class="td-activity-chart" viewBox="0 0 680 220" role="img" aria-label="Lượt nộp bài tập theo ngày trong 7 ngày qua: ${trend.assignments.join(', ')}.">
    <defs>
      <linearGradient id="td-assignment-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--brand-ink)" stop-opacity=".28"></stop><stop offset="1" stop-color="var(--brand-ink)" stop-opacity="0"></stop></linearGradient>
    </defs>
    ${grid}
    <path class="td-chart-area td-chart-area-assignment" d="${area(trend.assignments)}"></path>
    <path class="td-chart-line td-chart-line-assignment" d="${path(trend.assignments)}"></path>
    ${points(trend.assignments, 'is-assignment', 'Bài tập')}
    ${dayLabels}
  </svg>`;
}

function dbHomeTeacher(d) {
  d = { assignments: [], submissions: [], mastery: [], gaps: [], members: [], profiles: {}, objectives: [], topics: [], lessons: [], ...d };
  const subsBy = dbGroup(d.submissions, 'assignment_id');
  const toGrade = d.assignments.map((a) => ({ a, n: (subsBy[a.id] || []).filter((s) => s.graded_at == null).length })).filter((x) => x.n);
  const waiting = toGrade.reduce((s, x) => s + x.n, 0);
  const openGapRows = d.gaps.filter((g) => g.status === 'OPEN');
  const studentsToSupport = new Set(openGapRows.map((g) => g.student_id)).size;
  const avg = dbMean(d.mastery.map((m) => Number(m.mastery_score)));
  const activeAssignments = d.assignments.filter((a) => a.status === 'PUBLISHED');
  const activeIds = new Set(activeAssignments.map((a) => a.id));
  const activeSubs = d.submissions.filter((s) => activeIds.has(s.assignment_id));
  const completedPairs = new Set(activeSubs.map((s) => `${s.assignment_id}|${s.student_id}`));
  const completionTotal = activeAssignments.length * d.members.length;
  const completion = completionTotal ? Math.min(100, Math.round(completedPairs.size / completionTotal * 100)) : null;
  const now = dbNow(), soon = now + 7 * 86400000;
  const upcoming = activeAssignments.filter((a) => new Date(a.due_at).getTime() >= now && new Date(a.due_at).getTime() <= soon);
  const drafts = d.assignments.filter((a) => a.status === 'DRAFT').length + d.lessons.filter((l) => l.status === 'DRAFT').length;
  const taskRows = toGrade.map((x) => `<div class="td-task"><span class="td-task-icon">${ic('assignments', 18)}</span><span class="td-task-copy"><b>${h(x.a.title)}</b><small>Bài tập · ${x.n} bài nộp còn câu chờ đánh giá</small></span>${dbBtn('Đánh giá', 'go', { page: 'assignments', id: x.a.id }, 'light mini')}</div>`).join('');
  const completionRows = activeAssignments.slice(0, 5).map((a) => {
    const submitted = (subsBy[a.id] || []).length, total = d.members.length, rate = total ? Math.min(100, Math.round(submitted / total * 100)) : null;
    return `<div class="td-chart-row"><span class="td-chart-label" title="${h(a.title)}">${h(a.title)}</span><span class="td-chart-track" role="img" aria-label="${rate == null ? 'Chưa có học sinh trong lớp' : submitted + ' trên ' + total + ' học sinh đã nộp'}"><i style="width:${rate || 0}%"></i></span><b>${rate == null ? '—' : rate + '%'}</b><small>${submitted}/${total} đã nộp</small></div>`;
  }).join('');
  const gapsByStudent = dbGroup(openGapRows, 'student_id');
  const supportRows = Object.entries(gapsByStudent).slice(0, 4).map(([id, gaps]) => `<div class="td-insight"><span class="td-insight-mark is-warn">${ic('alert', 16)}</span><span><b>${h(dbName(d.profiles[id]))}</b><small>${gaps.length} mục tiêu cần hỗ trợ</small></span>${dbBtn('Theo dõi', 'go', { page: 'gaps' }, 'light mini')}</div>`).join('');
  const objectiveMeans = dbGroup(d.mastery, 'objective_id');
  const strongest = Object.entries(objectiveMeans).map(([id, rows]) => ({ id, score: dbMean(rows.map((x) => Number(x.mastery_score))) })).filter((x) => Number.isFinite(x.score)).sort((a, b) => b.score - a.score)[0];
  const strongestObjective = strongest && d.objectives.find((o) => o.id === strongest.id);
  const topAssignment = activeAssignments.map((a) => ({ a, submitted: (subsBy[a.id] || []).length }))
    .filter((x) => x.submitted > 0).sort((a, b) => b.submitted - a.submitted)[0];
  const highlightRows = [
    strongestObjective ? `<div class="td-highlight-row"><span class="td-highlight-icon is-amber">${ic('spark', 18)}</span><span><b>Mục tiêu nắm vững nhất</b><small>${h(dbFormatObjectiveCode(strongestObjective.code))} · ${h(strongestObjective.description)}</small></span><strong>${dbPct(strongest.score)}</strong></div>` : '',
    topAssignment ? `<div class="td-highlight-row"><span class="td-highlight-icon is-violet">${ic('assignments', 18)}</span><span><b>Bài tập có nhiều lượt nộp</b><small>${h(topAssignment.a.title)} · ${topAssignment.submitted}/${d.members.length} học sinh</small></span><strong>${d.members.length ? Math.round(topAssignment.submitted / d.members.length * 100) + '%' : '—'}</strong></div>` : '',
    `<div class="td-highlight-row"><span class="td-highlight-icon is-good">${ic('students', 18)}</span><span><b>Học sinh cần đồng hành</b><small>Theo các mục tiêu đang mở</small></span><strong>${studentsToSupport}</strong></div>`,
  ].filter(Boolean).join('');
  const dueRows = upcoming.slice(0, 3).map((a) => `<div class="td-deadline-row"><span class="td-deadline-icon">${ic('calendar', 16)}</span><span><b>${h(a.title)}</b><small>Hạn ${dbDateTime(a.due_at)} · ${(subsBy[a.id] || []).length}/${d.members.length} đã nộp</small></span>${dbBtn('Mở', 'go', { page: 'assignments', id: a.id }, 'light mini')}</div>`).join('');
  return `<div class="teacher-dashboard">
    <section class="td-welcome"><div class="td-welcome-copy"><h2>Chào ${h(dbName(DB.me))}</h2><p>Theo dõi tiến độ, học sinh cần hỗ trợ và bài tập sắp đến hạn.</p>
      <div class="td-welcome-actions">${dbBtn(ic('assignments', 17) + 'Tạo bài tập', 'go', { page: 'assignments', edit: 'new' })}${dbBtn(ic('lessons', 17) + 'Soạn bài', 'go', { page: 'content' }, 'light td-compose-btn')}</div></div><span class="td-welcome-art" aria-hidden="true"><img src="assets/pictures/app_thumbnail.png" alt=""></span></section>
    <section class="td-metrics" aria-label="Tổng quan giảng dạy">
      <article class="td-metric"><span class="td-metric-icon">${ic('classes', 19)}</span><span class="td-metric-label">Lớp phụ trách</span><b>${DB.classes.length}</b><small>${h(dbClass()?.name || 'Chưa chọn lớp')}</small></article>
      <article class="td-metric"><span class="td-metric-icon is-violet">${ic('assignments', 19)}</span><span class="td-metric-label">Bài tập đang hoạt động</span><b>${activeAssignments.length}</b><small>Trong lớp đang chọn</small></article>
      <article class="td-metric"><span class="td-metric-icon is-good">${ic('trend', 19)}</span><span class="td-metric-label">Tỷ lệ hoàn thành</span><b>${completion == null ? '—' : completion + '%'}</b><small>${completion == null ? 'Chưa có bài tập hoặc học sinh' : completedPairs.size + ' / ' + completionTotal + ' lượt nộp'}</small></article>
      <article class="td-metric"><span class="td-metric-icon is-warn">${ic('students', 19)}</span><span class="td-metric-label">Học sinh cần hỗ trợ</span><b>${studentsToSupport}</b><small>Theo các mục tiêu đang mở</small></article>
    </section>
    <div class="td-dashboard-grid">
      <div class="td-dashboard-column td-dashboard-column-main">
      <section class="panel td-panel td-analytics"><header class="td-section-head"><div><span class="td-eyebrow">Tiến độ học tập</span><h3>Tiến độ và kết quả lớp học</h3></div>${dbBtn('Báo cáo chi tiết', 'go', { page: 'report' }, 'light mini')}</header>
        <div class="td-analytics-summary td-analytics-summary--three"><div><span>Bài tập đã giao</span><b>${activeAssignments.length}</b></div><div><span>Tổng lượt đã nộp</span><b>${completedPairs.size}</b></div><div><span>Mức nắm vững trung bình</span><b>${d.mastery.length ? dbPct(avg) : '—'}</b></div></div>
        <div class="td-trend-head"><h4>Hoạt động học tập</h4><span class="td-period">${ic('calendar', 14)}7 ngày qua</span></div>
        <div class="td-chart-legend"><span><i class="is-assignment"></i>Bài tập nộp</span></div>
        ${dbHomeTrendChart(d)}
        <div class="td-assignment-breakdown"><h4>Tỷ lệ nộp theo bài tập</h4>${completionRows || `<div class="td-empty">Chưa có bài tập đã xuất bản để phân tích.</div>`}</div>
      </section>
      <section class="panel td-panel td-recent"><header class="td-section-head"><div><h3>Hoạt động gần đây</h3></div></header>${dbHomeEventRows(d)}</section>
      </div>
      <div class="td-dashboard-column td-dashboard-column-side">
      <section class="panel td-panel td-insights"><header class="td-section-head"><div><span class="td-eyebrow">Theo dõi lớp học</span><h3>Điểm nổi bật</h3></div>${dbBtn('Phân tích', 'go', { page: 'gaps' }, 'light mini')}</header>
        ${highlightRows || `<div class="td-empty">Chưa có dữ liệu nổi bật để phân tích.</div>`}
        ${supportRows ? `<div class="td-support-list"><h4>Học sinh cần theo dõi</h4>${supportRows}</div>` : ''}
        ${!strongestObjective ? `<p class="td-panel-note">Phân tích mức nắm vững sẽ xuất hiện khi có thêm kết quả học tập.</p>` : ''}
      </section>
      <section class="panel td-panel td-priorities"><header class="td-section-head"><div><span class="td-eyebrow">Cần xử lý</span><h3>Việc cần ưu tiên</h3></div><span class="td-count">${waiting}</span></header>
        <p class="td-panel-note">${waiting ? waiting + ' bài nộp còn câu cần đánh giá.' : 'Không có bài nào đang chờ đánh giá.'}${drafts ? ' · ' + drafts + ' nội dung còn là bản nháp.' : ''}</p>
        ${taskRows}
        ${!d.topics.length ? dbTodo('Lớp chưa có nội dung', 'Thêm chủ đề, bài học và mục tiêu để bắt đầu.', 'content', {}, 'Soạn bài học') : ''}
        ${!d.members.length ? dbTodo('Lớp chưa có học sinh', 'Mời học sinh tham gia lớp để bắt đầu theo dõi tiến độ.', 'classes', {}, 'Mở lớp học') : ''}
      </section>
      <section class="panel td-panel td-deadlines"><header class="td-section-head"><div><span class="td-eyebrow">Sắp tới hạn</span><h3>Hoạt động đang diễn ra</h3></div>${dbBtn('Lịch', 'go', { page: 'schedule' }, 'light mini')}</header>
        ${dueRows || `<div class="td-empty">Không có hạn nộp sắp tới.</div>`}
      </section>
      </div>
    </div>
  </div>`;
}
function studentMasteryDonut(counts, total) {
  if (!total) return `<div class="sd-chart-empty"><span>${ic('target', 20)}</span><b>Chưa có mục tiêu học tập</b><small>Kết quả sẽ xuất hiện khi lớp công bố mục tiêu.</small></div>`;
  const parts = [
    ['good', 'Đã vững', counts.good, 'var(--good-bar)'],
    ['progress', 'Đang tiến bộ', counts.progress, 'var(--prog-bar)'],
    ['need', 'Cần củng cố', counts.need, 'var(--need-bar)'],
    ['unknown', 'Chưa có dữ liệu', counts.unknown, 'var(--track)'],
  ];
  let at = 0;
  const stops = parts.map(([, , count, color]) => {
    const start = at / total * 360;
    at += count;
    return `${color} ${start}deg ${at / total * 360}deg`;
  }).join(',');
  const known = counts.good + counts.progress + counts.need;
  const label = parts.map(([, name, count]) => `${name}: ${count}`).join(', ');
  return `<div class="sd-mastery-summary">
    <div class="sd-mastery-donut" style="background:conic-gradient(${stops})" role="img" aria-label="Phân bố ${total} mục tiêu học tập: ${h(label)}"><div><b>${known}/${total}</b><small>có kết quả</small></div></div>
    <div class="sd-mastery-legend">${parts.map(([tone, name, count]) => `<div><i class="is-${tone}"></i><span>${name}</span><b>${count}</b><small>${Math.round(count / total * 100)}%</small></div>`).join('')}</div>
  </div>`;
}

function studentLearningChart(data, label, emptyMessage) {
  const points = data.map((point) => ({
    label: point.label,
    value: Number.isFinite(point.value) ? Math.max(0, Math.min(100, point.value)) : null,
  }));
  if (!points.some((point) => point.value != null)) {
    return `<div class="sd-chart-empty"><span>${ic('trend', 20)}</span><b>${h(emptyMessage)}</b><small>Điểm sẽ xuất hiện sau khi có kết quả được ghi nhận.</small></div>`;
  }
  const left = 42, right = 660, top = 18, bottom = 178, height = bottom - top;
  const x = (index) => left + index * (right - left) / Math.max(1, points.length - 1);
  const y = (value) => bottom - value * height / 100;
  const observed = points.map((point, index) => point.value == null ? null : { x: x(index), y: y(point.value), ...point }).filter(Boolean);
  const path = observed.map((point, index) => {
    const px = point.x.toFixed(1), py = point.y.toFixed(1);
    if (!index) return `M${px} ${py}`;
    const previous = observed[index - 1], mid = ((previous.x + point.x) / 2).toFixed(1);
    return `C${mid} ${previous.y.toFixed(1)} ${mid} ${py} ${px} ${py}`;
  }).join(' ');
  const areas = observed.length > 1 ? `<path class="sd-chart-area" d="${path} L${observed[observed.length - 1].x} ${bottom} L${observed[0].x} ${bottom} Z"/>` : '';
  const lines = observed.length > 1 ? `<path class="sd-chart-line" d="${path}"/>` : '';
  const markers = observed.map((point) => `<circle class="sd-chart-point" cx="${point.x}" cy="${point.y}" r="4"><title>${h(label)} · ${h(point.label)}: ${Math.round(point.value)}%</title></circle>`).join('');
  const grid = [0, 25, 50, 75, 100].map((value) => {
    const yy = y(value);
    return `<line class="sd-chart-grid-line" x1="${left}" y1="${yy}" x2="${right}" y2="${yy}"/><text class="sd-chart-axis-label" x="${left - 9}" y="${yy + 4}" text-anchor="end">${value}</text>`;
  }).join('');
  const dayLabels = points.map((point, index) => `<text class="sd-chart-axis-label" x="${x(index)}" y="207" text-anchor="middle">${h(point.label)}</text>`).join('');
  const summary = points.map((point) => `${point.label} ${point.value == null ? 'chưa có điểm' : Math.round(point.value) + '%'}`).join('; ');
  return `<svg class="sd-learning-chart" viewBox="0 0 680 220" role="img" aria-label="${h(`${label} trong 7 ngày qua: ${summary}`)}">
    <defs><linearGradient id="sd-learning-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#9862ff" stop-opacity=".34"/><stop offset="1" stop-color="#9862ff" stop-opacity="0"/></linearGradient></defs>
    ${grid}${areas}${lines}${markers}${dayLabels}
  </svg>`;
}

function dbHomeStudent(d) {
  d = { assignments: [], submissions: [], mastery: [], gaps: [], objectives: [], recs: [], ...d };
  const mine = Object.fromEntries(d.submissions.map((s) => [s.assignment_id, s]));
  const publishedAssignments = d.assignments.filter((a) => a.status === 'PUBLISHED');
  const todoAsg = publishedAssignments.filter((a) => !mine[a.id] && dbAssignmentWindow(a) !== 'CLOSED');
  const avg = dbMean(d.mastery.map((m) => Number(m.mastery_score)));
  const openGaps = d.gaps.filter((g) => g.status === 'OPEN');
  const assignedTotal = publishedAssignments.length;
  const completedTotal = publishedAssignments.filter((a) => !!mine[a.id]).length;
  const completionPercent = assignedTotal ? Math.min(100, Math.round(completedTotal / assignedTotal * 100)) : null;
  const evaluatedQuestions = d.submissions.reduce((sum, s) => sum + Number(s.evaluated_count || 0), 0);
  const correctAnswers = d.submissions.reduce((sum, s) => sum + Number(s.correct_count || 0), 0);
  const averageScore = evaluatedQuestions ? Math.round(correctAnswers / evaluatedQuestions * 100) : null;
  const recs = d.recs.filter((r) => r.status === 'ACTIVE').slice(0, 3);
  const goalsById = dbById(d.objectives);
  const masteryByObjective = Object.fromEntries(d.mastery.map((m) => [m.objective_id, m]));
  const masteryBuckets = { good: 0, progress: 0, need: 0, unknown: 0 };
  d.objectives.forEach((o) => {
    const row = masteryByObjective[o.id], score = row && row.mastery_score != null ? Number(row.mastery_score) : null;
    if (!Number.isFinite(score)) masteryBuckets.unknown++;
    else {
      const level = tier(score);
      masteryBuckets[level === 'prog' ? 'progress' : level]++;
    }
  });
  const masteryChart = studentMasteryDonut(masteryBuckets, d.objectives.length);
  const progressChart = studentLearningChart(dbStudentCorrectnessTrend(d), 'Tỷ lệ câu đúng', 'Chưa có kết quả đánh giá trong 7 ngày qua');
  const masteryRows = d.objectives.map((o) => ({ m: masteryByObjective[o.id] || null, o })).slice(0, 5);
  const masteryView = masteryRows.length ? masteryRows.map(({ m, o }) => {
    const score = m && m.mastery_score != null ? Number(m.mastery_score) : null, percent = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score * 100))) : 0;
    const masteryPill = Number.isFinite(score) ? tierPill(score) : dbPill('Chưa có dữ liệu', 'plain');
    return `<div class="sd-db-goal"><span class="sd-db-goal-head"><b>${h(dbFormatObjectiveCode(o.code))} · ${h(o.description)}</b><span class="sd-db-goal-status">${masteryPill}<b class="sd-db-goal-percent">${Number.isFinite(score) ? percent + '%' : '—'}</b></span></span><i role="progressbar" aria-label="${h(dbFormatObjectiveCode(o.code))}: ${Number.isFinite(score) ? percent + '%' : 'chưa có dữ liệu'}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Number.isFinite(score) ? percent : 0}"><u style="width:${Number.isFinite(score) ? percent : 0}%"></u></i></div>`;
  }).join('') : `<div class="td-empty">Chưa có dữ liệu tiến độ mục tiêu. Kết quả sẽ xuất hiện sau khi em bắt đầu học.</div>`;
  const gapRows = openGaps.slice(0, 4).map((g) => {
    const o = goalsById[g.objective_id];
    return `<div class="td-insight"><span class="td-insight-mark is-warn">${ic('alert', 16)}</span><span><b>${h(o ? `${dbFormatObjectiveCode(o.code)} · ${o.description}` : 'Mục tiêu cần củng cố')}</b><small>${h(g.reason || 'Ôn tập thêm nội dung này')}</small></span>${dbBtn('Ôn tập', 'go', { page: 'gaps' }, 'light mini')}</div>`;
  }).join('');
  const tasks = todoAsg.map((a) => `<div class="td-task"><span class="td-task-icon">${ic('assignments', 18)}</span><span class="td-task-copy"><b>${h(a.title)}</b><small>Bài tập · ${dbDueText(a)}</small></span>${dbBtn('Làm bài', 'go', { page: 'assignments', id: a.id }, 'light mini')}</div>`).join('');
  return `<div class="student-dashboard sd-db-dashboard">
    <section class="sd-metrics" aria-label="Tóm tắt tiến độ học tập">
      <article class="sd-metric"><span class="sd-metric-icon">${ic('check', 18)}</span><b>${completedTotal}<small> / ${assignedTotal}</small></b><span>Bài đã hoàn thành</span>${completionPercent == null ? '' : `<span class="sd-metric-progress" role="progressbar" aria-label="Tỷ lệ hoàn thành" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${completionPercent}"><i style="width:${completionPercent}%"></i></span>`}</article>
      <article class="sd-metric"><span class="sd-metric-icon is-good">${ic('trend', 18)}</span><b>${averageScore == null ? '—' : averageScore + '%'}</b><span>${averageScore == null ? 'Chưa có câu được đánh giá' : 'Tỷ lệ câu đúng'}</span></article>
      <article class="sd-metric"><span class="sd-metric-icon is-violet">${ic('classes', 18)}</span><b>—</b><span>Thứ hạng chưa có dữ liệu</span></article>
      <article class="sd-metric"><span class="sd-metric-icon is-cyan">${ic('clock', 18)}</span><b>—</b><span>Chưa có dữ liệu thời gian học</span></article>
    </section>
    <section class="sd-dashboard-grid db-student-grid">
      <div class="sd-dashboard-columns">
      <div class="sd-dashboard-column sd-dashboard-column-main">
      <section class="panel sd-db-panel sd-db-overview"><header class="td-section-head"><div><span class="td-eyebrow">TIẾN ĐỘ CÁ NHÂN</span><h3>Tiến độ học tập</h3></div><span class="sd-chart-period">7 ngày</span></header>
        <div class="sd-chart-legend"><span><i></i>Tỷ lệ câu đúng</span></div>${progressChart}
        <div class="sd-goal-breakdown"><header class="td-section-head"><div><span class="td-eyebrow">MỤC TIÊU HỌC TẬP</span><h3>Mức nắm vững</h3></div>${dbBtn('Xem tất cả', 'go', { page: 'progress' }, 'light mini')}</header>${masteryView}</div>
      </section>
      </div>
      <div class="sd-dashboard-column sd-dashboard-column-side">
      <section class="panel sd-db-panel sd-db-gaps"><header class="td-section-head"><div><span class="td-eyebrow">MỤC TIÊU CẦN CỦNG CỐ</span><h3>Điểm cần củng cố</h3></div><span class="td-count">${openGaps.length}</span></header>
        <div class="sd-subsection-title">Phân bố mục tiêu học tập</div>${masteryChart}
        ${gapRows || `<div class="td-empty">Chưa ghi nhận mục tiêu nào cần ôn tập.</div>`}
        ${recs.length ? `<div class="sd-db-recs"><b>Gợi ý dành cho em</b>${recs.map((r) => `<div class="sd-db-rec"><span><b>${h(DB_REC_KIND[r.kind] || r.kind)}</b><small>${h(r.reason || 'Gợi ý từ tiến độ học tập của em')}</small></span>${dbBtn('Xem gợi ý', 'go', { page: 'recommend' }, 'light mini')}</div>`).join('')}</div>` : ''}
      </section>
      <section class="panel sd-db-panel sd-db-tasks"><header class="td-section-head"><div><span class="td-eyebrow">ƯU TIÊN TIẾP THEO</span><h3>Việc em cần làm</h3></div><span class="td-count">${todoAsg.length}</span></header>
        ${tasks || `<div class="td-empty">Em đã hoàn thành mọi việc đang mở.</div>`}
      </section>
      <section class="panel sd-db-panel sd-db-recent"><header class="td-section-head"><div><h3>Hoạt động gần đây</h3></div></header>${dbHomeEventRows(d)}</section>
      </div>
      </div>
      <section class="sd-db-motivation"><span class="td-metric-icon is-good">${ic('target', 19)}</span><div><span class="td-eyebrow">MỤC TIÊU CỦA EM</span><b>${assignedTotal ? `Đã hoàn thành ${completedTotal} / ${assignedTotal} hoạt động` : 'Bắt đầu hành trình học tập của em'}</b><small>${d.mastery.length ? `${dbPct(avg)} mức nắm vững trung bình · ${d.objectives.length} mục tiêu học tập` : 'Mỗi bài học và bài tập sẽ giúp EducMind cập nhật tiến độ của em.'}</small></div>${dbBtn('Tiếp tục học', 'go', { page: 'lessons' })}</section>
    </section>
  </div>`;
}

