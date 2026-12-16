/* EducMind · js/db/15-admin.js
   Giao diện quản trị: tài khoản, lớp học, thông báo, phản hồi, nhật ký, danh mục
   và AI Control Center. Các thay đổi nhạy cảm luôn được thực hiện qua EducMindDB. */

let DB_ADMIN_OVERVIEW_PERIOD = '7d';
const DB_ADMIN_DISCLOSURE_STATE = new Map();
document.addEventListener('toggle', (event) => {
  const disclosure = event.target;
  if (disclosure instanceof HTMLDetailsElement && disclosure.dataset.adminDisclosure) {
    DB_ADMIN_DISCLOSURE_STATE.set(disclosure.dataset.adminDisclosure, disclosure.open);
  }
}, true);
const dbAdminDisclosureAttrs = (key, defaultOpen = false) => {
  const open = DB_ADMIN_DISCLOSURE_STATE.has(key) ? DB_ADMIN_DISCLOSURE_STATE.get(key) : defaultOpen;
  return `data-admin-disclosure="${h(key)}"${open ? ' open' : ''}`;
};
const dbAdminNumber = (value) => Number(value || 0).toLocaleString('vi-VN');
const dbAdminPercent = (part, total) => total > 0 ? Math.round((part / total) * 100) : 0;
function dbAdminInviteRowMarkup(index) {
  return `<tr data-admin-invite-row>
    <td><input type="email" data-admin-invite-email maxlength="254" autocomplete="email" placeholder="ten@example.com" aria-label="Email tài khoản ${index}"></td>
    <td><div class="db-admin-invite-name-cell">
      <input type="text" data-admin-invite-name maxlength="120" autocomplete="name" placeholder="Họ và tên" aria-label="Họ và tên tài khoản ${index}">
      <button type="button" class="btn danger mini db-admin-invite-remove" data-act="adminRemoveInviteRow" aria-label="Xóa dòng ${index}" ${index === 1 ? 'disabled' : ''}>×</button>
    </div></td>
  </tr>`;
}
function dbAdminSyncInviteRowActions(form) {
  const rows = [...form.querySelectorAll('[data-admin-invite-row]')];
  rows.forEach((row, index) => {
    const number = index + 1;
    row.querySelector('[data-admin-invite-email]')?.setAttribute('aria-label', `Email tài khoản ${number}`);
    row.querySelector('[data-admin-invite-name]')?.setAttribute('aria-label', `Họ và tên tài khoản ${number}`);
    row.querySelector('[data-act="adminRemoveInviteRow"]')?.setAttribute('aria-label', `Xóa dòng ${number}`);
    const removeButton = row.querySelector('[data-act="adminRemoveInviteRow"]');
    if (removeButton) removeButton.disabled = rows.length <= 1;
  });
  const addButton = form.querySelector('[data-act="adminAddInviteRow"]');
  if (addButton) addButton.disabled = rows.length >= 50;
}
const DB_ADMIN_NOTIFICATION_MAX_FILES = 10;
const DB_ADMIN_NOTIFICATION_MAX_SIZE = 50 * 1024 * 1024;
const DB_ADMIN_NOTIFICATION_ALLOWED_MIMES = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif',
  'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4', 'audio/aac',
  'video/mp4', 'video/webm', 'video/ogg', 'video/quicktime',
]);
const dbAdminNotificationMime = (file) => {
  const type = (file.type || '').toLowerCase();
  if (DB_ADMIN_NOTIFICATION_ALLOWED_MIMES.has(type)) return type;
  const ext = (file.name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
  return ({
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac',
    mp4: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime', m4v: 'video/mp4',
  })[ext] || '';
};
async function dbAdminFeedbackFiles(feedback) {
  const paths = feedback.flatMap((item) => (Array.isArray(item.attachments) ? item.attachments : [])
    .map((attachment) => attachment.storage_path).filter(Boolean));
  if (!paths.length) return feedback;
  let signedFiles;
  try {
    signedFiles = await dbCall(EducMindDB.adminUserFeedbackFileUrls(paths));
  } catch (error) {
    dbLogError(error);
    return feedback.map((item) => ({
      ...item,
      attachments: (item.attachments || []).map((attachment) => ({ ...attachment, signed_error: dbErrText(error) })),
    }));
  }
  const signedByPath = new Map((signedFiles || []).map((file) => [file.path, file]));
  return feedback.map((item) => ({
    ...item,
    attachments: (item.attachments || []).map((attachment) => {
      const signed = signedByPath.get(attachment.storage_path);
      return signed?.signedUrl
        ? { ...attachment, signed_url: signed.signedUrl }
        : { ...attachment, signed_error: signed?.error ? dbErrText(signed.error) : 'Không thể tạo liên kết tệp.' };
    }),
  }));
}
function dbAdminFeedbackAttachmentMarkup(attachments) {
  if (!attachments.length) return '<span class="muted">Không có tệp</span>';
  return `<ul class="db-admin-feedback-attachments">${attachments.map((attachment) => {
    const url = dbAdminNotificationSafeUrl(attachment.signed_url);
    const name = attachment.file_name || 'Tệp đính kèm';
    const size = Number(attachment.size) > 0 ? ` · ${(Number(attachment.size) / 1048576).toFixed(2)} MB` : '';
    return `<li>${url
      ? `<button type="button" class="db-admin-feedback-file" data-act="previewAdminFeedbackFile" data-url="${h(url)}" data-mime="${h(attachment.mime_type || '')}" data-name="${h(name)}">${h(name)}${size}</button>`
      : `<span role="alert">Không tải được ${h(name)}: ${h(attachment.signed_error || 'Liên kết tệp không hợp lệ.')}</span>`}</li>`;
  }).join('')}</ul>`;
}
function dbAdminFeedbackListMarkup(feedback) {
  const newestFirst = [...feedback].sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
  const rows = newestFirst.map((item) => `<tr>
    <td class="db-admin-feedback-date">${h(dbDateTime(item.created_at))}</td>
    <td><b>${h(item.sender_name || item.sender_email || 'Người dùng')}</b><small>${item.sender_role === 'TEACHER' ? 'Giáo viên' : 'Học sinh'}</small></td>
    <td><b class="db-admin-feedback-title">${h(item.title)}</b><details class="db-admin-feedback-details"><summary>Xem nội dung</summary><p class="db-admin-feedback-content">${h(item.content)}</p></details></td>
    <td>${dbAdminFeedbackAttachmentMarkup(Array.isArray(item.attachments) ? item.attachments : [])}</td>
    <td>${dbBtn('Xóa', 'adminDeleteFeedback', { id: item.feedback_id }, 'danger mini')}</td>
  </tr>`).join('');
  return `<div class="tablewrap db-admin-feedback-table-wrap"><table class="db-admin-feedback-table">
    <thead><tr><th scope="col">Ngày gửi</th><th scope="col">Người gửi</th><th scope="col">Góp ý</th><th scope="col">Tệp đính kèm</th><th scope="col">Thao tác</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="5" class="db-admin-feedback-empty">Chưa có góp ý hoặc báo lỗi nào.</td></tr>'}</tbody>
  </table></div>`;
}
DB_ACT.previewAdminFeedbackFile = (el) => {
  const url = dbAdminNotificationSafeUrl(el.dataset.url);
  const mime = el.dataset.mime || '';
  const name = el.dataset.name || 'Tệp đính kèm';
  if (!url || !DB_ADMIN_NOTIFICATION_ALLOWED_MIMES.has(mime)) throw new Error('Không thể xem trước tệp đính kèm này.');
  const preview = mime.startsWith('image/')
    ? `<img src="${h(url)}" alt="${h(name)}">`
    : mime.startsWith('audio/')
      ? `<audio src="${h(url)}" controls preload="metadata">Trình duyệt không hỗ trợ phát âm thanh.</audio>`
      : `<video src="${h(url)}" controls playsinline preload="metadata">Trình duyệt không hỗ trợ phát video.</video>`;
  dbOpenDialog({
    title: h(name),
    body: `<div class="db-admin-feedback-preview">${preview}</div>`,
    wide: true,
    preservePage: true,
  });
};
DB_ACT.adminDeleteFeedback = (el) => {
  const item = DB.data?.feedback?.find((feedback) => feedback.feedback_id === el.dataset.id);
  if (!item) throw new Error('Không tìm thấy góp ý cần xóa.');
  const paths = (item.attachments || []).map((attachment) => attachment.storage_path).filter(Boolean);
  return dbConfirm(
    `Xóa góp ý “${h(item.title)}”?`,
    'Thao tác này sẽ xóa vĩnh viễn nội dung góp ý và các tệp đính kèm.',
    'Xóa góp ý',
    async () => {
      const canDelete = await dbCall(EducMindDB.adminCanDeleteUserFeedback(item.feedback_id));
      if (!canDelete) throw new Error('Góp ý không còn tồn tại hoặc chưa thể xóa.');
      if (paths.length) await dbCall(EducMindDB.removeUserFeedbackFiles(paths));
      const deleted = await dbCall(EducMindDB.adminDeleteUserFeedback(item.feedback_id));
      if (!deleted) throw new Error('Góp ý không còn tồn tại hoặc chưa thể xóa.');
      toast('Đã xóa góp ý.');
    },
    true,
  );
};
function dbAdminHome(data) {
  const users = data.users || {}, classes = data.classes || {}, content = data.content || {}, alerts = data.alerts || {};
  const period30d = DB_ADMIN_OVERVIEW_PERIOD === '30d';
  const newAccounts = period30d ? users.new_30d : users.new_7d;
  const newTeachers = period30d ? users.new_teachers_30d : users.new_teachers_7d;
  const newStudents = period30d ? users.new_students_30d : users.new_students_7d;
  const newAdministrators = period30d ? users.new_administrators_30d : users.new_administrators_7d;
  const teacherPercent = dbAdminPercent(users.teachers, users.total);
  const studentPercent = dbAdminPercent(users.students, users.total);
  const administratorPercent = dbAdminPercent(users.administrators, users.total);
  const totalAlerts = Number(alerts.inactive_users || 0) + Number(alerts.data_anomalies || 0);
  const kpis = [
    { key: 'users', eyebrow: 'TÀI KHOẢN', title: 'Tổng tài khoản', value: users.total, detail: `${dbAdminNumber(users.teachers)} giáo viên · ${dbAdminNumber(users.students)} học sinh · ${dbAdminNumber(users.administrators)} quản trị`, tone: 'users', page: 'adminAccounts', icon: 'students' },
    { key: 'growth', eyebrow: 'TĂNG TRƯỞNG', title: 'Tài khoản mới', value: `+${dbAdminNumber(users.new_7d)}`, detail: `7 ngày qua · 30 ngày: +${dbAdminNumber(users.new_30d)}`, tone: 'growth', page: 'adminAccounts', icon: 'dashboard' },
    { key: 'classes', eyebrow: 'LỚP HỌC', title: 'Lớp học', value: classes.total, detail: `${dbAdminNumber(classes.active)} đang hoạt động · ${dbAdminNumber(classes.archived)} đã đóng`, tone: 'classes', page: 'adminClasses', icon: 'classes' },
    { key: 'content', eyebrow: 'NỘI DUNG', title: 'Học liệu hệ thống', value: `${dbAdminNumber(content.courses)} khóa học`, detail: `${dbAdminNumber(content.lessons)} bài học · ${dbAdminNumber(content.assignments)} bài tập`, tone: 'content', page: 'adminClasses', icon: 'lessons' },
  ];

  return `<div class="db-admin-overview">
    <section class="db-admin-overview-heading">
      <div>
        <span class="db-admin-eyebrow">KHU VỰC QUẢN TRỊ</span>
        <h2>Tổng quan hệ thống</h2>
        <p>Theo dõi tài khoản, lớp học, học liệu và các vấn đề cần rà soát.</p>
      </div>
      <span class="db-admin-scope"><i></i> Thống kê toàn hệ thống</span>
    </section>

    <section class="db-admin-kpis" aria-label="Chỉ số tổng quan hệ thống">
      ${kpis.map((card) => `<button type="button" class="db-admin-kpi ${card.tone}" data-act="go" data-page="${card.page}" aria-label="Mở ${card.title}">
        <span class="db-admin-kpi-top"><span>${card.eyebrow}</span><b aria-hidden="true">${ic(card.icon, 18)}</b></span>
        <span class="db-admin-kpi-title">${card.title}</span>
        <strong>${h(typeof card.value === 'number' ? dbAdminNumber(card.value) : card.value)}</strong>
        <span class="db-admin-kpi-detail">${h(card.detail)}</span>
      </button>`).join('')}
    </section>

    <section class="db-admin-dashboard-grid" aria-label="Chi tiết hoạt động và cảnh báo">
      <div class="db-admin-dashboard-main">
        <article class="db-admin-card" id="db-admin-growth">
          <div class="db-admin-card-heading">
            <div><span class="db-admin-eyebrow">NGƯỜI DÙNG HỆ THỐNG</span><h3>Tài khoản mới &amp; cơ cấu vai trò</h3></div>
            <div class="db-admin-period" role="group" aria-label="Chọn mốc thời gian tài khoản mới">
              <button type="button" data-act="adminOverviewPeriod" data-period="7d" aria-pressed="${!period30d}">7 ngày</button>
              <button type="button" data-act="adminOverviewPeriod" data-period="30d" aria-pressed="${period30d}">30 ngày</button>
            </div>
          </div>
          <div class="db-admin-growth-summary">
            <div><strong>+${dbAdminNumber(newAccounts)}</strong><span>tài khoản mới trong ${period30d ? '30' : '7'} ngày qua</span></div>
            <p>${dbAdminNumber(newTeachers)} giáo viên <i>·</i> ${dbAdminNumber(newStudents)} học sinh <i>·</i> ${dbAdminNumber(newAdministrators)} quản trị</p>
          </div>
          <div class="db-admin-role-bars">
            <div class="db-admin-role-row">
              <div><span>Giáo viên</span><b>${dbAdminNumber(users.teachers)} <i>·</i> ${teacherPercent}%</b></div>
              <span class="db-admin-progress"><i class="teacher" style="width:${teacherPercent}%"></i></span>
            </div>
            <div class="db-admin-role-row">
              <div><span>Học sinh</span><b>${dbAdminNumber(users.students)} <i>·</i> ${studentPercent}%</b></div>
              <span class="db-admin-progress"><i class="student" style="width:${studentPercent}%"></i></span>
            </div>
            <div class="db-admin-role-row">
              <div><span>Quản trị viên</span><b>${dbAdminNumber(users.administrators)} <i>·</i> ${administratorPercent}%</b></div>
              <span class="db-admin-progress"><i class="administrator" style="width:${administratorPercent}%"></i></span>
            </div>
          </div>
        </article>

        <article class="db-admin-card">
          <div class="db-admin-card-heading"><div><span class="db-admin-eyebrow">HỌC LIỆU TOÀN HỆ THỐNG</span><h3>Khóa học, bài học &amp; bài tập</h3></div></div>
          <div class="db-admin-content-rows">
            ${[
              ['Khóa học', content.courses, 'course'],
              ['Bài học', content.lessons, 'lesson'],
              ['Bài tập', content.assignments, 'assignment'],
            ].map(([label, value, tone]) => `<div class="db-admin-content-row">
              <span><b>${label}</b></span><strong class="${tone}">${dbAdminNumber(value)}</strong>
            </div>`).join('')}
          </div>
        </article>
      </div>

      <aside class="db-admin-dashboard-aside">
        <article class="db-admin-card db-admin-alerts">
          <div class="db-admin-card-heading">
            <div><span class="db-admin-eyebrow">CẦN KIỂM TRA</span><h3>Cảnh báo hệ thống</h3></div>
            <span class="db-admin-alert-count ${totalAlerts ? 'has-alerts' : 'healthy'}">${dbAdminNumber(totalAlerts)}</span>
          </div>
          ${totalAlerts ? `<div class="db-admin-alert-list">
              <div><span><b>Tài khoản chưa xác nhận email</b><small>Chưa hoàn tất xác thực email.</small></span><strong>${dbAdminNumber(alerts.inactive_users)}</strong></div>
              <div><span><b>Dữ liệu cần rà soát</b><small>Hồ sơ thiếu tên hoặc lớp thiếu cấu hình hợp lệ.</small></span><strong>${dbAdminNumber(alerts.data_anomalies)}</strong></div>
            </div>
            ${dbBtn('Mở danh sách tài khoản', 'go', { page: 'adminAccounts' }, 'light mini')}`
            : `<div class="db-admin-healthy"><b>Hệ thống đang ổn định</b><p>Không phát hiện tài khoản chờ xác thực hoặc mục dữ liệu cần rà soát.</p></div>`}
        </article>

        <article class="db-admin-card">
          <div class="db-admin-card-heading"><div><span class="db-admin-eyebrow">THAO TÁC NHANH</span><h3>Khu vực quản trị</h3></div></div>
          <div class="db-admin-quick-actions">
            <div><span><b>Quản lý tài khoản</b><small>Tìm kiếm, đổi vai trò hoặc khóa/mở khóa.</small></span>${dbBtn('Mở', 'go', { page: 'adminAccounts' }, 'light mini')}</div>
            <div><span><b>Quản lý lớp học</b><small>Xem lớp và giáo viên phụ trách.</small></span>${dbBtn('Mở', 'go', { page: 'adminClasses' }, 'light mini')}</div>
          </div>
        </article>
      </aside>
    </section>
  </div>`;
}

DB_ACT.adminOverviewPeriod = (el) => {
  if (!['7d', '30d'].includes(el.dataset.period)) throw new Error('Khoảng thời gian không hợp lệ.');
  DB_ADMIN_OVERVIEW_PERIOD = el.dataset.period;
  render();
};

/* Phản hồi quản trị: tải bản ghi trước, sau đó ký URL các tệp theo lô; lỗi ký URL
   được giữ trên từng attachment để trang vẫn hiển thị được danh sách. */
DB_PAGES.adminFeedback = {
  title: 'Gợi ý và phản hồi',
  sub: 'Xem, xem trước tệp đính kèm và quản lý phản hồi từ giáo viên, học sinh.',
  noClass: true,
  async load() {
    const feedback = await dbCall(EducMindDB.adminListUserFeedback());
    return { feedback: await dbAdminFeedbackFiles(feedback || []) };
  },
  view(d) {
    const feedback = d.feedback || [];
    return `<section class="panel db-admin-feedback-panel">
        <div class="db-admin-panel-heading">
          <h2>Gợi ý và phản hồi</h2>
          ${dbInfo(`Hiển thị ${feedback.length} phản hồi gần nhất, theo thứ tự mới nhất trước. Tệp đính kèm chỉ người quản trị mới mở được.`, 'Thông tin góp ý và phản hồi')}
        </div>
        ${dbAdminFeedbackListMarkup(feedback)}
      </section>`;
  },
};

/* Danh sách tài khoản dùng chọn người nhận; quản trị viên không nằm trong tập gửi. */
DB_PAGES.adminNotifications = {
  title: 'Gửi thông báo',
  sub: 'Gửi thông báo đến tất cả người dùng, nhiều tài khoản được chọn hoặc theo vai trò.',
  noClass: true,
  async load() {
    return { accounts: await dbCall(EducMindDB.adminListAccounts()) };
  },
  view(d) {
    const accounts = d.accounts || [];
    const recipientAccounts = accounts.filter((a) => String(a.role || '').toUpperCase() !== 'ADMIN');
    return `<section class="panel db-admin-broadcast-panel">
        <div class="db-admin-panel-heading">
          <h2>Gửi thông báo</h2>
          ${dbInfo(`Gửi cho tất cả người dùng, nhiều tài khoản được chọn hoặc theo vai trò (không gồm quản trị viên). Có thể đính kèm tối đa ${DB_ADMIN_NOTIFICATION_MAX_FILES} ảnh, âm thanh, video hoặc liên kết; tổng dung lượng tệp tối đa 50 MB.`, 'Thông tin gửi thông báo')}
        </div>
        <form class="db-admin-broadcast" data-act="adminSendNotification" novalidate>
          <div class="db-admin-recipient-mode">
            <span class="db-admin-recipient-label">Người nhận</span>
            <input id="db-admin-recipient-search" class="db-admin-recipient-search" type="search" placeholder="Tìm tên hoặc email" aria-label="Tìm người dùng nhận thông báo" data-input="adminRecipientSearch">
            <div class="db-assignment-filter-menu-wrap db-admin-recipient-filter-wrap">
              <button type="button" class="btn light icon-only db-assignment-filter-trigger" data-act="adminNotificationRecipientMenu" aria-label="Chọn cách gửi thông báo" title="Cách gửi thông báo" aria-haspopup="menu" aria-expanded="false" aria-controls="db-admin-recipient-mode-menu">
                <span class="db-assignment-filter-lines" aria-hidden="true"><i></i><i></i><i></i></span>
              </button>
              <div id="db-admin-recipient-mode-menu" class="db-assignment-filter-menu db-admin-recipient-menu" role="menu" aria-label="Cách gửi thông báo" hidden>
                <div class="db-assignment-filter-section" role="group" aria-label="Cách gửi">
                  <b>Chọn cách gửi</b>
                  <button type="button" class="db-assignment-filter-option selected" role="menuitemradio" aria-checked="true" data-act="adminNotificationRecipientOption" data-mode="all">Tất cả người dùng<span aria-hidden="true">✓</span></button>
                  <button type="button" class="db-assignment-filter-option" role="menuitemradio" aria-checked="false" data-act="adminNotificationRecipientOption" data-mode="users">Chọn nhiều tài khoản<span aria-hidden="true"></span></button>
                  <button type="button" class="db-assignment-filter-option" role="menuitemradio" aria-checked="false" data-act="adminNotificationRecipientOption" data-mode="role">Theo vai trò<span aria-hidden="true"></span></button>
                </div>
              </div>
            </div>
            <select name="recipient_mode" hidden aria-hidden="true" tabindex="-1">
              <option value="all" selected>Tất cả người dùng</option>
              <option value="users">Chọn nhiều tài khoản</option>
              <option value="role">Theo vai trò</option>
            </select>
          </div>
          <label class="db-admin-recipient-role" hidden><span>Vai trò</span>
            <div class="settings-theme-btn db-admin-recipient-role-options" role="group" aria-label="Vai trò nhận thông báo">
              <button type="button" class="settings-theme-option db-admin-recipient-role-option" data-act="adminNotificationRecipientRole" data-role="TEACHER" aria-pressed="true" disabled>Giáo viên</button>
              <button type="button" class="settings-theme-option db-admin-recipient-role-option" data-act="adminNotificationRecipientRole" data-role="STUDENT" aria-pressed="false" disabled>Học sinh</button>
            </div>
            <select name="recipient_role" hidden aria-hidden="true" tabindex="-1" disabled>
              <option value="TEACHER">Giáo viên</option>
              <option value="STUDENT">Học sinh</option>
            </select>
            <small>Quản trị viên không thuộc nhóm gửi theo vai trò.</small>
          </label>
          <div id="db-admin-recipient-accounts" class="db-admin-recipient-accounts db-admin-broadcast-wide" role="group" aria-labelledby="db-admin-recipient-accounts-label" aria-describedby="db-admin-recipient-help" hidden>
            <b id="db-admin-recipient-accounts-label">Chọn một hoặc nhiều tài khoản</b>
            <div class="db-admin-recipient-list-scroll" tabindex="0" role="region" aria-label="Danh sách tài khoản nhận thông báo">
              <table class="db-admin-recipient-table">
                <thead><tr><th scope="col">Vai trò</th><th scope="col">Người dùng</th><th scope="col">Email</th></tr></thead>
                <tbody>${recipientAccounts.length ? recipientAccounts.map((a) => {
                  const name = a.full_name || 'Chưa đặt tên';
                  const roleLabel = String(a.role || '').toUpperCase() === 'TEACHER' ? 'Giáo viên' : 'Học sinh';
                  return `<tr data-search="${h(dbSearchKey(`${roleLabel} ${name} ${a.email}`))}">
                    <td><label class="db-admin-recipient-role-choice"><input type="checkbox" name="recipient_ids" data-multi value="${h(a.user_id)}" aria-label="Chọn ${h(name)} (${h(a.email)})" disabled><span>${roleLabel}</span></label></td>
                    <td>${h(name)}</td>
                    <td>${h(a.email)}</td>
                  </tr>`;
                }).join('') : '<tr><td colspan="3">Chưa có tài khoản để chọn.</td></tr>'}
                ${recipientAccounts.length ? '<tr data-recipient-search-empty hidden><td colspan="3">Không tìm thấy người dùng phù hợp.</td></tr>' : ''}</tbody>
              </table>
            </div>
            <small id="db-admin-recipient-help">Chọn một hoặc nhiều tài khoản để gửi thông báo.</small>
          </div>
          <label class="db-admin-broadcast-wide">Tiêu đề<input name="title" maxlength="200" required></label>
          <label class="db-admin-broadcast-wide">Nội dung<textarea name="content" rows="4" maxlength="5000" required></textarea></label>
          <label class="db-admin-broadcast-wide">Tệp đính kèm<input name="attachment_files" type="file" multiple accept="image/*,audio/*,video/*"></label>
          <label class="db-admin-broadcast-wide">Liên kết <small>(mỗi dòng một địa chỉ web)</small><textarea name="links" rows="3" placeholder="https://example.com/tài-liệu"></textarea></label>
          ${dbFormError()}
          <button type="submit" class="btn primary">Gửi thông báo</button>
        </form>
      </section>`;
  },
};

const DB_ADMIN_PRESENCE_POLL_MS = 15000;
let DB_ADMIN_PRESENCE_POLL = null;
function dbAdminApplyAccountPresence(onlineUserIds) {
  const onlineIds = new Set(onlineUserIds || []);
  document.querySelectorAll('[data-admin-account-presence]').forEach((badge) => {
    const online = onlineIds.has(badge.dataset.userId);
    badge.className = `pill ${online ? 'good' : 'plain'} db-admin-presence ${online ? 'is-online' : 'is-offline'}`;
    badge.textContent = online ? 'Online' : 'Offline';
    badge.setAttribute('aria-label', online ? 'Đang trực tuyến' : 'Đang ngoại tuyến');
    badge.title = online ? 'Tài khoản đang có phiên đăng nhập' : 'Không có phiên đăng nhập hoạt động';
  });
}
function dbAdminMarkAccountPresenceUnknown() {
  document.querySelectorAll('[data-admin-account-presence]').forEach((badge) => {
    badge.className = 'pill warn db-admin-presence is-unknown';
    badge.textContent = 'Không rõ';
    badge.setAttribute('aria-label', 'Không xác định được trạng thái phiên');
    badge.title = 'Không thể cập nhật trạng thái phiên';
  });
}
async function dbAdminRefreshAccountPresence() {
  if (!dbActive() || !dbIsAdmin() || DB.page !== 'adminAccounts' || document.visibilityState === 'hidden') return;
  try {
    const onlineUserIds = await dbCall(EducMindDB.adminListOnlineAccountIds());
    // Chỉ áp dụng kết quả nếu trang/vai trò còn đúng sau khi yêu cầu bất đồng bộ hoàn tất.
    if (dbActive() && dbIsAdmin() && DB.page === 'adminAccounts') dbAdminApplyAccountPresence(onlineUserIds);
  } catch (error) {
    if (!dbActive() || !dbIsAdmin() || DB.page !== 'adminAccounts') return;
    dbLogError(error);
    dbAdminMarkAccountPresenceUnknown();
  }
}
function dbAdminStartAccountPresencePolling() {
  dbAdminStopAccountPresencePolling();
  DB_ADMIN_PRESENCE_POLL = setInterval(() => void dbAdminRefreshAccountPresence(), DB_ADMIN_PRESENCE_POLL_MS);
}
function dbAdminStopAccountPresencePolling() {
  if (DB_ADMIN_PRESENCE_POLL) {
    clearInterval(DB_ADMIN_PRESENCE_POLL);
    DB_ADMIN_PRESENCE_POLL = null;
  }
}

/* Danh sách tài khoản ghép với trạng thái phiên trực tuyến; polling chỉ chạy khi trang
   đang hoạt động và được dừng trong leave() để không phát sinh truy vấn nền thừa. */
DB_PAGES.adminAccounts = {
  title: 'Tài khoản',
  sub: 'Quản lý vai trò và trạng thái tài khoản.',
  noClass: true,
  async load() {
    const [accounts, onlineUserIds] = await Promise.all([
      dbCall(EducMindDB.adminListAccounts()),
      dbCall(EducMindDB.adminListOnlineAccountIds()),
    ]);
    if (dbActive() && dbIsAdmin() && DB.page === 'adminAccounts') dbAdminStartAccountPresencePolling();
    return { accounts, onlineUserIds };
  },
  leave() { dbAdminStopAccountPresencePolling(); },
  view(d) {
    const accounts = d.accounts || [];
    const onlineIds = new Set(d.onlineUserIds || []);
    return `<section class="panel">
      <div class="db-filter-bar db-admin-account-tools">
        <input id="db-admin-account-search" type="search" placeholder="Tìm email hoặc họ tên" aria-label="Tìm tài khoản" data-change="filterAdminAccounts">
        <div class="db-admin-account-toolbar-actions">
          <div class="db-admin-filter-menu-wrap">
            <button type="button" class="btn light icon-only db-assignment-filter-trigger" data-act="adminFilterMenu" aria-label="Lọc tài khoản" title="Lọc tài khoản" aria-haspopup="menu" aria-expanded="false" aria-controls="db-admin-account-filter-menu">
              <span class="db-assignment-filter-lines" aria-hidden="true"><i></i><i></i><i></i></span>
            </button>
            <div id="db-admin-account-filter-menu" class="db-assignment-filter-menu db-admin-filter-menu" role="menu" aria-label="Lọc tài khoản" hidden>
              <label>Vai trò<select id="db-admin-account-role" aria-label="Lọc vai trò" data-change="filterAdminAccounts">
                <option value="">Tất cả vai trò</option>
                <option value="ADMIN">Quản trị viên</option>
                <option value="TEACHER">Giáo viên</option>
                <option value="STUDENT">Học sinh</option>
              </select></label>
              <label>Trạng thái<select id="db-admin-account-status" aria-label="Lọc trạng thái" data-change="filterAdminAccounts">
                <option value="">Tất cả trạng thái</option>
                <option value="locked">Đã khóa</option>
                <option value="active">Đang hoạt động</option>
              </select></label>
            </div>
          </div>
        </div>
      </div>
      <div class="db-admin-export-bar">
        <button type="button" class="btn light mini db-admin-export-secondary" data-act="adminResetAllPasswords">Đặt lại mật khẩu hàng loạt</button>
        <button type="button" class="btn light icon-only db-admin-export-trigger" data-act="adminExportTable" data-kind="accounts" aria-label="Tải xuống/Xuất" title="Tải xuống/Xuất">${ic('download', 22)}</button>
      </div>
      <div class="db-admin-table-wrap">
        <table class="db-admin-table">
          <thead><tr><th>Tài khoản</th><th>Vai trò</th><th>Trạng thái</th><th>Online</th><th>Mật khẩu</th><th>Thao tác</th></tr></thead>
          <tbody>
            ${accounts.length ? accounts.map((a) => `
              <tr data-admin-account-row data-search="${h(dbSearchKey(a.full_name + ' ' + a.email))}" data-role="${h(a.role)}" data-status="${a.account_locked ? 'locked' : 'active'}">
                <td><b>${h(a.full_name || 'Chưa đặt tên')}</b><div class="muted">${h(a.email)}</div></td>
                <td>
                  ${a.role === 'ADMIN' ? '<span class="pill">Quản trị viên</span>' : `
                    <select aria-label="Vai trò của ${h(a.email)}" data-change="adminSetRole" data-id="${h(a.user_id)}" data-self="${a.user_id === DB.me.id}">
                      <option value="TEACHER" ${a.role === 'TEACHER' ? 'selected' : ''}>Giáo viên</option>
                      <option value="STUDENT" ${a.role === 'STUDENT' ? 'selected' : ''}>Học sinh</option>
                    </select>`}
                </td>
                <td>${a.account_locked ? '<span class="pill warn">Đã khóa</span>' : '<span class="pill good">Đang hoạt động</span>'}</td>
                <td><span class="pill ${onlineIds.has(a.user_id) ? 'good' : 'plain'} db-admin-presence ${onlineIds.has(a.user_id) ? 'is-online' : 'is-offline'}" data-admin-account-presence data-user-id="${h(a.user_id)}" aria-label="${onlineIds.has(a.user_id) ? 'Đang trực tuyến' : 'Đang ngoại tuyến'}" title="${onlineIds.has(a.user_id) ? 'Tài khoản đang có phiên đăng nhập' : 'Không có phiên đăng nhập hoạt động'}">${onlineIds.has(a.user_id) ? 'Online' : 'Offline'}</span></td>
                <td>${a.role === 'ADMIN'
                  ? '<span class="muted">Không áp dụng</span>'
                  : `<button type="button" class="btn light mini" data-act="adminSetDefaultPassword" data-id="${h(a.user_id)}" data-name="${h(a.full_name || a.email)}">Đặt mật khẩu mặc định</button>`}</td>
                <td>${a.role === 'ADMIN'
                  ? `<button type="button" class="btn light mini" data-act="adminViewAccount" data-id="${h(a.user_id)}">Xem hồ sơ</button>`
                  : `<div class="db-admin-actions">
                      <button type="button" class="btn light mini" data-act="adminViewAccount" data-id="${h(a.user_id)}">Xem</button>
                      <button type="button" class="btn light mini" data-act="adminSetLock" data-id="${h(a.user_id)}" data-lock="${!a.account_locked}">${a.account_locked ? 'Mở khóa' : 'Khóa'}</button>
                      <button type="button" class="btn light mini" data-act="adminResetPassword" data-id="${h(a.user_id)}">Yêu cầu đổi mật khẩu</button>
                      <button type="button" class="btn danger mini" data-act="adminDeleteAccount" data-id="${h(a.user_id)}">Xóa</button>
                    </div>`}</td>
              </tr>`).join('') : '<tr><td colspan="6"><div class="empty">Chưa có tài khoản.</div></td></tr>'}
          </tbody>
        </table>
      </div>
      </section>
    `;
  },
};

/* Quản lý lớp tải thông tin toàn hệ thống cho quản trị viên; cập nhật trạng thái khóa,
   chuyển chủ sở hữu và xóa được ủy quyền cho API quản trị phía máy chủ. */
DB_PAGES.adminClasses = {
  title: 'Lớp học',
  sub: 'Xem và theo dõi lớp học toàn hệ thống.',
  noClass: true,
  async load() {
    const [classes, accounts] = await Promise.all([
      dbCall(EducMindDB.adminListClasses()),
      dbCall(EducMindDB.adminListAccounts()),
    ]);
    return {
      classes: classes.map((row) => ({ ...row, id: row.id || row.class_id || row.classId })),
      accounts,
    };
  },
  view(d) {
    const classes = d.classes || [];
    const teachers = (d.accounts || []).filter((a) => a.role === 'TEACHER');
    return `<section class="panel">
      <div class="db-filter-bar db-admin-class-tools">
        <input id="db-admin-class-search" type="search" placeholder="Tìm lớp, giáo viên hoặc năm học" data-change="filterAdminClasses">
        <div class="db-admin-filter-menu-wrap">
          <button type="button" class="btn light icon-only db-assignment-filter-trigger" data-act="adminFilterMenu" aria-label="Lọc lớp học" title="Lọc lớp học" aria-haspopup="menu" aria-expanded="false" aria-controls="db-admin-class-filter-menu">
            <span class="db-assignment-filter-lines" aria-hidden="true"><i></i><i></i><i></i></span>
          </button>
          <div id="db-admin-class-filter-menu" class="db-assignment-filter-menu db-admin-filter-menu" role="menu" aria-label="Lọc lớp học" hidden>
            <label>Trạng thái<select id="db-admin-class-status" aria-label="Lọc trạng thái lớp" data-change="filterAdminClasses">
              <option value="">Tất cả lớp</option>
              <option value="active">Đang hoạt động</option>
              <option value="locked">Đã khóa</option>
            </select></label>
          </div>
        </div>
      </div>
      <div class="db-admin-export-bar">
        <button type="button" class="btn light icon-only db-admin-export-trigger" data-act="adminExportTable" data-kind="classes" aria-label="Tải xuống/Xuất" title="Tải xuống/Xuất">${ic('download', 22)}</button>
      </div>
      <div class="db-admin-table-wrap">
        <table class="db-admin-table">
          <thead><tr><th>Lớp</th><th>Khối/Năm học</th><th>Môn học</th><th>Giáo viên phụ trách</th><th>Học sinh</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
          <tbody>
            ${classes.length ? classes.map((c) => `
              <tr data-admin-class-row data-search="${h(dbSearchKey(`${c.class_name} ${c.subject} ${c.owner_name} ${c.owner_email} ${c.school_year}`))}" data-status="${c.class_locked ? 'locked' : 'active'}">
                <td><b>${h(c.class_name)}</b></td>
                <td>${h(c.grade || '—')} · ${h(c.school_year || 'Chưa đặt')}</td>
                <td>${h(c.subject || 'Chưa thiết lập')}</td>
                <td><b>${h(c.owner_name || 'Không rõ')}</b><div class="muted">${h(c.owner_email)}</div></td>
                <td>${h(c.member_count)}</td>
                <td>${c.class_locked ? '<span class="pill warn">Đã khóa</span>' : '<span class="pill good">Hoạt động</span>'}</td>
                <td>
                  <div class="db-admin-class-actions">
                  <select aria-label="Chuyển lớp ${h(c.class_name)}" data-change="adminTransferClass" data-id="${h(c.id)}">
                    <option value="">Chuyển cho giáo viên...</option>
                    ${teachers.map((t) => `<option value="${h(t.user_id)}">${h(t.full_name || t.email)}</option>`).join('')}
                  </select>
                  <button type="button" class="btn light mini" data-act="adminSetClassLock" data-id="${h(c.id)}" data-lock="${!c.class_locked}">${c.class_locked ? 'Mở khóa' : 'Khóa'}</button>
                  <button type="button" class="btn danger mini" data-act="adminDeleteClass" data-id="${h(c.id)}">Xóa</button>
                  </div>
                </td>
              </tr>              `).join('') : '<tr><td colspan="7"><div class="empty">Chưa có lớp học.</div></td></tr>'}
          </tbody>
        </table>
      </div>
    </section>`;
  },
};

function dbAdminManagementPanel(catalog) {
  const grades = catalog?.grades || [];
  const classes = catalog?.classes || [];
  const subjects = catalog?.subjects || [];
  const classRows = grades.map((grade) => {
    const names = classes.filter((item) => Number(item.grade) === Number(grade)).map((item) => item.name);
    return `<details class="db-admin-catalog-grade" ${dbAdminDisclosureAttrs(`grade-${grade}`)}>
      <summary class="db-admin-catalog-grade-summary">
        <span class="db-admin-catalog-grade-title">Khối ${h(grade)}</span>
        <span class="db-admin-disclosure-count">${dbAdminNumber(names.length)} lớp</span>
        <span class="db-admin-disclosure-chevron" aria-hidden="true"></span>
      </summary>
      <div class="db-admin-catalog-grade-content">
        <div class="db-admin-catalog-grade-actions"><button type="button" class="btn danger mini" data-act="adminDeleteSchoolGrade" data-grade="${h(grade)}">Xóa khối</button></div>
        <div class="db-admin-catalog-values">${names.length ? names.map((name) => `<div class="db-admin-catalog-value">
        <b>${h(name)}</b><span>
          ${dbBtn('Sửa', 'adminRenameSchoolClass', { name }, 'light mini')}
          <button type="button" class="btn danger mini" data-act="adminDeleteSchoolClass" data-name="${h(name)}">Xóa</button>
        </span>
        </div>`).join('') : '<p class="muted">Khối này chưa có mã lớp.</p>'}</div>
        <form class="db-admin-catalog-add" data-act="adminAddSchoolClass">
          <input type="hidden" name="grade" value="${h(grade)}">
          <label>Mã lớp mới<input name="class_name" maxlength="100" placeholder="${h(grade)}A1" pattern="[1-9][0-9]*A[1-9][0-9]*" required></label>
          <button type="submit" class="btn light icon-only" aria-label="Thêm lớp" title="Thêm lớp">${ic('plus', 18)}<span class="sr">Thêm lớp</span></button>${dbFormError()}
        </form>
      </div>
    </details>`;
  }).join('');
  return `<section class="panel db-admin-management" aria-labelledby="db-admin-management-title">
    <div class="db-admin-management-heading"><div><span class="db-admin-eyebrow">CẤU HÌNH HỆ THỐNG</span><h2 id="db-admin-management-title">Quản lý chung</h2></div></div>
    <p class="muted">Các danh mục được đồng bộ cho người dùng đang trực tuyến. Mã lớp theo dạng <b>XAN</b>, trong đó X là khối và N là số lớp.</p>

    <details class="db-admin-management-section" aria-labelledby="db-admin-catalog-title" ${dbAdminDisclosureAttrs('catalog', true)}>
      <summary class="db-admin-section-summary">
        <span class="db-admin-section-summary-copy">
          <span class="db-admin-eyebrow">DANH MỤC GIÁO DỤC</span>
          <span class="db-admin-section-title" id="db-admin-catalog-title">Khối lớp, lớp học và môn học</span>
        </span>
        <span class="db-admin-section-summary-meta"><span class="db-admin-disclosure-chevron" aria-hidden="true"></span></span>
      </summary>
      <div class="db-admin-management-section-content">
        <p class="muted">Thêm khối trước, sau đó mở từng khối để quản lý mã lớp.</p>
        <form class="db-admin-catalog-add db-admin-add-grade" data-act="adminAddSchoolGrade">
          <label>Thêm khối<input name="grade" type="number" min="1" max="32767" placeholder="Ví dụ: 6" required></label>
          <button type="submit" class="btn light icon-only" aria-label="Thêm khối" title="Thêm khối">${ic('plus', 18)}<span class="sr">Thêm khối</span></button>${dbFormError()}
        </form>
        <div class="db-admin-catalog-grades">${classRows || '<p class="muted">Chưa có khối lớp.</p>'}</div>
        <details class="db-admin-catalog-subjects" ${dbAdminDisclosureAttrs('subjects')}>
          <summary class="db-admin-subjects-summary">
            <span><b>Môn học</b><small>${dbAdminNumber(subjects.length)} môn trong danh mục</small></span>
            <span class="db-admin-disclosure-chevron" aria-hidden="true"></span>
          </summary>
          <div class="db-admin-catalog-subjects-content">
            <form class="db-admin-catalog-add" data-act="adminAddSchoolSubject">
              <label>Môn học mới<input name="subject" maxlength="80" placeholder="Tên môn học" required></label>
              <button type="submit" class="btn light icon-only" aria-label="Thêm môn" title="Thêm môn">${ic('plus', 18)}<span class="sr">Thêm môn</span></button>${dbFormError()}
            </form>
            <div class="db-admin-catalog-values">${subjects.length ? subjects.map((subject) => `<div class="db-admin-catalog-value">
              <b>${h(subject)}</b><span>
                ${dbBtn('Sửa', 'adminRenameSchoolSubject', { name: subject }, 'light mini')}
                <button type="button" class="btn danger mini" data-act="adminDeleteSchoolSubject" data-name="${h(subject)}">Xóa</button>
              </span>
            </div>`).join('') : '<p class="muted">Chưa có môn học.</p>'}</div>
          </div>
        </details>
      </div>
    </details>

    <details class="db-admin-management-section" aria-labelledby="db-admin-invite-title" ${dbAdminDisclosureAttrs('invites')}>
      <summary class="db-admin-section-summary">
        <span class="db-admin-section-summary-copy">
          <span class="db-admin-eyebrow">TÀI KHOẢN</span>
          <span class="db-admin-section-title" id="db-admin-invite-title">Mời người dùng</span>
        </span>
        <span class="db-admin-section-summary-meta"><span class="db-admin-disclosure-chevron" aria-hidden="true"></span></span>
      </summary>
      <div class="db-admin-management-section-content">
        <p class="muted">Người được mời sẽ nhận email để xác nhận và tự đặt mật khẩu. Có thể mời học sinh hoặc giáo viên.</p>
        <div class="db-admin-invite-default">
          <label for="db-admin-invite-role">Vai trò mặc định</label>
          <select id="db-admin-invite-role">
            <option value="STUDENT">Học sinh</option><option value="TEACHER">Giáo viên</option>
          </select>
        </div>
        <form class="db-admin-invite-form" data-act="adminInviteEmails" novalidate>
          <div class="db-admin-invite-table-wrap">
            <table class="db-admin-invite-table">
              <thead><tr><th scope="col">Email</th><th scope="col">Họ và tên</th></tr></thead>
              <tbody id="db-admin-invite-rows">${dbAdminInviteRowMarkup(1)}</tbody>
            </table>
          </div>
          <div class="db-admin-invite-row-actions">
            <button type="button" class="btn light mini icon-only" data-act="adminAddInviteRow" aria-label="Thêm người dùng" title="Thêm người dùng">${ic('plus', 18)}<span class="sr">Thêm người dùng</span></button>
          </div>
          ${dbFormError()}
          <button type="submit" class="btn">Gửi lời mời</button>
        </form>
        <div class="db-admin-invite-import">
          <div><b>Mời nhiều người từ Excel</b><p class="muted">Dùng cột Họ và tên, Email, Vai trò. Vai trò có thể là Học sinh/Giáo viên hoặc STUDENT/TEACHER.</p></div>
          <div class="db-admin-invite-actions">
            ${dbBtn('Tải file mẫu Excel', 'adminDownloadInviteTemplate', {}, 'light')}
            ${dbBtn('Chọn file Excel', 'adminPickInviteFile', {}, 'light')}
            <input id="db-admin-invite-file" class="sr" type="file" accept=".xlsx,.xls,.csv" data-change="adminImportInviteFile" aria-label="Chọn danh sách người dùng Excel">
          </div>
          <div id="db-admin-invite-status" class="muted" role="status" aria-live="polite"></div>
        </div>
      </div>
    </details>
  </section>`;
}

function dbAdminSchoolCatalogSnapshot() {
  return {
    grades: [...EDUCMIND_GRADE_CATALOG],
    classes: [...EDUCMIND_CLASS_CATALOG],
    subjects: [...EDUCMIND_SUBJECTS],
  };
}

async function dbAdminSaveSchoolCatalog(catalog, classRenames = [], subjectRenames = []) {
  const result = await dbCall(EducMindDB.adminSaveSchoolCatalog(
    catalog.grades, catalog.classes, catalog.subjects, classRenames, subjectRenames,
  ));
  educmindApplySchoolCatalog(result);
  toast('Đã lưu danh mục. Các phiên đang trực tuyến sẽ nhận cấu hình mới.');
  await dbReload();
}

function dbAdminClassCode(value, grade) {
  const name = String(value || '').trim();
  const match = name.match(/^([1-9][0-9]*)A([1-9][0-9]*)$/);
  if (!match) throw new Error('Mã lớp không đúng định dạngX[A]N (ví dụ 10A1).');
  if (Number(match[1]) !== Number(grade)) throw new Error('Mã lớp phải thuộc đúng khối đang chỉnh sửa.');
  return name;
}

function dbAdminSubjectName(value) {
  const name = String(value || '').trim();
  if (!name || name.length > 80) throw new Error('Tên môn học phải dài từ 1 đến 80 ký tự.');
  return name;
}

function dbAdminInviteResultDialog(results, source) {
  const invited = results.filter((item) => item.status === 'invited');
  const failed = results.filter((item) => item.status !== 'invited');
  const rows = (items) => items.map((item) => `<li>${h(item.email || 'Email không hợp lệ')}${item.full_name ? ` · ${h(item.full_name)}` : ''}${item.error ? ` — ${h(backendErrorText({ message: item.error }))}` : ''}${item.audit_error ? ` — Đã gửi lời mời nhưng ghi nhật ký thất bại: ${h(backendErrorText({ message: item.audit_error }))}` : ''}</li>`).join('');
  dbOpenDialog({
    title: 'Kết quả mời người dùng',
    wide: true,
    body: `<p>Đã xử lý ${results.length} dòng từ <b>${h(source)}</b>.</p>
      ${invited.length ? `<p><b>Đã gửi lời mời (${invited.length})</b></p><ul>${rows(invited)}</ul>` : ''}
      ${failed.length ? `<p><b>Chưa gửi được (${failed.length})</b></p><ul>${rows(failed)}</ul>` : ''}`,
  });
}

function dbAdminCloseFilterMenus(returnFocus = false) {
  document.querySelectorAll('.db-admin-filter-menu-wrap').forEach((wrap) => {
    const trigger = wrap.querySelector('[data-act="adminFilterMenu"]');
    const menu = wrap.querySelector('.db-admin-filter-menu');
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    trigger?.setAttribute('aria-expanded', 'false');
    if (returnFocus) trigger?.focus();
  });
}
DB_ACT.adminFilterMenu = (el) => {
  const menu = document.getElementById(el.getAttribute('aria-controls') || '');
  if (!menu) return;
  const open = menu.hidden;
  dbAdminCloseFilterMenus();
  menu.hidden = !open;
  el.setAttribute('aria-expanded', String(open));
  if (open) {
    menu.querySelector('select')?.focus();
  }
};
document.addEventListener('click', (event) => {
  if (event.target instanceof Element && !event.target.closest('.db-admin-filter-menu-wrap')) {
    dbAdminCloseFilterMenus();
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const openMenu = document.querySelector('.db-admin-filter-menu:not([hidden])');
  if (!openMenu) return;
  event.preventDefault();
  dbAdminCloseFilterMenus(true);
});

DB_ACT.filterAdminAccounts = () => {
  const search = dbSearchKey(document.getElementById('db-admin-account-search')?.value || '');
  const role = document.getElementById('db-admin-account-role')?.value || '';
  const status = document.getElementById('db-admin-account-status')?.value || '';
  document.querySelectorAll('[data-admin-account-row]').forEach((row) => {
    const matchesSearch = !search || String(row.dataset.search || '').includes(search);
    const matchesRole = !role || row.dataset.role === role;
    const matchesStatus = !status || row.dataset.status === status;
    row.hidden = !(matchesSearch && matchesRole && matchesStatus);
  });
};

DB_ACT.filterAdminClasses = () => {
  const search = dbSearchKey(document.getElementById('db-admin-class-search')?.value || '');
  const status = document.getElementById('db-admin-class-status')?.value || '';
  document.querySelectorAll('[data-admin-class-row]').forEach((row) => {
    row.hidden = !!((search && !String(row.dataset.search || '').includes(search)) ||
      (status && row.dataset.status !== status));
  });
};

function dbAdminExportRows(selector) {
  const rows = [...document.querySelectorAll(selector)].filter((row) => !row.hidden);
  if (!rows.length) throw new Error('Không có dữ liệu đang hiển thị để xuất.');
  return rows;
}
function dbAdminExportCellText(cell) {
  const detail = [...cell.querySelectorAll('b, .muted')]
    .map((node) => node.textContent.trim()).filter(Boolean);
  return (detail.length > 1 ? detail.join(' · ') : cell.textContent)
    .replace(/\s+/g, ' ').trim();
}
function dbAdminExportTableData(kind) {
  if (kind === 'accounts') {
    const rows = dbAdminExportRows('[data-admin-account-row]');
    return {
      base: 'danh-sach-tai-khoan',
      title: 'Danh sách tài khoản',
      headers: ['Tên', 'Email', 'Vai trò', 'Trạng thái'],
      rows: rows.map((row) => {
        const cells = row.cells;
        const role = cells[1].querySelector('select')?.selectedOptions[0]?.textContent || cells[1].textContent;
        return [
          cells[0].querySelector('b')?.textContent.trim() || '',
          cells[0].querySelector('.muted')?.textContent.trim() || '',
          role.replace(/\s+/g, ' ').trim(),
          dbAdminExportCellText(cells[2]),
        ];
      }),
    };
  }
  if (kind === 'classes') {
    const rows = dbAdminExportRows('[data-admin-class-row]');
    const table = rows[0].closest('table');
    const headers = [...table.tHead.rows[0].cells]
      .map((cell) => cell.textContent.replace(/\s+/g, ' ').trim())
      .filter((header) => header !== 'Thao tác');
    return {
      base: 'danh-sach-lop-hoc',
      title: 'Danh sách lớp học',
      headers,
      rows: rows.map((row) => [...row.cells].slice(0, headers.length).map(dbAdminExportCellText)),
    };
  }
  throw new Error('Không xác định được danh sách cần xuất.');
}
DB_ACT.adminExportTable = (el) => {
  const kind = el.dataset.kind;
  const title = kind === 'accounts' ? 'Xuất danh sách tài khoản' : 'Xuất danh sách lớp học';
  dbOpenDialog({
    title,
    preservePage: true,
    body: `<p class="muted">Chọn định dạng tệp cần xuất.</p>
      <div class="db-admin-export-options">
        <div class="db-admin-export-option">
          <button type="button" class="btn light db-admin-export-choice" data-act="adminExportTableFile" data-kind="${h(kind)}" data-format="excel">${ic('file-spreadsheet', 32)}<span>Xuất Excel</span></button>
          <small class="db-admin-export-note">Bảng tính Excel (.xlsx)</small>
        </div>
        <div class="db-admin-export-option">
          <button type="button" class="btn light db-admin-export-choice" data-act="adminExportTableFile" data-kind="${h(kind)}" data-format="word">${ic('file-text', 32)}<span>Xuất Word</span></button>
          <small class="db-admin-export-note">Tài liệu Word (.docx)</small>
        </div>
      </div>`,
  });
};
DB_ACT.adminExportTableFile = (el) => {
  const { base, title, headers, rows } = dbAdminExportTableData(el.dataset.kind);
  if (el.dataset.format === 'excel') {
    DBTF.exportExcel(dbExportName(base, 'xlsx'), [{ name: title, headers, rows }], { title });
  } else if (el.dataset.format === 'word') {
    DBTF.exportWord(dbExportName(base, 'docx'), title, [{ heading: title, table: { headers, rows } }]);
  } else {
    throw new Error('Không xác định được định dạng tệp cần xuất.');
  }
  dbCloseDialog();
};

DB_ACT.adminAddSchoolGrade = (form) => dbRun(form, async (values) => {
  const grade = Number(values.grade);
  if (!Number.isInteger(grade) || grade < 1 || grade > 32767) throw new Error('Khối phải là số nguyên từ 1 đến 32767.');
  const catalog = dbAdminSchoolCatalogSnapshot();
  if (catalog.grades.includes(grade)) throw new Error(`Khối ${grade} đã có trong danh mục.`);
  catalog.grades.push(grade);
  catalog.grades.sort((a, b) => a - b);
  await dbAdminSaveSchoolCatalog(catalog);
  return false;
});

DB_ACT.adminDeleteSchoolGrade = (el) => {
  const grade = Number(el.dataset.grade);
  if (!educmindGradeIsValid(grade)) throw new Error('Không tìm thấy khối lớp.');
  const catalog = dbAdminSchoolCatalogSnapshot();
  catalog.grades = catalog.grades.filter((value) => value !== grade);
  catalog.classes = catalog.classes.filter((name) => educmindClassGradeNumber(name) !== grade);
  return dbConfirm(
    `Xóa khối ${grade}?`,
    `Các mã lớp cấu hình thuộc khối ${grade} cũng sẽ bị xóa. Nếu lớp thực tế đang sử dụng khối này, hệ thống sẽ chặn thao tác và giữ nguyên dữ liệu.`,
    'Xóa khối',
    () => dbAdminSaveSchoolCatalog(catalog),
    true,
  );
};

DB_ACT.adminAddSchoolClass = (form) => dbRun(form, async (values) => {
  const grade = Number(values.grade);
  if (!educmindGradeIsValid(grade)) throw new Error('Khối lớp không còn trong danh mục.');
  const name = dbAdminClassCode(values.class_name, grade);
  const catalog = dbAdminSchoolCatalogSnapshot();
  if (catalog.classes.includes(name)) throw new Error(`Mã lớp ${name} đã có trong danh mục.`);
  catalog.classes.push(name);
  await dbAdminSaveSchoolCatalog(catalog);
  return false;
});

DB_ACT.adminRenameSchoolClass = (el) => {
  const oldName = el.dataset.name;
  const oldGrade = educmindClassGradeNumber(oldName);
  if (!oldName || oldGrade == null) throw new Error('Không tìm thấy mã lớp cần sửa.');
  dbOpenDialog({
    title: `Đổi mã lớp ${oldName}`,
    body: `${dbField('Mã lớp mới', 'db-admin-class-code', `<input id="db-admin-class-code" name="class_name" maxlength="100" value="${h(oldName)}" pattern="[1-9][0-9]*A[1-9][0-9]*" required>`)}
      <p class="muted">Lớp thực tế đang dùng mã này sẽ được cập nhật tự động. Khối đích phải có trong danh mục.</p>`,
    okLabel: 'Lưu mã lớp',
    onOk: async (values) => {
      const newName = String(values.class_name || '').trim();
      const newGrade = educmindClassGradeNumber(newName);
      if (newGrade == null) throw new Error('Mã lớp không đúng định dạngX[A]N (ví dụ 10A1).');
      const catalog = dbAdminSchoolCatalogSnapshot();
      if (!catalog.grades.includes(newGrade)) throw new Error(`Hãy thêm khối ${newGrade} trước khi đổi mã lớp.`);
      if (catalog.classes.includes(newName)) throw new Error(`Mã lớp ${newName} đã có trong danh mục.`);
      catalog.classes = catalog.classes.map((name) => name === oldName ? newName : name);
      await dbAdminSaveSchoolCatalog(catalog, [{ from: oldName, to: newName }]);
    },
  });
};

DB_ACT.adminDeleteSchoolClass = (el) => {
  const name = el.dataset.name;
  if (!EDUCMIND_CLASS_CATALOG.includes(name)) throw new Error('Không tìm thấy mã lớp.');
  const catalog = dbAdminSchoolCatalogSnapshot();
  catalog.classes = catalog.classes.filter((value) => value !== name);
  return dbConfirm(
    `Xóa mã lớp ${h(name)}?`,
    'Nếu có lớp thực tế đang sử dụng mã này, hệ thống sẽ chặn thao tác và giữ nguyên dữ liệu. Hãy đổi tên mã trước nếu muốn đồng bộ sang mã khác.',
    'Xóa mã lớp',
    () => dbAdminSaveSchoolCatalog(catalog),
    true,
  );
};

DB_ACT.adminAddSchoolSubject = (form) => dbRun(form, async (values) => {
  const name = dbAdminSubjectName(values.subject);
  const catalog = dbAdminSchoolCatalogSnapshot();
  if (catalog.subjects.some((subject) => subject.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    throw new Error('Môn học này đã có trong danh mục.');
  }
  catalog.subjects.push(name);
  await dbAdminSaveSchoolCatalog(catalog);
  return false;
});

DB_ACT.adminRenameSchoolSubject = (el) => {
  const oldName = el.dataset.name;
  if (!EDUCMIND_SUBJECTS.includes(oldName)) throw new Error('Không tìm thấy môn học cần sửa.');
  dbOpenDialog({
    title: `Đổi tên môn ${oldName}`,
    body: `${dbField('Tên môn học mới', 'db-admin-subject-name', `<input id="db-admin-subject-name" name="subject" maxlength="80" value="${h(oldName)}" required>`)}
      <p class="muted">Các khóa học đang dùng môn này sẽ được cập nhật đồng bộ.</p>`,
    okLabel: 'Lưu môn học',
    onOk: async (values) => {
      const newName = dbAdminSubjectName(values.subject);
      const catalog = dbAdminSchoolCatalogSnapshot();
      if (catalog.subjects.some((subject) => subject !== oldName && subject.toLocaleLowerCase() === newName.toLocaleLowerCase())) {
        throw new Error('Môn học này đã có trong danh mục.');
      }
      catalog.subjects = catalog.subjects.map((subject) => subject === oldName ? newName : subject);
      await dbAdminSaveSchoolCatalog(catalog, [], [{ from: oldName, to: newName }]);
    },
  });
};

DB_ACT.adminDeleteSchoolSubject = (el) => {
  const name = el.dataset.name;
  if (!EDUCMIND_SUBJECTS.includes(name)) throw new Error('Không tìm thấy môn học.');
  const catalog = dbAdminSchoolCatalogSnapshot();
  catalog.subjects = catalog.subjects.filter((subject) => subject !== name);
  return dbConfirm(
    `Xóa môn ${h(name)}?`,
    'Nếu môn học đang được một khóa học sử dụng, hệ thống sẽ chặn thao tác và giữ nguyên dữ liệu.',
    'Xóa môn học',
    () => dbAdminSaveSchoolCatalog(catalog),
    true,
  );
};

DB_ACT.adminAddInviteRow = (el) => {
  const form = el.closest('form');
  const tbody = form?.querySelector('#db-admin-invite-rows');
  if (!form || !tbody) throw new Error('Không tìm thấy bảng nhập lời mời.');
  const rows = form.querySelectorAll('[data-admin-invite-row]');
  if (rows.length >= 50) throw new Error('Mỗi lần có thể gửi tối đa 50 lời mời.');
  tbody.insertAdjacentHTML('beforeend', dbAdminInviteRowMarkup(rows.length + 1));
  dbAdminSyncInviteRowActions(form);
  tbody.lastElementChild?.querySelector('[data-admin-invite-email]')?.focus();
};

DB_ACT.adminRemoveInviteRow = (el) => {
  const form = el.closest('form');
  const row = el.closest('[data-admin-invite-row]');
  if (!form || !row) throw new Error('Không tìm thấy dòng lời mời cần xóa.');
  if (form.querySelectorAll('[data-admin-invite-row]').length <= 1) return;
  row.remove();
  dbAdminSyncInviteRowActions(form);
};

DB_ACT.adminInviteEmails = (form) => dbRun(form, async () => {
  const accounts = [...form.querySelectorAll('[data-admin-invite-row]')].map((row) => ({
    email: String(row.querySelector('[data-admin-invite-email]')?.value || '').trim().toLowerCase(),
    full_name: String(row.querySelector('[data-admin-invite-name]')?.value || '').trim(),
  })).filter((account) => account.email || account.full_name);
  const role = document.getElementById('db-admin-invite-role')?.value || 'STUDENT';
  if (!accounts.length) throw new Error('Nhập ít nhất một địa chỉ email.');
  if (accounts.length > 50) throw new Error('Mỗi lần có thể gửi tối đa 50 lời mời.');
  if (accounts.some((account) => !account.email)) throw new Error('Hãy nhập Email cho mỗi dòng có thông tin.');
  if (!['STUDENT', 'TEACHER'].includes(role)) throw new Error('Vai trò mặc định không hợp lệ.');
  const response = await EducMindDB.adminInviteAccounts(accounts.map((account) => ({ ...account, role })));
  dbAdminInviteResultDialog(response.results || [], 'danh sách email');
  return false;
});

DB_ACT.adminDownloadInviteTemplate = () => {
  DBTF.exportExcel('Mau_moi_tai_khoan_EducMind.xlsx', [{
    name: 'Danh sách người dùng',
    headers: ['Họ và tên', 'Email', 'Vai trò'],
    rows: [],
    widths: [32, 38, 18],
    notes: ['Vai trò nhập Học sinh hoặc Giáo viên (cũng chấp nhận STUDENT hoặc TEACHER). Người dùng nhận email mời để tự đặt mật khẩu.'],
  }], { title: 'Danh sách mời tài khoản EducMind' });
  toast('Đã tải file mẫu Excel.');
};

DB_ACT.adminPickInviteFile = () => document.getElementById('db-admin-invite-file')?.click();

DB_ACT.adminImportInviteFile = async (el) => {
  const file = el.files?.[0];
  if (!file) return;
  const status = document.getElementById('db-admin-invite-status');
  el.disabled = true;
  if (status) status.textContent = 'Đang đọc danh sách và gửi lời mời…';
  try {
    const rows = await readRows(file);
    const normalize = (value) => String(value || '').normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').trim().toLowerCase();
    const headerIndex = rows.findIndex((row) => row.some((cell) => normalize(cell) === 'email'));
    if (headerIndex < 0) throw new Error('Không tìm thấy cột Email. Hãy dùng file mẫu Excel.');
    const headers = rows[headerIndex].map(normalize);
    const emailIndex = headers.indexOf('email');
    const nameIndex = headers.findIndex((header) => ['ho va ten', 'ho ten', 'ho va ten nguoi dung'].includes(header));
    const roleIndex = headers.findIndex((header) => ['vai tro', 'role'].includes(header));
    const defaultRole = document.getElementById('db-admin-invite-role')?.value || 'STUDENT';
    const candidates = [];
    const invalid = [];
    const seen = new Set();
    rows.slice(headerIndex + 1).forEach((row, index) => {
      if (!row.some((cell) => String(cell || '').trim())) return;
      const line = headerIndex + index + 2;
      const email = String(row[emailIndex] || '').trim().toLowerCase();
      const full_name = nameIndex < 0 ? '' : String(row[nameIndex] || '').trim();
      const rawRole = roleIndex < 0 || !String(row[roleIndex] || '').trim()
        ? defaultRole
        : normalize(row[roleIndex]);
      const role = ['teacher', 'giao vien'].includes(rawRole) ? 'TEACHER'
        : ['student', 'hoc sinh'].includes(rawRole) ? 'STUDENT' : String(row[roleIndex] || '').trim().toUpperCase();
      if (!email || seen.has(email)) {
        invalid.push({ email, full_name, line, status: 'failed', error: !email ? 'Thiếu email.' : 'Email bị lặp trong tệp.' });
        return;
      }
      seen.add(email);
      if (full_name.length > 120 || !['STUDENT', 'TEACHER'].includes(role)) {
        invalid.push({ email, full_name, line, status: 'failed', error: full_name.length > 120 ? 'Họ và tên tối đa 120 ký tự.' : 'Vai trò phải là Học sinh hoặc Giáo viên.' });
        return;
      }
      candidates.push({ email, full_name, role, line });
    });
    if (!candidates.length && !invalid.length) throw new Error('Không có dòng người dùng trong tệp.');
    if (candidates.length > 50) throw new Error('Mỗi lần có thể gửi tối đa 50 lời mời.');
    const response = candidates.length ? await EducMindDB.adminInviteAccounts(candidates) : { results: [] };
    const results = [...invalid, ...(response.results || []).map((item) => ({
      ...item, line: candidates[item.index]?.line,
    }))];
    dbAdminInviteResultDialog(results, file.name);
  } finally {
    el.disabled = false;
    el.value = '';
    if (status) status.textContent = '';
  }
};

DB_ACT.adminSetRole = (el) => dbRun(el, async () => {
  const id = el.dataset.id;
  const role = el.value;
  if (!id || !['TEACHER', 'STUDENT'].includes(role)) throw new Error('Vai trò không hợp lệ.');
  await dbCall(EducMindDB.adminSetAccountRole(id, role));
  toast('Đã cập nhật vai trò tài khoản.');
  await dbReload();
});

DB_ACT.adminSetLock = (el) => dbConfirm(
  el.dataset.lock === 'true' ? 'Khóa tài khoản?' : 'Mở khóa tài khoản?',
  el.dataset.lock === 'true' ? 'Tài khoản sẽ không thể đăng nhập phiên mới.' : 'Tài khoản sẽ đăng nhập bình thường trở lại.',
  el.dataset.lock === 'true' ? 'Khóa tài khoản' : 'Mở khóa',
  async () => {
  const id = el.dataset.id;
  const locked = el.dataset.lock === 'true';
  if (!id) throw new Error('Không xác định được tài khoản.');
  if (id === DB.me.id) throw new Error('Không thể khóa chính tài khoản đang đăng nhập.');
  await dbCall(EducMindDB.adminAction(locked ? 'lock-account' : 'unlock-account', id));
  toast(locked ? 'Đã khóa tài khoản.' : 'Đã mở khóa tài khoản.');
  await dbReload();
  },
  el.dataset.lock === 'true');

DB_ACT.adminResetPassword = (el) => dbConfirm(
  'Gửi yêu cầu đổi mật khẩu?',
  'Người dùng sẽ nhận thông báo trong ứng dụng: “Quản trị viên yêu cầu bạn hãy thay đổi mật khẩu.” Không gửi email đặt lại mật khẩu.',
  'Gửi thông báo',
  async () => {
    if (el.dataset.id === DB.me.id) throw new Error('Không thể đặt lại mật khẩu chính tài khoản đang đăng nhập.');
    await dbCall(EducMindDB.adminSendNotification(
      el.dataset.id,
      'Yêu cầu đổi mật khẩu',
      'Quản trị viên yêu cầu bạn hãy thay đổi mật khẩu.',
      crypto.randomUUID(),
      [],
      'CHANGE_PASSWORD',
    ));
    toast('Đã gửi thông báo yêu cầu đổi mật khẩu.');
  });

const dbAdminOpenDefaultPasswordDialog = (options) => {
  const targetLabel = options.targetLabel || 'tất cả tài khoản không phải quản trị viên';
  dbOpenDialog({
    title: options.title,
    okLabel: options.okLabel,
    danger: true,
    body: `<p class="muted">Đặt mật khẩu mặc định mới cho <b>${h(targetLabel)}</b>. Các tài khoản <b>${h(options.scopeLabel || '')}</b> sẽ dùng mật khẩu này khi đăng nhập bằng tài khoản và mật khẩu ở lần tiếp theo.</p>
      ${dbField('Mật khẩu mặc định', 'db-admin-default-password', `<input id="db-admin-default-password" name="password" type="password" autocomplete="new-password" minlength="${PW_MIN}" maxlength="72" required>`, `Tối thiểu ${PW_MIN} ký tự, tối đa 72 ký tự.`)}
      ${dbField('Nhập lại mật khẩu', 'db-admin-default-password-confirm', `<input id="db-admin-default-password-confirm" name="password_confirm" type="password" autocomplete="new-password" minlength="${PW_MIN}" maxlength="72" required>`)}`,
    onOk: async (values) => {
      const password = String(values.password || '');
      const confirmation = String(values.password_confirm || '');
      if (password.length < PW_MIN) throw new Error(`Mật khẩu mặc định cần ít nhất ${PW_MIN} ký tự.`);
      if (password.length > 72) throw new Error('Mật khẩu mặc định tối đa 72 ký tự.');
      if (password !== confirmation) throw new Error('Hai lần nhập mật khẩu mặc định không khớp.');
      await options.onConfirm(password);
    },
  });
};

DB_ACT.adminSetDefaultPassword = (el) => {
  const id = el.dataset.id;
  const name = el.dataset.name || 'tài khoản';
  if (!id) throw new Error('Không xác định được tài khoản.');
  if (id === DB.me.id) throw new Error('Không thể đặt lại mật khẩu mặc định cho chính tài khoản đang đăng nhập.');
  const account = (DB.data?.accounts || []).find((item) => item.user_id === id);
  if (!account || account.role === 'ADMIN') throw new Error('Chỉ có thể đặt mật khẩu mặc định cho tài khoản không phải quản trị viên.');
  dbAdminOpenDefaultPasswordDialog({
    title: 'Đặt mật khẩu mặc định',
    okLabel: 'Đặt mật khẩu',
    targetLabel: name,
    scopeLabel: 'Giáo viên hoặc Học sinh',
    onConfirm: async (password) => {
      await dbCall(EducMindDB.adminAction('reset-account-password', id, password));
      toast('Đã đặt mật khẩu mặc định cho tài khoản.');
      await dbReload();
    },
  });
};

DB_ACT.adminResetAllPasswords = () => {
  const accounts = (DB.data?.accounts || []).filter((account) => account.role !== 'ADMIN');
  if (!accounts.length) throw new Error('Không có tài khoản Giáo viên hoặc Học sinh để đặt lại mật khẩu.');
  dbAdminOpenDefaultPasswordDialog({
    title: 'Đặt lại mật khẩu hàng loạt',
    okLabel: `Đặt cho ${accounts.length} tài khoản`,
    targetLabel: `${accounts.length} tài khoản Giáo viên/Học sinh`,
    scopeLabel: 'không phải Quản trị viên',
    onConfirm: async (password) => {
      const result = await EducMindDB.adminAction('reset-all-passwords', null, password);
      const updated = Number(result.updated || 0);
      const failed = Number(result.failed || 0);
      toast(failed
        ? `Đã cập nhật ${updated} tài khoản; ${failed} tài khoản không cập nhật được.`
        : `Đã đặt mật khẩu mặc định cho ${updated} tài khoản.`);
      await dbReload();
    },
  });
};

DB_ACT.adminNotificationRecipientMode = (el) => {
  const form = el.closest('form');
  if (!form) return;
  form.querySelectorAll('[data-mode]').forEach((option) => {
    const selected = option.dataset.mode === el.value;
    option.classList.toggle('selected', selected);
    option.setAttribute('aria-checked', String(selected));
    const mark = option.querySelector('span[aria-hidden="true"]');
    if (mark) mark.textContent = selected ? '✓' : '';
  });
  const users = el.value === 'users';
  const role = el.value === 'role';
  const userField = form.querySelector('.db-admin-recipient-accounts');
  const roleField = form.querySelector('.db-admin-recipient-role');
  if (userField) {
    userField.hidden = !users;
    userField.querySelectorAll('[name="recipient_ids"]').forEach((input) => { input.disabled = !users; });
  }
  if (roleField) {
    roleField.hidden = !role;
    const select = roleField.querySelector('select');
    if (select) { select.disabled = !role; select.required = role; }
    roleField.querySelectorAll('.db-admin-recipient-role-option').forEach((button) => { button.disabled = !role; });
  }
};

DB_ACT.adminRecipientSearch = (el) => {
  const list = el.closest('form')?.querySelector('#db-admin-recipient-accounts');
  if (!list) return;
  const query = dbSearchKey(el.value).trim();
  const rows = [...list.querySelectorAll('tbody tr[data-search]')];
  let visible = 0;
  rows.forEach((row) => {
    const matches = !query || row.dataset.search.includes(query);
    row.hidden = !matches;
    if (matches) visible++;
  });
  const empty = list.querySelector('[data-recipient-search-empty]');
  if (empty) empty.hidden = visible > 0;
};

DB_ACT.adminNotificationRecipientRole = (el) => {
  const form = el.closest('form');
  const select = form?.querySelector('[name="recipient_role"]');
  if (!select) throw new Error('Không xác định được vai trò nhận thông báo.');
  if (!['TEACHER', 'STUDENT'].includes(el.dataset.role)) throw new Error('Vai trò nhận thông báo không hợp lệ.');
  select.value = el.dataset.role;
  form.querySelectorAll('.db-admin-recipient-role-option').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.role === select.value));
  });
};

