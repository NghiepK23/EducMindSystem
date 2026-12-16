/* Hàm trình bày dùng chung cho giao diện Supabase. */
/* Module này gom danh mục trường học, bộ chọn khối/lớp, mức nắm vững và các hiệu ứng chơi game. */
let EDUCMIND_SUBJECTS = Object.freeze([
  'Tin học',
  'Toán học',
  'Văn học',
  'Vật lý',
  'Sinh học',
  'Hoá học',
  'Giáo dục công dân',
  'Ngoại ngữ',
  'Địa lý',
  'Công nghệ',
  'Lịch sử',
]);
let EDUCMIND_CATALOG_READY = false;
let EDUCMIND_CATALOG_PROMISE = null;
let EDUCMIND_CATALOG_CHANNEL = null;
let EDUCMIND_CATALOG_POLL = null;
let EDUCMIND_CATALOG_REFRESH_TIMER = null;
let EDUCMIND_CATALOG_LOAD_SEQ = 0;
const educmindSubjectIsValid = (subject) => EDUCMIND_SUBJECTS.includes(subject);

/* Chuẩn hóa danh mục máy chủ, kiểm tra quan hệ khối-lớp rồi chặn ghi đè nếu dữ liệu không hợp lệ. */
function educmindApplySchoolCatalog(catalog) {
  const grades = (catalog?.grades || []).map(Number).filter(educmindGradeIsValidCandidate);
  const classes = (catalog?.classes || []).map((item) => typeof item === 'string' ? item : item.name);
  const subjects = (catalog?.subjects || []).map(String);
  if (!grades.length || !subjects.length || classes.some((name) =>
    !/^([1-9][0-9]*)A([1-9][0-9]*)$/.test(name) ||
    !grades.includes(educmindClassGradeNumber(name)))) {
    throw new Error('Danh mục khối, lớp hoặc môn học nhận được từ máy chủ không hợp lệ.');
  }
  const changed = JSON.stringify([EDUCMIND_GRADE_CATALOG, EDUCMIND_CLASS_CATALOG, EDUCMIND_SUBJECTS])
    !== JSON.stringify([grades, classes, subjects]);
  EDUCMIND_GRADE_CATALOG = [...new Set(grades)].sort((a, b) => a - b);
  EDUCMIND_CLASS_CATALOG = [...new Set(classes)].sort((a, b) => {
    const gradeA = educmindClassGradeNumber(a), gradeB = educmindClassGradeNumber(b);
    return gradeA - gradeB || Number(a.split('A')[1]) - Number(b.split('A')[1]);
  });
  EDUCMIND_SUBJECTS = Object.freeze([...new Set(subjects)]);
  EDUCMIND_CATALOG_READY = true;
  educmindRefreshSchoolCatalogControls();
  return changed;
}

function educmindGradeIsValidCandidate(grade) {
  return Number.isInteger(grade) && grade >= 1 && grade <= 32767;
}

async function educmindRefreshSchoolCatalog() {
  if (!supabaseClient) throw new Error('Không tải được cấu hình khối, lớp và môn học từ máy chủ.');
  const loadSeq = ++EDUCMIND_CATALOG_LOAD_SEQ;
  const { data, error } = await EducMindDB.getSchoolCatalog();
  if (error) {
    const failure = new Error(error.message || 'Không tải được cấu hình khối, lớp và môn học.');
    failure.raw = error;
    throw failure;
  }
  if (loadSeq !== EDUCMIND_CATALOG_LOAD_SEQ) return educmindRefreshSchoolCatalog();
  return educmindApplySchoolCatalog(data);
}

/* Đảm bảo chỉ có một promise tải danh mục; promise đã tồn tại được chia sẻ bởi mọi màn hình gọi cùng lúc. */
function educmindEnsureSchoolCatalog() {
  if (EDUCMIND_CATALOG_READY) return Promise.resolve(false);
  if (!EDUCMIND_CATALOG_PROMISE) {
    EDUCMIND_CATALOG_PROMISE = educmindRefreshSchoolCatalog()
      .finally(() => { EDUCMIND_CATALOG_PROMISE = null; });
  }
  return EDUCMIND_CATALOG_PROMISE;
}

