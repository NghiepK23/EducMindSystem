/* EducMind · js/db/05-assignments.js
   Bài tập: giáo viên tạo, gắn câu hỏi, xuất bản và đánh giá câu trả lời đúng/sai. */

/* Danh sách học sinh của lớp đang chọn kèm hồ sơ (chỉ giáo viên đọc được). */
async function dbLoadRoster() {
  if (!DB.classId) return { members: [], profiles: {} };
  const members = await dbCallIn(EducMindDB.listMembers, [DB.classId]);
  const profiles = await dbCallIn(EducMindDB.listProfiles, members.map((m) => m.student_id));
  return { members, profiles: dbById(profiles) };
}
/* Trạng thái nhận bài theo thời điểm hiện tại: OPEN (còn hạn), LATE (quá hạn nhưng còn nhận bài muộn), CLOSED. */
function dbAssignmentWindow(a) {
  const now = dbNow();
  if (now <= new Date(a.due_at).getTime()) return 'OPEN';
  if (a.allow_late && a.late_close_at && now <= new Date(a.late_close_at).getTime()) return 'LATE';
  return 'CLOSED';
}
const dbDueText = (a) => 'Hạn nộp ' + dbDateTime(a.due_at) + (a.allow_late && a.late_close_at ? ' · nhận bài muộn đến ' + dbDateTime(a.late_close_at) : '');
const dbAssignmentUnlockThreshold = (assignment) => Number(assignment?.unlock_mastery_threshold ?? DB.course?.lesson_unlock_mastery_threshold ?? 0.8);
function dbAssignmentLockedLesson(d, a) {
  if (!d.sequentialUnlock) return null;
  if (a.lesson_id) return d.lessonLocks[a.lesson_id] ? a.lesson_id : null;
  const objectiveIds = new Set(d.links.filter((x) => x.assignment_id === a.id).map((x) => x.objective_id));
  const lockedState = Object.values(d.lessonUnlockStates || {}).find((state) =>
    !state.unlocked && (state.objective_ids || []).some((id) => objectiveIds.has(id)));
  return lockedState ? lockedState.lesson_id : null;
}
let DB_ASSIGNMENT_FLOW = null;
let DB_ASSIGNMENT_REVIEW = null;
let DB_PRACTICE = null;
function dbAssignmentGameActive() {
  return !!((DB_ASSIGNMENT_FLOW && DB_ASSIGNMENT_FLOW.started)
    || (typeof DB_PRACTICE !== 'undefined' && DB_PRACTICE && !DB_PRACTICE.result?.completed));
}
function dbDiscardActiveGame() {
  DbAssignmentMusic.stopAssignmentMusic();
  DB_ASSIGNMENT_FLOW = null;
  DB_ASSIGNMENT_REVIEW = null;
  if (typeof DB_PRACTICE !== 'undefined') DB_PRACTICE = null;
}
const DB_ASSIGNMENT_GAME = {
  title: 'Đấu trường tri thức',
  icon: '💎',
  description: 'Chinh phục thử thách, chốt đáp án chính xác và vươn lên đỉnh cao Tri thức!',
};
/* Luật chấm dùng chung cho chế độ "Ai là triệu phú": câu trả lời được lưu theo từng chỉ số
   câu hỏi; tổng điểm chỉ cộng số điểm của bậc mà người chơi trả lời đúng. */
const DB_MILLIONAIRE_TIERS_15 = [
  100, 200, 300, 500, 1000,
  2000, 4000, 8000, 16000, 32000,
  64000, 125000, 250000, 500000, 1000000,
];
/* Sắp câu theo độ khó tăng dần; display_order chỉ phân định thứ tự bên trong cùng mức,
   còn giá trị thiếu/không nhận diện được xem như Trung bình để không loại câu khỏi lượt chơi. */
function dbSortMillionaireQuestionsByDifficulty(questions) {
  const rank = { EASY: 1, MEDIUM: 2, HARD: 3 };
  return [...(questions || [])].sort((a, b) =>
    (rank[String(a.difficulty || '').toUpperCase()] || 2)
    - (rank[String(b.difficulty || '').toUpperCase()] || 2)
    || (Number(a.display_order) || 0) - (Number(b.display_order) || 0));
}
let DB_ARENA_SVG_SEQ = 0;
function dbKnowledgeArenaLogoSvg(size = 64) {
  const uid = ++DB_ARENA_SVG_SEQ;
  const gCore = `em-arena-core-${uid}`;
  const gGold = `em-arena-gold-${uid}`;
  const gRim = `em-arena-rim-${uid}`;
  const gShield = `em-arena-shield-${uid}`;
  return `<svg class="db-arena-emblem-svg" width="${size}" height="${size}" viewBox="0 0 120 120" fill="none" aria-hidden="true">
    <defs>
      <radialGradient id="${gCore}" cx="50%" cy="42%" r="56%">
        <stop offset="0%" stop-color="#38bdf8"/>
        <stop offset="45%" stop-color="#1d4ed8"/>
        <stop offset="78%" stop-color="#0d1e6b"/>
        <stop offset="100%" stop-color="#050a29"/>
      </radialGradient>
      <linearGradient id="${gGold}" x1="12" y1="8" x2="108" y2="112" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#fff9c4"/>
        <stop offset="35%" stop-color="#ffd54f"/>
        <stop offset="70%" stop-color="#f59e0b"/>
        <stop offset="100%" stop-color="#b45309"/>
      </linearGradient>
      <linearGradient id="${gRim}" x1="0" y1="0" x2="0" y2="120" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#93c5fd"/>
        <stop offset="50%" stop-color="#3b82f6"/>
        <stop offset="100%" stop-color="#1e3a8a"/>
      </linearGradient>
      <radialGradient id="${gShield}" cx="50%" cy="32%" r="70%">
        <stop offset="0%" stop-color="#4f46e5"/>
        <stop offset="55%" stop-color="#1d3a8a"/>
        <stop offset="100%" stop-color="#07143d"/>
      </radialGradient>
    </defs>
    <!-- Vòng hào quang ngoài mạ vàng kim loại -->
    <circle cx="60" cy="60" r="56" fill="url(#${gCore})" stroke="url(#${gGold})" stroke-width="4.5"/>
    <circle cx="60" cy="60" r="50.5" stroke="url(#${gRim})" stroke-width="1.4" stroke-opacity="0.72"/>
    <!-- Vòng đấu trường kiến thức -->
    <g stroke="#7dd3fc" stroke-opacity="0.42" stroke-width="1.35">
      <ellipse cx="60" cy="60" rx="45" ry="18"/>
      <ellipse cx="60" cy="60" rx="45" ry="18" transform="rotate(45 60 60)"/>
      <ellipse cx="60" cy="60" rx="45" ry="18" transform="rotate(90 60 60)"/>
      <ellipse cx="60" cy="60" rx="45" ry="18" transform="rotate(135 60 60)"/>
    </g>
    <!-- 4 chấm kim cương ở 4 hướng Đông - Tây - Nam - Bắc -->
    <g fill="#fde68a">
      <circle cx="60" cy="11.5" r="2.2"/>
      <circle cx="108.5" cy="60" r="2.2"/>
      <circle cx="60" cy="108.5" r="2.2"/>
      <circle cx="11.5" cy="60" r="2.2"/>
    </g>
    <!-- Khiên đấu trường đại diện cho thử thách và tri thức -->
    <path d="M60 23L94 36V62C94 80 80 94 60 101C40 94 26 80 26 62V36L60 23Z" fill="url(#${gShield})" stroke="url(#${gGold})" stroke-width="3" stroke-linejoin="round"/>
    <path d="M60 29L88 40V61C88 76 77 87 60 94C43 87 32 76 32 61V40L60 29Z" stroke="#93c5fd" stroke-opacity="0.42" stroke-width="1"/>
    <!-- Trang mở, biểu tượng tri thức -->
    <path d="M35 48C43 46.5 52 48.5 60 54V78C52 73 43 71.5 35 73V48Z" fill="#e0f2fe" stroke="#bae6fd" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M85 48C77 46.5 68 48.5 60 54V78C68 73 77 71.5 85 73V48Z" fill="#e0f2fe" stroke="#bae6fd" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M60 54V78" stroke="#38bdf8" stroke-width="2"/>
    <path d="M41 55C47 55 52 56.5 56 59M41 62C47 62 52 63.5 56 66M79 55C73 55 68 56.5 64 59M79 62C73 62 68 63.5 64 66" stroke="#64748b" stroke-width="1.6" stroke-linecap="round"/>
    <!-- Ngôi sao tri thức phía trên trang -->
    <path d="M60 35L63.2 41.5L70.2 42.5L65 47.4L66.3 54.3L60 51.1L53.7 54.3L55 47.4L49.8 42.5L56.8 41.5L60 35Z" fill="url(#${gGold})"/>
  </svg>`;
}
function dbMillionaireFormatPts(pts) {
  return Number(pts || 0).toLocaleString('vi-VN');
}
function dbMillionaireBuildTiers(total) {
  const n = Math.max(1, Number(total) || 1);
  return Array.from({ length: n }, (_, i) => {
    let points;
    if (n === 1) points = 1000000;
    else if (n <= 15) {
      // Nội suy chỉ số bậc để chia đều thang 15 mức cho bộ câu hỏi ngắn hơn.
      const idx = Math.round((i / (n - 1)) * (DB_MILLIONAIRE_TIERS_15.length - 1));
      points = DB_MILLIONAIRE_TIERS_15[idx];
    } else {
      // Với nhiều hơn 15 câu, dùng đường cong lũy thừa từ 100 đến 1.000.000,
      // làm tròn xấp xỉ hai chữ số có nghĩa để bảng điểm dễ đọc.
      const ratio = i / (n - 1);
      const raw = 100 * Math.pow(10000, ratio);
      const mag = Math.pow(10, Math.max(1, Math.floor(Math.log10(raw)) - 1));
      points = i === n - 1 ? 1000000 : Math.round(raw / mag) * mag;
    }
    const isTop = i === n - 1;
    const isMidMilestone = !isTop && ((n >= 6 && (i + 1) % 5 === 0) || (n >= 4 && n < 6 && i === Math.floor(n / 2) - 1));
    return { index: i, step: i + 1, points, milestone: isTop || isMidMilestone, isTop };
  });
}
function dbMillionaireEarnedScore(total, feedback) {
  const tiers = dbMillionaireBuildTiers(total);
  return tiers.reduce((sum, t) => {
    const r = feedback && feedback[t.index];
    return sum + (r && r.correct === true ? t.points : 0);
  }, 0);
}
function dbAssignmentAudioDisplayName(name, maxLength = 38) {
  const value = String(name || '').normalize('NFC');
  const characters = [...value];
  if (characters.length <= maxLength) return value;
  const extensionIndex = value.lastIndexOf('.');
  const extension = extensionIndex > 0 && value.length - extensionIndex <= 8 ? value.slice(extensionIndex) : '';
  const prefixLength = Math.max(12, maxLength - [...extension].length - 3);
  return `${characters.slice(0, prefixLength).join('').trimEnd()}...${extension}`;
}
function dbAssignmentSoundControls() {
  const selected = DbAssignmentMusic.assignmentTrack;
  const customName = DbAssignmentMusic.customAssignmentSoundName;
  const choices = [
    { value: 'none', label: 'Không nhạc nền' },
    { value: 'music01', label: 'Nhạc mặc định' },
    { value: 'music02', label: 'Nhạc 02' },
  ];
  const selectedLabel = choices.find((choice) => choice.value === selected)?.label
    || customName || 'Âm thanh tải lên';
  const customOption = customName || (selected === 'custom' ? 'Âm thanh tải lên' : '');
  return `<div class="db-assignment-audio-controls" aria-label="Chọn âm thanh nền">
    <div class="db-assignment-audio-track"><span class="db-assignment-audio-label">🎵 Âm thanh nền</span>
      <div class="db-assignment-audio-picker">
        <button type="button" class="db-assignment-audio-trigger" data-act="assignmentSoundMenu" aria-label="Âm thanh nền: ${h(selectedLabel)}" title="${h(selectedLabel)}" aria-controls="db-assignment-audio-menu" aria-expanded="false">
          <span>${h(dbAssignmentAudioDisplayName(selectedLabel))}</span><span class="db-assignment-audio-chevron" aria-hidden="true">⌄</span>
        </button>
        <div class="db-assignment-audio-menu" id="db-assignment-audio-menu" role="group" aria-label="Chọn âm thanh nền" hidden>
          ${choices.map((choice) => `<button type="button" class="db-assignment-audio-option" data-act="assignmentSoundSelect" data-track="${choice.value}" aria-pressed="${selected === choice.value}">
            <span>${choice.label}</span>${selected === choice.value ? '<span aria-hidden="true">✓</span>' : ''}
          </button>`).join('')}
          ${customOption ? `<div class="db-assignment-audio-custom-option">
            <button type="button" class="db-assignment-audio-option" data-act="assignmentSoundSelect" data-track="custom" aria-pressed="${selected === 'custom'}">
              <span class="db-assignment-audio-custom-name" title="${h(customOption)}">${h(dbAssignmentAudioDisplayName(customOption))}</span>${selected === 'custom' ? '<span aria-hidden="true">✓</span>' : ''}
            </button>
            <button type="button" class="db-assignment-audio-remove" data-act="assignmentSoundRemove" aria-label="Xóa âm thanh ${h(customOption)}" title="Xóa âm thanh này">×</button>
          </div>` : ''}
        </div>
      </div>
    </div>
    <label class="db-assignment-audio-upload"><input type="file" accept="audio/*" data-change="assignmentSoundUpload" aria-label="Tải âm thanh của bạn"><span>＋ Tải âm thanh</span></label>
  </div>`;
}
function dbCloseAssignmentAudioMenus(returnFocus = false) {
  document.querySelectorAll('.db-assignment-audio-picker').forEach((picker) => {
    const trigger = picker.querySelector('[data-act="assignmentSoundMenu"]');
    const menu = picker.querySelector('.db-assignment-audio-menu');
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    picker.classList.remove('is-open');
    trigger?.setAttribute('aria-expanded', 'false');
    if (returnFocus) trigger?.focus();
  });
}
document.addEventListener('click', (event) => {
  if (event.target instanceof Element && event.target.closest('.db-assignment-audio-picker')) return;
  dbCloseAssignmentAudioMenus();
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const openMenu = document.querySelector('.db-assignment-audio-menu:not([hidden])');
  if (!openMenu) return;
  event.preventDefault();
  dbCloseAssignmentAudioMenus(true);
});
function dbAssignmentMillionaireLadder(total, current, feedback, lockingIndex = -1) {
  const tiers = dbMillionaireBuildTiers(total);
  return `<ol class="db-millionaire-ladder" aria-label="Tháp chinh phục Điểm Tri Thức">${tiers.map((tier) => {
    const i = tier.index;
    const result = feedback && feedback[i];
    const isCurrent = i === current;
    const isLocking = i === lockingIndex;
    const cls = [
      isCurrent ? 'current' : '',
      isLocking ? 'locking' : '',
      result ? (result.correct === true ? 'completed is-correct' : result.correct === false ? 'completed is-wrong' : 'completed is-manual') : '',
      tier.milestone ? 'milestone' : '',
      tier.isTop ? 'top-prize' : '',
    ].filter(Boolean).join(' ');
    const badge = result
      ? `<b class="db-ladder-mark" aria-label="${result.correct === true ? 'Đúng' : result.correct === false ? 'Chưa đúng' : 'Chờ chấm'}">${result.correct === true ? '✓' : result.correct === false ? '×' : '•'}</b>`
      : tier.milestone
        ? `<b class="db-ladder-diamond" aria-hidden="true">◆</b>`
        : '';
    return `<li class="${cls}" data-ladder-step="${i}"${isCurrent ? ' aria-current="step"' : ''}>
      <span class="db-ladder-num">${tier.step}</span>
      <small class="db-ladder-pts">★ ${dbMillionaireFormatPts(tier.points)}</small>
      ${badge}
    </li>`;
  }).join('')}</ol>`;
}
DB_PAGES.assignments = {
  title: 'Bài tập',
  sub: () => (dbIsTeacher() ? 'Tạo bài có câu hỏi, theo dõi bài nộp và đánh giá câu trả lời.' : 'Bài tập giáo viên đã giao cho lớp.'),
  leave() { DbAssignmentMusic.stopAssignmentMusic(); },
  async load() {
    const content = await dbLoadContent();
    // Tải quan hệ và câu trả lời theo nhóm để giảm lượt gọi; chỉ giáo viên cần roster
    // cùng ngân hàng câu hỏi, học sinh chỉ nhận câu hỏi của bài đang mở nếu được phép làm.
    const activeAssignments = DB.course ? await dbCall(EducMindDB.listAssignments(DB.course.id)) : [];
    const assignments = activeAssignments;
    const ids = assignments.map((a) => a.id);
    const [links, submissions, practiceAttempts] = await Promise.all([
      dbCallIn(EducMindDB.listAssignmentObjectives, ids),
      dbCallIn(EducMindDB.listSubmissions, ids),
      dbIsTeacher() ? [] : dbCallIn(EducMindDB.listPracticeAttempts, ids),
    ]);
    let sequentialUnlock = false, lessonLocks = {}, lessonUnlockStates = {};
    if (!dbIsTeacher() && DB.course) {
      sequentialUnlock = !!DB.course.sequential_unlock;
      lessonUnlockStates = await dbLoadStudentLessonUnlockStates();
      lessonLocks = Object.fromEntries(Object.values(lessonUnlockStates).map((state) => [state.lesson_id, !state.unlocked]));
    }
    const [assignmentQuestions, assignmentAnswers] = await Promise.all([
      dbIsTeacher() ? dbCallIn(EducMindDB.listAssignmentQuestions, ids) : [],
      dbCallIn(EducMindDB.listAssignmentAnswers, [...submissions, ...practiceAttempts].map((s) => s.id)),
    ]);
    const roster = dbIsTeacher() ? await dbLoadRoster() : { members: [], profiles: {} };
    const questions = dbIsTeacher() && DB.course
      ? await dbQuestionMediaForDisplay(await dbCall(EducMindDB.listQuestions(DB.course.id))) : [];
    const qlinks = dbIsTeacher() ? await dbCallIn(EducMindDB.listQuestionObjectives, questions.map((q) => q.id)) : [];
    const assignmentQuestionDetails = dbIsTeacher() && DB.course
      ? await dbQuestionMediaForDisplay(await dbCall(EducMindDB.listAssignmentQuestionDetails(DB.course.id))) : [];
    const access = { ...content, links, sequentialUnlock, lessonLocks, lessonUnlockStates };
    const detailAssignment = assignments.find((a) => a.id === DB.arg.id);
    const hasExistingSubmission = submissions.some((submission) => submission.assignment_id === DB.arg.id);
    const hasAvailablePractice = !dbIsTeacher() && detailAssignment
      && dbAssignmentWindow(detailAssignment) === 'CLOSED'
      && Number(detailAssignment.post_deadline_attempts || 0)
        > practiceAttempts.filter((attempt) => attempt.assignment_id === detailAssignment.id).length;
    const studentQuestions = dbSortMillionaireQuestionsByDifficulty(
      !dbIsTeacher() && detailAssignment
      && (!dbAssignmentLockedLesson(access, detailAssignment) || hasExistingSubmission)
      && (dbAssignmentWindow(detailAssignment) !== 'CLOSED' || hasExistingSubmission || hasAvailablePractice)
        ? await dbQuestionMediaForDisplay(await dbCall(EducMindDB.getAssignmentQuestions(DB.arg.id)))
        : []
    );
    return { ...access, assignments, submissions, practiceAttempts, assignmentQuestions, assignmentAnswers, questions, qlinks, assignmentQuestionDetails, studentQuestions, ...roster };
  },
  view(d) {
    const T = dbIsTeacher();
    if (T && DB.arg.edit) return dbAssignmentForm(d, DB.arg.edit === 'new' ? null : d.assignments.find((a) => a.id === DB.arg.edit));
    if (DB.arg.id) {
      const a = d.assignments.find((x) => x.id === DB.arg.id);
      if (!a) return `<section class="panel"><nav class="folder-crumb db-assignment-crumb" aria-label="Đường dẫn"><button type="button" data-act="go" data-page="assignments">Danh sách bài tập</button></nav>${dbEmpty('Không tìm thấy bài tập này (có thể đã bị xóa hoặc chưa xuất bản).')}</section>`;
      return T ? dbAssignmentTeacherDetail(d, a) : dbAssignmentStudentDetail(d, a);
    }
    return T ? dbAssignmentTeacherList(d) : dbAssignmentStudentList(d);
  },
};
const dbLessonTitle = (d, id) => { const l = d.lessons.find((x) => x.id === id); return l ? h(l.title) : ''; };
function dbAssignmentBreadcrumb(a, current = '') {
  return `<nav class="folder-crumb db-assignment-crumb" aria-label="Đường dẫn"><button type="button" data-act="go" data-page="assignments">Danh sách bài tập</button><span aria-hidden="true">›</span><b>${h(a.title)}</b>${current ? `<span aria-hidden="true">›</span><b aria-current="page">${h(current)}</b>` : ''}</nav>`;
}
function dbAssignmentObjectives(d, a) {
  const byId = dbById(d.objectives);
  return d.links.filter((x) => x.assignment_id === a.id).map((x) => byId[x.objective_id]).filter(Boolean)
    .sort((x, y) => String(x.code || '').localeCompare(String(y.code || ''), undefined, { numeric: true, sensitivity: 'base' }));
}
function dbAssignmentSteps(active, editing = false) {
  const steps = [
    { n: 1, title: 'Thiết lập' },
    { n: 2, title: 'Câu hỏi' },
    { n: 3, title: 'Xem trước' },
  ];
  return `<div class="folder-tabs split-3 db-settings-tabs db-class-tabs db-assignment-step-tabs" role="tablist" aria-label="${editing ? 'Các bước chỉnh sửa bài tập' : 'Các bước tạo bài tập'}">
    ${steps.map((s) => `<button id="db-assignment-step-tab-${s.n}" type="button" role="tab" aria-selected="${s.n === active}" aria-controls="db-assignment-step-panel-${s.n}" data-act="assignmentStep" data-step="${s.n}" ${s.n === active ? 'aria-current="step"' : ''}><b>${s.n}</b> ${s.title}</button>`).join('')}
  </div>`;
}
function dbAssignmentPreviewResponse(q) {
  const options = Array.isArray(q.options) ? q.options : [];
  if (q.kind === 'FILL_IN_BLANK') return '';
  if (q.kind === 'MATCHING') return dbQuestionMatchingPreview(q.options);
  if (q.kind === 'SINGLE_CHOICE' || q.kind === 'MULTIPLE_CHOICE') {
    const type = q.kind === 'SINGLE_CHOICE' ? 'radio' : 'checkbox';
    return `<div class="db-answers">${options.map((option, i) => `<label class="objrow"><input type="${type}" disabled><span class="db-assignment-choice-letter" aria-hidden="true">${dbLetter(i)}</span><span class="db-assignment-choice-text">${h(dbQuestionOptionText(option, i))}</span></label>`).join('')}</div>`;
  }
  if (q.kind === 'TRUE_FALSE') {
    return `<div class="db-answers">${[['Đúng', '✓'], ['Sai', '×']].map(([label, icon]) => `<label class="objrow"><input type="radio" disabled><span class="db-assignment-choice-letter" aria-hidden="true">${icon}</span><span class="db-assignment-choice-text">${label}</span></label>`).join('')}</div>`;
  }
  return `<div class="field"><label>Câu trả lời ngắn</label><input type="text" disabled placeholder="Câu trả lời của em"></div>`;
}
function dbAssignmentCreatePreview(form) {
  const value = (name) => String(form.elements.namedItem(name)?.value || '').trim();
  const title = value('title') || 'Chưa đặt tên bài tập';
  const description = value('description');
  const lesson = form.querySelector('#db-af-lesson option:checked')?.textContent || 'Không gắn bài học';
  const due = value('due');
  const late = form.querySelector('[name="allow_late"]')?.checked;
  const lateClose = value('late_close');
  const postDeadlineAttempts = Math.max(0, Number.parseInt(value('post_deadline_attempts') || '0', 10) || 0);
  const source = form.querySelector('[name="content_source"]:checked')?.value || 'BANK';
  const game = DB_ASSIGNMENT_GAME;
  const importPreview = form._questionImportPreview;
  const editing = form.dataset.editingAssignment === 'true';
  const questions = [...form.querySelectorAll('input[name="pick"]:checked')].map((input) => DB.data.questions.find((q) => q.id === input.value)).filter(Boolean);
  const reusedQuestionIds = new Set();
  const fileQuestions = importPreview ? [
    ...importPreview.parsed.map((item, importIndex) => ({ question: item.row, importIndex })),
    ...(importPreview.duplicates || []).flatMap((item) => {
      if (!item.questionId || reusedQuestionIds.has(item.questionId)) return [];
      reusedQuestionIds.add(item.questionId);
      const question = DB.data.questions.find((candidate) => candidate.id === item.questionId);
      return question ? [{ question, importIndex: null }] : [];
    }),
  ] : [];
  const previewQuestions = source === 'FILE'
    ? fileQuestions
    : [...questions.map((question) => ({ question, importIndex: null })), ...(editing ? fileQuestions : [])];
  const qualityQuestions = previewQuestions.map((item) => item.question);
  const questionCount = qualityQuestions.length;
  const quality = dbQuestionQualityReport(qualityQuestions);
  const questionPreview = previewQuestions.length
    ? previewQuestions.map(({ question: q, importIndex }, i) => {
      const files = importIndex == null ? [] : [...(form.querySelector(`[data-question-media-upload="${importIndex}"]`)?.files || [])];
      const media = [...(q.media || []), ...files.map((file) => ({ upload_name: file.name }))];
      return `<article class="db-assignment-preview-question"><h3>Câu ${i + 1} · ${h(DB_QKIND[q.kind] || q.kind)}</h3><div class="db-prose">${q.kind === 'FILL_IN_BLANK' && q.id ? dbQuestionFillMarkup(q.content, q.id, null, 'preview', true) : h(q.content)}</div>${dbQuestionMediaMarkup(media)}${dbAssignmentPreviewResponse(q)}</article>`;
    }).join('')
    : source === 'FILE'
      ? `<p class="muted">${h(form.querySelector('#db-af-file-preview')?.textContent || 'Chưa chọn tệp câu hỏi.')}</p>`
      : '<p class="muted">Chưa chọn câu hỏi. Cần thêm câu hỏi trước khi xuất bản.</p>';
  return `<div class="facts db-key-facts">
      <div><span>Tên bài tập</span><b>${h(title)}</b></div><div><span>Bài học</span><b>${h(lesson)}</b></div>
      <div class="db-fact-time"><span>Hạn nộp</span><b>${h(due ? dbDateTime(dbFromLocalInput(due)) : 'Chưa chọn')}</b></div>
      <div><span>Trò chơi</span><b>${h(game.title)}</b></div>
    </div>
    <div class="db-assignment-preview-game"><div class="db-arena-emblem-wrap db-assignment-preview-emblem" aria-hidden="true">${dbKnowledgeArenaLogoSvg(48)}</div><div><small>GIAO DIỆN HỌC SINH</small><b>${h(game.title)}</b><p>${h(game.description)}</p></div></div>
    <p>${description ? h(description) : '<span class="muted">Chưa có yêu cầu / hướng dẫn riêng.</span>'}</p>
    <p class="muted">${late ? `Cho phép nộp muộn đến ${h(lateClose ? dbDateTime(dbFromLocalInput(lateClose)) : 'chưa chọn thời điểm')}.` : 'Không cho phép nộp muộn.'}</p>
    <p class="muted">Sau khi hết hạn, cho phép làm lại ${postDeadlineAttempts} lượt${postDeadlineAttempts ? ' — các lượt này không tính vào phân tích học tập.' : '.'}</p>
    ${dbQuestionQualityMarkup(quality)}
    <h3>Câu hỏi trong bài tập · ${questionCount}${source === 'FILE' ? ' từ tệp' : ''}</h3>
    ${questionPreview}`;
}

