/* EducMind · js/db/03-classes.js
   Trang Lớp học: giáo viên tạo / sửa / xóa lớp, xem mã lớp, thêm và gỡ học sinh; học sinh vào lớp bằng mã. */

let DB_CLASSES_TAB = 'list';

/* Trang lớp không phụ thuộc lớp đang chọn: tải danh sách, thành viên, lời mời và khóa học
   rồi mỗi vai trò nhận phần dữ liệu phù hợp để dựng giao diện riêng. */
DB_PAGES.classes = {
  noClass: true,
  title: () => (dbIsTeacher() ? 'Lớp học phụ trách' : 'Lớp của em'),
  sub: () => (dbIsTeacher() ? 'Mỗi lớp có một mã lớp. Học sinh dùng mã này để tự vào lớp.' : 'Vào lớp bằng mã do giáo viên cung cấp.'),
  async load() {
    await dbLoadClasses();
    if (DB.classId && (!DB.course || DB.course.class_id !== DB.classId)) await dbLoadCourse();
    const ids = DB.classes.map((c) => c.id);
    const [members, courses] = await Promise.all([dbCallIn(EducMindDB.listMembers, ids), dbCall(EducMindDB.listCoursesForClasses(ids))]);
    const coursesByClass = Object.fromEntries(courses.map((course) => [course.class_id, course]));
    if (dbIsTeacher()) {
      const [invites, profiles] = await Promise.all([dbCallIn(EducMindDB.listInvites, ids), dbCallIn(EducMindDB.listProfiles, members.map((m) => m.student_id))]);
      return { members, invites, profiles: dbById(profiles), courses: coursesByClass };
    }
    const teachers = await dbCallIn(EducMindDB.listProfiles, DB.classes.map((c) => c.owner_teacher_id));
    return { members, profiles: dbById(teachers), courses: coursesByClass };
  },
  view(d) { return dbIsTeacher() ? dbClassesTeacher(d) : dbClassesStudent(d); },
};

const dbClassMeta = (c) => [c.grade ? 'Khối ' + h(c.grade) : '', h(c.school_year || '')].filter(Boolean).join(' · ');
/* Mã lớp đang dùng: mã mới nhất chưa bị thu hồi và chưa hết hạn. */
function dbActiveCode(invites, classId) {
  const now = dbNow();
  const inv = (invites || []).find((i) => i.class_id === classId && !i.revoked_at && (!i.expires_at || new Date(i.expires_at).getTime() > now));
  return inv ? inv.code : '';
}

