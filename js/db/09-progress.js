/* EducMind · js/db/09-progress.js
   Đánh giá học tập: mức nắm vững theo mục tiêu, lỗ hổng kiến thức và gợi ý học tập.
   Lưu ý: Mọi số liệu ở đây do máy chủ tính từ điểm bài tập (bảng mastery, knowledge_gaps, recommendations).
   Giao diện chỉ đọc; giáo viên được bỏ qua một lỗ hổng, học sinh được nhận hoặc bỏ qua một gợi ý.
   Bộ lọc theo bài học, ô tìm kiếm và nút thu gọn nằm ở mục "Bộ lọc và thu gọn" bên dưới; cả ba trang dùng chung. */

const DB_REC_KIND = { REVIEW_CONTENT: 'Ôn lại nội dung', TARGETED_PRACTICE: 'Luyện tập có mục tiêu', ADVANCED_ACTIVITY: 'Hoạt động nâng cao' };
const DB_REC_STATE = { ACTIVE: ['Mới', 'need'], ACCEPTED: ['Đã nhận', 'prog'], DISMISSED: ['Đã bỏ qua', 'plain'], COMPLETED: ['Đã hoàn thành', 'good'] };
const DB_GAP_STATE = { OPEN: ['Cần hỗ trợ', 'need'], RESOLVED: ['Đã khắc phục', 'good'], DISMISSED: ['Giáo viên đã bỏ qua', 'plain'] };

/* Dữ liệu chung của ba trang đánh giá. */
async function dbLoadProgress() {
  const content = await dbLoadContent();
  const objIds = content.objectives.map((o) => o.id);
  // Các truy vấn độc lập chạy song song theo tập mục tiêu của lớp; gợi ý cũ ngoài tập này
  // bị loại để không hiện tham chiếu tới mục tiêu đã xóa/không thuộc khóa học hiện tại.
  const [mastery, gaps, recsAll, assignments, evidence, roster, practiceSessions] = await Promise.all([
    dbCallIn(EducMindDB.listMastery, objIds), dbCallIn(EducMindDB.listGaps, objIds), dbCall(EducMindDB.listRecommendations()),
    DB.course ? dbCall(EducMindDB.listAssignments(DB.course.id)) : [],
    dbCallIn(EducMindDB.listEvidence, objIds),
    dbIsTeacher() ? dbLoadRoster() : { members: [], profiles: {} },
    dbCall(EducMindDB.listPracticeSessions(objIds)),
  ]);
  const objSet = new Set(objIds);
  const recs = recsAll.filter((r) => r.objective_id && objSet.has(r.objective_id));
  return { ...content, mastery, gaps, recs, assignments, evidence, practiceSessions, ...roster };
}
const dbMean = (list) => (list.length ? list.reduce((s, x) => s + x, 0) / list.length : null);
const dbPct = (v) => (v == null ? '—' : pct(v) + '%');

/* ===== Bộ lọc và thu gọn (dùng chung cho ba trang) =====
   - Trạng thái (bài học đang chọn, từ khóa, khối nào đã mở/thu gọn) lưu theo trang và theo lớp, nên vẫn giữ khi trang tải lại sau một thao tác.
   - Khi gõ hoặc bấm, chỉ phần nội dung bên dưới thanh lọc được vẽ lại từ dữ liệu đã tải, không gọi lại máy chủ.
   - Mặc định: mở bài đầu tiên, thu gọn các bài còn lại; khi đang lọc hoặc tìm kiếm thì mở hết các bài khớp. */
const DB_PF = { state: {}, data: {} };
const DB_PF_NONE = '_none';
const DB_PF_OTHER = 'Bài học khác';
/* Chuẩn hóa chuỗi tìm kiếm bằng Unicode: bỏ dấu tổ hợp và quy đ/thanh;
   so khớp vì vậy không phân biệt dấu, hoa/thường và một phần ký tự đ/Đ. */
const dbPfNorm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
const dbPfLessonNumber = (title) => {
  const match = dbPfNorm(title).match(/^\s*bai\s*(\d+)\b/);
  return match ? Number(match[1]) : null;
};

/* Giữ bộ lọc riêng theo trang và khóa học để chuyển trang/lớp không dùng nhầm trạng thái cũ. */
function dbPfSt(page) {
  const k = page + '|' + (DB.course ? DB.course.id : '');
  const state = DB_PF.state[k] || (DB_PF.state[k] = { lesson: 'all', q: '', fold: {} });
  if (page === 'progress' && !state.tab) state.tab = 'table';
  return state;
}
const dbPfKey = (d, lessonId) => (lessonId && d.lessons.some((l) => l.id === lessonId) ? lessonId : DB_PF_NONE);
function dbPfTitle(d, key, other) {
  const l = key === DB_PF_NONE ? null : d.lessons.find((x) => x.id === key);
  return l ? l.title : other;
}
/* Gom theo số bài trong tiêu đề để thứ tự không phụ thuộc thời điểm tạo; bài không đánh số xuống cuối. */
function dbPfGroups(d, items, keyOf, other, lesson) {
  const by = {};
  items.forEach((it) => { const k = keyOf(it); (by[k] = by[k] || []).push(it); });
  const lessonIds = [...d.lessons].sort((a, b) => {
    const aNumber = dbPfLessonNumber(a.title), bNumber = dbPfLessonNumber(b.title);
    if (aNumber !== null || bNumber !== null) {
      if (aNumber === null) return 1;
      if (bNumber === null) return -1;
      if (aNumber !== bNumber) return aNumber - bNumber;
    }
    const order = Number(a.display_order) - Number(b.display_order);
    if (Number.isFinite(order) && order !== 0) return order;
    return String(a.title).localeCompare(String(b.title), 'vi', { numeric: true, sensitivity: 'base' })
      || String(a.id).localeCompare(String(b.id));
  }).map((l) => l.id);
  return lessonIds.concat(DB_PF_NONE)
    .filter((k) => by[k] && (lesson === 'all' || lesson === k))
    .map((k) => ({ key: k, title: dbPfTitle(d, k, other), items: by[k] }));
}
function dbPfScope(d, st, items, keyOf, other) {
  const present = dbPfGroups(d, items, keyOf, other, 'all');
  const keys = present.map((g) => g.key);
  const lesson = keys.includes(st.lesson) ? st.lesson : 'all';
  const tokens = dbPfNorm(st.q).split(/\s+/).filter(Boolean);
  return { f: { lesson, tokens, active: lesson !== 'all' || tokens.length > 0 }, options: present.map((g) => ({ key: g.key, title: g.title })) };
}
/* Tìm không phân biệt hoa thường và dấu; mọi từ khóa phải có mặt trong văn bản. */
const dbPfHit = (tokens, text) => { const t = dbPfNorm(text); return tokens.every((k) => t.includes(k)); };
/* Lọc phải mở nhóm phù hợp mặc định; trạng thái mở/đóng do người dùng đặt sẽ ghi đè mặc định này. */
const dbPfOpen = (st, key, idx, f) => (st.fold[key] === undefined ? (f.active || idx === 0) : st.fold[key]);

/* Một khối bài học có tiêu đề bấm được để thu gọn hoặc mở. */
function dbPfGroup(page, key, title, idx, open, meta, summary, inner, scope, className = '') {
  const id = 'db-pf-' + page + '-' + scope + '-' + idx;
  return `<div class="db-lesson db-pf-group${className ? ' ' + className : ''}${open ? ' is-open' : ''}">
    <button type="button" class="db-pf-head" data-pf-toggle="${h(key)}" data-pf-slot="${scope}${idx}" aria-expanded="${open ? 'true' : 'false'}" aria-controls="${id}" title="${open ? 'Thu gọn' : 'Mở'}: ${h(title)}">
      <span class="db-pf-chev" aria-hidden="true"></span><b class="db-pf-title">${h(title)}</b><span class="muted db-pf-meta">${meta}</span>${summary ? `<span class="db-pf-sum">${summary}</span>` : ''}
    </button>
    <div class="db-pf-content" id="${id}"${open ? '' : ' hidden'}>${inner}</div>
  </div>`;
}
function dbPfFoldButtons(page, st) {
  const mode = st.foldAll || 'open';
  const label = mode === 'open' ? 'Mở tất cả' : 'Thu gọn tất cả';
  return `<button type="button" class="btn light mini db-pf-fold" data-act="pfFold" data-pf="${h(page)}" data-mode="${mode}" aria-expanded="${mode === 'close'}" aria-label="${label}" title="${label}"><span class="db-pf-chev" aria-hidden="true"></span></button>`;
}