/* ===== Giáo viên ===== */
function dbAssignmentPublishButton(a) {
  const published = a.status === 'PUBLISHED';
  return `<button type="button" class="btn ${published ? 'light mini' : 'db-work-publish'}" data-act="toggleAssignment" data-id="${h(a.id)}">${published ? ic('eyeOff', 16) + 'Gỡ xuất bản' : ic('check', 16) + 'Xuất bản'}</button>`;
}
function dbAssignmentTeacherList(d) {
  const subsBy = dbGroup(d.submissions, 'assignment_id'), questionsBy = dbGroup(d.assignmentQuestions, 'assignment_id'), total = d.members.length;
  const assignments = [...d.assignments].sort((a, b) => (Date.parse(b.created_at || '') || 0) - (Date.parse(a.created_at || '') || 0));
  const lessonSequence = (d.topics || []).filter((topic) => topic.status === 'PUBLISHED')
    .flatMap((topic) => (d.lessons || [])
      .filter((lesson) => lesson.topic_id === topic.id && lesson.status === 'PUBLISHED')
      .map((lesson) => lesson.id));
  const cards = assignments.map((a) => {
    const subs = subsBy[a.id] || [], waiting = subs.filter((s) => s.graded_at == null).length;
    const questionCount = (questionsBy[a.id] || []).length;
    const lesson = d.lessons.find((item) => item.id === a.lesson_id);
    const blocksNextLesson = !!DB.course?.sequential_unlock && a.status === 'PUBLISHED'
      && dbAssignmentLessonIds(d, a).some((lessonId) => {
        const index = lessonSequence.indexOf(lessonId);
        return index >= 0 && index < lessonSequence.length - 1;
      });
    const searchable = dbSearchKey([a.title, a.description, lesson ? lesson.title : 'Chưa gắn bài học'].join(' '));
    const createdAt = Date.parse(a.created_at || '') || 0;
    return `<article class="work-card db-assignment-card" data-act="go" data-page="assignments" data-id="${h(a.id)}" data-assignment-card data-status="${h(a.status)}" data-lesson-id="${h(a.lesson_id || '')}" data-created-at="${createdAt}" data-search="${h(searchable)}">
      <div class="work-summary-head">
        <span class="work-detail"><button type="button" class="db-assignment-title" data-act="go" data-page="assignments" data-id="${h(a.id)}" aria-label="Mở bài tập ${h(a.title)}"><b>${h(a.title)}</b></button></span>
        <span class="work-summary-actions"><span class="pill prog">${questionCount ? questionCount + ' câu hỏi' : 'Chưa có câu hỏi'}</span> ${dbStatusPill(a.status)}${dbAssignmentPublishButton(a)}</span>
      </div><div class="db-work-meta">
        <span><small>Bài học</small><b>${h(dbLessonTitle(d, a.lesson_id) || 'Chưa gắn bài học')}</b></span>
        <span><small>Hạn nộp</small><b>${dbDateTime(a.due_at)}</b></span>
        <span><small>Trò chơi</small><b>${h(DB_ASSIGNMENT_GAME.title)}</b></span>
        <span><small>Bài nộp</small><b>${subs.length}/${total} đã nộp${waiting ? ` · ${waiting} chờ chấm` : ''}</b></span>
      </div>
      ${a.description ? `<p class="muted">${h(a.description)}</p>` : ''}
      ${blocksNextLesson && waiting ? `<div class="notice db-assignment-ungraded-notice">${ic('info', 16)}<div><b>${waiting} bài nộp đang chờ chấm.</b> Bài học tiếp theo chưa mở cho học sinh cho đến khi các bài tập trước được chấm và đạt ngưỡng.</div></div>` : ''}
    </article>`;
  });
  const filters = cards.length ? `<div class="db-filter-bar db-assignment-filters" role="search" aria-label="Tìm và lọc bài tập">
      <label class="sr" for="db-asg-search">Tìm bài tập</label><input id="db-asg-search" type="search" data-input="filterTeacherAssignments" placeholder="Tìm theo tên bài tập">
      ${dbAssignmentFilterMenu(d)}
      <select id="db-asg-status" data-change="filterTeacherAssignments" hidden><option value="">Mọi trạng thái</option><option value="PUBLISHED">Đã xuất bản</option><option value="DRAFT">Bản nháp</option></select>
      <select id="db-asg-lesson" data-change="filterTeacherAssignments" hidden><option value="">Mọi bài học</option><option value="__unlinked__">Chưa gắn bài học</option>${dbAssignmentSortedLessons(d.lessons).map((lesson) => `<option value="${h(lesson.id)}">${h(lesson.title)}</option>`).join('')}</select>
      <select id="db-asg-sort" data-change="filterTeacherAssignments" hidden><option value="newest">Mới nhất</option><option value="oldest">Cũ nhất</option></select>
    </div>
    <span class="sr" id="db-asg-filter-count" role="status">Đang hiển thị ${cards.length}/${cards.length} bài tập</span>` : '';
  return `<section class="panel" aria-labelledby="db-h-asg">
    <div class="db-info-top-right">${dbInfo('Mở từng thẻ bài tập để quản lý câu hỏi, bài nộp và kết quả đúng/sai.', 'Cách quản lý bài tập')}</div>
    <div class="row between db-assignment-heading"><div><h2 id="db-h-asg">Bài tập của lớp</h2><p class="lead">${d.assignments.length} bài tập</p></div>
      ${filters}
      ${dbBtn(ic('plus', 16) + 'Tạo bài tập', 'go', { page: 'assignments', edit: 'new' })}
    </div>
    ${cards.length ? `
    <div id="db-assignment-cards">${cards.join('')}</div>
    <div id="db-asg-filter-empty" class="db-assignment-filter-empty" hidden>${dbEmpty('Không tìm thấy bài tập phù hợp với tiêu chí tìm kiếm.')}</div>`
      : dbEmpty('Chưa có bài tập nào.')}
  </section>`;
}
function dbAssignmentLessonIds(d, a) {
  if (a.lesson_id) return [a.lesson_id];
  const objectiveIds = new Set(d.links.filter((link) => link.assignment_id === a.id).map((link) => link.objective_id));
  const lessonIds = [...new Set(d.objectives.filter((objective) => objectiveIds.has(objective.id)).map((objective) => objective.lesson_id))];
  return lessonIds.length === 1 ? lessonIds : [];
}
function dbAssignmentSortedLessons(lessons) {
  const lessonNumber = (lesson) => {
    const match = String(lesson.title || '').match(/(?:^|\s)Bài\s*(\d+)/i);
    return match ? Number(match[1]) : Infinity;
  };
  return [...(lessons || [])].sort((a, b) => {
    const aNumber = lessonNumber(a), bNumber = lessonNumber(b);
    if (aNumber !== bNumber) return aNumber - bNumber;
    return String(a.title || '').localeCompare(String(b.title || ''), 'vi', { numeric: true, sensitivity: 'base' });
  });
}
function dbAssignmentFilterMenu(d) {
  const option = (target, value, label, selected) => `<button type="button" class="db-assignment-filter-option${selected ? ' selected' : ''}" role="menuitemradio" aria-checked="${selected}" data-act="assignmentFilterOption" data-target="${target}" data-value="${h(value)}">${h(label)}<span aria-hidden="true">${selected ? '✓' : ''}</span></button>`;
  const lessonOptions = dbAssignmentSortedLessons(d.lessons).map((lesson) => option('db-asg-lesson', lesson.id, lesson.title, false)).join('');
  return `<div class="db-assignment-filter-menu-wrap">
    <button type="button" class="btn light icon-only db-assignment-filter-trigger" data-act="assignmentFilterMenu" aria-label="Lọc và sắp xếp bài tập" title="Lọc và sắp xếp" aria-haspopup="menu" aria-expanded="false" aria-controls="db-asg-filter-menu">
      <span class="db-assignment-filter-lines" aria-hidden="true"><i></i><i></i><i></i></span>
    </button>
    <div id="db-asg-filter-menu" class="db-assignment-filter-menu" role="menu" aria-label="Lọc và sắp xếp bài tập" hidden>
      <div class="db-assignment-filter-section" role="group" aria-label="Trạng thái">
        <b>Trạng thái</b>
        ${option('db-asg-status', '', 'Mọi trạng thái', true)}
        ${option('db-asg-status', 'PUBLISHED', 'Đã xuất bản', false)}
        ${option('db-asg-status', 'DRAFT', 'Bản nháp', false)}
      </div>
      <div class="db-assignment-filter-section" role="group" aria-label="Bài học">
        <b>Bài học</b>
        ${option('db-asg-lesson', '', 'Mọi bài học', true)}
        ${option('db-asg-lesson', '__unlinked__', 'Chưa gắn bài học', false)}
        ${lessonOptions}
      </div>
      <div class="db-assignment-filter-section" role="group" aria-label="Sắp xếp">
        <b>Sắp xếp</b>
        ${option('db-asg-sort', 'newest', 'Mới nhất', true)}
        ${option('db-asg-sort', 'oldest', 'Cũ nhất', false)}
      </div>
    </div>
  </div>`;
}
function dbAssignmentFilterCloseMenu(returnFocus = false) {
  const trigger = document.querySelector('.db-assignment-filter-trigger');
  const menu = document.getElementById('db-asg-filter-menu');
  if (!trigger || !menu || menu.hidden) return;
  menu.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
  if (returnFocus) trigger.focus();
}
function dbAssignmentFilterSyncMenu() {
  const targets = {
    'db-asg-status': document.getElementById('db-asg-status')?.value || '',
    'db-asg-lesson': document.getElementById('db-asg-lesson')?.value || '',
    'db-asg-sort': document.getElementById('db-asg-sort')?.value || 'newest',
  };
  document.querySelectorAll('.db-assignment-filter-option').forEach((option) => {
    const selected = targets[option.dataset.target] === option.dataset.value;
    option.classList.toggle('selected', selected);
    option.setAttribute('aria-checked', String(selected));
    option.lastElementChild.textContent = selected ? '✓' : '';
  });
}
DB_ACT.assignmentFilterMenu = (el) => {
  const menu = document.getElementById('db-asg-filter-menu');
  if (!menu) return;
  const open = menu.hidden;
  menu.hidden = !open;
  el.setAttribute('aria-expanded', String(open));
  if (open) menu.querySelector('.db-assignment-filter-option')?.focus();
};
DB_ACT.assignmentFilterOption = (el) => {
  const select = document.getElementById(el.dataset.target);
  if (!select) return;
  select.value = el.dataset.value;
  dbAssignmentFilterSyncMenu();
  DB_ACT.filterTeacherAssignments();
};
document.addEventListener('click', (event) => {
  if (!event.target.closest('.db-assignment-filter-menu-wrap')) dbAssignmentFilterCloseMenu();
});
DB_ACT.filterTeacherAssignments = () => {
  const list = document.getElementById('db-assignment-cards');
  if (!list) return;
  const query = dbSearchKey(document.getElementById('db-asg-search')?.value || '').trim();
  const status = document.getElementById('db-asg-status')?.value || '';
  const lessonId = document.getElementById('db-asg-lesson')?.value || '';
  const sort = document.getElementById('db-asg-sort')?.value || 'newest';
  const cards = [...list.querySelectorAll('[data-assignment-card]')];
  cards.sort((a, b) => {
    const difference = Number(a.dataset.createdAt) - Number(b.dataset.createdAt);
    return sort === 'oldest' ? difference : -difference;
  }).forEach((card) => list.append(card));
  let visible = 0;
  cards.forEach((card) => {
    const matches = (!status || card.dataset.status === status)
      && (!lessonId || (lessonId === '__unlinked__' ? !card.dataset.lessonId : card.dataset.lessonId === lessonId))
      && (!query || card.dataset.search.includes(query));
    card.hidden = !matches;
    if (matches) visible++;
  });
  const count = document.getElementById('db-asg-filter-count');
  if (count) count.textContent = `Đang hiển thị ${visible}/${cards.length} bài tập`;
  const empty = document.getElementById('db-asg-filter-empty');
  if (empty) empty.hidden = visible > 0;
  dbAssignmentFilterSyncMenu();
};

