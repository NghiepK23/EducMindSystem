/* Cài đặt hồ sơ được đồng bộ theo tài khoản Supabase. */
const FIRST_LOGIN_SETUP_PREFIX = 'educmind.first-login-setup:';
const ACCOUNT_PREFERENCES_PREFIX = 'educmind.';
let accountPreferencesUserId = '';
let accountPreferencesData = {};
let accountPreferencesReady = false;
let accountPreferencesLoading = null;
let accountPreferencesWriteQueue = Promise.resolve();
let firstLoginSetupAccount = '';
let firstLoginSetupPendingAccount = '';
let firstLoginSetupStep = 1;
let firstLoginSetupAvatar = '';
let firstLoginSetupBackground = '';
let firstLoginSetupBackgroundData = '';
let firstLoginSetupUploadingBackground = false;
let firstLoginSetupTheme = 'system';
let firstLoginSetupError = '';
let firstLoginSetupSaving = false;
let firstLoginSetupBuddyEnabled = null;
let firstLoginSetupBuddyHonorific = '';
let firstLoginSetupBuddyCustomHonorific = '';
let firstLoginSetupBuddyStage = 'choose';
let firstLoginSetupBuddyTransitionTimer = 0;
let firstLoginSetupWelcome = false;
let firstLoginSetupWelcomeTimer = 0;

/* Đọc/xóa dữ liệu cài đặt cũ trên thiết bị khi localStorage có thể bị chặn hoặc không tồn tại. */
function accountPreferenceLegacyRead(key) {
  try { return localStorage.getItem(key); }
  catch (error) {
    console.warn('Không thể đọc cài đặt cũ trên thiết bị:', error);
    return null;
  }
}

function accountPreferenceLegacyJson(key) {
  const raw = accountPreferenceLegacyRead(key);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch (error) {
    console.warn('Không thể chuyển đổi cài đặt cũ trên thiết bị:', error);
    return null;
  }
}

function accountPreferenceLegacyRemove(key) {
  try { localStorage.removeItem(key); }
  catch (error) { console.warn('Không thể xóa cài đặt cũ trên thiết bị:', error); }
}

/* Chuyển các khóa localStorage lịch sử sang preference server theo từng tài khoản. */
function accountPreferenceLegacyMigration(userId, preferences) {
  const email = String(sess?.email || 'guest').toLowerCase();
  const setupKey = FIRST_LOGIN_SETUP_PREFIX + String(sess?.userId || sess?.email || 'guest').toLowerCase();
  const scheduleKey = 'educmind.schedule.state.v1';
  const legacySchedule = accountPreferenceLegacyJson(scheduleKey);
  const scheduleState = Object.fromEntries(Object.entries(legacySchedule || {})
    .filter(([scope]) => scope.startsWith(`${userId}:`))
    .map(([scope, state]) => [scope.slice(userId.length + 1), state]));
  const reportOrg = accountPreferenceLegacyJson('educmind.report.org');
  const legacy = [
    { key:'theme', storageKey:'educmind.theme', value:accountPreferenceLegacyRead('educmind.theme') },
    { key:'avatar', storageKey:`educmind.avatar:${email}`, value:accountPreferenceLegacyRead(`educmind.avatar:${email}`) },
    { key:'background', storageKey:`educmind.layer4-background:${email}`, value:accountPreferenceLegacyRead(`educmind.layer4-background:${email}`) },
    { key:'honorific', storageKey:`educmind.buddy.honorific.${userId}`, value:accountPreferenceLegacyRead(`educmind.buddy.honorific.${userId}`) },
    { key:'honorific_choice', storageKey:`educmind.buddy.honorific-choice.${userId}`, value:accountPreferenceLegacyRead(`educmind.buddy.honorific-choice.${userId}`) },
    { key:'assignment_track', storageKey:`educmind.assignment.sound.track:${userId}`, value:accountPreferenceLegacyRead(`educmind.assignment.sound.track:${userId}`) },
    { key:'assignment_custom_sound_name', storageKey:`educmind.assignment.sound.custom-name:${userId}`, value:accountPreferenceLegacyRead(`educmind.assignment.sound.custom-name:${userId}`) },
    { key:'selected_class', storageKey:'educmind.db.class', value:accountPreferenceLegacyRead('educmind.db.class') },
    { key:'report_org', storageKey:'educmind.report.org', value:reportOrg },
    { key:'schedule_state', storageKey:scheduleKey, value:Object.keys(scheduleState).length ? scheduleState : null },
    {
      key:'first_setup_complete',
      storageKey:setupKey,
      value:accountPreferenceLegacyRead(setupKey) === 'complete' ? true
        : accountPreferenceLegacyRead(setupKey) === 'pending' ? false : null,
    },
  ];
  const patch = {};
  const cleanup = [];
  for (const item of legacy) {
    if (item.value == null) continue;
    cleanup.push(item);
    if (item.key === 'theme' || item.key === 'background') continue;
    if (!Object.hasOwn(preferences, item.key)) {
      if (item.key === 'theme' && !['light','dark'].includes(item.value)) continue;
      if (item.key === 'assignment_track' && !['none','music01','music02','custom'].includes(item.value)) continue;
      patch[item.key] = item.value;
    }
  }
  if (!Object.hasOwn(preferences, 'honorific_choice') && patch.honorific) {
    const roleChoices = sess?.role === 'S' ? ['Em'] : ['Thầy','Cô'];
    patch.honorific_choice = roleChoices.includes(patch.honorific) ? patch.honorific : 'custom';
  }
  return {patch,cleanup,scheduleKey,legacySchedule,userId};
}