function dbPfBar(page, st, r) {
  const gapOpen = Math.round(Number(DB.course?.gap_open_threshold ?? 0.4) * 100);
  const gapClose = Math.round(Number(DB.course?.gap_close_threshold ?? 0.5) * 100);
  const teacherGaps = page === 'gaps' && dbIsTeacher();
  const teacherProgress = page === 'progress' && dbIsTeacher();
  const teacherRecommend = page === 'recommend' && dbIsTeacher();
  const moveFoldActions = teacherGaps || teacherProgress || teacherRecommend;
  const controlsClass = moveFoldActions
    ? `db-pf-controls db-pf-controls-inline${teacherGaps ? ' db-pf-controls-inline-info' : ''}`
    : 'db-pf-controls';
  const foldActions = moveFoldActions ? '' : dbPfFoldButtons(page, st);
  const gapInfo = page === 'gaps'
    ? `<div class="db-pf-info-slot">${dbInfo(`Hệ thống phát hiện lỗ hổng khi kết quả mới nhất dưới ${gapOpen}%, và xác nhận khắc phục khi kết quả mới nhất đạt từ ${gapClose}%.`, 'Thông tin về quy tắc lỗ hổng')}</div>`
    : '';
  return `<section class="panel db-pf-bar" aria-label="Lọc theo bài học">
    <div class="${controlsClass}">
      <div class="db-pf-field"><label for="db-pf-l-${page}">Bài học</label>
        <select id="db-pf-l-${page}" data-pf-lesson="${page}"><option value="all">Tất cả bài học</option>${r.options.map((o) => `<option value="${h(o.key)}"${r.f.lesson === o.key ? ' selected' : ''}>${h(o.title)}</option>`).join('')}</select></div>
      <div class="db-pf-field db-pf-grow"><label for="db-pf-q-${page}">Tìm kiếm</label>
        <input id="db-pf-q-${page}" type="search" data-pf-q="${page}" value="${h(st.q)}" placeholder="${h(r.placeholder)}" autocomplete="off"></div>
      ${gapInfo}
    </div>
    <div class="db-pf-actions">
      <span class="muted" data-pf-count="${page}" role="status" aria-live="polite">${h(r.count)}</span>
      ${foldActions}<span data-pf-clearwrap="${page}"${r.active ? '' : ' hidden'}>${dbBtn('Xóa lọc', 'pfClear', { pf: page }, 'light mini')}</span>
    </div>
  </section>`;
}
function dbPfView(page, d) {
  DB_PF.data[page] = d;
  const st = dbPfSt(page), r = DB_PF_RENDER[page](d, st);
  if (!r.total) return r.html;
  return dbPfBar(page, st, r) + `<div data-pf-body="${page}">${r.html}</div>`;
}
/* Vẽ lại phần nội dung từ dữ liệu đã tải; focus quay về nút vừa bấm. */
function dbPfRefresh(page, focus) {
  const d = DB_PF.data[page], root = document.querySelector('[data-pf-body="' + page + '"]');
  if (!d || !root) return;
  const r = DB_PF_RENDER[page](d, dbPfSt(page));
  root.innerHTML = r.html;
  root.classList.add('db-pf-still');
  const c = document.querySelector('[data-pf-count="' + page + '"]'); if (c) c.textContent = r.count;
  const x = document.querySelector('[data-pf-clearwrap="' + page + '"]'); if (x) x.hidden = !r.active;
  if (focus) {
    const t = root.querySelector('[data-pf-slot="' + focus.slot + '"]') || Array.from(root.querySelectorAll('[data-pf-toggle]')).find((b) => b.dataset.pfToggle === focus.key);
    if (t) t.focus({ preventScroll: true });
  }
}
DB_ACT.pfFold = (el) => {
  const page = el.dataset.pf, open = el.dataset.mode === 'open', root = document.querySelector('[data-pf-body="' + page + '"]');
  if (!root) return;
  const st = dbPfSt(page);
  root.querySelectorAll('[data-pf-toggle]').forEach((b) => { st.fold[b.dataset.pfToggle] = open; });
  st.foldAll = open ? 'close' : 'open';
  const mode = st.foldAll, label = mode === 'open' ? 'Mở tất cả' : 'Thu gọn tất cả';
  el.dataset.mode = mode;
  el.setAttribute('aria-expanded', String(mode === 'close'));
  el.setAttribute('aria-label', label);
  el.title = label;
  dbPfRefresh(page);
};
DB_ACT.pfClear = (el) => {
  const page = el.dataset.pf, st = dbPfSt(page);
  st.lesson = 'all'; st.q = '';
  const s = document.querySelector('[data-pf-lesson="' + page + '"]'), q = document.querySelector('[data-pf-q="' + page + '"]');
  if (s) s.value = 'all';
  if (q) q.value = '';
  dbPfRefresh(page);
};


/* Gắn sự kiện một lần cho cả trang (chip, tiêu đề khối, ô chọn bài học, ô tìm kiếm). CSS nằm trong css/01-base.css. */
(function dbPfInit() {
  if (typeof document === 'undefined' || window.__dbPfBound) return;
  window.__dbPfBound = true;
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('[data-pf-toggle]') : null, root = b && b.closest('[data-pf-body]');
    if (!root) return;
    const page = root.dataset.pfBody, key = b.dataset.pfToggle;
    const expanded = b.getAttribute('aria-expanded') !== 'true';
    dbPfSt(page).fold[key] = expanded;
    const inlineDetailToggle = page === 'recommend' && b.classList.contains('db-rec-detail-toggle')
      || page === 'gaps' && b.classList.contains('db-gap-detail-toggle');
    if (inlineDetailToggle) {
      b.setAttribute('aria-expanded', String(expanded));
      b.textContent = expanded ? 'Thu gọn' : 'Chi tiết';
      const detail = document.getElementById(b.getAttribute('aria-controls'));
      if (detail) (detail.closest('tr') || detail).hidden = !expanded;
      return;
    }
    dbPfRefresh(page, { key, slot: b.dataset.pfSlot });
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (!t || !t.matches || !t.matches('[data-pf-lesson]')) return;
    dbPfSt(t.dataset.pfLesson).lesson = t.value;
    dbPfRefresh(t.dataset.pfLesson);
  });
  let timer = 0;
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (!t || !t.matches || !t.matches('[data-pf-q]')) return;
    const page = t.dataset.pfQ;
    dbPfSt(page).q = t.value;
    clearTimeout(timer);
    timer = setTimeout(() => dbPfRefresh(page), 120);
  });
})();

