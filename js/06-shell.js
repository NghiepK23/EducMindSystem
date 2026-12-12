/* Khung và tùy chọn dùng chung cho giao diện Supabase. */
function logout() {
  logged = false;
  role = 'T';
  sess = null;
  authMode = 'login';
  authErr = '';
  authMsg = '';
  authEmail = '';
  backendRecovery = false;
  page = 'home';
  if (typeof dbReset === 'function') dbReset();
  if (supabaseClient) supabaseClient.auth.signOut().catch(console.error);
  render();
}

function toggleSidebar() {
  sidebarCollapsed = !sidebarCollapsed;
  render();
}

function settingsPanel(database, learningSettings, includeLearning = true) {
  const dark = THEME === 'dark';
  return `<section class="panel settings-card" aria-label="Tùy chọn cài đặt">
    <div class="settings-row">
      <span class="settings-row-icon settings-theme-row-icon">${ic('sun', 20)}${ic('moon', 20)}</span>
      <div class="settings-row-copy"><h2>Giao diện</h2><p>Chọn chế độ hiển thị phù hợp với bạn.</p></div>
      <div class="settings-theme-btn" role="group" aria-label="Chọn chế độ hiển thị">
        <button type="button" class="settings-theme-option" data-noicon="1" onclick="setTheme('light')" aria-label="Bật chế độ sáng" title="Bật chế độ sáng" aria-pressed="${!dark}">${ic('sun', 18)}</button>
        <button type="button" class="settings-theme-option" data-noicon="1" onclick="setTheme('dark')" aria-label="Bật chế độ tối" title="Bật chế độ tối" aria-pressed="${dark}">${ic('moon', 18)}</button>
      </div>
    </div>
    <div class="settings-row settings-row-background" role="button" tabindex="0" aria-controls="app-bg-panel" aria-expanded="${layer4BgOpen}" onclick="toggleLayer4BgPanel(event)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();toggleLayer4BgPanel(event)}">
      <span class="settings-row-icon">${ic('image', 20)}</span>
      <div class="settings-row-main">
        <div class="settings-row-background-head">
          <div class="settings-row-copy"><h2>Ảnh nền</h2><p>Tùy chỉnh ảnh nền màn hình chính của bạn.</p></div>
          <div class="settings-background">${layer4BackgroundControls()}</div>
        </div>
      </div>
    </div>
    <div class="settings-row settings-account-row"${database ? ' data-act="openAccount"' : ''}>
      <span class="settings-row-icon">${ic('user', 20)}</span>
      <div class="settings-row-copy"><h2>Tài khoản</h2><p>Quản lý thông tin và tùy chỉnh tài khoản.</p></div>
    </div>
  </section>${includeLearning && database && dbIsTeacher() ? learningSettingsPanel(learningSettings) : ''}`;
}