/* Tải preference theo tài khoản và chạy migration chỉ một lần; ghi chặn thay đổi tài khoản trong lúc async. */
async function loadAccountPreferences(userId = sess?.userId) {
  const id = String(userId || '');
  if (!id || id !== String(sess?.userId || '')) throw new Error('Không xác định được tài khoản để tải cài đặt.');
  if (accountPreferencesReady && accountPreferencesUserId === id) return accountPreferencesData;
  if (accountPreferencesLoading && accountPreferencesUserId === id) return accountPreferencesLoading;
  accountPreferencesUserId = id;
  accountPreferencesReady = false;
  accountPreferencesData = {};
  accountPreferencesLoading = (async () => {
    const value = await dbCall(EducMindDB.accountPreferencesGet());
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Dữ liệu cài đặt tài khoản không đúng định dạng.');
    }
    const migration = accountPreferenceLegacyMigration(id, value);
    let preferences = value;
    if (Object.keys(migration.patch).length) {
      preferences = await dbCall(EducMindDB.accountPreferencesSet(migration.patch));
      if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) {
        throw new Error('Không xác nhận được cài đặt tài khoản đã lưu.');
      }
    }
    if (typeof DbAssignmentMusic !== 'undefined'
        && (migration.cleanup.some(item => item.key === 'assignment_custom_sound_name')
          || preferences.assignment_custom_sound_path)) {
      preferences = await DbAssignmentMusic.migrateLegacyCustomAssignmentSound(id, preferences);
    }
    if (id !== String(sess?.userId || '')) throw new Error('Tài khoản đã thay đổi khi đang tải cài đặt.');
    for (const item of migration.cleanup) {
      if (item.key === 'schedule_state' && migration.legacySchedule) {
        const remaining = Object.fromEntries(Object.entries(migration.legacySchedule)
          .filter(([scope]) => !scope.startsWith(`${id}:`)));
        if (Object.keys(remaining).length) {
          try { localStorage.setItem(migration.scheduleKey, JSON.stringify(remaining)); }
          catch (error) { console.warn('Không thể xóa trạng thái lịch cũ khỏi thiết bị:', error); }
        } else accountPreferenceLegacyRemove(migration.scheduleKey);
      } else accountPreferenceLegacyRemove(item.storageKey);
    }
    accountPreferencesData = preferences;
    accountPreferencesReady = true;
    accountPreferencesLoading = null;
    return accountPreferencesData;
  })().catch(error => {
    accountPreferencesLoading = null;
    throw error;
  });
  return accountPreferencesLoading;
}

function getAccountPreference(key, fallback = null) {
  return accountPreferencesReady && accountPreferencesUserId === String(sess?.userId || '')
    && Object.hasOwn(accountPreferencesData, key) ? accountPreferencesData[key] : fallback;
}

function hasAccountPreference(key) {
  return accountPreferencesReady && accountPreferencesUserId === String(sess?.userId || '')
    && Object.hasOwn(accountPreferencesData, key);
}

/* Chuỗi hóa các lần ghi preference để nhiều tác vụ đồng thời không làm mất bản ghi mới nhất. */
async function setAccountPreferences(patch) {
  const id = String(sess?.userId || '');
  if (!id || !accountPreferencesReady || accountPreferencesUserId !== id) {
    throw new Error('Cài đặt tài khoản chưa được tải. Hãy tải lại trang rồi thử lại.');
  }
  const operation = accountPreferencesWriteQueue.then(async () => {
    if (id !== String(sess?.userId || '')) throw new Error('Tài khoản đã thay đổi trước khi lưu cài đặt.');
    const saved = await dbCall(EducMindDB.accountPreferencesSet(patch));
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
      throw new Error('Không xác nhận được cài đặt tài khoản đã lưu.');
    }
    if (id !== String(sess?.userId || '')) throw new Error('Tài khoản đã thay đổi khi đang lưu cài đặt.');
    accountPreferencesData = saved;
    return saved;
  });
  accountPreferencesWriteQueue = operation.catch(() => {});
  return operation;
}

