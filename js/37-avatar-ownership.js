/* Ảnh đại diện tùy chọn, lưu cục bộ theo tài khoản Supabase. */
const FIRST_LOGIN_SETUP_PREFIX = 'educmind.first-login-setup:';
let firstLoginSetupAccount = '';
let firstLoginSetupPendingAccount = '';
let firstLoginSetupStep = 1;
let firstLoginSetupAvatar = '';
let firstLoginSetupBackground = '';
let firstLoginSetupBackgroundData = '';
let firstLoginSetupUploadingBackground = false;
let firstLoginSetupTheme = THEME;
let firstLoginSetupError = '';
let firstLoginSetupSaving = false;

function firstLoginSetupKey() {
  return FIRST_LOGIN_SETUP_PREFIX + String(sess?.userId || sess?.email || 'guest').toLowerCase();
}

function prepareFirstLoginSetup() {
  const account = firstLoginSetupKey();
  if (firstLoginSetupAccount === account) return;
  firstLoginSetupAccount = account;
  firstLoginSetupStep = 1;
  firstLoginSetupAvatar = '';
  firstLoginSetupBackground = '';
  firstLoginSetupBackgroundData = '';
  firstLoginSetupUploadingBackground = false;
  firstLoginSetupTheme = THEME;
  firstLoginSetupError = '';
  firstLoginSetupSaving = false;
}

function markFirstLoginSetupPending() {
  const account = firstLoginSetupKey();
  firstLoginSetupPendingAccount = account;
  try {
    localStorage.setItem(account, 'pending');
  } catch (error) {
    console.error('Không lưu được trạng thái thiết lập ban đầu:', error);
    firstLoginSetupError = 'Không thể lưu thiết lập trên thiết bị này. Hãy bật quyền lưu trữ của trình duyệt rồi thử lại.';
  }
}