function dbAssignmentForm(d, a) {
  if (DB.arg.edit !== 'new' && !a) return `<section class="panel">${dbEmpty('Không tìm thấy bài tập cần sửa.')}</section>`;
  const picked = new Set(a ? d.links.filter((x) => x.assignment_id === a.id).map((x) => x.objective_id) : []);
  const defDue = new Date(dbNow() + 7 * 86400000); defDue.setHours(23, 59, 0, 0);
  const linkedQuestions = new Set(a ? d.assignmentQuestions.filter((x) => x.assignment_id === a.id).map((x) => x.question_id) : []);
  const questionBank = a ? d.questions : d.questions.filter((q) => !linkedQuestions.has(q.id));
  const locked = a && d.submissions.some((s) => s.assignment_id === a.id);
  const initialStep = a && Number(DB.arg.step) === 2 ? 2 : 1;
  const minimum = new Date(dbNow()).toISOString();
  /* Bài học của từng câu hỏi = bài học chứa các mục tiêu mà câu đó gắn. Câu chưa gắn mục tiêu thì không rõ thuộc bài nào. */
  const objById = dbById(d.objectives), qlinksBy = dbGroup(d.qlinks || [], 'question_id');
  const objectivesOfQ = (qid) => (qlinksBy[qid] || []).map((link) => objById[link.objective_id]).filter(Boolean);
  const lessonsOfQ = (qid) => [...new Set((qlinksBy[qid] || []).map((x) => objById[x.objective_id]).filter(Boolean).map((o) => o.lesson_id))];
  const initLesson = a && a.lesson_id ? a.lesson_id : '';
  const unlockThreshold = Math.round(dbAssignmentUnlockThreshold(a) * 100);
  const infoSection = (title, text) => `<section class="db-assignment-info-section"><h3>${h(title)}</h3><p>${h(text)}</p></section>`;
  const assignmentInfo = `<details class="db-info db-assignment-info">
    <summary aria-label="${a ? 'Thông tin về bài tập' : 'Hướng dẫn tạo bài tập'}" title="${a ? 'Thông tin về bài tập' : 'Hướng dẫn tạo bài tập'}">${ic('info', 18)}</summary>
    <div class="db-info-popover" role="note">
      ${infoSection(a ? 'Khi chỉnh sửa' : 'Khi tạo bài tập', a
        ? 'Cập nhật thông tin và câu hỏi. Học sinh chỉ thấy bài sau khi xuất bản. Kết quả được ghi nhận theo số câu đúng; tự luận ngắn do giáo viên đánh dấu đúng hoặc sai.'
        : 'Chọn câu hỏi từ ngân hàng hoặc nhập từ Excel, CSV, Word; xem lại trước khi tạo bản nháp. Học sinh làm bài theo trò chơi Đấu trường tri thức.')}
      ${infoSection('Nhập câu hỏi từ tệp', 'Xem trước câu hỏi trong tệp. Khi lưu bài tập, câu mới sẽ được thêm vào ngân hàng; câu đã có sẽ được gắn vào bài mà không tạo bản sao.')}
      <section class="db-assignment-info-section">
        <h3>Tư liệu đính kèm</h3>
        <p>Hỗ trợ ảnh, âm thanh, video và tài liệu phổ biến.</p>
        <div class="db-assignment-info-limits"><span>Tối đa 8 tệp</span><span>50 MB mỗi câu hỏi</span></div>
        <p>Hình ảnh, âm thanh và video hiển thị phía trên các lựa chọn A/B/C/D.</p>
      </section>
    </div>
  </details>`;
  const bankRows = questionBank.map((q) => {
    const ls = lessonsOfQ(q.id);
    return { q, ls, objectives: objectivesOfQ(q.id), hide: !linkedQuestions.has(q.id) && !!(initLesson && ls.length && !ls.includes(initLesson)) };
  });
  const visibleBankRows = locked ? bankRows.filter((row) => linkedQuestions.has(row.q.id)) : bankRows;
  const shownInit = visibleBankRows.filter((r) => !r.hide).length;
  const sourceChoices = !a ? `<fieldset class="db-create-source-fieldset">
      <legend class="db-label">Chọn nguồn câu hỏi</legend>
      <div class="db-create-source db-create-source-compact">
        <label class="db-create-source-card"><input type="radio" name="content_source" value="BANK" checked data-change="assignmentSource"><span><b>Ngân hàng câu hỏi</b><small>Chọn các câu hỏi đã có trong ngân hàng của lớp.</small></span></label>
        <label class="db-create-source-card"><input type="radio" name="content_source" value="FILE" data-change="assignmentSource"><span><b>Tải tệp Excel hoặc Word</b><small>Nhập câu hỏi từ tệp, xem trước rồi thêm vào bài tập.</small></span></label>
      </div>
    </fieldset>` : '';
  const fileSource = `<section class="db-assignment-source" ${!a ? 'data-assignment-source-panel="FILE" hidden' : ''}>
      <h3>Nhập câu hỏi từ Excel hoặc Word</h3>
      <label class="db-label" for="db-af-file">Tệp câu hỏi (.xlsx, .xls, .csv, .docx)</label>
      <div class="db-import-controls">
        <input id="db-af-file" class="db-input-file" type="file" accept=".xlsx,.xls,.csv,.docx" data-change="assignmentImportFileChange" aria-label="Chọn tệp câu hỏi Excel hoặc Word" ${locked ? 'disabled' : ''}>
        <div class="row db-source-actions">
          ${dbQuestionTemplateMenu(locked)}
        </div>
      </div>
      <div class="muted db-hint" id="db-af-file-preview" role="status">Chưa chọn tệp.</div>
    </section>`;
  return `${a ? dbAssignmentBreadcrumb(a, 'Chỉnh sửa') : ''}<section class="panel" aria-labelledby="db-h-af">
    <div class="row between"><h2 id="db-h-af">${a ? 'Sửa bài tập' : 'Tạo bài tập'}</h2>${assignmentInfo}</div>
    <form class="db-assignment-wizard" data-act="saveAssignment" data-id="${h(a ? a.id : '')}" data-editing-assignment="${a ? 'true' : 'false'}" data-step="${initialStep}" data-content-source="BANK" novalidate>
      ${dbAssignmentSteps(initialStep, !!a)}
      <section id="db-assignment-step-panel-1" class="db-assignment-step-panel" data-assignment-step-panel="1" role="tabpanel" aria-labelledby="db-assignment-step-tab-1" aria-label="Thiết lập bài tập" ${initialStep !== 1 ? 'hidden' : ''}>
        ${dbField('Tên bài tập', 'db-af-title', `<input id="db-af-title" name="title" maxlength="200" value="${h(a ? a.title : '')}" data-input="assignmentTitleInput" aria-describedby="db-af-title-error" required><div id="db-af-title-error" class="db-inline-field-error" role="status" aria-live="polite" hidden></div>`)}
        ${dbField('Yêu cầu / hướng dẫn (không phải câu hỏi)', 'db-af-desc', `<textarea id="db-af-desc" name="description" rows="1" maxlength="5000">${h(a ? a.description : '')}</textarea>`)}
        <div class="db-form-grid">
          ${dbField('Bài học', 'db-af-lesson', `<select id="db-af-lesson" name="lesson_id" data-change="assignmentLessonPick" data-apply><option value="">Không gắn bài học</option>${dbAssignmentSortedLessons(d.lessons).map((l) => `<option value="${h(l.id)}" ${a && a.lesson_id === l.id ? 'selected' : ''}>${h(l.title)}</option>`).join('')}</select>`)}
          ${dbField('Hạn nộp', 'db-af-due', dbDatetimeField('db-af-due', 'due', a ? a.due_at : defDue.toISOString(), '', minimum))}
        </div>
        <div class="field db-assignment-threshold-field">
          <label for="db-af-unlock-threshold">Ngưỡng nắm vững để mở bài học tiếp theo (%)</label>
          <input id="db-af-unlock-threshold" name="unlock_mastery_threshold" type="number" min="0" max="100" step="0.1" value="${unlockThreshold}" required>
          <div class="muted db-hint">Dùng cho bài học kế tiếp. Bài tập cần gắn với bài học hoặc mục tiêu của bài; mọi bài tập đã giao ở bài trước phải được chấm và đạt ngưỡng riêng.</div>
        </div>
        <div class="db-form-grid db-late-grid">
          <div class="field"><label class="db-check"><input type="checkbox" id="db-af-late" name="allow_late" ${a && a.allow_late ? 'checked' : ''}> Cho phép nộp muộn</label></div>
          ${dbField('Nhận bài muộn đến', 'db-af-lateclose', dbDatetimeField('db-af-lateclose', 'late_close', a ? a.late_close_at : '', '', minimum), 'Chỉ dùng khi cho phép nộp muộn; phải sau hạn nộp.')}
        </div>
        <div class="field db-assignment-threshold-field">
          <label for="db-af-post-deadline-attempts">Số lượt làm thêm sau khi hết hạn nhận bài</label>
          <input id="db-af-post-deadline-attempts" name="post_deadline_attempts" type="number" min="0" step="1" value="${h(a ? a.post_deadline_attempts : 0)}" required>
          <div class="muted db-hint">Các lượt này được hệ thống chấm tự động nhưng không tính vào kết quả tổng quan, phân tích học tập hoặc thông báo chấm bài. Nhập 0 để không cho làm thêm.</div>
        </div>
        ${a ? `<div class="field"><span class="db-label">Mục tiêu được đánh giá qua bài tập này</span>${dbObjectivePicker(d, 'objectives', picked, null, { fold: true, open: a.lesson_id })}</div>` : ''}
      </section>
      <section id="db-assignment-step-panel-2" class="db-assignment-step-panel" data-assignment-step-panel="2" role="tabpanel" aria-labelledby="db-assignment-step-tab-2" aria-label="Chọn câu hỏi" ${initialStep !== 2 ? 'hidden' : ''}>
        ${sourceChoices}
        ${fileSource}
        ${!a ? '<p class="muted db-hint">Mục tiêu bài tập được tự tổng hợp từ các câu hỏi đã nhập hoặc chọn. Câu chưa gắn mục tiêu vẫn dùng được nhưng không tạo bằng chứng học tập.</p>' : ''}
        <section class="panel ab-sec db-asg-bank" aria-labelledby="db-h-af-bank" ${!a ? 'data-assignment-source-panel="BANK"' : ''}>
          <div class="ab-sec-head"><h3 id="db-h-af-bank">Câu hỏi trong bài tập</h3><span class="ab-sum">${linkedQuestions.size} đã thêm · ${Math.max(0, questionBank.length - linkedQuestions.size)} có thể chọn</span></div>
          ${locked ? `<div class="notice">${ic('lock', 16)}<div>Bài đã có học sinh nộp nên danh sách câu hỏi bị khóa để bảo đảm công bằng.</div></div>` : ''}
          ${visibleBankRows.length ? `<details class="db-bankfold" open>
            <summary><span class="db-bankfold-title">Ngân hàng câu hỏi</span><span class="pill plain db-bankfold-count">${linkedQuestions.size} câu được chọn</span></summary>
            <div class="row db-filter ab-tools">
              <label class="sr" for="db-af-q-search">Tìm trong ngân hàng</label><input id="db-af-q-search" type="search" data-input="filterAssignmentBank" placeholder="Tìm theo nội dung">
              ${dbAssignmentBankFilterMenu(d.lessons, initLesson)}
              <select id="db-af-q-lesson" data-change="filterAssignmentBank" hidden><option value="">Mọi bài học</option><option value="__unlinked__" ${initLesson === '__unlinked__' ? 'selected' : ''}>Chưa gắn bài học</option>${dbAssignmentSortedLessons(d.lessons).map((l) => `<option value="${h(l.id)}" ${initLesson === l.id ? 'selected' : ''}>${h(l.title)}</option>`).join('')}</select>
              <select id="db-af-q-kind" data-change="filterAssignmentBank" hidden><option value="">Mọi dạng</option>${Object.entries(DB_QKIND).map(([k, v]) => `<option value="${h(k)}">${h(v)}</option>`).join('')}</select>
              <select id="db-af-q-difficulty" data-change="filterAssignmentBank" hidden><option value="">Mọi mức độ</option>${Object.entries(DB_QDIFF).map(([k, v]) => `<option value="${h(k)}">${h(v)}</option>`).join('')}</select>
            </div>
            <p class="muted db-hint" id="db-af-q-shown" role="status">Đang hiển thị ${shownInit}/${visibleBankRows.length} câu. Câu chưa gắn mục tiêu luôn được hiển thị.</p>
            <div class="db-assignment-bank-actions"><button type="button" class="btn light mini" data-act="assignmentPickAll" title="Chọn tất cả câu hỏi đang hiển thị theo bộ lọc" ${locked ? 'disabled' : ''}>Chọn tất cả câu hỏi</button></div>
            <div class="tablewrap db-assignment-bank-table-wrap"><table class="db-assignment-bank-table">
              <caption class="sr">Chọn câu hỏi từ ngân hàng</caption>
              <thead><tr><th scope="col">Chọn</th><th scope="col">Câu hỏi</th><th scope="col">Mục tiêu</th><th scope="col">Mức độ</th><th scope="col">Loại</th><th scope="col">Thao tác</th></tr></thead>
              <tbody id="db-af-question-bank">${visibleBankRows.map(({ q, ls, objectives, hide }) => `<tr data-assignment-bank-item data-qkind="${h(q.kind)}" data-qdiff="${h(q.difficulty)}" data-qlessons="${h(ls.join(' '))}" data-qtext="${h(((q.content || '') + ' ' + objectives.map((o) => `${dbFormatObjectiveCode(o.code)} ${o.description || ''}`).join(' ')).toLocaleLowerCase())}" ${hide ? 'hidden' : ''}>
                <td><label class="db-assignment-bank-check"><input type="checkbox" name="pick" data-multi value="${h(q.id)}" data-change="assignmentPickCount" data-apply ${linkedQuestions.has(q.id) ? 'checked' : ''} ${locked ? 'disabled' : ''}><span class="sr">Chọn câu hỏi: ${h(q.content || '')}</span></label></td>
                <td><span class="db-assignment-bank-question">${h(q.content || '')}</span></td>
                <td>${objectives.length ? `<div class="db-assignment-bank-objectives">${objectives.map((o) => `<span title="${h(o.description)}"><b>${h(o.code ? dbFormatObjectiveCode(o.code) : 'Mục tiêu')}</b>${o.code && o.description ? ' · ' : ''}${h(o.description || '')}</span>`).join('')}</div>` : '<span class="muted">Chưa gắn mục tiêu</span>'}</td>
                <td>${h(DB_QDIFF[q.difficulty] || q.difficulty)}</td><td>${h(DB_QKIND[q.kind] || q.kind)}</td>
                <td>${dbBtn('Sửa', 'go', { page: 'questions', edit: q.id }, 'light mini')}</td>
              </tr>`).join('')}</tbody>
            </table></div>
          </details>` : dbEmpty(questionBank.length ? 'Không có câu hỏi đang được gắn với bài tập.' : 'Ngân hàng chưa có câu hỏi. Hãy nhập câu hỏi từ tệp hoặc thêm câu hỏi vào ngân hàng trước.')}
        </section>
      </section>
      <section id="db-assignment-step-panel-3" class="db-assignment-step-panel" data-assignment-step-panel="3" role="tabpanel" aria-labelledby="db-assignment-step-tab-3 db-h-af-preview" hidden>
        <h3 id="db-h-af-preview">Xem trước bài tập</h3>
        <div class="db-assignment-create-preview"></div>
      </section>
      ${dbFormError()}
      <div class="row db-form-actions">${dbBtn('Hủy', 'go', { page: 'assignments' }, 'light')}${a ? '<button type="submit" class="btn">Lưu thay đổi</button>' : `<button type="button" class="btn light" data-act="assignmentStep" data-dir="-1" ${initialStep === 1 ? 'hidden' : ''}>Quay lại</button><button type="button" class="btn" data-act="assignmentStep" data-dir="1" ${initialStep === 3 ? 'hidden' : ''}>Tiếp tục</button><button type="submit" class="btn" data-assignment-submit hidden>Thêm</button>`}</div>
    </form>
  </section>`;
}
function dbAssignmentBankFilterMenu(lessons, initLesson) {
  const menuId = 'db-af-filter-menu';
  const section = (target, heading, options) => `<div class="db-question-filter-section" role="group" aria-label="${h(heading)}">
        <b>${h(heading)}</b>${options.map(([value, text], index) => {
          const selected = value === (target === 'db-af-q-lesson' ? initLesson || '' : '');
          return `<button type="button" class="db-question-filter-option${selected ? ' selected' : ''}" role="menuitemradio" aria-checked="${selected}" data-act="assignmentBankFilterOption" data-target="${target}" data-value="${h(value)}" data-label="${h(text)}">${h(text)}<span aria-hidden="true">${selected ? '✓' : ''}</span></button>`;
        }).join('')}
      </div>`;
  return `<div class="db-question-filter-menu-wrap">
    <button type="button" class="btn light icon-only db-question-filter-trigger" data-act="questionFilterMenu" data-menu="${menuId}" aria-label="Lọc câu hỏi trong ngân hàng" title="Lọc câu hỏi trong ngân hàng" aria-haspopup="menu" aria-expanded="false" aria-controls="${menuId}">
      <span class="db-question-filter-lines" aria-hidden="true"><i></i><i></i><i></i></span>
    </button>
    <div id="${menuId}" class="db-question-filter-menu" role="menu" aria-label="Lọc câu hỏi trong ngân hàng" hidden>
      ${section('db-af-q-lesson', 'Bài học', [['', 'Mọi bài học'], ['__unlinked__', 'Chưa gắn bài học'], ...dbAssignmentSortedLessons(lessons).map((l) => [l.id, l.title])])}
      ${section('db-af-q-kind', 'Dạng câu hỏi', [['', 'Mọi dạng'], ...Object.entries(DB_QKIND)])}
      ${section('db-af-q-difficulty', 'Mức độ', [['', 'Mọi mức độ'], ...Object.entries(DB_QDIFF)])}
    </div>
  </div>`;
}
function dbAssignmentBankFilterSyncMenus() {
  document.querySelectorAll('#db-af-filter-menu .db-question-filter-option').forEach((option) => {
    const select = document.getElementById(option.dataset.target);
    const selected = option.dataset.value === (select?.value || '');
    option.classList.toggle('selected', selected);
    option.setAttribute('aria-checked', String(selected));
    option.lastElementChild.textContent = selected ? '✓' : '';
  });
}
DB_ACT.assignmentBankFilterOption = (el) => {
  const select = document.getElementById(el.dataset.target);
  if (!select) return;
  select.value = el.dataset.value;
  dbAssignmentBankFilterSyncMenus();
  DB_ACT.filterAssignmentBank();
};
DB_ACT.filterAssignmentBank = () => {
  const kind = document.getElementById('db-af-q-kind')?.value || '';
  const difficulty = document.getElementById('db-af-q-difficulty')?.value || '';
  const lesson = document.getElementById('db-af-q-lesson')?.value || '';
  const query = (document.getElementById('db-af-q-search')?.value || '').trim().toLocaleLowerCase();
  const rows = [...document.querySelectorAll('#db-af-question-bank [data-assignment-bank-item]')];
  let shown = 0;
  rows.forEach((row) => {
    const ls = (row.dataset.qlessons || '').split(' ').filter(Boolean);
    const lessonMatches = !lesson || (lesson === '__unlinked__' ? !ls.length : !ls.length || ls.includes(lesson));
    const miss = (kind && row.dataset.qkind !== kind) || (difficulty && row.dataset.qdiff !== difficulty)
      || (query && !row.dataset.qtext.includes(query)) || !lessonMatches;
    row.hidden = !!miss;
    if (!miss) shown++;
  });
  const note = document.getElementById('db-af-q-shown');
  if (note) note.textContent = `Đang hiển thị ${shown}/${rows.length} câu. Câu chưa gắn mục tiêu luôn được hiển thị.`;
  dbAssignmentBankFilterSyncMenus();
};
/* Đổi ô "Bài học": đồng bộ bộ lọc ngân hàng, mở nhóm mục tiêu của bài đó và thu gọn các nhóm còn lại. */
DB_ACT.assignmentLessonPick = async (el, ev) => {
  const form = el.closest('form');
  if (!form) return;
  if (ev) { const bank = form.querySelector('#db-af-q-lesson'); if (bank) bank.value = el.value; }
  if (el.value) form.querySelectorAll('.db-objgrp').forEach((g) => { g.open = g.dataset.lesson === el.value; });
  DB_ACT.filterAssignmentBank();
  const fileInput = form.querySelector('#db-af-file');
  if (fileInput && fileInput.files && fileInput.files[0]) await DB_ACT.assignmentImportPreview(fileInput);
};
DB_ACT.assignmentSource = (el) => {
  const form = el.closest('form');
  if (!form) return;
  form.dataset.contentSource = el.value;
  form.querySelectorAll('[data-assignment-source-panel]').forEach((panel) => { panel.hidden = panel.dataset.assignmentSourcePanel !== el.value; });
};
function dbQuestionQualityConfirm(quality, options) {
  dbOpenDialog({
    title: 'Bộ câu hỏi chưa đạt tiêu chí khuyến nghị',
    body: `<p class="muted">${h(options.note)}</p><ul class="muted">${quality.warnings.map((warning) => `<li>${h(warning)}</li>`).join('')}</ul>`,
    okLabel: options.okLabel,
    cancelLabel: options.cancelLabel || 'Quay lại',
    preservePage: true,
    onOk: options.onOk,
  });
}
function dbAdvanceAssignmentStep(form, next) {
  form.dataset.step = String(next);
  form.querySelectorAll('[data-assignment-step-panel]').forEach((panel) => { panel.hidden = Number(panel.dataset.assignmentStepPanel) !== next; });
  form.querySelectorAll('.db-assignment-step-tabs [role="tab"]').forEach((item, index) => {
    const step = index + 1, currentStep = step === next;
    item.setAttribute('aria-selected', String(currentStep));
    if (currentStep) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  });
  const back = form.querySelector('[data-dir="-1"]'), forward = form.querySelector('[data-dir="1"]'), submit = form.querySelector('[data-assignment-submit]');
  if (back) back.hidden = next === 1;
  if (forward) forward.hidden = next === 3;
  if (submit) submit.hidden = next !== 3;
  if (next === 3) {
    const preview = form.querySelector('.db-assignment-create-preview');
    if (preview) preview.innerHTML = dbAssignmentCreatePreview(form);
  }
  const heading = form.querySelector(`[data-assignment-step-panel="${next}"] h3`);
  if (heading) heading.focus({ preventScroll: true });
  else if (next === 1) form.querySelector('#db-af-title')?.focus({ preventScroll: true });
}
DB_ACT.assignmentStep = async (el) => {
  const form = el.closest('form');
  if (!form) return;
  const current = Number(form.dataset.step) || 1;
  const requested = Number(el.dataset.step);
  const next = Number.isInteger(requested) ? requested : current + Number(el.dataset.dir || 0);
  if (next < 1 || next > 3) return;
  if (next > current && current === 1 && form.dataset.editingAssignment !== 'true') {
    const title = String(form.elements.namedItem('title')?.value || '').trim();
    const due = dbFromLocalInput(form.elements.namedItem('due')?.value);
    if (!title) { toast('Nhập tên bài tập trước khi tiếp tục.'); form.querySelector('#db-af-title')?.focus(); return; }
    if (!due) { toast('Chọn hạn nộp hợp lệ trước khi tiếp tục.'); form.querySelector('#db-af-due')?.focus(); return; }
    if (new Date(due) < new Date(dbNow())) { toast('Hạn nộp không được ở quá khứ.'); form.querySelector('#db-af-due')?.focus(); return; }
    if (form.querySelector('[name="allow_late"]')?.checked) {
      const lateClose = dbFromLocalInput(form.elements.namedItem('late_close')?.value);
      if (new Date(lateClose) < new Date(dbNow())) { toast('Thời điểm ngừng nhận bài muộn không được ở quá khứ.'); form.querySelector('#db-af-lateclose')?.focus(); return; }
      if (!lateClose || new Date(lateClose) <= new Date(due)) { toast('Thời điểm ngừng nhận bài muộn phải sau hạn nộp.'); form.querySelector('#db-af-lateclose')?.focus(); return; }
    }
  }
  if (next === 3) {
    const source = form.dataset.contentSource || form.querySelector('[name="content_source"]:checked')?.value || 'BANK';
    const importPreview = form._questionImportPreview;
    const reusedQuestionIds = new Set();
    const fileQuestions = importPreview ? [
      ...importPreview.parsed.map((item) => item.row),
      ...(importPreview.duplicates || []).flatMap((item) => {
        if (!item.questionId || reusedQuestionIds.has(item.questionId)) return [];
        reusedQuestionIds.add(item.questionId);
        const question = DB.data.questions.find((candidate) => candidate.id === item.questionId);
        return question ? [question] : [];
      }),
    ] : [];
    const selectedQuestions = [...form.querySelectorAll('input[name="pick"]:checked')]
      .map((input) => DB.data.questions.find((question) => question.id === input.value)).filter(Boolean);
    const questions = source === 'FILE' ? fileQuestions : [...selectedQuestions, ...fileQuestions];
    const quality = dbQuestionQualityReport(questions);
    if (!quality.meets) {
      dbQuestionQualityConfirm(quality, {
        note: 'Bạn vẫn có thể tiếp tục xem trước và tạo bài tập nháp.',
        okLabel: 'Tiếp tục xem trước',
        onOk: () => {
          dbAdvanceAssignmentStep(form, next);
          dbCloseDialog();
          return false;
        },
      });
      return;
    }
  }
  dbAdvanceAssignmentStep(form, next);
};
DB_ACT.assignmentImportFile = async (el) => {
  const form = el.closest('form'), input = form && form.querySelector('#db-af-file');
  if (!input || !input.files?.[0]) {
    toast('Chọn tệp câu hỏi trước khi xem và nhập.');
    input?.focus();
    return;
  }
  await DB_ACT.assignmentImportPreview(input);
  const result = form._questionImportPreview;
  const reusable = (result?.duplicates || []).some((item) => item.questionId);
  if (!result || (!result.parsed.length && !reusable)) {
    toast('Tệp không có câu hỏi mới hoặc câu đã có trong ngân hàng để thêm vào bài tập.');
    return;
  }
  await DB_ACT.assignmentStep({ closest: () => form, dataset: { dir: '1' } });
};
DB_ACT.assignmentImportFileChange = (input) => {
  if (input.files?.[0]) return DB_ACT.assignmentImportFile(input);
};
DB_ACT.assignmentImportPreview = async (el) => {
  const form = el.form, preview = form && form.querySelector('#db-af-file-preview');
  const file = el.files && el.files[0];
  if (!preview) return;
  const previewSequence = String((Number(form.dataset.importPreviewSequence) || 0) + 1);
  form.dataset.importPreviewSequence = previewSequence;
  if (!file) {
    form._questionImportPreview = null;
    preview.textContent = 'Chưa chọn tệp.';
    return;
  }
  const lessonId = form.querySelector('#db-af-lesson')?.value;
  preview.textContent = 'Đang đọc tệp…';
  let result;
  try {
    result = await dbReadQuestionImport(file, lessonId);
  } catch (error) {
    if (form.dataset.importPreviewSequence !== previewSequence || form.querySelector('#db-af-file')?.files?.[0] !== file) return;
    form._questionImportPreview = null;
    preview.textContent = 'Không thể đọc tệp.';
    throw error;
  }
  if (form.dataset.importPreviewSequence !== previewSequence || form.querySelector('#db-af-file')?.files?.[0] !== file) return;
  form._questionImportPreview = result;
  preview.innerHTML = `<b>${h(file.name)}</b>${dbQuestionImportPreviewHtml(result, true, true)}`;
  form.dataset.importFileName = file.name;
  form.dataset.importFileSize = String(file.size);
  form.dataset.importFileModified = String(file.lastModified);
};
/* Cập nhật số mục tiêu đã chọn trên tiêu đề nhóm. */
DB_ACT.objGroupCount = (el) => {
  const g = el.closest('.db-objgrp');
  if (!g) return;
  const n = g.querySelectorAll('input[type="checkbox"]:checked').length, pill = g.querySelector('.db-objgrp-count');
  pill.textContent = n + '/' + pill.dataset.total + ' đã chọn';
  pill.classList.toggle('prog', n > 0);
  pill.classList.toggle('plain', n === 0);
  g.classList.toggle('has-picked', n > 0);
};
/* Đếm số câu đã tick trên tiêu đề khối ngân hàng. */
DB_ACT.assignmentPickCount = (el) => {
  const box = el.closest('.db-bankfold');
  if (!box) return;
  const n = box.querySelectorAll('input[name="pick"]:checked').length, pill = box.querySelector('.db-bankfold-count');
  pill.textContent = n + ' câu được chọn';
  pill.classList.toggle('prog', n > 0);
  pill.classList.toggle('plain', n === 0);
};
DB_ACT.assignmentPickAll = (el) => {
  const box = el.closest('.db-bankfold');
  if (!box) return;
  box.querySelectorAll('[data-assignment-bank-item]:not([hidden]) input[name="pick"]:not(:disabled)')
    .forEach((input) => { input.checked = true; });
  DB_ACT.assignmentPickCount(el);
};
DB_ACT.assignmentTitleInput = (input) => {
  const error = input.closest('.field')?.querySelector('#db-af-title-error');
  if (!error) return;
  const duplicate = dbHasDuplicateTitle(DB.data?.assignments, input.value, input.form?.dataset.id || '');
  error.textContent = duplicate ? 'Tên bài tập này đã tồn tại trong lớp đang quản lý. Hãy chọn tên khác.' : '';
  error.hidden = !duplicate;
  if (duplicate) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
};
DB_ACT.saveAssignment = (form) => dbRun(form, async (v) => {
  const id = form.dataset.id;
  const isNewAssignment = !id || form.dataset.newFlow === '1';
  if (!id && form.dataset.step !== '3') throw new Error('Hoàn tất bước xem trước trước khi tạo bài tập.');
  const source = isNewAssignment ? (form.dataset.contentSource || v.content_source || 'BANK') : 'BANK';
  if (!v.title) throw new Error('Nhập tên bài tập.');
  dbEnsureUniqueTitle(DB.data.assignments, v.title, 'bài tập', id);
  if (String(v.unlock_mastery_threshold ?? '').trim() === '') throw new Error('Nhập ngưỡng nắm vững để mở bài học tiếp theo.');
  const unlockThreshold = Number(v.unlock_mastery_threshold);
  if (!Number.isFinite(unlockThreshold) || unlockThreshold < 0 || unlockThreshold > 100) {
    throw new Error('Ngưỡng nắm vững phải là số từ 0 đến 100%.');
  }
  const postDeadlineAttempts = Number(v.post_deadline_attempts);
  if (!Number.isSafeInteger(postDeadlineAttempts) || postDeadlineAttempts < 0) {
    throw new Error('Số lượt làm thêm phải là số nguyên không âm.');
  }
  const due = dbFromLocalInput(v.due);
  if (!due) throw new Error('Chọn hạn nộp.');
  const existingAssignment = id && DB.data.assignments.find((assignment) => assignment.id === id);
  const dueUnchanged = existingAssignment && new Date(existingAssignment.due_at).getTime() === new Date(due).getTime();
  if (new Date(due) < new Date(dbNow()) && !dueUnchanged) throw new Error('Hạn nộp không được ở quá khứ.');
  let importDraft = null;
  let lateClose = null;
  if (v.allow_late) {
    lateClose = dbFromLocalInput(v.late_close);
    if (!lateClose) throw new Error('Chọn thời điểm ngừng nhận bài muộn.');
    const lateCloseUnchanged = existingAssignment && existingAssignment.late_close_at
      && new Date(existingAssignment.late_close_at).getTime() === new Date(lateClose).getTime();
    if (new Date(lateClose) < new Date(dbNow()) && !lateCloseUnchanged) throw new Error('Thời điểm ngừng nhận bài muộn không được ở quá khứ.');
    if (new Date(lateClose) <= new Date(due)) throw new Error('Thời điểm ngừng nhận bài muộn phải sau hạn nộp.');
  }
  // Tệp được phân tích trước khi ghi bài; sau đó ID câu hỏi được giữ trên form để lần thử lại
  // không tạo bản sao nếu một bước ghi tiếp theo thất bại giữa chừng.
  const selectedImportFile = form.querySelector('#db-af-file')?.files?.[0];
  if (source === 'FILE' || (id && selectedImportFile)) {
    const file = selectedImportFile;
    if (!file) throw new Error('Chọn tệp câu hỏi Excel hoặc Word trước khi lưu.');
    importDraft = await dbReadQuestionImport(file, v.lesson_id);
    if (!importDraft.parsed.length && !(importDraft.duplicates || []).some((item) => item.questionId)) {
      throw new Error('Tệp không có câu hỏi mới hoặc câu đã có trong ngân hàng để thêm vào bài tập.');
    }
  }
  const reusedQuestions = importDraft
    ? [...new Set((importDraft.duplicates || []).map((item) => item.questionId).filter(Boolean))].map((questionId) => ({ id: questionId }))
    : [];
  const importQuestionItems = importDraft ? dbQuestionImportPreviewItems(form, importDraft.parsed) : null;
  const course = await dbEnsureCourse();
  const sharedFilesBefore = await dbSharedResourceFiles(DB.classId);
  const row = {
    title: v.title,
    description: v.description || '',
    lesson_id: v.lesson_id || null,
    due_at: due,
    allow_late: !!v.allow_late,
    late_close_at: lateClose,
    post_deadline_attempts: postDeadlineAttempts,
    unlock_mastery_threshold: unlockThreshold / 100,
  };
  let a;
  // Ghi bài trước để có ID gắn câu hỏi/mục tiêu; các liên kết được đồng bộ ở những bước sau.
  if (id) { a = await dbCall(EducMindDB.updateAssignment(id, { ...row, topic_id: null })); }
  else a = await dbCall(EducMindDB.createAssignment({ ...row, course_id: course.id, max_score: 1 }));
  form.dataset.id = a.id;
  if (isNewAssignment) {
    form.dataset.newFlow = '1';
    form.dataset.contentSource = source;
  }
  const questionIds = source === 'BANK' ? [...new Set([].concat(v.pick || []).filter(Boolean))] : [];
  let addedQuestions = 0;
  let imported = [];
  if (importDraft) {
    const file = form.querySelector('#db-af-file')?.files?.[0];
    const importKey = file ? [file.name, file.size, file.lastModified].join('|') : '';
    if (importDraft.parsed.length) {
      form._uploadedQuestionMediaKeys ||= new Set();
      form._questionImportMediaState ||= new Map();
      let mediaState = form._questionImportMediaState.get(importKey);
      let importedIds = [];
      if (form.dataset.importKey === importKey) {
        try { importedIds = JSON.parse(form.dataset.importedQuestionIds || '[]'); } catch (_) { importedIds = []; }
      }
      if (importedIds.length === importDraft.parsed.length) imported = importedIds.map((questionId) => ({ id: questionId }));
      else {
        imported = await dbCall(EducMindDB.createQuestions(importQuestionItems.map((item) => ({
          ...item.row,
          source_type: 'IMPORTED',
          source_file_name: file.name,
          imported_at: new Date().toISOString(),
        }))));
        if (imported.length !== importDraft.parsed.length) throw new Error('Máy chủ không trả đủ mã câu hỏi đã nhập; hãy tải lại trang để kiểm tra trước khi nhập lại.');
        form.dataset.importKey = importKey;
        form.dataset.importedQuestionIds = JSON.stringify(imported.map((q) => q.id));
        mediaState = importQuestionItems.map((item) => item.row.media);
        form._questionImportMediaState.set(importKey, mediaState);
      }
      if (!mediaState) {
        mediaState = importQuestionItems.map((item) => item.row.media);
        form._questionImportMediaState.set(importKey, mediaState);
      }
      for (let i = 0; i < importDraft.parsed.length; i++) {
        const files = importQuestionItems[i].files;
        if (!files.length) continue;
        const uploadKey = `${importKey}:${i}:${files.map((item) => `${item.name}|${item.size}|${item.lastModified}`).join(';')}`;
        if (form._uploadedQuestionMediaKeys.has(uploadKey)) continue;
        mediaState[i] = await dbQuestionUploadMediaFiles(imported[i].id, files, mediaState[i]);
        form._uploadedQuestionMediaKeys.add(uploadKey);
      }
      const existingObjectiveLinks = await dbCallIn(EducMindDB.listQuestionObjectives, imported.map((q) => q.id));
      const linkedObjectives = new Set(existingObjectiveLinks.map((x) => `${x.question_id}:${x.objective_id}`));
      const objectiveLinks = importDraft.parsed.flatMap((item, i) => item.objectiveIds.map((objective_id) => ({ question_id: imported[i].id, objective_id })));
      const missingObjectiveLinks = objectiveLinks.filter((x) => !linkedObjectives.has(`${x.question_id}:${x.objective_id}`));
      if (missingObjectiveLinks.length) await dbCall(EducMindDB.addQuestionObjectives(missingObjectiveLinks));
    }
    const links = await dbCall(EducMindDB.listAssignmentQuestions([a.id]));
    const linkedQuestions = new Set(links.map((x) => x.question_id));
    const fileQuestions = [...imported, ...reusedQuestions];
    const unlinkedQuestions = fileQuestions.filter((q) => !linkedQuestions.has(q.id));
    let order = links.reduce((maxOrder, x) => Math.max(maxOrder, Number(x.display_order) || 0), 0);
    if (unlinkedQuestions.length) await dbCall(EducMindDB.addAssignmentQuestions(unlinkedQuestions.map((q) => ({ assignment_id: a.id, question_id: q.id, display_order: ++order }))));
    addedQuestions = unlinkedQuestions.length;
  }
  if (questionIds.length) {
    const available = new Set(DB.data.questions.map((q) => q.id));
    if (questionIds.some((questionId) => !available.has(questionId))) throw new Error('Một câu được chọn không còn trong ngân hàng của lớp. Hãy tải lại trang rồi thử lại.');
    const currentQuestions = await dbCall(EducMindDB.listAssignmentQuestions([a.id]));
    const used = new Set(currentQuestions.map((x) => x.question_id));
    const newQuestions = questionIds.filter((questionId) => !used.has(questionId));
    let order = currentQuestions.reduce((max, x) => Math.max(max, Number(x.display_order) || 0), 0);
    if (newQuestions.length) {
      await dbCall(EducMindDB.addAssignmentQuestions(newQuestions.map((question_id) => ({
        assignment_id: a.id,
        question_id,
        display_order: ++order,
      }))));
      addedQuestions = newQuestions.length;
    }
  }
  // Sau bài nộp đầu tiên, giữ nguyên danh sách câu hỏi để không làm lệch bài đã làm;
  // các liên kết mục tiêu vẫn được cập nhật theo lựa chọn hiện tại.
  const questionLinksLocked = id && DB.data.submissions.some((submission) => submission.assignment_id === id);
  if (id && !isNewAssignment && !questionLinksLocked) {
    const desiredQuestions = new Set([...questionIds, ...imported.map((question) => question.id), ...reusedQuestions.map((question) => question.id)]);
    const currentQuestions = await dbCall(EducMindDB.listAssignmentQuestions([a.id]));
    const removedQuestions = currentQuestions.filter((question) => !desiredQuestions.has(question.question_id));
    if (removedQuestions.length) {
      await Promise.all(removedQuestions.map((question) => dbCall(EducMindDB.removeAssignmentQuestion(a.id, question.question_id))));
    }
  }
  const current = id
    ? isNewAssignment
      ? (await dbCall(EducMindDB.listAssignmentObjectives([a.id]))).map((x) => x.objective_id)
      : DB.data.links.filter((x) => x.assignment_id === id).map((x) => x.objective_id)
    : [];
  const assignmentObjectives = new Set([].concat(v.objectives || []));
  if (importDraft) importDraft.parsed.forEach((item) => item.objectiveIds.forEach((objectiveId) => assignmentObjectives.add(objectiveId)));
  const qlinksByQuestion = dbGroup(DB.data.qlinks || [], 'question_id');
  [...new Set([...questionIds, ...imported.map((question) => question.id), ...reusedQuestions.map((question) => question.id)])].forEach((questionId) =>
    (qlinksByQuestion[questionId] || []).forEach((link) => assignmentObjectives.add(link.objective_id)));
  await dbSyncLinks(current, [...assignmentObjectives],
    (add) => dbCall(EducMindDB.addAssignmentObjectives(add.map((o) => ({ assignment_id: a.id, objective_id: o })))),
    (rem) => dbCall(EducMindDB.removeAssignmentObjectives(a.id, rem)));
  await dbSyncSharedResourceFiles(DB.classId, { itemType: 'ASSIGNMENT', itemId: a.id });
  await dbPruneUnusedSharedQuestionMedia(DB.classId, sharedFilesBefore);
  toast(id ? `Đã lưu bài tập${addedQuestions ? ' và thêm ' + addedQuestions + ' câu hỏi' : ''}.` : `Đã tạo bài tập (bản nháp)${addedQuestions ? ' và thêm ' + addedQuestions + ' câu hỏi' : ''}. Hãy hoàn thiện nội dung trước khi xuất bản.`);
  await dbGo('assignments', { id: a.id, ...(!id ? { tab: 'preview' } : {}) });
  return false;
});
DB_ACT.toggleAssignment = (el) => dbRun(el, async () => {
  const a = DB.data.assignments.find((x) => x.id === el.dataset.id), pub = a.status === 'PUBLISHED';
  if (!pub) {
    const links = DB.data.assignmentQuestions.filter((x) => x.assignment_id === a.id);
    const byId = dbById(DB.data.assignmentQuestionDetails || []);
    const quality = dbQuestionQualityReport(links.map((link) => byId[link.question_id]).filter(Boolean));
    if (links.length && !quality.meets) {
      dbQuestionQualityConfirm(quality, {
        note: 'Bạn vẫn muốn xuất bản?',
        okLabel: 'Vẫn xuất bản',
        cancelLabel: 'Hủy',
        onOk: async () => {
          await dbCall(EducMindDB.updateAssignment(a.id, { status: 'PUBLISHED' }));
          toast('Đã xuất bản bài tập. Học sinh trong lớp nhận được thông báo.');
        },
      });
      return false;
    }
    const hasQuestions = links.length > 0;
    if (!hasQuestions && !(a.description || '').trim()) throw new Error('Hãy thêm ít nhất một câu hỏi hoặc nhập yêu cầu bài tập trước khi xuất bản.');
    const missingAnswer = links.find((x) => {
      const q = byId[x.question_id];
      if (!q || !DB_QAUTO.includes(q.kind)) return false;
      if (q.correct_answer == null || q.correct_answer === '') return true;
      return ['MULTIPLE_CHOICE', 'FILL_IN_BLANK', 'MATCHING'].includes(q.kind)
        && (!Array.isArray(q.correct_answer) || q.correct_answer.length === 0);
    });
    if (missingAnswer) throw new Error('Hãy cấu hình đáp án đúng cho mọi câu hỏi tự chấm trước khi xuất bản.');
  }
  await dbCall(EducMindDB.updateAssignment(a.id, { status: pub ? 'DRAFT' : 'PUBLISHED' }));
  toast(pub ? 'Đã gỡ xuất bản bài tập.' : 'Đã xuất bản bài tập. Học sinh trong lớp nhận được thông báo.');
});
DB_ACT.deleteAssignment = (el) => {
  const a = DB.data.assignments.find((x) => x.id === el.dataset.id);
  const submissionCount = (DB.data.submissions || []).filter((s) => s.assignment_id === a.id).length;
  dbConfirm('Xóa vĩnh viễn bài tập?', `Thông tin, câu hỏi và thiết lập của bài “${h(a.title)}” sẽ bị xóa vĩnh viễn. ${submissionCount ? `${submissionCount} bài nộp cùng kết quả, nhận xét và thời điểm nộp của học sinh sẽ được giữ lại.` : 'Bài tập chưa có bài nộp.'} Thao tác này không thể hoàn tác.`, 'Xóa bài tập vĩnh viễn', async () => {
    const sharedFilesBefore = await dbSharedResourceFiles(DB.classId);
    const deleted = await dbCall(EducMindDB.deleteAssignment(a.id));
    if (!deleted.length) throw new Error('Không tìm thấy bài tập cần xóa.');
    await dbPruneUnusedSharedQuestionMedia(DB.classId, sharedFilesBefore);
    toast('Đã xóa vĩnh viễn bài tập; dữ liệu bài làm của học sinh được giữ lại.');
  }, true);
};
DB_ACT.deleteUngradedSubmission = (el) => {
  const submission = (DB.data.submissions || []).find((s) => s.id === el.dataset.id);
  if (!submission) return;
  dbConfirm('Xóa vĩnh viễn bài nộp chưa chấm?', 'Câu trả lời sẽ bị xóa vĩnh viễn. Em vẫn có thể nộp lại trong thời hạn còn lại.', 'Xóa bài nộp vĩnh viễn', async () => {
    await dbCall(EducMindDB.deleteUngradedSubmission(submission.id));
    await dbReload();
    toast('Đã xóa vĩnh viễn bài nộp chưa chấm. Em có thể nộp lại.');
  }, true);
};

