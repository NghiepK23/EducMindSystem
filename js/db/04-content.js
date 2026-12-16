/* EducMind · js/db/04-content.js
   Nội dung học tập: Chủ đề → Bài học → Mục tiêu. Giáo viên soạn và xuất bản; học sinh xem bài đã xuất bản kèm mức nắm vững. */

/* Nạp cây nội dung của lớp đang chọn. Dùng chung cho nhiều trang (bài tập, câu hỏi, đánh giá) để hiện tên bài học / mục tiêu. */
async function dbLoadContent() {
  if (!DB.course) return { topics: [], lessons: [], objectives: [], resources: [] };
  // Chỉ giữ bài học thuộc chủ đề còn tồn tại, rồi nạp mục tiêu theo tập lesson hợp lệ.
  // Giáo viên đồng thời nhận trạng thái lập chỉ mục tệp Buddy; học sinh không cần dữ liệu đó.
  const [topics, lessons, resources] = await Promise.all([dbCall(EducMindDB.listTopics(DB.course.id)), dbCall(EducMindDB.listLessons(DB.course.id)), dbCall(EducMindDB.listResources(DB.course.id))]);
  const topicIds = new Set(topics.map((t) => t.id));
  const live = lessons.filter((l) => topicIds.has(l.topic_id));
  const [objectives, ingestion] = await Promise.all([
    dbCallIn(EducMindDB.listObjectives, live.map((l) => l.id)),
    dbIsTeacher()
      ? dbCall(EducMindDB.listBuddyResourceIngestion(resources.filter(r => r.kind === 'FILE').map(r => r.id)))
      : Promise.resolve([]),
  ]);
  const statusById = new Map(ingestion.map(item => [item.resource_id,item]));
  const mappedResources=resources.map(resource => ({...resource,ingestion:statusById.get(resource.id)||null}));
  if(dbIsTeacher())dbScheduleBuddyResourceIngestion(mappedResources);
  return {
    topics, lessons: live, objectives,
    resources:mappedResources,
  };
}
async function dbLoadStudentLessonUnlockStates() {
  if (dbIsTeacher() || !DB.course) return {};
  try {
    const rows = await dbCall(EducMindDB.getStudentLessonUnlockStates(DB.course.id));
    return Object.fromEntries(rows.map((row) => [row.lesson_id, row]));
  } catch (e) {
    const raw = String(e.raw && e.raw.message || e.message || '');
    // Chuyển lỗi thiếu RPC/schema thành hướng dẫn migration cụ thể; không che các lỗi khác.
    if (/student_course_lesson_unlock_states/i.test(raw) && /(?:could not find the function|schema cache)/i.test(raw)) {
      throw new Error("Cơ sở dữ liệu chưa có hàm mở bài học cho học sinh. Hãy áp dụng migration 20261207100000_unlock_lessons_from_assignment_results.sql trong Supabase rồi tải lại trang. Nếu migration đã áp dụng, chạy lệnh SQL NOTIFY pgrst, 'reload schema';");
    }
    throw e;
  }
}
/* Dung lượng tệp dạng dễ đọc: 1,2 MB / 340 KB. */
const dbFileSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
function dbObjectiveCodeNumber(value) {
  const match = /^LO(0?[1-9]|[12][0-9]|30)$/i.exec(String(value ?? '').trim());
  return match ? Number(match[1]) : null;
}
function dbFormatObjectiveCode(value) {
  const number = dbObjectiveCodeNumber(value);
  return number == null ? String(value ?? '') : 'LO' + String(number).padStart(2, '0');
}
function dbNormalizeObjectiveCode(value) {
  const number = dbObjectiveCodeNumber(value);
  if (number == null) throw new Error('Mã mục tiêu phải có định dạng từ LO01 đến LO30.');
  return 'LO' + String(number).padStart(2, '0');
}
function dbNormalizeObjectiveCodeInput(input) {
  if (!input) return;
  const number = dbObjectiveCodeNumber(input.value);
  if (number != null) input.value = 'LO' + String(number).padStart(2, '0');
}
/* Nhãn mục tiêu: "LO01 · Nhận biết mạng LAN" */
const dbObjLabel = (o) => (o ? `${h(dbFormatObjectiveCode(o.code))} · ${h(o.description)}` : 'Mục tiêu đã xóa');
/* Danh sách ô chọn mục tiêu, nhóm theo bài học. name là tên trường của biểu mẫu, picked là tập mã mục tiêu đang chọn.
   opts.fold = true: mỗi bài học là một khối thu gọn có đếm số đã chọn; opts.open = mã bài học được mở sẵn. */
function dbObjectivePicker(content, name, picked, onlyLesson, opts) {
  const byLesson = dbGroup(content.objectives, 'lesson_id');
  const lessons = content.lessons.filter((l) => (byLesson[l.id] || []).length && (!onlyLesson || l.id === onlyLesson));
  if (!lessons.length) return `<p class="muted">Chưa có mục tiêu nào. Hãy thêm mục tiêu ở trang “Thư mục học tập” trước.</p>`;
  if (opts && opts.fold) {
    return `<div class="db-objpick db-objpick-fold">${lessons.map((l) => {
      const objs = byLesson[l.id], n = objs.filter((o) => picked.has(o.id)).length;
      return `<details class="db-objgrp${n ? ' has-picked' : ''}" data-lesson="${h(l.id)}" ${opts.open === l.id ? 'open' : ''}>
        <summary><span class="db-objgrp-title">${h(l.title)}</span><span class="pill ${n ? 'prog' : 'plain'} db-objgrp-count" data-total="${objs.length}">${n}/${objs.length} đã chọn</span></summary>
        <div class="db-objgrp-body">${objs.map((o) =>
          `<label class="objrow"><input type="checkbox" name="${name}" data-multi value="${h(o.id)}" data-change="objGroupCount" data-apply ${picked.has(o.id) ? 'checked' : ''}><span>${dbObjLabel(o)}</span></label>`).join('')}</div>
      </details>`;
    }).join('')}</div>`;
  }
  return `<div class="db-objpick">${lessons.map((l) => `<fieldset><legend>${h(l.title)}</legend>${byLesson[l.id].map((o) =>
    `<label class="objrow"><input type="checkbox" name="${name}" data-multi value="${h(o.id)}" ${picked.has(o.id) ? 'checked' : ''}><span>${dbObjLabel(o)}</span></label>`).join('')}</fieldset>`).join('')}</div>`;
}
/* Đồng bộ bảng liên kết mục tiêu (assignment_objectives / question_objectives): thêm cái mới chọn, gỡ cái bỏ chọn. */
async function dbSyncLinks(current, wanted, add, remove) {
  const cur = new Set(current), want = new Set(wanted);
  const toAdd = [...want].filter((x) => !cur.has(x)), toRemove = [...cur].filter((x) => !want.has(x));
  if (toRemove.length) await remove(toRemove);
  if (toAdd.length) await add(toAdd);
}

/* ===== Giáo viên: Thư mục học tập ===== */
/* Dữ liệu chủ đề/bài học ở đây là cây nội dung; view tiếp tục con trỏ URL (topicId, lessonId)
   để mở đúng chủ đề hoặc bài học thay vì yêu cầu nạp lại toàn bộ cây. */
DB_PAGES.content = {
  title: 'Thư mục học tập',
  sub: 'Quản lý nội dung theo Chủ đề → Bài học → Mục tiêu và tài liệu.',
  load: dbLoadContent,
  view(d) {
    const lessonsBy = dbGroup(d.lessons, 'topic_id'), objBy = dbGroup(d.objectives, 'lesson_id');
    const topic = d.topics.find((t) => t.id === DB.arg.topicId);
    const lesson = topic && d.lessons.find((l) => l.id === DB.arg.lessonId && l.topic_id === topic.id);
    if (lesson) return dbContentLessonView(d, topic, lesson, objBy[lesson.id] || []);
    if (topic) return dbContentTopicView(d, topic, lessonsBy[topic.id] || [], objBy);
    return dbContentRootView(d, lessonsBy, objBy);
  },
};
function dbContentRootView(d, lessonsBy, objBy) {
  const cards = d.topics.map((t, i) => {
    const lessons = lessonsBy[t.id] || [];
    const objectiveCount = lessons.reduce((n, l) => n + (objBy[l.id] || []).length, 0);
    const lessonRows = lessons.map((l) => dbContentLessonRow(l, objBy, t.id)).join('');
    return `<details class="topic-folder" data-sort-item data-id="${h(t.id)}" data-search="${h(dbSearchKey(t.title))}">
      <summary><span class="topic-mark">${String(i + 1).padStart(2, '0')}</span><span class="topic-title">${h(t.title)}<small class="muted">${objectiveCount} mục tiêu</small></span>
        <span class="topic-actions">
          ${dbContentSortHandle('topic', t.id, t.title)}
          ${dbStatusPill(t.status)}
          <span class="pill plain">${lessons.length} bài học</span>
          <button type="button" class="topic-icon-btn" data-act="openContentTopic" data-id="${h(t.id)}" aria-label="Mở chủ đề ${h(t.title)} để thêm bài học" title="Thêm bài học">${ic('plus', 16)}</button>
          <button type="button" class="topic-icon-btn" data-act="editTopic" data-id="${h(t.id)}" aria-label="Sửa chủ đề ${h(t.title)}" title="Sửa chủ đề">${ic('edit', 16)}</button>
          <button type="button" class="topic-icon-btn" data-act="deleteTopic" data-id="${h(t.id)}" aria-label="Xóa chủ đề ${h(t.title)}" title="Xóa chủ đề">${ic('trash', 16)}</button>
        </span>
      </summary>
      <div class="topic-lessons" data-sort-scope="lessons" data-topic-id="${h(t.id)}">${lessonRows || '<div class="folder-empty">Chưa có bài học trong chủ đề này.</div>'}</div>
    </details>`;
  }).join('');
  const search = d.topics.length ? `<div class="db-filter-bar db-content-search" role="search" aria-label="Tìm kiếm thư mục học tập">
      <label class="sr" for="db-content-search">Tìm chủ đề, bài học hoặc mục tiêu</label>
      <input id="db-content-search" type="search" data-input="filterContentTopics" placeholder="Tìm chủ đề, bài học hoặc mục tiêu">
    </div><span class="sr" id="db-content-filter-count" role="status"></span>` : '';
  return `<section class="panel" aria-labelledby="db-h-topic">
    <div class="row between db-folder-heading db-content-folder-heading"><div><h2 id="db-h-topic">Chủ đề học tập</h2></div>
      ${search}
      <details class="db-topic-create"><summary class="btn icon-only" aria-label="Tạo chủ đề" title="Tạo chủ đề">${ic('plus', 18)}<span class="sr">Tạo chủ đề</span></summary>
        <form data-act="createTopic" class="db-form-row" novalidate>
          ${dbField('Tên chủ đề mới', 'db-new-topic', `<input id="db-new-topic" name="title" maxlength="200" placeholder="Ví dụ: Mạng máy tính" data-input="topicTitleInput" aria-describedby="db-new-topic-error" required><div id="db-new-topic-error" class="db-inline-field-error" role="status" aria-live="polite" hidden></div>`)}
          <button type="submit" class="btn icon-only" aria-label="Thêm" title="Thêm">${ic('plus', 18)}<span class="sr">Thêm</span></button>${dbFormError()}
        </form>
      </details>
    </div>
    <div class="db-topic-list" id="db-content-topic-list" data-sort-scope="topics" aria-label="Danh sách chủ đề">${cards || `<div class="folder-empty">Chưa có chủ đề. Tạo chủ đề để bắt đầu xây dựng nội dung.</div>`}</div>
    ${d.topics.length ? '<div class="folder-empty db-content-filter-empty" id="db-content-filter-empty" hidden>Không tìm thấy chủ đề, bài học hoặc mục tiêu phù hợp.</div>' : ''}
  </section>`;
}
DB_ACT.filterContentTopics = () => {
  const input = document.getElementById('db-content-search'), list = document.getElementById('db-content-topic-list');
  if (!input || !list) return;
  const query = dbSearchKey(input.value).trim();
  const topics = [...list.querySelectorAll('.topic-folder[data-search]')];
  let visible = 0;
  topics.forEach((topic) => {
    if (query && topic.dataset.searchOpen == null) topic.dataset.searchOpen = String(topic.open);
    const topicMatches = !query || topic.dataset.search.includes(query);
    const lessons = [...topic.querySelectorAll('.topic-lessons > .db-sortable-lesson-row')];
    let lessonMatches = false;
    lessons.forEach((lesson) => {
      const matches = !query || lesson.dataset.search.includes(query);
      lesson.hidden = !!query && !topicMatches && !matches;
      if (query && !topicMatches && matches) lessonMatches = true;
    });
    topic.hidden = !!query && !topicMatches && !lessonMatches;
    if (query && lessonMatches) topic.open = true;
    if (!query && topic.dataset.searchOpen != null) {
      topic.open = topic.dataset.searchOpen === 'true';
      delete topic.dataset.searchOpen;
    }
    if (!topic.hidden) visible++;
  });
  const count = document.getElementById('db-content-filter-count');
  if (count) count.textContent = `Đang hiển thị ${visible}/${topics.length} chủ đề`;
  const empty = document.getElementById('db-content-filter-empty');
  if (empty) empty.hidden = visible > 0;
};

