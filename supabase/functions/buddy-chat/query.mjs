import {action} from '../../../js/buddy/common.mjs';
import {brief, lines} from './facts.mjs';
import {blocked,resolveAssignment,resolveLesson,resolveStudent} from './resolve.mjs';
import {systemReference} from './system-reference.mjs';

const catalog = [
  {entity:'system_reference', description:'quy tắc và luồng nghiệp vụ EducMind về quyền, nội dung, bài tập, tiến độ, luyện tập, chia sẻ và bảo vệ dữ liệu; filter chọn chủ đề tương ứng', operations:['list'], filters:['access','content','assessment','learning','practice','sharing','backend'], allRoles:true},
  {entity:'account_profile', description:'tên hiển thị và vai trò của chính tài khoản đang đăng nhập; không có email hoặc mã tài khoản', operations:['list'], filters:['all'], selfOnly:true},
  {entity:'classes', description:'các lớp mà tài khoản hiện tại sở hữu hoặc tham gia, gồm khối, năm học và môn học', operations:['count','list'], filters:['all'], studentTeacher:true},
  {entity:'class_overview', description:'tổng quan chủ đề, bài học và bài tập trong lớp hoặc khóa học đang chọn; học sinh chỉ thấy nội dung đã xuất bản và trạng thái mở bài', operations:['list'], filters:['all'], studentTeacher:true},
  {entity:'schedule', description:'lịch việc cần làm của giáo viên trên tất cả lớp đang phụ trách: hạn bài tập, bài nộp chờ đánh giá và nội dung nháp; không phải thời khóa biểu riêng', operations:['count','list'], filters:['today','next_7_days','all'], teacherOnly:true},
  {entity:'courses', description:'khóa học trong lớp đang chọn', operations:['count','list'], filters:['all']},
  {entity:'content_sharing', description:'cấu hình chia sẻ nội dung từ lớp đang chọn', operations:['count','list'], filters:['all'], teacherOnly:true},
  {entity:'content_sharing_items', description:'các mục nội dung và trạng thái chia sẻ riêng trong lớp đang chọn', operations:['count','list'], filters:['all','enabled','disabled'], teacherOnly:true},
  {entity:'class_invites', description:'trạng thái mã mời lớp; không đọc hoặc tiết lộ mã', operations:['count','list'], filters:['all','active','expired','revoked'], teacherOnly:true},
  {entity:'topics', description:'chủ đề học tập', operations:['count','list'], filters:['all','published','draft']},
  {entity:'lessons', description:'bài học', operations:['count','list'], filters:['all','published','draft','unlocked','locked']},
  {entity:'objectives', description:'mục tiêu học tập', operations:['count','list'], filters:['all']},
  {entity:'assignments', description:'bài tập', operations:['count','list'], filters:['all','published','draft','available','locked']},
  {entity:'assignment_objectives', description:'mục tiêu được liên kết với bài tập', operations:['count','list'], filters:['all']},
  {entity:'assignment_questions', description:'câu hỏi trong một bài tập; học sinh chỉ đọc câu hỏi khi bài đã mở', operations:['count','list'], filters:['all']},
  {entity:'submissions', description:'trạng thái và kết quả bài nộp trong phạm vi lớp hoặc tài khoản hiện tại', operations:['count','list'], filters:['all','submitted','graded','waiting','missing']},
  {entity:'submission_answers', description:'thống kê câu trả lời đã được chấm; không đọc câu trả lời tự do', operations:['count','list'], filters:['all','correct','incorrect']},
  {entity:'question_bank', description:'nội dung câu hỏi trong ngân hàng giáo viên; không đọc đáp án chuẩn', operations:['count','list'], filters:['all'], teacherOnly:true},
  {entity:'lesson_question_bank', description:'câu hỏi trong ngân hàng được gắn với mục tiêu của một bài học cụ thể', operations:['count','list'], filters:['all'], teacherOnly:true},
  {entity:'question_objectives', description:'liên kết câu hỏi với mục tiêu học tập', operations:['count','list'], filters:['all'], teacherOnly:true},
  {entity:'resources', description:'tài liệu đính kèm bài học; chỉ tên tệp, không có đường dẫn', operations:['count','list'], filters:['all']},
  {entity:'class_roster', description:'học sinh trong lớp đang chọn', operations:['count','list'], filters:['all'], teacherOnly:true},
  {entity:'notifications', description:'thông báo của chính tài khoản hiện tại', operations:['count','list'], filters:['all','unread']},
  {entity:'learning_evidence', description:'bằng chứng học tập đã xác nhận của tài khoản hoặc lớp hiện tại', operations:['count','list'], filters:['all','assignment','practice']},
  {entity:'knowledge_gaps', description:'lỗ hổng kiến thức theo mục tiêu và trạng thái', operations:['count','list'], filters:['all','open','resolved','dismissed']},
  {entity:'recommendations', description:'các gợi ý học tập và trạng thái của chúng', operations:['count','list'], filters:['all','active','accepted','completed','dismissed']},
  {entity:'practice_sessions', description:'kết quả các phiên luyện tập theo gợi ý', operations:['count','list'], filters:['all','completed','in_progress']},
  {entity:'practice_plans', description:'kế hoạch luyện tập thích ứng: loại hoạt động, số câu, mục tiêu và trạng thái; không có mã câu hỏi hay đáp án', operations:['count','list'], filters:['all','active','accepted','completed','dismissed']},
  {entity:'practice_content_alerts', description:'số cảnh báo thiếu câu hỏi phù hợp trong ngân hàng của lớp giáo viên đang chọn; chỉ trả số lượng', operations:['count'], filters:['all'], teacherOnly:true},
  {entity:'practice_attempts', description:'các lượt làm lại bài tập của chính học sinh; không đọc câu trả lời', operations:['count','list'], filters:['all','graded','waiting'], studentOnly:true},
  {entity:'learning_settings', description:'các ngưỡng và cấu hình học tập của khóa học đang chọn', operations:['list'], filters:['all'], teacherOnly:true},
  {entity:'system_overview', description:'số liệu tổng quan toàn hệ thống hiển thị trong dashboard quản trị', operations:['list'], filters:['all'], adminOnly:true},
  {entity:'admin_accounts', description:'số lượng tài khoản theo vai trò, trạng thái hoặc trực tuyến; không liệt kê hồ sơ cá nhân', operations:['count'], filters:['all','students','teachers','administrators','locked','online','new_7d','new_30d'], adminOnly:true},
  {entity:'admin_classes', description:'lớp học toàn hệ thống, gồm tên lớp, khối, năm học, môn học, tên giáo viên phụ trách, số thành viên và trạng thái; không gồm email hay mã lớp', operations:['count','list'], filters:['all','active','locked'], adminOnly:true},
  {entity:'admin_content', description:'số lượng khóa học, bài học và bài tập toàn hệ thống', operations:['list'], filters:['all'], adminOnly:true},
  {entity:'school_catalog', description:'danh mục khối, mã lớp và môn học của hệ thống', operations:['count','list'], filters:['all','grades','classes','subjects'], adminOnly:true},
  {entity:'admin_audit', description:'số lượng bản ghi nhật ký quản trị, không đọc nội dung nhật ký', operations:['count'], filters:['all'], adminOnly:true},
  {entity:'user_feedback', description:'số lượng góp ý, không đọc nội dung hoặc danh tính người gửi', operations:['count'], filters:['all'], adminOnly:true},
];