async function refreshAccountPreferences() {
  const id = String(sess?.userId || '');
  if (!id || !accountPreferencesReady || accountPreferencesUserId !== id) {
    throw new Error('Cài đặt tài khoản chưa được tải. Hãy tải lại trang rồi thử lại.');
  }
  await accountPreferencesWriteQueue;
  const saved = await dbCall(EducMindDB.accountPreferencesGet());
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    throw new Error('Dữ liệu cài đặt tài khoản không đúng định dạng.');
  }
  if (id !== String(sess?.userId || '')) throw new Error('Tài khoản đã thay đổi khi đang tải cài đặt.');
  accountPreferencesData = saved;
  return saved;
}

async function resetAccountThemePreference() {
  const id = String(sess?.userId || '');
  if (!id || !accountPreferencesReady || accountPreferencesUserId !== id) {
    throw new Error('Cài đặt tài khoản chưa được tải. Hãy tải lại trang rồi thử lại.');
  }
  const operation = accountPreferencesWriteQueue.then(async () => {
    if (id !== String(sess?.userId || '')) throw new Error('Tài khoản đã thay đổi trước khi lưu cài đặt.');
    const saved = await dbCall(EducMindDB.accountPreferenceResetTheme());
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
      throw new Error('Không xác nhận được chế độ giao diện mặc định đã lưu.');
    }
    if (id !== String(sess?.userId || '')) throw new Error('Tài khoản đã thay đổi khi đang lưu cài đặt.');
    accountPreferencesData = saved;
    return saved;
  });
  accountPreferencesWriteQueue = operation.catch(() => {});
  return operation;
}

/* API công khai của module preference: load/get/has/set/refresh/reset. */
window.EducMindUserPreferences = {
  load:loadAccountPreferences,
  get:getAccountPreference,
  has:hasAccountPreference,
  set:setAccountPreferences,
  refresh:refreshAccountPreferences,
  resetTheme:resetAccountThemePreference,
  clearAppearanceOverrides() {
    delete accountPreferencesData.theme;
    delete accountPreferencesData.background;
  },
  reset() {
    accountPreferencesUserId = '';
    accountPreferencesData = {};
    accountPreferencesReady = false;
    accountPreferencesLoading = null;
    accountPreferencesWriteQueue = Promise.resolve();
  },
};

function firstLoginSetupBuddyHonorificOptions() {
  return sess?.role === 'S' ? ['Em', 'custom'] : ['Thầy', 'Cô', 'custom'];
}

function firstLoginSetupKey() {
  return FIRST_LOGIN_SETUP_PREFIX + String(sess?.userId || sess?.email || 'guest').toLowerCase();
}

/* Khởi tạo state thiết lập lần đầu theo tài khoản; đổi tài khoản sẽ reset toàn bộ bước. */
function prepareFirstLoginSetup() {
  const account = firstLoginSetupKey();
  if (firstLoginSetupAccount === account) return;
  clearTimeout(firstLoginSetupBuddyTransitionTimer);
  clearTimeout(firstLoginSetupWelcomeTimer);
  firstLoginSetupAccount = account;
  firstLoginSetupStep = 1;
  firstLoginSetupAvatar = '';
  firstLoginSetupBackground = '';
  firstLoginSetupBackgroundData = '';
  firstLoginSetupUploadingBackground = false;
  firstLoginSetupTheme = window.EducMindUserPreferences?.has('theme') ? THEME : 'system';
  firstLoginSetupError = '';
  firstLoginSetupSaving = false;
  firstLoginSetupBuddyEnabled = null;
  firstLoginSetupBuddyHonorific = '';
  firstLoginSetupBuddyCustomHonorific = '';
  firstLoginSetupBuddyStage = 'choose';
  firstLoginSetupBuddyTransitionTimer = 0;
  firstLoginSetupWelcome = false;
  firstLoginSetupWelcomeTimer = 0;
}

function markFirstLoginSetupPending() {
  const account = firstLoginSetupKey();
  firstLoginSetupPendingAccount = account;
  firstLoginSetupError = '';
}

/* Thiết lập vẫn bắt buộc nếu tài khoản mới được đánh dấu pending hoặc preference server còn false. */
function firstLoginSetupRequired() {
  const account = firstLoginSetupKey();
  if (firstLoginSetupPendingAccount === account) return true;
  return window.EducMindUserPreferences?.get('first_setup_complete') === false;
}