function dbAssignmentFacts(d, a) {
  const objs = dbAssignmentObjectives(d, a);
  return `<div class="facts db-key-facts">
      <div class="db-fact-time"><span>Hạn nộp</span><b>${dbDateTime(a.due_at)}</b></div>
      <div><span>Nộp muộn</span><b>${a.allow_late ? 'Đến ' + dbDateTime(a.late_close_at) : 'Không nhận'}</b></div>
      <div><span>Làm lại sau hạn</span><b>${Number(a.post_deadline_attempts || 0)} lượt</b></div>
      <div><span>Trò chơi</span><b>${h(DB_ASSIGNMENT_GAME.title)}</b></div>
      <div class="db-fact-lesson"><span>Bài học</span><b>${dbLessonTitle(d, a.lesson_id) || 'Chưa gắn bài học'}</b></div>
    </div>
    ${a.description ? `<div class="db-prose">${h(a.description)}</div>` : ''}
    ${objs.length ? `<div class="db-objlist"><span class="db-label">Mục tiêu được đánh giá</span><ul>${objs.map((o) => `<li>${dbObjLabel(o)}</li>`).join('')}</ul></div>` : (dbIsTeacher() ? `<p class="muted">Câu hỏi chưa gắn mục tiêu nên kết quả không được tính vào mức nắm vững.</p>` : '')}`;
}
function dbAssignmentTeacherQuestions(d, a) {
  const links = d.assignmentQuestions.filter((x) => x.assignment_id === a.id);
  const byId = dbById(d.assignmentQuestionDetails || []);
  const rows = links.map((link, index) => {
    const question = byId[link.question_id];
    if (!question) return `<tr><td>${index + 1}</td><th scope="row" class="muted">Câu hỏi không còn trong ngân hàng.</th><td>—</td><td>—</td></tr>`;
    return `<tr><td>${index + 1}</td><th scope="row"><div class="db-assignment-table-question">${h(question.content)}</div></th>
      <td><span class="pill plain">${h(DB_QKIND[question.kind] || question.kind)}</span></td><td class="db-assignment-table-answer">${h(dbAnswerKeyText(question))}</td></tr>`;
  });
  return `<section class="panel" aria-labelledby="db-h-asq">
    <div><h2 id="db-h-asq">Câu hỏi trong bài tập</h2><p class="lead">${links.length} câu</p></div>
    ${rows.length ? `<div class="db-assignment-question-table">${dbTable(['#', 'Nội dung câu hỏi', 'Dạng câu hỏi', 'Đáp án đúng'], rows, 'Câu hỏi trong bài tập')}</div>` : dbEmpty('Bài tập chưa có câu hỏi nào.')}
  </section>`;
}
DB_ACT.addAssignmentQuestions = (form) => dbRun(form, async (v) => {
  const picks = [].concat(v.pick || []).filter(Boolean);
  if (!picks.length) throw new Error('Chọn ít nhất một câu hỏi.');
  const current = DB.data.assignmentQuestions.filter((x) => x.assignment_id === form.dataset.id);
  const used = new Set(current.map((x) => x.question_id));
  const rows = [...new Set(picks)].filter((id) => !used.has(id)).map((question_id, i) => ({
    assignment_id: form.dataset.id,
    question_id,
    display_order: current.reduce((max, x) => Math.max(max, Number(x.display_order) || 0), 0) + i + 1,
  }));
  if (!rows.length) throw new Error('Các câu đã chọn đều có trong bài tập.');
  await dbCall(EducMindDB.addAssignmentQuestions(rows));
  await dbSyncSharedResourceFiles(DB.classId, { itemType: 'ASSIGNMENT', itemId: form.dataset.id });
}, 'Đã thêm câu hỏi vào bài tập.');
DB_ACT.removeAssignmentQuestion = (el) => dbRun(el, async () => {
  const sharedFilesBefore = await dbSharedResourceFiles(DB.classId);
  const removed = await dbCall(EducMindDB.removeAssignmentQuestion(el.dataset.id, el.dataset.q));
  if (!removed.length) throw new Error('Không gỡ được câu hỏi này.');
  await dbPruneUnusedSharedQuestionMedia(DB.classId, sharedFilesBefore);
}, 'Đã gỡ câu hỏi khỏi bài tập.');
function dbAssignmentAnswerReview(d, a, answers, submission) {
  const links = d.assignmentQuestions.filter((x) => x.assignment_id === a.id);
  if (!links.length) return '';
  const questions = dbById(d.assignmentQuestionDetails), answerById = dbById(answers.map((x) => ({ ...x, id: x.question_id })));
  const rows = links.map((link, i) => {
    const q = questions[link.question_id], answer = answerById[link.question_id];
    if (!q) return `<tr><td>${i + 1}</td><th scope="row" class="muted">Câu hỏi không còn trong ngân hàng.</th><td>—</td><td>—</td></tr>`;
    const text = answer ? dbAnswerText(q, answer.answer_content) : '';
    const result = answer && answer.is_correct != null
      ? `${dbPill(answer.is_correct ? 'Đúng' : 'Chưa đúng', answer.is_correct ? 'good' : 'need')}${answer.feedback ? `<p class="db-assignment-answer-feedback">${h(answer.feedback)}</p>` : ''}`
      : submission.question_grading_enabled && q.kind === 'SHORT_ANSWER'
        ? `<span class="muted">${submission.is_practice_attempt ? 'Câu tự luận ngắn không được gửi giáo viên chấm trong lượt luyện thêm.' : answer ? 'Chờ giáo viên đánh giá' : 'Chưa có câu trả lời được lưu'}</span>`
        : submission.question_grading_enabled && DB_QAUTO.includes(q.kind)
          ? '<span class="muted">Chưa được hệ thống đánh giá</span>'
          : '<span class="muted">Chưa có kết quả</span>';
    const grader = !submission.is_practice_attempt && submission.question_grading_enabled && answer
      ? `<form data-act="gradeAssignmentAnswer" data-submission="${h(submission.id)}" data-question="${h(q.id)}" class="db-grade">
          <fieldset class="field"><legend>Đánh dấu câu trả lời</legend>
            <label class="objrow"><input type="radio" name="is_correct" value="true" ${answer.is_correct === true ? 'checked' : ''} required><span>Đúng</span></label>
            <label class="objrow"><input type="radio" name="is_correct" value="false" ${answer.is_correct === false ? 'checked' : ''} required><span>Chưa đúng</span></label>
          </fieldset>
          <label class="sr" for="db-asg-feedback-${h(q.id)}">Nhận xét câu ${i + 1}</label>
          <textarea id="db-asg-feedback-${h(q.id)}" name="feedback" rows="2" maxlength="2000" placeholder="Nhận xét (không bắt buộc)">${h(answer.feedback || '')}</textarea>
          ${dbGradeUnsavedWarning()}
          <button type="submit" class="btn mini">${answer.is_correct == null ? 'Lưu kết quả' : 'Cập nhật kết quả'}</button>${dbFormError()}
        </form>`
      : '';
    return `<tr><td>${i + 1}</td><th scope="row"><div class="db-assignment-table-question">${h(q.content)}</div><span class="pill plain">${h(DB_QKIND[q.kind] || q.kind)}</span></th>
      <td class="db-assignment-table-answer">${text ? h(text) : '<span class="muted">Chưa trả lời</span>'}</td><td class="db-assignment-answer-grade">${result}${grader}</td></tr>`;
  });
  return `<div class="db-assignment-question-table db-assignment-answer-table"><h3>Câu trả lời</h3>${dbTable(['#', 'Nội dung câu hỏi', 'Trả lời của học sinh', 'Đánh giá'], rows, 'Câu trả lời của học sinh')}</div>`;
}
function dbAssignmentTeacherPreview(d, a) {
  const links = d.assignmentQuestions.filter((x) => x.assignment_id === a.id);
  const questions = dbById(d.assignmentQuestionDetails || []);
  const game = DB_ASSIGNMENT_GAME;
  const items = links.map((link, i) => {
    const q = questions[link.question_id];
    if (!q) return `<article class="db-assignment-preview-question"><h3>Câu ${i + 1}</h3><p class="muted">Câu hỏi không còn trong ngân hàng.</p></article>`;
    return `<article class="db-assignment-preview-question"><h3>Câu ${i + 1} · ${h(DB_QKIND[q.kind] || q.kind)}</h3>
      <div class="db-prose">${q.kind === 'FILL_IN_BLANK' ? dbQuestionFillMarkup(q.content, q.id, null, 'preview', true) : h(q.content)}</div>${dbQuestionMediaMarkup(q.media)}${dbAssignmentPreviewResponse(q)}
    </article>`;
  });
  return `<section class="panel db-assignment-preview" aria-labelledby="db-h-ap">
    <div class="db-assignment-preview-header">
      <h2 id="db-h-ap">Xem trước bài tập</h2>
      ${dbInfo('Kiểm tra nội dung học sinh sẽ nhận trước khi xuất bản.', 'Thông tin xem trước bài tập')}
      <div class="db-assignment-preview-actions">${dbBtn('Quay lại câu hỏi', 'go', { page: 'assignments', edit: a.id, step: 2 }, 'light')}${dbAssignmentPublishButton(a)}</div>
    </div>
    <div class="db-assignment-game-progress"><div class="db-assignment-game-progress-mode"><div class="db-arena-emblem-wrap db-assignment-preview-emblem" aria-hidden="true">${dbKnowledgeArenaLogoSvg(84)}</div><div><b>${h(game.title)}</b><small>${h(game.description)}</small></div></div></div>
    <div class="notice">${ic('info', 16)}<div><b>${h(a.title)}</b> · ${links.length} câu hỏi.<br>${dbDueText(a)} · ${dbAssignmentObjectives(d, a).length} mục tiêu liên quan.</div></div>
    ${a.description ? `<div class="db-prose">${h(a.description)}</div>` : ''}
    ${items.length ? items.join('') : `<div class="notice">${ic('info', 16)}<div>Chưa có câu hỏi trong bài tập. Chọn câu đã có trong Ngân hàng hoặc tải tệp câu hỏi trước khi xuất bản.</div></div>`}
  </section>`;
}
function dbAssignmentSubmissionCounts(d, a, s) {
  const total = d.assignmentQuestions.filter((x) => x.assignment_id === a.id).length;
  const evaluated = Number(s.evaluated_count || 0);
  const correct = Number(s.correct_count || 0);
  return { correct, incorrect: Math.max(0, evaluated - correct), pending: Math.max(0, total - evaluated) };
}
function dbAssignmentSubmissionResult(d, a, s) {
  if (!s.question_grading_enabled) return 'Chưa có kết quả';
  const counts = dbAssignmentSubmissionCounts(d, a, s);
  if (!counts.correct && !counts.incorrect) return 'Chưa đánh giá';
  return `${counts.correct} đúng · ${counts.incorrect} sai${counts.pending ? ` · ${counts.pending} chờ chấm` : ''}`;
}
function dbAssignmentTeacherSubmissionDetail(d, a, s, answers) {
  const counts = dbAssignmentSubmissionCounts(d, a, s);
  const factRows = [
    `<tr><th scope="row">Thời điểm nộp</th><td>${dbDateTime(s.submitted_at)}</td></tr>`,
    `<tr><th scope="row">Đánh giá lúc</th><td>${s.graded_at != null ? dbDateTime(s.graded_at) : 'Chưa hoàn tất'}</td></tr>`,
    ...(s.question_grading_enabled ? [
      `<tr><th scope="row">Câu đúng</th><td>${counts.correct}</td></tr>`,
      `<tr><th scope="row">Câu sai</th><td>${counts.incorrect}</td></tr>`,
      `<tr><th scope="row">Chờ đánh giá</th><td>${counts.pending}</td></tr>`,
    ] : []),
  ];
  return `<section class="panel db-submission-details" aria-labelledby="db-h-submission-detail">
    <div class="row between"><h2 id="db-h-submission-detail">Bài làm của ${h(dbName(d.profiles[s.student_id]))}</h2>
      <button type="button" class="btn light" data-act="closeAssignmentSubmissionDetail">Quay lại danh sách bài nộp</button></div>
    <div class="db-submission-facts">${dbTable(['Thông tin bài nộp', 'Chi tiết'], factRows, 'Thông tin bài nộp')}</div>
    ${dbAssignmentAnswerReview(d, a, answers, s)}
    <section class="db-submission-grade"><h3>Nhận xét chung</h3>${dbGradeCell(s)}</section>
  </section>`;
}
function dbAssignmentTeacherDetail(d, a) {
  const preview = DB.arg.tab === 'preview';
  if (preview) return `${dbAssignmentBreadcrumb(a)}<section class="panel db-assignment-detail" aria-labelledby="db-h-ad">
    <div class="row between"><div><h2 id="db-h-ad">${h(a.title)}</h2><p class="lead">${dbStatusPill(a.status)}</p></div>
      <div class="row">${dbBtn('Chỉnh sửa bài tập', 'go', { page: 'assignments', edit: a.id }, 'light')}</div></div>
    ${dbAssignmentFacts(d, a)}
  </section>${dbAssignmentTeacherPreview(d, a)}`;
  const subs = Object.fromEntries(d.submissions.filter((s) => s.assignment_id === a.id).map((s) => [s.student_id, s]));
  const answersBySubmission = dbGroup(d.assignmentAnswers, 'submission_id');
  const className = dbClass()?.name || '';
  const rows = d.members.map((m) => {
    const p = d.profiles[m.student_id], s = subs[m.student_id];
    const name = dbName(p);
    const submittedAt = s ? dbDateTime(s.submitted_at) : '';
    const result = s ? dbAssignmentSubmissionResult(d, a, s) : '';
    const searchText = dbSearchKey([name, p?.email, className, submittedAt, result, s ? 'đã nộp' : 'chưa nộp'].filter(Boolean).join(' '));
    return s
      ? `<tr data-submission-row data-search="${h(searchText)}"><th scope="row">${h(name)}</th><td>${dbPill(s.status === 'LATE' ? 'Đã nộp muộn' : 'Đã nộp', s.status === 'LATE' ? 'need' : 'good')}</td><td>${h(result)}</td>
          <td><button type="button" class="btn light mini" data-act="openAssignmentSubmissionDetail" data-id="${h(s.id)}" aria-label="Xem bài làm của ${h(dbName(p))}">Chi tiết</button></td></tr>`
      : `<tr data-submission-row data-search="${h(searchText)}"><th scope="row">${h(name)}</th><td>${dbPill('Chưa nộp', 'plain')}</td><td class="muted">—</td><td class="muted">—</td></tr>`;
  });
  const n = Object.keys(subs).length, graded = Object.values(subs).filter((s) => s.graded_at != null).length;
  const activeTab = dbUiTab('selectAssignmentDetailTab', DB.arg.detailTab, true) === 'submissions' ? 'submissions' : 'info';
  const selectedSubmission = d.submissions.find((s) => s.id === DB.arg.submissionDetail && s.assignment_id === a.id);
  const submissionsView = DB.arg.submissionDetail
    ? selectedSubmission
      ? dbAssignmentTeacherSubmissionDetail(d, a, selectedSubmission, answersBySubmission[selectedSubmission.id] || [])
      : `<section class="panel db-submission-details"><div class="row between"><h2>Bài nộp không tồn tại</h2><button type="button" class="btn light" data-act="closeAssignmentSubmissionDetail">Quay lại danh sách bài nộp</button></div>${dbEmpty('Không tìm thấy bài nộp này.')}</section>`
    : `<section class="panel" aria-labelledby="db-h-subs">
        <header class="db-submissions-header">
          <div><h2 id="db-h-subs">Bài nộp</h2><p class="lead">${n} học sinh đã nộp</p></div>
          <div class="db-submissions-tools" role="search" aria-label="Tìm học sinh đã nộp bài">
            <label class="sr" for="db-submissions-search">Tìm học sinh đã nộp bài</label>
            <input id="db-submissions-search" type="search" data-input="filterAssignmentSubmissions" placeholder="Tìm học sinh, lớp, thời gian, kết quả">
            ${dbBtn('Xuất Excel', 'exportAssignmentSubmissions', {}, 'light')}
          </div>
        </header>
        ${rows.length ? `<span class="sr" id="db-submissions-filter-count" role="status">Đang hiển thị ${rows.length}/${rows.length} học sinh</span>
          <div class="db-submissions-table">${dbTable(['Học sinh', 'Trạng thái', 'Kết quả', 'Chi tiết'], rows, 'Bài nộp của học sinh')}</div>
          <div id="db-submissions-filter-empty" class="db-submissions-filter-empty" hidden>${dbEmpty('Không tìm thấy học sinh phù hợp.')}</div>`
          : dbEmpty('Lớp chưa có học sinh.')}
      </section>`;
  return `${dbAssignmentBreadcrumb(a)}
  <div class="folder-tabs split-2 db-assignment-detail-tabs" role="tablist" aria-label="Chi tiết bài tập">
    <button id="db-assignment-tab-info" type="button" role="tab" aria-selected="${activeTab === 'info'}" aria-controls="db-assignment-panel-info" data-act="selectAssignmentDetailTab" data-tab="info">Thông tin bài tập</button>
    <button id="db-assignment-tab-submissions" type="button" role="tab" aria-selected="${activeTab === 'submissions'}" aria-controls="db-assignment-panel-submissions" data-act="selectAssignmentDetailTab" data-tab="submissions">Bài nộp <span class="db-assignment-tab-count">${n}</span></button>
  </div>
  <div id="db-assignment-panel-info" role="tabpanel" aria-labelledby="db-assignment-tab-info" ${activeTab !== 'info' ? 'hidden' : ''}>
    <section class="panel db-assignment-detail" aria-labelledby="db-h-ad">
      <div class="row between"><div><h2 id="db-h-ad">${h(a.title)}</h2><p class="lead">${dbStatusPill(a.status)} · ${n}/${d.members.length} đã nộp · ${graded} đã đánh giá đủ</p></div>
        <div class="row work-actions">${dbBtn('Sửa bài tập', 'go', { page: 'assignments', edit: a.id }, 'light')}${dbBtn('Xóa', 'deleteAssignment', { id: a.id }, 'light mini danger-soft')}</div></div>
      ${dbAssignmentFacts(d, a)}
    </section>
    ${dbAssignmentTeacherQuestions(d, a)}
  </div>
  <div id="db-assignment-panel-submissions" role="tabpanel" aria-labelledby="db-assignment-tab-submissions" ${activeTab !== 'submissions' ? 'hidden' : ''}>
    ${submissionsView}
  </div>`;
}
DB_ACT.selectAssignmentDetailTab = (el) => {
  DB.arg = { ...DB.arg, detailTab: el.dataset.tab };
  dbReplaceRouteLocation();
  render();
};
DB_ACT.filterAssignmentSubmissions = () => {
  const table = document.querySelector('#main .db-submissions-table');
  if (!table) return;
  const query = dbSearchKey(document.getElementById('db-submissions-search')?.value || '').trim();
  const terms = query ? query.split(/\s+/) : [];
  const rows = [...table.querySelectorAll('[data-submission-row]')];
  let visible = 0;
  rows.forEach((row) => {
    const matches = terms.every((term) => row.dataset.search.includes(term));
    row.hidden = !matches;
    if (matches) visible++;
  });
  const count = document.getElementById('db-submissions-filter-count');
  if (count) count.textContent = `Đang hiển thị ${visible}/${rows.length} học sinh`;
  const empty = document.getElementById('db-submissions-filter-empty');
  if (empty) empty.hidden = visible > 0;
  table.hidden = visible === 0;
};
DB_ACT.exportAssignmentSubmissions = () => {
  const d = DB.data, a = d?.assignments?.find((assignment) => assignment.id === DB.arg.id);
  if (!a) throw new Error('Không tìm thấy bài tập cần xuất danh sách bài nộp.');
  const className = dbClass()?.name || '';
  const submissions = Object.fromEntries(d.submissions.filter((submission) => submission.assignment_id === a.id).map((submission) => [submission.student_id, submission]));
  let serial = 0;
  const rows = d.members.flatMap((member) => {
    const submission = submissions[member.student_id];
    if (!submission) return [];
    serial++;
    return [[
      serial,
      dbName(d.profiles[member.student_id]),
      className,
      dbDateTime(submission.submitted_at),
      dbAssignmentSubmissionResult(d, a, submission),
    ]];
  });
  DBTF.exportExcel(dbExportName('bai-nop', 'xlsx'), [{
    name: 'Bài nộp',
    headers: ['STT', 'Họ và tên', 'Lớp', 'Thời gian nộp', 'Kết quả'],
    rows,
  }]);
  toast('Đã xuất danh sách bài nộp ra tệp Excel.');
};
DB_ACT.openAssignmentSubmissionDetail = (el) => {
  DB.arg = { ...DB.arg, submissionDetail: el.dataset.id };
  dbReplaceRouteLocation();
  render();
};
DB_ACT.closeAssignmentSubmissionDetail = () => {
  const { submissionDetail, ...arg } = DB.arg;
  DB.arg = arg;
  dbReplaceRouteLocation();
  render();
};