const roleFlags = role => typeof role === 'object' && role !== null
  ? {teacher:role.teacher === true,admin:role.admin === true,student:!role.teacher && !role.admin}
  : {teacher:role === true,admin:false,student:role !== true};

export function queryCatalog(role, entities) {
  const {teacher,admin,student} = roleFlags(role);
  return catalog
    .filter(item => (!admin || item.adminOnly || item.selfOnly || item.allRoles) && (!item.teacherOnly || teacher) && (!item.adminOnly || admin) &&
      (!item.studentOnly || student) && (!item.studentTeacher || teacher || !admin) &&
      (!entities || entities.has(item.entity)))
    .map(({entity,description,operations,filters}) =>
      ({entity,description,operations,filters:teacher ? filters : filters.filter(filter => filter !== 'draft')}));
}

export function validQueryPlan(plan, role) {
  if (!plan || Array.isArray(plan) || typeof plan !== 'object' ||
      Object.keys(plan).length !== 3 || !['entity','operation','filter'].every(key => Object.hasOwn(plan,key))) return false;
  const {teacher,admin,student} = roleFlags(role);
  const item = queryCatalog(role).find(entry => entry.entity === plan.entity);
  return !!item && (!item.teacherOnly || teacher) && (!item.adminOnly || admin) &&
    (!item.studentOnly || student) &&
    item.operations.includes(plan.operation) && item.filters.includes(plan.filter);
}

export const uiTableCoverage = {
  profiles:'current-account display name/role, roster names, admin aggregates; contact fields excluded',
  classes:'account classes, subject, roster scope, sanitized admin list',
  class_members:'teacher roster and admin member counts',
  class_invites:'teacher-only lifecycle metadata; invite codes excluded',
  courses:'current-course details, settings, admin aggregates',
  course_topics:'role-filtered topics',
  lessons:'role-filtered and unlock-filtered lessons',
  learning_objectives:'accessible learning objectives',
  resources:'accessible file metadata; storage paths excluded',
  assignments:'role-filtered assignments and due dates',
  assignment_objectives:'assignment-to-objective links',
  assignment_questions:'teacher links or student unlocked-question RPC',
  assignment_submission_answers:'correctness aggregates; answer text excluded',
  questions:'teacher prompt metadata or student unlocked-question RPC; answer keys excluded',
  question_objectives:'teacher question-to-objective links',
  mastery:'class-scoped teacher or own student mastery',
  learning_evidence:'class-scoped teacher or own student verified evidence',
  knowledge_gaps:'class-scoped teacher or own student status',
  recommendations:'class-scoped teacher or own student status',
  practice_sessions:'class-scoped teacher or own student outcomes',
  recommendation_practice_plans:'class-scoped plan metadata; question IDs and answers excluded',
  adaptive_practice_shortage_alerts:'teacher-scoped count only; internal keys excluded',
  assignment_submissions:'standard submissions and own student practice attempts; answers excluded',
  notifications:'own-account notifications',
  class_content_shares:'source-class teacher share settings',
  class_content_share_items:'source-class teacher shared items',
  class_content_share_item_settings:'source-class teacher per-item settings',
  school_grades:'admin school catalog',
  school_classes:'admin school catalog',
  school_subjects:'admin school catalog',
  account_presence_sessions:'admin online count only',
  admin_audit_logs:'admin count only; log contents excluded',
  user_feedback:'admin count only; contents and identities excluded',
};

const listAnswer = (title, rows, describe) => rows.length
  ? `${title} (${rows.length} mục):\n${lines(rows,describe)}`
  : `${title}: chưa có mục nào trong phạm vi này.`;
const countAnswer = (title, count) => `${title}: ${count}.`;
const sourceFor = {
  system_reference:'home',
  account_profile:'home',
  class_overview:'classes',
  schedule:'schedule',
  practice_plans:'recommend',
  practice_content_alerts:'recommend',
  classes:'classes', courses:'classes', content_sharing:'classes', topics:'content', lessons:'lessons', objectives:'progress', assignments:'assignments',
  content_sharing_items:'classes',class_invites:'classes',assignment_objectives:'assignments',assignment_questions:'assignments',
  submissions:'assignments',submission_answers:'assignments',question_bank:'content',question_objectives:'content',resources:'content',
  class_roster:'classes',notifications:'home',learning_settings:'content',learning_evidence:'progress',
  knowledge_gaps:'gaps',recommendations:'recommend',practice_sessions:'recommend',
};

function filterStatus(rows, filter) {
  if (filter === 'published' || filter === 'draft') return rows.filter(row => row.status === filter.toUpperCase());
  return rows;
}

function filterState(rows, filter) {
  const states = {
    active:row => row.status === 'ACTIVE' || row.enabled === true || row.locked === false,
    enabled:row => row.enabled === true,
    disabled:row => row.enabled === false,
    expired:row => !row.revoked_at && !!row.expires_at && Date.parse(row.expires_at) <= row.now,
    revoked:row => !!row.revoked_at,
    submitted:row => row.submitted === true,
    graded:row => !!row.graded_at,
    waiting:row => row.submitted === true && !row.graded_at,
    missing:row => row.submitted === false,
    correct:row => row.is_correct === true,
    incorrect:row => row.is_correct === false,
    assignment:row => row.source_type === 'ASSIGNMENT',
    practice:row => row.source_type === 'PRACTICE',
    open:row => row.status === 'OPEN',
    resolved:row => row.status === 'RESOLVED',
    dismissed:row => row.status === 'DISMISSED',
    accepted:row => row.status === 'ACCEPTED',
    completed:row => row.status === 'COMPLETED',
    in_progress:row => row.status === 'IN_PROGRESS',
    locked:row => row.locked === true,
  };
  return states[filter] ? rows.filter(states[filter]) : rows;
}