function firstLoginSetupRequired() {
  const account = firstLoginSetupKey();
  if (firstLoginSetupPendingAccount === account) return true;
  try {
    return localStorage.getItem(account) === 'pending';
  } catch (error) {
    console.error('Không đọc được trạng thái thiết lập ban đầu:', error);
    firstLoginSetupError = 'Không thể đọc thiết lập trên thiết bị này. Hãy bật quyền lưu trữ của trình duyệt rồi tải lại trang.';
    return false;
  }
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
  if (theme !== 'light' && theme !== 'dark') return;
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

function continueFirstLoginSetup() {
  if (firstLoginSetupUploadingBackground) return;
  if (firstLoginSetupStep === 1 && !firstLoginSetupAvatar) return;
  if (firstLoginSetupStep === 2 && (!firstLoginSetupBackground || (firstLoginSetupBackground === 'custom' && !firstLoginSetupBackgroundData))) return;
  if (firstLoginSetupStep >= 3) return;
  firstLoginSetupStep += 1;
  firstLoginSetupError = '';
  render();
}

function previousFirstLoginSetup() {
  if (firstLoginSetupStep <= 1 || firstLoginSetupUploadingBackground || firstLoginSetupSaving) return;
  firstLoginSetupStep -= 1;
  firstLoginSetupError = '';
  render();
}

function finishFirstLoginSetup() {
  if (!firstLoginSetupAvatar || !firstLoginSetupBackground || (firstLoginSetupBackground === 'custom' && !firstLoginSetupBackgroundData)
    || !['light', 'dark'].includes(firstLoginSetupTheme) || firstLoginSetupSaving) return;
  firstLoginSetupSaving = true;
  firstLoginSetupError = '';
  render();
  try {
    localStorage.setItem(avatarStorageKey(), firstLoginSetupAvatar);
    if (firstLoginSetupBackground === 'custom') {
      localStorage.setItem(layer4BackgroundKey(), firstLoginSetupBackgroundData);
    } else {
      localStorage.removeItem(layer4BackgroundKey());
    }
    localStorage.setItem('educmind.theme', firstLoginSetupTheme);
    localStorage.setItem(firstLoginSetupKey(), 'complete');
    firstLoginSetupPendingAccount = '';
    THEME = firstLoginSetupTheme;
    applyTheme();
    applyLayer4Background();
    firstLoginSetupSaving = false;
    render();
  } catch (error) {
    console.error('Không lưu được thiết lập ban đầu:', error);
    firstLoginSetupSaving = false;
    firstLoginSetupError = 'Không lưu được thiết lập. Hãy bật quyền lưu trữ hoặc giải phóng dung lượng trình duyệt rồi thử lại.';
    render();
  }
}

function firstLoginSetupHtml() {
  document.title = 'Thiết lập ban đầu | EducMind';
  const step = firstLoginSetupStep;
  const error = firstLoginSetupError
    ? `<div class="first-setup-error" role="alert">${h(firstLoginSetupError)}</div>`
    : '';
  const backButton = step > 1
    ? `<button type="button" class="btn first-setup-next first-setup-back" aria-label="Quay lại bước trước" onclick="previousFirstLoginSetup()" ${firstLoginSetupUploadingBackground || firstLoginSetupSaving ? 'disabled' : ''}><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="M19 12H5m6 6-6-6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`
    : '';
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
      <p class="first-setup-description">Chọn hình nền mặc định hoặc tải ảnh cá nhân lên.</p>
      <div class="first-setup-options first-setup-background-options" role="group" aria-label="Chọn hình nền">
        <button type="button" class="first-setup-option first-setup-background-option${firstLoginSetupBackground === 'default' ? ' is-selected' : ''}" aria-pressed="${firstLoginSetupBackground === 'default'}" onclick="selectFirstLoginDefaultBackground()" ${firstLoginSetupUploadingBackground ? 'disabled' : ''}>
          <img src="assets/pictures/background.png" alt="" width="320" height="180"><strong>Hình nền mặc định</strong>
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
    : `<h1 id="pageTitle" tabindex="-1">Chọn chế độ hiển thị</h1>
      <p class="first-setup-description">Lựa chọn theme mặc định cho trải nghiệm của bạn.</p>
      <div class="first-setup-options first-setup-themes" role="group" aria-label="Chọn chế độ theme">
        <button type="button" class="first-setup-theme first-setup-theme-light${firstLoginSetupTheme === 'light' ? ' is-selected' : ''}" aria-pressed="${firstLoginSetupTheme === 'light'}" onclick="selectFirstLoginTheme('light')">
          <span class="first-setup-theme-icon" aria-hidden="true">☀️</span><strong>Chế độ Sáng</strong>
          <span class="first-setup-theme-preview" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
        <button type="button" class="first-setup-theme first-setup-theme-dark${firstLoginSetupTheme === 'dark' ? ' is-selected' : ''}" aria-pressed="${firstLoginSetupTheme === 'dark'}" onclick="selectFirstLoginTheme('dark')">
          <span class="first-setup-theme-icon" aria-hidden="true">🌙</span><strong>Chế độ Tối</strong>
          <span class="first-setup-theme-preview" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
      </div>
      <div class="first-setup-actions">${backButton}<button type="button" class="btn first-setup-next" aria-label="${firstLoginSetupSaving ? 'Đang lưu' : 'Hoàn thành và vào Màn hình chính'}" onclick="finishFirstLoginSetup()" ${firstLoginSetupSaving ? 'disabled' : ''}><svg aria-hidden="true" focusable="false" viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>`;
  app.innerHTML = `<main class="first-setup-screen">
    <section class="first-setup-card" aria-labelledby="pageTitle">
      <div class="first-setup-brand">${brandLogoHtml()}</div>
      <div class="first-setup-progress" aria-label="Bước ${step} trên 3"><span style="width:${step / 3 * 100}%"></span></div>
      <p class="first-setup-step">Bước ${step}/3 · ${step === 1 ? 'Cài đặt Avatar' : step === 2 ? 'Chọn Hình nền' : 'Chọn Giao diện'}</p>
      ${content}${error}
    </section>
  </main>`;
}

function avatarStorageKey() {
  return `educmind.avatar:${String(sess?.email || 'guest').toLowerCase()}`;
}

function avatarPhotoData() {
  try {
    return localStorage.getItem(avatarStorageKey()) || '';
  } catch (error) {
    console.error('Không đọc được ảnh đại diện:', error);
    return '';
  }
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
    image.onload = () => {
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
        localStorage.setItem(avatarStorageKey(), canvas.toDataURL('image/jpeg', 0.84));
        render();
        toast('Đã cập nhật ảnh đại diện trên thiết bị này.');
      } catch (error) {
        console.error('Không lưu được ảnh đại diện:', error);
        toast('Không lưu được ảnh đại diện. Hãy thử ảnh khác hoặc giải phóng dung lượng trình duyệt.');
      }
    };
    image.src = String(reader.result || '');
  };
  reader.readAsDataURL(file);
}
