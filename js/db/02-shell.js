/* EducMind · js/db/02-shell.js
   Khung giao diện của chế độ dữ liệu thật: thanh trên, thanh điều hướng, ô chọn lớp, thông báo và hộp thoại tài khoản.
   Lưu ý: Dùng lại các lớp CSS của bản gốc (.top, .side, .nav, .head, .panel, …) để giữ giao diện nhất quán. */

/* Danh mục điều hướng: [tên nhóm, [[khóa trang, nhãn, biểu tượng], …]] */
const DB_NAV_T = [
  ['', [['home', 'Tổng quan', 'dashboard'], ['schedule', 'Lịch & việc cần làm', 'calendar']]],
  ['Dạy học', [['content', 'Thư mục học tập', 'lessons'], ['assignments', 'Bài tập', 'navAsg'], ['questions', 'Ngân hàng câu hỏi', 'questionBank']]],
  ['Đánh giá học tập', [['progress', 'Mức độ nắm vững', 'mastery'], ['gaps', 'Lỗ hổng kiến thức', 'gaps'], ['recommend', 'Gợi ý học tập', 'recommend'], ['report', 'Báo cáo tiến bộ', 'trend']]],
  ['Quản lý', [['classes', 'Lớp học phụ trách', 'classes']]],
  ['Hỗ trợ và Cài đặt', [['userFeedback', 'Góp ý và báo lỗi', 'send'], ['userGuide', 'Hướng dẫn sử dụng', 'questions']]],
  ['', [['settings', 'Cài đặt', 'settings']]],
];
const DB_NAV_S = [
  ['', [['home', 'Tổng quan', 'dashboard'], ['schedule', 'Lịch & việc cần làm', 'calendar']]],
  ['Học tập', [['lessons', 'Bài học', 'lessons'], ['assignments', 'Bài tập', 'assignments']]],
  ['Kết quả', [['progress', 'Mức nắm vững', 'mastery'], ['gaps', 'Lỗ hổng kiến thức', 'gaps'], ['recommend', 'Gợi ý học tập', 'recommend'], ['report', 'Báo cáo tiến bộ', 'trend']]],
  ['Lớp học', [['classes', 'Lớp của em', 'classes']]],
  ['Hỗ trợ và Cài đặt', [['userFeedback', 'Góp ý và báo lỗi', 'send'], ['userGuide', 'Hướng dẫn sử dụng', 'questions']]],
  ['', [['settings', 'Cài đặt', 'settings']]],
];
const DB_NAV_A = [
  ['', [['home', 'Tổng quan', 'dashboard']]],
  ['Quản trị', [['adminAccounts', 'Tài khoản', 'classes'], ['adminClasses', 'Lớp học', 'lessons']]],
  ['Thông báo & Phản hồi', [['adminNotifications', 'Gửi thông báo', 'bell'], ['adminFeedback', 'Gợi ý và phản hồi', 'send']]],
  ['Hệ thống', [['adminLogs', 'Nhật ký', 'trend'], ['adminAiGovernance', 'AI Control Center', 'aiControl'], ['userGuide', 'Hướng dẫn sử dụng', 'questions'], ['settings', 'Cài đặt', 'settings']]],
];
let DB_ADMIN_SETTINGS_TAB = 'personal';
let DB_TEACHER_SETTINGS_TAB = 'personal';

/* Căn huy hiệu vai trò theo thanh bên; ở màn hình nhỏ huy hiệu bám sát nút thu gọn,
   còn ở màn hình rộng thì đặt ở mép phải của thanh bên. */
function dbPositionSideRoleBadge() {
  const layout = document.querySelector('#app>.layout');
  const side = layout?.querySelector(':scope > .side');
  const badge = layout?.querySelector(':scope > .side-role-badge');
  if (!side || !badge) return;
  if (window.innerWidth <= 900) {
    const toggle = layout.querySelector(':scope > .side-toggle');
    if (!layout.classList.contains('sidebar-collapsed') && toggle) {
      const layoutRect = layout.getBoundingClientRect();
      const sideRect = side.getBoundingClientRect();
      const toggleRect = toggle.getBoundingClientRect();
      const badgeRect = badge.getBoundingClientRect();
      badge.style.top = `${sideRect.top - layoutRect.top + (sideRect.height - badgeRect.height) / 2}px`;
      badge.style.left = `${toggleRect.left - layoutRect.left - badgeRect.width - 8}px`;
      badge.style.right = 'auto';
    } else {
      badge.style.removeProperty('top');
      badge.style.removeProperty('left');
      badge.style.removeProperty('right');
    }
    return;
  }
  const sideRect = side.getBoundingClientRect();
  badge.style.top = `${sideRect.top}px`;
  badge.style.left = `${sideRect.right - badge.getBoundingClientRect().width / 2}px`;
}

DB_PAGES.settings = {
  title: 'Cài đặt',
  sub: 'Tùy chỉnh giao diện, ảnh nền, tài khoản và chỉ số học tập.',
  noClass: true,
  async load() {
    const course = DB.course;
    let sharing = { targets: [], shares: [], itemSettings: [], items: {}, schemaMissing: false };
    const source = dbClass();
    if (dbIsTeacher() && source) {
      sharing.targets = DB.classes.filter((c) => c.id !== source.id
        && c.owner_teacher_id === DB.me.id && c.grade != null && c.grade === source.grade);
      try {
        sharing.shares = await dbCall(EducMindDB.listClassContentShares(source.id));
        if (DB.course) {
          const [topics, lessons, assignments, questions] = await Promise.all([
            dbCall(EducMindDB.listTopics(DB.course.id)),
            dbCall(EducMindDB.listLessons(DB.course.id)),
            dbCall(EducMindDB.listAssignments(DB.course.id)),
            dbCall(EducMindDB.listQuestions(DB.course.id)),
          ]);
          sharing.items = { TOPIC: topics, LESSON: lessons, ASSIGNMENT: assignments, QUESTION: questions };
        }
        sharing.itemSettings = await dbCall(EducMindDB.listClassContentShareItemSettings(sharing.shares.map((s) => s.id)));
      }
      catch (e) {
        const raw = String(e.raw && e.raw.message || e.message || '');
        if (!/class_content_shares|class_content_share_item_settings|schema cache|does not exist/i.test(raw)) throw e;
        sharing.schemaMissing = true;
      }
    }
    let schoolCatalog = null;
    if (dbIsAdmin()) {
      schoolCatalog = await dbCall(EducMindDB.getSchoolCatalog());
      educmindApplySchoolCatalog(schoolCatalog);
    }
    return {
      learningSettings: course || {
        ...DB_LEARNING_DEFAULTS,
        sequential_unlock: false,
        schemaMissing: false,
      },
      sharing,
      schoolCatalog,
    };
  },
  view(d) {
    if (dbIsAdmin()) {
      const activeTab = DB.arg?.buddy === '1' ? 'personal'
        : dbUiTab('selectAdminSettingsTab', DB_ADMIN_SETTINGS_TAB) === 'catalog' ? 'catalog' : 'personal';
      return `<div class="folder-tabs split-2 db-settings-tabs" role="tablist" aria-label="Các mục cài đặt">
          <button id="db-settings-tab-personal" type="button" role="tab" aria-selected="${activeTab === 'personal'}" aria-controls="db-settings-panel-personal" data-act="selectAdminSettingsTab" data-tab="personal">Tùy chỉnh cá nhân</button>
          <button id="db-settings-tab-catalog" type="button" role="tab" aria-selected="${activeTab === 'catalog'}" aria-controls="db-settings-panel-catalog" data-act="selectAdminSettingsTab" data-tab="catalog">Quản lý danh mục</button>
        </div>
        <div id="db-settings-panel-personal" class="db-settings-tab-panel" role="tabpanel" aria-labelledby="db-settings-tab-personal" ${activeTab !== 'personal' ? 'hidden' : ''}>
          ${settingsPanel(true, d.learningSettings)}
        </div>
        <div id="db-settings-panel-catalog" class="db-settings-tab-panel" role="tabpanel" aria-labelledby="db-settings-tab-catalog" ${activeTab !== 'catalog' ? 'hidden' : ''}>
          ${dbAdminManagementPanel(d.schoolCatalog)}
        </div>`;
    }
    if (dbIsTeacher()) {
      const savedTab = dbUiTab('selectTeacherSettingsTab', DB_TEACHER_SETTINGS_TAB);
      const activeTab = DB.arg?.buddy === '1' ? 'personal'
        : ['personal', 'learning', 'sharing'].includes(savedTab)
        ? savedTab
        : 'personal';
      return `<div class="folder-tabs split-3 db-settings-tabs db-progress-tabs" role="tablist" aria-label="Các mục cài đặt">
          <button id="db-settings-tab-personal" type="button" role="tab" aria-selected="${activeTab === 'personal'}" aria-controls="db-settings-panel-personal" data-act="selectTeacherSettingsTab" data-tab="personal">Cá nhân hoá &amp; Tài khoản</button>
          <button id="db-settings-tab-learning" type="button" role="tab" aria-selected="${activeTab === 'learning'}" aria-controls="db-settings-panel-learning" data-act="selectTeacherSettingsTab" data-tab="learning">Cài đặt học tập</button>
          <button id="db-settings-tab-sharing" type="button" role="tab" aria-selected="${activeTab === 'sharing'}" aria-controls="db-settings-panel-sharing" data-act="selectTeacherSettingsTab" data-tab="sharing">Chia sẻ nội dung</button>
        </div>
        <div id="db-settings-panel-personal" class="db-settings-tab-panel" role="tabpanel" aria-labelledby="db-settings-tab-personal" ${activeTab !== 'personal' ? 'hidden' : ''}>
          ${settingsPanel(true, d.learningSettings, false)}
        </div>
        <div id="db-settings-panel-learning" class="db-settings-tab-panel" role="tabpanel" aria-labelledby="db-settings-tab-learning" ${activeTab !== 'learning' ? 'hidden' : ''}>
          ${learningSettingsPanel(d.learningSettings)}
        </div>
        <div id="db-settings-panel-sharing" class="db-settings-tab-panel" role="tabpanel" aria-labelledby="db-settings-tab-sharing" ${activeTab !== 'sharing' ? 'hidden' : ''}>
          ${dbClassContentSharingPanel(d.sharing)}
        </div>`;
    }
    return settingsPanel(true, d.learningSettings);
  },
};