/* Theo dõi danh mục bằng realtime, với poll chậm làm fallback khi kênh realtime chưa đăng ký. */
function educmindStartSchoolCatalogSync() {
  if (!supabaseClient || EDUCMIND_CATALOG_CHANNEL) return;
  let subscribed = false;
  const refresh = () => {
    if (EDUCMIND_CATALOG_REFRESH_TIMER) clearTimeout(EDUCMIND_CATALOG_REFRESH_TIMER);
    EDUCMIND_CATALOG_REFRESH_TIMER = setTimeout(() => {
      EDUCMIND_CATALOG_REFRESH_TIMER = null;
      void educmindRefreshSchoolCatalog().then((changed) => {
        if (changed && typeof dbIsAdmin === 'function' && dbIsAdmin()
            && DB.page === 'settings' && !DB.dialog) dbScheduleRealtimeDataRefresh();
      }).catch((error) => console.warn('Không thể đồng bộ danh mục khối, lớp và môn học:', error.message || error));
    }, 120);
  };
  const channel = supabaseClient.channel('educmind-school-catalog');
  for (const table of ['school_grades', 'school_classes', 'school_subjects']) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, refresh);
  }
  channel.subscribe((status) => {
    subscribed = status === 'SUBSCRIBED';
  });
  EDUCMIND_CATALOG_CHANNEL = channel;
  EDUCMIND_CATALOG_POLL = setInterval(() => {
    if (!subscribed) void refresh();
  }, 30000);
}

/* Cập nhật lại mọi select/picker đang tồn tại sau khi danh mục hoặc lớp hiện hành thay đổi. */
function educmindRefreshSchoolCatalogControls() {
  document.querySelectorAll('[data-school-subject-select]').forEach((subjectSelect) => {
    const selected = EDUCMIND_SUBJECTS.includes(subjectSelect.value) ? subjectSelect.value : '';
    subjectSelect.innerHTML = `<option value="">Chọn môn học</option>${EDUCMIND_SUBJECTS.map((subject) =>
      `<option value="${h(subject)}">${h(subject)}</option>`).join('')}`;
    subjectSelect.value = selected;
  });
  document.querySelectorAll('[data-class-picker]').forEach((picker) => {
    const trigger = picker.querySelector('[data-class-picker-trigger]');
    const menu = picker.querySelector('.educmind-class-picker-menu');
    if (!trigger || !menu) return;
    if (!educmindClassIsValid(trigger.value)) trigger.value = '';
    trigger.setAttribute('aria-expanded', 'false');
    menu.outerHTML = educmindClassPickerMenu(trigger.id);
  });
}