function adminQuery(db,d,plan) {
  const {entity,operation,filter} = plan;
  const summary = d.adminOverview || {};
  const users = summary.users || {}, classes = summary.classes || {}, content = summary.content || {}, alerts = summary.alerts || {};
  if (entity === 'system_overview') return {sources:[],answer:
    `Tổng quan hệ thống: ${users.total || 0} tài khoản (${users.teachers || 0} giáo viên, ${users.students || 0} học sinh, ${users.administrators || 0} quản trị viên); ` +
    `${classes.total || 0} lớp (${classes.active || 0} hoạt động, ${classes.archived || 0} lưu trữ); ` +
    `${content.courses || 0} khóa học, ${content.lessons || 0} bài học, ${content.assignments || 0} bài tập. ` +
    `Cảnh báo: ${alerts.inactive_users || 0} tài khoản cần rà soát, ${alerts.data_anomalies || 0} bất thường dữ liệu.`};
  if (entity === 'admin_accounts') {
    const values = {
      all:['Tài khoản',users.total],
      students:['Tài khoản học sinh',users.students],
      teachers:['Tài khoản giáo viên',users.teachers],
      administrators:['Tài khoản quản trị viên',users.administrators],
      locked:['Tài khoản bị khóa',d.adminLockedAccounts],
      online:['Tài khoản đang trực tuyến',d.adminOnlineCount],
      new_7d:['Tài khoản mới trong 7 ngày',users.new_7d],
      new_30d:['Tài khoản mới trong 30 ngày',users.new_30d],
    };
    const [title,count] = values[filter] || values.all;
    return {sources:[],answer:countAnswer(title,count || 0)};
  }
  if (entity === 'admin_classes') {
    const rows = filterState(d.adminClasses,filter);
    const title = filter === 'locked' ? 'Lớp đang khóa' : filter === 'active' ? 'Lớp đang hoạt động' : 'Lớp học toàn hệ thống';
    const describe = row => `${brief(row.name)} · khối ${row.grade ?? 'chưa đặt'} · ${brief(row.school_year || 'chưa đặt năm học')}` +
      `${row.subject ? ` · môn ${brief(row.subject)}` : ''}` +
      `${row.owner_name ? ` · giáo viên ${brief(row.owner_name)}` : ''} · ${row.member_count} học sinh${row.locked ? ' · đã khóa' : ''}`;
    return {sources:[],answer:operation === 'count' ? countAnswer(title,rows.length) : listAnswer(title,rows,describe)};
  }
  if (entity === 'admin_content') return {sources:[],answer:
    `Học liệu toàn hệ thống: ${content.courses || 0} khóa học, ${content.lessons || 0} bài học và ${content.assignments || 0} bài tập.`};
  if (entity === 'school_catalog') {
    const selected = filter === 'grades' ? d.schoolCatalog.grades.map(grade => ({label:`Khối ${grade}`})) :
      filter === 'classes' ? d.schoolCatalog.classes.map(row => ({label:`${row.name} · khối ${row.grade}`})) :
      filter === 'subjects' ? d.schoolCatalog.subjects.map(name => ({label:name})) :
      [
        ...d.schoolCatalog.grades.map(grade => ({label:`Khối ${grade}`})),
        ...d.schoolCatalog.classes.map(row => ({label:`${row.name} · khối ${row.grade}`})),
        ...d.schoolCatalog.subjects.map(name => ({label:`Môn ${name}`})),
      ];
    const title = filter === 'grades' ? 'Khối lớp' : filter === 'classes' ? 'Mã lớp' : filter === 'subjects' ? 'Môn học' : 'Danh mục trường';
    return {sources:[],answer:operation === 'count' ? countAnswer(title,selected.length) : listAnswer(title,selected,row => row.label)};
  }
  if (entity === 'admin_audit') return {sources:[],answer:countAnswer('Nhật ký quản trị',d.adminAuditCount)};
  if (entity === 'user_feedback') return {sources:[],answer:countAnswer('Góp ý đã nhận',d.feedbackCount)};
  return {status:'clarify',answer:'Mình chưa xác định được dữ liệu quản trị cần tra cứu.'};
}

function settingsSummary(row) {
  const fields = [
    ['sequential_unlock','Mở bài theo thứ tự'],
    ['lesson_unlock_mastery_threshold','Ngưỡng nắm vững để mở bài'],
    ['gap_open_threshold','Ngưỡng mở lỗ hổng'],
    ['gap_close_threshold','Ngưỡng đóng lỗ hổng'],
    ['mastery_need_threshold','Ngưỡng cần ôn'],
    ['mastery_good_threshold','Ngưỡng vững'],
    ['recommendation_review_threshold','Ngưỡng gợi ý ôn lại'],
    ['recommendation_advanced_threshold','Ngưỡng hoạt động nâng cao'],
    ['practice_review_question_count','Số câu ôn lại'],
    ['practice_targeted_question_count','Số câu luyện tập có mục tiêu'],
    ['practice_advanced_question_count','Số câu hoạt động nâng cao'],
  ];
  return fields.filter(([key]) => row[key] != null)
    .map(([key,label]) => {
      const value = typeof row[key] === 'boolean' ? (row[key] ? 'Có' : 'Không') :
        key.includes('threshold') ? `${Math.round(Number(row[key]) * 100)}%` : row[key];
      return `${label}: ${value}`;
    }).join('\n');
}

function optionSummary(options) {
  if (!Array.isArray(options)) return '';
  return options.slice(0,6).map((value,index) => {
    const text = typeof value === 'string' ? value : value?.text || value?.label || '';
    return text ? `${index+1}. ${brief(text,70)}` : '';
  }).filter(Boolean).join(' · ');
}