function dbContentSortHandle(kind, id, title) {
  if (!dbIsTeacher()) return '';
  const label = kind === 'topic' ? 'chủ đề' : 'bài học';
  return `<button type="button" class="db-sort-handle" data-sort-handle data-sort-kind="${kind}" data-id="${h(id)}" aria-label="Giữ và kéo để sắp xếp ${label} ${h(title)}" title="Giữ và kéo để sắp xếp" aria-keyshortcuts="ArrowUp ArrowDown">⠿</button>`;
}

function dbContentLessonRow(lesson, objBy, topicId) {
  const objectiveCount = (objBy[lesson.id] || []).length;
  const searchable = dbSearchKey([lesson.title, ...(objBy[lesson.id] || []).flatMap((objective) => [dbFormatObjectiveCode(objective.code), objective.description])].join(' '));
  return `<div class="db-sortable-lesson-row" data-sort-item data-id="${h(lesson.id)}" data-search="${h(searchable)}">
    ${dbContentSortHandle('lesson', lesson.id, lesson.title)}
    <button type="button" class="folder-lesson-row" data-act="openContentLesson" data-id="${h(lesson.id)}" data-topic-id="${h(topicId)}">
      <span class="lesson-name"><b>${h(lesson.title)}</b><small>${objectiveCount} mục tiêu cần đạt</small></span>${ic('arrow', 17)}
    </button>
  </div>`;
}

function dbContentTopicView(d, topic, lessons, objBy) {
  const rows = lessons.map((l) => dbContentLessonRow(l, objBy, topic.id)).join('');
  const published = topic.status === 'PUBLISHED';
  return `<div class="folder-wrap">
    <nav class="folder-crumb" aria-label="Đường dẫn"><button type="button" data-act="openContentRoot">Thư mục nội dung</button><span aria-hidden="true">›</span><b>${h(topic.title)}</b></nav>
    <section class="panel">
      <div class="row between"><div><h2>${h(topic.title)}</h2><p class="lead">${dbStatusPill(topic.status)} · ${lessons.length} bài học${topic.description ? ' · ' + h(topic.description) : ''}</p></div>
        <div class="row">${dbBtn(published ? 'Gỡ xuất bản' : 'Xuất bản', 'toggleTopic', { id: topic.id }, published ? 'light mini' : 'mini')}${dbBtn('Sửa chủ đề', 'editTopic', { id: topic.id }, 'light mini')}${dbBtn('Xóa', 'deleteTopic', { id: topic.id }, 'light mini danger-soft')}</div>
      </div>
      <div class="topic-lessons" data-sort-scope="lessons" data-topic-id="${h(topic.id)}">${rows || `<div class="folder-empty">Chủ đề chưa có bài học. Thêm bài học bên dưới để bắt đầu.</div>`}</div>
      <form data-act="createLesson" data-topic="${h(topic.id)}" class="db-form-row db-add-row" novalidate>
        ${dbField('Tên bài học mới', 'db-nl-' + h(topic.id), `<input id="db-nl-${h(topic.id)}" name="title" maxlength="200" placeholder="Nhập tên bài học" data-input="lessonTitleInput" aria-describedby="db-nl-${h(topic.id)}-error" required><div id="db-nl-${h(topic.id)}-error" class="db-inline-field-error" role="status" aria-live="polite" hidden></div>`)}
        <button type="submit" class="btn light icon-only" aria-label="Thêm bài học" title="Thêm bài học">${ic('plus', 18)}<span class="sr">Thêm bài học</span></button>${dbFormError()}
      </form>
    </section>
  </div>`;
}

function dbContentLessonView(d, topic, lesson, objectives) {
  const tab = dbUiTab('selectContentTab', DB.arg.tab, true) === 'resources' ? 'resources' : 'objectives';
  const tabs = `<div class="folder-tabs split-2 db-settings-tabs db-progress-tabs" role="tablist" aria-label="Nội dung bài học">
    <button type="button" role="tab" aria-selected="${tab === 'objectives'}" data-act="selectContentTab" data-tab="objectives">${ic('target', 16)}<span>Mục tiêu</span></button>
    <button type="button" role="tab" aria-selected="${tab === 'resources'}" data-act="selectContentTab" data-tab="resources">${ic('file', 16)}<span>Tài liệu</span></button>
  </div>`;
  const body = tab === 'resources' ? dbLessonResources(lesson, (d.resources || []).filter((r) => r.lesson_id === lesson.id)) : dbLessonObjectives(lesson, objectives);
  const published = lesson.status === 'PUBLISHED';
  return `<div class="folder-wrap">
    <nav class="folder-crumb" aria-label="Đường dẫn"><button type="button" data-act="openContentRoot">Thư mục nội dung</button><span aria-hidden="true">›</span><button type="button" data-act="openContentTopic" data-id="${h(topic.id)}">${h(topic.title)}</button><span aria-hidden="true">›</span><b>${h(lesson.title)}</b></nav>
    <section class="panel lesson-workspace">
      <div class="lesson-workspace-head">
        <div class="row between"><div><h2>${h(lesson.title)}</h2><p class="lead">${dbStatusPill(lesson.status)}</p>${lesson.description ? `<p class="muted">${h(lesson.description)}</p>` : ''}</div>
          <div class="row">${dbBtn(published ? 'Gỡ xuất bản' : 'Xuất bản', 'toggleLesson', { id: lesson.id }, published ? 'light mini' : 'mini')}${dbBtn('Sửa bài học', 'editLesson', { id: lesson.id }, 'light mini')}${dbBtn('Xóa', 'deleteLesson', { id: lesson.id }, 'light mini danger-soft')}</div>
        </div>${tabs}
      </div>
      <div class="lesson-workspace-body">${body}</div>
    </section>
  </div>`;
}

function dbLessonObjectives(lesson, objectives) {
  const rows = objectives.map((o) => `<li><span class="db-obj-code">${h(dbFormatObjectiveCode(o.code))}</span><span class="db-obj-text">${h(o.description)}</span>
    <span class="row">${dbBtn('Sửa', 'editObjective', { id: o.id }, 'light mini')}${dbBtn('Xóa', 'deleteObjective', { id: o.id }, 'light mini danger-soft')}</span></li>`).join('');
  return `<section class="panel">
    <div class="row between"><h3>Mục tiêu cần đạt</h3><span class="row"><button type="button" class="btn light icon-only" data-act="importObjectives" data-lesson="${h(lesson.id)}" aria-label="Nhập nhanh từ giáo án" title="Nhập nhanh từ giáo án">${ic('upload', 18)}<span class="sr">Nhập nhanh từ giáo án</span></button><span class="pill plain">${objectives.length} mục tiêu</span></span></div>
    <form data-act="createObjective" data-lesson="${h(lesson.id)}" class="db-form-row db-add-row" novalidate>
      ${dbField('Mã', 'db-oc-' + h(lesson.id), `<input id="db-oc-${h(lesson.id)}" name="code" maxlength="4" value="${h(dbNextObjectiveCode(objectives))}" class="db-input-code" autocapitalize="characters" onblur="dbNormalizeObjectiveCodeInput(this)" required>`)}
      ${dbField('Mục tiêu mới', 'db-od-' + h(lesson.id), `<input id="db-od-${h(lesson.id)}" name="description" maxlength="500" placeholder="Nhập điều học sinh cần đạt" required>`)}
      <button type="submit" class="btn light icon-only" aria-label="Thêm mục tiêu" title="Thêm mục tiêu">${ic('plus', 18)}<span class="sr">Thêm mục tiêu</span></button>${dbFormError()}
    </form>
    ${rows ? `<ul class="db-objectives">${rows}</ul>` : `<div class="folder-empty">Chưa có mục tiêu cho bài học này.</div>`}
  </section>`;
}
/* ===== Xem trước tài liệu =====
   Nhận dạng nhóm tệp theo ĐUÔI TỆP trước (trình duyệt hay để trống MIME với .h, .cpp, .py…),
   rồi mới tới MIME. Office OOXML được đọc cục bộ; định dạng Office cũ tiếp tục tải xuống. */