function dbAdminNotificationRecipientMenuClose(returnFocus = false) {
  const trigger = document.querySelector('.db-admin-recipient-filter-wrap [data-act="adminNotificationRecipientMenu"]');
  const menu = document.getElementById('db-admin-recipient-mode-menu');
  if (!trigger || !menu || menu.hidden) return;
  menu.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
  if (returnFocus) trigger.focus();
}
DB_ACT.adminNotificationRecipientMenu = (el) => {
  const menu = document.getElementById(el.getAttribute('aria-controls') || '');
  if (!menu) return;
  const open = menu.hidden;
  menu.hidden = !open;
  el.setAttribute('aria-expanded', String(open));
  if (open) menu.querySelector('[aria-checked="true"]')?.focus();
};
DB_ACT.adminNotificationRecipientOption = (el) => {
  const form = el.closest('form');
  const select = form?.querySelector('[name="recipient_mode"]');
  if (!select) throw new Error('Không xác định được cách gửi thông báo.');
  select.value = el.dataset.mode;
  DB_ACT.adminNotificationRecipientMode(select);
  dbAdminNotificationRecipientMenuClose(true);
};
document.addEventListener('click', (event) => {
  if (event.target instanceof Element && !event.target.closest('.db-admin-recipient-filter-wrap')) {
    dbAdminNotificationRecipientMenuClose();
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const menu = document.getElementById('db-admin-recipient-mode-menu');
  if (!menu || menu.hidden) return;
  event.preventDefault();
  dbAdminNotificationRecipientMenuClose(true);
});

DB_ACT.adminSendNotification = (form) => dbRun(form, async (values) => {
  const selectedUserIds = Array.isArray(values.recipient_ids) ? values.recipient_ids : [];
  const title = String(values.title || '').trim();
  const content = String(values.content || '').trim();
  const recipientMode = String(values.recipient_mode || '');
  const recipientRole = String(values.recipient_role || '');
  const files = [...(form.querySelector('[name="attachment_files"]')?.files || [])];
  const links = String(values.links || '').split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  if (!title || !content) throw new Error('Hãy nhập tiêu đề và nội dung thông báo.');
  if (!['all', 'users', 'role'].includes(recipientMode)) throw new Error('Hãy chọn cách gửi thông báo.');
  if (recipientMode === 'users' && !selectedUserIds.length) throw new Error('Hãy chọn ít nhất một tài khoản nhận thông báo.');
  if (recipientMode === 'role' && !['TEACHER', 'STUDENT'].includes(recipientRole)) throw new Error('Vai trò nhận thông báo không hợp lệ.');
  if (files.length + links.length > DB_ADMIN_NOTIFICATION_MAX_FILES) throw new Error(`Tối đa ${DB_ADMIN_NOTIFICATION_MAX_FILES} tệp hoặc liên kết cho mỗi thông báo.`);
  if (files.some((file) => !dbAdminNotificationMime(file))) throw new Error('Chỉ hỗ trợ ảnh, âm thanh và video.');
  if (files.some((file) => file.size <= 0)) throw new Error('Tệp đính kèm không được để trống.');
  if (files.reduce((sum, file) => sum + file.size, 0) > DB_ADMIN_NOTIFICATION_MAX_SIZE) throw new Error('Tổng dung lượng tệp đính kèm tối đa 50 MB.');
  const validLinks = links.map((value) => {
    try {
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
      return { kind: 'link', url: url.href, label: url.hostname };
    } catch (_) {
      throw new Error(`Liên kết không hợp lệ: ${value}`);
    }
  });

  const broadcastId = crypto.randomUUID();
  const uploadedPaths = [];
  try {
    const attachments = [];
    for (const file of files) {
      const mimeType = dbAdminNotificationMime(file);
      const safeName = file.name.normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '').slice(0, 120) || 'media';
      const path = `${broadcastId}/${crypto.randomUUID()}-${safeName}`;
      try {
        await dbCall(EducMindDB.uploadAdminNotificationFile(path, file, mimeType));
      } catch (error) {
        if (/bucket not found/i.test(error.message || '')) {
          throw new Error('Kho lưu trữ tệp thông báo chưa được tạo. Hãy áp dụng migration 20261210070000_admin_notifications_and_class_subject.sql rồi thử lại.');
        }
        throw error;
      }
      uploadedPaths.push(path);
      attachments.push({
        kind: mimeType.split('/')[0],
        storage_path: path,
        file_name: file.name.slice(0, 200),
        mime_type: mimeType,
        size: file.size,
      });
    }
    const count = await dbCall(EducMindDB.adminSendNotificationToRecipients(
      recipientMode === 'users' ? selectedUserIds : null,
      recipientMode === 'role' ? recipientRole : null,
      title,
      content,
      broadcastId,
      [...attachments, ...validLinks],
    ));
    const recipientLabel = recipientMode === 'role'
      ? (recipientRole === 'TEACHER' ? 'giáo viên' : 'học sinh')
      : (recipientMode === 'users' ? 'tài khoản được chọn' : 'người dùng');
    toast(`Đã gửi thông báo đến ${dbAdminNumber(count)} ${recipientLabel}.`);
  } catch (error) {
    if (uploadedPaths.length) {
      try {
        await dbCall(EducMindDB.removeAdminNotificationFiles(uploadedPaths));
      } catch (cleanupError) {
        throw new Error(`${error.message || error} Không dọn được tệp đã tải lên: ${cleanupError.message || cleanupError}`);
      }
    }
    throw error;
  }
});