function learningSettingsPanel(settings) {
  const c = dbClass(), cfg = settings || DB_LEARNING_DEFAULTS;
  const percent = (value, fallback) => Math.round(Number(value ?? fallback) * 100);
  const count = (value, fallback) => Number(value ?? fallback);
  const infoSection = (title, text) => `<section class="settings-learning-help-section"><h3>${h(title)}</h3><p>${h(text)}</p></section>`;
  const learningInfo = `<details class="db-info settings-learning-info">
    <summary aria-label="Thông tin cài đặt học tập" title="Thông tin cài đặt học tập">${ic('info', 18)}</summary>
    <div class="db-info-popover settings-learning-popover" role="note">
      ${infoSection('Mở bài học tuần tự', 'Bài học kế tiếp được mở khi tất cả bài tập đã giao ở bài trước được chấm và đạt ngưỡng riêng của từng bài tập. Bài trước không có bài tập đã giao sẽ không chặn bài sau.')}
      ${infoSection('Ngưỡng và gợi ý', 'Mức giữa hai ngưỡng là “Luyện tập có mục tiêu”. Hệ thống phát hiện lỗ hổng dưới ngưỡng phát hiện và xác nhận khắc phục khi kết quả mới nhất đạt ngưỡng đóng.')}
      ${infoSection('Số câu hỏi cho mỗi gợi ý', 'Ôn lại nội dung: 1–50 câu. Hai chế độ còn lại: 5–50 câu để có thể đáp ứng đủ năm dạng câu hỏi tự chấm được.')}
      <p class="settings-learning-help-note">Gợi ý chỉ được tạo khi ngân hàng đáp ứng đủ số câu và tiêu chí của chế độ; nếu thiếu, hệ thống không tạo gợi ý.</p>
    </div>
  </details>`;
  const field = (label, name, value, hint) => dbField(label, 'settings-' + name,
    `<input id="settings-${name}" name="${name}" type="number" min="0" max="100" step="0.1" value="${value}" required>`, hint);
  const countField = (label, name, value, min = 1) => dbField(label, 'settings-' + name,
    `<input id="settings-${name}" name="${name}" type="number" min="${min}" max="50" step="1" value="${value}" required>`);
  const objectiveRulesInfo = dbInfo(`
    <div class="settings-objective-info">
      <div class="settings-objective-info-intro">
        <b>Cách hệ thống chọn câu hỏi</b>
        <p>Mỗi bộ được tạo từ Ngân hàng câu hỏi, dựa trên mức nắm vững và mục tiêu đã gắn với câu hỏi.</p>
      </div>
      <article class="settings-objective-info-card review">
        <div class="settings-objective-info-number">1</div>
        <div>
          <h4>Ôn lại nội dung</h4>
          <ul>
            <li>Chỉ chọn câu <b>Dễ</b> hoặc <b>Trung bình</b>.</li>
            <li>Ưu tiên câu học sinh vừa trả lời sai gần nhất.</li>
            <li>Bổ sung ngẫu nhiên để đủ số lượng đã cấu hình.</li>
            <li>Có thể mở rộng sang mục tiêu sai liên quan trong cùng bài học.</li>
          </ul>
        </div>
      </article>
      <article class="settings-objective-info-card targeted">
        <div class="settings-objective-info-number">2</div>
        <div>
          <h4>Luyện tập có mục tiêu</h4>
          <ul>
            <li>Bao phủ đầy đủ <b>Dễ</b>, <b>Trung bình</b> và <b>Khó</b>.</li>
            <li>Yêu cầu đủ năm dạng câu tự chấm:</li>
          </ul>
          <div class="settings-objective-info-kinds" aria-label="Năm dạng câu tự chấm">
            <span>Một lựa chọn</span><span>Nhiều lựa chọn</span><span>Đúng / Sai</span><span>Điền khuyết</span><span>Ghép đôi</span>
          </div>
          <p>Câu còn lại được chọn ngẫu nhiên sau khi đáp ứng các điều kiện bắt buộc.</p>
        </div>
      </article>
      <article class="settings-objective-info-card advanced">
        <div class="settings-objective-info-number">3</div>
        <div>
          <h4>Hoạt động nâng cao</h4>
          <ul>
            <li>Chỉ chọn câu <b>Trung bình</b> và <b>Khó</b>.</li>
            <li>Cũng yêu cầu đủ năm dạng câu tự chấm.</li>
            <li>Chỉ tạo khi toàn bộ mục tiêu trong bài học đạt ngưỡng nâng cao.</li>
          </ul>
        </div>
      </article>
      <p class="settings-objective-info-note">Gợi ý chỉ được tạo khi ngân hàng đủ câu phù hợp; nếu thiếu, hệ thống sẽ không tạo bộ câu hỏi.</p>
    </div>
  `, 'Quy tắc chọn câu hỏi cho gợi ý học tập', 'settings-objective-rules-info', true);
  return `<section class="panel settings-learning-card" aria-labelledby="settings-learning-title">
    <div class="settings-learning-heading"><h2 id="settings-learning-title">Cài đặt học tập</h2>${learningInfo}</div>
    ${!c ? `<p class="muted">Chọn hoặc tạo lớp để cấu hình chỉ số học tập.</p>` : ''}
    ${c && !cfg.schemaMissing ? `<form data-act="saveLearningSettings" novalidate>
      <div class="settings-learning-grid">
        <section class="settings-learning-section" aria-labelledby="settings-lesson-rules-title">
          <h3 id="settings-lesson-rules-title">Cài đặt bài học</h3>
          <label class="db-check settings-learning-switch"><input type="checkbox" name="sequential_unlock" ${cfg.sequential_unlock ? 'checked' : ''}> Mở bài học tuần tự</label>
        </section>
        <section class="settings-learning-section" aria-labelledby="settings-assignment-rules-title">
          <h3 id="settings-assignment-rules-title">Cài đặt từng bài tập</h3>
          <div class="settings-learning-inline-field"><label for="settings-lesson_unlock_mastery_threshold">Ngưỡng mặc định cho bài tập mới (%)</label><input id="settings-lesson_unlock_mastery_threshold" name="lesson_unlock_mastery_threshold" type="number" min="0" max="100" step="0.1" value="${percent(cfg.lesson_unlock_mastery_threshold, .8)}" required></div>
          <p class="muted">Bài tập đã tạo giữ ngưỡng riêng. Có thể chỉnh ngưỡng mở bài học tiếp theo tại Bài tập → Sửa bài tập.</p>
          ${dbBtn('Mở danh sách bài tập', 'go', { page: 'assignments' }, 'light mini')}
        </section>
        <section class="settings-learning-section" aria-labelledby="settings-objective-rules-title">
          <div class="settings-objective-rules-heading">
            <h3 id="settings-objective-rules-title">Ngưỡng và gợi ý học tập</h3>
            ${objectiveRulesInfo}
          </div>
        ${field('Ngưỡng phát hiện lỗ hổng khi có kết quả mới nhất (< %)', 'gap_open_threshold', percent(cfg.gap_open_threshold, .4))}
        ${field('Ngưỡng xác nhận đóng lỗ hổng từ (%)', 'gap_close_threshold', percent(cfg.gap_close_threshold, .5))}
        ${field('Ngưỡng chuyển từ “Cần ôn” sang “Đang tiến bộ” (≥ %)', 'mastery_need_threshold', percent(cfg.mastery_need_threshold, .4))}
        ${field('Ngưỡng chuyển từ “Đang tiến bộ” sang “Vững” (≥ %)', 'mastery_good_threshold', percent(cfg.mastery_good_threshold, .7))}
        ${field('Ngưỡng tối đa cho “Ôn lại nội dung” (%)', 'recommendation_review_threshold', percent(cfg.recommendation_review_threshold, .4))}
        ${field('Ngưỡng bắt đầu “Hoạt động nâng cao” (%)', 'recommendation_advanced_threshold', percent(cfg.recommendation_advanced_threshold, .7))}
        <div class="settings-learning-counts"><h3>Số câu hỏi cho mỗi gợi ý</h3><div class="settings-learning-count-grid">
          ${countField('Ôn lại nội dung', 'practice_review_question_count', count(cfg.practice_review_question_count, 8))}
          ${countField('Luyện tập có mục tiêu', 'practice_targeted_question_count', count(cfg.practice_targeted_question_count, 10), 5)}
          ${countField('Hoạt động nâng cao', 'practice_advanced_question_count', count(cfg.practice_advanced_question_count, 12), 5)}
        </div></div>
        <label class="db-check settings-learning-switch settings-learning-switch-wide"><input type="checkbox" name="allow_advanced_recommendation_skip" ${c.allow_advanced_recommendation_skip ? 'checked' : ''}> Cho phép học sinh bỏ qua gợi ý “Hoạt động nâng cao”</label>
        </section>
      </div>
      ${dbFormError()}<button type="submit" class="btn">${ic('check', 16)}Lưu cài đặt học tập</button>
    </form>` : cfg.schemaMissing ? `<div class="notice" role="alert"><div>Cơ sở dữ liệu chưa có đủ cấu hình học tập. Hãy áp dụng các migration <code>20261206000000_configure_practice_question_counts.sql</code>, <code>20261207100000_unlock_lessons_from_assignment_results.sql</code> và <code>20261212120000_configure_mastery_tier_thresholds.sql</code>, rồi tải lại trang này.</div></div>` : ''}
  </section>`;
}