const DB_FILE_KINDS = {
  image: 'png jpg jpeg gif webp avif bmp svg',
  pdf: 'pdf',
  video: 'mp4 webm ogv mov m4v',
  audio: 'mp3 wav ogg oga m4a aac flac opus',
  code: 'txt csv md json js ts jsx tsx html htm css scss less py java c cpp cc cxx h hpp hh cs php rb go rs sql xml yml yaml sh bat ps1 ini toml cfg lua kt swift r pl vue dart gradle log env',
  office: 'doc docx xls xlsx ppt pptx docm xlsm pptm odt ods odp rtf epub',
};
function dbFileKind(name, mime) {
  const ext = (String(name || '').split('.').pop() || '').toLowerCase();
  const m = String(mime || '').toLowerCase();
  for (const k of ['image', 'pdf', 'video', 'audio', 'office']) {
    if (DB_FILE_KINDS[k].split(' ').includes(ext)) return k;
  }
  if (DB_FILE_KINDS.code.split(' ').includes(ext)) return 'code';
  if (m.startsWith('image/')) return 'image';
  if (m === 'application/pdf') return 'pdf';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  if (m.startsWith('text/')) return 'code';
  return 'other';
}
/* Mã video YouTube từ nhiều dạng liên kết: watch?v=, youtu.be/, shorts/, embed/, live/. */
function dbYoutubeId(url) {
  const m = String(url || '').match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,20})/);
  return m ? m[1] : '';
}
function dbOfficePreviewSupported(name) {
  const ext = (String(name || '').split('.').pop() || '').toLowerCase();
  return ['docx','pptx','xlsx','xlsm','xls'].includes(ext);
}
function dbOfficeHtmlText(markup) {
  const parsed = new DOMParser().parseFromString(String(markup || ''),'text/html');
  parsed.querySelectorAll('script,style,iframe,object,embed,svg,math').forEach(node => node.remove());
  const blocks = [...parsed.body.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,blockquote,tr')]
    .filter(node => !node.parentElement?.closest('li,tr'));
  const lines = blocks.map(node => node.tagName === 'TR'
    ? [...node.querySelectorAll('th,td')].map(cell => cell.textContent.trim()).filter(Boolean).join(' | ')
    : node.textContent.trim()).filter(Boolean);
  return (lines.length ? lines.join('\n') : parsed.body.textContent || '')
    .replace(/\u00a0/g,' ').replace(/[ \t]+/g,' ').replace(/\n\s*\n\s*/g,'\n').trim();
}
function dbOfficePreviewContent(preview) {
  const root = document.createElement('div');
  root.className = 'db-office-content';
  const addSection = (title,text) => {
    const section = document.createElement('section');
    section.className = 'db-office-section';
    const heading = document.createElement('h3');
    heading.textContent = title || 'Nội dung';
    const body = document.createElement('pre');
    body.className = 'db-office-text';
    body.textContent = text || '';
    section.append(heading,body);
    root.append(section);
  };
  if (preview.kind === 'spreadsheet') {
    const sheets = Array.isArray(preview.sheets) ? preview.sheets : [];
    for (const sheet of sheets.slice(0,30)) {
      const section = document.createElement('section');
      section.className = 'db-office-section';
      const heading = document.createElement('h3');
      heading.textContent = sheet.name || 'Trang tính';
      const wrap = document.createElement('div');
      wrap.className = 'db-office-table-wrap';
      const table = document.createElement('table');
      table.className = 'db-office-table';
      const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
      const maxColumns = Math.min(30,rows.reduce((maximum,row) =>
        Math.max(maximum,Array.isArray(row) ? row.length : 0),0));
      for (const row of rows.slice(0,200)) {
        const tr = document.createElement('tr');
        for (const value of (Array.isArray(row) ? row : []).slice(0,maxColumns)) {
          const cell = document.createElement('td');
          cell.textContent = String(value ?? '');
          tr.append(cell);
        }
        table.append(tr);
      }
      wrap.append(table);
      section.append(heading,wrap);
      if (rows.length > 200 || rows.some(row => Array.isArray(row) && row.length > 30)) {
        const note = document.createElement('p');
        note.className = 'db-office-note muted';
        note.textContent = 'Đang hiển thị tối đa 200 dòng và 30 cột của trang tính này.';
        section.append(note);
      }
      root.append(section);
    }
    if (sheets.length > 30) {
      const note = document.createElement('p');
      note.className = 'db-office-note muted';
      note.textContent = 'Đang hiển thị 30 trang tính đầu tiên.';
      root.append(note);
    }
    if (!sheets.length) addSection('Xem trước','Không tìm thấy trang tính trong tệp.');
    return root;
  }
  const sections = preview.kind === 'document-html'
    ? [{locator:'Nội dung Word',text:dbOfficeHtmlText(preview.html)}]
    : Array.isArray(preview.sections) ? preview.sections : [];
  for (const section of sections) addSection(section.locator,section.text);
  if (!sections.length) addSection('Xem trước','Tài liệu không có nội dung xem trước.');
  return root;
}
async function dbPreviewFillOffice(url,name) {
  const root = document.querySelector('.db-dialog [data-office-preview]');
  const content = root?.querySelector('[data-office-content]');
  if (!root || !content) return;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Không tải được tệp để xem trước (HTTP ${response.status}).`);
    const blob = await response.blob();
    if (!blob.size) throw new Error('Tệp tải về rỗng hoặc không đúng định dạng.');
    const file = new File([blob],name,{type:blob.type || 'application/octet-stream'});
    const preview = await dbReadResourcePreview(file,message => {
      if (root.isConnected) content.textContent = message;
    });
    if (root.isConnected) content.replaceWith(dbOfficePreviewContent(preview));
  } catch (error) {
    if (!root.isConnected) return;
    console.error('Không mở được bản xem trước Office:',error);
    content.textContent = error?.message || 'Không thể đọc nội dung tệp này. Hãy tải xuống để mở bằng phần mềm máy tính.';
  }
}
/* Thân hộp thoại xem trước cho tệp đã có URL (đã ký) hoặc không xem trước được. */
function dbPreviewBody(kind, url, name, dlAct, path) {
  const dl = dbBtn('Tải xuống', dlAct, { path, name }, 'light mini');
  const cap = `<p class="muted">${h(name)}</p>`;
  if (kind === 'image') return `<div class="db-preview"><img src="${h(url)}" alt="${h(name)}">${cap}<div class="row">${dl}</div></div>`;
  if (kind === 'pdf') return `<div class="db-preview"><iframe class="db-preview-frame" src="${h(url)}" title="${h(name)}"></iframe>${cap}<div class="row">${dl}</div></div>`;
  if (kind === 'video') return `<div class="db-preview"><video class="db-preview-media" controls src="${h(url)}"></video>${cap}<div class="row">${dbInfo('Nếu trình duyệt không phát được định dạng này, hãy tải xuống và mở bằng phần mềm máy tính.', 'Trợ giúp phát video')}${dl}</div></div>`;
  if (kind === 'audio') return `<div class="db-preview"><audio class="db-preview-media" controls src="${h(url)}"></audio>${cap}<div class="row">${dl}</div></div>`;
  if (kind === 'code') return `<div class="db-preview"><pre class="db-preview-code" id="db-preview-code">Đang tải nội dung tệp…</pre>${cap}<div class="row">${dl}</div></div>`;
  if (kind === 'office' && dbOfficePreviewSupported(name)) return `<div class="db-preview db-office-preview" data-office-preview>
    <div class="db-office-content" data-office-content role="status">Đang tải nội dung tệp…</div>
    <p class="muted">Tệp được đọc cục bộ trong trình duyệt; nội dung không được gửi lên dịch vụ xem trước bên ngoài.</p>
  </div>`;
  return `<div class="db-preview"><div class="db-link-card">${ic('overview', 18)}<div><b>Không xem trước được tệp này</b></div></div><div class="row">${dbInfo('Định dạng Office cũ hoặc chưa được hỗ trợ xem trong trình duyệt. Hỗ trợ DOCX, PPTX, XLSX, XLSM và XLS; bấm “Tải xuống” để mở định dạng khác bằng phần mềm máy tính.', 'Trợ giúp xem trước tệp')}${dl}</div></div>`;
}
function dbPreviewFillCode(url) {
  fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status)))).then((t) => {
    const box = document.getElementById('db-preview-code');
    if (box) box.textContent = t.length > 200000 ? t.slice(0, 200000) + '\n\n… (chỉ hiển thị phần đầu)' : t;
  }).catch(() => {
    const box = document.getElementById('db-preview-code');
    if (box) box.textContent = 'Không đọc được nội dung tệp này — hãy tải xuống để xem.';
  });
}

/* Tài liệu đính kèm bài học: tệp giáo viên tải lên, liên kết (YouTube/Canva/web) giáo viên thêm;
   cả hai vai trò đều xem trước / tải xuống / mở được. */
function dbLessonResources(l, resources) {
  const items = (resources || []).map((r) => {
    const isLink = r.kind === 'LINK';
    const yt = isLink ? dbYoutubeId(r.url) : '';
    const meta = isLink ? (yt ? 'YouTube' : 'Liên kết') : (r.file_size_bytes == null ? '' : dbFileSize(r.file_size_bytes));
    const canIndex = !isLink && dbResourceIndexSupported(r.file_name,r.mime_type);
    const indexed = r.ingestion?.status === 'READY';
    const pending = r.ingestion?.status === 'PENDING';
    const ingestionProgress = pending ? dbBuddyResourceIngestionProgress(r.id) : null;
    const progressPercent = ingestionProgress?.percent || 0;
    const progressLabel = ingestionProgress?.message === 'Đang chờ xử lý'
      ? 'Đang chờ xử lý' : 'Đang xử lý Buddy';
    const indexButton = canIndex && dbIsTeacher()
      ? (() => {
        const failed = r.ingestion?.status === 'FAILED';
        const indexLabel = indexed
          ? `Buddy đã đọc ${r.ingestion.chunk_count} phần. Lập chỉ mục lại`
          : pending ? `${r.file_name}: ${progressLabel} Buddy: ${progressPercent}%`
            : failed ? 'Buddy chưa đọc được tệp. Thử lập chỉ mục lại' : 'Lập chỉ mục cho Buddy';
        const icon = indexed ? ic('check', 17) : pending ? '' : ic(failed ? 'alert' : 'search', 17);
        return `<button type="button" class="btn light mini icon-only db-file-index-btn${indexed ? ' is-ready' : pending ? ' is-pending' : failed ? ' is-failed' : ''}" data-iconified="1" data-act="indexResource" data-id="${h(r.id)}"${pending ? ` data-buddy-resource-id="${h(r.id)}" data-buddy-resource-name="${h(r.file_name)}" aria-busy="true" disabled style="--db-index-progress:${progressPercent}%"` : ''} aria-label="${h(indexLabel)}" title="${h(indexLabel)}">${pending ? `<span class="db-file-index-ring" aria-hidden="true"></span><span class="db-file-index-percent" aria-live="polite" aria-atomic="true">${progressPercent}%</span>` : `${icon}<span class="sr">${h(indexLabel)}</span>`}</button>`;
      })()
      : '';
    return `<li class="db-file">
    <span class="db-file-name">${ic(isLink && yt ? 'play' : 'overview', 14)}<span class="db-file-title">${h(r.file_name)}</span>${isLink ? `<span class="muted db-file-url">${h(String(r.url || '').replace(/^https?:\/\//, '').slice(0, 60))}</span>` : ''}</span>
    <span class="muted db-file-meta">${meta}</span>
    <span class="row db-file-actions">${indexButton}${dbBtn('Xem trước', 'previewResource', { kind: isLink ? 'LINK' : 'FILE', path: r.storage_path || '', url: r.url || '', name: r.file_name, mime: r.mime_type || '' }, 'light mini')}${isLink
      ? dbBtn('Mở', 'openResourceLink', { url: r.url }, 'light mini')
      : dbBtn('Tải xuống', 'downloadResource', { path: r.storage_path, name: r.file_name }, 'light mini')}${dbIsTeacher() ? dbBtn('Xóa', 'deleteResource', { id: r.id, name: r.file_name }, 'light mini danger-soft') : ''}</span>
  </li>`;
  }).join('');
  return `<div class="db-files"><span class="db-label">Tài liệu${dbIsTeacher() ? '' : ' của bài học'}</span>
    ${dbIsTeacher() ? `<form data-act="uploadResource" data-lesson="${h(l.id)}" class="db-form-row db-add-row db-resource-upload-form" novalidate>
      <input type="file" id="db-rf-${h(l.id)}" name="file" class="db-input-file" aria-label="Chọn tệp tài liệu cho bài học ${h(l.title)}">
    <button type="submit" class="btn light icon-only" aria-label="Tải tài liệu lên" title="Tải tài liệu lên">${ic('upload', 18)}<span class="sr">Tải tài liệu lên</span></button>${dbInfo('Tối đa 50 MB/tệp. Sau khi upload, Buddy xử lý nền ngay trong trình duyệt và tiếp tục ở lần mở sau nếu còn dang dở. Trạng thái hiển thị phần trăm tiến độ ước tính. Hỗ trợ OCR 20 trang scan PDF, 24 hình PPTX/DOCX và media tối đa 10 phút. Lần đầu cần tải mô hình; nội dung media không gửi đến dịch vụ AI.', 'Định dạng và dung lượng tệp')}${dbFormError()}
    </form>
    <form data-act="addResourceLink" data-lesson="${h(l.id)}" class="db-form-row db-add-row" novalidate>
      ${dbField('Thêm liên kết (YouTube, Canva, trang web…)', 'db-rl-' + h(l.id), `<input id="db-rl-${h(l.id)}" name="url" type="url" placeholder="https://…" required>`)}
      ${dbField('Tên hiển thị', 'db-rlt-' + h(l.id), `<input id="db-rlt-${h(l.id)}" name="title" maxlength="200" placeholder="Để trống = tự đặt tên">`)}
      <button type="submit" class="btn light icon-only" aria-label="Thêm liên kết" title="Thêm liên kết">${ic('plus', 18)}<span class="sr">Thêm liên kết</span></button>${dbFormError()}
    </form>` : ''}
    ${items ? `<ul class="db-filelist">${items}</ul>` : '<p class="muted">Chưa có tài liệu nào.</p>'}
  </div>`;
}
/* Mã mục tiêu được dùng chung bởi bài học và các bài tập thuộc bài học đó. */
function dbNextObjectiveCode(objectives) {
  const used = new Set((objectives || []).map((o) => dbObjectiveCodeNumber(o.code)).filter((n) => n != null));
  for (let n = 1; n <= 30; n++) {
    if (!used.has(n)) return 'LO' + String(n).padStart(2, '0');
  }
  return '';
}
const dbNextOrder = (list) => list.reduce((m, x) => Math.max(m, x.display_order || 0), 0) + 1;

function dbUnusedDisplayOrder(usedOrders) {
  const min = Math.min(...usedOrders), max = Math.max(...usedOrders);
  if (max < 2147483647) return max + 1;
  if (min > -2147483648) return min - 1;
  for (let candidate = 0; candidate <= usedOrders.length; candidate++) {
    if (!usedOrders.includes(candidate)) return candidate;
  }
  return null;
}

function dbContentOrderScope(scope, kind) {
  if (!dbIsTeacher() || DB.page !== 'content' || !DB.course || !DB.data || !scope) return null;
  const courseId = DB.course.id;
  if (kind === 'topic' && scope.dataset.sortScope === 'topics') {
    return { items: DB.data.topics.filter((topic) => topic.course_id === courseId), update: EducMindDB.updateTopic };
  }
  const topicId = scope.dataset.topicId;
  if (kind === 'lesson' && scope.dataset.sortScope === 'lessons' && topicId
    && DB.data.topics.some((topic) => topic.id === topicId && topic.course_id === courseId)) {
    return {
      items: DB.data.lessons.filter((lesson) => lesson.course_id === courseId && lesson.topic_id === topicId),
      update: EducMindDB.updateLesson,
    };
  }
  return null;
}

function dbContentSortChildren(scope) {
  return [...scope.children].filter((child) => child.hasAttribute('data-sort-item'));
}

/* Tạo một dải thứ tự tạm không giao nhau với các giá trị hiện có; cần cho rollback
   an toàn khi các giá trị thứ tự bị trùng trong lúc đổi chỗ nhiều hàng. */
function dbTemporaryOrders(usedOrders, count) {
  const used = new Set(usedOrders);
  let start = 0;
  while (start <= 2147483647 - count + 1) {
    let available = true;
    for (let i = 0; i < count; i++) {
      if (used.has(start + i)) { start += i + 1; available = false; break; }
    }
    if (available) return Array.from({ length: count }, (_, i) => start + i);
  }
  return null;
}

async function dbPersistContentOrder(scope, kind, orderedIds) {
  const context = dbContentOrderScope(scope, kind);
  if (!context || scope.dataset.sortBusy === '1') return;
  const { items, update } = context;
  const byId = new Map(items.map((item) => [item.id, item]));
  const currentIds = items.slice().sort((a, b) => Number(a.display_order) - Number(b.display_order)).map((item) => item.id);
  if (orderedIds.length !== currentIds.length || new Set(orderedIds).size !== currentIds.length
    || orderedIds.some((id) => !byId.has(id))) {
    throw new Error('Danh sách cần sắp xếp không khớp với dữ liệu hiện tại.');
  }
  const from = currentIds.findIndex((id, index) => id !== orderedIds[index]);
  if (from < 0) return;
  const movedId = currentIds[from];
  const to = orderedIds.indexOf(movedId);
  if (to < 0) throw new Error('Không tìm thấy mục cần di chuyển.');

  // Đổi thứ tự bằng các cập nhật tuần tự để tránh vi phạm unique constraint ở từng bước.
  // Nếu bất kỳ lần ghi nào lỗi, phía dưới khôi phục các thứ tự gốc rồi nạp lại từ máy chủ.
  const originalOrders = new Map();
  const usedOrders = new Set();
  for (const item of items) {
    const order = Number(item.display_order);
    if (item.display_order == null || !Number.isInteger(order) || order < -2147483648 || order > 2147483647) {
      throw new Error('Thứ tự hiện tại không hợp lệ.');
    }
    if (usedOrders.has(order)) throw new Error('Phát hiện giá trị thứ tự bị trùng.');
    usedOrders.add(order);
    originalOrders.set(item.id, order);
  }
  const affected = [movedId];
  if (from < to) for (let i = from + 1; i <= to; i++) affected.push(currentIds[i]);
  else for (let i = from - 1; i >= to; i--) affected.push(currentIds[i]);
  const temporaryOrder = dbUnusedDisplayOrder([...usedOrders]);
  if (temporaryOrder == null) throw new Error('Không tìm được giá trị thứ tự tạm thời chưa sử dụng.');

  scope.dataset.sortBusy = '1';
  scope.setAttribute('aria-busy', 'true');
  scope.querySelectorAll('[data-sort-handle]').forEach((handle) => { handle.disabled = true; });
  try {
    await dbCall(update(movedId, { display_order: temporaryOrder }));
    if (from < to) {
      for (let i = from + 1; i <= to; i++) {
        await dbCall(update(currentIds[i], { display_order: originalOrders.get(currentIds[i - 1]) }));
      }
    } else {
      for (let i = from - 1; i >= to; i--) {
        await dbCall(update(currentIds[i], { display_order: originalOrders.get(currentIds[i + 1]) }));
      }
    }
    await dbCall(update(movedId, { display_order: originalOrders.get(currentIds[to]) }));

    const finalOrders = new Map(currentIds.map((id) => [id, originalOrders.get(id)]));
    orderedIds.forEach((id, index) => finalOrders.set(id, originalOrders.get(currentIds[index])));
    const key = kind === 'topic' ? 'topics' : 'lessons';
    DB.data[key] = DB.data[key].map((item) => finalOrders.has(item.id)
      ? { ...item, display_order: finalOrders.get(item.id) }
      : item).sort((a, b) => Number(a.display_order) - Number(b.display_order));
    if (kind === 'topic') {
      dbContentSortChildren(scope).forEach((topic, index) => {
        const mark = topic.querySelector('.topic-mark');
        if (mark) mark.textContent = String(index + 1).padStart(2, '0');
      });
    }
    toast(kind === 'topic' ? 'Đã cập nhật thứ tự chủ đề.' : 'Đã cập nhật thứ tự bài học.');
  } catch (error) {
    dbLogError(error);
    const rollbackErrors = [];
    const rollbackOrders = dbTemporaryOrders([...originalOrders.values()], affected.length);
    if (rollbackOrders) {
      for (let i = 0; i < affected.length; i++) {
        try {
          await dbCall(update(affected[i], { display_order: rollbackOrders[i] }));
        } catch (rollbackError) {
          dbLogError(rollbackError);
          rollbackErrors.push(`${affected[i]}: ${dbErrText(rollbackError)}`);
        }
      }
      if (!rollbackErrors.length) {
        for (const id of affected) {
          try {
            await dbCall(update(id, { display_order: originalOrders.get(id) }));
          } catch (rollbackError) {
            dbLogError(rollbackError);
            rollbackErrors.push(`${id}: ${dbErrText(rollbackError)}`);
          }
        }
      }
    } else rollbackErrors.push('Không tìm được thứ tự tạm thời để khôi phục.');

    const openTopics = [...document.querySelectorAll('.db-topic-list .topic-folder[open]')]
      .map((topic) => topic.dataset.id);
    let reloadError = '';
    try {
      const reloaded = await dbReload();
      reloadError = !reloaded ? 'Tải lại bị gián đoạn.' : DB.loadError;
      if (reloaded) {
        document.querySelectorAll('.db-topic-list .topic-folder[data-id]').forEach((topic) => {
          if (openTopics.includes(topic.dataset.id)) topic.open = true;
        });
      }
    } catch (refreshError) {
      dbLogError(refreshError);
      reloadError = dbErrText(refreshError);
    }
    toast(rollbackErrors.length
      ? `Không lưu được thứ tự (${dbErrText(error)}). Khôi phục thất bại: ${rollbackErrors.join('; ')}${reloadError ? `. Tải lại cũng thất bại: ${reloadError}` : '. Đã tải lại dữ liệu; hãy kiểm tra thứ tự hiện tại.'}`
      : reloadError
        ? `Không lưu được thứ tự (${dbErrText(error)}). Không xác nhận được trạng thái sau tải lại: ${reloadError}`
        : 'Không lưu được thứ tự. Đã khôi phục thứ tự ban đầu và tải lại dữ liệu từ máy chủ.');
  } finally {
    if (scope.isConnected) {
      scope.querySelectorAll('[data-sort-handle]').forEach((handle) => { handle.disabled = false; });
      delete scope.dataset.sortBusy;
      scope.removeAttribute('aria-busy');
    }
  }
}

function dbRequestContentOrder(scope, kind, orderedIds, source) {
  dbPersistContentOrder(scope, kind, orderedIds).catch((error) => {
    dbLogError(error);
    const context = dbContentOrderScope(scope, kind);
    if (context && scope.isConnected) {
      const nodes = new Map(dbContentSortChildren(scope).map((node) => [node.dataset.id, node]));
      context.items.slice().sort((a, b) => Number(a.display_order) - Number(b.display_order))
        .forEach((item) => {
          const node = nodes.get(item.id);
          if (node) scope.appendChild(node);
        });
    }
    dbShowError(error, source);
  });
}

let dbContentDrag = null;
app.addEventListener('pointerdown', (ev) => {
  const handle = ev.target.closest('[data-sort-handle]');
  if (!handle || handle.disabled || ev.button !== 0 || !dbIsTeacher() || DB.page !== 'content') return;
  const kind = handle.dataset.sortKind;
  const scope = handle.closest('[data-sort-scope]');
  const item = handle.closest('[data-sort-item]');
  if (!scope || !item || item.parentElement !== scope || !dbContentOrderScope(scope, kind) || scope.dataset.sortBusy === '1') return;
  dbContentDrag = {
    pointerId: ev.pointerId, handle, item, scope, kind,
    startX: ev.clientX, startY: ev.clientY, active: false,
    originalItems: dbContentSortChildren(scope),
  };
  handle.setPointerCapture(ev.pointerId);
  ev.preventDefault();
});
app.addEventListener('pointermove', (ev) => {
  const drag = dbContentDrag;
  if (!drag || drag.pointerId !== ev.pointerId) return;
  if (!drag.active && Math.hypot(ev.clientX - drag.startX, ev.clientY - drag.startY) < 6) return;
  drag.active = true;
  drag.item.classList.add('is-sorting');
  ev.preventDefault();
  const underPointer = document.elementFromPoint(ev.clientX, ev.clientY);
  const target = underPointer && underPointer.closest('[data-sort-item]');
  if (!target || target === drag.item || target.parentElement !== drag.scope) return;
  const rect = target.getBoundingClientRect();
  if (ev.clientY < rect.top + rect.height / 2) drag.scope.insertBefore(drag.item, target);
  else drag.scope.insertBefore(drag.item, target.nextSibling);
});
function dbFinishContentDrag(ev, cancelled) {
  const drag = dbContentDrag;
  if (!drag || drag.pointerId !== ev.pointerId) return;
  dbContentDrag = null;
  drag.item.classList.remove('is-sorting');
  if (cancelled) drag.originalItems.forEach((item) => drag.scope.appendChild(item));
  else if (drag.active) {
    const orderedIds = dbContentSortChildren(drag.scope).map((item) => item.dataset.id);
    dbRequestContentOrder(drag.scope, drag.kind, orderedIds, drag.handle);
  }
}
app.addEventListener('pointerup', (ev) => dbFinishContentDrag(ev, false));
app.addEventListener('pointercancel', (ev) => dbFinishContentDrag(ev, true));
app.addEventListener('click', (ev) => {
  if (ev.target.closest('[data-sort-handle]')) ev.preventDefault();
});
app.addEventListener('keydown', (ev) => {
  const handle = ev.target.closest('[data-sort-handle]');
  if (!handle || !['ArrowUp', 'ArrowDown'].includes(ev.key) || !dbIsTeacher()) return;
  const scope = handle.closest('[data-sort-scope]');
  const item = handle.closest('[data-sort-item]');
  if (!scope || !item || item.parentElement !== scope || scope.dataset.sortBusy === '1') return;
  ev.preventDefault();
  const siblings = dbContentSortChildren(scope);
  const index = siblings.indexOf(item), next = index + (ev.key === 'ArrowUp' ? -1 : 1);
  if (next < 0 || next >= siblings.length) return;
  if (next < index) scope.insertBefore(item, siblings[next]);
  else scope.insertBefore(item, siblings[next].nextSibling);
  dbRequestContentOrder(scope, handle.dataset.sortKind, dbContentSortChildren(scope).map((child) => child.dataset.id), handle);
});

DB_ACT.openContentRoot = () => { DB.arg = {}; dbReplaceRouteLocation(); render(); };
DB_ACT.openContentTopic = (el) => { DB.arg = { topicId: el.dataset.id }; dbReplaceRouteLocation(); render(); };
DB_ACT.openContentLesson = (el) => {
  DB.arg = { topicId: el.dataset.topicId, lessonId: el.dataset.id };
  dbReplaceRouteLocation();
  render();
};
DB_ACT.openStudentLesson = (el) => {
  DB.arg = { topicId: el.dataset.topicId, lessonId: el.dataset.id };
  dbReplaceRouteLocation();
  render();
};
DB_ACT.selectContentTab = (el) => {
  DB.arg = { ...DB.arg, tab: el.dataset.tab };
  dbReplaceRouteLocation();
  render();
};

DB_ACT.topicTitleInput = (input) => {
  const error = input.closest('.field')?.querySelector('.db-inline-field-error');
  if (!error) return;
  const duplicate = dbHasDuplicateTitle(DB.data?.topics, input.value, input.dataset.excludeId || '');
  error.textContent = duplicate ? 'Tên chủ đề này đã tồn tại trong lớp đang quản lý. Hãy chọn tên khác.' : '';
  error.hidden = !duplicate;
  if (duplicate) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
};
DB_ACT.lessonTitleInput = (input) => {
  const error = input.closest('.field')?.querySelector('.db-inline-field-error');
  if (!error) return;
  const duplicate = dbHasDuplicateTitle(DB.data?.lessons, input.value, input.dataset.excludeId || '');
  error.textContent = duplicate ? 'Tên bài học này đã tồn tại trong lớp đang quản lý. Hãy chọn tên khác.' : '';
  error.hidden = !duplicate;
  if (duplicate) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
};
DB_ACT.createTopic = (form) => dbRun(form, async (v) => {
  if (!v.title) throw new Error('Nhập tên chủ đề.');
  dbEnsureUniqueTitle(DB.data.topics, v.title, 'chủ đề');
  const course = await dbEnsureCourse();
  await dbCall(EducMindDB.createTopic({ course_id: course.id, title: v.title, display_order: dbNextOrder(DB.data.topics || []) }));
}, 'Đã thêm chủ đề (bản nháp).');
DB_ACT.toggleTopic = (el) => dbRun(el, async () => {
  const t = DB.data.topics.find((x) => x.id === el.dataset.id);
  await dbCall(EducMindDB.updateTopic(t.id, { status: t.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED' }));
  toast(t.status === 'PUBLISHED' ? 'Đã gỡ xuất bản chủ đề.' : 'Đã xuất bản chủ đề.');
});
DB_ACT.editTopic = (el) => {
  const t = DB.data.topics.find((x) => x.id === el.dataset.id);
  dbOpenDialog({
    title: 'Sửa chủ đề', okLabel: 'Lưu thay đổi',
    body: dbField('Tên chủ đề', 'db-et-title', `<input id="db-et-title" name="title" maxlength="200" value="${h(t.title)}" data-input="topicTitleInput" data-exclude-id="${h(t.id)}" aria-describedby="db-et-title-error" required><div id="db-et-title-error" class="db-inline-field-error" role="status" aria-live="polite" hidden></div>`)
      + dbField('Mô tả', 'db-et-desc', `<textarea id="db-et-desc" name="description" rows="3" maxlength="1000">${h(t.description)}</textarea>`),
    onOk: async (v) => {
      if (!v.title) throw new Error('Nhập tên chủ đề.');
      dbEnsureUniqueTitle(DB.data.topics, v.title, 'chủ đề', t.id);
      await dbCall(EducMindDB.updateTopic(t.id, { title: v.title, description: v.description || '' }));
      toast('Đã lưu chủ đề.');
    },
  });
};
DB_ACT.deleteTopic = (el) => {
  const t = DB.data.topics.find((x) => x.id === el.dataset.id);
  const lessonIds = new Set(DB.data.lessons.filter((l) => l.topic_id === t.id).map((l) => l.id));
  const resources = (DB.data.resources || []).filter((r) => lessonIds.has(r.lesson_id));
  dbConfirm('Xóa vĩnh viễn chủ đề?', `Chủ đề “${h(t.title)}” cùng các bài học và tài liệu bên trong sẽ bị xóa vĩnh viễn. Thao tác này không thể hoàn tác.`, 'Xóa chủ đề vĩnh viễn', async () => {
    await dbRemoveSharedResourceFiles(DB.classId, resources);
    const deleted = await dbCall(EducMindDB.deleteTopic(t.id));
    if (!deleted.length) throw new Error('Không tìm thấy chủ đề cần xóa.');
    await dbRemoveResourceFiles(resources);
    if (DB.arg.topicId === t.id) {
      DB.arg = {};
      dbReplaceRouteLocation();
    }
    toast('Đã xóa vĩnh viễn chủ đề.');
  }, true);
};
DB_ACT.createLesson = (form) => dbRun(form, async (v) => {
  if (!v.title) throw new Error('Nhập tên bài học.');
  dbEnsureUniqueTitle(DB.data.lessons, v.title, 'bài học');
  const course = await dbEnsureCourse(), topicId = form.dataset.topic;
  await dbCall(EducMindDB.createLesson({ course_id: course.id, topic_id: topicId, title: v.title, display_order: dbNextOrder(DB.data.lessons.filter((l) => l.topic_id === topicId)) }));
}, 'Đã thêm bài học (bản nháp).');
DB_ACT.toggleLesson = (el) => dbRun(el, async () => {
  const l = DB.data.lessons.find((x) => x.id === el.dataset.id);
  const topic = DB.data.topics.find((t) => t.id === l.topic_id);
  await dbCall(EducMindDB.updateLesson(l.id, { status: l.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED' }));
  toast(l.status === 'PUBLISHED' ? 'Đã gỡ xuất bản bài học.' : topic && topic.status !== 'PUBLISHED' ? 'Đã xuất bản bài học. Học sinh sẽ thấy bài khi chủ đề cũng được xuất bản.' : 'Đã xuất bản bài học.');
});
DB_ACT.editLesson = (el) => {
  const l = DB.data.lessons.find((x) => x.id === el.dataset.id);
  dbOpenDialog({
    title: 'Sửa bài học', okLabel: 'Lưu thay đổi',
    body: dbField('Tên bài học', 'db-el-title', `<input id="db-el-title" name="title" maxlength="200" value="${h(l.title)}" data-input="lessonTitleInput" data-exclude-id="${h(l.id)}" aria-describedby="db-el-title-error" required><div id="db-el-title-error" class="db-inline-field-error" role="status" aria-live="polite" hidden></div>`)
      + dbField('Mô tả', 'db-el-desc', `<textarea id="db-el-desc" name="description" rows="3" maxlength="2000">${h(l.description)}</textarea>`)
      + dbField('Chủ đề', 'db-el-topic', `<select id="db-el-topic" name="topic_id">${DB.data.topics.map((t) => `<option value="${h(t.id)}" ${t.id === l.topic_id ? 'selected' : ''}>${h(t.title)}</option>`).join('')}</select>`),
    onOk: async (v) => {
      if (!v.title) throw new Error('Nhập tên bài học.');
      dbEnsureUniqueTitle(DB.data.lessons, v.title, 'bài học', l.id);
      await dbCall(EducMindDB.updateLesson(l.id, { title: v.title, description: v.description || '', topic_id: v.topic_id }));
      toast('Đã lưu bài học.');
    },
  });
};
DB_ACT.deleteLesson = (el) => {
  const l = DB.data.lessons.find((x) => x.id === el.dataset.id);
  const resources = (DB.data.resources || []).filter((r) => r.lesson_id === l.id);
  dbConfirm('Xóa vĩnh viễn bài học?', `Bài học “${h(l.title)}” và tài liệu đính kèm sẽ bị xóa vĩnh viễn. Thao tác này không thể hoàn tác.`, 'Xóa bài học vĩnh viễn', async () => {
    await dbRemoveSharedResourceFiles(DB.classId, resources);
    const deleted = await dbCall(EducMindDB.deleteLesson(l.id));
    if (!deleted.length) throw new Error('Không tìm thấy bài học cần xóa.');
    await dbRemoveResourceFiles(resources);
    if (DB.arg.lessonId === l.id) {
      DB.arg = { topicId: l.topic_id };
      dbReplaceRouteLocation();
    }
    toast('Đã xóa vĩnh viễn bài học.');
  }, true);
};
function dbReadObjective(v) {
  const code = dbNormalizeObjectiveCode(v.code);
  if (!v.description) throw new Error('Nhập nội dung mục tiêu.');
  return { code, description: v.description };
}
DB_ACT.createObjective = (form) => dbRun(form, async (v) => {
  const lessonId = form.dataset.lesson;
  const existing = (DB.data.objectives || []).filter((x) => x.lesson_id === lessonId);
  if (existing.length >= 30) throw new Error('Mỗi bài học chỉ hỗ trợ tối đa 30 mã mục tiêu (LO01–LO30).');
  const o = dbReadObjective(v);
  if (existing.some((x) => dbObjectiveCodeNumber(x.code) === dbObjectiveCodeNumber(o.code))) throw new Error('Mã ' + o.code + ' đã có trong bài học này.');
  await dbCall(EducMindDB.createObjective({ lesson_id: lessonId, ...o }));
}, 'Đã thêm mục tiêu.');
DB_ACT.importObjectives = (el) => {
  const lesson = DB.data.lessons.find((x) => x.id === el.dataset.lesson);
  if (!lesson) throw new Error('Không tìm thấy bài học cần nhập mục tiêu.');
  const existing = DB.data.objectives.filter((x) => x.lesson_id === lesson.id);
  dbOpenDialog({
    title: 'Nhập nhanh mục tiêu từ giáo án',
    wide: true,
    okLabel: 'Nhập mục tiêu',
    body: dbField('Dán nội dung giáo án', 'db-import-objectives-text',
      `<textarea id="db-import-objectives-text" name="text" rows="10" maxlength="20000" placeholder="I. MỤC TIÊU&#10;- Trình bày được ...&#10;- Phân biệt được ..." required></textarea>`,
      'Mỗi dòng bắt đầu bằng dấu “-” sẽ được nhập thành một mục tiêu. Các dòng khác sẽ bị bỏ qua.'),
    onOk: async (v) => {
      const descriptions = String(v.text || '').split(/\r?\n/)
        .map((line) => /^\s*-\s+(.+?)\s*$/.exec(line))
        .filter(Boolean)
        .map((match) => match[1].trim());
      if (!descriptions.length) throw new Error('Không tìm thấy mục tiêu nào. Hãy đảm bảo mỗi mục tiêu nằm trên dòng bắt đầu bằng dấu “-”.');
      const tooLong = descriptions.findIndex((description) => description.length > 500);
      if (tooLong !== -1) throw new Error('Mục tiêu thứ ' + (tooLong + 1) + ' vượt quá giới hạn 500 ký tự.');
      if (existing.length + descriptions.length > 30) throw new Error('Mỗi bài học chỉ hỗ trợ tối đa 30 mã mục tiêu (LO01–LO30).');
      const known = existing.slice();
      const rows = descriptions.map((description) => {
        const code = dbNextObjectiveCode(known);
        if (!code) throw new Error('Mỗi bài học chỉ hỗ trợ tối đa 30 mã mục tiêu (LO01–LO30).');
        known.push({ code });
        return { lesson_id: lesson.id, code, description };
      });
      await dbCall(EducMindDB.createObjectives(rows));
      toast('Đã nhập ' + rows.length + ' mục tiêu.');
    },
  });
};
DB_ACT.editObjective = async (el) => {
  const o = DB.data.objectives.find((x) => x.id === el.dataset.id);
  let evidenceLocked = false;
  try {
    const evidence = await dbCall(EducMindDB.listEvidence([o.id]));
    evidenceLocked = evidence.length > 0;
  } catch (_) {
    evidenceLocked = false;
  }
  dbOpenDialog({
    title: 'Sửa mục tiêu', okLabel: 'Lưu thay đổi',
    body: dbField('Mã', 'db-eo-code', `<input id="db-eo-code" name="code" maxlength="4" value="${h(dbFormatObjectiveCode(o.code))}" class="db-input-code" autocapitalize="characters" onblur="dbNormalizeObjectiveCodeInput(this)" required ${evidenceLocked ? 'disabled' : ''}>`, evidenceLocked ? 'Mã mục tiêu đã khóa vì đã có bằng chứng học tập. Có thể sửa mô tả.' : '')
      + dbField('Nội dung mục tiêu', 'db-eo-desc', `<textarea id="db-eo-desc" name="description" rows="3" maxlength="500" required>${h(o.description)}</textarea>`),
    onOk: async (v) => {
      if (!v.description) throw new Error('Nhập nội dung mục tiêu.');
      const x = evidenceLocked ? { code: o.code, description: v.description } : dbReadObjective(v);
      if ((DB.data.objectives || []).some((y) => y.lesson_id === o.lesson_id && y.id !== o.id
        && dbObjectiveCodeNumber(y.code) === dbObjectiveCodeNumber(x.code))) throw new Error('Mã ' + dbFormatObjectiveCode(x.code) + ' đã có trong bài học này.');
      await dbCall(EducMindDB.updateObjective(o.id, x));
      toast('Đã lưu mục tiêu.');
    },
  });
};
DB_ACT.deleteObjective = (el) => {
  const o = DB.data.objectives.find((x) => x.id === el.dataset.id);
  dbConfirm('Xóa vĩnh viễn mục tiêu?', `“${dbObjLabel(o)}” cùng các liên kết bài tập/câu hỏi và bằng chứng học tập của mục tiêu sẽ bị xóa vĩnh viễn.`, 'Xóa mục tiêu vĩnh viễn', async () => {
    const r = await dbCall(EducMindDB.deleteObjective(o.id));
    if (!r.length) throw new Error('Không xóa được mục tiêu này.');
    toast('Đã xóa vĩnh viễn mục tiêu và dữ liệu liên quan.');
  }, true);
};

/* ===== Tài liệu ===== */
DB_ACT.uploadResource = (form) => dbRun(form, async () => {
  const input = form.querySelector('input[type="file"]');
  const file = input && input.files[0];
  if (!file) throw new Error('Chọn tệp tài liệu trước khi tải lên.');
  if (file.size > 50 * 1048576) throw new Error('Tệp tài liệu tối đa 50 MB.');
  const course = await dbEnsureCourse();
  const safe = dbSafeFileName(file.name);
  const path = DB.classId + '/' + Date.now() + '-' + safe;
  /* Thẻ tiến trình: hết byte → chuyển sang giai đoạn máy chủ lưu, ẩn khi xong/lỗi. */
  dbUploadShow(file.name);
  try {
    await dbCall(EducMindDB.uploadResourceFile(path, file, file.type || 'application/octet-stream', dbUploadProgress));
    dbUploadSaving();
    let resourceCreated = false;
    try {
      const created = await dbCall(EducMindDB.createResource({ course_id: course.id, lesson_id: form.dataset.lesson, file_name: String(file.name).slice(0, 200), storage_path: path, file_size_bytes: file.size, mime_type: file.type || 'application/octet-stream', uploaded_by: sess.userId }));
      resourceCreated = true;
      if (dbResourceIndexSupported(file.name,file.type)) {
        try {
          await dbCall(EducMindDB.queueBuddyResourceIngestion(created.id));
        } catch (queueError) {
          throw new Error(`Tệp đã tải lên và vẫn được giữ trong kho, nhưng chưa đưa được vào hàng xử lý nền Buddy: ${queueError.message}`);
        }
        dbRememberBuddyResourceFile(created.id,file);
      }
      await dbSyncSharedResourceFiles(DB.classId, { itemType: 'RESOURCE', itemId: created.id });
    } catch (e) {
      if (!resourceCreated) {
        try { await EducMindDB.removeResourceFile(path); } catch (_) {}
      }
      throw e;
    }
  } finally {
    dbUploadHide();
  }
}, 'Đã tải tài liệu lên.');
DB_ACT.indexResource = (el) => {
  const resource = (DB.data?.resources || []).find(item => item.id === el.dataset.id);
  if (!resource || resource.kind !== 'FILE' || !dbResourceIndexSupported(resource.file_name,resource.mime_type))
    return dbShowError(new Error('Tệp này chưa được hỗ trợ để lập chỉ mục Buddy.'),el);
  return dbRun(el,async () => {
    try {
      await dbCall(EducMindDB.queueBuddyResourceIngestion(resource.id));
    } catch (queueError) {
      throw new Error(`Tài liệu vẫn được giữ nguyên nhưng chưa thể đưa vào hàng xử lý nền Buddy: ${queueError.message}`);
    }
  },'Đã đưa tài liệu vào hàng xử lý nền cho Buddy.');
};
DB_ACT.deleteResource = (el) => {
  const r = (DB.data.resources || []).find((x) => x.id === el.dataset.id);
  if (!r) return;
  dbConfirm('Xóa vĩnh viễn tài liệu?', `${r.kind === 'LINK' ? 'Liên kết' : 'Tệp'} “${h(r.file_name)}” sẽ bị xóa vĩnh viễn và không thể khôi phục.`, 'Xóa tài liệu vĩnh viễn', async () => {
    await dbRemoveSharedResourceFiles(DB.classId, [r]);
    const deleted = await dbCall(EducMindDB.deleteResource(r.id));
    if (!deleted.length) throw new Error('Không tìm thấy tài liệu cần xóa.');
    await dbRemoveResourceFiles([r]);
    toast('Đã xóa vĩnh viễn tài liệu.');
  }, true);
};
async function dbRemoveResourceFiles(resources, rowsAlreadyDeleted = true) {
  const failures = [];
  for (const resource of resources) {
    if (!resource.storage_path) continue;
    try {
      await dbCall(EducMindDB.removeResourceFile(resource.storage_path));
    } catch (e) {
      dbLogError(e);
      failures.push(`${resource.file_name}: ${dbErrText(e)}`);
    }
  }
  if (failures.length) {
    const state = rowsAlreadyDeleted
      ? 'Dữ liệu đã bị xóa khỏi cơ sở dữ liệu nhưng một số tệp vẫn còn trong kho lưu trữ.'
      : 'Lớp và dữ liệu cơ sở dữ liệu chưa bị xóa, nhưng một số tệp trong kho lưu trữ đã bị xóa.';
    throw new Error(`${state} ${failures.length} lỗi: ${failures[0]}`);
  }
}
DB_ACT.downloadResource = async (el) => {
  const { data, error } = await EducMindDB.resourceFileUrl(el.dataset.path, el.dataset.name);
  if (error) return toast('Không tạo được liên kết tải xuống: ' + dbErrText(error));
  window.open(data.signedUrl, '_blank');
};
DB_ACT.downloadSubmission = async (el) => {
  const { data, error } = await EducMindDB.submissionFileUrl(el.dataset.path, el.dataset.name);
  if (error) return toast('Không tạo được liên kết tải xuống: ' + dbErrText(error));
  window.open(data.signedUrl, '_blank');
};

/* ===== Xem trước & liên kết tài liệu ===== */
DB_ACT.openResourceLink = (el) => { window.open(String(el.dataset.url || ''), '_blank', 'noopener'); };
DB_ACT.previewResource = async (el) => {
  const d = el.dataset;
  if (d.kind === 'LINK') {
    const yt = dbYoutubeId(d.url);
    const open = dbBtn('Mở liên kết', 'openResourceLink', { url: d.url }, '');
    dbOpenDialog({
      title: d.name, wide: true,
      body: yt
        ? `<div class="db-preview"><iframe class="db-preview-frame db-preview-video" src="https://www.youtube.com/embed/${h(yt)}?enablejsapi=1&amp;origin=${encodeURIComponent(window.location.origin)}" title="${h(d.name)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe><div class="row">${open}</div></div>`
        : `<div class="db-preview"><div class="db-link-card">${ic('overview', 18)}<div><b>${h(d.name)}</b><div class="muted">${h(d.url)}</div></div></div><div class="row">${dbInfo('Trang này không cho phép nhúng trực tiếp — bấm “Mở liên kết” để mở trong thẻ mới.', 'Trợ giúp mở liên kết')}${open}</div></div>`,
    });
    return;
  }
  const { data, error } = await EducMindDB.resourceFileUrl(d.path);
  if (error || !data) return toast('Không tạo được liên kết xem tệp: ' + (error ? dbErrText(error) : 'Máy chủ không trả về liên kết.'));
  const kind = dbFileKind(d.name, d.mime);
  const officePreview = kind === 'office' && dbOfficePreviewSupported(d.name);
  dbOpenDialog({
    title:d.name,wide:true,body:dbPreviewBody(kind,data.signedUrl,d.name,'downloadResource',d.path),
    footerActions:officePreview ? dbBtn('Tải xuống','downloadResource',{path:d.path,name:d.name},'light mini') : '',
  });
  if (kind === 'code') dbPreviewFillCode(data.signedUrl);
  if (kind === 'office' && dbOfficePreviewSupported(d.name)) dbPreviewFillOffice(data.signedUrl,d.name);
};
DB_ACT.previewSubmission = async (el) => {
  const d = el.dataset;
  const { data, error } = await EducMindDB.submissionFileUrl(d.path);
  if (error || !data) return toast('Không tạo được liên kết xem tệp: ' + (error ? dbErrText(error) : 'Máy chủ không trả về liên kết.'));
  const kind = dbFileKind(d.name, '');
  const officePreview = kind === 'office' && dbOfficePreviewSupported(d.name);
  dbOpenDialog({
    title:d.name,wide:true,body:dbPreviewBody(kind,data.signedUrl,d.name,'downloadSubmission',d.path),
    footerActions:officePreview ? dbBtn('Tải xuống','downloadSubmission',{path:d.path,name:d.name},'light mini') : '',
  });
  if (kind === 'code') dbPreviewFillCode(data.signedUrl);
  if (kind === 'office' && dbOfficePreviewSupported(d.name)) dbPreviewFillOffice(data.signedUrl,d.name);
};
DB_ACT.addResourceLink = (form) => dbRun(form, async (v) => {
  const raw = String(v.url || '').trim();
  let u;
  try { u = new URL(raw); } catch (_) { throw new Error('Liên kết không hợp lệ. Hãy dán địa chỉ bắt đầu bằng http:// hoặc https://.'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Chỉ chấp nhận liên kết http:// hoặc https://.');
  const yt = dbYoutubeId(raw);
  const title = String(v.title || '').trim() || (yt ? 'Video YouTube' : u.hostname.replace(/^www\./, ''));
  const course = await dbEnsureCourse();
  await dbCall(EducMindDB.createResource({
    course_id: course.id, lesson_id: form.dataset.lesson, kind: 'LINK', url: raw,
    file_name: title.slice(0, 200), storage_path: null, file_size_bytes: null,
    mime_type: yt ? 'text/x-youtube' : 'text/x-link', uploaded_by: sess.userId,
  }));
}, 'Đã thêm liên kết.');

/* ===== Học sinh: Bài học ===== */
function dbStudentLessonCrumbMarkup(topicId, topicTitle, lessonTitle) {
  return `<button type="button" data-act="openContentRoot">Thư mục nội dung</button><span aria-hidden="true">›</span><button type="button" data-act="openContentTopic" data-id="${h(topicId)}">${h(topicTitle)}</button><span aria-hidden="true">›</span><b>${h(lessonTitle)}</b>`;
}
function dbStudentLessonFilterMenu(hasUnlockFilter) {
  const option = (filter, value, label, selected = false) => `<button type="button" class="db-question-filter-option${selected ? ' selected' : ''}" role="menuitemradio" aria-checked="${selected}" data-act="studentLessonFilterOption" data-filter="${filter}" data-value="${value}">${h(label)}<span aria-hidden="true">${selected ? '✓' : ''}</span></button>`;
  return `<div class="db-question-filter-menu-wrap db-student-lesson-filter-menu-wrap">
    <button type="button" class="btn light icon-only db-question-filter-trigger" data-act="questionFilterMenu" data-menu="db-student-lesson-filter-menu" aria-label="Bộ lọc và sắp xếp bài học" title="Bộ lọc và sắp xếp bài học" aria-haspopup="menu" aria-expanded="false" aria-controls="db-student-lesson-filter-menu">
      <span class="db-question-filter-lines" aria-hidden="true"><i></i><i></i><i></i></span>
    </button>
    <div id="db-student-lesson-filter-menu" class="db-question-filter-menu" role="menu" aria-label="Bộ lọc và sắp xếp bài học" hidden>
      ${hasUnlockFilter ? `<div class="db-question-filter-section" role="group" aria-label="Trạng thái mở khóa">
        <b>Trạng thái mở khóa</b>
        ${option('unlock', 'all', 'Tất cả bài học', true)}
        ${option('unlock', 'unlocked', 'Có thể học')}
        ${option('unlock', 'locked', 'Đang khóa')}
      </div>` : ''}
      <div class="db-question-filter-section" role="group" aria-label="Mục tiêu học tập">
        <b>Mục tiêu học tập</b>
        ${option('objectives', 'all', 'Mọi bài học', true)}
        ${option('objectives', 'has-objectives', 'Có mục tiêu')}
        ${option('objectives', 'no-objectives', 'Chưa có mục tiêu')}
      </div>
      <div class="db-question-filter-section" role="group" aria-label="Sắp xếp bài học">
        <b>Sắp xếp bài học</b>
        ${option('sort', 'original', 'Thứ tự hiện tại', true)}
        ${option('sort', 'title-asc', 'Tên bài A–Z')}
        ${option('sort', 'title-desc', 'Tên bài Z–A')}
      </div>
    </div>
  </div>`;
}
function dbStudentLessonFilterSyncMenu() {
  const list = document.getElementById('db-student-topic-list');
  const wrap = document.querySelector('.db-student-lesson-filter-menu-wrap');
  if (!list || !wrap) return;
  const selected = {
    unlock: list.dataset.unlockFilter || 'all',
    objectives: list.dataset.objectivesFilter || 'all',
    sort: list.dataset.sort || 'original',
  };
  wrap.querySelectorAll('.db-question-filter-option[data-act="studentLessonFilterOption"]').forEach((option) => {
    const active = selected[option.dataset.filter] === option.dataset.value;
    option.classList.toggle('selected', active);
    option.setAttribute('aria-checked', String(active));
    option.lastElementChild.textContent = active ? '✓' : '';
  });
  wrap.querySelector('.db-question-filter-trigger')?.classList.toggle(
    'has-active-filters',
    selected.unlock !== 'all' || selected.objectives !== 'all' || selected.sort !== 'original',
  );
}
DB_ACT.studentLessonFilterOption = (el) => {
  const list = document.getElementById('db-student-topic-list');
  if (!list) return;
  const filterKeys = { unlock: 'unlockFilter', objectives: 'objectivesFilter', sort: 'sort' };
  const key = filterKeys[el.dataset.filter];
  if (!key) return;
  list.dataset[key] = el.dataset.value;
  dbStudentLessonFilterSyncMenu();
  DB_ACT.filterStudentLessons();
  const wrap = el.closest('.db-student-lesson-filter-menu-wrap');
  const menu = wrap?.querySelector('.db-question-filter-menu');
  const trigger = wrap?.querySelector('.db-question-filter-trigger');
  if (menu) menu.hidden = true;
  trigger?.setAttribute('aria-expanded', 'false');
};
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const wrap = document.querySelector('.db-student-lesson-filter-menu-wrap');
  const menu = wrap?.querySelector('.db-question-filter-menu');
  const trigger = wrap?.querySelector('.db-question-filter-trigger');
  if (!menu || menu.hidden || !trigger) return;
  menu.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
  trigger.focus();
});