function dbClassesTeacher(d) {
  const byClass = dbGroup(d.members, 'class_id');
  const cards = DB.classes.map((c) => {
    const n = (byClass[c.id] || []).length, code = dbActiveCode(d.invites, c.id);
    const subject = (d.courses || {})[c.id]?.title || '';
    return `<div class="classcard${c.id === DB.classId ? ' selected' : ''}" data-act="selectClass" data-id="${h(c.id)}">
      <div class="classcard-top">
        <button type="button" class="classcard-name" data-act="selectClass" data-id="${h(c.id)}" ${c.id === DB.classId ? 'aria-current="true"' : ''}><b>${h(c.name)}</b></button>
        <div class="classcard-actions">${dbBtn('Sửa', 'editClass', { id: c.id }, 'light mini')}${dbBtn('Xóa vĩnh viễn', 'deleteClass', { id: c.id }, 'light mini danger-soft')}</div>
      </div>
      <div class="meta">Môn học: <b>${h(subject || 'Chưa thiết lập')}</b></div>
      <div class="meta">${dbClassMeta(c) || 'Chưa ghi khối / năm học'}</div>
      <div class="meta"><b>${n}</b> học sinh · Mã lớp <b class="db-code">${h(code || '—')}</b></div>
    </div>`;
  }).join('');
  const cur = dbClass();
  const savedTab = dbUiTab('selectClassTab', DB_CLASSES_TAB);
  const activeTab = ['list', 'create', 'members'].includes(savedTab) ? savedTab : 'list';
  const membersPanel = cur ? dbClassMembersPanel(cur, d) : `<section class="panel" aria-labelledby="db-h-members">
    <h2 id="db-h-members">Học sinh lớp</h2><p class="lead">Hãy chọn một lớp để xem và quản lý học sinh.</p>
  </section>`;
  return `
  <div class="folder-tabs split-3 db-settings-tabs db-class-tabs" role="tablist" aria-label="Nội dung lớp học">
    <button id="db-class-tab-list" type="button" role="tab" aria-selected="${activeTab === 'list'}" aria-controls="db-class-panel-list" data-act="selectClassTab" data-tab="list">Danh sách lớp</button>
    <button id="db-class-tab-create" type="button" role="tab" aria-selected="${activeTab === 'create'}" aria-controls="db-class-panel-create" data-act="selectClassTab" data-tab="create">Tạo lớp mới</button>
    <button id="db-class-tab-members" type="button" role="tab" aria-selected="${activeTab === 'members'}" aria-controls="db-class-panel-members" data-act="selectClassTab" data-tab="members">Học sinh lớp</button>
  </div>
  <div id="db-class-panel-list" class="db-class-tab-panel" role="tabpanel" aria-labelledby="db-class-tab-list" ${activeTab !== 'list' ? 'hidden' : ''}>
  <section class="panel" aria-labelledby="db-h-classes">
    <div class="row between"><h2 id="db-h-classes">Danh sách lớp</h2>${DB.classes.length ? dbInfo('Bấm vào tên lớp để chọn lớp làm việc.', 'Cách chọn lớp') : ''}</div>
    ${DB.classes.length ? '' : '<p class="lead">Chưa có lớp nào. Hãy tạo lớp đầu tiên ở khung bên dưới.</p>'}
    ${cards ? `<div class="grid db-class-grid">${cards}</div>` : ''}
  </section>
  </div>
  <div id="db-class-panel-create" class="db-class-tab-panel" role="tabpanel" aria-labelledby="db-class-tab-create" ${activeTab !== 'create' ? 'hidden' : ''}>
  <section class="panel" aria-labelledby="db-h-newclass">
    <h2 id="db-h-newclass">Tạo lớp mới</h2>
    <form data-act="createClass" class="db-form-row" novalidate>
      ${dbField('Tên lớp', 'db-class-name', educmindClassPicker('db-class-name', 'name', '', true))}
      ${dbField('Môn học', 'db-class-subject', educmindSubjectSelect('db-class-subject', 'subject', '', true))}
      ${dbField('Năm học', 'db-class-year', `<input id="db-class-year" name="year" maxlength="20" placeholder="2026-2027">`)}
      <button type="submit" class="btn icon-only" aria-label="Tạo lớp" title="Tạo lớp">${ic('plus', 18)}<span class="sr">Tạo lớp</span></button>
      ${dbFormError()}
    </form>
  </section>
  </div>
  <div id="db-class-panel-members" class="db-class-tab-panel" role="tabpanel" aria-labelledby="db-class-tab-members" ${activeTab !== 'members' ? 'hidden' : ''}>
    ${membersPanel}
  </div>`;
}

function dbClassMembersPanel(c, d) {
  const code = dbActiveCode(d.invites, c.id);
  const list = (d.members || []).filter((m) => m.class_id === c.id);
  const rows = list.map((m) => {
    const p = d.profiles[m.student_id];
    return `<tr><th scope="row">${h(dbName(p))}</th><td>${h(p ? p.email : '')}</td><td>${dbDateTime(m.joined_at)}</td><td class="db-cell-actions">${dbBtn('Gỡ khỏi lớp', 'removeMember', { id: m.student_id }, 'light mini danger-soft')}</td></tr>`;
  });
  return `
  <section class="panel" aria-labelledby="db-h-members">
    <div class="row between">
      <div><h2 id="db-h-members">Học sinh lớp ${h(c.name)}</h2><p class="lead">${list.length} học sinh</p></div>
      <div class="db-codebox"><span class="muted">Mã lớp</span><b class="db-code" id="db-join-code">${h(code || '—')}</b>${code ? dbBtn('Sao chép', 'copyCode', { code }, 'light mini') : ''}${dbBtn('Tạo mã mới', 'regenCode', { id: c.id }, 'light mini')}</div>
    </div>
    <div class="db-class-member-add">
      <form data-act="addStudent" class="db-form-row db-class-member-add-form" novalidate>
        ${dbField('Thêm học sinh bằng email', 'db-add-email', `<input id="db-add-email" name="email" type="email" placeholder="email học sinh đã đăng ký" autocomplete="off" required>`)}
        ${dbFormError()}
      </form>
      <div class="db-class-member-create">
        <button type="button" class="btn light" data-act="createStudentAccount" data-id="${h(c.id)}" data-name="${h(c.name)}">Tạo tài khoản học sinh</button>
      </div>
    </div>
    <div class="db-class-import">
      <div class="db-class-import-header">
        <div class="db-class-import-info">${dbInfo('Dùng đúng các cột STT, Họ và tên, Email. Học sinh cần có tài khoản đăng ký bằng email trong tệp; tên hiển thị trong lớp lấy từ tài khoản.', 'Hướng dẫn nhập danh sách học sinh')}</div>
        <div class="db-class-import-heading"><b>Thêm học sinh bằng file Excel</b></div>
      </div>
      <div class="row">
        ${dbBtn('Tải file mẫu Excel', 'downloadClassStudentsTemplate', {}, 'light')}
        ${dbBtn('Chọn file Excel', 'pickClassStudentsFile', {}, 'light')}
        <input id="db-class-students-file" class="sr" type="file" accept=".xlsx,.xls,.csv" data-change="importClassStudents" aria-label="Chọn file danh sách học sinh">
      </div>
      <div id="db-class-import-status" class="muted" role="status" aria-live="polite"></div>
    </div>
    ${rows.length ? dbTable(['Họ và tên', 'Email', 'Vào lớp lúc', '<span class="sr">Thao tác</span>'], rows, 'Học sinh của lớp') : dbEmpty('Lớp chưa có học sinh. Gửi mã lớp cho học sinh, thêm bằng email hoặc tạo tài khoản cho các em.')}
  </section>`;
}