async function dbAdminDeleteAccountRequest(userId, classHandling = null, classTransfers = null) {
  await dbCall(EducMindDB.adminDeleteAccount(userId, classHandling, classTransfers));
  toast('Đã xóa tài khoản.');
}

DB_ACT.adminDeleteAccount = async (el) => {
  const userId = el.dataset.id;
  if (!userId || userId === DB.me.id) throw new Error('Không thể xóa chính tài khoản đang đăng nhập.');
  const [accounts, classes] = await Promise.all([
    dbCall(EducMindDB.adminListAccounts()),
    dbCall(EducMindDB.adminListClasses()),
  ]);
  const target = accounts.find((account) => account.user_id === userId);
  if (!target) throw new Error('Không tìm thấy tài khoản.');
  if (target.role === 'ADMIN') throw new Error('Không thể xóa tài khoản quản trị viên.');
  if (target.role !== 'TEACHER') {
    return dbConfirm(
      'Xóa tài khoản?',
      'Tài khoản, bài nộp và tiến độ học tập gắn với tài khoản này sẽ bị xóa không thể khôi phục.',
      'Xóa tài khoản',
      async () => {
        await dbAdminDeleteAccountRequest(userId);
      },
      true);
  }

  const ownedClassCount = classes.filter((item) => item.owner_id === userId).length;
  const accountName = target.full_name || target.email;
  dbOpenDialog({
    title: 'Xóa tài khoản giáo viên?',
    body: `<p class="muted">Bạn đang xóa tài khoản giáo viên <b>${h(accountName)}</b>, hiện quản lý ${dbAdminNumber(ownedClassCount)} lớp. Nếu xóa mà không chuyển lớp, các lớp này cùng dữ liệu phụ thuộc sẽ bị xóa vĩnh viễn.</p>
      <div class="db-admin-delete-teacher-options">
        <button type="button" class="btn danger" data-act="adminDeleteTeacherWithoutTransfer" data-id="${h(userId)}">1. Xóa mà không chuyển lớp</button>
        <button type="button" class="btn" data-act="adminDeleteTeacherWithTransfer" data-id="${h(userId)}">2. Chuyển lớp cho giáo viên khác rồi xóa</button>
      </div>`,
    cancelLabel: 'Hủy',
    wide: true,
  });
};