function firstLoginAvatarOptions() {
  if (sess?.role === 'A') {
    return [['assets/pictures/educmind-avatar-admin.png', 'Quản trị viên']];
  }
  if (sess?.role === 'S') {
    return [
      ['assets/pictures/educmind-avatar-hoc-sinh-nam.png', 'Học sinh Nam'],
      ['assets/pictures/educmind-avatar-hoc-sinh-nu.png', 'Học sinh Nữ'],
    ];
  }
  return [
    ['assets/pictures/educmind-avatar-thay-giao.png', 'Thầy giáo'],
    ['assets/pictures/educmind-avatar-co-giao.png', 'Cô giáo'],
  ];
}

function selectFirstLoginAvatar(src) {
  if (!firstLoginAvatarOptions().some(([path]) => path === src)) return;
  firstLoginSetupAvatar = src;
  firstLoginSetupError = '';
  render();
}

function selectFirstLoginTheme(theme) {
  if (!['light', 'dark', 'system'].includes(theme)) return;
  firstLoginSetupTheme = theme;
  render();
}

function selectFirstLoginDefaultBackground() {
  if (firstLoginSetupUploadingBackground) return;
  firstLoginSetupBackground = 'default';
  firstLoginSetupBackgroundData = '';
  firstLoginSetupError = '';
  render();
}

function uploadFirstLoginBackground(file) {
  if (!file || firstLoginSetupUploadingBackground) return;
  firstLoginSetupUploadingBackground = true;
  firstLoginSetupError = '';
  render();
  processLayer4BackgroundFile(file, (data) => {
    firstLoginSetupBackground = 'custom';
    firstLoginSetupBackgroundData = data;
    firstLoginSetupUploadingBackground = false;
    firstLoginSetupError = '';
    render();
  }, (code) => {
    firstLoginSetupUploadingBackground = false;
    firstLoginSetupError = layer4BackgroundFileError(code);
    render();
  });
}

/* Đi qua các bước 1–3; bước 4 thuộc luồng Buddy và được xử lý riêng. */
function continueFirstLoginSetup() {
  if (firstLoginSetupUploadingBackground) return;
  if (firstLoginSetupStep === 1 && !firstLoginSetupAvatar) return;
  if (firstLoginSetupStep === 2 && (!firstLoginSetupBackground || (firstLoginSetupBackground === 'custom' && !firstLoginSetupBackgroundData))) return;
  if (firstLoginSetupStep >= 4) return;
  firstLoginSetupStep += 1;
  firstLoginSetupError = '';
  render();
}

function previousFirstLoginSetup() {
  if (firstLoginSetupStep <= 1 || firstLoginSetupUploadingBackground || firstLoginSetupSaving || firstLoginSetupBuddyTransitionTimer) return;
  if (firstLoginSetupStep === 4 && firstLoginSetupBuddyStage === 'hint') {
    firstLoginSetupBuddyStage = 'honorific';
    render();
    return;
  }
  if (firstLoginSetupStep === 4 && firstLoginSetupBuddyStage === 'honorific') {
    firstLoginSetupBuddyStage = 'choose';
    firstLoginSetupBuddyEnabled = null;
    firstLoginSetupBuddyHonorific = '';
    firstLoginSetupBuddyCustomHonorific = '';
    render();
    return;
  }
  firstLoginSetupStep -= 1;
  firstLoginSetupError = '';
  render();
}

function selectFirstLoginBuddy(enabled) {
  if (firstLoginSetupBuddyStage !== 'choose' || firstLoginSetupBuddyTransitionTimer) return;
  firstLoginSetupBuddyEnabled = !!enabled;
  firstLoginSetupBuddyStage = enabled ? 'react-yes' : 'react-no';
  firstLoginSetupError = '';
  render();
  firstLoginSetupBuddyTransitionTimer = setTimeout(() => {
    firstLoginSetupBuddyTransitionTimer = 0;
    firstLoginSetupBuddyStage = 'honorific';
    render();
  }, enabled ? 1250 : 950);
}

function selectFirstLoginBuddyHonorific(value) {
  if (firstLoginSetupBuddyStage !== 'honorific') return;
  if (!firstLoginSetupBuddyHonorificOptions().includes(value)) return;
  firstLoginSetupBuddyHonorific = value;
  firstLoginSetupError = '';
  render();
}

function updateFirstLoginBuddyCustomHonorific(value) {
  firstLoginSetupBuddyCustomHonorific = String(value || '').slice(0, 40);
  firstLoginSetupError = '';
  const button = document.getElementById('first-setup-buddy-continue');
  if (button) button.disabled = !firstLoginSetupBuddyCustomHonorific.trim() || firstLoginSetupSaving;
}