/* ===== Mức nắm vững ===== */
DB_PAGES.progress = {
  title: () => (dbIsTeacher() ? 'Mức độ nắm vững' : 'Mức nắm vững'),
  sub: () => {
    const need = Number(((DB.course?.mastery_need_threshold ?? 0.4) * 100).toFixed(1));
    const good = Number(((DB.course?.mastery_good_threshold ?? 0.7) * 100).toFixed(1));
    return `< ${need}%: Cần ôn | ${need}–< ${good}%: Đang tiến bộ | >= ${good}%: Vững.`;
  },
  load: dbLoadProgress,
  view(d) {
    if (!d.objectives.length) return `<section class="panel">${dbEmpty(dbIsTeacher() ? 'Lớp chưa có mục tiêu học tập. Thêm mục tiêu ở trang “Thư mục học tập”, rồi gắn mục tiêu vào bài tập và câu hỏi.' : 'Lớp chưa có mục tiêu học tập nào được xuất bản.')}</section>`;
    return dbPfView('progress', d);
  },
};
function dbPfProgress(d, st) {
  const T = dbIsTeacher(), other = DB_PF_OTHER, keyOf = (o) => dbPfKey(d, o.lesson_id);
  const { f, options } = dbPfScope(d, st, d.objectives, keyOf, other);
  const inLesson = d.objectives.filter((o) => f.lesson === 'all' || keyOf(o) === f.lesson);
  const objHit = f.tokens.length ? inLesson.filter((o) => dbPfHit(f.tokens, dbFormatObjectiveCode(o.code) + ' ' + o.description + ' ' + dbPfTitle(d, keyOf(o), other))) : inLesson;
  /* Giáo viên: từ khóa khớp tên học sinh thì lọc cả hàng; khớp mục tiêu thì lọc cột; khớp cả hai thì lọc cả hai. */
  const stuHit = T && f.tokens.length ? d.members.filter((m) => dbPfHit(f.tokens, dbName(d.profiles[m.student_id]))) : [];
  let objs = objHit, mem = d.members;
  if (stuHit.length) { mem = stuHit; if (!objHit.length) objs = inLesson; }
  const groups = dbPfGroups(d, objs, keyOf, other, 'all');
  const html = !objs.length
    ? `<section class="panel">${dbEmpty(T ? 'Không có mục tiêu hoặc học sinh nào khớp bộ lọc.' : 'Không có mục tiêu nào khớp bộ lọc.')}</section>`
    : (T ? dbMasteryTeacher : dbMasteryStudent)(d, { st, f, objs, mem, groups });
  return {
    html, f, options, total: d.objectives.length, active: f.active,
    placeholder: T ? 'Mã, mô tả mục tiêu hoặc tên học sinh' : 'Mã hoặc mô tả mục tiêu',
    count: 'Hiển thị ' + objs.length + '/' + d.objectives.length + ' mục tiêu' + (T && mem.length !== d.members.length ? ' · ' + mem.length + '/' + d.members.length + ' học sinh' : ''),
  };
}
function dbMasteryTeacher(d, c) {
  const { st, f, objs, mem, groups } = c;
  const cell = {}; d.mastery.forEach((m) => { cell[m.student_id + '|' + m.objective_id] = m; });
  const lessonById = dbById(d.lessons);
  const score = (m, o) => { const x = cell[m.student_id + '|' + o.id]; return x ? Number(x.mastery_score) : null; };
  const notNull = (v) => v != null;
  const cols = groups.map((g, i) => ({ g, i, open: dbPfOpen(st, g.key, i, f) }));
  const lessonTip = (o) => `${h(o.description)}${lessonById[o.lesson_id] ? ' · ' + h(lessonById[o.lesson_id].title) : ''}`;
  /* Bài đang mở: mỗi mục tiêu một cột. Bài đang thu gọn: một cột trung bình của bài, bấm tiêu đề để mở. */
  const head = ['Học sinh', 'Trung bình'];
  cols.forEach(({ g, i, open }) => {
    if (open) g.items.forEach((o) => head.push(`<span title="${lessonTip(o)}">${h(dbFormatObjectiveCode(o.code))}</span>`));
    else head.push(`<button type="button" class="db-pf-th" data-pf-toggle="${h(g.key)}" data-pf-slot="h${i}" aria-expanded="false" title="Mở ${g.items.length} mục tiêu của: ${h(g.title)}"><span class="db-pf-chev" aria-hidden="true"></span><span class="db-pf-th-t">${h(g.title)}</span><span class="muted"> · TB</span></button>`);
  });
  const cellHtml = (v, tip) => (v == null ? '<span class="muted">—</span>' : `<span class="db-cell ${tier(v)}"${tip ? ` title="${h(tip)}"` : ''}>${pct(v)}%</span>`);
  // Chỉ tính trung bình trên điểm đã có; mục tiêu chưa có bằng chứng không bị xem là 0%.
  const rows = mem.map((m) => {
    const avg = dbMean(objs.map((o) => score(m, o)).filter(notNull));
    const tds = cols.map(({ g, open }) => {
      if (open) return g.items.map((o) => { const x = cell[m.student_id + '|' + o.id]; return `<td>${cellHtml(x ? Number(x.mastery_score) : null, x ? x.evidence_count + ' bằng chứng' : '')}</td>`; }).join('');
      const vs = g.items.map((o) => score(m, o)).filter(notNull);
      return `<td>${cellHtml(dbMean(vs), vs.length + '/' + g.items.length + ' mục tiêu có kết quả')}</td>`;
    }).join('');
    return `<tr><th scope="row">${h(dbName(d.profiles[m.student_id]))}</th><td>${cellHtml(avg)}</td>${tds}</tr>`;
  });
  const memSet = new Set(mem.map((m) => m.student_id)), objSet = new Set(objs.map((o) => o.id));
  const ms = d.mastery.filter((x) => memSet.has(x.student_id) && objSet.has(x.objective_id));
  const colAvg = (ids) => dbPct(dbMean(ms.filter((x) => ids.has(x.objective_id)).map((x) => Number(x.mastery_score))));
  const classRow = `<tr class="db-total"><th scope="row">${mem.length === d.members.length ? 'Trung bình lớp' : 'Trung bình (học sinh đang lọc)'}</th><td>${dbPct(dbMean(ms.map((x) => Number(x.mastery_score))))}</td>${cols.map(({ g, open }) => (open ? g.items.map((o) => `<td>${colAvg(new Set([o.id]))}</td>`).join('') : `<td>${colAvg(new Set(g.items.map((o) => o.id)))}</td>`)).join('')}</tr>`;
  const need = mem.filter((m) => { const v = dbMean(objs.map((o) => score(m, o)).filter(notNull)); return v != null && v < 0.5; });
  const chips = cols.length > 1 ? `<div class="db-pf-chips" role="group" aria-label="Thu gọn hoặc mở cột theo bài học">${cols.map(({ g, i, open }) => `<button type="button" class="db-pf-chip" data-pf-toggle="${h(g.key)}" data-pf-slot="c${i}" aria-expanded="${open ? 'true' : 'false'}" title="${h(g.title)}"><span class="db-pf-chev" aria-hidden="true"></span><span class="db-pf-chip-t">${h(g.title)}</span><span class="muted">${g.items.length}</span></button>`).join('')}</div>` : '';
  const activeTab = dbUiTab('selectProgressTab', st.tab) === 'objectives' ? 'objectives' : 'table';
  return `<div class="folder-tabs split-2 db-settings-tabs db-progress-tabs" role="tablist" aria-label="Nội dung mức nắm vững">
    <button id="db-progress-tab-table" type="button" role="tab" aria-selected="${activeTab === 'table'}" aria-controls="db-progress-panel-table" data-act="selectProgressTab" data-tab="table">Bảng mức nắm vững</button>
    <button id="db-progress-tab-objectives" type="button" role="tab" aria-selected="${activeTab === 'objectives'}" aria-controls="db-progress-panel-objectives" data-act="selectProgressTab" data-tab="objectives">Danh sách mục tiêu</button>
  </div>
  <div id="db-progress-panel-table" class="db-settings-tab-panel" role="tabpanel" aria-labelledby="db-progress-tab-table" ${activeTab !== 'table' ? 'hidden' : ''}>
    <section class="panel" aria-labelledby="db-h-m">
    <div class="db-mastery-panel-heading">
      <div><h2 id="db-h-m">Bảng mức nắm vững của lớp</h2>
        <p class="lead">${mem.length} học sinh · ${objs.length} mục tiêu · ${need.length} học sinh cần hỗ trợ (trung bình dưới 50%).${f.active ? ' Số liệu tính trên phần đang hiển thị.' : ''}</p></div>
      <div class="db-pf-actions db-mastery-panel-actions" role="group" aria-label="Điều khiển bảng mức nắm vững">${dbPfFoldButtons('progress', st)}</div>
    </div>
    ${chips}
    ${mem.length ? dbTable(head, rows.concat(classRow), 'Mức nắm vững theo học sinh và mục tiêu') : dbEmpty('Lớp chưa có học sinh.')}
    </section>
  </div>
  <div id="db-progress-panel-objectives" class="db-settings-tab-panel" role="tabpanel" aria-labelledby="db-progress-tab-objectives" ${activeTab !== 'objectives' ? 'hidden' : ''}>
    <section class="panel" aria-labelledby="db-h-mo"><h2 id="db-h-mo">Danh sách mục tiêu</h2>
      ${cols.map(({ g, i, open }) => dbPfGroup('progress', g.key, g.title, i, open, g.items.length + ' mục tiêu', '',
        `<ul class="db-objectives">${g.items.map((o) => `<li><span class="db-obj-code">${h(dbFormatObjectiveCode(o.code))}</span><span class="db-obj-text">${h(o.description)}</span></li>`).join('')}</ul>`, 'l')).join('')}
    </section>
  </div>`;
}
DB_ACT.selectProgressTab = (el) => {
  const tab = el.dataset.tab;
  if (!['table', 'objectives'].includes(tab)) throw new Error('Nhóm mức nắm vững không hợp lệ.');
  dbPfSt('progress').tab = tab;
  dbPfRefresh('progress');
};
function dbMasteryStudent(d, c) {
  const { st, f, objs, groups } = c;
  const mine = Object.fromEntries(d.mastery.map((m) => [m.objective_id, m]));
  const assignmentById = dbById(d.assignments || []);
  const score = (o) => (mine[o.id] ? Number(mine[o.id].mastery_score) : null);
  const vals = objs.map(score).filter((v) => v != null), avg = dbMean(vals);
  const scopeNote = f.active ? ' (trong phần đang hiển thị)' : '';
  return `<section class="panel" aria-labelledby="db-h-sm">
    <h2 id="db-h-sm">Mức nắm vững của em</h2>
    <p class="lead">${avg == null ? 'Chưa có kết quả nào được chấm' + scopeNote + '.' : 'Trung bình ' + pct(avg) + '% trên ' + vals.length + ' mục tiêu đã có kết quả' + scopeNote + '.'}</p>
    ${groups.map((g, i) => {
      const gv = g.items.map(score).filter((v) => v != null);
      const inner = g.items.map((o) => { const m = mine[o.id], v = score(o);
        const evidence = (d.evidence || []).filter((e) => e.objective_id === o.id).sort((a,b) => new Date(b.observed_at)-new Date(a.observed_at)).slice(0,8);
        const evidenceRows = evidence.map((e) => {
          const source = assignmentById[e.source_id] ? 'Bài tập: ' + assignmentById[e.source_id].title : 'Bài tập đã xóa';
          return `<div class="db-evidence-row"><span>${h(source)}</span><b>${pct(Number(e.score))}%</b><small>${dbDateTime(e.observed_at)}</small></div>`;
        }).join('');
        return `<div class="db-mrow"><div class="db-mrow-text"><span class="db-obj-code">${h(dbFormatObjectiveCode(o.code))}</span> ${h(o.description)}</div>
          <div class="db-mrow-bar">${v == null ? '' : bar(v, tier(v) === 'good' ? 'good' : tier(v) === 'need' ? 'need' : '', 'Mức nắm vững ' + pct(v) + '%')}</div>
          <div class="db-mrow-val">${dbMasteryPill(v)}${m ? `<span class="muted"> · ${m.evidence_count} kết quả</span>` : ''}</div>
          ${evidenceRows ? `<details class="db-evidence-detail"><summary>Xem bằng chứng gần đây</summary>${evidenceRows}</details>` : `<div class="muted">Chưa có bằng chứng cho mục tiêu này.</div>`}</div>`; }).join('');
      return dbPfGroup('progress', g.key, g.title, i, dbPfOpen(st, g.key, i, f), g.items.length + ' mục tiêu · ' + gv.length + ' có kết quả', gv.length ? dbMasteryPill(dbMean(gv)) : '', inner, 'm');
    }).join('')}
  </section>`;
}