DB_ACT.selectAdminSettingsTab = (el) => {
  const tab = el.dataset.tab;
  if (!['personal', 'catalog'].includes(tab)) throw new Error('Mục cài đặt không hợp lệ.');
  DB_ADMIN_SETTINGS_TAB = tab;
  render();
};

DB_ACT.selectTeacherSettingsTab = (el) => {
  const tab = el.dataset.tab;
  if (!['personal', 'learning', 'sharing'].includes(tab)) throw new Error('Mục cài đặt không hợp lệ.');
  DB_TEACHER_SETTINGS_TAB = tab;
  render();
};

function dbClassContentSharingPanel(data) {
  const c = dbClass();
  if (data.schemaMissing) return `<section class="panel settings-learning-card"><h2>Chia sẻ nội dung học tập</h2><div class="notice" role="alert"><div>Cơ sở dữ liệu chưa có tính năng chia sẻ nội dung. Hãy áp dụng migration <code>20261209170000_share_learning_content_between_classes.sql</code> rồi tải lại trang.</div></div></section>`;
  if (!c) return `<section class="panel settings-learning-card"><h2>Chia sẻ nội dung học tập</h2><p class="muted">Chọn lớp nguồn để cấu hình chia sẻ.</p></section>`;
  if (c.grade == null) return `<section class="panel settings-learning-card"><h2>Chia sẻ nội dung học tập</h2><p class="muted">Lớp nguồn cần được gán khối để tìm lớp cùng khối.</p></section>`;
  const shares = Object.fromEntries((data.shares || []).map((s) => [s.target_class_id, s]));
  const itemSettings = Object.fromEntries((data.itemSettings || []).map((s) => [`${s.share_id}:${s.item_type}:${s.source_id}`, s.enabled]));
  const cards = (data.targets || []).map((target) => {
    const share = shares[target.id] || {};
    const formId = `settings-learning-share-form-${h(target.id)}`;
    const shareListGroup = `settings-learning-lists-${target.id}`;
    const shareListName = share.enabled ? `name="${h(shareListGroup)}"` : '';
    const shareListExpanded = (category) => !share.enabled && !!share[category] ? 'open' : '';
    const categoryForm = `<form id="${formId}" class="settings-learning-section settings-learning-share-form" data-act="saveClassContentShare" data-target-class="${h(target.id)}" novalidate>
      <div class="settings-learning-target-head">
        <label class="db-check settings-learning-sync-toggle"><input type="checkbox" name="enabled" data-change="toggleClassContentShareSync" ${share.enabled ? 'checked' : ''}> Bật đồng bộ một chiều</label>
      </div>
      <div class="settings-learning-options">
        <label class="settings-learning-option"><input type="checkbox" name="share_learning_folder" data-change="toggleClassContentShareCategory" data-category="share_learning_folder" ${share.share_learning_folder ? 'checked' : ''} ${share.enabled ? '' : 'disabled'}><span><b>Thư mục học tập</b><small>Chủ đề và bài học</small></span></label>
        <label class="settings-learning-option"><input type="checkbox" name="share_assignments" data-change="toggleClassContentShareCategory" data-category="share_assignments" ${share.share_assignments ? 'checked' : ''} ${share.enabled ? '' : 'disabled'}><span><b>Bài tập</b><small>Bao gồm câu hỏi gắn trực tiếp</small></span></label>
        <label class="settings-learning-option"><input type="checkbox" name="share_questions" data-change="toggleClassContentShareCategory" data-category="share_questions" ${share.share_questions ? 'checked' : ''} ${share.enabled ? '' : 'disabled'}><span><b>Ngân hàng câu hỏi</b><small>Câu hỏi và nội dung đính kèm</small></span></label>
      </div>
      ${dbFormError()}
      <p class="settings-learning-share-status" role="status">${share.id ? (share.enabled ? 'Đang hoạt động' : 'Chưa bật đồng bộ') : 'Chưa lưu cấu hình'}</p>
    </form>`;
    const itemState = (type, itemId, category) => {
      const stored = share.id ? itemSettings[`${share.id}:${type}:${itemId}`] : undefined;
      const checked = stored === undefined ? !!(share.enabled && share[category]) : stored;
      const disabled = !share.id || !share.enabled || !share[category];
      return { checked, disabled };
    };
    const itemDisabledReason = !share.id
      ? 'Hãy bật đồng bộ và chọn danh mục trước khi chọn từng mục.'
      : (!share.enabled
        ? 'Hãy bật đồng bộ để chọn từng mục.'
        : 'Danh mục này chưa được bật.');
    const shareItem = (type, item, category, label) => {
      const state = itemState(type, item.id, category);
      return `<label class="settings-learning-item" ${state.disabled ? `title="${h(itemDisabledReason)}"` : ''}><input type="checkbox" data-change="toggleClassContentShareItem" data-share-id="${h(share.id || '')}" data-item-type="${type}" data-item-id="${h(item.id)}" ${state.checked ? 'checked' : ''} ${state.disabled ? 'disabled' : ''}><span>${h(label)}</span></label>`;
    };

    const topics = data.items?.TOPIC || [];
    const lessons = data.items?.LESSON || [];
    const learningContent = share.enabled && share.share_learning_folder ? `
      <section class="settings-learning-category-panel" data-category-panel="share_learning_folder">
        <div class="settings-learning-category-head">
          <div><span>Thư mục học tập</span><h3>Chủ đề và bài học</h3></div>
          <label class="settings-learning-search"><span class="sr">Tìm chủ đề hoặc bài học</span><input type="search" data-input="filterClassShareLearning" placeholder="Tìm chủ đề hoặc bài học"></label>
        </div>
        ${itemDisabledReason === 'Danh mục này chưa được bật.' ? '' : `<p class="settings-learning-grid-note">${h(itemDisabledReason)}</p>`}
        <details class="settings-learning-list-disclosure" ${shareListName} ${shareListExpanded('share_learning_folder')}>
          <summary><span class="settings-learning-list-closed">Hiện danh sách chủ đề và bài học</span><span class="settings-learning-list-open">Thu gọn danh sách</span></summary>
          <div class="settings-learning-list-content settings-learning-topic-list">
          ${topics.map((topic, index) => {
            const topicLessons = lessons.filter((lesson) => lesson.topic_id === topic.id);
            const topicSearch = dbSearchKey(`${topic.title || ''} ${topicLessons.map((lesson) => lesson.title || '').join(' ')}`);
            return `<details class="settings-learning-topic" data-search="${h(topicSearch)}">
              <summary>
                <span class="settings-learning-topic-mark">${String(index + 1).padStart(2, '0')}</span>
                <span class="settings-learning-topic-title"><b>${h(topic.title || 'Chưa có tên')}</b><small>${topicLessons.length} bài học</small></span>
              </summary>
              <div class="settings-learning-topic-lessons">
                ${topicLessons.length ? topicLessons.map((lesson) => shareItem('LESSON', lesson, 'share_learning_folder', String(lesson.title || 'Chưa có tên'))).join('') : '<p class="settings-learning-empty">Chủ đề này chưa có bài học.</p>'}
              </div>
            </details>`;
          }).join('')}
          </div>
        </details>
      </section>` : '';

    const assignments = data.items?.ASSIGNMENT || [];
    const assignmentsPanel = share.enabled && share.share_assignments ? `
      <section class="settings-learning-category-panel" data-category-panel="share_assignments">
        <div class="settings-learning-category-head">
          <div><span>Bài tập</span><h3>Chọn bài tập cần chia sẻ</h3></div>
          <label class="settings-learning-search"><span class="sr">Tìm bài tập</span><input type="search" data-input="filterClassShareAssignments" placeholder="Tìm theo tên bài tập"></label>
        </div>
        ${itemDisabledReason === 'Danh mục này chưa được bật.' ? '' : `<p class="settings-learning-grid-note">${h(itemDisabledReason)}</p>`}
        <details class="settings-learning-list-disclosure" ${shareListName} ${shareListExpanded('share_assignments')}>
          <summary><span class="settings-learning-list-closed">Hiện danh sách bài tập</span><span class="settings-learning-list-open">Thu gọn danh sách</span></summary>
          <div class="settings-learning-list-content settings-learning-assignment-list">
          ${assignments.length ? assignments.map((assignment) => {
            const lesson = lessons.find((item) => item.id === assignment.lesson_id);
            return `<article class="settings-learning-assignment" data-search="${h(dbSearchKey(assignment.title || ''))}">
              ${shareItem('ASSIGNMENT', assignment, 'share_assignments', String(assignment.title || 'Chưa có tên'))}
              <div class="settings-learning-assignment-meta">
                <span>${h(assignment.status === 'PUBLISHED' ? 'Đã xuất bản' : 'Bản nháp')}</span>
                <span>${h(lesson?.title || 'Chưa gắn bài học')}</span>
              </div>
            </article>`;
          }).join('') : '<p class="settings-learning-empty">Chưa có bài tập.</p>'}
          </div>
        </details>
      </section>` : '';

    const questions = data.items?.QUESTION || [];
    const questionsPanel = share.enabled && share.share_questions ? `
      <section class="settings-learning-category-panel" data-category-panel="share_questions">
        <div class="settings-learning-category-head">
          <div><span>Ngân hàng câu hỏi</span><h3>Chọn câu hỏi cần chia sẻ</h3></div>
          <label class="settings-learning-search"><span class="sr">Tìm câu hỏi</span><input type="search" data-input="filterClassShareQuestions" placeholder="Tìm theo nội dung câu hỏi"></label>
        </div>
        ${itemDisabledReason === 'Danh mục này chưa được bật.' ? '' : `<p class="settings-learning-grid-note">${h(itemDisabledReason)}</p>`}
        <details class="settings-learning-list-disclosure" ${shareListName} ${shareListExpanded('share_questions')}>
          <summary><span class="settings-learning-list-closed">Hiện danh sách câu hỏi</span><span class="settings-learning-list-open">Thu gọn danh sách</span></summary>
          <div class="settings-learning-list-content settings-learning-question-list">
          ${questions.length ? questions.map((question) => `<label class="settings-learning-question" data-search="${h(dbSearchKey(question.content || ''))}">
            ${(() => { const state = itemState('QUESTION', question.id, 'share_questions'); return `<input type="checkbox" data-change="toggleClassContentShareItem" data-share-id="${h(share.id || '')}" data-item-type="QUESTION" data-item-id="${h(question.id)}" ${state.checked ? 'checked' : ''} ${state.disabled ? 'disabled' : ''}>`; })()}
            <span class="settings-learning-question-content"><b>${h(question.content || 'Chưa có nội dung')}</b><small>${h(DB_QKIND[question.kind] || question.kind || 'Chưa xác định')} · ${h(DB_QDIFF[question.difficulty] || question.difficulty || 'Chưa có mức độ')}</small></span>
          </label>`).join('') : '<p class="settings-learning-empty">Chưa có câu hỏi.</p>'}
          </div>
        </details>
      </section>` : '';

    const itemGroups = learningContent + assignmentsPanel + questionsPanel;
    return `<div class="settings-learning-share-target" data-target-class="${h(target.id)}">${categoryForm}${itemGroups}</div>`;
  }).join('');
  return `<section class="panel settings-learning-card" aria-labelledby="settings-sharing-title">
    <div class="settings-learning-heading"><div><span class="settings-learning-eyebrow">Đồng bộ nội dung</span><h2 id="settings-sharing-title">Chia sẻ nội dung học tập</h2></div>${dbInfo('<div class="settings-learning-info-item"><b>Bản sao độc lập</b><p>Khi tắt, lớp đích giữ dữ liệu hiện có và không nhận cập nhật mới.</p></div><div class="settings-learning-info-item"><b>Đồng bộ theo mục cha</b><p>Bài học/bài tập gắn chủ đề cần bật mục cha tương ứng trước.</p></div>', 'Thông tin chia sẻ', 'settings-learning-info', true)}</div>
    <div class="settings-learning-source"><div><span>Lớp nguồn</span><strong>${h(c.name)}</strong></div><div><span>Khối</span><strong>${h(c.grade)}</strong></div><p>Chỉ tìm thấy các lớp cùng khối do bạn quản lý</p></div>
    ${cards || '<p class="muted">Chưa có lớp nào khác cùng khối do bạn quản lý.</p>'}
  </section>`;
}