function continueFirstLoginBuddyHint() {
  if (firstLoginSetupBuddyStage !== 'honorific' || firstLoginSetupBuddyEnabled) return;
  if (!firstLoginSetupBuddyHonorific) return;
  if (firstLoginSetupBuddyHonorific === 'custom' && !firstLoginSetupBuddyCustomHonorific.trim()) return;
  firstLoginSetupBuddyStage = 'hint';
  render();
}

/* Lưu trọn bộ preference cuối cùng, bật/tắt Buddy, rồi hiện màn hình chào mừng ngắn. */
async function finishFirstLoginSetup() {
  if (!firstLoginSetupAvatar || !firstLoginSetupBackground || (firstLoginSetupBackground === 'custom' && !firstLoginSetupBackgroundData)
    || !['light', 'dark', 'system'].includes(firstLoginSetupTheme) || firstLoginSetupSaving
    || firstLoginSetupBuddyEnabled === null
    || (firstLoginSetupBuddyEnabled && firstLoginSetupBuddyStage !== 'honorific')
    || (!firstLoginSetupBuddyEnabled && firstLoginSetupBuddyStage !== 'hint')) return;
  const honorific = firstLoginSetupBuddyHonorific === 'custom'
    ? firstLoginSetupBuddyCustomHonorific.trim()
    : firstLoginSetupBuddyHonorific;
  if (!firstLoginSetupBuddyHonorificOptions().includes(firstLoginSetupBuddyHonorific)
      || !honorific || honorific.length > 40) return;
  firstLoginSetupSaving = true;
  firstLoginSetupError = '';
  render();
  try {
    if (firstLoginSetupTheme === 'system' && window.EducMindUserPreferences.has('theme')) {
      await window.EducMindUserPreferences.resetTheme();
    }
    await window.EducMindUserPreferences.set({
      avatar:firstLoginSetupAvatar,
      background:firstLoginSetupBackground === 'custom' ? firstLoginSetupBackgroundData : '',
      ...(firstLoginSetupTheme === 'system' ? {} : {theme:firstLoginSetupTheme}),
      honorific,
      honorific_choice:firstLoginSetupBuddyHonorific,
    });
    const buddyPreferenceSaved = await window.EducMindBuddy?.setEnabled?.(firstLoginSetupBuddyEnabled, {quiet:true});
    if (!buddyPreferenceSaved) throw new Error('BUDDY_PREFERENCE_SAVE_FAILED');
    await window.EducMindUserPreferences.set({first_setup_complete:true});
    firstLoginSetupPendingAccount = '';
    THEME = firstLoginSetupTheme === 'system' ? SYSTEM_THEME : firstLoginSetupTheme;
    applyTheme();
    applyLayer4Background();
    firstLoginSetupSaving = false;
    firstLoginSetupWelcome = true;
    render();
    firstLoginSetupWelcomeTimer = setTimeout(() => {
      firstLoginSetupWelcomeTimer = 0;
      firstLoginSetupWelcome = false;
      render();
    }, 3200);
  } catch (error) {
    console.error('Không lưu được thiết lập ban đầu:', error);
    firstLoginSetupSaving = false;
    firstLoginSetupError = error.message === 'BUDDY_PREFERENCE_SAVE_FAILED'
      ? 'Không lưu được lựa chọn Buddy vào tài khoản. Hãy kiểm tra kết nối rồi thử lại.'
      : `Không lưu được thiết lập vào tài khoản: ${backendErrorText(error)}`;
    render();
  }
}