/* ===== Lỗ hổng kiến thức ===== */
DB_PAGES.gaps = {
  title: 'Lỗ hổng kiến thức',
  sub: '',
  load: dbLoadProgress,
  view(d) { return dbPfView('gaps', d); },
};
function dbPfGaps(d, st) {
  const T = dbIsTeacher(), objById = dbById(d.objectives), other = DB_PF_OTHER;
  const masteryByStudentObjective = new Map((d.mastery || []).map((m) => [m.student_id + '|' + m.objective_id, m]));
  const keyOf = (g) => { const o = objById[g.objective_id]; return dbPfKey(d, o && o.lesson_id); };
  const { f, options } = dbPfScope(d, st, d.gaps, keyOf, other);
  const hay = (g) => { const o = objById[g.objective_id]; return (T ? dbName(d.profiles[g.student_id]) : '') + ' ' + (o ? dbFormatObjectiveCode(o.code) + ' ' + o.description : '') + ' ' + dbPfTitle(d, keyOf(g), other) + ' ' + (g.reason || ''); };
  const shown = d.gaps.filter((g) => (f.lesson === 'all' || keyOf(g) === f.lesson) && dbPfHit(f.tokens, hay(g)));
  // OPEN cần hỗ trợ, các trạng thái còn lại được gom thành lịch sử đã xử lý.
  const open = shown.filter((g) => g.status === 'OPEN'), closed = shown.filter((g) => g.status !== 'OPEN');
  const item = (g, showStudent = T) => `<div class="db-gap-row">
      <div class="db-gap-copy">
        <div class="db-gap-title">${showStudent ? `<b>${h(dbName(d.profiles[g.student_id]))}</b><span aria-hidden="true">·</span>` : ''}${dbObjLabel(objById[g.objective_id])}</div>
        <div class="db-gap-detail">${h(g.reason || '')}${g.reason ? ' · ' : ''}phát hiện lúc ${dbDateTime(g.opened_at)}${g.status === 'RESOLVED' ? ' · khắc phục lúc ' + dbDateTime(g.resolved_at) : ''}${g.status === 'DISMISSED' ? ' · bỏ qua lúc ' + dbDateTime(g.dismissed_at) + (g.dismiss_reason ? ' (' + h(g.dismiss_reason) + ')' : '') : ''}</div>
      </div>
      <div class="db-gap-actions">${dbPill(DB_GAP_STATE[g.status][0], DB_GAP_STATE[g.status][1])}${T && g.status === 'OPEN' ? dbBtn('Bỏ qua', 'dismissGap', { id: g.id }, 'light mini') : ''}${!T && g.status === 'OPEN' ? dbBtn('Xem bài học', 'go', { page: 'lessons' }, 'light mini') : ''}</div>
    </div>`;
  const section = (list, scope) => dbPfGroups(d, list, keyOf, other, 'all').map((g, i) => {
    const key = scope + ':' + g.key;
    return dbPfGroup('gaps', key, g.title, i, dbPfOpen(st, key, i, f), g.items.length + ' lỗ hổng', '', g.items.map((gap) => item(gap)).join(''), scope);
  }).join('');
  let html;
  if (T) {
    const lessonById = dbById(d.lessons || []);
    const byStudent = new Map();
    shown.forEach((g) => {
      const studentKey = g.student_id || 'gap:' + g.id;
      if (!byStudent.has(studentKey)) byStudent.set(studentKey, []);
      byStudent.get(studentKey).push(g);
    });
    const students = [...byStudent.entries()].sort((a, b) => {
      const nameA = a[0].startsWith('gap:') ? 'Chưa xác định' : dbName(d.profiles[a[0]]);
      const nameB = b[0].startsWith('gap:') ? 'Chưa xác định' : dbName(d.profiles[b[0]]);
      return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base', numeric: true });
    });
    const activityAt = (g) => g.status === 'RESOLVED' && g.resolved_at
      || g.status === 'DISMISSED' && g.dismissed_at || g.opened_at || '';
    const rows = [];
    students.forEach(([studentKey, gaps], studentIndex) => {
      const studentName = studentKey.startsWith('gap:') ? 'Chưa xác định' : dbName(d.profiles[studentKey]);
      const detailKey = `gap-student:${studentKey}`;
      const detailId = `db-gap-detail-${studentIndex}`;
      const expanded = st.fold[detailKey] === true;
      const statusCounts = new Map();
      gaps.forEach((g) => statusCounts.set(g.status, (statusCounts.get(g.status) || 0) + 1));
      const statusSummary = Object.entries(DB_GAP_STATE)
        .filter(([status]) => statusCounts.has(status))
        .map(([status, [label, tone]]) => `<span class="pill ${tone}">${statusCounts.get(status)} ${h(label)}</span>`)
        .join('');
      const orderedGaps = [...gaps].sort((a, b) => String(activityAt(b)).localeCompare(String(activityAt(a))));
      const latest = orderedGaps[0];
      const detailRows = orderedGaps.map((g) => {
        const objective = objById[g.objective_id], mastery = masteryByStudentObjective.get(g.student_id + '|' + g.objective_id);
        const lesson = objective && lessonById[objective.lesson_id];
        const score = mastery ? Number(mastery.mastery_score) : null;
        const history = `<div class="db-gap-reason">${h(g.reason || 'Chưa có mô tả')}</div>
          <small>Phát hiện ${dbDateTime(g.opened_at)}${g.status === 'RESOLVED' ? ' · Khắc phục ' + dbDateTime(g.resolved_at) : ''}${g.status === 'DISMISSED' ? ' · Bỏ qua ' + dbDateTime(g.dismissed_at) + (g.dismiss_reason ? ' · ' + h(g.dismiss_reason) : '') : ''}</small>`;
        return `<tr>
          <th scope="row"><span class="db-gap-objective-code">${h(objective ? dbFormatObjectiveCode(objective.code) : '—')}</span><span class="db-gap-objective-description">${h(objective?.description || 'Mục tiêu đã xóa')}</span></th>
          <td>${h(lesson ? lesson.title : '—')}</td>
          <td>${score == null ? '<span class="muted">—</span>' : `<span class="db-cell ${tier(score)}">${pct(score)}%</span>`}</td>
          <td>${mastery ? `${h(mastery.evidence_count)} bằng chứng` : '<span class="muted">—</span>'}</td>
          <td class="db-gap-history-cell">${history}</td>
          <td>${dbPill(DB_GAP_STATE[g.status][0], DB_GAP_STATE[g.status][1])}</td>
          <td class="db-gap-table-action">${g.status === 'OPEN' ? dbBtn('Bỏ qua', 'dismissGap', { id: g.id }, 'light mini') : '<span class="muted">—</span>'}</td>
        </tr>`;
      });
      rows.push(`<tr class="db-gap-summary-row"><th scope="row">${h(studentName)}</th>
        <td><span class="db-gap-count">${gaps.length}</span></td>
        <td><div class="db-gap-status-list">${statusSummary || '<span class="muted">Chưa có trạng thái</span>'}</div></td>
        <td>${h(dbDateTime(latest && activityAt(latest)) || '—')}</td>
        <td><button type="button" class="btn light mini db-gap-detail-toggle" data-pf-toggle="${h(detailKey)}" data-pf-slot="gap-${studentIndex}" aria-expanded="${expanded ? 'true' : 'false'}" aria-controls="${detailId}">${expanded ? 'Thu gọn' : 'Chi tiết'}</button></td></tr>`);
      rows.push(`<tr class="db-gap-detail-row"${expanded ? '' : ' hidden'}><td colspan="5" id="${detailId}">
        <div class="db-gap-detail-panel"><div class="db-gap-detail-heading"><strong>Lỗ hổng của ${h(studentName)}</strong><span class="muted">${gaps.length} mục tiêu</span></div>
          ${dbTable(['Mục tiêu', 'Bài học', 'Mức nắm vững', 'Bằng chứng', 'Lịch sử', 'Trạng thái', 'Thao tác'], detailRows, h('Lỗ hổng kiến thức của ' + studentName))}
        </div></td></tr>`);
    });
    const lead = shown.length ? `${open.length} cần hỗ trợ · ${closed.length} đã xử lý.` : 'Không có lỗ hổng nào khớp bộ lọc.';
    html = `<section class="panel" aria-labelledby="db-h-g">
      <div class="db-gap-students-heading">
        <div><h2 id="db-h-g">Lỗ hổng theo học sinh</h2>
          <p class="lead">${lead}</p></div>
        <span class="db-gap-panel-total"><b>${students.length}</b><span>học sinh</span></span>
      </div>
      ${shown.length ? `<div class="db-gap-summary-table">
        <p class="db-gap-table-hint">Mỗi học sinh có một dòng tổng hợp; chọn “Chi tiết” để xem các mục tiêu và lịch sử. Cuộn ngang nếu cần, hoặc dùng bộ lọc phía trên để tìm nhanh.</p>
        ${dbTable(['Học sinh', 'Số lỗ hổng', 'Trạng thái', 'Cập nhật gần nhất', 'Chi tiết'], rows, 'Lỗ hổng kiến thức theo học sinh')}
      </div>` : dbEmpty(d.gaps.length ? lead : 'Chưa phát hiện lỗ hổng kiến thức nào trong lớp.')}</section>`;
  } else {
    const openAll = d.gaps.filter((g) => g.status === 'OPEN').length;
    const lead = open.length ? open.length + ' lỗ hổng cần em ôn lại'
      : f.active && openAll ? 'Không có mục tiêu cần hỗ trợ nào khớp bộ lọc.'
        : 'Hiện không có mục tiêu nào cần hỗ trợ.';
    html = `<section class="panel" aria-labelledby="db-h-g"><h2 id="db-h-g">Mục tiêu cần hỗ trợ</h2>
        <p class="lead">${lead}</p>
        ${section(open, 'o')}
      </section>
      ${closed.length ? `<section class="panel" aria-labelledby="db-h-gc"><h2 id="db-h-gc">Đã xử lý</h2><p class="lead">${closed.length} mục tiêu đã khắc phục hoặc được giáo viên bỏ qua.</p>${section(closed, 'c')}</section>` : ''}`;
  }
  return {
    html, f, options, total: d.gaps.length, active: f.active,
    placeholder: T ? 'Mã, mô tả mục tiêu, tên học sinh hoặc lý do' : 'Mã, mô tả mục tiêu hoặc lý do',
    count: 'Hiển thị ' + shown.length + '/' + d.gaps.length + ' lỗ hổng',
  };
}
DB_ACT.dismissGap = (el) => dbOpenDialog({
  title: 'Bỏ qua lỗ hổng này?', okLabel: 'Bỏ qua lỗ hổng',
  body: `<p class="muted">Dùng khi giáo viên đã xử lý bằng cách khác (ví dụ kèm trực tiếp). Hệ thống chỉ phát hiện lại lỗ hổng khi học sinh có kết quả mới ở mục tiêu này.</p>`
    + dbField('Lý do', 'db-gap-reason', `<textarea id="db-gap-reason" name="reason" rows="3" maxlength="500" required></textarea>`),
  onOk: async (v) => {
    if (!v.reason) throw new Error('Nhập lý do bỏ qua.');
    await dbCall(EducMindDB.dismissGap(el.dataset.id, v.reason));
    toast('Đã bỏ qua lỗ hổng.');
  },
});