DB_ACT.toggleClassContentShareCategory = (el) => {
  const target = el.closest('.settings-learning-share-target');
  if (!target) return;
  const panel = target.querySelector(`[data-category-panel="${el.dataset.category}"]`);
  const form = target.querySelector('.settings-learning-share-form');
  const syncToggle = form?.querySelector('[name="enabled"]');
  if (!syncToggle?.checked) {
    el.checked = false;
    return;
  }
  const wasChecked = !el.checked;
  if (panel) {
    panel.hidden = !el.checked;
    if (!el.checked) panel.querySelector('.settings-learning-list-disclosure').open = false;
    if (el.checked) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  let saved = false;
  return dbRun(form, async (values) => {
    await dbPersistClassContentShare(form, values);
    saved = true;
  }).then(() => {
    if (!saved && el.isConnected) {
      el.checked = wasChecked;
      if (panel) panel.hidden = !wasChecked;
      dbUpdateClassContentShareControls(target);
    }
  });
};

DB_ACT.filterClassShareLearning = (el) => {
  const target = el.closest('[data-category-panel="share_learning_folder"]');
  if (!target) return;
  const query = dbSearchKey(el.value).trim();
  if (query) target.querySelector('.settings-learning-list-disclosure').open = true;
  target.querySelectorAll('.settings-learning-topic').forEach((topic) => {
    topic.hidden = !!query && !topic.dataset.search.includes(query);
  });
};

DB_ACT.filterClassShareAssignments = (el) => {
  const target = el.closest('[data-category-panel="share_assignments"]');
  if (!target) return;
  const query = dbSearchKey(el.value).trim();
  if (query) target.querySelector('.settings-learning-list-disclosure').open = true;
  target.querySelectorAll('.settings-learning-assignment').forEach((item) => {
    item.hidden = !!query && !item.dataset.search.includes(query);
  });
};

DB_ACT.filterClassShareQuestions = (el) => {
  const target = el.closest('[data-category-panel="share_questions"]');
  if (!target) return;
  const query = dbSearchKey(el.value).trim();
  if (query) target.querySelector('.settings-learning-list-disclosure').open = true;
  target.querySelectorAll('.settings-learning-question').forEach((item) => {
    item.hidden = !!query && !item.dataset.search.includes(query);
  });
};

async function dbPersistClassContentShare(form, values) {
  const source = dbClass();
  const targetId = form.dataset.targetClass;
  const target = DB.classes.find((c) => c.id === targetId);
  if (!dbIsTeacher() || !source || !target || source.grade == null || target.grade !== source.grade
      || target.owner_teacher_id !== DB.me.id) throw new Error('Chỉ chia sẻ được giữa các lớp cùng khối do bạn quản lý.');
  await dbEnsureCourse();
  await dbCall(EducMindDB.setClassContentShare(
    source.id,target.id,!!values.enabled,!!values.share_learning_folder,!!values.share_assignments,!!values.share_questions,
  ));
  await dbSyncSharedResourceFiles(source.id);
}

function dbUpdateClassContentShareControls(target) {
  const form = target.querySelector('.settings-learning-share-form');
  const enabled = form?.querySelector('[name="enabled"]')?.checked || false;
  const categories = ['share_learning_folder', 'share_assignments', 'share_questions'];
  categories.forEach((name) => {
    const category = form.querySelector(`[name="${name}"]`);
    if (category) category.disabled = !enabled;
  });
  target.querySelectorAll('[data-change="toggleClassContentShareItem"]').forEach((item) => {
    const category = item.closest('[data-category-panel]')?.dataset.categoryPanel;
    const categoryEnabled = category && form.querySelector(`[name="${category}"]`)?.checked;
    item.disabled = !enabled || !categoryEnabled || !item.dataset.shareId;
  });
}

DB_ACT.saveClassContentShare = (form) => dbRun(form, async (values) => {
  await dbPersistClassContentShare(form, values);
}, 'Đã lưu cài đặt chia sẻ.');

DB_ACT.toggleClassContentShareSync = async (el) => {
  const target = el.closest('.settings-learning-share-target');
  const form = target?.querySelector('.settings-learning-share-form');
  if (!target || !form) return;
  const wasEnabled = !el.checked;
  let saved = false;
  await dbRun(form, async (values) => {
    const categoryValues = Object.fromEntries(
      ['share_learning_folder', 'share_assignments', 'share_questions'].map((name) => [
        name, form.querySelector(`[name="${name}"]`).checked,
      ]),
    );
    await dbPersistClassContentShare(form, { ...values, ...categoryValues, enabled: el.checked });
    saved = true;
  });
  if (!saved && el.isConnected) {
    el.checked = wasEnabled;
    dbUpdateClassContentShareControls(target);
  }
};

DB_ACT.toggleClassContentShareItem = async (el) => {
  const source = dbClass(), targetId = el.closest('[data-target-class]')?.dataset.targetClass;
  const target = DB.classes.find((c) => c.id === targetId);
  const topic = el.closest('.settings-learning-topic');
  if (topic) topic.open = true;
  if (!dbIsTeacher() || !source || !target || target.owner_teacher_id !== DB.me.id || source.grade == null || target.grade !== source.grade) {
    el.checked = !el.checked;
    return dbShowError(new Error('Chỉ chia sẻ được giữa các lớp cùng khối do bạn quản lý.'), el);
  }
  const wanted = el.checked, wasSaved = !wanted;
  let saved = false;
  await dbRun(el, async () => {
    await dbCall(EducMindDB.setClassContentShareItem(el.dataset.shareId, el.dataset.itemType, el.dataset.itemId, wanted));
    if (wanted) await dbSyncSharedResourceFiles(source.id, {
      shareId: el.dataset.shareId, itemType: el.dataset.itemType, itemId: el.dataset.itemId,
    });
    saved = true;
  }, wanted ? 'Đã bật đồng bộ cho mục này.' : 'Đã tắt đồng bộ; bản sao hiện có được giữ lại.');
  if (!saved && el.isConnected) el.checked = wasSaved;
};

DB_ACT.saveLearningSettings = (form) => dbRun(form, async (v) => {
  const asPercent = (name) => {
    if (String(v[name] ?? '').trim() === '') throw new Error('Hãy nhập đầy đủ các ngưỡng phần trăm.');
    const n = Number(v[name]);
    if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('Các ngưỡng phải là số từ 0 đến 100%.');
    return n / 100;
  };
  const unlock = asPercent('lesson_unlock_mastery_threshold');
  const gapOpen = asPercent('gap_open_threshold');
  const gapClose = asPercent('gap_close_threshold');
  const masteryNeed = asPercent('mastery_need_threshold');
  const masteryGood = asPercent('mastery_good_threshold');
  const review = asPercent('recommendation_review_threshold');
  const advanced = asPercent('recommendation_advanced_threshold');
  const questionCount = (name, minimum) => {
    const value = Number(v[name]);
    if (!Number.isInteger(value) || value < minimum || value > 50) {
      throw new Error(`Số câu hỏi phải là số nguyên từ ${minimum} đến 50.`);
    }
    return value;
  };
  const reviewQuestionCount = questionCount('practice_review_question_count', 1);
  const targetedQuestionCount = questionCount('practice_targeted_question_count', 5);
  const advancedQuestionCount = questionCount('practice_advanced_question_count', 5);
  if (gapOpen >= gapClose) throw new Error('Ngưỡng phát hiện lỗ hổng phải thấp hơn ngưỡng xác nhận đóng.');
  if (masteryNeed >= masteryGood) throw new Error('Ngưỡng “Cần ôn” phải thấp hơn ngưỡng “Vững”.');
  if (review >= advanced) throw new Error('Ngưỡng “Ôn lại nội dung” phải thấp hơn ngưỡng “Hoạt động nâng cao”.');
  const c = dbClass();
  if (!dbIsTeacher() || !c) throw new Error('Chỉ giáo viên phụ trách lớp mới được thay đổi cài đặt.');
  const course = DB.course || await dbEnsureCourse();
  await dbCall(EducMindDB.saveLearningSettings({
    class_id: c.id,
    sequential_unlock: !!v.sequential_unlock,
    lesson_unlock_mastery_threshold: unlock,
    gap_open_threshold: gapOpen,
    gap_close_threshold: gapClose,
    mastery_need_threshold: masteryNeed,
    mastery_good_threshold: masteryGood,
    recommendation_review_threshold: review,
    recommendation_advanced_threshold: advanced,
    practice_review_question_count: reviewQuestionCount,
    practice_targeted_question_count: targetedQuestionCount,
    practice_advanced_question_count: advancedQuestionCount,
    allow_advanced_recommendation_skip: !!v.allow_advanced_recommendation_skip,
  }));
  Object.assign(course, {
    sequential_unlock: !!v.sequential_unlock,
    lesson_unlock_mastery_threshold: unlock,
    gap_open_threshold: gapOpen,
    gap_close_threshold: gapClose,
    mastery_need_threshold: masteryNeed,
    mastery_good_threshold: masteryGood,
    recommendation_review_threshold: review,
    recommendation_advanced_threshold: advanced,
    practice_review_question_count: reviewQuestionCount,
    practice_targeted_question_count: targetedQuestionCount,
    practice_advanced_question_count: advancedQuestionCount,
    schemaMissing: false,
  });
  DB.course = course;
  c.allow_advanced_recommendation_skip = !!v.allow_advanced_recommendation_skip;
}, 'Đã lưu cài đặt học tập cho lớp.');

function dbShell(P, body) {
  const sideScrollTop = app.querySelector('.layout > .side')?.scrollTop ?? 0;
  const A = dbIsAdmin();
  const T = dbIsTeacher();
  const classLocked = dbIsClassLockedSession();
  const gameActive = typeof dbAssignmentGameActive === 'function' && dbAssignmentGameActive();
  const gameNavigationLocked = gameActive && !classLocked;
  const roleBadge = A ? 'QT' : T ? 'GV' : 'HS';
  const avatarPhoto = avatarPhotoData();
  const defaultAvatar = A
    ? 'assets/pictures/educmind-avatar-admin.png'
    : T
      ? 'assets/pictures/educmind-avatar-co-giao.png'
      : 'assets/pictures/educmind-avatar-hoc-sinh-nam.png';
  const unread = DB.notifs.filter((n) => !n.is_read).length;
  const bellLabel = 'Thông báo' + (unread ? ', ' + unread + ' chưa xem' : '');
  const setupNotice = T && dbTeacherSetupRequired()
    ? `<div class="notice" role="alert"><div><b>Chưa hoàn tất thông tin giáo viên.</b> Hãy chọn Lớp và Môn học trong Tài khoản để sử dụng các chức năng của hệ thống. ${dbBtn('Cập nhật Tài khoản', 'openAccount', {}, 'light mini')}</div></div>`
    : '';
  const navGroups = (A ? DB_NAV_A : T ? DB_NAV_T : DB_NAV_S)
    .map(([g, items]) => [g, items.filter(([key]) => !classLocked || key === 'classes')])
    .filter(([, items]) => items.length);
  const nav = navGroups.map(([g, items]) => `<div class="grp${g ? '' : ' grp-bare'}">${g ? `<h2>${g}</h2>` : ''}<div class="items">${items.map(([k, label, icon]) =>
    `<button type="button" class="nav" id="nav-${k}" ${DB.page === k ? 'aria-current="page"' : ''} ${gameNavigationLocked ? 'disabled aria-disabled="true"' : ''} aria-label="${label}" title="${gameNavigationLocked ? 'Rời đấu trường trước khi chuyển trang' : label}" data-act="go" data-page="${k}">${ic(icon, 18)}<span>${label}</span></button>`).join('')}</div></div>`).join('');
  const title = typeof P.title === 'function' ? P.title() : P.title;
  const sub = typeof P.sub === 'function' ? P.sub() : P.sub;
  const selectedClass = DB.classes.find((c) => c.id === DB.classId);
  const course = DB.course && DB.course.class_id === DB.classId ? DB.course : null;
  const courseTitle = typeof course?.title === 'string' ? course.title.trim() : '';
  const className = typeof selectedClass?.name === 'string' ? selectedClass.name.trim() : '';
  const courseDescription = typeof course?.description === 'string' ? course.description.trim() : '';
  const courseContext = ['content', 'lessons'].includes(DB.page) && courseTitle && className
  const iconBtn = (label, icon, attrs, extra, cls) => `<button type="button" class="btn light icon-only ${cls || ''}" data-iconified="1" ${attrs} aria-label="${label}" title="${label}">${ic(icon, 18)}<span class="sr">${label}</span>${extra || ''}</button>`;
  const accountContext = A ? 'Quản trị hệ thống' : className || 'Chưa có lớp';
  const accountClass = T && DB.classes.length ? `<select class="user-class user-class-select" id="classSelect" aria-label="Chọn lớp" title="Bấm để chọn lớp" ${gameNavigationLocked ? 'disabled' : ''} data-change="setClass">${DB.classes.map((c) => `<option value="${h(c.id)}" ${c.id === DB.classId ? 'selected' : ''}>${h(c.name)}${c.admin_locked ? ' · Đang khóa' : ''}</option>`).join('')}</select>` : `<span class="user-class">${h(accountContext)}</span>`;
  const accountAvatar = classLocked || gameNavigationLocked
    ? `<span class="avatar" aria-hidden="true"><img src="${h(avatarPhoto || defaultAvatar)}" alt=""></span>`
    : avatarPickerHtml(avatarPhoto || defaultAvatar);
  const accountUser = `<div class="user db-account-user">${accountAvatar}<span class="user-label"><span class="user-name">${h(dbName(DB.me))}</span><span class="user-separator" aria-hidden="true">-</span>${accountClass}</span></div>`;
  const notificationLabel = classLocked ? 'Thông báo không khả dụng khi lớp bị khóa' : bellLabel;
  const notificationButton = iconBtn(gameNavigationLocked ? 'Thông báo tạm khóa trong khi đang làm bài' : notificationLabel, 'bell', `${classLocked || gameNavigationLocked ? 'disabled ' : ''}data-act="openNotifs" id="db-bell"`, unread ? `<span class="nb" aria-hidden="true">${unread > 9 ? '9+' : unread}</span>` : '', 'notif-btn db-account-bell');
  const logoutButton = iconBtn('Đăng xuất', 'logout', `${gameNavigationLocked ? 'disabled ' : ''}onclick="logout()"`, '', 'db-account-logout');
  const accountControls = `<div class="db-account-controls">${accountUser}${notificationButton}${logoutButton}</div>`;
  const studentHero = !A && !T && DB.page === 'home'
    ? `<section class="db-student-hero db-home-hero db-home-hero--student" aria-label="Tổng quan học tập">
        <div class="db-student-hero-copy">
          <span class="db-student-hero-kicker">HÀNH TRÌNH HỌC TẬP CỦA EM</span>
          <h2>Chào ${h(dbName(DB.me))}!</h2>
          <h3>Mỗi bước học hôm nay đưa em tiến xa hơn.</h3>
          <p>Bài học · mục tiêu · gợi ý dành riêng cho em</p>
          ${dbBtn('Bắt đầu học ngay', 'go', { page: 'lessons' }, 'db-student-hero-action')}
        </div>
        <div class="db-student-hero-art" aria-hidden="true">
          <img src="assets/pictures/app_thumbnail.png" alt="" fetchpriority="high">
        </div>
      </section>`
    : '';
  app.innerHTML = `
  ${accountControls}
  <div class="layout ${A ? 'admin-layout' : T ? 'teacher-layout' : ''} ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${DB.dialog || classLocked ? 'has-dialog' : ''}" style="--sidebar-width:${sidebarWidth}px">
    ${brandRoleBadgeHtml(roleBadge, 'side-role-badge')}
    <nav class="side" aria-label="Điều hướng chính"><div class="side-brand">${brandLogoHtml()}</div>${nav}</nav>
    <button type="button" class="side-toggle" onclick="toggleSidebar()" aria-label="${sidebarCollapsed ? 'Mở rộng' : 'Thu gọn'} thanh điều hướng" title="${sidebarCollapsed ? 'Mở rộng' : 'Thu gọn'} thanh điều hướng" aria-expanded="${!sidebarCollapsed}"><span aria-hidden="true">${sidebarCollapsed ? '»' : '«'}</span></button>
    <main class="main" id="main">
      <div class="head sr">
        <div><h1 id="pageTitle" tabindex="-1">${h(title)}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div>
      </div>
      ${setupNotice}
      ${studentHero}
      <div class="view">${body}</div>${classLocked ? dbClassLockDialogHtml() : dbDialogHtml()}
    </main>
  </div>`;
  const side = app.querySelector('.layout > .side');
  if (side) side.scrollTop = sideScrollTop;
  dbPositionSideRoleBadge();
  if (!window.dbSideRoleBadgeResizeBound) {
    window.addEventListener('resize', dbPositionSideRoleBadge, { passive: true });
    window.dbSideRoleBadgeResizeBound = true;
  }
  applyLayer4Background();
}

function dbClassLockDialogHtml() {
  const currentClass = dbClass();
  const alternatives = DB.classes.filter((c) => c.id !== DB.classId && !c.admin_locked);
  const options = alternatives.length
    ? `<div class="db-class-lock-options">${alternatives.map((c) => `<button type="button" class="btn light" data-act="classLockSwitch" data-id="${h(c.id)}">Chuyển sang ${h(c.name)}</button>`).join('')}</div>`
    : '<p class="muted">Hiện không có lớp nào khác đang mở để chuyển sang.</p>';
  return `<div class="ov db-dialog db-class-lock-overlay">
    <section class="dlg db-class-lock-dialog" role="alertdialog" aria-modal="true" aria-labelledby="db-class-lock-title" aria-describedby="db-class-lock-message">
      <h2 id="db-class-lock-title">Lớp học đang bị khóa</h2>
      <p id="db-class-lock-message">Lớp <b>${h(currentClass?.name || 'đang chọn')}</b> đã bị quản trị viên khóa. Các tab chức năng và thông báo tạm thời không khả dụng.</p>
      <p>Chọn một lớp đang mở để tiếp tục:</p>
      ${options}
      <div class="row db-class-lock-actions"><button type="button" class="btn danger" data-act="classLockLogout">Đăng xuất</button></div>
    </section>
  </div>`;
}
function dbAccountLockDialogHtml() {
  return `<div class="ov db-dialog db-account-lock-overlay">
    <section class="dlg db-class-lock-dialog db-account-lock-dialog" role="alertdialog" aria-modal="true" aria-labelledby="db-account-lock-title" aria-describedby="db-account-lock-message">
      <h2 id="db-account-lock-title">Tài khoản đang bị khóa</h2>
      <p id="db-account-lock-message">Tài khoản của bạn đã bị quản trị viên khóa. Các chức năng của hệ thống hiện không khả dụng. Vui lòng đăng xuất.</p>
      <div class="row db-class-lock-actions"><button type="button" class="btn danger" id="db-account-lock-logout" data-act="accountLockLogout">Đăng xuất</button></div>
    </section>
  </div>`;
}

/* ===== Thông báo ===== */
async function dbLoadNotifications(reportError = false) {
  if (!dbActive()) return false;
  if (dbIsClassLockedSession()) {
    DB.notifs = [];
    dbPaintBell();
    return false;
  }
  const classId = DB.classId;
  try {
    const list = await dbCall(EducMindDB.listNotifications(classId, 30));
    if (!dbActive() || DB.classId !== classId) return false;
    const before = DB.notifs.filter((n) => !n.is_read).length, after = list.filter((n) => !n.is_read).length;
    DB.notifs = list;
    if (before !== after) dbPaintBell();
    return true;
  } catch (e) {
    console.warn('Không tải được thông báo:', e.message || e);
    if (reportError) throw e;
    return false;
  }
}
/* Chỉ cập nhật con số trên chuông, không vẽ lại cả trang (tránh làm mất nội dung người dùng đang nhập). */
function dbPaintBell() {
  const b = document.getElementById('db-bell');
  if (!b) return;
  const unread = DB.notifs.filter((n) => !n.is_read).length, label = 'Thông báo' + (unread ? ', ' + unread + ' chưa xem' : '');
  b.setAttribute('aria-label', label); b.title = label;
  const sr = b.querySelector('.sr');
  if (sr) sr.textContent = label;
  let nb = b.querySelector('.nb');
  if (unread) { if (!nb) { nb = document.createElement('span'); nb.className = 'nb'; nb.setAttribute('aria-hidden', 'true'); b.appendChild(nb); } nb.textContent = unread > 9 ? '9+' : String(unread); }
  else if (nb) nb.remove();
}
function dbStartNotifications() {
  dbLoadNotifications();
  /* Realtime: chuông tự cập nhật khi có thông báo mới; dự phòng tự nạp lại định kỳ. */
  if (typeof dbLiveStart === 'function') dbLiveStart();
}
function dbNotifCategory(n) {
  const type = String(n?.type || '').toUpperCase();
  if (['ADMIN_MESSAGE'].includes(type)) return 'admin';
  if (['USER_FEEDBACK'].includes(type)) return 'feedback';
  if (['PRACTICE_QUESTION_BANK_SHORTAGE'].includes(type)) return 'errors';
  if (['NEW_SUBMISSION', 'SUBMISSION_RESUBMITTED', 'ASSIGNMENT_GRADED',
    'NEW_ASSIGNMENT_PUBLISHED', 'NEW_ASSESSMENT_PUBLISHED',
    'NEW_ASSESSMENT_ATTEMPT_SUBMITTED', 'ASSESSMENT_GRADED'].includes(type)) return 'assignments';
  if (['NEW_RECOMMENDATION', 'NEW_LESSON_PUBLISHED', 'ADDED_TO_CLASS',
    'CLASS_MEMBER_JOINED'].includes(type)) return 'learning';
  return 'other';
}
function dbNotifCategoryLabel(key) {
  return {
    assignments: 'Bài tập',
    learning: 'Học tập',
    admin: 'Thông báo từ Admin',
    errors: 'Báo lỗi',
    feedback: 'Góp ý',
    other: 'Khác',
  }[key] || 'Khác';
}
function dbNotifContentMarkup(content, type) {
  const value = String(content || '');
  const notificationType = String(type || '').toUpperCase();
  const result = value.match(/^Câu đúng:\s*(\d+)\s*·\s*Câu sai:\s*(\d+)(?:\s*·\s*Chờ đánh giá:\s*(\d+))?(?:\r?\nNhận xét:\s*([\s\S]*))?$/);
  if (result) {
    const [, correct, incorrect, pending, feedback] = result;
    const stats = [
      `<span class="db-notif-assignment-stat is-correct"><span>Câu đúng</span><b>${correct}</b></span>`,
      `<span class="db-notif-assignment-stat is-incorrect"><span>Câu sai</span><b>${incorrect}</b></span>`,
      pending == null ? '' : `<span class="db-notif-assignment-stat is-pending"><span>Chờ đánh giá</span><b>${pending}</b></span>`,
    ].filter(Boolean).join('');
    const comment = feedback == null ? '' : `<span class="db-notif-assignment-feedback"><b>Nhận xét giáo viên</b><span>${h(feedback || 'Chưa có nội dung nhận xét.')}</span></span>`;
    return `<span class="db-notif-assignment-result"><span class="db-notif-assignment-stats">${stats}</span>${comment}</span>`;
  }
  const recommendation = value.match(/^([^·]+)\s*·\s*([\s\S]*?)\.\s*Mức nắm vững\s+(\d+)%\s*\(([^)]*)\)\.?$/);
  if (recommendation) {
    const [, code, description, mastery, threshold] = recommendation;
    return `<span class="db-notif-recommendation"><span class="db-notif-recommendation-objective"><span class="db-notif-recommendation-code">${h(code.trim())}</span><span class="db-notif-recommendation-description">${h(description.trim())}</span></span><span class="db-notif-recommendation-mastery"><span>Mức nắm vững</span><b>${h(mastery)}%</b><span class="db-notif-recommendation-threshold">${h(threshold)}</span></span></span>`;
  }
  const shortage = value.match(/^Lớp "([^"]+)": không tạo được bộ "([^"]+)" cho bài học "([^"]+)": cần (\d+) câu, hiện có (\d+) câu hỏi phù hợp\.\s*Mục tiêu cần phủ:\s*([\s\S]+)$/);
  if (shortage) {
    const [, className, practiceName, lessonName, required, available, rawDetails] = shortage;
    const sections = rawDetails.split(/\s+(?=(?:Chưa có câu hỏi phù hợp cho mục tiêu:|Thiếu dạng câu hỏi:|Thiếu mức độ:|Số mục tiêu cần phủ nhiều hơn|Các câu hiện có không ghép được|Cần bổ sung ít nhất))/);
    const objectives = (sections.shift() || '').trim().replace(/\.$/, '');
    const issues = sections.map((section) => {
      const separator = section.indexOf(':');
      if (separator < 0) return { label: 'Lưu ý', text: section.replace(/\.$/, '') };
      return {
        label: section.slice(0, separator).trim(),
        text: section.slice(separator + 1).trim().replace(/\.$/, ''),
      };
    }).filter((issue) => issue.text);
    return `<span class="db-notif-shortage">
      <span class="db-notif-shortage-context"><span class="db-notif-shortage-class">${h(className)}</span><b>${h(practiceName)}</b><span>Bài học: ${h(lessonName)}</span></span>
      <span class="db-notif-shortage-counts"><span>Cần <b>${h(required)}</b> câu</span><span>Hiện có <b>${h(available)}</b> câu phù hợp</span></span>
      <span class="db-notif-shortage-objectives"><b>Mục tiêu cần phủ</b><span>${h(objectives)}</span></span>
      ${issues.length ? `<span class="db-notif-shortage-issues">${issues.map((issue) => `<span><b>${h(issue.label)}</b><span>${h(issue.text)}</span></span>`).join('')}</span>` : ''}
    </span>`;
  }
  if (notificationType === 'USER_FEEDBACK') {
    return `<span class="db-notif-feedback-content"><b>Chủ đề góp ý</b><span>${h(value)}</span></span>`;
  }
  if (dbNotifCategory({ type: notificationType }) === 'other' && value.length > 180) {
    const paragraphs = value.split(/\r?\n+/).map((paragraph) => paragraph.trim()).filter(Boolean);
    return `<span class="db-notif-long-content"><b>Chi tiết thông báo</b>${paragraphs.map((paragraph) => `<span>${h(paragraph)}</span>`).join('')}</span>`;
  }
  return `<span class="muted">${h(value)}</span>`;
}
/* Thông báo do máy chủ tạo, payload.page cho biết nên mở trang nào. */
function dbNotifTarget(n) {
  const p = n.payload || {}, T = dbIsTeacher();
  if (p.assignment_id && ['ASSIGNMENT_GRADED', 'NEW_SUBMISSION', 'SUBMISSION_RESUBMITTED'].includes(n.type)) {
    return { page: 'assignments', arg: { id: p.assignment_id }, classId: p.class_id || '' };
  }
  const map = {
    lessons: [T ? 'content' : 'lessons', {}],
    assignments: ['assignments', p.assignment_id ? { id: p.assignment_id } : {}],
    grading: ['assignments', p.assignment_id ? { id: p.assignment_id } : {}],
    recommend: ['recommend', {}],
    questions: ['questions', {}],
    students: ['classes', {}],
    feedback: ['adminFeedback', {}],
    dashboard: ['home', {}],
  };
  const t = map[p.page] || ['home', {}];
  Object.keys(t[1]).forEach((k) => t[1][k] == null && delete t[1][k]);
  return { page: t[0], arg: t[1], classId: p.class_id || '' };
}
function dbShowNotifications(activeCategory) {
  const groups = new Map();
  DB.notifs.forEach((n) => {
    const key = dbNotifCategory(n);
    const group = groups.get(key) || { key, label: dbNotifCategoryLabel(key), items: [], latest: 0 };
    group.items.push(n);
    const time = new Date(n.created_at).getTime();
    if (Number.isFinite(time)) group.latest = Math.max(group.latest, time);
    groups.set(key, group);
  });
  if (DB.me?.role === 'STUDENT' && !groups.has('admin')) {
    groups.set('admin', { key: 'admin', label: dbNotifCategoryLabel('admin'), items: [], latest: 0 });
  }
  const categories = [...groups.values()].sort((a, b) => b.latest - a.latest);
  const active = categories.some((group) => group.key === activeCategory)
    ? activeCategory
    : categories[0]?.key;
  const visible = active ? (groups.get(active)?.items || []) : [];
  const rows = visible.map((n) => `<div class="db-notif-row">
      <button type="button" class="db-notif${n.is_read ? '' : ' unread'}" data-act="openNotif" data-id="${h(n.id)}">
        <b>${h(n.title)}</b>${n.content ? dbNotifContentMarkup(n.content, n.type) : ''}<span class="muted db-notif-time">${dbDateTime(n.created_at)}${n.is_read ? '' : ' · chưa xem'}</span>
      </button><button type="button" class="btn light icon-only mini danger-soft db-notif-delete" data-iconified="1" data-act="deleteNotification" data-id="${h(n.id)}" aria-label="Xóa thông báo" title="Xóa thông báo">${ic('trash', 18)}<span class="sr">Xóa thông báo</span></button>
    </div>`).join('');
  const tabs = categories.length > 1
    ? `<div class="db-notif-tabs" role="tablist" aria-label="Phân loại thông báo">${categories.map((group) => `
      <button type="button" class="db-notif-tab${group.key === active ? ' active' : ''}" role="tab" data-act="switchNotifTab" data-category="${h(group.key)}" aria-selected="${group.key === active}" aria-controls="db-notif-tab-panel" aria-label="${h(group.label)}, ${group.items.length} thông báo">
        <span>${h(group.label)}</span><span class="db-notif-tab-count" aria-hidden="true">${group.items.length}</span>
      </button>`).join('')}</div>`
    : '';
  const controls = DB.notifs.length
    ? `<div class="db-notif-controls">${dbBtn('Đánh dấu tất cả đã xem', 'readAllNotifs', {}, 'light mini')}${dbBtn('Xóa tất cả', 'deleteAllNotifications', {}, 'light mini danger-soft')}</div>`
    : '';
  dbOpenDialog({
    title: 'Thông báo', wide: true,
    body: controls + tabs + (rows
      ? `<div class="db-notifs" id="db-notif-tab-panel" role="tabpanel">${rows}</div>`
      : dbEmpty('Chưa có thông báo nào.')),
  });
}
function dbAdminNotificationSafeUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch (_) {
    return '';
  }
}
function dbAdminNotificationLinkKind(value) {
  try {
    const path = new URL(value).pathname.toLowerCase();
    if (/\.(?:png|jpe?g|gif|webp|avif)$/.test(path)) return 'image';
    if (/\.(?:mp3|wav|ogg|oga|m4a|aac|flac|opus)$/.test(path)) return 'audio';
    if (/\.(?:mp4|webm|ogv|mov|m4v)$/.test(path)) return 'video';
  } catch (_) {}
  return 'link';
}
function dbAdminNotificationYoutubeEmbed(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = url.pathname.split('/').filter(Boolean)[0] || '';
    } else if (['youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(host)) {
      if (url.pathname === '/watch') videoId = url.searchParams.get('v') || '';
      else videoId = url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1] || '';
    }
    return /^[A-Za-z0-9_-]{11}$/.test(videoId)
      ? `https://www.youtube-nocookie.com/embed/${videoId}?enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`
      : '';
  } catch (_) {
    return '';
  }
}
async function dbAdminNotificationAttachmentHtml(attachment) {
  if (!attachment || typeof attachment !== 'object') return '';
  const label = String(attachment.file_name || attachment.label || attachment.url || 'Tư liệu');
  let url = '';
  if (attachment.storage_path) {
    try {
      const signed = await dbCall(EducMindDB.adminNotificationFileUrl(attachment.storage_path));
      url = dbAdminNotificationSafeUrl(signed.signedUrl);
    } catch (error) {
      dbLogError(error);
      return `<div class="db-notif-attachment-error" role="alert">Không tải được ${h(label)}: ${h(dbErrText(error))}</div>`;
    }
  } else {
    url = dbAdminNotificationSafeUrl(attachment.url);
  }
  if (!url) return `<div class="db-notif-attachment-error" role="alert">Liên kết tư liệu không hợp lệ: ${h(label)}</div>`;
  const kind = attachment.kind === 'link' ? dbAdminNotificationLinkKind(url) : attachment.kind;
  const link = `<a href="${h(url)}" target="_blank" rel="noopener noreferrer">Mở trong tab mới</a>`;
  let preview = '';
  const youtubeEmbed = attachment.kind === 'link' ? dbAdminNotificationYoutubeEmbed(url) : '';
  if (youtubeEmbed) {
    preview = `<div class="db-notif-youtube"><iframe src="${h(youtubeEmbed)}" title="Video YouTube: ${h(label)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><a href="${h(url)}" target="_blank" rel="noopener noreferrer">Mở video trên YouTube</a>`;
  } else if (kind === 'image') {
    preview = `<a href="${h(url)}" target="_blank" rel="noopener noreferrer"><img src="${h(url)}" alt="${h(label)}" loading="lazy"></a>`;
  } else if (kind === 'audio') {
    preview = `<audio controls preload="metadata" src="${h(url)}"></audio>${link}`;
  } else if (kind === 'video') {
    preview = `<video controls playsinline preload="metadata" src="${h(url)}"></video>${link}`;
  } else {
    preview = link;
  }
  return `<div class="db-notif-attachment"><b>${h(label)}</b>${preview}</div>`;
}
async function dbShowAdminNotification(n) {
  const attachments = Array.isArray(n.payload?.attachments) ? n.payload.attachments : [];
  const attachmentHtml = (await Promise.all(attachments.map(dbAdminNotificationAttachmentHtml))).join('');
  const changePassword = n.payload?.action === 'CHANGE_PASSWORD'
    ? dbBtn('Mở cài đặt để đổi mật khẩu', 'go', { page: 'settings' }, 'light mini')
    : '';
  dbOpenDialog({
    title: h(n.title),
    wide: true,
    body: `<div class="db-notif-message">
      <p>${h(n.content).replace(/\r?\n/g, '<br>')}</p>
      ${attachmentHtml ? `<div class="db-notif-attachments">${attachmentHtml}</div>` : ''}
      ${changePassword}
    </div>`,
  });
}
DB_ACT.openNotifs = async () => {
  await dbLoadNotifications(true);
  dbShowNotifications();
};
DB_ACT.switchNotifTab = (el) => {
  dbShowNotifications(el.dataset.category);
};
DB_ACT.classLockSwitch = (el) => {
  const target = DB.classes.find((c) => c.id === el.dataset.id);
  if (!target || target.admin_locked) throw new Error('Lớp này không khả dụng để chuyển sang.');
  return dbSetClass(target.id, 'classes');
};
DB_ACT.classLockLogout = () => logout();
DB_ACT.accountLockLogout = () => logout();
DB_ACT.deleteNotification = (el) => {
  const n = DB.notifs.find((x) => x.id === el.dataset.id);
  if (!n) throw new Error('Không tìm thấy thông báo cần xóa.');
  dbConfirm('Xóa vĩnh viễn thông báo?', `Thông báo “${h(n.title)}” sẽ bị xóa vĩnh viễn.`, 'Xóa thông báo', async () => {
    const deleted = await dbCall(EducMindDB.deleteNotification(n.id));
    if (!deleted.length) throw new Error('Thông báo không còn tồn tại hoặc không thuộc tài khoản của bạn.');
    DB.notifs = DB.notifs.filter((x) => x.id !== n.id);
    dbPaintBell();
    toast('Đã xóa thông báo.');
    dbShowNotifications();
    return false;
  }, true);
};
DB_ACT.readAllNotifs = (el) => dbRun(el, async () => {
  await dbCall(EducMindDB.markAllNotificationsRead(DB.classId));
  DB.notifs.forEach((n) => { n.is_read = true; });
  DB.dialog = null; render();
  return false;
}, 'Đã đánh dấu tất cả thông báo là đã xem.');
DB_ACT.deleteAllNotifications = () => dbConfirm('Xóa vĩnh viễn tất cả thông báo?', 'Tất cả thông báo sẽ bị xóa vĩnh viễn khỏi tài khoản của bạn.', 'Xóa tất cả', async () => {
  await dbCall(EducMindDB.deleteAllNotifications(DB.classId));
  DB.notifs = [];
  dbPaintBell();
  toast('Đã xóa tất cả thông báo.');
  dbShowNotifications();
  return false;
}, true);
DB_ACT.openNotif = async (el) => {
  const n = DB.notifs.find((x) => x.id === el.dataset.id);
  if (!n) return;
  if (!n.is_read) {
    const updated = await dbCall(EducMindDB.markNotificationRead(n.id));
    if (!updated.length) throw new Error('Không thể cập nhật trạng thái đã đọc của thông báo.');
    n.is_read = true;
    dbPaintBell();
  }
  if (n.type === 'ADMIN_MESSAGE') {
    await dbShowAdminNotification(n);
    return;
  }
  const t = dbNotifTarget(n);
  DB.dialog = null;
  if (t.classId && t.classId !== DB.classId && DB.classes.some((c) => c.id === t.classId)) await dbSetClass(t.classId, t.page, t.arg);
  else await dbGo(t.page, t.arg);
};
/* ===== Tài khoản ===== */
DB_ACT.openAccount = async () => {
  const courses = await dbCall(EducMindDB.listCoursesForClasses(DB.classes.map((c) => c.id)));
  const coursesByClass = Object.fromEntries(courses.map((course) => [course.class_id, course]));
  const selectedClass = DB.classes.find((c) => c.id === DB.classId) || DB.classes[0] || null;
  let accountClass = selectedClass;
  const selectedCourse = selectedClass ? coursesByClass[selectedClass.id] : null;
  const setupRequired = dbIsTeacher() && dbTeacherSetupRequired();
  const classInfo = DB.classes.length
    ? DB.classes.map((c) => `<div class="item"><div><b>${h(c.name)}</b><div class="muted">Môn học: ${h((coursesByClass[c.id] || {}).title || 'Chưa thiết lập')}</div></div></div>`).join('')
    : `<p class="muted">Chưa có lớp nào.</p>`;
  const teacherFields = dbIsTeacher()
    ? dbField('Lớp', 'db-acc-class', educmindClassPicker('db-acc-class', 'class_name', selectedClass ? selectedClass.name : '', true), DB.classes.length > 1 ? 'Thông tin của lớp đang chọn: ' + h(selectedClass.name) : '')
      + dbField('Môn học', 'db-acc-subject', educmindSubjectSelect('db-acc-subject', 'subject', selectedCourse ? selectedCourse.title : '', true))
      + (setupRequired ? `<p class="muted" role="alert">Cần chọn Lớp và Môn học trong danh sách để sử dụng các chức năng giáo viên.</p>` : '')
    : dbIsStudent() ? `<div class="field"><span class="db-label">Lớp đang học và môn học</span><div>${classInfo}</div></div>` : '';
  const accountRole = dbIsAdmin() ? 'Quản trị viên' : dbIsTeacher() ? 'Giáo viên' : 'Học sinh';
  const buddyHonorific = window.EducMindBuddy?.getHonorific?.() || 'Chưa thiết lập';
  dbOpenDialog({
    title: setupRequired ? 'Hoàn tất thông tin giáo viên' : 'Tài khoản',
    okLabel: setupRequired ? 'Lưu thông tin' : 'Lưu thay đổi',
    teacherSetup: setupRequired,
    body: `<div class="facts db-account-facts">
        <div><span>Email</span><b>${h(DB.me.email)}</b></div>
        <div><span>Vai trò</span><b>${accountRole}</b></div>
        <div class="settings-row settings-honorific-row db-account-honorific" role="button" tabindex="0" aria-label="Thay đổi danh xưng, hiện tại ${h(buddyHonorific)}" data-act="editBuddyHonorific" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}">
          <span>Danh xưng</span><b>${h(buddyHonorific)}</b>
        </div>
      </div>
      ${teacherFields}
      ${dbField('Họ và tên', 'db-acc-name', `<input id="db-acc-name" name="full_name" maxlength="120" value="${h(DB.me.full_name)}" autocomplete="name">`)}
      <div class="field"><span class="db-label">Mật khẩu</span>${dbBtn('Đổi mật khẩu', 'changePassword', {}, 'light')}</div>
      `,
    onOk: async (v) => {
      if (!v.full_name) throw new Error('Nhập họ và tên.');
      const className = String(v.class_name || '').trim(), subject = String(v.subject || '').trim();
      if (dbIsTeacher()) {
        if (!educmindClassIsValid(className)) throw new Error('Hãy chọn lớp trong danh mục hiện tại.');
        if (!educmindSubjectIsValid(subject)) throw new Error('Hãy chọn Môn học trong danh sách.');
      }
      if (v.full_name !== DB.me.full_name) DB.me = await dbCall(EducMindDB.renameMe(v.full_name));
      let joinCode = '';
      if (dbIsTeacher()) {
        if (accountClass) {
          await dbCall(EducMindDB.updateClassWithSubject(accountClass.id, {
            name: className, grade: educmindClassGrade(className), school_year: accountClass.school_year, subject,
          }));
        } else {
          const made = await dbCall(EducMindDB.createClassWithSubject(className, educmindClassGrade(className), null, subject));
          const row = Array.isArray(made) ? made[0] : made;
          if (!row || !row.class_id) throw new Error('Không tạo được lớp cho tài khoản giáo viên.');
          await window.EducMindUserPreferences.set({selected_class:row.class_id});
          accountClass = { id: row.class_id, name: className, grade: null, school_year: null };
          DB.classId = row.class_id;
          joinCode = row.join_code || '';
        }
        await dbLoadClasses();
        await dbLoadCourse();
      }
      toast(joinCode ? `Đã lưu thông tin và tạo lớp ${className}. Mã lớp: ${joinCode}.` : 'Đã lưu thông tin tài khoản, lớp và môn học.');
    },
  });
};