function dbClassesStudent(d) {
  const joined = Object.fromEntries((d.members || []).map((m) => [m.class_id, m.joined_at]));
  const cards = DB.classes.map((c) => `<div class="classcard${c.id === DB.classId ? ' selected' : ''}">
      <div class="classcard-top"><button type="button" class="classcard-name" data-act="selectClass" data-id="${h(c.id)}" ${c.id === DB.classId ? 'aria-current="true"' : ''}><b>${h(c.name)}</b></button></div>
      <div class="meta">${dbClassMeta(c)}</div>
      <div class="meta">Môn học: <b>${h(((d.courses || {})[c.id] || {}).title || 'Chưa thiết lập')}</b></div>
      <div class="meta">Giáo viên: <b>${h(dbName(d.profiles[c.owner_teacher_id]))}</b></div>
      ${joined[c.id] ? `<div class="meta">Vào lớp lúc ${dbDateTime(joined[c.id])}</div>` : ''}
    </div>`).join('');
  return `
  <section class="panel" aria-labelledby="db-h-join">
    <h2 id="db-h-join">Vào lớp bằng mã</h2>
    <form data-act="joinClass" class="db-form-row" novalidate>
      ${dbField('Mã lớp', 'db-join-code-input', `<input id="db-join-code-input" name="code" maxlength="12" placeholder="Ví dụ: 3FA9C2D1" autocomplete="off" autocapitalize="characters" required>`)}
      <button type="submit" class="btn">Vào lớp</button>
      ${dbFormError()}
    </form>
  </section>
  <section class="panel" aria-labelledby="db-h-classes">
    <div class="row between"><h2 id="db-h-classes">Lớp đang học</h2>${cards ? dbInfo('Bấm vào tên lớp để chọn lớp đang xem.', 'Cách chọn lớp') : ''}</div>
    ${cards ? `<div class="grid db-class-grid">${cards}</div>` : dbEmpty('Em chưa vào lớp nào.')}
  </section>`;
}