DB_ACT.adminDeleteTeacherWithoutTransfer = (el) => dbConfirm(
  'Xóa giáo viên và các lớp?',
  'Tài khoản giáo viên, các lớp đang quản lý và dữ liệu phụ thuộc sẽ bị xóa không thể khôi phục. Tài khoản học sinh không bị xóa.',
  'Xóa tài khoản và lớp',
  async () => {
    await dbAdminDeleteAccountRequest(el.dataset.id, 'delete');
  },
  true);

DB_ACT.adminDeleteTeacherWithTransfer = async (el) => {
  const userId = el.dataset.id;
  const [accounts, classRows] = await Promise.all([
    dbCall(EducMindDB.adminListAccounts()),
    dbCall(EducMindDB.adminListClasses()),
  ]);
  const target = accounts.find((account) => account.user_id === userId && account.role === 'TEACHER');
  if (!target) throw new Error('Không tìm thấy tài khoản giáo viên cần xóa.');
  const classes = classRows
    .filter((item) => item.owner_id === userId)
    .map((item) => ({
      id: item.class_id,
      name: item.class_name,
      grade: item.grade,
      schoolYear: item.school_year,
      memberCount: item.member_count,
    }));
  const teachers = accounts.filter((account) => account.role === 'TEACHER'
    && account.user_id !== userId
    && !account.account_locked);

  if (!classes.length) {
    return dbConfirm(
      'Không có lớp cần chuyển',
      `Giáo viên ${h(target.full_name || target.email)} hiện không quản lý lớp nào. Bạn có thể tiếp tục xóa tài khoản.`,
      'Xóa tài khoản',
      async () => {
        await dbAdminDeleteAccountRequest(userId, 'transfer', []);
      },
      true);
  }
  if (!teachers.length) {
    return dbConfirm(
      'Chưa có giáo viên nhận lớp',
      'Không có tài khoản giáo viên đang hoạt động khác để nhận lớp. Bạn có thể hủy hoặc chọn xóa mà không chuyển lớp.',
      'Tiếp tục không chuyển lớp',
      async () => {
        await dbAdminDeleteAccountRequest(userId, 'delete');
      },
      true);
  }

  const teacherOptions = teachers.map((teacher) => `<option value="${h(teacher.user_id)}">${h(teacher.full_name || teacher.email)}</option>`).join('');
  const classRowsMarkup = classes.map((item) => `<label class="db-admin-delete-teacher-class">
      <span><b>${h(item.name)}</b><small>Khối ${h(item.grade || '—')} · ${h(item.schoolYear || 'Chưa đặt năm học')} · ${dbAdminNumber(item.memberCount)} học sinh</small></span>
      <select name="teacher_${h(item.id)}" required disabled aria-label="Giáo viên nhận lớp ${h(item.name)}">
        <option value="">Chọn giáo viên</option>${teacherOptions}
      </select>
    </label>`).join('');

  dbOpenDialog({
    title: 'Chuyển lớp rồi xóa tài khoản',
    wide: true,
    body: `<p class="muted">Chọn giáo viên nhận ${dbAdminNumber(classes.length)} lớp của <b>${h(target.full_name || target.email)}</b>. Các lớp và dữ liệu học tập bên trong sẽ được giữ nguyên sau khi chuyển.</p>
      <fieldset class="db-admin-delete-teacher-modes">
        <legend>Cách chuyển lớp</legend>
        <label><input type="radio" name="transfer_mode" value="all" checked data-change="adminTeacherTransferMode"> Chuyển tất cả lớp cho cùng một giáo viên</label>
        <label><input type="radio" name="transfer_mode" value="individual" data-change="adminTeacherTransferMode"> Chọn giáo viên riêng cho từng lớp</label>
      </fieldset>
      <div class="db-admin-delete-teacher-all" data-transfer-mode-panel="all">
        <label>Giáo viên nhận tất cả lớp
          <select name="all_teacher_id" required>
            <option value="">Chọn giáo viên</option>${teacherOptions}
          </select>
        </label>
      </div>
      <div class="db-admin-delete-teacher-classes" data-transfer-mode-panel="individual" hidden>${classRowsMarkup}</div>
      <p class="muted">Việc chuyển lớp được ghi vào nhật ký quản trị. Nếu không thể chuyển đủ tất cả lớp, tài khoản sẽ không bị xóa.</p>`,
    okLabel: 'Chuyển lớp và xóa',
    cancelLabel: 'Hủy',
    danger: true,
    onOk: async (values, form) => {
      const mode = values.transfer_mode;
      let transfers;
      if (mode === 'all') {
        if (!values.all_teacher_id) throw new Error('Hãy chọn giáo viên nhận lớp.');
        transfers = classes.map((item) => ({ class_id: item.id, teacher_id: values.all_teacher_id }));
      } else if (mode === 'individual') {
        transfers = classes.map((item) => ({
          class_id: item.id,
          teacher_id: values[`teacher_${item.id}`],
        }));
        if (transfers.some((item) => !item.teacher_id)) throw new Error('Hãy chọn giáo viên nhận cho từng lớp.');
      } else {
        throw new Error('Hãy chọn cách chuyển lớp.');
      }
      await dbAdminDeleteAccountRequest(userId, 'transfer', transfers);
    },
  });
};