/* Dựng select môn học từ danh mục Supabase; giá trị ngoài danh mục được đưa về lựa chọn trống. */
function educmindSubjectSelect(id, name, selectedSubject = '', required = false) {
  const selected = educmindSubjectIsValid(selectedSubject) ? selectedSubject : '';
  return `<select id="${h(id)}" name="${h(name)}" data-school-subject-select${required ? ' required' : ''}>
    <option value=""${selected ? '' : ' selected'}>Chọn môn học</option>
    ${EDUCMIND_SUBJECTS.map((subject) => `<option value="${h(subject)}"${selected === subject ? ' selected' : ''}>${h(subject)}</option>`).join('')}
  </select>`;
}
/* Dựng bộ chọn hai cấp khối/lớp dạng combobox, không cho người dùng nhập mã lớp tự do. */
function educmindClassPicker(id, name, selectedClass = '', required = false) {
  const selected = educmindClassIsValid(selectedClass) ? selectedClass : '';
  return `<div class="educmind-class-picker" data-class-picker>
    <input id="${h(id)}" name="${h(name)}" class="educmind-class-picker-trigger" type="text" value="${h(selected)}" placeholder="Chọn khối và lớp" autocomplete="off" readonly role="combobox" aria-haspopup="menu" aria-expanded="false" aria-controls="${h(id)}-menu"${required ? ' required' : ''} data-class-picker-trigger>
    ${educmindClassPickerMenu(id)}
  </div>`;
}
function educmindClassPickerMenu(id) {
  const grades = educmindGradeValues().filter((grade) => educmindClassNamesForGrade(grade).length);
  return `<div id="${h(id)}-menu" class="educmind-class-picker-menu" hidden>
      <div class="educmind-class-picker-grades" role="menu" aria-label="Chọn khối">
        ${grades.map((grade) => `<button type="button" class="educmind-class-picker-grade" role="menuitem" data-class-picker-grade="${grade}" aria-haspopup="menu" aria-expanded="false" aria-controls="${h(id)}-grade-${grade}"><span aria-hidden="true">📁</span> Khối ${grade}<span class="educmind-class-picker-chevron" aria-hidden="true">›</span></button>`).join('')}
      </div>
      ${grades.map((grade) => `<div id="${h(id)}-grade-${grade}" class="educmind-class-picker-submenu" role="menu" aria-label="Lớp khối ${grade}" data-class-picker-submenu="${grade}" hidden>
        ${educmindClassNamesForGrade(grade).map((className) => `<button type="button" role="menuitem" data-class-picker-value="${className}" data-class-picker-grade="${grade}" aria-label="Chọn lớp ${className}">${className}</button>`).join('')}
      </div>`).join('')}
    </div>`;
}
function educmindClassPickerSetActive(picker, grade) {
  for (const button of picker.querySelectorAll('[data-class-picker-grade][aria-haspopup="menu"]')) {
    const active = button.dataset.classPickerGrade === String(grade);
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-expanded', String(active));
  }
  for (const submenu of picker.querySelectorAll('[data-class-picker-submenu]')) {
    submenu.hidden = submenu.dataset.classPickerSubmenu !== String(grade);
  }
}
function educmindClassPickerSetOpen(picker, open) {
  const trigger = picker.querySelector('[data-class-picker-trigger]');
  const menu = picker.querySelector('.educmind-class-picker-menu');
  if (!trigger || !menu) return;
  menu.hidden = !open;
  trigger.setAttribute('aria-expanded', String(open));
  if (!open) educmindClassPickerSetActive(picker, '');
}
/* Click ngoài đóng các menu khác; chọn khối chỉ đổi submenu, chọn lớp phát input/change rồi đóng menu. */
document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const trigger = event.target.closest('[data-class-picker-trigger]');
  const picker = event.target.closest('[data-class-picker]');
  if (trigger && picker) {
    const opening = picker.querySelector('.educmind-class-picker-menu')?.hidden;
    for (const other of document.querySelectorAll('[data-class-picker]')) {
      if (other !== picker) educmindClassPickerSetOpen(other, false);
    }
    educmindClassPickerSetOpen(picker, opening);
    return;
  }
  const gradeButton = event.target.closest('[data-class-picker-grade][aria-haspopup="menu"]');
  if (gradeButton && picker) {
    educmindClassPickerSetActive(picker, gradeButton.dataset.classPickerGrade);
    return;
  }
  const classButton = event.target.closest('[data-class-picker-value]');
  if (classButton && picker) {
    const input = picker.querySelector('[data-class-picker-trigger]');
    input.value = classButton.dataset.classPickerValue;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    educmindClassPickerSetOpen(picker, false);
    input.focus();
    return;
  }
  if (!picker) {
    for (const other of document.querySelectorAll('[data-class-picker]')) educmindClassPickerSetOpen(other, false);
  }
});
document.addEventListener('pointerover', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('[data-class-picker-grade][aria-haspopup="menu"]');
  const picker = button?.closest('[data-class-picker]');
  if (button && picker && !picker.querySelector('.educmind-class-picker-menu')?.hidden) {
    educmindClassPickerSetActive(picker, button.dataset.classPickerGrade);
  }
});
document.addEventListener('focusin', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest('[data-class-picker-grade][aria-haspopup="menu"]');
  const picker = button?.closest('[data-class-picker]');
  if (button && picker) educmindClassPickerSetActive(picker, button.dataset.classPickerGrade);
});
document.addEventListener('focusout', (event) => {
  if (!(event.target instanceof Element)) return;
  const picker = event.target.closest('[data-class-picker]');
  if (picker) setTimeout(() => {
    if (!picker.contains(document.activeElement)) educmindClassPickerSetOpen(picker, false);
  }, 0);
});
document.addEventListener('keydown', (event) => {
  if (!(event.target instanceof Element)) return;
  const picker = event.target.closest('[data-class-picker]');
  if (!picker) return;
  const trigger = picker.querySelector('[data-class-picker-trigger]');
  const menu = picker.querySelector('.educmind-class-picker-menu');
  if (event.key === 'Escape' && menu && !menu.hidden) {
    event.preventDefault();
    educmindClassPickerSetOpen(picker, false);
    trigger?.focus();
    return;
  }
  if (event.target.matches('[data-class-picker-trigger]') && ['Enter', ' ', 'ArrowDown'].includes(event.key)) {
    event.preventDefault();
    educmindClassPickerSetOpen(picker, true);
    picker.querySelector('[data-class-picker-grade]')?.focus();
    return;
  }
  if (event.target.matches('[data-class-picker-grade][aria-haspopup="menu"]') && ['ArrowRight', 'Enter', ' '].includes(event.key)) {
    event.preventDefault();
    educmindClassPickerSetActive(picker, event.target.dataset.classPickerGrade);
    picker.querySelector(`[data-class-picker-submenu="${event.target.dataset.classPickerGrade}"] [data-class-picker-value]`)?.focus();
    return;
  }
  if (event.target.matches('[data-class-picker-grade][aria-haspopup="menu"]') && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
    event.preventDefault();
    const buttons = [...picker.querySelectorAll('.educmind-class-picker-grade')];
    const index = buttons.indexOf(event.target);
    buttons[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
    return;
  }
  if (event.target.matches('[data-class-picker-value]') && event.key === 'ArrowLeft') {
    event.preventDefault();
    picker.querySelector(`[data-class-picker-grade="${event.target.dataset.classPickerGrade}"][aria-haspopup="menu"]`)?.focus();
    return;
  }
  if (event.target.matches('[data-class-picker-value]') && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
    event.preventDefault();
    const buttons = [...event.target.closest('.educmind-class-picker-submenu').querySelectorAll('[data-class-picker-value]')];
    const index = buttons.indexOf(event.target);
    buttons[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
  }
});
/* Hiển thị phần trăm và phân mức nắm vững: need < need_threshold <= prog < good_threshold <= good. */
const pct = (value) => Math.round((value || 0) * 100);
const masteryTierThresholds = () => ({
  need: Number(DB.course?.mastery_need_threshold ?? 0.4),
  good: Number(DB.course?.mastery_good_threshold ?? 0.7),
});
const tier = (value) => {
  const thresholds = masteryTierThresholds();
  return value < thresholds.need ? 'need' : value < thresholds.good ? 'prog' : 'good';
};
const TIER = {
  need: { label: 'Cần ôn', icon: 'alert' },
  prog: { label: 'Đang tiến bộ', icon: 'trend' },
  good: { label: 'Vững', icon: 'check' },
};
const tierPill = (value) => {
  const level = tier(value);
  return `<span class="pill ${level}">${ic(TIER[level].icon, 14)}${TIER[level].label}</span>`;
};
const bar = (value, cls, label) => `<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct(value)}" aria-label="${label}"><span class="${cls || ''}" style="width:${pct(value)}%"></span></div>`;
const metric = (icon, label, value, hint) => `<div class="card metric"><span class="mi">${ic(icon, 20)}</span><div><div class="label">${label}</div><strong>${value}</strong><div class="hint">${hint}</div></div></div>`;

const DbAssignmentSfx = (() => {
  /* SFX tổng hợp bằng Web Audio: giữ một AudioContext/master gain và đặt từng nốt theo timeline của hiệu ứng. */
  let context = null, masterGain = null, suspenseTimer = null;
  function getContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    try {
      if (!context) {
        context = new AudioContextClass();
        masterGain = context.createGain();
        masterGain.gain.value = 0.9;
        masterGain.connect(context.destination);
      }
      if (context.state === 'suspended') {
        context.resume().catch((error) => console.warn('Không thể khởi động hiệu ứng âm thanh:', error));
      }
      return context;
    } catch (error) {
      console.warn('Trình duyệt không hỗ trợ hiệu ứng âm thanh:', error);
      return null;
    }
  }
  function voice(frequency, { duration = 0.16, volume = 0.12, delay = 0, type = 'sine', slideTo = 0, attack = 0.012, filterFreq = 0 } = {}) {
    const ctx = getContext();
    if (!ctx || !masterGain) return;
    const start = ctx.currentTime + delay;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (slideTo > 0) oscillator.frequency.exponentialRampToValueAtTime(slideTo, start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    if (filterFreq > 0) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(filterFreq, start);
      oscillator.connect(filter);
      filter.connect(gain);
    } else oscillator.connect(gain);
    gain.connect(masterGain);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.03);
  }
  function drumHit(delay = 0, volume = 0.16, pitch = 92) {
    voice(pitch, { duration: 0.18, volume, delay, slideTo: 38, attack: 0.005 });
    voice(pitch * 1.5, { duration: 0.07, volume: volume * 0.35, delay, type: 'triangle', slideTo: 55, attack: 0.004 });
  }
  function stop() {
    if (suspenseTimer) clearInterval(suspenseTimer);
    suspenseTimer = null;
  }
  function play(kind) {
    if (!getContext()) return;
    stop();
    if (kind === 'intro' || kind === 'lights_down') {
      drumHit(0, 0.2, 105);
      [261.63, 311.13, 392, 523.25, 622.25, 783.99].forEach((frequency, index) => {
        voice(frequency, { duration: 0.22, volume: 0.1, delay: index * 0.065, type: 'triangle', filterFreq: 1800 });
      });
      voice(130.81, { duration: 0.9, volume: 0.12, delay: 0.08, type: 'sawtooth', filterFreq: 340, attack: 0.04 });
    } else if (kind === 'select') {
      voice(587.33, { duration: 0.075, volume: 0.1, type: 'triangle', filterFreq: 1600, attack: 0.006 });
      voice(880, { duration: 0.09, volume: 0.075, delay: 0.035 });
    } else if (kind === 'lock') {
      drumHit(0, 0.2, 110);
      voice(196, { duration: 0.65, volume: 0.12, type: 'sawtooth', filterFreq: 620, attack: 0.01 });
      voice(392, { duration: 0.48, volume: 0.1, delay: 0.02, type: 'triangle', filterFreq: 1200 });
      voice(587.33, { duration: 0.55, volume: 0.08, delay: 0.06 });
      let beat = 0;
      suspenseTimer = setInterval(() => {
        if (beat >= 4) { stop(); return; }
        drumHit(0, 0.13, 86 + beat * 6);
        drumHit(0.13, 0.09, 72 + beat * 4);
        voice(293.66 + beat * 22, { duration: 0.16, volume: 0.07, delay: 0.04 });
        beat++;
      }, 270);
    } else if (kind === 'right') {
      drumHit(0, 0.17, 100);
      [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
        voice(frequency, { duration: 0.24 + index * 0.08, volume: 0.13, delay: index * 0.085, type: 'triangle', filterFreq: 2400 });
      });
      voice(261.63, { duration: 0.6, volume: 0.1, delay: 0.24, type: 'triangle', filterFreq: 700 });
    } else if (kind === 'milestone') {
      drumHit(0, 0.2, 110);
      drumHit(0.18, 0.18, 120);
      [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98].forEach((frequency, index) => {
        voice(frequency, { duration: 0.32 + (index === 5 ? 0.35 : 0), volume: 0.14, delay: index * 0.08, type: 'triangle', filterFreq: 3000 });
      });
      voice(261.63, { duration: 0.85, volume: 0.12, delay: 0.25, type: 'sawtooth', filterFreq: 520 });
    } else if (kind === 'wrong') {
      drumHit(0, 0.16, 82);
      voice(311.13, { duration: 0.26, volume: 0.12, type: 'sawtooth', slideTo: 277.18, filterFreq: 760 });
      voice(233.08, { duration: 0.44, volume: 0.12, delay: 0.2, type: 'sawtooth', slideTo: 174.61, filterFreq: 580 });
      voice(116.54, { duration: 0.52, volume: 0.1, delay: 0.2, type: 'triangle', filterFreq: 320 });
    } else if (kind === 'next') {
      voice(392, { duration: 0.1, volume: 0.09 });
      voice(523.25, { duration: 0.14, volume: 0.1, delay: 0.07, type: 'triangle', filterFreq: 1800 });
      voice(659.25, { duration: 0.18, volume: 0.09, delay: 0.14 });
    } else if (kind === 'manual') {
      voice(440, { duration: 0.12, volume: 0.1, type: 'triangle', filterFreq: 1600 });
      voice(587.33, { duration: 0.22, volume: 0.1, delay: 0.1 });
    }
  }
  return { play, stop };
})();