function dbGradeCell(s) {
  const feedbackId = 'db-asg-general-feedback-' + s.id;
  return `<form data-act="saveAssignmentSubmissionFeedback" data-submission="${h(s.id)}" class="db-grade">
      <label for="${h(feedbackId)}">Nhận xét chung cho cả bài</label>
      <textarea id="${h(feedbackId)}" name="feedback" rows="3" maxlength="5000" placeholder="Nhập nhận xét chung (không bắt buộc)">${h(s.feedback || '')}</textarea>
      ${dbGradeUnsavedWarning()}
      <button type="submit" class="btn mini">${s.feedback ? 'Cập nhật nhận xét' : 'Lưu nhận xét'}</button>${dbFormError()}
    </form>`;
}
function dbGradeUnsavedWarning() {
  return '<div class="notice db-grade-unsaved-warning" role="status" hidden>Chưa lưu thay đổi.</div>';
}
function dbGradeUpdateUnsavedWarning(event) {
  const control = event.target;
  if (!(control instanceof Element)
      || !control.matches('form.db-grade textarea, form.db-grade fieldset.field input[type="radio"]')) return;
  const form = control.closest('form.db-grade');
  const warning = form?.querySelector('.db-grade-unsaved-warning');
  if (!form || !warning) return;
  const feedbackChanged = [...form.querySelectorAll('textarea')].some((textarea) => textarea.value !== textarea.defaultValue);
  const resultChanged = [...form.querySelectorAll('fieldset.field input[type="radio"]')].some((radio) => radio.checked !== radio.defaultChecked);
  warning.hidden = !feedbackChanged && !resultChanged;
}
app.addEventListener('input', dbGradeUpdateUnsavedWarning);
app.addEventListener('change', dbGradeUpdateUnsavedWarning);
DB_ACT.gradeAssignmentAnswer = (form) => dbRun(form, async (v) => {
  if (v.is_correct !== 'true' && v.is_correct !== 'false') throw new Error('Chọn câu trả lời đúng hoặc chưa đúng.');
  await dbCall(EducMindDB.gradeAssignmentAnswer(
    form.dataset.submission, form.dataset.question, v.is_correct === 'true', String(v.feedback || '').trim(),
  ));
}, 'Đã lưu kết quả câu trả lời.');
DB_ACT.saveAssignmentSubmissionFeedback = (form) => dbRun(form, async (v) => {
  await dbCall(EducMindDB.updateAssignmentSubmissionFeedback(
    form.dataset.submission, String(v.feedback || '').trim(),
  ));
}, 'Đã lưu nhận xét chung.');