DB_PAGES.lessons = {
  title: 'Bài học',
  sub: 'Các bài học giáo viên đã xuất bản, kèm mức nắm vững của em ở từng mục tiêu.',
  async load() {
    const content = await dbLoadContent();
    // Kết quả nắm vững hiển thị theo objective_id; trạng thái mở khóa được nạp riêng
    // để chỉ học sinh áp dụng quy tắc tuần tự của lớp.
    const [mastery, lessonUnlockStates] = await Promise.all([
      dbCallIn(EducMindDB.listMastery, content.objectives.map((o) => o.id)),
      dbLoadStudentLessonUnlockStates(),
    ]);
    const course = DB.course || {};
    return {
      ...content,
      mastery: Object.fromEntries(mastery.map((row) => [row.objective_id, row])),
      lessonUnlockStates,
      seq: !!course.sequential_unlock,
      settingsSchemaMissing: !!course.schemaMissing,
    };
  },
  view(d) {
    const topics = d.topics.filter((t) => t.status === 'PUBLISHED');
    const lessonsBy = dbGroup(d.lessons, 'topic_id'), objBy = dbGroup(d.objectives, 'lesson_id');
    const publishedLessons = topics.flatMap((topic) => (lessonsBy[topic.id] || []).filter((lesson) => lesson.status === 'PUBLISHED'));
    const objectiveCount = publishedLessons.reduce((count, lesson) => count + (objBy[lesson.id] || []).length, 0);
    if (!topics.length) return `<section class="panel" aria-labelledby="db-h-student-topic">
      <div class="row between db-folder-heading"><div><h2 id="db-h-student-topic">Chủ đề học tập</h2><p class="lead">0 chủ đề · 0 bài học · 0 mục tiêu</p></div></div>
      ${dbEmpty('Giáo viên chưa xuất bản bài học nào cho lớp này.')}
    </section>`;
    const resBy = dbGroup(d.resources || [], 'lesson_id');
    const selectedLesson = d.lessons.find((lesson) => lesson.id === DB.arg.lessonId && lesson.status === 'PUBLISHED');
    const selectedTopic = selectedLesson && topics.find((topic) => topic.id === selectedLesson.topic_id);
    if (selectedLesson && selectedTopic) {
      const objectives = objBy[selectedLesson.id] || [];
      const unlockState = d.lessonUnlockStates[selectedLesson.id];
      const locked = d.seq && !(unlockState && unlockState.unlocked);
      const blockingAssignment = unlockState?.blocking_assignment_title
        ? `Bài tập “${h(unlockState.blocking_assignment_title)}”`
        : 'Bài tập ở bài học trước';
      const lockMessage = unlockState?.block_reason === 'WAITING_GRADING'
        ? `${blockingAssignment} đang chờ giáo viên chấm.`
        : unlockState?.block_reason === 'BELOW_THRESHOLD'
          ? `${blockingAssignment} chưa đạt ngưỡng nắm vững ${Math.round(Number(unlockState.threshold) * 100)}%.`
          : unlockState?.block_reason === 'WAITING_SUBMISSION'
            ? `Cần nộp ${blockingAssignment.toLocaleLowerCase('vi')} trước khi mở bài này.`
            : 'Các bài tập đã giao ở bài học trước cần được chấm và đạt ngưỡng riêng.';
      const content = locked
        ? `<div class="db-lock-note">${ic('lock', 16)} Bài học đang khóa — ${lockMessage}</div>`
        : `<section class="panel">
            <div class="row between"><h3>Mục tiêu cần đạt</h3><span class="pill plain">${objectives.length} mục tiêu</span></div>
            ${objectives.length
              ? `<ul class="db-objectives">${objectives.map((o) => `<li><span class="db-obj-code">${h(dbFormatObjectiveCode(o.code))}</span><span class="db-obj-text">${h(o.description)}</span><span>${dbMasteryPill(d.mastery[o.id] ? d.mastery[o.id].mastery_score : null)}</span></li>`).join('')}</ul>`
              : `<p class="muted">Chưa có mục tiêu cho bài học này.</p>`}
          </section>
          ${dbLessonResources(selectedLesson, resBy[selectedLesson.id] || [])}`;
      return `<div class="folder-wrap">
        <nav class="folder-crumb student-lesson-crumb" aria-label="Đường dẫn">${dbStudentLessonCrumbMarkup(selectedTopic.id, selectedTopic.title, selectedLesson.title)}</nav>
        <section class="panel lesson-workspace">
          <div class="lesson-workspace-head"><h2>${h(selectedLesson.title)}</h2></div>
          <div class="lesson-workspace-body">${content}</div>
        </section>
      </div>`;
    }
    const topicRows = topics.map((t, i) => {
      const lessons = (lessonsBy[t.id] || []).filter((l) => l.status === 'PUBLISHED');
      const isTargetTopic = DB.arg.topicId === t.id || lessons.some((l) => l.id === DB.arg.lessonId);
      const topicSearch = dbSearchKey([t.title, t.description || ''].join(' '));
      const topicObjectiveCount = lessons.reduce((count, lesson) => count + (objBy[lesson.id] || []).length, 0);
      return `<details class="topic-folder" data-student-topic data-search="${h(topicSearch)}"${isTargetTopic ? ' open' : ''}>
        <summary><span class="topic-mark">${String(i + 1).padStart(2, '0')}</span><span class="topic-title">${h(t.title)}<small class="muted">${topicObjectiveCount} mục tiêu</small></span>
          <span class="topic-actions"><span class="pill plain">${lessons.length} bài học</span></span>
        </summary>
        <div class="topic-lessons">${t.description ? `<p class="muted">${h(t.description)}</p>` : ''}
          ${lessons.map((l, lessonIndex) => {
            const objectives = objBy[l.id] || [];
            const lessonSearch = dbSearchKey([l.title, l.description || '', ...objectives.flatMap((o) => [o.code, o.description])].join(' '));
            const locked = d.seq && !(d.lessonUnlockStates[l.id] && d.lessonUnlockStates[l.id].unlocked);
            return `<details class="scope-lesson" id="db-lesson-${h(l.id)}" data-student-lesson data-search="${h(lessonSearch)}" data-title="${h(dbSearchKey(l.title))}" data-order="${lessonIndex}" data-unlocked="${!locked}" data-objective-count="${objectives.length}">
              <summary class="student-lesson-summary" data-act="openStudentLesson" data-id="${h(l.id)}" data-topic-id="${h(t.id)}">
                <span class="student-lesson-copy"><b>${h(l.title)}</b><small>${objectives.length} mục tiêu cần đạt</small></span>
                ${locked ? dbPill('Đang khóa', 'need') : ''}${ic(locked ? 'lock' : 'arrow', 16)}
              </summary>
            </details>`;
          }).join('') || `<div class="folder-empty">Chủ đề chưa có bài học được xuất bản.</div>`}
        </div>
      </details>`;
    }).join('');
    const search = `<div class="db-filter-bar db-student-lesson-searchbar" role="search" aria-label="Tìm kiếm bài học">
        <label class="sr" for="db-student-lesson-search">Tìm chủ đề, bài học hoặc mục tiêu</label>
        <input id="db-student-lesson-search" type="search" data-input="filterStudentLessons" placeholder="Tìm chủ đề, bài học hoặc mục tiêu">
        ${dbStudentLessonFilterMenu(d.seq)}
      </div>
      <span class="sr" id="db-student-lesson-filter-count" role="status"></span>`;
    return (d.settingsSchemaMissing ? `<div class="notice" role="status"><div>Đang dùng ngưỡng mặc định. Giáo viên cần áp dụng các migration cài đặt học tập mới nhất, gồm <code>20261207100000_unlock_lessons_from_assignment_results.sql</code>.</div></div>` : '')
      + `<section class="panel" aria-labelledby="db-h-student-topic">
        <div class="row between db-folder-heading db-student-lesson-heading"><div><h2 id="db-h-student-topic">Chủ đề học tập</h2><p class="lead">${topics.length} chủ đề · ${publishedLessons.length} bài học · ${objectiveCount} mục tiêu</p></div>
          ${search}
        </div>
        <div class="db-topic-list" id="db-student-topic-list" data-unlock-filter="all" data-objectives-filter="all" data-sort="original" aria-label="Danh sách chủ đề">${topicRows}</div>
        <div class="folder-empty db-content-filter-empty" id="db-student-lesson-filter-empty" hidden>Không tìm thấy chủ đề, bài học hoặc mục tiêu phù hợp.</div>
      </section>`;
  },
};
DB_ACT.filterStudentLessons = () => {
  const input = document.getElementById('db-student-lesson-search');
  const list = document.getElementById('db-student-topic-list');
  if (!input || !list) return;
  const query = dbSearchKey(input.value).trim();
  const unlockFilter = list.dataset.unlockFilter || 'all';
  const objectivesFilter = list.dataset.objectivesFilter || 'all';
  const sort = list.dataset.sort || 'original';
  const hasLessonFilter = unlockFilter !== 'all' || objectivesFilter !== 'all';
  const topics = [...list.querySelectorAll('.topic-folder')];
  let visibleTopics = 0, visibleLessons = 0;
  topics.forEach((topic) => {
    const lessons = [...topic.querySelectorAll('[data-student-lesson]')];
    const lessonContainer = topic.querySelector('.topic-lessons');
    const orderedLessons = [...lessons].sort((a, b) => {
      if (sort === 'title-asc') return a.dataset.title.localeCompare(b.dataset.title, 'vi', { numeric: true, sensitivity: 'base' });
      if (sort === 'title-desc') return b.dataset.title.localeCompare(a.dataset.title, 'vi', { numeric: true, sensitivity: 'base' });
      return Number(a.dataset.order) - Number(b.dataset.order);
    });
    orderedLessons.forEach((lesson) => lessonContainer?.append(lesson));
    const visibilityActive = !!query || hasLessonFilter;
    if (visibilityActive && topic.dataset.searchOpen == null) topic.dataset.searchOpen = String(topic.open);
    const topicMatches = !query || topic.dataset.search.includes(query);
    let lessonMatches = false;
    lessons.forEach((lesson) => {
      if (visibilityActive && lesson.dataset.searchOpen == null) lesson.dataset.searchOpen = String(lesson.open);
      const matchesText = !query || topicMatches || lesson.dataset.search.includes(query);
      const matchesUnlock = unlockFilter === 'all' || lesson.dataset.unlocked === String(unlockFilter === 'unlocked');
      const hasObjectives = Number(lesson.dataset.objectiveCount) > 0;
      const matchesObjectives = objectivesFilter === 'all'
        || objectivesFilter === 'has-objectives' && hasObjectives
        || objectivesFilter === 'no-objectives' && !hasObjectives;
      const matches = matchesText && matchesUnlock && matchesObjectives;
      lesson.hidden = !matches;
      if (matches) {
        lessonMatches = true;
        if (hasLessonFilter || query && !topicMatches) lesson.open = true;
      }
      if (!lesson.hidden) visibleLessons++;
    });
    topic.hidden = hasLessonFilter
      ? !lessonMatches
      : !!query && !topicMatches && !lessonMatches;
    if (visibilityActive && !topic.hidden) topic.open = true;
    if (!visibilityActive) {
      if (topic.dataset.searchOpen != null) {
        topic.open = topic.dataset.searchOpen === 'true';
        delete topic.dataset.searchOpen;
      }
      lessons.forEach((lesson) => {
        if (lesson.dataset.searchOpen == null) return;
        lesson.open = lesson.dataset.searchOpen === 'true';
        delete lesson.dataset.searchOpen;
      });
    }
    if (!topic.hidden) visibleTopics++;
  });
  const count = document.getElementById('db-student-lesson-filter-count');
  if (count) count.textContent = `Đang hiển thị ${visibleTopics}/${topics.length} chủ đề · ${visibleLessons} bài học`;
  const empty = document.getElementById('db-student-lesson-filter-empty');
  if (empty) empty.hidden = visibleTopics > 0;
};