/* Dựng wizard 4 bước: avatar, hình nền, theme, và Buddy; progress/step không phụ thuộc DOM. */
function firstLoginSetupHtml() {
  if (firstLoginSetupWelcome) {
    document.title = 'Chào mừng đến với EducMind';
    const honorific = firstLoginSetupBuddyHonorific === 'custom'
      ? firstLoginSetupBuddyCustomHonorific.trim()
      : firstLoginSetupBuddyHonorific;
    const art = firstLoginSetupBuddyEnabled ? 'celebrate' : 'encourage';
    app.innerHTML = `<main class="first-setup-screen">
      <section class="first-setup-card first-setup-welcome" aria-live="polite">
        <div class="first-setup-brand">${brandLogoHtml()}</div>
        ${firstLoginBuddyVisualHtml(art)}
        <h1>Chào mừng ${h(honorific)} đến với EducMind!</h1>
        <p class="first-setup-description">Chúc bạn có những giờ học thật vui, tự tin và hiệu quả.</p>
      </section>
    </main>`;
    applyFirstLoginAppearance();
    return;
  }
  document.title = 'Thiết lập ban đầu | EducMind';
  const step = firstLoginSetupStep;
  const error = firstLoginSetupError
    ? `<div class="first-setup-error" role="alert">${h(firstLoginSetupError)}</div>`
    : '';
  const backButton = step > 1
    ? `<button type="button" class="btn first-setup-next first-setup-back" aria-label="Quay lại bước trước" onclick="previousFirstLoginSetup()" ${firstLoginSetupUploadingBackground || firstLoginSetupSaving || firstLoginSetupBuddyTransitionTimer ? 'disabled' : ''}><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="M19 12H5m6 6-6-6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`
    : '';
  const buddyHonorific = firstLoginSetupBuddyHonorific === 'custom'
    ? firstLoginSetupBuddyCustomHonorific.trim()
    : firstLoginSetupBuddyHonorific;
  const buddyReady = !!buddyHonorific && (firstLoginSetupBuddyHonorific !== 'custom' || !!firstLoginSetupBuddyCustomHonorific.trim());
  const buddyHonorificOptions = firstLoginSetupBuddyHonorificOptions();
  const content = step === 1
    ? `<h1 id="pageTitle" tabindex="-1">Chọn Avatar của bạn</h1>
      <p class="first-setup-description">Chọn hình đại diện mặc định phù hợp với bạn.</p>
      <div class="first-setup-options first-setup-avatars" role="group" aria-label="Chọn avatar">
        ${firstLoginAvatarOptions().map(([src, label]) => `<button type="button" class="first-setup-option${firstLoginSetupAvatar === src ? ' is-selected' : ''}" aria-pressed="${firstLoginSetupAvatar === src}" onclick="selectFirstLoginAvatar('${src}')">
          <img src="${src}" alt="" width="160" height="160"><span>${label}</span>
        </button>`).join('')}
      </div>
      <div class="first-setup-actions"><button type="button" class="btn first-setup-next" aria-label="Tiếp tục" onclick="continueFirstLoginSetup()" ${firstLoginSetupAvatar ? '' : 'disabled'}><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>`
    : step === 2
    ? `<h1 id="pageTitle" tabindex="-1">Chọn hình nền màn hình chính</h1>
      <p class="first-setup-description">Dùng hình nền mặc định toàn hệ thống hoặc tải ảnh cá nhân lên.</p>
      <div class="first-setup-options first-setup-background-options" role="group" aria-label="Chọn hình nền">
        <button type="button" class="first-setup-option first-setup-background-option${firstLoginSetupBackground === 'default' ? ' is-selected' : ''}" aria-pressed="${firstLoginSetupBackground === 'default'}" onclick="selectFirstLoginDefaultBackground()" ${firstLoginSetupUploadingBackground ? 'disabled' : ''}>
          <img src="${h(layer4BackgroundUrl(loginBgValue())||new URL(DEFAULT_BACKGROUND_URL,document.baseURI).href)}" alt="" width="320" height="180"><strong>Hình nền mặc định hệ thống</strong>
        </button>
        <button type="button" class="first-setup-option first-setup-background-option${firstLoginSetupBackground === 'custom' ? ' is-selected' : ''}" aria-pressed="${firstLoginSetupBackground === 'custom'}" onclick="document.getElementById('first-setup-background-file').click()" ${firstLoginSetupUploadingBackground ? 'disabled' : ''}>
          ${firstLoginSetupBackgroundData
            ? `<img src="${firstLoginSetupBackgroundData}" alt="" width="320" height="180">`
            : '<span class="first-setup-upload-icon" aria-hidden="true">↑</span>'}
          <strong>${firstLoginSetupUploadingBackground ? 'Đang xử lý ảnh…' : 'Tải hình nền cá nhân lên'}</strong>
        </button>
        <input id="first-setup-background-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden aria-label="Chọn hình nền cá nhân" onchange="uploadFirstLoginBackground(this.files&&this.files[0]);this.value=''">
      </div>
      <div class="first-setup-actions">${backButton}<button type="button" class="btn first-setup-next" aria-label="Tiếp tục" onclick="continueFirstLoginSetup()" ${firstLoginSetupBackground && !firstLoginSetupUploadingBackground ? '' : 'disabled'}><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>`
    : step === 3
    ? `<h1 id="pageTitle" tabindex="-1">Chọn chế độ hiển thị</h1>
      <p class="first-setup-description">Chọn giao diện riêng hoặc tiếp tục dùng mặc định toàn hệ thống.</p>
      <div class="first-setup-options first-setup-themes" role="group" aria-label="Chọn chế độ theme">
        <button type="button" class="first-setup-theme first-setup-theme-light${firstLoginSetupTheme === 'light' ? ' is-selected' : ''}" aria-pressed="${firstLoginSetupTheme === 'light'}" onclick="selectFirstLoginTheme('light')">
          <span class="first-setup-theme-icon" aria-hidden="true">☀️</span><strong>Chế độ Sáng</strong>
          <span class="first-setup-theme-preview" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
        <button type="button" class="first-setup-theme first-setup-theme-dark${firstLoginSetupTheme === 'dark' ? ' is-selected' : ''}" aria-pressed="${firstLoginSetupTheme === 'dark'}" onclick="selectFirstLoginTheme('dark')">
          <span class="first-setup-theme-icon" aria-hidden="true">🌙</span><strong>Chế độ Tối</strong>
          <span class="first-setup-theme-preview" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
        <button type="button" class="first-setup-theme first-setup-theme-system${firstLoginSetupTheme === 'system' ? ' is-selected' : ''}" aria-pressed="${firstLoginSetupTheme === 'system'}" onclick="selectFirstLoginTheme('system')">
          <span class="first-setup-theme-icon" aria-hidden="true">🌐</span><strong>Mặc định hệ thống</strong>
          <span class="first-setup-theme-preview" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
      </div>
      <div class="first-setup-actions">${backButton}<button type="button" class="btn first-setup-next" aria-label="Tiếp tục" onclick="continueFirstLoginSetup()"><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>`
    : firstLoginSetupBuddyStage === 'choose'
    ? `<h1 id="pageTitle" tabindex="-1">Buddy đồng hành cùng bạn nhé?</h1>
      <p class="first-setup-description">Bạn có thể bật hoặc tắt Buddy bất cứ lúc nào trong Cài đặt.</p>
      ${firstLoginBuddyVisualHtml('welcome')}
      <div class="first-setup-buddy-choices">
        <button type="button" class="btn first-setup-buddy-choice" onclick="selectFirstLoginBuddy(true)">Có, bật Buddy</button>
        <button type="button" class="btn first-setup-buddy-choice first-setup-buddy-choice-secondary" onclick="selectFirstLoginBuddy(false)">Không, cảm ơn</button>
      </div>
      <div class="first-setup-actions">${backButton}</div>`
    : firstLoginSetupBuddyStage === 'react-yes' || firstLoginSetupBuddyStage === 'react-no'
    ? `<h1 id="pageTitle" tabindex="-1">${firstLoginSetupBuddyStage === 'react-yes' ? 'Yay! Buddy rất vui được đồng hành!' : 'Buddy vẫn luôn ở đây khi bạn cần.'}</h1>
      <p class="first-setup-description">${firstLoginSetupBuddyStage === 'react-yes' ? 'Cùng chọn cách Buddy gọi bạn nhé!' : 'Buddy hiểu mà, mình vẫn có thể gặp lại trong Cài đặt.'}</p>
      ${firstLoginBuddyVisualHtml(firstLoginSetupBuddyStage === 'react-yes' ? 'celebrate' : 'apologizing')}`
    : firstLoginSetupBuddyStage === 'hint'
    ? `<h1 id="pageTitle" tabindex="-1">Một lời nhắn từ Buddy</h1>
      ${firstLoginBuddyVisualHtml('encourage')}
      <p class="first-setup-buddy-hint" role="status">Bạn có thể bật Buddy trong Cài đặt. Buddy luôn sẵn sàng hỗ trợ!</p>
      <div class="first-setup-actions">${backButton}<button type="button" class="btn first-setup-next" aria-label="Hoàn tất thiết lập" onclick="finishFirstLoginSetup()" ${firstLoginSetupSaving ? 'disabled' : ''}><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>`
    : `<h1 id="pageTitle" tabindex="-1">${firstLoginSetupBuddyEnabled ? 'Bạn muốn Buddy gọi bằng gì?' : 'Danh xưng cho tài khoản của bạn là gì?'}</h1>
      <p class="first-setup-description">Chọn danh xưng phù hợp hoặc nhập cách gọi bạn muốn.</p>
      ${firstLoginBuddyVisualHtml(firstLoginSetupBuddyEnabled ? 'celebrate' : 'apologizing')}
      <div class="first-setup-options first-setup-buddy-honorifics${buddyHonorificOptions.length === 2 ? ' first-setup-buddy-honorifics-student' : ''}" role="group" aria-label="Chọn danh xưng">
        ${buddyHonorificOptions.map(value => {
          const label = value === 'custom' ? 'Nhập' : value;
          return `<button type="button" class="first-setup-option first-setup-buddy-honorific${firstLoginSetupBuddyHonorific === value ? ' is-selected' : ''}" aria-pressed="${firstLoginSetupBuddyHonorific === value}" onclick="selectFirstLoginBuddyHonorific('${value}')">${label}</button>`;
        }).join('')}
      </div>
      ${firstLoginSetupBuddyHonorific === 'custom' ? `<label class="first-setup-buddy-custom-label" for="first-setup-buddy-custom">Danh xưng bạn muốn dùng</label>
        <input id="first-setup-buddy-custom" class="first-setup-buddy-custom" type="text" maxlength="40" autocomplete="off" value="${h(firstLoginSetupBuddyCustomHonorific)}" oninput="updateFirstLoginBuddyCustomHonorific(this.value)" placeholder="Nhập danh xưng">` : ''}
      <div class="first-setup-actions">${backButton}<button id="first-setup-buddy-continue" type="button" class="btn first-setup-next" aria-label="${firstLoginSetupBuddyEnabled ? 'Hoàn tất thiết lập' : 'Tiếp tục'}" onclick="${firstLoginSetupBuddyEnabled ? 'finishFirstLoginSetup()' : 'continueFirstLoginBuddyHint()'}" ${buddyReady && !firstLoginSetupSaving ? '' : 'disabled'}><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>`;
  app.innerHTML = `<main class="first-setup-screen">
    <section class="first-setup-card" aria-labelledby="pageTitle">
      <div class="first-setup-brand">${brandLogoHtml()}</div>
      <div class="first-setup-progress" aria-label="Bước ${step} trên 4"><span style="width:${step / 4 * 100}%"></span></div>
      <p class="first-setup-step">Bước ${step}/4 · ${step === 1 ? 'Cài đặt Avatar' : step === 2 ? 'Chọn Hình nền' : step === 3 ? 'Chọn Giao diện' : 'Thiết lập Buddy'}</p>
      ${content}${error}
    </section>
  </main>`;
  applyFirstLoginAppearance();
}