/* ===== Học sinh ===== */
function dbSubmissionPill(a, s) {
  if (s && s.graded_at != null) return dbPill(`Đã đánh giá ${Number(s.correct_count || 0)}/${Number(s.evaluated_count || 0)} câu đúng`, 'good');
  if (s) return dbPill(s.status === 'LATE' ? 'Đã nộp muộn' : 'Đã nộp', 'prog');
  const w = dbAssignmentWindow(a);
  return w === 'OPEN' ? dbPill('Chưa nộp', 'need') : w === 'LATE' ? dbPill('Quá hạn · còn nhận bài muộn', 'need') : dbPill('Đã hết hạn', 'plain');
}
function dbStudentAssignmentFilterMenu() {
  const option = (filter, value, label, selected = false) => `<button type="button" class="db-question-filter-option${selected ? ' selected' : ''}" role="menuitemradio" aria-checked="${selected}" data-act="studentAssignmentFilterOption" data-filter="${filter}" data-value="${value}">${h(label)}<span aria-hidden="true">${selected ? '✓' : ''}</span></button>`;
  return `<div class="db-question-filter-menu-wrap db-student-assignment-filter-menu-wrap">
    <button type="button" class="btn light icon-only db-question-filter-trigger" data-act="studentAssignmentFilterMenu" aria-label="Bộ lọc và sắp xếp bài tập" title="Bộ lọc và sắp xếp bài tập" aria-haspopup="menu" aria-expanded="false" aria-controls="db-student-assignment-filter-menu">
      <span class="db-question-filter-lines" aria-hidden="true"><i></i><i></i><i></i></span>
    </button>
    <div id="db-student-assignment-filter-menu" class="db-question-filter-menu" role="menu" aria-label="Bộ lọc và sắp xếp bài tập" hidden>
      <div class="db-question-filter-section" role="group" aria-label="Tình trạng bài làm">
        <b>Tình trạng bài làm</b>
        ${option('status', 'all', 'Tất cả', true)}
        ${option('status', 'not-submitted', 'Chưa nộp')}
        ${option('status', 'submitted', 'Đã nộp, chờ đánh giá')}
        ${option('status', 'graded', 'Đã đánh giá')}
      </div>
      <div class="db-question-filter-section" role="group" aria-label="Tình trạng hạn nộp">
        <b>Tình trạng hạn nộp</b>
        ${option('window', 'all', 'Mọi thời hạn', true)}
        ${option('window', 'open', 'Còn hạn nộp')}
        ${option('window', 'late', 'Đang nhận bài muộn')}
        ${option('window', 'closed', 'Đã hết hạn')}
      </div>
      <div class="db-question-filter-section" role="group" aria-label="Sắp xếp">
        <b>Sắp xếp</b>
        ${option('sort', 'original', 'Thứ tự hiện tại', true)}
        ${option('sort', 'due-asc', 'Hạn nộp gần nhất')}
        ${option('sort', 'due-desc', 'Hạn nộp xa nhất')}
        ${option('sort', 'title', 'Tên bài A–Z')}
      </div>
    </div>
  </div>`;
}
function dbStudentAssignmentFilterCloseMenu(returnFocus = false) {
  const wrap = document.querySelector('.db-student-assignment-filter-menu-wrap');
  const trigger = wrap?.querySelector('.db-question-filter-trigger');
  const menu = wrap?.querySelector('.db-question-filter-menu');
  if (!trigger || !menu || menu.hidden) return;
  menu.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
  if (returnFocus) trigger.focus();
}
function dbStudentAssignmentFilterSyncMenu() {
  const list = document.getElementById('db-student-assignment-cards');
  const wrap = document.querySelector('.db-student-assignment-filter-menu-wrap');
  if (!list || !wrap) return;
  const selected = {
    status: list.dataset.statusFilter || 'all',
    window: list.dataset.windowFilter || 'all',
    sort: list.dataset.sort || 'original',
  };
  wrap.querySelectorAll('.db-question-filter-option[data-act="studentAssignmentFilterOption"]').forEach((option) => {
    const active = selected[option.dataset.filter] === option.dataset.value;
    option.classList.toggle('selected', active);
    option.setAttribute('aria-checked', String(active));
    option.lastElementChild.textContent = active ? '✓' : '';
  });
  wrap.querySelector('.db-question-filter-trigger')?.classList.toggle(
    'has-active-filters',
    selected.status !== 'all' || selected.window !== 'all' || selected.sort !== 'original',
  );
}
DB_ACT.studentAssignmentFilterMenu = (el) => {
  const menu = document.getElementById('db-student-assignment-filter-menu');
  if (!menu) return;
  const open = menu.hidden;
  menu.hidden = !open;
  el.setAttribute('aria-expanded', String(open));
  if (open) menu.querySelector('.db-question-filter-option')?.focus();
};
DB_ACT.studentAssignmentFilterOption = (el) => {
  const list = document.getElementById('db-student-assignment-cards');
  if (!list) return;
  const filterKeys = { status: 'statusFilter', window: 'windowFilter', sort: 'sort' };
  const key = filterKeys[el.dataset.filter];
  if (!key) return;
  list.dataset[key] = el.dataset.value;
  dbStudentAssignmentFilterSyncMenu();
  DB_ACT.filterStudentAssignments();
  dbStudentAssignmentFilterCloseMenu();
};
document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element) || !event.target.closest('.db-student-assignment-filter-menu-wrap')) {
    dbStudentAssignmentFilterCloseMenu();
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') dbStudentAssignmentFilterCloseMenu(true);
});
function dbAssignmentStudentList(d) {
  const mine = Object.fromEntries(d.submissions.map((s) => [s.assignment_id, s]));
  const practiceBy = dbGroup(d.practiceAttempts || [], 'assignment_id');
  const liveAssignments = d.assignments;
  const retakesRemaining = (a) => Math.max(0, Number(a.post_deadline_attempts || 0) - (practiceBy[a.id] || []).length);
  const todo = liveAssignments.filter((a) => (!mine[a.id] && dbAssignmentWindow(a) !== 'CLOSED' || dbAssignmentWindow(a) === 'CLOSED' && retakesRemaining(a) > 0) && !dbAssignmentLockedLesson(d, a));
  const card = (a, index) => {
    const attempts = practiceBy[a.id] || [];
    const remaining = retakesRemaining(a);
    const windowState = dbAssignmentWindow(a);
    const closed = windowState === 'CLOSED';
    const lessonTitle = dbLessonTitle(d, a.lesson_id) || 'Chưa gắn bài học';
    const searchable = dbSearchKey([a.title, a.description, lessonTitle].join(' '));
    const submission = mine[a.id];
    const submissionState = !submission ? 'not-submitted' : submission.graded_at != null ? 'graded' : 'submitted';
    const actions = closed
      ? remaining > 0
        ? `${dbBtn('Luyện tập thêm', 'go', { page: 'assignments', id: a.id, mode: 'practice' })}${mine[a.id] ? dbBtn('Xem bài đã làm', 'go', { page: 'assignments', id: a.id, mode: 'review' }, 'light') : ''}`
        : mine[a.id] ? dbBtn('Xem bài đã làm', 'go', { page: 'assignments', id: a.id, mode: 'review' }, 'light') : ''
      : mine[a.id]
        ? dbBtn('Xem bài đã làm', 'go', { page: 'assignments', id: a.id, mode: 'review' }, 'light')
        : dbBtn('Làm bài', 'go', { page: 'assignments', id: a.id });
    return `<article class="db-task db-student-assignment-card" data-search="${h(searchable)}" data-title="${h(dbSearchKey(a.title))}" data-order="${index}" data-due="${new Date(a.due_at).getTime()}" data-state="${submissionState}" data-window="${windowState.toLowerCase()}">
      <div class="row between"><div><button type="button" class="db-link db-task-title" data-act="go" data-page="assignments" data-id="${h(a.id)}">${h(a.title)}</button>
        <div class="db-work-meta">
          <span><small>Trò chơi</small><b>${h(DB_ASSIGNMENT_GAME.title)}</b></span>
          <span><small>Bài học</small><b>${h(lessonTitle)}</b></span>
          <span><small>Thời hạn</small><b>${dbDueText(a)}</b></span>
          ${Number(a.post_deadline_attempts || 0) > 0 ? `<span><small>Lượt luyện thêm sau hạn</small><b>${attempts.length}/${Number(a.post_deadline_attempts)} đã dùng · ${closed ? `còn ${remaining}` : 'mở sau khi hết hạn'}</b></span>` : ''}
        </div></div>
      <div class="row">${dbSubmissionPill(a, mine[a.id])}${actions}</div></div>
    </article>`;
  };
  const hasLockedLessons = Object.values(d.lessonUnlockStates || {}).some((state) => !state.unlocked);
  const emptyMessage = hasLockedLessons
    ? 'Chưa có bài tập nào được mở. Hãy kiểm tra mục Bài học để biết bài cần làm hoặc đang chờ chấm.'
    : 'Chưa có bài tập nào được giao.';
  const search = liveAssignments.length ? `<div class="db-filter-bar db-student-assignment-searchbar" role="search" aria-label="Tìm kiếm và lọc bài tập">
      <label class="sr" for="db-student-assignment-search">Tìm bài tập hoặc bài học</label>
      <input id="db-student-assignment-search" type="search" data-input="filterStudentAssignments" placeholder="Tìm bài tập hoặc bài học">
      ${dbStudentAssignmentFilterMenu()}
    </div>
    <span class="sr" id="db-student-assignment-filter-count" role="status">Đang hiển thị ${liveAssignments.length}/${liveAssignments.length} bài tập</span>` : '';
  return `<section class="panel" aria-labelledby="db-h-sa">
    <div class="db-student-assignment-heading">
      <div><h2 id="db-h-sa">Bài tập được giao</h2>
        <p class="lead">${liveAssignments.length} bài tập · ${todo.length} bài có thể nộp</p>
      </div>
      ${search}
    </div>
    ${liveAssignments.length ? `<div id="db-student-assignment-cards" data-status-filter="all" data-window-filter="all" data-sort="original">${liveAssignments.map(card).join('')}</div>
      <div id="db-student-assignment-filter-empty" class="db-assignment-filter-empty" hidden>${dbEmpty('Không tìm thấy bài tập phù hợp.')}</div>` : dbEmpty(emptyMessage)}
  </section>`;
}
DB_ACT.filterStudentAssignments = () => {
  const input = document.getElementById('db-student-assignment-search');
  const list = document.getElementById('db-student-assignment-cards');
  if (!input || !list) return;
  const query = dbSearchKey(input.value).trim();
  const cards = [...list.querySelectorAll('.db-student-assignment-card')];
  const statusFilter = list.dataset.statusFilter || 'all';
  const windowFilter = list.dataset.windowFilter || 'all';
  const sort = list.dataset.sort || 'original';
  const orderedCards = [...cards].sort((a, b) => {
    if (sort === 'due-asc') return Number(a.dataset.due) - Number(b.dataset.due);
    if (sort === 'due-desc') return Number(b.dataset.due) - Number(a.dataset.due);
    if (sort === 'title') return a.dataset.title.localeCompare(b.dataset.title, 'vi', { numeric: true, sensitivity: 'base' });
    return Number(a.dataset.order) - Number(b.dataset.order);
  });
  orderedCards.forEach((card) => list.append(card));
  let visible = 0;
  cards.forEach((card) => {
    const matchesSearch = !query || card.dataset.search.includes(query);
    const matchesStatus = statusFilter === 'all' || card.dataset.state === statusFilter;
    const matchesWindow = windowFilter === 'all' || card.dataset.window === windowFilter;
    const matches = matchesSearch && matchesStatus && matchesWindow;
    card.hidden = !matches;
    if (matches) visible++;
  });
  const count = document.getElementById('db-student-assignment-filter-count');
  if (count) count.textContent = `Đang hiển thị ${visible}/${cards.length} bài tập`;
  const empty = document.getElementById('db-student-assignment-filter-empty');
  if (empty) empty.hidden = visible > 0;
};
function dbAssignmentStudentQuestions(d, submission, editable, presentation) {
  const questions = d.studentQuestions || [];
  if (!questions.length) return '';
  const game = DB_ASSIGNMENT_GAME;
  const submitLabel = submission ? 'Hoàn thành & Nộp lại bài' : 'Hoàn thành & Nộp bài';
  const step = presentation && Number.isInteger(presentation.index) ? presentation.index : 0;
  const current = Math.max(0, Math.min(questions.length - 1, step));
  const answers = dbById((d.assignmentAnswers || []).filter((x) => submission && x.submission_id === submission.id).map((x) => ({ ...x, id: x.question_id })));
  if (editable && presentation.answers) {
    Object.entries(presentation.answers).forEach(([questionId, answer_content]) => {
      answers[questionId] = { ...(answers[questionId] || {}), answer_content };
    });
  }
  const feedback = editable && presentation.feedback || {};
  const lockingIndex = editable && presentation && Number.isInteger(presentation.lockingIndex) ? presentation.lockingIndex : -1;
  const isLockingCurrent = lockingIndex === current;
  const tiers = dbMillionaireBuildTiers(questions.length);
  const currentTier = tiers[current] || { step: current + 1, points: 100, milestone: false, isTop: false };
  const earnedScore = editable ? dbMillionaireEarnedScore(questions.length, feedback) : 0;
  const answered = editable
    ? Object.keys(feedback).length
    : questions.filter((q) => !dbAssignmentAnswerBlank(answers[q.question_id] && answers[q.question_id].answer_content)).length;
  const feedbackHtmlByQuestion = [];
  const items = questions.map((q, i) => {
    const saved = answers[q.question_id], answer = saved ? saved.answer_content : null, options = Array.isArray(q.options) ? q.options : [], name = 'db-asg-' + q.question_id;
    const result = feedback[i];
    const isLockingThis = lockingIndex === i;
    const locked = editable && (!!result || isLockingThis);
    const hasAnswer = !dbAssignmentAnswerBlank(answer);
    const tierInfo = tiers[i] || { points: 100, milestone: false, isTop: false };
    let response, questionContent = h(q.content);
    if (!editable) {
      if (q.kind === 'SINGLE_CHOICE' || q.kind === 'MULTIPLE_CHOICE') {
        const selected = new Set(answer == null || answer === '' ? [] : [].concat(answer).map(Number));
        response = options.length
          ? `<div class="db-assignment-review-options">${options.map((option, k) => `<div class="db-assignment-review-option${selected.has(k) ? ' selected' : ''}"><span class="db-assignment-review-letter">${dbLetter(k)}</span><span>${h(dbQuestionOptionText(option, k))}</span>${selected.has(k) ? '<span class="db-assignment-review-selected">Đã chọn</span>' : ''}</div>`).join('')}</div>${hasAnswer ? '' : '<p class="muted db-assignment-review-unanswered">Chưa trả lời</p>'}`
          : `<p><b>Câu trả lời:</b> ${hasAnswer ? h(dbAnswerText(q, answer)) : '<span class="muted">Chưa trả lời</span>'}</p>`;
      } else if (q.kind === 'TRUE_FALSE') {
        response = `<div class="db-assignment-review-options">${[['true', 'Đúng'], ['false', 'Sai']].map(([value, label]) => {
          const selected = answer != null && String(answer) === value;
          return `<div class="db-assignment-review-option${selected ? ' selected' : ''}"><span class="db-assignment-review-letter">${selected ? '✓' : '·'}</span><span>${label}</span>${selected ? '<span class="db-assignment-review-selected">Đã chọn</span>' : ''}</div>`;
        }).join('')}</div>${hasAnswer ? '' : '<p class="muted db-assignment-review-unanswered">Chưa trả lời</p>'}`;
      } else {
        const text = saved ? dbAnswerText(q, answer) : '';
        response = `<div class="db-assignment-review-answer"><b>Câu trả lời</b><div>${text ? h(text) : '<span class="muted">Chưa trả lời</span>'}</div></div>`;
      }
    } else if (q.kind === 'SINGLE_CHOICE') {
      response = options.map((option, k) => `<label class="objrow db-hex-choice" data-choice="${k}"><input type="radio" name="${h(name)}" value="${k}" data-change="assignmentAnswerChanged" data-assignment-answer="${h(q.question_id)}" ${answer != null && answer !== '' && Number(answer) === k ? 'checked' : ''}><span class="db-hex-diamond" aria-hidden="true">◆</span><span class="db-assignment-choice-letter" aria-hidden="true">${dbLetter(k)}:</span><span class="db-assignment-choice-text">${h(dbQuestionOptionText(option, k))}</span><span class="db-assignment-choice-mark" aria-hidden="true">${result ? (result.correct === true ? '✓' : result.correct === false ? '×' : '•') : '◆'}</span></label>`).join('');
    } else if (q.kind === 'MULTIPLE_CHOICE') {
      const selected = new Set(answer == null || answer === '' ? [] : [].concat(answer).map(Number));
      response = `<div class="muted db-hint db-studio-hint">Chọn tất cả phương án đúng rồi bấm Chốt đáp án cuối cùng.</div>` + options.map((option, k) => `<label class="objrow db-hex-choice" data-choice="${k}"><input type="checkbox" name="${h(name)}" value="${k}" data-change="assignmentAnswerChanged" data-assignment-answer="${h(q.question_id)}" ${selected.has(k) ? 'checked' : ''}><span class="db-hex-diamond" aria-hidden="true">◆</span><span class="db-assignment-choice-letter" aria-hidden="true">${dbLetter(k)}:</span><span class="db-assignment-choice-text">${h(dbQuestionOptionText(option, k))}</span><span class="db-assignment-choice-mark" aria-hidden="true">${result ? (result.correct === true ? '✓' : result.correct === false ? '×' : '•') : '✓'}</span></label>`).join('');
    } else if (q.kind === 'TRUE_FALSE') {
      response = [['true', 'Đúng'], ['false', 'Sai']].map(([value, label], k) => `<label class="objrow db-hex-choice" data-choice="${k}"><input type="radio" name="${h(name)}" value="${value}" data-change="assignmentAnswerChanged" data-assignment-answer="${h(q.question_id)}" ${answer != null && String(answer) === value ? 'checked' : ''}><span class="db-hex-diamond" aria-hidden="true">◆</span><span class="db-assignment-choice-letter" aria-hidden="true">${dbLetter(k)}:</span><span class="db-assignment-choice-text">${label}</span><span class="db-assignment-choice-mark" aria-hidden="true">${result ? (result.correct === true ? '✓' : result.correct === false ? '×' : '•') : '◆'}</span></label>`).join('');
    } else if (q.kind === 'FILL_IN_BLANK') {
      if (editable) questionContent = dbQuestionFillMarkup(q.content, q.question_id, answer, 'assignment');
      const text = saved ? dbAnswerText(q, answer) : '';
      response = editable ? '' : `<div class="db-assignment-review-answer"><b>Câu trả lời</b><div>${text ? h(text) : '<span class="muted">Chưa trả lời</span>'}</div></div>`;
    } else if (q.kind === 'MATCHING') {
      response = editable
        ? dbQuestionMatchingMarkup(q.question_id, q.options, answer, 'assignment', false, presentation.matchingOrderSeed)
        : `<div class="db-assignment-review-answer"><b>Câu trả lời</b><div>${hasAnswer ? h(dbAnswerText(q, answer)) : '<span class="muted">Chưa trả lời</span>'}</div></div>`;
    } else if (q.kind === 'SHORT_ANSWER') {
      response = `<label class="sr" for="${h(name)}">Câu trả lời câu ${i + 1}</label><input id="${h(name)}" type="text" maxlength="1000" value="${h(answer == null ? '' : answer)}" data-input="assignmentAnswerChanged" data-assignment-answer="${h(q.question_id)}" placeholder="Nhập câu trả lời cuối cùng của em...">`;
    } else {
      return '';
    }
    const grade = !editable && submission && submission.question_grading_enabled
      ? saved && saved.is_correct != null
        ? `<p class="db-assignment-answer-grade"><b>${saved.is_correct ? 'Đúng' : 'Chưa đúng'}</b>${saved.feedback ? ` · ${h(saved.feedback)}` : ''}</p>`
        : `<p class="muted db-assignment-answer-grade">${DB_QAUTO.includes(q.kind) ? 'Đang chờ hệ thống đánh giá câu này.' : submission.is_practice_attempt ? 'Câu tự luận ngắn không được gửi giáo viên chấm trong lượt luyện thêm.' : 'Đang chờ giáo viên đánh dấu đúng/sai.'}</p>`
      : '';
    const feedbackHtml = isLockingThis
      ? `<div class="db-millionaire-feedback locking" role="status" aria-live="polite">
          <span class="db-feedback-badge" aria-hidden="true">⏳</span>
          <div><b>Đáp án cuối cùng đã được khóa!</b><small>Đấu trường đang kiểm tra kết quả câu số ${i + 1}...</small></div>
        </div>`
      : result
        ? `<div class="db-millionaire-feedback ${result.correct === true ? (tierInfo.milestone ? 'correct milestone' : 'correct') : result.correct === false ? 'incorrect' : 'manual'}" role="status" aria-live="polite">
            <span class="db-feedback-badge" aria-hidden="true">${result.correct === true ? (tierInfo.isTop ? '👑' : tierInfo.milestone ? '🏆' : '✨') : result.correct === false ? '💡' : '📝'}</span>
            <div>
              <b>${result.correct === true
                ? (tierInfo.isTop
                  ? `XUẤT SẮC! Em đã chinh phục đỉnh Triệu Phú Tri Thức (+${dbMillionaireFormatPts(tierInfo.points)} ★)!`
                  : tierInfo.milestone
                    ? `CHÍNH XÁC! Em đã vượt qua Mốc quan trọng câu ${i + 1} (+${dbMillionaireFormatPts(tierInfo.points)} ★)!`
                    : `Chính xác! Em giành thêm +${dbMillionaireFormatPts(tierInfo.points)} Điểm Tri Thức!`)
                : result.correct === false
                  ? 'Rất tiếc, phương án này chưa chính xác! Đừng nản lòng, hãy chinh phục câu tiếp theo nhé.'
                  : DB_ASSIGNMENT_FLOW?.isPracticeAttempt ? 'Đã khóa câu trả lời! Câu tự luận ngắn không được gửi giáo viên chấm trong lượt luyện thêm.' : 'Đã khóa câu trả lời! Giáo viên sẽ chấm điểm câu tự luận này.'}</b>
            </div>
          </div>`
        : '';
    feedbackHtmlByQuestion[i] = feedbackHtml;
    const stateClasses = [
      hasAnswer ? 'answered' : '',
      isLockingThis ? 'answer-locking' : '',
      result ? (result.correct === true ? 'answer-correct' : result.correct === false ? 'answer-incorrect' : 'answer-manual') : '',
      tierInfo.milestone && editable ? 'is-milestone-q' : '',
    ].filter(Boolean).join(' ');
    return `<fieldset class="field db-question db-assignment-game-question ${stateClasses}" data-game-question="${i}" tabindex="-1" ${locked ? 'disabled' : ''} ${i !== current ? 'hidden' : ''}>
      <legend>
        <span class="db-assignment-q-number">${String(i + 1).padStart(2, '0')}</span>
        <span class="db-q-meta-title">
          <b>Câu hỏi số ${i + 1}${editable && tierInfo.milestone ? ` · <em class="db-q-milestone-tag">${tierInfo.isTop ? 'ĐỈNH TRI THỨC' : 'MỐC QUAN TRỌNG'}</em>` : ''}</b>
          <small>${h(DB_QKIND[q.kind] || q.kind)}${editable ? ` · Mức thưởng: ★ ${dbMillionaireFormatPts(tierInfo.points)} Điểm Tri Thức` : ''}</small>
        </span>
      </legend>
      <div class="db-millionaire-question-frame">
        <div class="db-prose">${questionContent}</div>
        <div class="db-millionaire-question-media">${dbQuestionMediaMarkup(q.media)}</div>
      </div>
      <div class="db-answers">${response}</div>
      ${editable ? '' : feedbackHtml}${grade}
    </fieldset>`;
  }).join('');
  const progress = Math.round(answered / questions.length * 100);
  if (!editable) {
    const progressHeader = `<div class="db-assignment-game-progress">
      <div class="db-assignment-game-progress-head">
        <div class="db-assignment-game-progress-mode"><span aria-hidden="true">📖</span><div><b>Xem lại bài làm</b><small>Chọn câu hỏi để xem câu trả lời đã nộp.</small></div></div>
        <div class="db-assignment-game-progress-stats"><span class="db-assignment-game-position" id="db-assignment-game-position" aria-live="polite">Câu ${current + 1} / ${questions.length}</span><span id="db-assignment-game-answered">Đã trả lời ${answered} / ${questions.length}</span></div>
      </div>
      <div class="db-assignment-game-track" id="db-assignment-game-track"><span style="width:${progress}%"></span></div>
    </div>`;
    const questionNav = questions.length > 1 ? `<div class="db-assignment-question-nav" role="group" aria-label="Đi đến câu hỏi">${questions.map((q, i) => {
      const hasAnswer = !dbAssignmentAnswerBlank(answers[q.question_id] && answers[q.question_id].answer_content);
      return `<button type="button" class="db-assignment-question-jump${i === current ? ' current' : ''}${hasAnswer ? ' answered' : ''}" data-act="assignmentReviewJump" data-index="${i}" data-question-index="${i}" aria-label="Câu ${i + 1}, ${hasAnswer ? 'đã trả lời' : 'chưa trả lời'}"${i === current ? ' aria-current="step"' : ''}>${i + 1}</button>`;
    }).join('')}</div>` : '';
    const isLastQuestion = current === questions.length - 1;
    const nav = questions.length > 1
      ? `<div class="db-assignment-game-nav"><button type="button" class="btn light" data-act="assignmentReviewStep" data-dir="-1" ${current === 0 ? 'disabled' : ''}>← Câu trước</button><span class="muted">Câu ${current + 1} / ${questions.length}</span><button type="button" class="btn" data-act="assignmentReviewStep" data-dir="1" ${isLastQuestion ? 'disabled' : ''}>Câu tiếp theo →</button></div>`
      : '';
    return `<div class="db-assignment-questions db-assignment-game" data-editable="false">
      ${progressHeader}${questionNav}
      <div class="db-assignment-game-questions">${items}</div>${nav}
    </div>`;
  }
  const isLastQuestion = current === questions.length - 1;
  const hasCheckedCurrent = !!feedback[current];
  const currentResult = feedback[current];
  const stageState = isLockingCurrent ? 'locking' : currentResult ? (currentResult.correct === true ? 'correct' : currentResult.correct === false ? 'incorrect' : 'manual') : 'thinking';
  const hud = `<div class="db-assignment-game-progress db-millionaire-hud">
    <div class="db-assignment-game-progress-head">
      <div class="db-assignment-game-progress-mode">
        <span class="db-hud-emblem" aria-hidden="true">${dbKnowledgeArenaLogoSvg(38)}</span>
        <div>
          <b>ĐẤU TRƯỜNG · ${h(game.title.toLocaleUpperCase('vi'))}</b>
          <small>Mốc hiện tại: <strong>★ ${dbMillionaireFormatPts(currentTier.points)}</strong> · Tích lũy: <strong class="db-hud-earned">★ ${dbMillionaireFormatPts(earnedScore)}</strong></small>
        </div>
      </div>
      <div class="db-assignment-game-progress-stats">
        <span class="db-millionaire-score-pill" title="Tổng Điểm Tri Thức tích lũy">★ ${dbMillionaireFormatPts(earnedScore)}</span>
        <span class="db-assignment-game-position" id="db-assignment-game-position" aria-live="polite">Câu ${current + 1} / ${questions.length}</span>
        <span id="db-assignment-game-answered">Đã chốt ${answered} / ${questions.length}</span>
      </div>
    </div>
  </div>`;
  const nav = `<div class="db-millionaire-actions">
    ${feedbackHtmlByQuestion[current] || ''}
    <span class="db-millionaire-keyhint" aria-hidden="true">${h(dbQuestionChoiceShortcutHint(questions[current]))}</span>
    ${isLockingCurrent
      ? `<button type="button" class="btn db-assignment-game-start db-btn-locking" disabled>⏳ Đang mở kết quả...</button>`
      : hasCheckedCurrent
        ? isLastQuestion
          ? `<button type="submit" class="btn db-assignment-submit-inline">🏆 ${submitLabel}</button>`
          : `<button type="button" class="btn db-assignment-game-start db-btn-next-q" data-act="assignmentGameStep" data-dir="1">Tiến lên Câu ${current + 2} ${ic('arrow', 17)}</button>`
        : `<button type="button" class="btn db-assignment-game-start db-btn-final-answer" data-act="assignmentCheckAnswer">◆ Chốt đáp án cuối cùng ${ic('check', 17)}</button>`}
  </div>`;
  return `<div class="db-assignment-questions db-assignment-game db-millionaire-studio" data-editable="true" data-stage-state="${stageState}">
    <div class="db-studio-spotlights" aria-hidden="true"><span class="beam beam-left"></span><span class="beam beam-center"></span><span class="beam beam-right"></span></div>
    ${hud}
    <div class="db-millionaire-stage-layout">
      <div class="db-millionaire-main-stage">
        <div class="db-assignment-game-questions">${items}</div>
        ${nav}
      </div>
      <aside class="db-millionaire-sidebar" aria-label="Tháp Điểm Tri Thức">
        <div class="db-ladder-head">
          <span>🏆 THÁP TRI THỨC</span>
          <strong>★ ${dbMillionaireFormatPts(earnedScore)}</strong>
        </div>
        ${dbAssignmentMillionaireLadder(questions.length, current, feedback, lockingIndex)}
      </aside>
    </div>
  </div>`;
}
function dbAssignmentMillionaireIntro(d, a, questions) {
  const game = DB_ASSIGNMENT_GAME;
  const objectives = dbAssignmentObjectives(d, a);
  const tiers = dbMillionaireBuildTiers(questions.length);
  const previewSteps = tiers.length <= 6
    ? tiers
    : [tiers[0], tiers.find((t) => t.milestone && !t.isTop) || tiers[Math.floor(tiers.length / 2)], tiers[tiers.length - 1]].filter(Boolean);
  const inProgress = DB_ASSIGNMENT_FLOW && (DB_ASSIGNMENT_FLOW.index > 0 || Object.keys(DB_ASSIGNMENT_FLOW.feedback || {}).length > 0);
  return `<section class="panel db-millionaire-intro" aria-labelledby="db-h-millionaire-intro">
    <div class="db-studio-spotlights" aria-hidden="true"><span class="beam beam-left"></span><span class="beam beam-right"></span></div>
    <div class="db-millionaire-intro-grid">
      <span class="db-assignment-game-kicker">✨ ĐẤU TRƯỜNG HỌC TẬP · ${questions.length} BẬC THỬ THÁCH</span>
      <div class="db-millionaire-intro-copy">
        <div class="db-arena-emblem-wrap" aria-hidden="true">${dbKnowledgeArenaLogoSvg(84)}</div>
        <div>
          <h2 id="db-h-millionaire-intro">${h(game.title)}</h2>
          <p>${h(game.description)}</p>
        </div>
      </div>
      <div class="db-millionaire-intro-main">
        ${objectives.length ? `<div class="db-game-lobby-objectives"><b>🎯 Mục tiêu kiến thức cần chinh phục</b><ul>${objectives.map((objective) => `<li>${dbObjLabel(objective)}</li>`).join('')}</ul></div>` : ''}
      </div>
      ${questions.length ? `<div class="db-millionaire-intro-tower" aria-hidden="true">
        <div class="db-intro-tower-title">THÁP CHINH PHỤC</div>
        <ol class="db-intro-tower-list">
          ${[...previewSteps].reverse().map((t) => `<li class="${t.isTop ? 'is-top' : t.milestone ? 'is-mid' : ''}"><span>Câu ${t.step}</span><b>★ ${dbMillionaireFormatPts(t.points)}</b></li>`).join('')}
        </ol>
        <div class="db-intro-tower-note">Chốt từng đáp án để thắp sáng đỉnh tháp!</div>
      </div>` : ''}
      <div class="db-game-lobby-facts">
        <span>🎯 ${questions.length} câu hỏi chinh phục</span>
        <span>⭐ Đỉnh thưởng: 1.000.000 Điểm Tri Thức</span>
        <span>⏰ ${dbDueText(a)}</span>
      </div>
      <div class="db-millionaire-intro-cta">
        <button type="button" class="btn db-assignment-game-start db-btn-hotseat" data-act="assignmentGameStart" ${questions.length ? '' : 'disabled'}>
          ${inProgress ? '🔥 Tiếp tục tại Đấu trường' : '🎬 Bước vào Đấu trường · Bắt đầu'} ${ic('arrow', 17)}
        </button>
      </div>
    </div>
  </section>`;
}
DB_ACT.assignmentSoundMenu = (el) => {
  const picker = el.closest('.db-assignment-audio-picker');
  const menu = picker && picker.querySelector('.db-assignment-audio-menu');
  if (!picker || !menu) return;
  const opening = menu.hidden;
  dbCloseAssignmentAudioMenus();
  if (!opening) return;
  menu.hidden = false;
  picker.classList.add('is-open');
  el.setAttribute('aria-expanded', 'true');
  (menu.querySelector('[aria-pressed="true"]') || menu.querySelector('[data-act="assignmentSoundSelect"]'))?.focus();
};
DB_ACT.assignmentSoundSelect = async (el) => {
  dbCloseAssignmentAudioMenus();
  await DbAssignmentMusic.selectAssignmentSound(el.dataset.track);
  render();
};
DB_ACT.assignmentSoundRemove = async (el) => {
  dbCloseAssignmentAudioMenus();
  el.disabled = true;
  try {
    await DbAssignmentMusic.removeCustomAssignmentSound();
  } catch (error) {
    el.disabled = false;
    throw error;
  }
  render();
  toast('Đã xóa âm thanh tùy chỉnh khỏi danh sách.');
};
DB_ACT.assignmentSoundUpload = async (el) => {
  const file = el.files && el.files[0];
  el.value = '';
  if (!file) return;
  const gameActive = DbAssignmentMusic.assignmentGameActive;
  await DbAssignmentMusic.saveCustomAssignmentSound(file);
  if (gameActive) await DbAssignmentMusic.startAssignmentMusic();
  render();
  toast('Đã lưu và chọn âm thanh này trên thiết bị.');
};
function dbScrollActiveLadderStep() {
  const activeStep = document.querySelector('.db-millionaire-ladder li.current');
  if (activeStep && activeStep.scrollIntoView) {
    activeStep.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }
}
DB_ACT.assignmentGameStart = () => {
  if (!DB_ASSIGNMENT_FLOW) return;
  if (DB_ASSIGNMENT_FLOW.isPracticeAttempt) DB_ASSIGNMENT_FLOW.submissionToken ||= crypto.randomUUID();
  DbAssignmentSfx.play('lights_down');
  DB_ASSIGNMENT_FLOW.started = true;
  DB_ASSIGNMENT_FLOW.lockingIndex = -1;
  if (!Number.isInteger(DB_ASSIGNMENT_FLOW.index)) DB_ASSIGNMENT_FLOW.index = 0;
  DB_ASSIGNMENT_FLOW.feedback = DB_ASSIGNMENT_FLOW.feedback || {};
  setTimeout(() => {
    if (DB_ASSIGNMENT_FLOW && DB_ASSIGNMENT_FLOW.started) DbAssignmentMusic.startAssignmentMusic();
  }, 420);
  render();
  dbScrollActiveLadderStep();
  document.querySelector(`.db-assignment-game[data-editable="true"] [data-game-question="${DB_ASSIGNMENT_FLOW.index}"]`)?.focus({ preventScroll: true });
};
function dbAssignmentShowQuestion(root, next, state, editable) {
  const questions = [...root.querySelectorAll('[data-game-question]')];
  if (!state || !Number.isInteger(next) || next < 0 || next >= questions.length) return;
  state.index = next;
  questions.forEach((question, i) => { question.hidden = i !== next; });
  root.querySelectorAll('[data-question-index]').forEach((button) => {
    const active = Number(button.dataset.questionIndex) === next;
    button.classList.toggle('current', active);
    if (active) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });
  const nav = root.querySelector('.db-assignment-question-nav');
  const jump = nav && nav.querySelector(`[data-question-index="${next}"]`);
  if (nav && jump) {
    const navRect = nav.getBoundingClientRect(), jumpRect = jump.getBoundingClientRect();
    if (jumpRect.left < navRect.left) nav.scrollLeft -= navRect.left - jumpRect.left;
    else if (jumpRect.right > navRect.right) nav.scrollLeft += jumpRect.right - navRect.right;
  }
  root.querySelectorAll('.db-assignment-game-nav [data-dir]').forEach((button) => {
    button.disabled = Number(button.dataset.dir) < 0 ? next === 0 : next === questions.length - 1;
  });
  if (editable) {
    const isLastQuestion = next === questions.length - 1;
    const nextButton = root.querySelector('.db-assignment-game-nav [data-dir="1"]');
    const submitButton = root.querySelector('.db-assignment-submit-inline');
    if (nextButton) nextButton.hidden = isLastQuestion;
    if (submitButton) submitButton.hidden = !isLastQuestion;
  }
  const position = root.querySelector('#db-assignment-game-position');
  if (position) position.textContent = `Câu ${next + 1} / ${questions.length}`;
  const question = questions[next], scroller = root.querySelector('.db-assignment-game-questions');
  if (scroller) scroller.scrollTop = 0;
  question.focus({ preventScroll: true });
}
DB_ACT.assignmentGameStep = () => {
  const flow = DB_ASSIGNMENT_FLOW, questions = DB.data.studentQuestions || [];
  if (!flow || Number.isInteger(flow.lockingIndex) && flow.lockingIndex >= 0) return;
  if (!flow.feedback[flow.index] || flow.index >= questions.length - 1) return;
  flow.index++;
  DbAssignmentSfx.play('next');
  render();
  dbScrollActiveLadderStep();
  document.querySelector(`[data-game-question="${flow.index}"]`)?.focus({ preventScroll: true });
};
DB_ACT.assignmentCheckAnswer = (el) => dbRun(el, async () => {
  const flow = DB_ASSIGNMENT_FLOW, form = el.closest('form'), questions = DB.data.studentQuestions || [];
  if (!flow || !form || !flow.started) throw new Error('Không tìm thấy lượt làm bài đang mở.');
  const stepIndex = flow.index;
  if (flow.feedback[stepIndex] || flow.lockingIndex === stepIndex) return false;
  const q = questions[stepIndex];
  if (!q) throw new Error('Không tìm thấy câu hỏi hiện tại.');
  const answers = dbReadAssignmentAnswers(form, questions);
  const answer = answers[q.question_id];
  if (dbAssignmentAnswerBlank(answer)) throw new Error('Hãy chọn hoặc nhập câu trả lời trước khi chốt đáp án cuối cùng.');
  flow.answers = answers;
  // Khóa câu hiện tại trước khi gọi máy chủ để chặn gửi lặp; phản hồi chỉ cập nhật
  // đúng lượt chơi còn hoạt động, tránh kết quả muộn ghi vào một lượt mới.
  flow.lockingIndex = stepIndex;
  DbAssignmentSfx.play('lock');
  render();
  dbScrollActiveLadderStep();
  const prefersQuick = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const suspenseMs = prefersQuick ? 250 : 1200;
  try {
    const [correct] = await Promise.all([
      dbCall(EducMindDB.checkAssignmentAnswer(flow.assignmentId, q.question_id, answer)),
      new Promise((resolve) => setTimeout(resolve, suspenseMs)),
    ]);
    if (DB_ASSIGNMENT_FLOW !== flow || !flow.started) {
      flow.lockingIndex = -1;
      return false;
    }
    flow.lockingIndex = -1;
    const isBool = typeof correct === 'boolean';
    flow.feedback[stepIndex] = { correct: isBool ? correct : null };
    const tierInfo = dbMillionaireBuildTiers(questions.length)[stepIndex] || {};
    DbAssignmentSfx.play(correct === true ? (tierInfo.milestone ? 'milestone' : 'right') : correct === false ? 'wrong' : 'manual');
    render();
    dbScrollActiveLadderStep();
    document.querySelector(`[data-game-question="${flow.index}"]`)?.focus({ preventScroll: true });
  } catch (err) {
    flow.lockingIndex = -1;
    render();
    throw err;
  }
  return false;
});
DB_ACT.assignmentReviewStep = (el) => {
  const root = el.closest('.db-assignment-game');
  if (DB_ASSIGNMENT_REVIEW && root) dbAssignmentShowQuestion(root, DB_ASSIGNMENT_REVIEW.index + Number(el.dataset.dir), DB_ASSIGNMENT_REVIEW, false);
};
DB_ACT.assignmentReviewJump = (el) => {
  const root = el.closest('.db-assignment-game');
  if (DB_ASSIGNMENT_REVIEW && root) dbAssignmentShowQuestion(root, Number(el.dataset.index), DB_ASSIGNMENT_REVIEW, false);
};
DB_ACT.assignmentExitGame = () => {
  const flow = DB_ASSIGNMENT_FLOW;
  if (!flow || !flow.started) return;
  if (Number.isInteger(flow.lockingIndex) && flow.lockingIndex >= 0) {
    toast('Hãy đợi hệ thống chấm xong câu hiện tại rồi rời đấu trường.');
    return;
  }
  const abandoningPractice = !!flow.isPracticeAttempt;
  dbOpenDialog({
    title: 'Rời đấu trường?',
    body: abandoningPractice
      ? '<p class="muted">Em chưa nộp bài. Nếu rời đấu trường, lượt luyện thêm này sẽ bị tính là đã sử dụng. Câu trả lời và tiến trình chưa nộp sẽ mất; lượt này không được chấm điểm, không ghi nhận điểm và không tính vào kết quả học tập. Em sẽ không thể khôi phục lượt đã mất.</p>'
      : '<p class="muted">Bài làm hiện tại chưa được nộp. Câu trả lời và tiến trình của lượt chơi này sẽ bị hủy; lượt này không được chấm điểm và không ghi nhận điểm. Hãy chọn “Ở lại làm bài” nếu em muốn tiếp tục hoặc nộp bài.</p>',
    okLabel: abandoningPractice ? 'Rời và mất lượt luyện' : 'Rời và hủy lượt chơi',
    cancelLabel: 'Ở lại làm bài',
    danger: true,
    onOk: async () => {
      if (DB_ASSIGNMENT_FLOW !== flow || !flow.started) return false;
      if (abandoningPractice) {
        flow.submissionToken ||= crypto.randomUUID();
        await dbCall(EducMindDB.abandonAssignmentAttempt(flow.assignmentId, flow.submissionToken));
      }
      DbAssignmentMusic.stopAssignmentMusic();
      if (DB_ASSIGNMENT_FLOW === flow) DB_ASSIGNMENT_FLOW = null;
      DB_ASSIGNMENT_REVIEW = null;
      if (abandoningPractice) {
        toast('Lượt luyện thêm đã được tính là đã sử dụng. Lượt này không được chấm điểm và không ghi nhận điểm.');
      }
    },
  });
};
DB_ACT.assignmentEditSubmitted = (el) => {
  if (!DB_ASSIGNMENT_FLOW || DB_ASSIGNMENT_FLOW.assignmentId !== el.dataset.id
      || DB_ASSIGNMENT_FLOW.studentId !== (DB.me || {}).id || !DB_ASSIGNMENT_FLOW.submitted) return;
  DB_ASSIGNMENT_FLOW.submitted = false;
  DB_ASSIGNMENT_FLOW.started = true;
  DB_ASSIGNMENT_FLOW.index = 0;
  DB_ASSIGNMENT_FLOW.lockingIndex = -1;
  DB_ASSIGNMENT_FLOW.feedback = {};
  DB_ASSIGNMENT_FLOW.matchingOrderSeed = crypto.randomUUID();
  if (DB_ASSIGNMENT_FLOW.isPracticeAttempt) {
    DB_ASSIGNMENT_FLOW.submissionToken = crypto.randomUUID();
    DB_ASSIGNMENT_FLOW.submissionId = null;
    DB_ASSIGNMENT_FLOW.answers = {};
  } else {
    DB_ASSIGNMENT_FLOW.editingSubmission = true;
  }
  DB_ASSIGNMENT_REVIEW = null;
  DbAssignmentSfx.play('lights_down');
  setTimeout(() => {
    if (DB_ASSIGNMENT_FLOW && DB_ASSIGNMENT_FLOW.started) DbAssignmentMusic.startAssignmentMusic();
  }, 420);
  render();
  dbScrollActiveLadderStep();
  document.querySelector('.db-assignment-game[data-editable="true"] [data-game-question="0"]')?.focus({ preventScroll: true });
};
DB_ACT.assignmentEditExistingSubmission = (el) => {
  const d = DB.data;
  const a = d?.assignments?.find((assignment) => assignment.id === el.dataset.id);
  const submission = d?.submissions?.find((item) => item.assignment_id === el.dataset.id);
  if (!a || !submission) {
    toast('Không tìm thấy bài nộp cần chỉnh sửa.');
    return;
  }
  if (dbAssignmentWindow(a) === 'CLOSED') {
    toast('Đã hết hạn chỉnh sửa và nộp lại bài.');
    return;
  }
  if (dbAssignmentLockedLesson(d, a)) {
    toast('Bài học đã bị khóa theo lộ trình nên không thể chỉnh sửa bài nộp.');
    return;
  }
  const questions = d.studentQuestions || [];
  if (!questions.length) {
    toast('Bài tập chưa có câu hỏi để làm.');
    return;
  }
  const savedAnswers = (d.assignmentAnswers || []).filter((answer) => answer.submission_id === submission.id);
  DB_ASSIGNMENT_FLOW = {
    assignmentId: a.id,
    studentId: (DB.me || {}).id,
    isPracticeAttempt: false,
    editingSubmission: true,
    started: true,
    matchingOrderSeed: crypto.randomUUID(),
    submitted: false,
    index: 0,
    lockingIndex: -1,
    answers: Object.fromEntries(savedAnswers.map((answer) => [answer.question_id, answer.answer_content])),
    feedback: {},
  };
  DB_ASSIGNMENT_REVIEW = null;
  DbAssignmentMusic.stopAssignmentMusic();
  DbAssignmentSfx.play('lights_down');
  setTimeout(() => {
    if (DB_ASSIGNMENT_FLOW?.assignmentId === a.id && DB_ASSIGNMENT_FLOW.started) DbAssignmentMusic.startAssignmentMusic();
  }, 420);
  render();
  dbScrollActiveLadderStep();
  document.querySelector('.db-assignment-game[data-editable="true"] [data-game-question="0"]')?.focus({ preventScroll: true });
};
document.addEventListener('keydown', (ev) => {
  if (!dbActive() || DB.page !== 'assignments' || DB.dialog
      || ev.defaultPrevented || ev.repeat || ev.altKey || ev.ctrlKey || ev.metaKey) return;
  const editable = !!(DB_ASSIGNMENT_FLOW && DB_ASSIGNMENT_FLOW.started);
  if (editable && Number.isInteger(DB_ASSIGNMENT_FLOW.lockingIndex) && DB_ASSIGNMENT_FLOW.lockingIndex >= 0) return;
  const state = editable ? DB_ASSIGNMENT_FLOW : DB_ASSIGNMENT_REVIEW;
  const root = document.querySelector(`.db-assignment-game[data-editable="${editable}"]`);
  if (!root || !state) return;
  const target = ev.target;
  const editingField = target && target.closest && target.closest('input,textarea,select,[contenteditable="true"]');
  const choiceField = editingField && editingField.matches && editingField.matches('input[type="radio"],input[type="checkbox"]');
  if (editingField && !choiceField) return;
  if (target && target.closest && target.closest('a,button') && !root.contains(target)) return;
  const key = String(ev.key).toLowerCase();
  const activeQuestion = (DB.data.studentQuestions || [])[state.index];
  const choiceIndex = dbQuestionChoiceShortcutIndex(key, dbQuestionChoiceCount(activeQuestion));
  if (editable && choiceIndex >= 0) {
    const question = root.querySelector(`[data-game-question="${state.index}"]`);
    const choices = question ? [...question.querySelectorAll('.db-answers input[type="radio"],.db-answers input[type="checkbox"]')] : [];
    const choice = choices[choiceIndex];
    if (choice && !choice.disabled) {
      ev.preventDefault();
      choice.click();
    }
    return;
  }
  if (editable && key === 'enter') {
    if (target && target.closest && target.closest('a,button')) return;
    const action = root.querySelector('.db-millionaire-actions [data-act], .db-millionaire-actions button[type="submit"]');
    if (action && !action.disabled) { ev.preventDefault(); action.click(); }
    return;
  }
  if (editable || (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight')) return;
  const direction = ev.key === 'ArrowLeft' ? -1 : 1;
  const next = state.index + direction;
  const questions = root.querySelectorAll('[data-game-question]');
  if (next < 0 || next >= questions.length) return;
  ev.preventDefault();
  dbAssignmentShowQuestion(root, next, state, editable);
});
DB_ACT.assignmentAnswerChanged = (el) => {
  if (el.type === 'radio' || el.type === 'checkbox') DbAssignmentSfx.play('select');
  const form = el.closest('form'), root = form && form.querySelector('.db-assignment-game');
  if (!form || !root) return;
  const answers = dbReadAssignmentAnswers(form, DB.data.studentQuestions || []);
  const questions = DB.data.studentQuestions || [];
  if (DB_ASSIGNMENT_FLOW) DB_ASSIGNMENT_FLOW.answers = answers;
  const answered = Object.keys(DB_ASSIGNMENT_FLOW && DB_ASSIGNMENT_FLOW.feedback || {}).length;
  const count = root.querySelector('#db-assignment-game-answered'), track = root.querySelector('#db-assignment-game-track > span');
  if (count) count.textContent = `Đã chốt ${answered} / ${questions.length}`;
  const progress = Math.round(answered / Math.max(1, questions.length) * 100);
  if (track) track.style.width = progress + '%';
  root.querySelectorAll('[data-game-question]').forEach((question, i) => {
    const q = questions[i];
    if (!q) return;
    const hasAnswer = !dbAssignmentAnswerBlank(answers[q.question_id]);
    question.classList.toggle('answered', hasAnswer);
  });
};
function dbReadAssignmentAnswers(form, questions) {
  return Object.fromEntries(questions.map((q) => {
    const controls = [...form.querySelectorAll(`[data-assignment-answer="${q.question_id}"]`)];
    let answer = null;
    if (q.kind === 'SINGLE_CHOICE') {
      const checked = controls.find((x) => x.checked);
      answer = checked ? Number(checked.value) : '';
    } else if (q.kind === 'MULTIPLE_CHOICE') answer = controls.filter((x) => x.checked).map((x) => Number(x.value));
    else if (q.kind === 'TRUE_FALSE') {
      const checked = controls.find((x) => x.checked);
      answer = checked ? checked.value === 'true' : '';
    } else if (q.kind === 'FILL_IN_BLANK') answer = controls.map((x) => x.value);
    else if (q.kind === 'MATCHING') answer = controls.map((x) => x.value === '' ? null : Number(x.value));
    else answer = controls[0] ? controls[0].value : '';
    return [q.question_id, answer];
  }));
}
function dbAssignmentAnswerBlank(value) {
  return value == null || value === '' || (Array.isArray(value) && !value.some((item) => item != null && String(item).trim() !== '')) || (typeof value === 'string' && !value.trim());
}
function dbAssignmentStudentDetail(d, a) {
  const s = d.submissions.find((x) => x.assignment_id === a.id), w = dbAssignmentWindow(a), graded = !!(s && s.graded_at != null);
  const practiceAttempts = (d.practiceAttempts || []).filter((x) => x.assignment_id === a.id)
    .sort((left, right) => Number(left.practice_attempt_number) - Number(right.practice_attempt_number));
  const practiceLimit = Number(a.post_deadline_attempts || 0);
  const practiceRemaining = Math.max(0, practiceLimit - practiceAttempts.length);
  const canStartPractice = w === 'CLOSED' && practiceRemaining > 0;
  const lockedLessonId = dbAssignmentLockedLesson(d, a);
  if (lockedLessonId) {
    const lockedLesson = d.lessons.find((l) => l.id === lockedLessonId);
    const state = d.lessonUnlockStates[lockedLessonId];
    const blocker = state?.blocking_assignment_title ? `Bài tập “${h(state.blocking_assignment_title)}”` : 'Bài tập ở bài học trước';
    const message = state?.block_reason === 'WAITING_GRADING'
      ? `${blocker} đang chờ giáo viên chấm.`
      : state?.block_reason === 'BELOW_THRESHOLD'
        ? `${blocker} chưa đạt ngưỡng nắm vững ${Math.round(Number(state.threshold) * 100)}%.`
        : state?.block_reason === 'WAITING_SUBMISSION'
          ? `Cần nộp ${blocker.toLocaleLowerCase('vi')} trước khi mở bài tập này.`
          : 'Các bài tập đã giao ở bài học trước cần được chấm và đạt ngưỡng riêng.';
    return `${dbAssignmentBreadcrumb(a)}<section class="panel"><div><h2>${h(a.title)}</h2><p class="lead">${dbPill('Chưa mở', 'need')}</p></div><div class="notice">${ic('lock', 16)} Bài tập đang khóa — ${message}${lockedLesson ? ' Bài học liên quan: “' + h(lockedLesson.title) + '”.' : ''}</div></section>`;
  }
  const lockedExistingWork = !!s && !!dbAssignmentLockedLesson(d, a);
  const deleteBtn = s && !graded && w !== 'CLOSED'
    && !lockedExistingWork
    ? dbBtn('Xóa bài nộp', 'deleteUngradedSubmission', { id: s.id }, 'light danger-soft')
    : '';
  const questions = d.studentQuestions || [];
  if (DB_ASSIGNMENT_FLOW && (DB_ASSIGNMENT_FLOW.assignmentId !== a.id || DB_ASSIGNMENT_FLOW.studentId !== (DB.me || {}).id)) {
    DbAssignmentMusic.stopAssignmentMusic();
    DB_ASSIGNMENT_FLOW = null;
  }
  if (DB_ASSIGNMENT_REVIEW && DB_ASSIGNMENT_REVIEW.assignmentId !== a.id) DB_ASSIGNMENT_REVIEW = null;
  const editingSubmission = DB_ASSIGNMENT_FLOW?.assignmentId === a.id && !!DB_ASSIGNMENT_FLOW.editingSubmission;
  const reviewingOriginal = DB.arg.mode === 'review' && !editingSubmission;
  if ((graded || w === 'CLOSED' || reviewingOriginal) && !DB_ASSIGNMENT_REVIEW && !editingSubmission) {
    DB_ASSIGNMENT_REVIEW = { assignmentId: a.id, index: 0 };
  }
  if (DB_ASSIGNMENT_REVIEW && questions.length) DB_ASSIGNMENT_REVIEW.index = Math.max(0, Math.min(questions.length - 1, Number.isInteger(DB_ASSIGNMENT_REVIEW.index) ? DB_ASSIGNMENT_REVIEW.index : 0));
  if (reviewingOriginal) {
    if (DB_ASSIGNMENT_FLOW && DB_ASSIGNMENT_FLOW.assignmentId === a.id) {
      DbAssignmentMusic.stopAssignmentMusic();
      DB_ASSIGNMENT_FLOW = null;
    }
    const result = s && (Number(s.evaluated_count || 0) > 0 || s.feedback)
      ? `<section class="panel" aria-labelledby="db-h-res"><h2 id="db-h-res">${Number(s.evaluated_count || 0) > 0 ? 'Kết quả' : 'Nhận xét của giáo viên'}</h2>
          ${Number(s.evaluated_count || 0) > 0 ? `<div class="facts db-key-facts"><div><span>Câu đúng</span><b>${Number(s.correct_count || 0)} / ${Number(s.evaluated_count || 0)}</b></div>${s.graded_at ? `<div class="db-fact-time"><span>Đánh giá lúc</span><b>${dbDateTime(s.graded_at)}</b></div>` : ''}</div>
          ${s.graded_at == null ? `<p class="muted">Còn ${Math.max(0, questions.length - Number(s.evaluated_count || 0))} câu chưa được đánh giá; các câu này chưa tính vào kết quả.</p>` : ''}` : ''}
          ${s.feedback ? `<div class="db-prose"><b>Nhận xét của giáo viên:</b> ${h(s.feedback)}</div>` : ''}</section>`
      : '';
    return `${dbAssignmentBreadcrumb(a)}
      <section class="panel db-assignment-detail-head" aria-labelledby="db-h-sd">
        <div class="row between"><div><h2 id="db-h-sd">${h(a.title)}</h2><p class="lead">${dbSubmissionPill(a, s)}${s ? ' · nộp lúc ' + dbDateTime(s.submitted_at) : ''}</p></div></div>
        ${dbAssignmentFacts(d, a)}
      </section>
      ${result}
      <section class="panel" aria-labelledby="db-h-sw"><h2 id="db-h-sw">Bài đã nộp</h2>
        ${s ? dbAssignmentStudentQuestions(d, s, false, DB_ASSIGNMENT_REVIEW) : `<div class="notice">${ic('info', 16)}<div>Chưa có bài nộp chính để xem.</div></div>`}
      </section>`;
  }
  const flowMatches = DB_ASSIGNMENT_FLOW && DB_ASSIGNMENT_FLOW.assignmentId === a.id
    && DB_ASSIGNMENT_FLOW.studentId === (DB.me || {}).id;
  if (flowMatches && w === 'CLOSED' && !DB_ASSIGNMENT_FLOW.isPracticeAttempt && canStartPractice) {
    DB_ASSIGNMENT_FLOW = null;
  }
  const activeFlowMatches = DB_ASSIGNMENT_FLOW && DB_ASSIGNMENT_FLOW.assignmentId === a.id
    && DB_ASSIGNMENT_FLOW.studentId === (DB.me || {}).id;
  const canPlayAssignment = !dbIsTeacher() && !lockedExistingWork && questions.length > 0
    && ((!graded && w !== 'CLOSED') || canStartPractice
      || !!(activeFlowMatches && (DB_ASSIGNMENT_FLOW.submitted || DB_ASSIGNMENT_FLOW.editingSubmission)));
  if (canPlayAssignment && !DB_ASSIGNMENT_FLOW) {
    const savedAnswers = (d.assignmentAnswers || []).filter((x) => s && w !== 'CLOSED' && x.submission_id === s.id);
    DB_ASSIGNMENT_FLOW = {
      assignmentId: a.id,
      studentId: (DB.me || {}).id,
      isPracticeAttempt: w === 'CLOSED',
      started: false,
      matchingOrderSeed: crypto.randomUUID(),
      index: 0,
      answers: Object.fromEntries(savedAnswers.map((x) => [x.question_id, x.answer_content])),
      feedback: {},
    };
  }
  const flow = canPlayAssignment ? DB_ASSIGNMENT_FLOW : null;
  const currentPractice = flow?.isPracticeAttempt
    ? practiceAttempts.find((attempt) => attempt.id === flow.submissionId)
    : null;
  const currentSubmission = flow?.isPracticeAttempt ? currentPractice : s;
  const justSubmitted = !!(currentSubmission && flow && flow.submitted);
  if (justSubmitted && !DB_ASSIGNMENT_REVIEW) DB_ASSIGNMENT_REVIEW = { assignmentId: a.id, index: 0 };
  const editSubmittedBtn = s && graded && w !== 'CLOSED' && !lockedExistingWork && !activeFlowMatches
    ? dbBtn('Chỉnh sửa / nộp lại', 'assignmentEditExistingSubmission', { id: a.id }, 'light')
    : '';
  const practiceSummary = practiceLimit
    ? `<p class="muted db-hint">Lượt luyện thêm: <strong class="db-practice-attempt-count">${practiceAttempts.length}/${practiceLimit} đã dùng</strong>. Các lượt này không tính vào kết quả tổng quan.</p>`
    : '';
  if (flow && !flow.started && !flow.submitted) {
    DbAssignmentMusic.stopAssignmentMusic();
    return `${dbAssignmentBreadcrumb(a)}<section class="panel db-assignment-detail-head" aria-labelledby="db-h-sd">
        <div class="row between"><div><h2 id="db-h-sd">${h(a.title)}</h2><p class="lead">${dbSubmissionPill(a, s)}${s ? ' · nộp lúc ' + dbDateTime(s.submitted_at) : ''}</p></div><div class="row">${deleteBtn}</div></div>
        ${dbAssignmentFacts(d, a)}${practiceSummary}
      </section>
      ${dbAssignmentMillionaireIntro(d, a, questions)}`;
  }
  const detailHeader = flow && flow.started
    ? `<header class="db-assignment-play-toolbar"><h2>${h(a.title)}</h2><div class="db-assignment-play-actions">${dbAssignmentSoundControls()}<button type="button" class="btn light" data-act="assignmentExitGame" ${Number.isInteger(flow.lockingIndex) && flow.lockingIndex >= 0 ? 'disabled' : ''}>Rời đấu trường</button></div></header>`
    : `<section class="panel" aria-labelledby="db-h-sd">
        <div class="row between"><div><h2 id="db-h-sd">${h(a.title)}</h2><p class="lead">${dbSubmissionPill(a, s)}${s ? ' · nộp lúc ' + dbDateTime(s.submitted_at) : ''}</p></div><div class="row">${deleteBtn}${editSubmittedBtn}</div></div>
        ${dbAssignmentFacts(d, a)}${practiceSummary}
      </section>`;
  let form;
  if (justSubmitted) form = dbAssignmentStudentQuestions(d, currentSubmission, false, DB_ASSIGNMENT_REVIEW);
  else if (graded && !flow?.isPracticeAttempt && !flow?.editingSubmission) form = `<div class="notice">${ic('info', 16)}<div>Bài đã được chấm nên không sửa được nữa.</div></div>`;
  else if (w === 'CLOSED' && !flow?.isPracticeAttempt) form = `<div class="notice">${ic('info', 16)}<div>${s ? 'Đã hết hạn nên không sửa được bài nộp.' : 'Đã hết hạn nộp bài.'}</div></div>`;
  else if (lockedExistingWork) form = `<div class="notice">${ic('lock', 16)}<div>Bài học đã bị khóa theo lộ trình. Em có thể xem bài đã nộp nhưng không thể chỉnh sửa hoặc nộp lại.</div></div>`;
  else if (!questions.length) form = `<div class="notice">${ic('info', 16)}<div>Bài tập chưa có câu hỏi để làm. Vui lòng liên hệ giáo viên.</div></div>`;
  else form = `<form class="${flow && flow.started ? 'db-assignment-game-form' : ''}" data-act="submitAssignment" data-id="${h(a.id)}" novalidate>
      ${dbAssignmentStudentQuestions(d, flow?.isPracticeAttempt ? null : s, true, flow)}
      ${w === 'LATE' ? `<div class="notice">${ic('info', 16)}<div>Đã quá hạn nộp: bài nộp hoặc sửa lúc này được ghi là nộp muộn.</div></div>` : ''}
      ${dbFormError()}
    </form>`;
  const submittedNotice = justSubmitted ? `<section class="db-assignment-submit-success" role="status"><span aria-hidden="true">✓</span><div><b>${flow.isPracticeAttempt ? `Hoàn thành lượt luyện thêm ${Number(currentSubmission.practice_attempt_number)}/${practiceLimit}` : 'Nộp bài thành công!'}</b><p>${flow.isPracticeAttempt ? 'Các câu hỏi tự chấm đã được hệ thống đánh giá. Lượt này không gửi giáo viên chấm và không tính vào kết quả tổng quan.' : 'Các câu trắc nghiệm được tự đánh dấu đúng/sai. Câu trả lời ngắn chờ giáo viên đánh giá; câu chưa đánh giá chưa được tính vào kết quả.'}</p></div>${flow.isPracticeAttempt ? (practiceRemaining > 0 ? `<button type="button" class="btn light" data-act="assignmentEditSubmitted" data-id="${h(a.id)}">Làm lượt tiếp theo</button>` : '') : (lockedExistingWork ? '' : dbBtn('Chỉnh sửa / nộp lại', 'assignmentEditSubmitted', { id: a.id }, 'light'))}</section>` : '';
  return `${flow && flow.started ? '' : dbAssignmentBreadcrumb(a)}${detailHeader}
  ${s && !flow?.isPracticeAttempt && !flow?.editingSubmission && (Number(s.evaluated_count || 0) > 0 || s.feedback) ? `<section class="panel" aria-labelledby="db-h-res"><h2 id="db-h-res">${Number(s.evaluated_count || 0) > 0 ? 'Kết quả' : 'Nhận xét của giáo viên'}</h2>
      ${Number(s.evaluated_count || 0) > 0 ? `<div class="facts db-key-facts"><div><span>Câu đúng</span><b>${Number(s.correct_count || 0)} / ${Number(s.evaluated_count || 0)}</b></div>${s.graded_at ? `<div class="db-fact-time"><span>Đánh giá lúc</span><b>${dbDateTime(s.graded_at)}</b></div>` : ''}</div>
      ${s.graded_at == null ? `<p class="muted">Còn ${Math.max(0, questions.length - Number(s.evaluated_count || 0))} câu chưa được đánh giá; các câu này chưa tính vào kết quả.</p>` : ''}` : ''}
      ${s.feedback ? `<div class="db-prose"><b>Nhận xét của giáo viên:</b> ${h(s.feedback)}</div>` : ''}</section>` : ''}
  ${submittedNotice}
  ${flow && flow.started ? form : `<section class="panel" aria-labelledby="db-h-sw"><h2 id="db-h-sw">${flow?.isPracticeAttempt && justSubmitted ? 'Câu trả lời của lượt luyện thêm' : 'Câu trả lời'}</h2>
    ${justSubmitted ? form : ((graded && !flow?.editingSubmission) || (w === 'CLOSED' && !flow?.isPracticeAttempt)) ? (s ? dbAssignmentStudentQuestions(d, s, false, DB_ASSIGNMENT_REVIEW) : dbAssignmentStudentQuestions(d, null, false, DB_ASSIGNMENT_REVIEW)) : form}
  </section>`}`;
}
DB_ACT.submitAssignment = (form) => dbRun(form, async () => {
  const a = DB.data.assignments.find((x) => x.id === form.dataset.id);
  const questions = DB.data.studentQuestions || [], answers = dbReadAssignmentAnswers(form, questions);
  if (!questions.length) throw new Error('Bài tập chưa có câu hỏi để làm.');
  if (!DB_ASSIGNMENT_FLOW || Object.keys(DB_ASSIGNMENT_FLOW.feedback || {}).length !== questions.length) {
    throw new Error('Hãy chốt đáp án cho từng câu trước khi nộp bài.');
  }
  const hasAnswer = Object.values(answers).some((answer) => !dbAssignmentAnswerBlank(answer));
  if (!hasAnswer) throw new Error('Hãy trả lời ít nhất một câu trước khi nộp bài.');
  if (!DB_ASSIGNMENT_FLOW) throw new Error('Không tìm thấy lượt làm bài đang mở.');
  DB_ASSIGNMENT_FLOW.submissionToken ||= crypto.randomUUID();
  // Token ổn định trong cả lần thử lại, giúp máy chủ nhận diện yêu cầu nộp trùng.
  const saved = await dbCall(EducMindDB.submitAssignmentAttempt(a.id, DB_ASSIGNMENT_FLOW.submissionToken, questions.map((q) => ({
    question_id: q.question_id,
    answer_content: answers[q.question_id],
  }))));
  DbAssignmentMusic.stopAssignmentMusic();
  DB_ASSIGNMENT_FLOW = { ...DB_ASSIGNMENT_FLOW, assignmentId: a.id, submissionId: saved.id, editingSubmission: false, started: false, submitted: true, index: 0 };
  DB_ASSIGNMENT_REVIEW = { assignmentId: a.id, index: 0 };
  DB.dialog = {
    title: 'Nộp bài thành công!',
    body: DB_ASSIGNMENT_FLOW.isPracticeAttempt
      ? '<p>Lượt luyện thêm đã được hệ thống chấm tự động. Kết quả không được gửi giáo viên và không tính vào thống kê học tập.</p>'
      : '<p>Câu trả lời của em đã được gửi. Các câu trắc nghiệm sẽ được tự đánh dấu đúng/sai; câu trả lời ngắn được tính sau khi giáo viên đánh giá.</p>',
  };
}, 'Đã nộp bài thành công.');