export async function query(db, d, p) {
  const plan = p.plan;
  if (!validQueryPlan(plan,d.actor)) {
    return {status:'clarify',answer:'Mình chưa xác định được loại dữ liệu hoặc cách thống kê. Thầy/cô/em có thể hỏi cụ thể hơn về bài học, bài tập, câu hỏi, tiến độ hoặc thông báo.'};
  }
  const {entity,operation,filter} = plan;
  const scopedActions = (page,arg = {}) =>
    d.accountQuery && !d.queryContextMatches ? [] : [action(page,arg)];
  if (entity === 'system_reference') {
    const rows = systemReference(filter);
    if (!rows.length) return {status:'clarify',answer:'Mình chưa có mục quy tắc hệ thống phù hợp để trả lời câu hỏi này.'};
    return {sources:['home'],actions:d.actor.admin ? [] : [action('userGuide')],
      answer:`Quy tắc EducMind (${filter}):\n${rows.map((fact,index) => `${index+1}. ${fact}`).join('\n')}`};
  }
  if (entity === 'account_profile') {
    const [profile] = await db.select('profiles','full_name,role',{id:d.actor.id});
    if (!profile) return {status:'partial',sources:['home'],answer:'Mình chưa đọc được hồ sơ tài khoản hiện tại.'};
    const roles = {STUDENT:'học sinh',TEACHER:'giáo viên',ADMIN:'quản trị viên'};
    return {sources:['home'],actions:d.actor.admin ? [] : [action('home')],
      answer:`Tài khoản hiện tại: ${brief(profile.full_name || 'Chưa đặt tên')} · ${roles[profile.role] || 'chưa xác định vai trò'}.`};
  }
  if (entity === 'class_overview') {
    const {topics,lessons,assignments,actor} = d;
    const countStatus = (rows,status) => rows.filter(row => row.status === status).length;
    const content = actor.teacher
      ? `${topics.length} chủ đề (${countStatus(topics,'PUBLISHED')} đã xuất bản, ${countStatus(topics,'DRAFT')} bản nháp); ` +
        `${lessons.length} bài học (${countStatus(lessons,'PUBLISHED')} đã xuất bản, ${countStatus(lessons,'DRAFT')} bản nháp); ` +
        `${assignments.length} bài tập (${countStatus(assignments,'PUBLISHED')} đã giao, ${countStatus(assignments,'DRAFT')} bản nháp).`
      : `${topics.length} chủ đề; ${lessons.length} bài học đã xuất bản ` +
        `(${lessons.filter(lesson => lesson.open).length} đã mở, ${lessons.filter(lesson => !lesson.open).length} đang khóa); ` +
        `${assignments.length} bài tập đã giao ` +
        `(${assignments.filter(assignment => assignment.open).length} có thể mở, ` +
        `${assignments.filter(assignment => !assignment.open).length} đang khóa).`;
    return {sources:['classes','lessons','assignments'],
      actions:[action(actor.teacher ? 'content' : 'lessons'),action('assignments')],
      answer:`Lớp ${brief(actor.classroom.name)} · ${brief(actor.course.title)} hiện có: ${content}`};
  }
  if (d.queryScopeError) return {status:'clarify',sources:['classes'],
    answer:d.queryScopeError};
  if (entity === 'schedule') {
    const items = [];
    const submissions = d.submissions;
    for (const assignment of d.assignments) {
      const submitted = submissions.filter(row => row.assignment_id === assignment.id);
      const waiting = submitted.filter(row => !row.graded_at).length;
      const due = Date.parse(assignment.due_at);
      const hasDueDate = Number.isFinite(due);
      if (waiting) items.push({
        at:hasDueDate ? due : d.now,hasDueDate,title:`Chờ đánh giá · ${assignment.title}`,
        detail:`${waiting} bài nộp${hasDueDate ? '' : ' · chưa đặt hạn'}`,className:assignment.class_name,
      });
      if (assignment.status === 'PUBLISHED' && due > d.now && due <= d.now + 7 * 86400000)
        items.push({
          at:due,hasDueDate:true,title:`Hạn bài tập · ${assignment.title}`,
          detail:`hạn ${d.cal.label(due)}`,className:assignment.class_name,
        });
    }
    for (const classroom of d.queryClasses) {
      const assignmentDrafts = d.assignments.filter(row => row.class_id === classroom.id && row.status === 'DRAFT').length;
      const lessonDrafts = d.lessons.filter(row => row.class_id === classroom.id && row.status === 'DRAFT').length;
      const count = assignmentDrafts + lessonDrafts;
      if (count) items.push({
        at:d.now,hasDueDate:true,title:'Hoàn thiện nội dung còn nháp',
        detail:`${count} bài tập hoặc bài học`,className:classroom.name,
      });
    }
    const selected = items.filter(item => {
      const day = item.hasDueDate ? d.cal.key(item.at) : '';
      const distance = item.at - d.now;
      return filter === 'today' ? item.hasDueDate && day === d.cal.today
        : filter === 'next_7_days' ? distance >= 0 && distance <= 7 * 86400000
          : true;
    }).sort((a,b) => a.at-b.at || a.title.localeCompare(b.title));
    const period = filter === 'today' ? 'hôm nay' : filter === 'next_7_days' ? '7 ngày tới' : 'toàn bộ lịch việc';
    const header = `Lịch việc ${period} (${selected.length} mục)`;
    const details = lines(selected,row =>
      `${row.hasDueDate ? d.cal.label(row.at) : 'Chưa đặt hạn'} · ${brief(row.className)} · ${brief(row.title)} · ${row.detail}`);
    return {sources:['schedule'],answer:`${header}:\n${details || 'Không có việc theo lịch trong khoảng này.'}` +
      '\nLịch này được tổng hợp từ hạn bài tập, bài nộp chờ đánh giá và nội dung nháp; hệ thống không lưu thời khóa biểu riêng.'};
  }
  if (entity === 'practice_content_alerts') {
    const count = await db.practiceContentAlertCount(d.actor.classroom.id);
    return {sources:['recommend'],actions:[action('recommend')],
      answer:countAnswer('Cảnh báo thiếu câu hỏi phù hợp trong lớp',count)};
  }
  if (entity === 'practice_plans') {
    const plans = d.practicePlans;
    const total = plans[0]?.total_count || 0;
    const title = 'Kế hoạch luyện tập thích ứng';
    if (operation === 'count') return {sources:['recommend'],actions:[action('recommend')],answer:countAnswer(title,total)};
    const visible = plans.map(row =>
      `${row.student_name ? `${brief(row.student_name)} · ` : ''}${brief(row.lesson_title)} · ${row.objective_code} · ${row.activity_kind} · ${row.question_count} câu · ${row.recommendation_status.toLowerCase()}`);
    return {sources:['recommend'],actions:[action('recommend')],
      answer:`${title} (${total} mục):\n${visible.length ? visible.map(line => `• ${line}`).join('\n') : 'Chưa có kế hoạch nào trong phạm vi này.'}` +
        `${total > visible.length ? `\nCòn ${total-visible.length} mục.` : ''}`};
  }
  if (d.actor.admin) return adminQuery(db,d,plan);
  let rows = [];
  let title = '';

  if (entity === 'classes') {
    if (d.actor.teacher) {
      rows = await db.select('classes','id,name,grade,school_year,admin_locked',{owner_teacher_id:d.actor.id});
    } else {
      const memberships = await db.select('class_members','class_id',{student_id:d.actor.id});
      const ids = memberships.map(row => row.class_id);
      rows = ids.length ? await db.select('classes','id,name,grade,school_year,admin_locked',{id:ids}) : [];
    }
    const classIds = rows.map(row => row.id);
    const courses = classIds.length ? await db.select('courses','class_id,title',{class_id:classIds}) : [];
    const subjects = new Map(courses.map(course => [course.class_id,course.title]));
    title = 'Lớp học của tài khoản hiện tại';
    if (operation === 'list') return {sources:['classes'],actions:[action('classes')],answer:listAnswer(title,rows,row =>
      `${brief(row.name)}${row.grade ? ` · khối ${row.grade}` : ''}${row.school_year ? ` · ${brief(row.school_year)}` : ''}` +
      `${subjects.has(row.id) ? ` · môn ${brief(subjects.get(row.id))}` : ''}${row.admin_locked ? ' · đang khóa' : ''}`)};
  } else if (entity === 'courses') {
    rows = d.accountQuery ? d.queryCourses : await db.select('courses','id,title,description',{class_id:d.actor.classroom.id});
    title = `Khóa học trong lớp ${d.queryClassName || d.actor.classroom.name}`;
    if (operation === 'list') return {sources:['classes'],actions:scopedActions('classes'),answer:listAnswer(title,rows,row =>
      `${brief(row.title)}${row.description ? ` · ${brief(row.description,100)}` : ''}`)};
  } else if (entity === 'content_sharing') {
    rows = d.shares;
    title = `Cấu hình chia sẻ nội dung từ lớp ${d.actor.classroom.name}`;
    if (operation === 'list') {
      const names = new Map(d.shareClasses.map(row => [row.id,row.name]));
      return {sources:['classes'],actions:[action('classes')],answer:listAnswer(title,rows,row =>
        `${brief(names.get(row.target_class_id) || 'Lớp nhận')} · chia sẻ ${row.enabled ? 'bật' : 'tắt'} ` +
        `(thư mục ${row.share_learning_folder ? 'bật' : 'tắt'}, bài tập ${row.share_assignments ? 'bật' : 'tắt'}, câu hỏi ${row.share_questions ? 'bật' : 'tắt'})`)};
    }
  } else if (entity === 'content_sharing_items') {
    const itemLabels = new Map();
    for (const row of d.topics) itemLabels.set(`TOPIC:${row.id}`,row.title);
    for (const row of d.lessons) itemLabels.set(`LESSON:${row.id}`,row.title);
    for (const row of d.objectives) itemLabels.set(`OBJECTIVE:${row.id}`,row.code);
    for (const row of d.resources) itemLabels.set(`RESOURCE:${row.id}`,row.file_name);
    for (const row of d.assignments) itemLabels.set(`ASSIGNMENT:${row.id}`,row.title);
    for (const row of d.questionBank) itemLabels.set(`QUESTION:${row.id}`,row.content);
    const mapped = d.shareItems.map(row => {
      const setting = d.shareItemSettings.find(item =>
        item.share_id === row.share_id && item.item_type === row.item_type && item.source_id === row.source_id);
      return {...row,enabled:setting?.enabled ?? true};
    });
    rows = filterState(mapped,filter);
    title = 'Mục nội dung được chia sẻ riêng';
    if (operation === 'list') return {sources:['classes'],actions:[action('classes')],answer:listAnswer(title,rows,row =>
      `${row.item_type.toLowerCase()} · ${brief(itemLabels.get(`${row.item_type}:${row.source_id}`) || 'Nội dung')} · ${row.enabled ? 'bật' : 'tắt'}`)};
    return {sources:['classes'],actions:[action('classes')],answer:countAnswer(title,rows.length)};
  } else if (entity === 'class_invites') {
    rows = d.invites.map(row => ({...row,status:row.revoked_at ? 'REVOKED' :
      row.expires_at && Date.parse(row.expires_at) <= d.now ? 'EXPIRED' : 'ACTIVE',now:d.now}));
    rows = filterState(rows,filter);
    title = 'Mã mời lớp (chỉ trạng thái, không gồm mã)';
    if (operation === 'list') return {sources:['classes'],actions:[action('classes')],answer:listAnswer(title,rows,row =>
      `${row.status === 'REVOKED' ? 'đã thu hồi' : row.status === 'EXPIRED' ? 'đã hết hạn' : 'đang hiệu lực'}` +
      `${row.created_at ? ` · tạo ${d.cal.label(Date.parse(row.created_at))}` : ''}` +
      `${row.expires_at ? ` · hết hạn ${d.cal.label(Date.parse(row.expires_at))}` : ' · không đặt ngày hết hạn'}`)};
    return {sources:['classes'],actions:[action('classes')],answer:countAnswer(title,rows.length)};
  } else if (entity === 'topics') {
    rows = filterStatus(d.topics,filter);
    title = 'Chủ đề trong khóa học đang chọn';
    if (operation === 'list') return {sources:['content'],actions:scopedActions(d.actor.teacher ? 'content' : 'lessons'),answer:listAnswer(title,rows,row =>
      `${brief(row.title)}${row.description ? ` · ${brief(row.description,100)}` : ''}`)};
    if (filter === 'all' && d.actor.teacher) {
      const published = rows.filter(row => row.status === 'PUBLISHED').length;
      return {sources:['content'],actions:[action('content')],answer:`Tổng ${rows.length} chủ đề: ${published} đã xuất bản, ${rows.length-published} bản nháp.`};
    } else if (filter === 'all') {
      return {sources:['content'],actions:[action('lessons')],answer:countAnswer(title,rows.length)};
    }
  } else if (entity === 'lessons') {
    rows = filterStatus(d.lessons,filter);
    if (filter === 'unlocked') rows = rows.filter(row => row.open);
    if (filter === 'locked') rows = rows.filter(row => !row.open);
    title = filter === 'unlocked' ? 'Bài học đã mở' : filter === 'locked' ? 'Bài học đang khóa' : 'Bài học trong khóa học đang chọn';
    if (operation === 'list') {
      const byId = new Map(d.topics.map(topic => [topic.id,topic.title]));
      return {sources:['lessons'],actions:scopedActions(d.actor.teacher ? 'content' : 'lessons'),answer:listAnswer(title,rows,row =>
        `${brief(row.title)} · ${brief(byId.get(row.topic_id) || 'Chủ đề')} · ${row.open ? 'đã mở' : 'đang khóa'}` +
        `${row.description ? ` · ${brief(row.description,100)}` : ''}`)};
    }
    if (filter === 'all') {
      if (d.actor.teacher) {
        const published = rows.filter(row => row.status === 'PUBLISHED').length;
        return {sources:['lessons'],actions:[action('content')],answer:`Tổng ${rows.length} bài học: ${published} đã xuất bản, ${rows.length-published} bản nháp.`};
      }
      const unlocked = rows.filter(row => row.open).length;
      return {sources:['lessons'],actions:[action('lessons')],answer:`Có ${rows.length} bài học đã xuất bản trong khóa học: ${unlocked} bài đã mở và ${rows.length-unlocked} bài đang khóa.`};
    }
  } else if (entity === 'objectives') {
    rows = d.objectives;
    title = d.actor.teacher ? 'Mục tiêu học tập trong khóa học đang chọn' : 'Mục tiêu thuộc các bài học đã mở';
    if (operation === 'list') return {sources:['progress'],actions:scopedActions('progress'),answer:listAnswer(title,rows,row => `${row.code} · ${brief(row.description)}`)};
  } else if (entity === 'assignments') {
    rows = filterStatus(d.assignments,filter);
    if (filter === 'available') rows = rows.filter(row => row.open);
    if (filter === 'locked') rows = rows.filter(row => !row.open);
    title = d.queryClassName ? `Bài tập lớp ${d.queryClassName}` : filter === 'available' ? 'Bài tập có thể mở' : filter === 'locked' ? 'Bài tập đang khóa' :
      filter === 'published' ? 'Bài tập đã xuất bản' : filter === 'draft' ? 'Bài tập bản nháp' : 'Bài tập trong khóa học đang chọn';
    if (operation === 'list') return {sources:['assignments'],actions:scopedActions('assignments'),answer:listAnswer(title,rows,row => {
      const linked = d.links.filter(link => link.assignment_id === row.id)
        .map(link => d.objectives.find(objective => objective.id === link.objective_id)?.code).filter(Boolean);
      return `${brief(row.title)} · ${row.status === 'PUBLISHED' ? 'đã xuất bản' : 'bản nháp'}` +
        `${row.due_at ? ` · hạn ${d.cal.label(Date.parse(row.due_at))}` : ''}` +
        `${row.description ? ` · ${brief(row.description,90)}` : ''}` +
        `${row.max_score ? ` · tối đa ${row.max_score} điểm` : ''}` +
        `${linked.length ? ` · mục tiêu ${linked.join(', ')}` : ''}`;
    })};
    if (filter === 'all' && d.actor.teacher) {
      const published = rows.filter(row => row.status === 'PUBLISHED').length;
      return {sources:['assignments'],actions:[action('assignments')],answer:`Tổng ${rows.length} bài tập: ${published} đã xuất bản, ${rows.length-published} bản nháp.`};
    } else if (filter === 'all') return {sources:['assignments'],actions:[action('assignments')],answer:countAnswer(title,rows.length)};
  } else if (entity === 'assignment_objectives') {
    const links = d.links.map(link => ({
      assignment:d.assignments.find(item => item.id === link.assignment_id),
      objective:d.objectives.find(item => item.id === link.objective_id),
    })).filter(row => row.assignment && row.objective);
    title = 'Liên kết mục tiêu với bài tập';
    if (operation === 'list') return {sources:['assignments'],actions:scopedActions('assignments'),answer:listAnswer(title,links,row =>
      `${brief(row.assignment.title)} · ${row.objective.code} · ${brief(row.objective.description,80)}`)};
    return {sources:['assignments'],actions:scopedActions('assignments'),answer:countAnswer(title,links.length)};
  } else if (entity === 'assignment_questions') {
    const scope = resolveAssignment(d,p,d.assignments,true);
    if (scope.reply) return scope.reply;
    const assignment = scope.item;
    if (!d.actor.teacher && !assignment.open) return blocked();
    const count = await db.assignmentQuestionCount(assignment.id,d.actor.teacher);
    if (count === null) return {status:'partial',sources:['assignments'],
      answer:`Bài “${brief(assignment.title)}” chưa mở nên mình chưa thể xác nhận số câu hỏi.`};
    if (operation === 'list') {
      const rows = await db.assignmentQuestions(assignment.id,d.actor.teacher);
      return {sources:['assignments'],ref:{assignmentId:assignment.id},actions:scopedActions('assignments',{id:assignment.id}),
        answer:listAnswer(`Câu hỏi trong bài “${brief(assignment.title)}”`,rows,row =>
          `${row.display_order}. ${brief(row.content,120)} · ${row.kind}${row.difficulty ? ` · ${row.difficulty}` : ''}` +
          `${optionSummary(row.options) ? ` · ${optionSummary(row.options)}` : ''}`)};
    }
    return {sources:['assignments'],ref:{assignmentId:assignment.id},actions:scopedActions('assignments',{id:assignment.id}),
      answer:`Bài “${brief(assignment.title)}” có ${count} câu hỏi.`};
  } else if (entity === 'question_bank') {
    title = `Câu hỏi trong ngân hàng${d.queryClassName ? ` · lớp ${d.queryClassName}` : ' của khóa học đang chọn'}`;
    if (operation === 'count') {
      const count = d.accountQuery ? await db.count('questions',{course_id:d.queryCourseIds,deleted_at:null})
        : await db.count('questions',{course_id:d.actor.course.id,deleted_at:null});
      return {sources:['content'],actions:scopedActions('content'),answer:countAnswer(title,count)};
    }
    return {sources:['content'],actions:scopedActions('content'),answer:listAnswer(title,d.questionBank,row =>
      `${brief(row.content,120)} · ${row.kind} · ${row.difficulty}${optionSummary(row.options) ? ` · ${optionSummary(row.options)}` : ''}`)};
  } else if (entity === 'lesson_question_bank') {
    const selected = resolveLesson(d,p,true);
    if (selected.reply) return selected.reply;
    const objectiveIds = new Set(d.objectives.filter(row => row.lesson_id === selected.lesson.id).map(row => row.id));
    const linkedQuestionIds = new Set(d.questionObjectives
      .filter(row => objectiveIds.has(row.objective_id)).map(row => row.question_id));
    rows = d.questionBank.filter(row => linkedQuestionIds.has(row.id));
    title = `Câu hỏi trong ngân hàng cho ${brief(selected.lesson.title)}`;
    if (operation === 'count') return {sources:['content'],actions:scopedActions('content'),answer:countAnswer(title,rows.length)};
    return {sources:['content'],actions:scopedActions('content'),answer:listAnswer(title,rows,row =>
      `${brief(row.content,120)} · ${row.kind} · ${row.difficulty}${optionSummary(row.options) ? ` · ${optionSummary(row.options)}` : ''}`)};
  } else if (entity === 'question_objectives') {
    const byId = new Map(d.questionBank.map(row => [row.id,row]));
    rows = d.questionObjectives.map(row => ({question:byId.get(row.question_id),objective:d.objectives.find(o => o.id === row.objective_id)}))
      .filter(row => row.question && row.objective);
    title = 'Liên kết câu hỏi với mục tiêu';
    if (operation === 'list') return {sources:['content'],actions:scopedActions('content'),answer:listAnswer(title,rows,row =>
      `${brief(row.question.content,90)} · ${row.objective.code}`)};
    const count = await db.count('question_objectives',{question_id:d.questionIds});
    return {sources:['content'],actions:scopedActions('content'),answer:countAnswer(title,count)};
  } else if (entity === 'resources') {
    rows = d.resources;
    title = 'Tài liệu đính kèm trong khóa học đang chọn';
    if (operation === 'list') return {sources:['content'],actions:scopedActions(d.actor.teacher ? 'content' : 'lessons'),answer:listAnswer(title,rows,row =>
      `${brief(row.file_name)} · ${row.kind}${row.file_size_bytes ? ` · ${Math.ceil(row.file_size_bytes/1024)} KB` : ''}`)};
  } else if (entity === 'class_roster') {
    rows = d.students;
    title = `Học sinh trong lớp ${d.actor.classroom.name}`;
    if (operation === 'list') return {sources:['classes'],actions:[action('classes')],answer:listAnswer(title,rows,row =>
      `${brief(row.name)}${row.joined_at ? ` · tham gia ${d.cal.label(Date.parse(row.joined_at))}` : ''}`)};
  } else if (entity === 'submissions') {
    const selected = resolveAssignment(d,p,d.assignments);
    if (selected.reply) return selected.reply;
    const assignments = selected.item ? [selected.item] : d.assignments;
    let entries = [];
    for (const assignment of assignments) {
      const submitted = d.submissions.filter(row => row.assignment_id === assignment.id);
      const enrolled = d.students.filter(student => !student.class_id || student.class_id === assignment.class_id);
      if (filter === 'missing') {
        const submittedIds = new Set(submitted.map(row => row.student_id));
        entries.push(...enrolled.filter(student => !submittedIds.has(student.id))
          .map(student => ({assignment,student,submitted:false})));
      } else {
        entries.push(...submitted.map(row => ({assignment,student:d.students.find(s =>
          s.id === row.student_id && (!s.class_id || s.class_id === assignment.class_id)),submitted:true,...row})));
      }
    }
    entries = filterState(entries,filter);
    title = filter === 'missing' ? 'Bài chưa nộp' : filter === 'waiting' ? 'Bài nộp chờ đánh giá' :
      filter === 'graded' ? 'Bài nộp đã đánh giá' : 'Bài nộp';
    if (operation === 'count') return {sources:['assignments'],actions:scopedActions('assignments'),
      answer:countAnswer(selected.item ? `${title} · ${brief(selected.item.title)}` : title,entries.length)};
    if (!selected.item) {
      const groups = assignments.map(assignment => ({
        title:assignment.title,
        rows:entries.filter(row => row.assignment.id === assignment.id),
      })).filter(group => group.rows.length);
      return {sources:['assignments'],actions:scopedActions('assignments'),answer:listAnswer(title,groups,group =>
        `${brief(group.title)}${group.rows[0]?.assignment.class_name ? ` · lớp ${brief(group.rows[0].assignment.class_name)}` : ''} · ${group.rows.length} ${filter === 'missing' ? 'chưa nộp' : 'bài nộp'}`)};
    }
    return {sources:['assignments'],ref:{assignmentId:selected.item.id},actions:scopedActions('assignments',{id:selected.item.id,detailTab:'submissions'}),
      answer:listAnswer(`${title} · ${brief(selected.item.title)}`,entries,row =>
        `${brief(row.student?.name || 'Học sinh')} · ${filter === 'missing' ? 'chưa nộp' :
          row.graded_at ? `đã đánh giá · ${row.correct_count ?? 0}/${row.evaluated_count ?? 0} câu đúng` : 'đã nộp · chờ đánh giá'}`)};
  } else if (entity === 'submission_answers') {
    const selected = resolveAssignment(d,p,d.assignments);
    if (selected.reply) return selected.reply;
    const assignmentIds = new Set((selected.item ? [selected.item] : d.assignments).map(row => row.id));
    const answers = d.assignmentAnswers.filter(answer => {
      const submission = d.submissions.find(row => row.id === answer.submission_id);
      return submission && assignmentIds.has(submission.assignment_id);
    });
    rows = filterState(answers,filter);
    title = filter === 'correct' ? 'Câu trả lời được chấm đúng' : filter === 'incorrect' ? 'Câu trả lời được chấm sai' : 'Câu trả lời đã được chấm';
    const result = operation === 'count' ? countAnswer(title,rows.length) :
      listAnswer(title,[{count:rows.filter(row => row.is_correct === true).length,label:'đúng'},
        {count:rows.filter(row => row.is_correct === false).length,label:'sai'},
        {count:rows.filter(row => row.is_correct == null).length,label:'chưa chấm'}].filter(row => row.count),
      row => `${row.count} câu ${row.label}`);
    return {sources:['assignments'],actions:scopedActions('assignments'),answer:result};
  } else if (entity === 'learning_evidence') {
    let evidence = filterState(d.evidence,filter);
    if (d.actor.teacher) {
      const selectedStudent = resolveStudent(d,p);
      if (selectedStudent.reply) return selectedStudent.reply;
      if (selectedStudent.student) evidence = evidence.filter(row => row.student_id === selectedStudent.student.id);
    }
    rows = evidence.map(row => ({
      ...row,student:d.students.find(s => s.id === row.student_id),
      objective:d.objectives.find(o => o.id === row.objective_id),
    })).filter(row => row.objective);
    title = 'Bằng chứng học tập';
    if (operation === 'count') return {sources:['progress'],actions:scopedActions('progress'),answer:countAnswer(title,rows.length)};
    return {sources:['progress'],actions:scopedActions('progress'),answer:listAnswer(title,rows,row =>
      `${d.actor.teacher ? `${brief(row.student?.name || 'Học sinh')} · ` : ''}${row.objective.code} · ${row.source_type === 'PRACTICE' ? 'luyện tập' : 'bài tập'} · ${Math.round(row.score * 100)}%`)};
  } else if (entity === 'knowledge_gaps') {
    let gaps = filterState(d.allGaps,filter);
    if (d.actor.teacher) {
      const selectedStudent = resolveStudent(d,p);
      if (selectedStudent.reply) return selectedStudent.reply;
      if (selectedStudent.student) gaps = gaps.filter(row => row.student_id === selectedStudent.student.id);
    }
    rows = gaps.map(row => ({...row,student:d.students.find(s => s.id === row.student_id),objective:d.objectives.find(o => o.id === row.objective_id)}))
      .filter(row => row.objective);
    title = 'Lỗ hổng kiến thức';
    if (operation === 'count') return {sources:['gaps'],actions:scopedActions('gaps'),answer:countAnswer(title,rows.length)};
    return {sources:['gaps'],actions:scopedActions('gaps'),answer:listAnswer(title,rows,row =>
      `${d.actor.teacher ? `${brief(row.student?.name || 'Học sinh')} · ` : ''}${row.objective.code} · ${row.status.toLowerCase()}`)};
  } else if (entity === 'recommendations') {
    let recommendations = filterState(d.allRecommendations,filter);
    if (d.actor.teacher) {
      const selectedStudent = resolveStudent(d,p);
      if (selectedStudent.reply) return selectedStudent.reply;
      if (selectedStudent.student) recommendations = recommendations.filter(row => row.student_id === selectedStudent.student.id);
    }
    rows = recommendations.map(row => ({...row,student:d.students.find(s => s.id === row.student_id),objective:d.objectives.find(o => o.id === row.objective_id)}));
    title = 'Gợi ý học tập';
    if (operation === 'count') return {sources:['recommend'],actions:scopedActions('recommend'),answer:countAnswer(title,rows.length)};
    return {sources:['recommend'],actions:scopedActions('recommend'),answer:listAnswer(title,rows,row =>
      `${d.actor.teacher ? `${brief(row.student?.name || 'Học sinh')} · ` : ''}${row.objective?.code || 'Lớp học'} · ${row.kind} · ${row.status.toLowerCase()}`)};
  } else if (entity === 'practice_sessions') {
    let sessions = filterState(d.sessions,filter);
    if (d.actor.teacher) {
      const selectedStudent = resolveStudent(d,p);
      if (selectedStudent.reply) return selectedStudent.reply;
      if (selectedStudent.student) sessions = sessions.filter(row => row.student_id === selectedStudent.student.id);
    }
    rows = sessions.map(row => ({...row,student:d.students.find(s => s.id === row.student_id),objective:d.objectives.find(o => o.id === row.objective_id)}));
    title = 'Phiên luyện tập';
    if (operation === 'count') return {sources:['recommend'],actions:scopedActions('recommend'),answer:countAnswer(title,rows.length)};
    return {sources:['recommend'],actions:scopedActions('recommend'),answer:listAnswer(title,rows,row =>
      `${d.actor.teacher ? `${brief(row.student?.name || 'Học sinh')} · ` : ''}${row.objective?.code || 'Mục tiêu'} · ${row.correct_count}/${row.question_count} câu đúng · ${row.status.toLowerCase()}`)};
  } else if (entity === 'practice_attempts') {
    rows = filterState(d.attempts,filter);
    title = filter === 'graded' ? 'Lượt làm lại đã chấm' : filter === 'waiting' ? 'Lượt làm lại đang chờ chấm' : 'Lượt làm lại bài tập';
    if (operation === 'count') return {sources:['assignments'],actions:[action('assignments')],answer:countAnswer(title,rows.length)};
    return {sources:['assignments'],actions:[action('assignments')],answer:listAnswer(title,rows,row =>
      `${brief(d.assignments.find(item => item.id === row.assignment_id)?.title || 'Bài tập')} · lần ${row.practice_attempt_number}` +
      `${row.graded_at ? ` · ${row.correct_count ?? 0}/${row.evaluated_count ?? 0} câu đúng` : ' · đang chờ chấm'}`)};
  } else if (entity === 'notifications') {
    const summary = await db.notifications(filter === 'unread');
    const count = filter === 'unread' ? summary.unread : summary.total;
    title = filter === 'unread' ? 'Thông báo chưa đọc' : 'Thông báo';
    if (operation === 'list') {
      rows = summary.rows.filter(row => filter === 'unread' ? !row.is_read : true);
      return {sources:['home'],actions:[action('home',{panel:'notifications'})],answer:`${countAnswer(title,count)}\n${rows.length
        ? lines(rows,row => `${brief(row.title)} · ${brief(row.content,100)} · ${d.cal.label(Date.parse(row.created_at))}`)
        : 'Không có thông báo gần đây trong phạm vi này.'}`};
    }
    return {sources:['home'],actions:[action('home',{panel:'notifications'})],answer:countAnswer(title,count)};
  } else if (entity === 'learning_settings') {
    const [row] = d.courseSettings;
    const answer = row && settingsSummary(row);
    return {sources:['content'],actions:[action('content')],answer:answer || 'Mình chưa đọc được cấu hình học tập của khóa học.'};
  }

  return {sources:[sourceFor[entity]],actions:[action(sourceFor[entity])],answer:countAnswer(title,rows.length)};
}