function firstLoginBuddyVisualHtml(mood) {
  const phrases = {
    welcome: 'Mình là Buddy!',
    celebrate: 'Tuyệt vời quá!',
    apologizing: 'Mình hiểu mà, mình vẫn ở đây nhé.',
    encourage: 'Mình luôn sẵn sàng hỗ trợ!',
  };
  return `<div class="first-setup-buddy-visual" data-mood="${mood}" aria-label="${h(phrases[mood])}">
    ${mood === 'celebrate' ? '<span class="first-setup-buddy-confetti" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>' : ''}
    <img src="assets/buddy/art/${mood}.webp" alt="" width="180" height="180">
    <span class="first-setup-buddy-phrase">${h(phrases[mood])}</span>
  </div>`;
}

/* Trả ảnh đại diện hiện tại, fallback để người gọi tự xử lý nếu preference chưa tải. */
function avatarPhotoData() {
  return window.EducMindUserPreferences?.get('avatar', '') || '';
}

function avatarPickerHtml(src) {
  return `<span class="avatar-picker">
    <button type="button" class="avatar-pick" aria-label="Đổi ảnh đại diện" title="Đổi ảnh đại diện" onclick="document.getElementById('avatar-upload').click()"><span class="avatar" aria-hidden="true"><img src="${h(src)}" alt=""></span></button>
    <span class="avatar-preview" aria-hidden="true"><img src="${h(src)}" alt=""></span>
    <input id="avatar-upload" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onchange="uploadAvatar(this.files&&this.files[0]);this.value=''">
  </span>`;
}