const DbAssignmentMusic = (() => {
  /* Nhạc nền game dùng preference theo tài khoản; âm thanh tùy chỉnh được tải qua DB và phát qua thẻ <audio>. */
  const tracks = {
    music01: 'assets/sounds/music01.mp3',
    music02: 'assets/sounds/music02.mp3',
  };
  let selectedTrack = 'music01';
  let selectedScope = '';
  let player = null;
  let customBlob = null;
  let customBlobScope = '';
  let customBlobLoad = null;
  let customBlobLoadScope = '';
  let customSoundRevision = 0;
  let customUrl = '';
  let playing = false;
  let gameActive = false;
  let playbackRequest = 0;
  let volumeFadeTimer = null;
  const activeMedia = new Set();
  const youtubePlayers = new WeakMap();
  let youtubeApiLoading = false;
  let soundDbPromise = null;
  function preferenceScope() {
    return typeof DB !== 'undefined' && DB.me && DB.me.id ? String(DB.me.id) : 'default';
  }
  function preferenceKey(key, scope = preferenceScope()) {
    return `${key}:${scope}`;
  }
  function loadSelectedTrack() {
    const scope = preferenceScope();
    selectedScope = scope;
    const savedTrack = window.EducMindUserPreferences?.get('assignment_track', 'music01');
    selectedTrack = ['none','music01','music02','custom'].includes(savedTrack) ? savedTrack : 'music01';
  }
  function openSoundDb() {
    if (!window.indexedDB) return Promise.reject(new Error('Trình duyệt không hỗ trợ lưu tệp âm thanh.'));
    if (!soundDbPromise) {
      soundDbPromise = new Promise((resolve, reject) => {
        const request = window.indexedDB.open('educmind-audio-preferences', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('sounds');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('Không mở được kho lưu âm thanh.'));
        request.onblocked = () => reject(new Error('Kho lưu âm thanh đang được sử dụng ở thẻ khác.'));
      });
    }
    return soundDbPromise;
  }
  async function loadCustomSound() {
    const scope = preferenceScope();
    if (customBlob && customBlobScope === scope) return customBlob;
    if (customBlobLoad && customBlobLoadScope === scope) return customBlobLoad;
    if (!window.EducMindUserPreferences?.get('assignment_custom_sound_path', '')) {
      throw new Error('Không tìm thấy tệp âm thanh đã tải lên. Hãy tải lại tệp.');
    }
    const revision = customSoundRevision;
    customBlobLoadScope = scope;
    customBlobLoad = (async () => {
      const blob = await dbCall(EducMindDB.accountPreferenceSoundDownload());
      if (revision !== customSoundRevision) throw new Error('Âm thanh tùy chỉnh đã thay đổi. Hãy chọn lại.');
      if (!blob) throw new Error('Không tìm thấy tệp âm thanh đã tải lên. Hãy tải lại tệp.');
      customBlob = blob;
      customBlobScope = scope;
      return blob;
    })();
    try {
      return await customBlobLoad;
    } finally {
      if (customBlobLoadScope === scope) {
        customBlobLoad = null;
        customBlobLoadScope = '';
      }
    }
  }
  function getPlayer() {
    if (!player) {
      player = new Audio();
      player.loop = true;
      player.preload = 'auto';
      player.volume = activeMedia.size ? 0.06 : 0.35;
    }
    return player;
  }
  function syncMusicVolume() {
    if (!player) return;
    if (volumeFadeTimer) clearInterval(volumeFadeTimer);
    const start = player.volume;
    const target = activeMedia.size ? 0.06 : 0.35;
    const steps = 10;
    let step = 0;
    if (Math.abs(start - target) < 0.005) {
      player.volume = target;
      volumeFadeTimer = null;
      return;
    }
    volumeFadeTimer = setInterval(() => {
      step++;
      if (player) player.volume = start + (target - start) * (step / steps);
      if (step >= steps) {
        clearInterval(volumeFadeTimer);
        volumeFadeTimer = null;
      }
    }, 25);
  }
  function isAudibleMedia(media) {
    return media && (media.tagName === 'AUDIO' || media.tagName === 'VIDEO')
      && !media.paused && !media.ended && !media.muted && media.volume > 0;
  }
  function mediaStarted(event) {
    const media = event.target;
    if (media === player || !isAudibleMedia(media)) return;
    activeMedia.add(media);
    syncMusicVolume();
  }
  function mediaStopped(event) {
    if (activeMedia.delete(event.target)) syncMusicVolume();
  }
  function registerYoutubePlayers() {
    if (!window.YT || !window.YT.Player) return;
    document.querySelectorAll('iframe[src*="enablejsapi=1"]').forEach((frame) => {
      if (youtubePlayers.has(frame)) return;
      try {
        const youtubePlayer = new window.YT.Player(frame, {
          events: {
            onStateChange(event) {
              const isPlaying = event.data === 1;
              if (isPlaying) activeMedia.add(frame);
              else activeMedia.delete(frame);
              syncMusicVolume();
            },
          },
        });
        youtubePlayers.set(frame, youtubePlayer);
      } catch (error) {
        console.warn('Không thể theo dõi trạng thái phát video YouTube:', error);
      }
    });
  }
  function ensureYoutubeApi() {
    if (!document.querySelector('iframe[src*="enablejsapi=1"]')) return;
    if (window.YT && window.YT.Player) {
      registerYoutubePlayers();
      return;
    }
    if (youtubeApiLoading) return;
    youtubeApiLoading = true;
    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      youtubeApiLoading = false;
      if (typeof previousReady === 'function') previousReady();
      registerYoutubePlayers();
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      youtubeApiLoading = false;
      console.warn('Không tải được YouTube IFrame API để điều chỉnh nhạc nền.');
    };
    document.head.appendChild(script);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('play', mediaStarted, true);
    document.addEventListener('pause', mediaStopped, true);
    document.addEventListener('ended', mediaStopped, true);
    document.addEventListener('emptied', mediaStopped, true);
    document.addEventListener('volumechange', (event) => {
      const media = event.target;
      if (!media || (media.tagName !== 'AUDIO' && media.tagName !== 'VIDEO')) return;
      if (isAudibleMedia(media)) activeMedia.add(media);
      else activeMedia.delete(media);
      syncMusicVolume();
    }, true);
    if (window.MutationObserver) {
      const observer = new window.MutationObserver(() => {
        let changed = false;
        activeMedia.forEach((media) => {
          if (!media.isConnected || media.paused || media.ended || media.muted || media.volume === 0) {
            activeMedia.delete(media);
            changed = true;
          }
        });
        if (changed) syncMusicVolume();
        ensureYoutubeApi();
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
    ensureYoutubeApi();
  }
  async function saveSelectedTrack(track) {
    loadSelectedTrack();
    await window.EducMindUserPreferences.set({assignment_track:track});
    selectedTrack = track;
  }
  /* stopMusicPlayback() tăng playbackRequest để callback phát nhạc cũ không chồng lên lần khởi động mới. */
  function stopMusicPlayback() {
    playing = false;
    playbackRequest++;
    if (volumeFadeTimer) clearInterval(volumeFadeTimer);
    volumeFadeTimer = null;
    if (player) {
      player.pause();
      player.removeAttribute('src');
      player.load();
    }
    if (customUrl) URL.revokeObjectURL(customUrl);
    customUrl = '';
  }
  function stopAssignmentMusic() {
    gameActive = false;
    stopMusicPlayback();
    DbAssignmentSfx.stop();
  }
  async function startAssignmentMusic() {
    stopMusicPlayback();
    loadSelectedTrack();
    gameActive = true;
    if (selectedTrack === 'none') return;
    playing = true;
    const requestId = ++playbackRequest;
    const audio = getPlayer();
    const track = selectedTrack;
    let src = '';
    try {
      src = tracks[track] || URL.createObjectURL(await loadCustomSound());
      if (requestId !== playbackRequest || !playing) {
        if (!tracks[track]) URL.revokeObjectURL(src);
        return;
      }
      if (!tracks[track]) customUrl = src;
      audio.src = src;
      syncMusicVolume();
      await audio.play();
    } catch (error) {
      if (requestId === playbackRequest) {
        playing = false;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        if (customUrl) URL.revokeObjectURL(customUrl);
        customUrl = '';
        console.warn('Không thể phát âm thanh trò chơi:', error);
        toast('Không phát được âm thanh. Hãy kiểm tra tệp hoặc thử chọn âm thanh khác.');
      }
    }
  }
  async function selectAssignmentSound(track) {
    loadSelectedTrack();
    if (track !== 'none' && track !== 'music01' && track !== 'music02' && track !== 'custom') {
      throw new Error('Âm thanh được chọn không hợp lệ.');
    }
    if (track === 'custom') await loadCustomSound();
    await saveSelectedTrack(track);
    if (gameActive) await startAssignmentMusic();
  }
  async function saveCustomAssignmentSound(file) {
    if (!file || (file.type && !file.type.startsWith('audio/'))) {
      throw new Error('Chọn một tệp âm thanh hợp lệ.');
    }
    if (file.size > 15 * 1024 * 1024) throw new Error('Tệp âm thanh cần nhỏ hơn 15 MB.');
    const scope = preferenceScope();
    customSoundRevision++;
    customBlobLoad = null;
    customBlobLoadScope = '';
    await dbCall(EducMindDB.accountPreferenceSoundUpload(file));
    await window.EducMindUserPreferences.set({
      assignment_custom_sound_path:`${scope}/assignment-custom-sound`,
      assignment_custom_sound_name:file.name,
    });
    customBlob = file;
    customBlobScope = scope;
    await saveSelectedTrack('custom');
  }
  async function removeCustomAssignmentSound() {
    loadSelectedTrack();
    const path = window.EducMindUserPreferences.get('assignment_custom_sound_path', '');
    customSoundRevision++;
    customBlob = null;
    customBlobScope = '';
    customBlobLoad = null;
    customBlobLoadScope = '';
    const wasSelected = selectedTrack === 'custom';
    if (customUrl) stopMusicPlayback();
    await window.EducMindUserPreferences.set({
      assignment_custom_sound_path:'',
      assignment_custom_sound_name:'',
      ...(wasSelected ? {assignment_track:'music01'} : {}),
    });
    if (wasSelected) selectedTrack = 'music01';
    if (path) {
      const {error} = await EducMindDB.accountPreferenceSoundRemove();
      if (error) throw new Error(error.message || 'Không thể xóa âm thanh trên máy chủ.');
    }

    if (wasSelected && gameActive) await startAssignmentMusic();
  }
  async function migrateLegacyCustomAssignmentSound(userId, preferences) {
    if (!window.indexedDB) {
      if (preferences.assignment_custom_sound_name && !preferences.assignment_custom_sound_path) {
        throw new Error('Không thể chuyển âm thanh cũ sang tài khoản vì trình duyệt không hỗ trợ IndexedDB.');
      }
      return preferences;
    }
    const db = await openSoundDb();
    const key = preferenceKey('assignment-custom', userId);
    const legacy = await new Promise((resolve, reject) => {
      const request = db.transaction('sounds', 'readonly').objectStore('sounds').get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('Không thể đọc âm thanh cũ.'));
    });
    if (!legacy?.blob) return preferences;
    if (preferences.assignment_custom_sound_path) {
      await deleteLegacySound(db, key);
      return preferences;
    }
    if (legacy.blob.size > 15 * 1024 * 1024) {
      throw new Error('Âm thanh cũ vượt quá giới hạn 15 MB; hãy tải lại tệp nhỏ hơn.');
    }
    await dbCall(EducMindDB.accountPreferenceSoundUpload(legacy.blob));
    const saved = await dbCall(EducMindDB.accountPreferencesSet({
      assignment_custom_sound_path:`${userId}/assignment-custom-sound`,
      assignment_custom_sound_name:String(legacy.name || '').slice(0,255),
    }));
    await deleteLegacySound(db, key);
    return saved;
  }
  function deleteLegacySound(db, key) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('sounds', 'readwrite');
      transaction.objectStore('sounds').delete(key);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error('Không thể xóa âm thanh cũ khỏi thiết bị.'));
      transaction.onabort = () => reject(transaction.error || new Error('Không thể xóa âm thanh cũ khỏi thiết bị.'));
    });
  }
  function resetPreferences() {
    stopAssignmentMusic();
    customSoundRevision++;
    selectedScope = '';
    selectedTrack = 'music01';
    customBlob = null;
    customBlobScope = '';
    customBlobLoad = null;
    customBlobLoadScope = '';
  }
  return {
    get assignmentTrack() {
      loadSelectedTrack();
      if (selectedTrack === 'custom') loadCustomSound().catch((error) => console.warn('Không tải được âm thanh đã lưu:', error));
      return selectedTrack;
    },
    get customAssignmentSoundName() {
      loadSelectedTrack();
      return window.EducMindUserPreferences?.get('assignment_custom_sound_name', '') || '';
    },
    get assignmentGameActive() { return gameActive; },
    selectAssignmentSound,
    saveCustomAssignmentSound,
    removeCustomAssignmentSound,
    migrateLegacyCustomAssignmentSound,
    resetPreferences,
    startAssignmentMusic,
    stopAssignmentMusic,
  };
})();