DB_ACT.adminTeacherTransferMode = (el) => {
  const form = el.closest('form');
  if (!form) return;
  const mode = form.querySelector('input[name="transfer_mode"]:checked')?.value;
  for (const panel of form.querySelectorAll('[data-transfer-mode-panel]')) {
    const active = panel.dataset.transferModePanel === mode;
    panel.hidden = !active;
    for (const control of panel.querySelectorAll('input, select, textarea')) control.disabled = !active;
  }
};

DB_ACT.adminViewAccount = (el) => {
  const row = el.closest('[data-admin-account-row]');
  if (!row) return;
  const name = row.querySelector('td')?.querySelector('b')?.textContent || 'Chưa đặt tên';
  const email = row.querySelector('.muted')?.textContent || '';
  dbOpenDialog({
    title: 'Hồ sơ tài khoản',
    body: `<div class="db-admin-profile">
      <p><b>Họ tên:</b> ${h(name)}</p>
      <p><b>Email:</b> ${h(email)}</p>
      <p><b>Vai trò:</b> ${h(row.dataset.role)}</p>
      <p><b>Trạng thái:</b> ${row.dataset.status === 'locked' ? 'Đã khóa' : 'Đang hoạt động'}</p>
    </div>`,
  });
};

DB_ACT.adminSetClassLock = (el) => dbConfirm(
  el.dataset.lock === 'true' ? 'Khóa lớp học?' : 'Mở khóa lớp học?',
  'Thao tác sẽ được ghi vào nhật ký quản trị.',
  el.dataset.lock === 'true' ? 'Khóa lớp' : 'Mở khóa',
  async () => {
    await dbCall(EducMindDB.adminLockClass(el.dataset.id, el.dataset.lock === 'true'));
    toast(el.dataset.lock === 'true' ? 'Đã khóa lớp.' : 'Đã mở khóa lớp.');
    await dbReload();
  },
  el.dataset.lock === 'true');