/* ===== Gợi ý học tập ===== */
DB_PAGES.recommend = {
  title: 'Gợi ý học tập',
  sub: () => (dbIsTeacher() ? 'Gợi ý hệ thống đã gửi cho học sinh dựa trên mức nắm vững từng mục tiêu.' : 'Gợi ý dựa trên kết quả của em ở từng mục tiêu. Nhận gợi ý để ghi nhớ việc cần làm.'),
  load: dbLoadProgress,
  leave() { if (DB_PRACTICE) DbAssignmentMusic.stopAssignmentMusic(); },
  view(d) { return dbPfView('recommend', d); },
};
function dbPfRecs(d, st) {
  const T = dbIsTeacher(), objById = dbById(d.objectives), other = DB_PF_OTHER;
  if (!T && DB_PRACTICE) {
    // Khi đang luyện tập, thay nội dung gợi ý bằng phiên đang chạy để tránh mất tiến trình.
    const base = { f: dbPfScope(d, st, d.recs, (r) => dbPfKey(d, null), other), options: [], total: 0, active: false, placeholder: '', count: '' };
    return { ...base, html: dbPracticeView() };
  }
  const keyOf = (r) => { const o = r.objective_id && objById[r.objective_id]; return dbPfKey(d, o && o.lesson_id); };
  const { f, options } = dbPfScope(d, st, d.recs, keyOf, other);
  const target = (r) => r.objective_id ? dbObjLabel(objById[r.objective_id]) : '';
  const hay = (r) => { const o = r.objective_id && objById[r.objective_id];
    return (T ? dbName(d.profiles[r.student_id]) : '') + ' ' + (DB_REC_KIND[r.kind] || r.kind) + ' ' + (o ? dbFormatObjectiveCode(o.code) + ' ' + o.description : '') + ' ' + dbPfTitle(d, keyOf(r), other) + ' ' + (r.reason || ''); };
  const shown = d.recs.filter((r) => (f.lesson === 'all' || keyOf(r) === f.lesson) && dbPfHit(f.tokens, hay(r)));
  const base = { f, options, total: d.recs.length, active: f.active, placeholder: T ? 'Mã, mô tả mục tiêu, tên học sinh hoặc loại gợi ý' : 'Mã, mô tả mục tiêu hoặc loại gợi ý', count: 'Hiển thị ' + shown.length + '/' + d.recs.length + ' gợi ý' };
  const none = 'Không có gợi ý nào khớp bộ lọc.';
  if (T) {
    const lessonById = dbById(d.lessons || []);
    const byStudent = new Map();
    shown.forEach((r) => {
      const key = r.student_id || 'recommendation:' + r.id;
      if (!byStudent.has(key)) byStudent.set(key, []);
      byStudent.get(key).push(r);
    });
    const students = [...byStudent.entries()].sort((a, b) => {
      const nameA = a[0].startsWith('recommendation:') ? 'Chưa xác định' : dbName(d.profiles[a[0]]);
      const nameB = b[0].startsWith('recommendation:') ? 'Chưa xác định' : dbName(d.profiles[b[0]]);
      return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' });
    });
    const rows = [];
    students.forEach(([studentKey, items], studentIndex) => {
      const studentName = studentKey.startsWith('recommendation:') ? 'Chưa xác định' : dbName(d.profiles[studentKey]);
      const detailKey = `rec-student:${studentKey}`;
      const detailId = `db-rec-detail-${studentIndex}`;
      const slot = `rec-${studentIndex}`;
      const expanded = st.fold[detailKey] === true;
      const statusCounts = new Map();
      items.forEach((r) => statusCounts.set(r.status, (statusCounts.get(r.status) || 0) + 1));
      const statusSummary = Object.entries(DB_REC_STATE)
        .filter(([status]) => statusCounts.has(status))
        .map(([status, [label, tone]]) => `<span class="pill ${tone}">${statusCounts.get(status)} ${h(label)}</span>`)
        .join('');
      const orderedItems = [...items].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      const latest = orderedItems[0];
      const detailRows = orderedItems.map((r) => {
        const [label, tone] = DB_REC_STATE[r.status] || ['Không xác định', 'plain'];
        const objective = r.objective_id && objById[r.objective_id];
        const lesson = objective && lessonById[objective.lesson_id];
        return `<tr><td>${h(lesson ? lesson.title : '—')}</td><td>${h(DB_REC_KIND[r.kind] || r.kind)}</td>
          <td>${target(r)}${r.reason ? `<div class="muted">${h(r.reason)}</div>` : ''}</td>
          <td>${dbPill(label, tone)}</td><td>${h(dbDateTime(r.created_at) || '—')}</td></tr>`;
      });
      rows.push(`<tr class="db-rec-summary-row"><th scope="row">${h(studentName)}</th>
        <td><span class="db-rec-count">${items.length}</span></td>
        <td><div class="db-rec-status-list">${statusSummary || '<span class="muted">Chưa có trạng thái</span>'}</div></td>
        <td>${h(dbDateTime(latest && latest.created_at) || '—')}</td>
        <td><button type="button" class="btn light mini db-rec-detail-toggle" data-pf-toggle="${h(detailKey)}" data-pf-slot="${slot}" aria-expanded="${expanded ? 'true' : 'false'}" aria-controls="${detailId}">${expanded ? 'Thu gọn' : 'Chi tiết'}</button></td></tr>`);
      rows.push(`<tr class="db-rec-detail-row"${expanded ? '' : ' hidden'}><td colspan="5" id="${detailId}">
        <div class="db-rec-detail-panel"><div class="db-rec-detail-heading"><strong>Gợi ý của ${h(studentName)}</strong><span class="muted">${items.length} gợi ý</span></div>
          ${dbTable(['Bài học', 'Loại gợi ý', 'Nội dung / mục tiêu', 'Trạng thái', 'Tạo lúc'], detailRows, h('Chi tiết gợi ý của ' + studentName))}
        </div></td></tr>`);
    });
    return { ...base, html: `<section class="panel" aria-labelledby="db-h-r">
        <div class="db-rec-panel-heading">
          <div><h2 id="db-h-r">Gợi ý đã gửi cho học sinh</h2></div>
          <span class="db-rec-panel-total"><b>${students.length}</b><span>học sinh</span></span>
        </div>
        ${shown.length ? `<div class="db-rec-summary-table">
          <p class="db-rec-table-hint">Mỗi học sinh có một dòng tổng hợp; chọn “Chi tiết” để xem gợi ý theo bài học. Cuộn ngang nếu cần, hoặc dùng bộ lọc phía trên để tìm nhanh.</p>
          ${dbTable(['Học sinh', 'Số gợi ý', 'Trạng thái', 'Gửi gần nhất', 'Chi tiết'], rows, 'Gợi ý đã gửi theo học sinh')}
        </div>` : dbEmpty(d.recs.length ? none : 'Chưa có gợi ý nào. Gợi ý xuất hiện sau khi bài tập có gắn mục tiêu được chấm.')}</section>` };
  }
  const publishedTopicIds = new Set(d.topics.filter((t) => t.status === 'PUBLISHED').map((t) => t.id));
  const lessonTarget = (r) => {
    const objective = r.objective_id && objById[r.objective_id];
    return objective && d.lessons.find((l) => l.id === objective.lesson_id && l.status === 'PUBLISHED' && publishedTopicIds.has(l.topic_id));
  };
  const card = (r) => {
    const lesson = lessonTarget(r);
    return `<article class="db-task"><div class="row between"><div>
      <b>${h(DB_REC_KIND[r.kind] || r.kind)}</b><div>${target(r)}</div><div class="muted">${h(r.reason || '')}</div>
      ${r.objective_id ? '<div class="muted">Bộ câu hỏi được chọn từ ngân hàng theo mục tiêu và mức độ phù hợp.</div>' : ''}</div>
      <div class="row">${dbPill(DB_REC_STATE[r.status][0], DB_REC_STATE[r.status][1])}
        ${r.status === 'ACTIVE' ? dbBtn('Nhận gợi ý', 'respondRec', { id: r.id, status: 'ACCEPTED' }, 'mini') + (r.kind === 'ADVANCED_ACTIVITY' && dbClass()?.allow_advanced_recommendation_skip ? dbBtn('Bỏ qua', 'respondRec', { id: r.id, status: 'DISMISSED' }, 'light mini') : '') : ''}
        ${!T && r.status !== 'DISMISSED' && r.status !== 'COMPLETED' && r.objective_id && r.kind !== 'REJECTED' ? dbBtn('Làm bộ câu hỏi', 'practiceStart', { id: r.id }, 'mini') : ''}
        ${lesson && (r.status === 'ACTIVE' || r.status === 'ACCEPTED') ? dbBtn('Xem bài học', 'go', { page: 'lessons', 'topic-id': lesson.topic_id, 'lesson-id': lesson.id }, 'light mini') : ''}</div>
    </div></article>`;
  };
  const section = (list, scope) => dbPfGroups(d, list, keyOf, other, 'all').map((g, i) => {
    const key = scope + ':' + g.key;
    return dbPfGroup('recommend', key, g.title, i, dbPfOpen(st, key, i, f), g.items.length + ' gợi ý', '', g.items.map(card).join(''), scope);
  }).join('');
  const live = shown.filter((r) => r.status === 'ACTIVE' || r.status === 'ACCEPTED'), old = shown.filter((r) => r.status === 'DISMISSED' || r.status === 'COMPLETED');
  const liveAll = d.recs.filter((r) => r.status === 'ACTIVE' || r.status === 'ACCEPTED').length;
  const lead = live.length ? live.length + ' gợi ý' : f.active && liveAll ? none : 'Hiện chưa có gợi ý nào dành cho em.';
  return { ...base, html: `<section class="panel" aria-labelledby="db-h-sr2"><h2 id="db-h-sr2">Việc nên làm tiếp</h2><p class="lead">${lead}</p>${section(live, 'n')}</section>
      ${old.length ? `<section class="panel" aria-labelledby="db-h-so"><h2 id="db-h-so">Đã xong hoặc đã bỏ qua</h2>${section(old, 'o')}</section>` : ''}` };
}
DB_ACT.respondRec = (el) => dbRun(el, async () => {
  await dbCall(EducMindDB.respondRecommendation(el.dataset.id, el.dataset.status));
}, el.dataset.status === 'ACCEPTED' ? 'Đã nhận gợi ý.' : 'Đã bỏ qua gợi ý.');