document.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element) || target.closest('.avatar-picker')) return;
  document.querySelectorAll('.avatar-picker:not(.is-dismissed)').forEach((picker) => picker.classList.add('is-dismissed'));
});
document.addEventListener('pointerover', (event) => {
  const target = event.target;
  if (target instanceof Element) target.closest('.avatar-picker.is-dismissed')?.classList.remove('is-dismissed');
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  document.querySelectorAll('.avatar-picker:not(.is-dismissed)').forEach((picker) => picker.classList.add('is-dismissed'));
});

function uploadAvatar(file) {
  if (!file) return;
  if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
    toast('Hãy chọn ảnh PNG, JPG, WEBP hoặc GIF.');
    return;
  }
  if (file.size > 15 * 1024 * 1024) {
    toast('Ảnh đại diện cần nhỏ hơn 15 MB.');
    return;
  }
  const reader = new FileReader();
  reader.onerror = () => toast('Không đọc được tệp ảnh.');
  reader.onload = () => {
    const image = new Image();
    image.onerror = () => toast('Tệp này không phải ảnh hợp lệ.');
    image.onload = async () => {
      try {
        const size = 512;
        const scale = Math.min(1, size / image.naturalWidth, size / image.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas 2D không khả dụng.');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        await window.EducMindUserPreferences.set({avatar:canvas.toDataURL('image/jpeg', 0.84)});
        render();
        toast('Đã cập nhật ảnh đại diện cho tài khoản.');
      } catch (error) {
        console.error('Không lưu được ảnh đại diện:', error);
        toast(`Không lưu được ảnh đại diện vào tài khoản: ${backendErrorText(error)}`);
      }
    };
    image.src = String(reader.result || '');
  };
  reader.readAsDataURL(file);
}