DB_ACT.adminDeleteClass = (el) => dbConfirm(
  'Xóa lớp học?',
  'Lớp và dữ liệu liên quan sẽ bị xóa không thể khôi phục.',
  'Xóa lớp',
  async () => {
    await dbCall(EducMindDB.adminDeleteClass(el.dataset.id));
    toast('Đã xóa lớp học.');
    await dbReload();
  },
  true);

DB_ACT.adminTransferClass = (el) => dbRun(el, async () => {
  if (!el.value) return;
  await dbCall(EducMindDB.adminTransferClass(el.dataset.id, el.value));
  toast('Đã chuyển lớp cho giáo viên mới.');
  await dbReload();
});

function dbAdminRestoreLabel(log) {
  const details = log.details || {};
  if (log.result !== 'SUCCESS') return '';
  if (['LOCK_ACCOUNT', 'UNLOCK_ACCOUNT'].includes(log.action) && typeof details.account_locked === 'boolean') {
    return details.account_locked ? 'Mở khóa tài khoản' : 'Khóa lại tài khoản';
  }
  if (log.action === 'CHANGE_ACCOUNT_ROLE' && details.old_role && details.new_role) {
    return 'Khôi phục vai trò trước đây';
  }
  if (['LOCK_CLASS', 'UNLOCK_CLASS'].includes(log.action) && typeof details.locked === 'boolean') {
    return details.locked ? 'Mở khóa lớp' : 'Khóa lại lớp';
  }
  if (log.action === 'TRANSFER_CLASS'
    && Object.prototype.hasOwnProperty.call(details, 'old_owner_id')
    && details.new_owner_id) {
    return 'Trả lớp về giáo viên cũ';
  }
  return '';
}