try {
  localStorage.removeItem('educmind.last-role-badge.v1');
} catch (error) {
  console.warn('Không xóa được vai trò đã lưu trước đây trên thiết bị:', error);
}

function brandRoleBadgeHtml(roleBadge = '', extraClass = '') {
  const role = roleBadge === 'GV' ? 'teacher' : roleBadge === 'HS' ? 'student' : roleBadge === 'QT' ? 'admin' : '';
  const roleLabel = roleBadge === 'GV' ? 'Giáo viên' : roleBadge === 'HS' ? 'Học sinh' : roleBadge === 'QT' ? 'Quản trị viên' : '';
  if (!role) return '';
  const online = !!(logged && sess?.backend);
  const classes = ['logo-role-badge', extraClass, `logo-${role}`, online ? 'is-online' : ''].filter(Boolean).join(' ');
  const statusLabel = online ? '; Trực tuyến' : '';
  return `<span class="${classes}" aria-label="Vai trò: ${roleLabel}${statusLabel}" title="${roleLabel}${online ? ' · Trực tuyến' : ''}">${roleBadge}</span>`;
}

function brandLogoHtml(roleBadge = '', badgeClass = '') {
  const role = roleBadge === 'GV' ? 'teacher' : roleBadge === 'HS' ? 'student' : '';
  const badge = brandRoleBadgeHtml(roleBadge, badgeClass);
  return `<div class="logo${role ? ` logo-${role}` : ''}" aria-label="EducMind"><span class="logo-mark" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8.5 15.8c5.5-2.1 10.7-1.1 15.5 2.8 4.8-3.9 10-4.9 15.5-2.8v17.1c-5.5-2.1-10.7-1.1-15.5 2.8-4.8-3.9-10-4.9-15.5-2.8V15.8Z" fill="rgba(255,255,255,.16)" stroke="white" stroke-width="2.2" stroke-linejoin="round"/><path d="M24 18.6v17" stroke="white" stroke-width="2" stroke-linecap="round"/><path d="M13.8 22c2.9-.5 5.3.1 7.5 1.5M13.8 27.2c2.9-.5 5.3.1 7.5 1.5M34.2 22c-2.9-.5-5.3.1-7.5 1.5M34.2 27.2c-2.9-.5-5.3.1-7.5 1.5" stroke="white" stroke-width="1.7" stroke-linecap="round"/><path d="M34.6 7.6v5.8M31.7 10.5h5.8M40.5 15.2v3.6m-1.8-1.8h3.6" stroke="white" stroke-width="1.8" stroke-linecap="round"/></svg></span><span class="logo-word"><strong>Educ</strong><i>Mind</i></span>${badge}</div>`;
}
