/* EducMind · js/db/18-buddy.js
   Cầu nối EducMind Buddy: quản lý tùy chọn theo tài khoản, danh xưng, quyền truy cập,
   hội thoại và giao diện nổi. data-enabled chỉ phản ánh tùy chọn; quyền truy cập vẫn do Buddy xác thực. */
(() => {
  const host = document.getElementById('buddy-host');
  if (!host) return;
  const defaultEnabled = host.dataset.defaultEnabled === 'true';
  const preferenceKey = userId => `educmind.buddy.enabled.${userId}`;
  let enabledPreference = false, enabledPreferenceUserId = null, enabledPreferenceLoaded = false;
  let enabledPreferenceLoading = null, preferenceRequest = 0;
  let widget, key, checking, permission, expiry, denied, placement, view;
  let runtimePolicyTimer = null, runtimePolicyChecking = null;
  const idle = () => Date.now() - sess.t > SESS_IDLE * 60000;
  function activeUserId() {
    return dbActive() && (dbIsTeacher() || dbIsStudent() || dbIsAdmin()) ? DB.me.id : null;
  }
  function getEnabled() {
    const userId = activeUserId();
    if (!userId) return defaultEnabled;
    return enabledPreferenceLoaded && enabledPreferenceUserId === userId && enabledPreference;
  }
  function isEnabledReady() {
    const userId = activeUserId();
    return !!userId && enabledPreferenceLoaded && enabledPreferenceUserId === userId;
  }
  function ensureEnabledPreference() {
    const userId = activeUserId();
    if (!userId) return false;
    if (enabledPreferenceUserId !== userId) {
      enabledPreferenceUserId = userId;
      enabledPreference = false;
      enabledPreferenceLoaded = false;
      enabledPreferenceLoading = null;
      preferenceRequest += 1;
    }
    if (enabledPreferenceLoaded) return true;
    if (enabledPreferenceLoading) return false;

    // request là mã thế hệ: khi đổi tài khoản, phản hồi cũ không được ghi vào trạng thái mới.
    const request = ++preferenceRequest;
    enabledPreferenceLoading = (async () => {
      try {
        let preference = await dbCall(EducMindDB.buddyPreferenceGet());
        if (!preference || typeof preference.enabled !== 'boolean' || typeof preference.configured !== 'boolean') {
          throw new Error('Dữ liệu cài đặt Buddy không đúng định dạng.');
        }
        if (!preference.configured) {
          // Chỉ chuyển thiết lập localStorage cũ khi máy chủ báo chưa cấu hình;
          // sau khi đồng bộ, bỏ khóa cũ để tài khoản là nguồn dữ liệu duy nhất.
          let legacyPreference = null;
          try {
            const saved = localStorage.getItem(preferenceKey(userId));
            if (saved === 'true' || saved === 'false') legacyPreference = saved === 'true';
          } catch (error) {
            console.warn('Không đọc được cài đặt Buddy cũ trên trình duyệt:', error);
          }
          if (legacyPreference !== null) {
            const saved = await dbCall(EducMindDB.buddyPreferenceSet(legacyPreference));
            if (!saved || saved.enabled !== legacyPreference) throw new Error('Không thể chuyển cài đặt Buddy cũ sang tài khoản.');
            preference = {enabled:legacyPreference,configured:true};
          }
        }
        try { localStorage.removeItem(preferenceKey(userId)); }
        catch (error) { console.warn('Không thể xóa cài đặt Buddy cũ khỏi trình duyệt:', error); }
        if (request !== preferenceRequest || activeUserId() !== userId) return;
        enabledPreference = preference.enabled;
        enabledPreferenceLoaded = true;
        host.dataset.enabled = String(enabledPreference);
        render();
      } catch (error) {
        if (request !== preferenceRequest || activeUserId() !== userId) return;
        console.error('Không tải được cài đặt EducMind Buddy:', error);
        toast('Không tải được cài đặt Buddy từ tài khoản. Hãy thử tải lại trang.');
      } finally {
        if (request === preferenceRequest) enabledPreferenceLoading = null;
      }
    })();
    return false;
  }
  function getHonorific() {
    const userId = dbActive() && (dbIsTeacher() || dbIsStudent() || dbIsAdmin()) ? DB.me.id : null;
    if (!userId) return '';
    const saved = String(window.EducMindUserPreferences.get('honorific', '') || '').trim().slice(0,40);
    if (dbIsAdmin() && (!saved || saved === 'Em')) return 'Quản trị viên';
    if (saved) return saved;
    if (dbIsAdmin()) return 'Quản trị viên';
    return dbIsTeacher() ? 'Thầy/cô' : dbIsStudent() ? 'Em' : 'Quản trị viên';
  }
  function hasConfiguredHonorific() {
    const userId = dbActive() && (dbIsTeacher() || dbIsStudent() || dbIsAdmin()) ? DB.me.id : null;
    if (!userId) return false;
    const saved = String(window.EducMindUserPreferences.get('honorific', '') || '').trim();
    return !!saved && !(dbIsAdmin() && ['Em', 'Quản trị viên'].includes(saved));
  }
  function hasDefaultHonorific() {
    const userId = dbActive() && (dbIsTeacher() || dbIsStudent() || dbIsAdmin()) ? DB.me.id : null;
    if (!userId || dbIsAdmin()) return false;
    const saved = String(window.EducMindUserPreferences.get('honorific', '') || '').trim();
    if (!window.EducMindUserPreferences.has('honorific')) return true;
    const choice = String(window.EducMindUserPreferences.get('honorific_choice', '') || '').trim();
    const defaults = dbIsTeacher() ? ['Thầy','Cô'] : ['Em'];
    return choice ? defaults.includes(choice) && choice === saved : defaults.includes(saved);
  }
  function applyEnabledPreference() {
    const enabled = String(getEnabled());
    if (host.dataset.enabled !== enabled) host.dataset.enabled = enabled;
  }
  async function setEnabled(enabled, {quiet = false} = {}) {
    const userId = activeUserId();
    if (!userId) return false;
    if (!ensureEnabledPreference() && enabledPreferenceLoading) await enabledPreferenceLoading;
    if (!isEnabledReady() || activeUserId() !== userId) {
      if (!quiet) toast('Không thể tải cài đặt Buddy. Hãy thử lại sau.');
      return false;
    }
    if (enabled) {
      try {
        // Kiểm tra chính sách máy chủ trước khi lưu trạng thái bật; toggle giao diện
        // không cấp quyền Buddy và không thay thế grant gắn với ngữ cảnh hiện tại.
        const requestId = crypto.randomUUID();
        const grant = await EducMindDB.buddyChat('access',{
          version:1,
          requestId,
          context:snapshot()?.context || null,
        });
        if (!grant || grant.version !== 1 || grant.requestId !== requestId || typeof grant.enabled !== 'boolean') {
          throw new Error('Dữ liệu quyền Buddy không đúng định dạng.');
        }
        if (!grant.enabled) {
          if (!quiet) toast('Buddy hiện đang bị tắt theo chính sách hệ thống. Vui lòng liên hệ quản trị viên.');
          return false;
        }
      } catch (error) {
        if (['ACCESS_DENIED','BUDDY_DISABLED'].includes(error?.code || error?.message)) {
          if (!quiet) toast('Buddy hiện đang bị tắt theo chính sách hệ thống. Vui lòng liên hệ quản trị viên.');
          return false;
        }
        console.error('Không kiểm tra được chính sách Buddy trước khi bật:', error);
        if (!quiet) toast('Không thể kiểm tra chính sách Buddy. Hãy thử lại sau.');
        return false;
      }
    }
    try {
      const saved = await dbCall(EducMindDB.buddyPreferenceSet(!!enabled));
      if (!saved || saved.enabled !== !!enabled) throw new Error('Không thể xác nhận đã lưu cài đặt Buddy.');
      enabledPreference = !!enabled;
      host.dataset.enabled = String(enabledPreference);
      sync();
      render();
      if (!quiet) toast(enabled ? 'Đã bật EducMind Buddy cho tài khoản này.' : 'Đã tắt EducMind Buddy cho tài khoản này.');
      return true;
    } catch (error) {
      console.error('Không lưu được cài đặt EducMind Buddy:', error);
      if (!quiet) toast('Không lưu được cài đặt Buddy vào tài khoản. Hãy thử lại sau.');
      return false;
    }
  }
  const assignmentAttemptOpen = () => {
    const flow = typeof DB_ASSIGNMENT_FLOW !== 'undefined' ? DB_ASSIGNMENT_FLOW : null;
    return !!flow && flow.studentId === DB.me?.id && !flow.submitted && !flow.editingSubmission
      && (flow.started || (DB.page === 'assignments' && flow.assignmentId === DB.arg?.id));
  };
  function accountProfile() {
    const teacher = dbIsTeacher(), admin = dbIsAdmin(), selectedAvatar = avatarPhotoData();
    const avatarUrl = selectedAvatar || (admin ? 'assets/pictures/educmind-avatar-admin.png'
      : teacher ? 'assets/pictures/educmind-avatar-co-giao.png' : 'assets/pictures/educmind-avatar-hoc-sinh-nam.png');
    return {
      display:dbName(DB.me),
      avatarUrl,
      honorific:getHonorific(),
      honorificConfigured:hasConfiguredHonorific(),
      honorificIsDefault:hasDefaultHonorific(),
      student:dbIsStudent(),
      admin,
    };
  }
  const allowed = () => host.dataset.enabled === 'true' && dbActive() && sess.userId === DB.me.id
    && (dbIsTeacher() || dbIsStudent() || dbIsAdmin()) && !backendRecovery && !firstLoginSetupWelcome && !firstLoginSetupRequired()
    && !dbIsAccountLocked() && !dbIsClassLockedSession() && !idle() && !assignmentAttemptOpen();
  const scopeKey = () => [DB.me.id,DB.me.role,DB.classId,DB.course?.id].join(':');

  function snapshot() {
    if (!allowed()) return null;
    const teacher = dbIsTeacher(), classroom = dbClass(), course = DB.course, profile = accountProfile();
    if (dbIsAdmin()) return {
      user:DB.me.id,teacher:false,...profile,dark:THEME === 'dark',blocked:!!DB.dialog,
      context:{page:DB.page,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone},
      classLabel:'Quản trị hệ thống',
    };
    if (DB.classId && (!classroom || (teacher && classroom.owner_teacher_id !== DB.me.id))) return null;
    const base = {user:DB.me.id,teacher,...profile,dark:THEME === 'dark',blocked:!!DB.dialog};
    if (!classroom || !course || dbTeacherSetupRequired()) return {...base,context:null};
    if (course.class_id !== classroom.id) return null;
    // Chỉ gửi ngữ cảnh tối thiểu của trang; dữ liệu bài học/bài nộp không được đưa vào snapshot.
    const page = DB.page, data = DB.data, arg = DB.arg || {};
    const context = {classId:classroom.id,courseId:course.id,page,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone};
    let objectLabel = '', locked = false;
    if (page === 'assignments' && arg.id) {
      const assignment = data?.assignments?.find(a => a.id === arg.id);
      if (assignment) {
        context.assignmentId = assignment.id;
        objectLabel = assignment.title;
      }
    } else if (['lessons','content'].includes(page)) {
      const lesson = data?.lessons?.find(l => l.id === arg.lessonId);
      if (lesson) {
        context.lessonId = lesson.id;
        context.topicId = lesson.topic_id;
        objectLabel = lesson.title;
        locked = !teacher && !!data.seq && !data.lessonUnlockStates?.[lesson.id]?.unlocked;
      } else if (data?.topics?.some(t => t.id === arg.topicId)) context.topicId = arg.topicId;
    } else if (teacher && page === 'report' && DB_REPORT_STU) {
      if (data && !data.members?.some(m => m.student_id === DB_REPORT_STU)) return null;
      context.studentId = DB_REPORT_STU;
      objectLabel = data?.profiles?.[DB_REPORT_STU]?.full_name || '';
    }
    return {...base,context,locked,objectLabel,classLabel:`${course.title} · Lớp ${classroom.name}`};
  }
  // Không đặt nút nổi lên điều khiển của trang. Chỉ đo khi đang thu nhỏ,
  // sau khi trang đã vẽ hoặc cuộn xong. Không thăm dò định kỳ.
  function placeLauncher() {
    clearTimeout(placement);
    if (view !== 'hidden' || host.hidden || host.inert) return;
    placement = setTimeout(() => {
      const b = host.shadowRoot?.getElementById('launcher');
      if (!b || b.hidden || !b.offsetWidth || host.inert) return;
      const {offsetLeft:x,offsetTop:y,offsetWidth:size} = b;
      const boxes = [...app.querySelectorAll('button, a[href], input, select, textarea, summary, [role=button]')]
        .map(el => el.getBoundingClientRect()).filter(r => r.width && r.height && r.top < y + size + 8 && r.bottom > y - 4*size);
      const free = ([left,top]) => left >= 8 && top >= 20 && !boxes.some(r => r.left < left + size + 8 &&
        r.right > left - 8 && r.top < top + size + 8 && r.bottom > top - 20);
      const step = size + 28;
      const [left,top] = [[x,y],[x,y-step],[x-step,y],[x-step*1.7,y],[x,y-step*2],[x-step,y-step],[x,y-step*3]].find(free) || [x,y];
      b.style.translate = `${left-x}px ${top-y}px`;
    },70);
  }
  function setView(mode) {
    view = mode;
    placeLauncher();
  }
  function reset(preserveBuddySession = false) {
    clearTimeout(expiry);
    setView(null);
    checking?.abort();
    widget?.destroy(preserveBuddySession);
    host.hidden = true;
    view = null;
    key = checking = permission = widget = denied = null;
  }
  function armExpiry() {
    clearTimeout(expiry);
    if (!sess) return;
    expiry = setTimeout(() => {
      if (!sess || idle()) reset();
      else armExpiry(); // Chỉ xét thời gian, không gửi yêu cầu nền, không gia hạn phiên.
    },Math.max(1,SESS_IDLE * 60000 - (Date.now() - sess.t) + 1));
  }
  const bridge = {
    read() {
      const s = snapshot();
      if (!s || !permission || scopeKey() !== key) return null;
      return {...s,intentAI:permission.intentAI,explainAI:permission.explainAI};
    },
    touch() {
      if (!allowed() || DB.dialog) return false;
      sess.t = Date.now(); // Chỉ khi chủ động mở, gửi hoặc bấm nút.
      armExpiry();
      return true;
    },
    onView:setView,
    call: (...args) => EducMindDB.buddyChat(...args),
    historyList:() => EducMindDB.buddyHistoryList(),
    historySave:(...args) => EducMindDB.buddyHistorySave(...args),
    historyDelete:(...args) => EducMindDB.buddyHistoryDelete(...args),
    feedback:(...args) => dbCall(EducMindDB.buddyAiFeedback(...args)),
    confirm:(title,text,okLabel='Xóa') => new Promise(resolve => {
      dbConfirm(title,text,okLabel,async () => resolve(true),true,() => resolve(false));
    }),
    go(page,arg) {
      if (!allowed() || DB.dialog || !DB_PAGES[page]) return;
      if (page === 'home' && arg?.panel === 'notifications') {
        const open = () => {
          const bell = document.getElementById('db-bell');
          if (bell && !bell.disabled) bell.click();
          else toast('Không thể mở thông báo lúc này. Hãy thử lại từ biểu tượng chuông.');
        };
        if (document.getElementById('db-bell')) open();
        else void dbGo('home').then(open).catch(error => {
          console.error('Không mở được thông báo từ Buddy:',error);
          toast('Không thể mở thông báo lúc này. Hãy thử lại sau.');
        });
        return;
      }
      void dbGo(page,arg);
    },
    invalidate(code) {
      const current = key;
      reset();
      denied = current;
      if (code === 'SESSION_EXPIRED') {
        const active = sess;
        void supabaseClient.auth.getUser().then(({data,error}) => {
          if (sess === active && !data?.user && [401,403].includes(error?.status)) logout();
        }).catch(() => {});
      } else if (code === 'ACCESS_DENIED' || code === 'CONTEXT_CHANGED') {
        toast('Quyền hoặc ngữ cảnh đã thay đổi. Hãy tải lại trang để kiểm tra.');
      }
    },
  };
  async function attach(state) {
    const controller = new AbortController();
    checking = controller;
    try {
      const requestId = crypto.randomUUID();
      // Grant có requestId/context ràng buộc với trạng thái vừa chụp; bỏ kết quả nếu
      // người dùng đổi lớp/trang hoặc hủy attach trong lúc server phản hồi.
      const grant = await EducMindDB.buddyChat('access',{version:1,requestId,context:state.context},controller.signal);
      if (checking !== controller || controller.signal.aborted) return;
      if (grant?.requestId !== requestId || grant?.version !== 1 || !grant.enabled) throw new Error('ACCESS_DENIED');
      const {mountBuddy} = await import('../buddy/widget.mjs?v=buddy-dynamic-prompts-1');
      if (checking !== controller || controller.signal.aborted || !allowed() || key !== scopeKey()) return;
      if (!document.getElementById('buddy-font')) {
        const font = document.createElement('link');
        font.id = 'buddy-font'; font.rel = 'stylesheet'; font.href = 'assets/buddy/font.css';
        document.head.append(font);
      }
      permission = grant;
      widget = mountBuddy(host,bridge);
      armExpiry();
    } catch (e) {
      if (checking === controller && !controller.signal.aborted) bridge.invalidate(e?.code || 'BUDDY_UNAVAILABLE');
    } finally {
      if (checking === controller) checking = null;
    }
  }
  function sync() {
    try {
      const userId = activeUserId();
      if (userId && !ensureEnabledPreference()) { reset(); return; }
      applyEnabledPreference();
      const state = snapshot();
      if (!state) { if (key || denied) reset(); return; }
      const current = scopeKey();
      if (denied === current) return;
      if (key !== current) { reset(); key = current; }
      host.inert = state.blocked;
      host.style.visibility = state.blocked ? 'hidden' : '';
      if (widget) {widget.sync();setView(view);}
      else if (!checking) void attach(state);
    } catch { reset(); }
  }
  async function refreshRuntimePolicy() {
    if (runtimePolicyChecking || !dbActive()) return;
    const controller = new AbortController();
    runtimePolicyChecking = controller;
    try {
      const state = snapshot();
      const requestId = crypto.randomUUID();
      const grant = await EducMindDB.buddyChat('access',{
        version:1,
        requestId,
        context:state?.context || null,
      },controller.signal);
      if (controller.signal.aborted || !grant || grant.requestId !== requestId || grant.version !== 1) return;

      if (!grant.enabled || !getEnabled()) {
        host.dataset.enabled = 'false';
        reset();
        key = null;
        denied = null;
        host.hidden = true;
        return;
      }

      host.dataset.enabled = 'true';
      permission = grant;
      host.hidden = false;
      denied = null;
      const liveState = snapshot();
      if (!liveState) return;
      if (!widget && !checking) void attach(liveState);
      else if (widget) {widget.sync();setView(view);}
    } catch (error) {
      if (!controller.signal.aborted) {
        if (['ACCESS_DENIED','BUDDY_DISABLED'].includes(error?.code || error?.message)) {
          reset();
          key = null;
          denied = null;
          host.hidden = true;
          host.dataset.enabled = 'false';
          return;
        }
        console.warn('Không kiểm tra được chính sách Buddy đang triển khai:', error);
      }
    } finally {
      if (runtimePolicyChecking === controller) runtimePolicyChecking = null;
    }
  }
  DB_ACT.editBuddyHonorific = () => {
    const current = getHonorific();
    const choices = dbIsStudent() ? ['Em','custom'] : ['Thầy','Cô','custom'];
    const configured = hasConfiguredHonorific();
    const choice = choices.includes(current) ? current : configured ? 'custom' : dbIsStudent() ? 'Em' : '';
    const custom = choice === 'custom' ? current : '';
    dbOpenDialog({
      title:'Danh xưng',
      okLabel:'Lưu danh xưng',
      teacherSetup:true,
      body:`<p class="muted">Chọn cách Buddy sẽ gọi bạn. Bạn có thể thay đổi lựa chọn này bất cứ lúc nào.</p>
        <fieldset class="settings-honorific-options${dbIsStudent() ? ' settings-honorific-options-student' : ''}">
          <legend>Chọn danh xưng</legend>
          ${choices.map(value => {
            const label = value === 'custom' ? 'Nhập' : value;
            return `<label><input type="radio" name="honorific_choice" value="${value}" ${choice === value ? 'checked' : ''} data-change="selectBuddyHonorific"><span>${label}</span></label>`;
          }).join('')}
        </fieldset>
        <div id="settings-honorific-custom-wrap" ${choice === 'custom' ? '' : 'hidden'}>
          ${dbField('Danh xưng tùy chỉnh', 'settings-honorific-custom',
            `<input id="settings-honorific-custom" name="honorific_custom" type="text" maxlength="40" autocomplete="off" value="${h(custom)}" ${choice === 'custom' ? 'required' : ''} placeholder="Nhập danh xưng">`)}
        </div>`,
      onOk:async values => {
        const selected = String(values.honorific_choice || '');
        let honorific = selected;
        if (selected === 'custom') honorific = String(values.honorific_custom || '').trim();
        else if (!choices.includes(selected)) throw new Error('Hãy chọn một danh xưng hợp lệ.');
        if (!honorific || honorific.length > 40) throw new Error('Danh xưng tùy chỉnh cần có từ 1 đến 40 ký tự.');
        await window.EducMindUserPreferences.set({honorific,honorific_choice:selected});
        toast('Đã lưu danh xưng.');
      },
    });
  };
  DB_ACT.selectBuddyHonorific = el => {
    const wrap = document.getElementById('settings-honorific-custom-wrap');
    const custom = document.getElementById('settings-honorific-custom');
    if (!wrap || !custom) throw new Error('Không tìm thấy trường nhập danh xưng.');
    const isCustom = el.value === 'custom';
    wrap.hidden = !isCustom;
    custom.required = isCustom;
    if (isCustom) custom.focus();
  };
  DB_ACT.editBuddyMemory = async () => {
    const state = await dbCall(EducMindDB.buddyMemoryGet());
    const styles = ['concise','step_by_step','examples'];
    if (!state || typeof state.enabled !== 'boolean' ||
        (state.responseStyle !== null && !styles.includes(state.responseStyle)) ||
        (state.expiresAt !== null && !Number.isFinite(Date.parse(state.expiresAt)))) {
      throw new Error('Dữ liệu bộ nhớ Buddy không đúng định dạng.');
    }
    const selected = styles.includes(state.responseStyle) ? state.responseStyle : '';
    const expires = selected && state.expiresAt ? new Date(state.expiresAt).toLocaleString('vi-VN') : '';
    dbOpenDialog({
      title:'Bộ nhớ Buddy',
      okLabel:'Lưu lựa chọn',
      teacherSetup:true,
      body:`<p class="muted">Buddy chỉ lưu sở thích cách giải thích, không lưu điểm số, bài tập hoặc toàn bộ hội thoại. Bộ nhớ tự hết hạn sau 10 ngày; tắt tính năng sẽ xóa sở thích đã lưu.</p>
        <label class="db-check settings-learning-switch"><input type="checkbox" name="memory_enabled" ${state.enabled ? 'checked' : ''}> Cho phép Buddy ghi nhớ sở thích</label>
        ${dbField('Cách giải thích', 'settings-buddy-memory-style',
          `<select id="settings-buddy-memory-style" name="response_style">
            <option value="" ${selected === '' ? 'selected' : ''}>Không lưu sở thích</option>
            <option value="concise" ${selected === 'concise' ? 'selected' : ''}>Ngắn gọn</option>
            <option value="step_by_step" ${selected === 'step_by_step' ? 'selected' : ''}>Giải thích từng bước</option>
            <option value="examples" ${selected === 'examples' ? 'selected' : ''}>Ưu tiên ví dụ</option>
          </select>`)}
        ${expires ? `<p class="muted">Sở thích hiện tại sẽ hết hạn: ${h(expires)}.</p>` : ''}`,
      onOk:async values => {
        const enabled = values.memory_enabled === true;
        const responseStyle = enabled && styles.includes(values.response_style) ? values.response_style : null;
        if (enabled && values.response_style && !responseStyle) throw new Error('Hãy chọn một cách giải thích hợp lệ.');
        const saved = await dbCall(EducMindDB.buddyMemorySave(enabled,responseStyle));
        if (!saved || saved.enabled !== enabled) throw new Error('Không thể xác nhận đã lưu lựa chọn bộ nhớ.');
        toast(enabled ? 'Đã lưu cài đặt bộ nhớ Buddy.' : 'Đã tắt và xóa bộ nhớ Buddy.');
        return false;
      },
    });
  };
  window.EducMindBuddy = {sync,reset,getEnabled,isEnabledReady,getHonorific,setEnabled};
  window.addEventListener('educmind:buddy-policy-updated',() => {
    void refreshRuntimePolicy();
  });
  // Hỗ trợ tắt tức thời mà không cần vòng polling thứ hai.
  new MutationObserver(sync).observe(host,{attributes:true,attributeFilter:['data-enabled']});
  window.addEventListener('scroll',placeLauncher,{passive:true,capture:true});
  window.addEventListener('resize',placeLauncher,{passive:true});
  window.addEventListener('pagehide',() => {
    reset(true);
    if (runtimePolicyTimer) clearInterval(runtimePolicyTimer);
    runtimePolicyTimer = null;
  });
  window.addEventListener('pageshow',event => {
    if (event.persisted) sync();
    if (!runtimePolicyTimer) runtimePolicyTimer = setInterval(() => {
      void refreshRuntimePolicy();
    },30000);
  });
  document.addEventListener('visibilitychange',() => {
    if (!document.hidden) void refreshRuntimePolicy();
  });
  window.addEventListener('focus',() => {
    void refreshRuntimePolicy();
  });
  if (!runtimePolicyTimer) runtimePolicyTimer = setInterval(() => {
    void refreshRuntimePolicy();
  },30000);
})();