DB_ACT.adminRestoreLog = (el) => dbConfirm(
  'Khôi phục thao tác?',
  `Thao tác này sẽ ${h(el.dataset.restoreLabel)} cho “${h(el.dataset.targetLabel)}”. Kết quả khôi phục cũng sẽ được ghi vào nhật ký.`,
  'Khôi phục',
  async () => {
    await dbCall(EducMindDB.adminRestoreLog(el.dataset.id));
    toast('Đã khôi phục thao tác.');
    await dbReload();
  });

/* Nhật ký chỉ đọc theo thứ tự mới nhất và chặn khôi phục lại cùng một sự kiện đã có
   bản ghi RESTORE_ADMIN_ACTION tương ứng. */
DB_PAGES.adminLogs = {
  title: 'Nhật ký',
  sub: 'Theo dõi các thao tác quản trị đã thực hiện.',
  noClass: true,
  async load() { return { logs: await dbCall(EducMindDB.adminListLogs(200)) }; },
  view(d) {
    const logs = d.logs || [];
    const restoredIds = new Set(logs
      .filter((log) => log.action === 'RESTORE_ADMIN_ACTION')
      .map((log) => log.details?.restored_log_id));
    return `<section class="panel">
      <div class="db-info-top-right">${dbInfo(`<ul class="db-admin-log-info-list">
        <li><b>Phạm vi:</b> Hiển thị tối đa 200 thao tác mới nhất.</li>
        <li><b>Khôi phục:</b> Chỉ một số thao tác SUCCESS được hỗ trợ, khi còn đủ dữ liệu và đối tượng chưa bị thay đổi tiếp.</li>
        <li><b>Không thể khôi phục:</b> Xóa vĩnh viễn, gửi thông báo và thao tác thiếu dữ liệu cũ.</li>
        <li><b>Lưu ý:</b> Mỗi lần khôi phục được ghi vào nhật ký và chỉ thực hiện một lần.</li>
      </ul>`, 'Lưu ý nhật ký quản trị', 'db-admin-log-info', true)}</div>
      <div class="db-admin-table-wrap"><table class="db-admin-table">
      <thead><tr><th>Thời gian</th><th>Quản trị viên</th><th>Hành động</th><th>Đối tượng</th><th>Kết quả</th></tr></thead>
      <tbody>${logs.length ? logs.map((l) => `<tr>
        <td>${h(dbDateTime(l.created_at))}</td><td>${h(l.actor_email)}</td><td><b>${h(l.action)}</b></td>
        <td>${h(l.target_label || l.target_type || '—')}</td>
        <td>${(() => {
          const restoreLabel = dbAdminRestoreLabel(l);
          if (restoreLabel && !restoredIds.has(l.id)) {
            return `<button type="button" class="pill good db-admin-restore" data-act="adminRestoreLog" data-id="${h(l.id)}" data-restore-label="${h(restoreLabel)}" data-target-label="${h(l.target_label || l.target_type || 'đối tượng')}" aria-label="Khôi phục thao tác: ${h(restoreLabel)}">SUCCESS</button>`;
          }
          const hint = restoreLabel
            ? 'Thao tác này đã được khôi phục.'
            : l.result === 'SUCCESS' ? 'Thao tác này không thể khôi phục.' : '';
          return `<span class="pill ${l.result === 'SUCCESS' ? 'good' : 'warn'}"${hint ? ` title="${h(hint)}"` : ''}>${h(l.result)}</span>`;
        })()}</td>
      </tr>`).join('') : '<tr><td colspan="5"><div class="empty">Chưa có nhật ký quản trị.</div></td></tr>'}</tbody>
    </table></div></section>`;
  },
};

/* Governance xác thực cấu trúc payload trước khi dựng giao diện; chỉ tải số liệu phản hồi
   và chính sách khi backend xác nhận tài khoản có quyền quản lý AI. */