/* ===== Thao tác ===== */
DB_ACT.selectClassTab = (el) => {
  const tab = el.dataset.tab;
  if (!['list', 'create', 'members'].includes(tab)) throw new Error('Mục lớp học không hợp lệ.');
  DB_CLASSES_TAB = tab;
  render();
};
DB_ACT.selectClass = (el) => dbSetClass(el.dataset.id, 'classes');
DB_ACT.copyCode = async (el) => {
  try { await navigator.clipboard.writeText(el.dataset.code); toast('Đã sao chép mã lớp ' + el.dataset.code + '.'); }
  catch (_) { toast('Không sao chép tự động được. Mã lớp: ' + el.dataset.code); }
};
DB_ACT.regenCode = (el) => {
  const c = DB.classes.find((x) => x.id === el.dataset.id);
  if (!c) return;
  dbConfirm('Tạo mã lớp mới cho ' + h(c.name) + '?', 'Mã lớp hiện tại sẽ ngừng dùng ngay: học sinh chưa vào lớp sẽ cần mã mới. Học sinh đã vào lớp không bị ảnh hưởng.', 'Tạo mã mới', async () => {
    const code = await dbCall(EducMindDB.regenClassCode(c.id));
    toast('Mã lớp mới: ' + code + '. Mã cũ không dùng được nữa.');
  });
};
function dbReadClassForm(v) {
  const name = (v.name || '').trim();
  if (!educmindClassIsValid(name)) throw new Error('Hãy chọn lớp trong danh mục hiện tại.');
  const subject = (v.subject || '').trim();
  if (!educmindSubjectIsValid(subject)) throw new Error('Hãy chọn môn học trong danh sách.');
  return { name, subject, grade: educmindClassGrade(name), year: (v.year || '').trim() || null };
}
DB_ACT.createClass = (form) => dbRun(form, async (v) => {
  const c = dbReadClassForm(v);
  const grade = dbResolveClassGrade(c.name, c.grade);
  const made = await dbCall(EducMindDB.createClassWithSubject(c.name, grade, c.year, c.subject));
  const row = Array.isArray(made) ? made[0] : made;
  await window.EducMindUserPreferences.set({selected_class:row.class_id});
  DB.classId = row.class_id;
  DB.course = null;
  toast('Đã tạo lớp ' + c.name + '. Mã lớp: ' + row.join_code);
});
DB_ACT.editClass = async (el) => {
  const c = DB.classes.find((x) => x.id === el.dataset.id);
  if (!c) return;
  const course = (DB.data.courses || {})[c.id] || null;
  dbOpenDialog({
    title: 'Sửa lớp ' + h(c.name), okLabel: 'Lưu thay đổi',
    body: dbField('Tên lớp', 'db-ec-name', educmindClassPicker('db-ec-name', 'name', c.name, true))
      + dbField('Môn học', 'db-ec-subject', educmindSubjectSelect('db-ec-subject', 'subject', course ? course.title : '', true))
      + dbField('Năm học', 'db-ec-year', `<input id="db-ec-year" name="year" maxlength="20" value="${h(c.school_year || '')}">`),
    onOk: async (v) => {
      const x = dbReadClassForm(v);
      await dbCall(EducMindDB.updateClassWithSubject(c.id, { name: x.name, grade: x.grade, school_year: x.year, subject: x.subject }));
      toast('Đã lưu thông tin lớp.');
    },
  });
};
DB_ACT.deleteClass = (el) => {
  const c = DB.classes.find((x) => x.id === el.dataset.id);
  if (!c) return;
  dbConfirm('Xóa vĩnh viễn lớp ' + h(c.name) + '?', 'Lớp cùng nội dung, học sinh và dữ liệu liên quan sẽ bị xóa vĩnh viễn. Thao tác này không thể hoàn tác.', 'Xóa lớp vĩnh viễn', async () => {
    const courses = await dbCall(EducMindDB.listCourses(c.id));
    const resourceGroups = await Promise.all(courses.map((course) => dbCall(EducMindDB.listResources(course.id))));
    await dbRemoveResourceFiles(resourceGroups.flat(), false);
    const r = await dbCall(EducMindDB.deleteClass(c.id));
    if (!r.length) throw new Error('Không xóa được lớp này.');
    if (DB.classId === c.id) { DB.classId = ''; DB.course = null; }
    toast('Đã xóa vĩnh viễn lớp ' + c.name + '.');
  }, true);
};
DB_ACT.addStudent = (form) => dbRun(form, async (v) => {
  const email = (v.email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Nhập đúng địa chỉ email của học sinh.');
  const r = await dbCall(EducMindDB.addStudentByEmail(DB.classId, email));
  if (r === 'ADDED') return void toast('Đã thêm ' + email + ' vào lớp.');
  throw new Error({
    ALREADY_MEMBER: 'Học sinh này đã ở trong lớp.',
    NOT_FOUND: 'Chưa có tài khoản nào dùng email này. Học sinh cần đăng ký tài khoản trước, hoặc tự vào lớp bằng mã lớp.',
    NOT_A_STUDENT: 'Email này thuộc tài khoản giáo viên nên không thêm vào lớp như học sinh được.',
  }[r] || 'Không thêm được học sinh (' + r + ').');
});
DB_ACT.downloadClassStudentsTemplate = () => {
  DBTF.exportExcel('Mau_them_hoc_sinh_vao_lop.xlsx', [{
    name: 'Danh sách học sinh',
    headers: ['STT', 'Họ và tên', 'Email'],
    rows: [],
    widths: [8, 32, 38],
    notes: ['Nhập mỗi học sinh trên một dòng. Email phải thuộc tài khoản học sinh đã đăng ký.'],
  }], { title: 'Danh sách học sinh thêm vào lớp' });
  toast('Đã tải file mẫu Excel.');
};
DB_ACT.pickClassStudentsFile = () => document.getElementById('db-class-students-file')?.click();
DB_ACT.importClassStudents = async (el) => {
  const file = el.files && el.files[0];
  if (!file) return;
  const classId = DB.classId;
  if (!dbIsTeacher() || !DB.classes.some((c) => c.id === classId)) throw new Error('Không tìm thấy lớp đang chọn.');
  const status = document.getElementById('db-class-import-status');
  if (status) status.textContent = 'Đang đọc và thêm học sinh…';
  el.disabled = true;
  try {
    const rows = await readRows(file);
    const headerIndex = rows.findIndex((row) => row.some((cell) => nz(cell) === 'email') && row.some((cell) => nz(cell) === 'stt'));
    if (headerIndex < 0) throw new Error('Không tìm thấy tiêu đề STT và Email. Hãy dùng file mẫu Excel.');
    const headers = rows[headerIndex].map(nz);
    const nameIndex = headers.findIndex((header) => header === 'ho va ten' || header === 'ho ten');
    const emailIndex = headers.indexOf('email');
    const numberIndex = headers.indexOf('stt');
    if (numberIndex < 0 || nameIndex < 0 || emailIndex < 0) throw new Error('Tệp cần có đủ các cột STT, Họ và tên, Email.');
    const report = { added: [], notFound: [], alreadyMember: [], notStudent: [], skipped: [], failed: [] };
    const seen = new Set(), candidates = [];
    rows.slice(headerIndex + 1).forEach((row, index) => {
      if (!row.some((cell) => String(cell == null ? '' : cell).trim())) return;
      const line = headerIndex + index + 2;
      const name = String(row[nameIndex] == null ? '' : row[nameIndex]).trim();
      const email = String(row[emailIndex] == null ? '' : row[emailIndex]).trim().toLowerCase();
      const number = String(row[numberIndex] == null ? '' : row[numberIndex]).trim() || String(line - headerIndex - 1);
      const student = { number, name, email };
      if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        report.skipped.push({ ...student, reason: !name ? 'Thiếu họ và tên.' : 'Email không hợp lệ.' });
        return;
      }
      if (seen.has(email)) {
        report.skipped.push({ ...student, reason: 'Email bị lặp trong tệp.' });
        return;
      }
      seen.add(email);
      student.line = line;
      candidates.push(student);
    });
    if (!candidates.length && !report.skipped.length) throw new Error('Không có dòng dữ liệu học sinh trong tệp.');
    for (const student of candidates) {
      try {
        const result = await dbCall(EducMindDB.addStudentByEmail(classId, student.email));
        if (result === 'ADDED') report.added.push(student);
        else if (result === 'NOT_FOUND') report.notFound.push(student);
        else if (result === 'ALREADY_MEMBER') report.alreadyMember.push(student);
        else if (result === 'NOT_A_STUDENT') report.notStudent.push(student);
        else report.failed.push({ ...student, reason: 'Máy chủ trả về kết quả không xác định (' + String(result) + ').' });
      } catch (error) {
        dbLogError(error);
        report.failed.push({ ...student, reason: dbErrText(error) });
      }
    }
    const list = (items) => items.length
      ? `<ul>${items.map((student) => `<li>Dòng ${h(student.line || student.number)} · ${h(student.name)} · ${h(student.email)}${student.reason ? ' — ' + h(student.reason) : ''}</li>`).join('')}</ul>`
      : '';
    const section = (title, items) => items.length ? `<p><b>${title} (${items.length})</b></p>${list(items)}` : '';
    const body = `<p>Đã kiểm tra ${candidates.length + report.skipped.length} dòng học sinh trong tệp <b>${h(file.name)}</b>.</p>
      ${section('Đã thêm vào lớp', report.added)}
      ${section('Chưa thể thêm vì email chưa có tài khoản học sinh', report.notFound)}
      ${section('Đã ở trong lớp', report.alreadyMember)}
      ${section('Email thuộc tài khoản không phải học sinh', report.notStudent)}
      ${section('Dòng bị bỏ qua', report.skipped)}
      ${section('Lỗi khi thêm', report.failed)}
      ${report.notFound.length ? '<p class="muted">Các em trong danh sách chưa có tài khoản với email tương ứng nên không được thêm vào lớp. Hãy yêu cầu các em đăng ký rồi tải lại tệp để thêm.</p>' : ''}`;
    el.value = '';
    if (status) status.textContent = '';
    dbOpenDialog({ title: 'Kết quả thêm học sinh', wide: true, body });
    await dbReload();
  } finally {
    el.disabled = false;
    if (el.isConnected) el.value = '';
    const currentStatus = document.getElementById('db-class-import-status');
    if (currentStatus) currentStatus.textContent = '';
  }
};
/* Giáo viên tạo tài khoản học sinh: email + họ tên + mật khẩu ban đầu do giáo viên đặt, thêm thẳng vào lớp. */
DB_ACT.createStudentAccount = (el) => {
  const classId = el.dataset.id, className = el.dataset.name || '';
  dbOpenDialog({
    title: 'Tạo tài khoản học sinh' + (className ? ' — lớp ' + className : ''),
    body: `<p class="muted">Mật khẩu ban đầu do bạn tự đặt và thông báo cho học sinh. Các em nên đổi mật khẩu ngay sau khi đăng nhập.</p>
      ${dbField('Email của học sinh', 'db-sa-email', `<input id="db-sa-email" name="email" type="email" placeholder="vidu@hocsinh.edu.vn" autocomplete="off" required>`)}
      ${dbField('Họ và tên', 'db-sa-name', `<input id="db-sa-name" name="full_name" maxlength="120" placeholder="Nguyễn Văn A" required>`)}
      ${dbField('Mật khẩu ban đầu (tối thiểu 6 ký tự)', 'db-sa-pw', `<input id="db-sa-pw" name="password" type="text" maxlength="72" placeholder="Ít nhất 6 ký tự" autocomplete="off" required>`)}`,
    okLabel: 'Tạo tài khoản',
    onOk: async (v) => {
      const email = (v.email || '').trim().toLowerCase(), name = (v.full_name || '').trim(), pw = v.password || '';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Nhập đúng địa chỉ email của học sinh.');
      if (name.length < 2) throw new Error('Nhập họ tên học sinh.');
      if (pw.length < 6) throw new Error('Mật khẩu phải có ít nhất 6 ký tự.');
      await dbCall(EducMindDB.createStudentAccount(email, name, pw, classId || null));
      toast('Đã tạo tài khoản cho ' + name + ' và thêm vào lớp.');
    },
  });
};
DB_ACT.removeMember = (el) => {
  const p = (DB.data.profiles || {})[el.dataset.id], c = dbClass();
  dbConfirm('Gỡ học sinh khỏi lớp?', `${h(dbName(p))} sẽ bị gỡ khỏi lớp ${h(c ? c.name : '')}. Toàn bộ bài làm, điểm và tiến độ học tập riêng của lớp này sẽ bị xóa vĩnh viễn; tài khoản và dữ liệu ở các lớp khác không bị ảnh hưởng.`, 'Gỡ và xóa dữ liệu lớp', async () => {
    const r = await dbCall(EducMindDB.removeMember(DB.classId, el.dataset.id));
    const result = Array.isArray(r) ? r[0] : null;
    if (!result?.removed) throw new Error('Học sinh này không còn là thành viên của lớp.');
    const unclassified = Number(result.unclassified_record_count) || 0;
    toast(unclassified
      ? `Đã gỡ học sinh khỏi lớp. Có ${unclassified} bản ghi lịch sử không xác định được lớp; các bản ghi này chưa bị xóa.`
      : 'Đã gỡ học sinh và xóa dữ liệu học tập riêng của lớp.');
  }, true);
};
DB_ACT.joinClass = (form) => dbRun(form, async (v) => {
  const code = (v.code || '').trim().toUpperCase();
  if (!code) throw new Error('Nhập mã lớp.');
  const classId = await dbCall(EducMindDB.joinClass(code));
  await window.EducMindUserPreferences.set({selected_class:classId});
  DB.classId = classId; DB.course = null;
  toast('Đã vào lớp.');
});