DB_ACT.practiceStart = (el) => dbRun(el, async () => {
  // Máy chủ chọn câu theo gợi ý/mục tiêu hiện hành; ID phiên được giữ để gửi đáp án và hoàn tất cùng lượt.
  DbAssignmentSfx.play('lights_down');
  const rows = await dbQuestionMediaForDisplay(await dbCall(EducMindDB.startPractice(el.dataset.id)));
  if (!rows.length) throw new Error('Chưa có câu hỏi phù hợp trong ngân hàng cho mục tiêu này.');
  DB_PRACTICE = { sessionId: rows[0].session_id, matchingOrderSeed: crypto.randomUUID(), questions: rows, index: 0, result: null, feedback: {}, locking: false, showSummary: false };
  setTimeout(() => {
    if (DB.page === 'recommend' && DB_PRACTICE && !DB_PRACTICE.result?.completed) DbAssignmentMusic.startAssignmentMusic();
  }, 420);
  render();
  return false;
}, 'Đã tạo phiên luyện tập cá nhân.');

DB_ACT.practiceAnswer = (form) => dbRun(form, async (v) => {
  if (!DB_PRACTICE) throw new Error('Phiên luyện tập đã kết thúc.');
  const practice = DB_PRACTICE;
  if (practice.result || practice.locking) return false;
  const q = practice.questions[practice.index];
  let answer;
  if (q.kind === 'SINGLE_CHOICE' || q.kind === 'TRUE_FALSE') {
    if (v.answer === '' || v.answer == null) throw new Error('Hãy chọn đáp án.');
    answer = [Number(v.answer)];
  } else if (q.kind === 'MULTIPLE_CHOICE') {
    if (!Array.isArray(v.answer) || !v.answer.length) throw new Error('Hãy chọn ít nhất một đáp án.');
    answer = v.answer.map(Number);
  } else if (q.kind === 'FILL_IN_BLANK') {
    if (!String(v.answer || '').trim()) throw new Error('Hãy nhập đáp án.');
    answer = [String(v.answer).trim()];
  } else if (q.kind === 'MATCHING') {
    const opts = q.options && !Array.isArray(q.options) ? q.options : {};
    const count = Array.isArray(opts.left) ? opts.left.length : 0;
    for (let i = 0; i < count; i++) {
      if (v['match' + i] == null || v['match' + i] === '') throw new Error('Hãy nối đủ các cặp.');
    }
    answer = Array.from({ length: count }, (_, i) => Number(v['match' + i]));
  } else {
    throw new Error('Dạng câu hỏi này chưa hỗ trợ luyện tập tự động.');
  }
  practice.answerValues = v;
  practice.locking = true;
  DbAssignmentSfx.play('lock');
  render();
  const prefersQuick = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  try {
    const [rows] = await Promise.all([
      dbCall(EducMindDB.submitPracticeAnswer(practice.sessionId, q.question_id, answer)),
      new Promise((resolve) => setTimeout(resolve, prefersQuick ? 250 : 1200)),
    ]);
    if (DB_PRACTICE !== practice) return false;
    const result = rows[0];
    practice.locking = false;
    practice.result = result;
    practice.feedback[practice.index] = { correct: result.is_correct };
    practice.answerCount = (practice.answerCount || 0) + 1;
    const tierInfo = dbMillionaireBuildTiers(practice.questions.length)[practice.index];
    DbAssignmentSfx.play(result.is_correct ? (tierInfo.milestone ? 'milestone' : 'right') : 'wrong');
    if (result.completed) {
      DbAssignmentMusic.stopAssignmentMusic();
      await dbReload();
    } else render();
  } catch (error) {
    practice.locking = false;
    render();
    throw error;
  }
  return false;
});