DB_PAGES.adminAiGovernance = {
  title:'AI Control Center',
  sub:'Quản lý chính sách Buddy, lịch sử cấu hình và số liệu sử dụng đã tối thiểu hóa.',
  noClass:true,
  async load() {
    if (window.DB_AI_USAGE_REFRESH_TIMER) clearInterval(window.DB_AI_USAGE_REFRESH_TIMER);
    window.DB_AI_USAGE_REFRESH_TIMER = null;
    window.DB_AI_USAGE_REFRESH_TIMER = setInterval(() => {
      if (DB.page !== 'adminAiGovernance') {
        clearInterval(window.DB_AI_USAGE_REFRESH_TIMER);
        window.DB_AI_USAGE_REFRESH_TIMER = null;
        return;
      }
      void DB_ACT.buddyAiGovernanceRefresh(true);
    },30000);
    const data = await dbCall(EducMindDB.buddyAiGovernanceGet());
    if (!data || typeof data.canManage !== 'boolean') throw new Error('Dữ liệu AI Control Center không đúng định dạng.');
    if (!data.canManage) return data;
    data.feedback = await dbCall(EducMindDB.buddyAiFeedbackSummary());
    const policy = data.policy, usage = data.usage;
    const feedback = data.feedback;
    const flags = value => value && typeof value.buddyEnabled === 'boolean'
      && typeof value.adminEnabled === 'boolean' && typeof value.intentAIEnabled === 'boolean'
      && typeof value.explainAIEnabled === 'boolean';
    const versionRow = value => flags(value) && Number.isSafeInteger(value.version) && value.version > 0
      && typeof value.changeNote === 'string' && Number.isFinite(Date.parse(value.createdAt));
    if (!flags(policy) || !Number.isSafeInteger(policy.version) || policy.version < 1
        || typeof policy.changeNote !== 'string' || !Number.isFinite(Date.parse(policy.createdAt))
        || !Array.isArray(data.history) || data.history.length > 20 || !data.history.every(versionRow) ||
        !feedback || !['positive','negative'].every(key => Number.isSafeInteger(feedback[key]) && feedback[key] >= 0) ||
        !usage || !['requests','providerCalls','promptTokens','outputTokens','totalTokens','averageLatencyMs']
          .every(key => Number.isSafeInteger(usage[key]) && usage[key] >= 0)) {
      throw new Error('Dữ liệu AI Control Center không đúng định dạng.');
    }
    return data;
  },
  view(data) {
    if (!data.canManage) return `<section class="panel">
      <h2>Chưa được cấp quyền quản lý AI</h2>
      <p class="muted">Quyền AI governance được cấp riêng, không tự động kế thừa vai trò quản trị hệ thống. Hãy nhờ người vận hành dự án cấp quyền cho tài khoản ADMIN qua quy trình triển khai đáng tin cậy.</p>
    </section>`;
    const policy = data.policy, usage = data.usage, feedback = data.feedback;
    const policyChangeNote = item => item === 'Initial policy; deployment environment flags remain the upper bound'
      ? 'Chính sách khởi tạo: Buddy bật cho mọi vai trò; Admin được phép dùng; AI phân loại ý định và giải thích đều bật. Các giới hạn đã đặt trên máy chủ vẫn có hiệu lực.'
      : item;
    const renderPolicyChangeNote = item => `<span class="db-ai-policy-note-lines">${policyChangeNote(item)
      .split(/(?<=[.;])\s+/).map(line => `<span>${h(line)}</span>`).join(' ')}</span>`;
    const renderPolicyDescription = description => description.split(/(?<=[.!?])\s+/).map(line => {
      const colon = line.indexOf(':');
      return `<span>${colon > 0
        ? `<b>${h(line.slice(0, colon + 1))}</b>${h(line.slice(colon + 1))}`
        : h(line)}</span>`;
    }).join(' ');
    const flags = [
      ['buddyEnabled','Bật Buddy','Tắt: đóng widget và từ chối truy vấn mới ở mọi vai trò. Môi trường triển khai vẫn là giới hạn cao nhất.'],
      ['adminEnabled','Cho phép Buddy với quản trị viên','Bật: Admin dùng Buddy theo danh mục quản trị. Tắt: chặn Buddy hoàn toàn cho Admin; không thay quyền dữ liệu.'],
      ['intentAIEnabled','Gemini hỗ trợ phân loại ý định','Bật: Gemini phân loại câu hỏi mơ hồ. Tắt: chỉ dùng quy tắc cục bộ và câu hỏi chưa khớp sẽ được yêu cầu rõ hơn.'],
      ['explainAIEnabled','Gemini hỗ trợ giải thích khái niệm','Bật: Gemini giải thích hoặc tóm tắt tài liệu. Tắt: chỉ dùng trích đoạn/quy tắc đã xác minh, không tạo câu trả lời mở rộng.'],
    ];
    const rows = data.history.map(item => `<tr>
      <td><span class="db-ai-history-version">v${dbAdminNumber(item.version)}</span></td>
      <td>${h(dbDateTime(item.createdAt))}</td>
      <td>${renderPolicyChangeNote(item.changeNote)}</td>
      <td>${item.version === policy.version ? '<span class="pill good">Đang áp dụng</span>' :
        `<button type="button" class="btn light mini" data-act="buddyAiGovernanceRollback" data-version="${h(item.version)}">Tạo phiên bản khôi phục</button>`}</td>
    </tr>`).join('');
    return `<div class="db-ai-control">
      <section class="db-ai-overview">
        <div class="db-ai-overview-status">
          <span class="db-ai-eyebrow">Trạng thái chính sách</span>
          <div class="db-ai-status-line">
            <span class="db-ai-status-dot" aria-hidden="true"></span>
              <div><h2>Phiên bản ${dbAdminNumber(policy.version)}</h2><p>${renderPolicyChangeNote(policy.changeNote)}</p></div>
          </div>
        </div>
        <div class="db-ai-overview-meta">
          <span>Cập nhật gần nhất</span>
          <b>${h(dbDateTime(policy.createdAt))}</b>
          <button type="button" class="btn light mini db-ai-refresh" data-act="buddyAiGovernanceRefresh" aria-label="Làm mới số liệu" title="Làm mới số liệu">${ic('refresh',14)}<span>Làm mới số liệu</span></button>
        </div>
      </section>

      <section class="db-ai-metrics" aria-label="Số liệu sử dụng AI trong 30 ngày">
        <article class="db-ai-metric" data-ai-metric="requests" title="Số lượt yêu cầu Buddy có ID riêng trong 30 ngày; một yêu cầu có thể không gọi provider AI."><span>Yêu cầu</span><strong>${dbAdminNumber(usage.requests)}</strong><small>30 ngày · số yêu cầu Buddy riêng biệt</small></article>
        <article class="db-ai-metric" data-ai-metric="providerCalls" title="Số lần gọi provider AI được ghi nhận; có thể lớn hơn số yêu cầu vì một lượt có thể gọi nhiều bước."><span>Lượt provider</span><strong>${dbAdminNumber(usage.providerCalls)}</strong><small>Số lần gọi mô hình AI đã ghi nhận</small></article>
        <article class="db-ai-metric" data-ai-metric="totalTokens" title="Token là đơn vị văn bản xử lý bởi mô hình. Tổng token bằng token đầu vào cộng token đầu ra."><span>Tổng token</span><strong>${dbAdminNumber(usage.totalTokens)}</strong><small data-ai-detail="tokens">${dbAdminNumber(usage.promptTokens)} đầu vào · ${dbAdminNumber(usage.outputTokens)} đầu ra</small></article>
        <article class="db-ai-metric" data-ai-metric="averageLatencyMs" title="Thời gian trung bình của các lượt gọi provider AI đã ghi nhận, tính bằng mili giây."><span>Độ trễ trung bình</span><strong>${dbAdminNumber(usage.averageLatencyMs)} <em>ms</em></strong><small data-ai-detail="feedback">${dbAdminNumber(feedback.positive)} hữu ích · ${dbAdminNumber(feedback.negative)} chưa hữu ích</small></article>
      </section>

      <form class="db-ai-policy" data-act="buddyAiGovernanceSave" novalidate>
        <section class="panel db-ai-policy-list">
          <div class="db-ai-section-heading">
            <div><span class="db-ai-eyebrow">Cấu hình</span><h2>Chính sách vận hành</h2></div>
            <span class="pill good">Đang áp dụng</span>
          </div>
          <div class="db-ai-options">
            ${flags.map(([key,label,description]) => `<div class="db-ai-option">
              <span class="db-ai-option-copy"><b>${label}</b><small>${renderPolicyDescription(description)}</small></span>
                <span class="settings-theme-btn settings-buddy-btn db-ai-option-toggle" role="group" aria-label="${h(label)}">
                  <button type="button" class="settings-theme-option settings-buddy-option" data-noicon="1" data-act="dbAiPolicyToggle" data-key="${key}" data-value="true" aria-pressed="${policy[key] ? 'true' : 'false'}" aria-label="Bật ${h(label)}">ON</button>
                  <button type="button" class="settings-theme-option settings-buddy-option" data-noicon="1" data-act="dbAiPolicyToggle" data-key="${key}" data-value="false" aria-pressed="${policy[key] ? 'false' : 'true'}" aria-label="Tắt ${h(label)}">OFF</button>
                </span>
                <input type="hidden" name="${key}" value="${policy[key] ? 'true' : 'false'}" data-initial-value="${policy[key] ? 'true' : 'false'}">
            </div>`).join('')}
          </div>
          <p class="db-ai-policy-pending" role="status" aria-live="polite" hidden>Thay đổi công tắc chưa có hiệu lực. Hãy nhập lý do và lưu phiên bản chính sách để áp dụng.</p>
          <div class="db-ai-policy-save">
            <div class="db-ai-section-heading"><div><span class="db-ai-eyebrow">Áp dụng thay đổi</span><h2>Lưu phiên bản mới</h2></div></div>
            <p class="db-ai-policy-save-hint">Các lựa chọn ON/OFF là bản nháp. Để áp dụng chính sách, hãy nhập lý do và lưu phiên bản mới.</p>
            ${dbField('Lý do thay đổi','buddy-ai-change-note','<textarea id="buddy-ai-change-note" name="change_note" maxlength="300" required placeholder="Ví dụ: Bật tính năng giải thích cho người dùng sau kiểm thử."></textarea>')}
            ${dbFormError()}
            <div class="db-ai-save-actions">
              <p class="muted">Mỗi lần lưu sẽ tạo một phiên bản mới và ghi vào nhật ký quản trị.</p>
              <button type="submit" class="btn">${ic('save',17)} Lưu phiên bản chính sách</button>
            </div>
          </div>
        </section>
      </form>

      <section class="panel db-ai-read-guide">
        <div class="db-ai-section-heading">
          <div><span class="db-ai-eyebrow">Cách đọc</span><h2>Ý nghĩa các chỉ số và cấu hình</h2></div>
        </div>
        <div class="db-ai-read-guide-grid">
          <article>
            <span>Phiên bản chính sách</span>
            <p><span>Mỗi lần Lưu tạo một bản cấu hình mới, không ghi đè bản cũ.</span> <span>Phiên bản đang áp dụng là bản được Buddy đọc khi xử lý yêu cầu.</span></p>
          </article>
          <article>
            <span>Giới hạn môi trường</span>
            <p><span>Là các giới hạn kỹ thuật do người vận hành đặt trên máy chủ.</span> <span>Ví dụ: máy chủ có thể khóa hoàn toàn Buddy, khóa AI cho Admin, hoặc khóa riêng Gemini phân loại ý định/giải thích.</span> <span>Công tắc dưới không thể vượt qua giới hạn này; nếu công tắc trang bật nhưng máy chủ khóa tính năng thì tính năng vẫn không hoạt động.</span></p>
          </article>
          <article>
            <span>Yêu cầu và lượt provider</span>
            <p><span><b>Yêu cầu</b> là số yêu cầu Buddy được nhận ID riêng.</span> <span><b>Lượt provider</b> là số lần gọi mô hình AI; một yêu cầu có thể không gọi AI hoặc có thể gọi nhiều lần.</span></p>
          </article>
          <article>
            <span>Token và độ trễ</span>
            <p><span><b>Token</b> là đơn vị văn bản mô hình xử lý.</span> <span>Độ trễ là thời gian trung bình của lượt gọi AI; yêu cầu chỉ là quy tắc cục bộ không nhất thiết tạo lượt provider.</span></p>
          </article>
          <article>
            <span>Cấu hình Buddy và Admin</span>
            <p><span><b>Bật Buddy</b> điều khiển toàn hệ thống.</span> <span><b>Cho phép Buddy với Admin</b> cho phép giao diện quản trị dùng Buddy, không cấp quyền đọc dữ liệu quản trị ngoài những phần hệ thống cho phép.</span></p>
          </article>
          <article>
            <span>Phân loại ý định và giải thích</span>
            <p><span><b>Phân loại ý định</b> dùng AI để hiểu yêu cầu mơ hồ.</span> <span><b>Giải thích</b> dùng AI để trả lời bằng ngữ nghĩa hoặc tài liệu; khi tắt, Buddy ưu tiên quy tắc/trích đoạn cục bộ.</span></p>
          </article>
        </div>
      </section>

      <section class="panel db-ai-usage-note">
        <div class="db-ai-section-heading"><div><span class="db-ai-eyebrow">Bảo mật dữ liệu</span><h2>Phạm vi thu thập</h2></div></div>
        <p class="muted">Số liệu không lưu prompt hoặc user ID. Đánh giá lưu lựa chọn và tài khoản trong tối đa 90 ngày, không kèm nội dung câu hỏi. Chi phí chưa ước tính vì chưa cấu hình bảng giá đã được phê duyệt.</p>
      </section>

      <section class="panel db-ai-history">
        <div class="db-ai-section-heading">
          <div><span class="db-ai-eyebrow">Kiểm toán</span><h2>Lịch sử chính sách</h2></div>
          <span class="db-ai-history-count">${dbAdminNumber(data.history.length)} phiên bản</span>
        </div>
        <div class="tablewrap"><table class="db-admin-table db-ai-history-table">
          <thead><tr><th>Phiên bản</th><th>Thời gian</th><th>Lý do</th><th>Trạng thái</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="4">Chưa có phiên bản chính sách.</td></tr>'}</tbody>
        </table></div>
      </section>
    </div>`;
  },
};

DB_ACT.dbAiPolicyToggle = el => {
  const group = el.closest('.db-ai-option-toggle');
  const key = el.dataset.key;
  if (!group || !key) throw new Error('Không tìm thấy công tắc chính sách.');
  group.querySelectorAll('[data-key]').forEach(button => {
    button.setAttribute('aria-pressed', String(button === el));
  });
  const hidden = group.parentElement?.querySelector(`input[type="hidden"][name="${key}"]`);
  if (hidden) hidden.value = el.dataset.value === 'true' ? 'true' : 'false';
  const form = group.closest('form');
  const pending = form?.querySelector('.db-ai-policy-pending');
  if (pending) {
    pending.hidden = [...form.querySelectorAll('input[type="hidden"][data-initial-value]')]
      .some(input => input.value !== input.dataset.initialValue);
  }
};

DB_ACT.buddyAiGovernanceSave = form => dbRun(form,async values => {
  const policy = {
    buddyEnabled:String(values.buddyEnabled) === 'true',
    adminEnabled:String(values.adminEnabled) === 'true',
    intentAIEnabled:String(values.intentAIEnabled) === 'true',
    explainAIEnabled:String(values.explainAIEnabled) === 'true',
  };
  const note = String(values.change_note || '').trim();
  if (!note || note.length > 300) throw new Error('Hãy nhập lý do thay đổi từ 1 đến 300 ký tự.');
  const result = await dbCall(EducMindDB.buddyAiGovernanceSave(policy,note));
  if (!result?.canManage || !Number.isSafeInteger(result.policy?.version)) throw new Error('Không thể xác nhận phiên bản chính sách đã lưu.');
  toast(`Đã lưu chính sách Buddy phiên bản ${result.policy.version}.`);
  window.dispatchEvent(new Event('educmind:buddy-policy-updated'));
  await dbGo('adminAiGovernance',{},false);
},null);

DB_ACT.buddyAiGovernanceRefresh = async (quiet = false) => {
  if (DB.page !== 'adminAiGovernance') return;
  const button = document.querySelector('.db-ai-overview-meta .db-ai-refresh');
  if (button?.disabled) return;
  if (button) {
    button.disabled = true;
    button.classList.add('is-refreshing');
    button.setAttribute('aria-busy', 'true');
  }
  try {
    const data = await dbCall(EducMindDB.buddyAiGovernanceGet());
    if (!data?.canManage) throw new Error('Không thể làm mới số liệu AI.');
    const feedback = await dbCall(EducMindDB.buddyAiFeedbackSummary());
    const usage = data.usage;
    if (!usage || !feedback) throw new Error('Không thể đọc số liệu AI mới.');

    const setMetric = (key, value, detailUpdater) => {
      const article = document.querySelector(`.db-ai-metrics [data-ai-metric="${key}"]`);
      if (!article) return;
      const strong = article.querySelector(':scope > strong');
      if (strong) strong.textContent = value;
      if (detailUpdater) detailUpdater(article);
    };

    setMetric('requests', dbAdminNumber(usage.requests));
    setMetric('providerCalls', dbAdminNumber(usage.providerCalls));
    setMetric('totalTokens', dbAdminNumber(usage.totalTokens), article => {
      const small = article.querySelector('[data-ai-detail="tokens"]');
      if (small) small.textContent = `${dbAdminNumber(usage.promptTokens)} đầu vào · ${dbAdminNumber(usage.outputTokens)} đầu ra`;
    });
    setMetric('averageLatencyMs', `${dbAdminNumber(usage.averageLatencyMs)} ms`, article => {
      const strong = article.querySelector(':scope > strong');
      if (strong) strong.innerHTML = `${dbAdminNumber(usage.averageLatencyMs)} <em>ms</em>`;
      const small = article.querySelector('[data-ai-detail="feedback"]');
      if (small) small.textContent = `${dbAdminNumber(feedback.positive)} hữu ích · ${dbAdminNumber(feedback.negative)} chưa hữu ích`;
    });

    if (!quiet) toast('Đã làm mới số liệu AI.');
  } catch (error) {
    if (!quiet) dbShowError(error);
  } finally {
    if (button) {
      button.disabled = false;
      button.classList.remove('is-refreshing');
      button.removeAttribute('aria-busy');
    }
  }
};

DB_ACT.buddyAiGovernanceRollback = el => {
  const item = DB.data?.history?.find(entry => String(entry.version) === el.dataset.version);
  if (!item) throw new Error('Không tìm thấy phiên bản cần khôi phục.');
  dbConfirm(
    `Tạo phiên bản khôi phục từ v${item.version}?`,
    `Các cờ chính sách sẽ được sao chép từ phiên bản này. Phiên bản hiện tại không bị sửa hoặc xóa.`,
    'Tạo phiên bản mới',
    async () => {
      const policy = {
        buddyEnabled:item.buddyEnabled,
        adminEnabled:item.adminEnabled,
        intentAIEnabled:item.intentAIEnabled,
        explainAIEnabled:item.explainAIEnabled,
      };
      const result = await dbCall(EducMindDB.buddyAiGovernanceSave(policy,`Khôi phục từ phiên bản ${item.version}`));
      if (!result?.canManage || !Number.isSafeInteger(result.policy?.version)) throw new Error('Không thể xác nhận phiên bản khôi phục.');
      toast(`Đã tạo phiên bản khôi phục v${result.policy.version}.`);
      await dbGo('adminAiGovernance',{},false);
    },
  );
};