DB_ACT.changePassword = () => {
  dbOpenDialog({
    title: 'Đổi mật khẩu',
    okLabel: 'Lưu mật khẩu mới',
    body: `<p class="muted">Nhập mật khẩu hiện tại để xác nhận đây là tài khoản của bạn.</p>
      ${dbField('Mật khẩu hiện tại', 'db-cpw-old', `<input id="db-cpw-old" name="old_pw" type="password" autocomplete="current-password" required>`)}
      ${dbField('Mật khẩu mới', 'db-cpw-new', `<input id="db-cpw-new" name="new_pw" type="password" autocomplete="new-password" required>`, `Tối thiểu ${PW_MIN} ký tự.`)}
      ${dbField('Nhập lại mật khẩu mới', 'db-cpw-new2', `<input id="db-cpw-new2" name="new_pw2" type="password" autocomplete="new-password" required>`)}`,
    onOk: async (v) => {
      const oldPw = String(v.old_pw || '');
      const newPw = String(v.new_pw || '');
      const newPw2 = String(v.new_pw2 || '');
      if (!oldPw) throw new Error('Nhập mật khẩu hiện tại.');
      if (newPw.length < PW_MIN) throw new Error('Mật khẩu mới cần ít nhất ' + PW_MIN + ' ký tự.');
      if (newPw !== newPw2) throw new Error('Hai lần nhập mật khẩu mới không khớp.');
      if (newPw === oldPw) throw new Error('Mật khẩu mới phải khác mật khẩu hiện tại.');
      const verified = await supabaseClient.auth.signInWithPassword({ email: DB.me.email, password: oldPw });
      if (verified.error) throw new Error('Mật khẩu hiện tại không đúng.');
      const { error } = await supabaseClient.auth.updateUser({ password: newPw });
      if (error) throw new Error('Không đổi được mật khẩu: ' + dbErrText(error));
      toast('Đã đổi mật khẩu thành công.');
    },
  });
};