DB_ACT.practiceNext = () => {
  if (!DB_PRACTICE) return;
  if (DB_PRACTICE.result && DB_PRACTICE.result.completed) {
    DbAssignmentMusic.stopAssignmentMusic();
    DB_PRACTICE.showSummary = true;
  } else {
    DB_PRACTICE.index += 1;
    DB_PRACTICE.result = null;
    DB_PRACTICE.answerValues = null;
    DbAssignmentSfx.play('next');
  }
  render();
};

DB_ACT.practiceExit = () => { DbAssignmentMusic.stopAssignmentMusic(); DB_PRACTICE = null; render(); };
DB_ACT.practiceExitGame = () => {
  if (!DB_PRACTICE || DB_PRACTICE.result?.completed) return;
  if (DB_PRACTICE.locking) {
    toast('Hãy đợi hệ thống chấm xong câu hiện tại rồi kết thúc phiên.');
    return;
  }
  dbOpenDialog({
    title: 'Kết thúc phiên luyện tập?',
    body: '<p class="muted">Các câu đã chốt được ghi nhận trong phiên luyện tập. Câu trả lời chưa chốt chưa được lưu; nếu rời, em sẽ kết thúc phiên hiện tại và không thể tiếp tục từ câu đang làm.</p>',
    okLabel: 'Kết thúc phiên',
    cancelLabel: 'Tiếp tục luyện tập',
    danger: true,
    onOk: () => {
      DbAssignmentMusic.stopAssignmentMusic();
      DB_PRACTICE = null;
    },
  });
};

function dbPracticeView() {
  if (!DB_PRACTICE) return '';
  const p = DB_PRACTICE, q = p.questions[p.index];
  if (!q) return '';
  if (p.showSummary) {
    const ok = Number(p.result.score) >= Number(p.result.success_threshold);
    return `<section class="panel db-millionaire-intro db-practice-result" aria-labelledby="db-h-practice-result">
      <div class="db-studio-spotlights" aria-hidden="true"><span class="beam beam-left"></span><span class="beam beam-right"></span></div>
      <div class="db-millionaire-intro-grid">
        <span class="db-assignment-game-kicker"><span class="db-assignment-game-kicker-icon" aria-hidden="true">🏆</span><span>KẾT QUẢ CHINH PHỤC</span></span>
        <div class="db-millionaire-intro-main">
          <div class="db-millionaire-intro-copy">
            <div class="db-arena-emblem-wrap" aria-hidden="true">${dbKnowledgeArenaLogoSvg(84)}</div>
            <div><h2 id="db-h-practice-result">${ok ? 'Em đã đạt ngưỡng luyện tập!' : 'Em đã hoàn thành bộ câu hỏi.'}</h2>
              <p>Phiên gồm ${p.questions.length} câu hỏi. Kết quả đã được ghi lại cho các mục tiêu liên quan.</p></div>
          </div>
          <div class="db-game-lobby-facts">
            <span>⭐ Kết quả: ${pct(Number(p.result.score))}%</span>
            <span>🎯 Ngưỡng mục tiêu: ${pct(Number(p.result.success_threshold))}%</span>
            <span>✅ Trả lời đúng: ${Object.values(p.feedback || {}).filter((item) => item.correct === true).length}/${p.questions.length}</span>
          </div>
          <div class="db-millionaire-intro-actions">
            <button type="button" class="btn db-assignment-game-start db-btn-hotseat" data-act="practiceExit">Quay lại gợi ý học tập ${ic('arrow', 17)}</button>
          </div>
        </div>
        <div class="db-millionaire-intro-tower" aria-hidden="true">
          <div class="db-intro-tower-title">${ok ? 'ĐÃ VƯỢT NGƯỠNG' : 'TIẾP TỤC LUYỆN TẬP'}</div>
          <div class="db-practice-result-score">${pct(Number(p.result.score))}%</div>
          <div class="db-intro-tower-note">${ok ? 'Mục tiêu học tập đã được ghi nhận!' : 'Mỗi câu hỏi là một bước tiến.'}</div>
        </div>
      </div>
    </section>`;
  }
  const total = p.questions.length;
  const tiers = dbMillionaireBuildTiers(total);
  const currentTier = tiers[p.index];
  const feedback = p.feedback || {};
  const earnedScore = dbMillionaireEarnedScore(total, feedback);
  const result = p.result;
  const locking = !!p.locking;
  const locked = locking || !!result;
  const answer = p.answerValues || {};
  let answerControl = '';
  if (q.kind === 'SINGLE_CHOICE' || q.kind === 'TRUE_FALSE') {
    const options = Array.isArray(q.options) && q.options.length ? q.options : (q.kind === 'TRUE_FALSE' ? ['Đúng', 'Sai'] : []);
    answerControl = options.map((o, i) => `<label class="objrow db-hex-choice" data-choice="${i}">
      <input type="radio" name="answer" value="${i}" ${String(answer.answer) === String(i) ? 'checked' : ''} ${locked ? 'disabled' : ''}>
      <span class="db-hex-diamond" aria-hidden="true">◆</span><span class="db-assignment-choice-letter" aria-hidden="true">${dbLetter(i)}:</span>
      <span class="db-assignment-choice-text">${h(dbQuestionOptionText(o, i))}</span><span class="db-assignment-choice-mark" aria-hidden="true">${result ? (result.is_correct ? '✓' : '×') : '◆'}</span>
    </label>`).join('');
  } else if (q.kind === 'MULTIPLE_CHOICE') {
    const selected = Array.isArray(answer.answer) ? answer.answer.map(String) : [];
    answerControl = `<div class="muted db-hint db-studio-hint">Chọn tất cả phương án đúng rồi chốt đáp án cuối cùng.</div>` + (q.options || []).map((o, i) => `<label class="objrow db-hex-choice" data-choice="${i}">
      <input type="checkbox" data-multi="1" name="answer" value="${i}" ${selected.includes(String(i)) ? 'checked' : ''} ${locked ? 'disabled' : ''}>
      <span class="db-hex-diamond" aria-hidden="true">◆</span><span class="db-assignment-choice-letter" aria-hidden="true">${dbLetter(i)}:</span>
      <span class="db-assignment-choice-text">${h(dbQuestionOptionText(o, i))}</span><span class="db-assignment-choice-mark" aria-hidden="true">${result ? (result.is_correct ? '✓' : '×') : '✓'}</span>
    </label>`).join('');
  } else if (q.kind === 'FILL_IN_BLANK') {
    answerControl = `<label class="sr" for="db-practice-answer">Câu trả lời</label>
      <input id="db-practice-answer" name="answer" maxlength="1000" value="${h(answer.answer || '')}" placeholder="Nhập câu trả lời của em..." ${locked ? 'disabled' : ''}>`;
  } else if (q.kind === 'MATCHING') {
    const m = q.options && !Array.isArray(q.options) ? q.options : {};
    const left = Array.isArray(m.left) ? m.left : [];
    const selected = left.map((_, i) => answer['match' + i] == null ? null : answer['match' + i]);
    answerControl = dbQuestionMatchingMarkup(q.question_id, q.options, selected, 'practice', locked, p.matchingOrderSeed);
  }
  const feedbackHtml = locking
    ? `<div class="db-millionaire-feedback locking" role="status" aria-live="polite"><span class="db-feedback-badge" aria-hidden="true">⏳</span><div><b>Đáp án cuối cùng đã được khóa!</b><small>Đấu trường đang kiểm tra kết quả...</small></div></div>`
    : result
      ? `<div class="db-millionaire-feedback ${result.is_correct ? (currentTier.milestone ? 'correct milestone' : 'correct') : 'incorrect'}" role="status" aria-live="polite">
          <span class="db-feedback-badge" aria-hidden="true">${result.is_correct ? (currentTier.isTop ? '👑' : currentTier.milestone ? '🏆' : '✨') : '💡'}</span>
          <div><b>${result.is_correct ? `Chính xác! Em nhận +${dbMillionaireFormatPts(currentTier.points)} Điểm Tri Thức!` : result.completed ? 'Rất tiếc, đáp án chưa chính xác. Hãy xem kết quả phiên luyện tập.' : 'Rất tiếc, đáp án chưa chính xác. Hãy chinh phục câu tiếp theo nhé.'}</b>
          ${result.explain ? `<small>${h(result.explain)}</small>` : ''}</div>
        </div>`
      : '';
  const stageState = locking ? 'locking' : result ? (result.is_correct ? 'correct' : 'incorrect') : 'thinking';
  const answered = Object.keys(feedback).length;
  const stage = `<div class="db-assignment-questions db-assignment-game db-millionaire-studio" data-editable="true" data-stage-state="${stageState}">
    <div class="db-studio-spotlights" aria-hidden="true"><span class="beam beam-left"></span><span class="beam beam-center"></span><span class="beam beam-right"></span></div>
    <div class="db-assignment-game-progress db-millionaire-hud">
      <div class="db-assignment-game-progress-head">
        <div class="db-assignment-game-progress-mode"><span class="db-hud-emblem" aria-hidden="true">${dbKnowledgeArenaLogoSvg(38)}</span><div>
          <b>ĐẤU TRƯỜNG · ${h(DB_ASSIGNMENT_GAME.title.toLocaleUpperCase('vi'))}</b>
          <small>Mốc hiện tại: <strong>★ ${dbMillionaireFormatPts(currentTier.points)}</strong> · Tích lũy: <strong class="db-hud-earned">★ ${dbMillionaireFormatPts(earnedScore)}</strong></small>
        </div></div>
        <div class="db-assignment-game-progress-stats"><span class="db-millionaire-score-pill">★ ${dbMillionaireFormatPts(earnedScore)}</span>
          <span class="db-assignment-game-position">Câu ${p.index + 1} / ${total}</span><span>Đã chốt ${answered} / ${total}</span></div>
      </div>
    </div>
    <div class="db-millionaire-stage-layout">
      <div class="db-millionaire-main-stage">
        <div class="db-assignment-game-questions"><fieldset class="field db-question db-assignment-game-question ${result ? (result.is_correct ? 'answered answer-correct' : 'answered answer-incorrect') : locking ? 'answer-locking' : ''}${currentTier.milestone ? ' is-milestone-q' : ''}" data-game-question="${p.index}" tabindex="-1" ${locked ? 'disabled' : ''}>
          <legend><span class="db-assignment-q-number">${String(p.index + 1).padStart(2, '0')}</span><span class="db-q-meta-title">
            <b>Câu hỏi số ${p.index + 1}${currentTier.milestone ? ` · <em class="db-q-milestone-tag">${currentTier.isTop ? 'ĐỈNH TRI THỨC' : 'MỐC QUAN TRỌNG'}</em>` : ''}</b>
            <small>${h(DB_QKIND[q.kind] || q.kind)} · Mức thưởng: ★ ${dbMillionaireFormatPts(currentTier.points)} Điểm Tri Thức</small>
          </span></legend>
          <div class="db-millionaire-question-frame"><div class="db-prose">${h(q.content)}</div><div class="db-millionaire-question-media">${dbQuestionMediaActionsMarkup(q.media)}</div></div>
          <div class="db-answers">${answerControl}</div>${feedbackHtml}
        </fieldset></div>
        <div class="db-millionaire-actions"><span class="db-millionaire-keyhint" aria-hidden="true">${h(result ? (result.completed ? 'Enter xem kết quả' : 'Enter tiếp tục') : dbQuestionChoiceShortcutHint(q))}</span>
          ${locking ? '<button type="button" class="btn db-assignment-game-start db-btn-locking" disabled>⏳ Đang mở kết quả...</button>'
            : result ? `<button type="button" class="btn db-assignment-game-start db-btn-next-q" data-act="practiceNext">${p.index + 1 >= total ? 'Xem kết quả' : `Tiến lên Câu ${p.index + 2}`} ${ic('arrow', 17)}</button>`
              : `<button type="submit" class="btn db-assignment-game-start db-btn-final-answer">◆ Chốt đáp án cuối cùng ${ic('check', 17)}</button>`}
        </div>
        ${dbFormError()}
      </div>
      <aside class="db-millionaire-sidebar" aria-label="Tháp Điểm Tri Thức"><div class="db-ladder-head"><span>🏆 THÁP TRI THỨC</span><strong>★ ${dbMillionaireFormatPts(earnedScore)}</strong></div>
        ${dbAssignmentMillionaireLadder(total, p.index, feedback, locking ? p.index : -1)}
      </aside>
    </div>
  </div>`;
  return `<header class="db-assignment-play-toolbar"><h2>Đấu trường tri thức</h2><div class="db-assignment-play-actions">${dbAssignmentSoundControls()}<button type="button" class="btn light" data-act="practiceExitGame" ${locking || result?.completed ? 'disabled' : ''}>Rời đấu trường</button></div></header>
    <form class="db-assignment-game-form db-practice-game-form" data-act="practiceAnswer" novalidate>${stage}</form>`;
}
document.addEventListener('keydown', (ev) => {
  if (!dbActive() || DB.page !== 'recommend' || !DB_PRACTICE || DB.dialog
      || ev.defaultPrevented || ev.repeat || ev.altKey || ev.ctrlKey || ev.metaKey) return;
  const form = document.querySelector('.db-practice-game-form');
  if (!form) return;
  const target = ev.target;
  const editingField = target && target.closest && target.closest('input,textarea,select,[contenteditable="true"]');
  const choiceField = editingField && editingField.matches && editingField.matches('input[type="radio"],input[type="checkbox"]');
  if (editingField && !choiceField) return;
  const key = String(ev.key).toLowerCase();
  const choiceIndex = dbQuestionChoiceShortcutIndex(key, dbQuestionChoiceCount(DB_PRACTICE.questions[DB_PRACTICE.index]));
  if (!DB_PRACTICE.result && !DB_PRACTICE.locking && choiceIndex >= 0) {
    const choices = form.querySelectorAll(`[data-game-question="${DB_PRACTICE.index}"] .db-answers input[type="radio"],[data-game-question="${DB_PRACTICE.index}"] .db-answers input[type="checkbox"]`);
    const selected = choices[choiceIndex];
    if (selected && !selected.disabled) {
      ev.preventDefault();
      selected.click();
    }
    return;
  }
  if (key !== 'enter' || target && target.closest && target.closest('a,button')) return;
  const action = form.querySelector('.db-millionaire-actions [data-act="practiceNext"],.db-millionaire-actions button[type="submit"]');
  if (action && !action.disabled) {
    ev.preventDefault();
    action.click();
  }
});

const DB_PF_RENDER = { progress: dbPfProgress, gaps: dbPfGaps, recommend: dbPfRecs };