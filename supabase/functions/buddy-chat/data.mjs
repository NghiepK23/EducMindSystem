// Cả bản cục bộ lẫn Edge dùng danh sách cột và ràng buộc phạm vi này. Không đọc đề hoặc đáp án.
import {BuddyError, requireAccess} from './contract.mjs';
import {normalize} from '../../../js/buddy/common.mjs';

export async function identify(db) {
  const [profile] = await db.select('profiles', 'id,role,account_locked', {id:db.userId});
  requireAccess(profile?.id === db.userId && profile.account_locked === false && ['STUDENT','TEACHER','ADMIN'].includes(profile.role));
  return {id:db.userId, teacher:profile.role === 'TEACHER', admin:profile.role === 'ADMIN'};
}

export async function authorize(db, user, context) {
  if (user.admin) return {...user,classroom:null,course:null};
  const {classId, courseId} = context;
  const [classrooms, courses, members] = await Promise.all([
    db.select('classes', 'id,name,grade,admin_locked,owner_teacher_id', {id:classId, deleted_at:null}),
    db.select('courses', 'id,class_id,title,sequential_unlock,mastery_need_threshold,mastery_good_threshold', {id:courseId, class_id:classId, deleted_at:null}),
    user.teacher ? [] : db.select('class_members', 'student_id', {class_id:classId,student_id:user.id}),
  ]);
  const classroom = classrooms[0], course = courses[0];
  requireAccess(classroom?.id === classId && classroom.admin_locked === false && course?.id === courseId && course.class_id === classId);
  requireAccess(user.teacher ? classroom.owner_teacher_id === user.id : members.some(m => m.student_id === user.id));
  return {...user, classroom, course};
}

const ids = rows => rows.map(row => row.id);
const has = (rows, id) => rows.some(row => row.id === id);
const published = (actor, filters) => actor.teacher ? filters : {...filters,status:'PUBLISHED'};
const byOrder = (a,b) => a.display_order - b.display_order || Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id);
const submissionIntents = ['work','result','trend','practice','unlock','study_plan','overview','support','learner','waiting','submission_rate'];
const resourceStopWords = new Set('la gi la cua va voi trong tren duoi ve vi sao cho em minh thay co giai thich noi dung bai hoc slide slides nay file tep tai lieu trang nhung nao trinh bay'.split(' '));
export const isLessonObjectiveQuestion = message => /\b(muc tieu|yeu cau can dat)\b/.test(normalize(message));
export const resourceTerms = message => [...new Set(normalize(message).split(' ')
  .filter(term => (term.length > 1 || /^\d{1,3}$/.test(term)) && !resourceStopWords.has(term)))].slice(0,10);

// Tách tên bài để phân giải “Bài 2” khỏi nội dung. Chỉ đọc mô tả sau khi xác nhận được mở.
async function readLessons(db, actor, intent, queryPlan, input) {
  const filter = published(actor, {course_id:actor.course.id,deleted_at:null});
  const [topics, rows, states] = await Promise.all([
    db.select('course_topics','id,title,description,status,display_order,created_at',filter),
    db.select('lessons','id,topic_id,title,status,display_order,created_at',filter),
    actor.teacher ? [] : db.unlocks(actor.course.id),
  ]);
  const sorted = topics.sort(byOrder);
  const lessons = sorted.flatMap(topic => rows.filter(l => l.topic_id === topic.id).sort(byOrder)).map(l => {
    const state = states.find(row => row.lesson_id === l.id);
    const open = actor.teacher || state?.unlocked === true;
    return {...l, open, state};
  });
  const permitted = ids(lessons.filter(l => l.open));
  const classOverview = intent === 'query' && queryPlan?.entity === 'class_overview';
  const labels = ['mastery','gaps','practice','study_plan','learner','review','explain','query'].includes(intent) && !classOverview;
  const [objectives, descriptions] = await Promise.all([
    db.select('learning_objectives',labels ? 'id,lesson_id,code,description' : 'id,lesson_id',{lesson_id:permitted}),
    ['explain','query'].includes(intent) && !classOverview ? db.select('lessons','id,description',{...filter,id:permitted}) : [],
  ]);
  for (const lesson of lessons) lesson.description = descriptions.find(l => l.id === lesson.id)?.description || '';
  if (labels) objectives.sort((a,b) => a.code.localeCompare(b.code));
  let resourceChunks = [];
  if (intent === 'explain' && !isLessonObjectiveQuestion(input.message)
      && typeof db.searchResourceChunks === 'function') {
    const topicById = new Map(topics.map(topic => [topic.id,topic]));
    let lessonIds = lessons.filter(lesson => lesson.open && lesson.status === 'PUBLISHED'
      && topicById.get(lesson.topic_id)?.status === 'PUBLISHED').map(lesson => lesson.id);
    const selectedLesson = input.context.lessonId || (input.refs || []).find(ref => ref.lessonId)?.lessonId;
    if (selectedLesson) lessonIds = lessonIds.filter(id => id === selectedLesson);
    const terms = resourceTerms(input.message);
    if (lessonIds.length && terms.length)
      resourceChunks = await db.searchResourceChunks(actor.course.id,lessonIds.slice(0,80),terms,8,input.message);
  }
  return {topics, lessons, objectives, resourceChunks};
}

async function readWork(db, actor, intent, queryPlan) {
  const fields = queryPlan?.entity === 'class_overview'
    ? 'id,title,topic_id,lesson_id,status'
    : 'id,title,description,topic_id,lesson_id,status,due_at,allow_late,late_close_at,post_deadline_attempts,max_score,max_attempts';
  const assignments = await db.select('assignments', fields,
    published(actor,{course_id:actor.course.id,deleted_at:null}));
  const byAssignment = {assignment_id:ids(assignments)};
  const mine = actor.teacher ? byAssignment : {...byAssignment,student_id:actor.id};
  const queryWork = intent === 'query' && ['assignments','assignment_questions','assignment_objectives','submissions','submission_answers','content_sharing_items','practice_attempts'].includes(queryPlan?.entity);
  const score = ['study_plan','result','trend','unlock','overview','support','learner'].includes(intent) ||
    (intent === 'query' && ['submissions','submission_answers'].includes(queryPlan?.entity));
  const columns = 'id,assignment_id,student_id,status,graded_at,submitted_at' + (score ? ',correct_count,evaluated_count' : '');
  const [links, submissions, attempts] = await Promise.all([
    actor.teacher && !queryWork ? [] : db.select('assignment_objectives','assignment_id,objective_id',byAssignment),
    submissionIntents.includes(intent) || (queryWork && queryPlan?.entity !== 'practice_attempts')
      ? db.select('assignment_submissions',columns,{...mine,is_practice_attempt:false})
      : [],
    intent === 'practice' || queryPlan?.entity === 'practice_attempts'
      ? db.select('assignment_submissions',
        queryPlan?.entity === 'practice_attempts'
          ? 'id,assignment_id,student_id,status,graded_at,submitted_at,practice_attempt_number,correct_count,evaluated_count'
          : 'assignment_id',
        {...mine,is_practice_attempt:true})
      : [],
  ]);
  return {assignments,links,submissions,attempts};
}

async function roster(db, actor, names) {
  if (!actor.teacher) return [{id:actor.id}];
  const members = await db.select('class_members','student_id,joined_at',{class_id:actor.classroom.id});
  const students = [...new Set(members.map(m => m.student_id))];
  const profiles = names ? await db.select('profiles','id,full_name',{id:students}) : [];
  return students.map(id => ({
    id,joined_at:members.find(member => member.student_id === id)?.joined_at,
    name:profiles.find(p => p.id === id)?.full_name?.trim() || 'Học sinh',
  }));
}

function validateRefs(d, scope) {
  for (const ref of scope) {
    if (ref.studentId) requireAccess(has(d.students,ref.studentId));
    if (ref.topicId) requireAccess(has(d.topics,ref.topicId));
    if (ref.lessonId) requireAccess(d.lessons.some(l => l.id === ref.lessonId && (!ref.topicId || l.topic_id === ref.topicId)));
    if (ref.objectiveId) requireAccess(d.objectives.some(o => o.id === ref.objectiveId &&
      (!ref.lessonId || o.lesson_id === ref.lessonId) && (!ref.topicId || d.lessons.some(l => l.id === o.lesson_id && l.topic_id === ref.topicId))));
    if (ref.assignmentId) requireAccess(has(d.assignments, ref.assignmentId));
  }
}

async function loadAdminData(db, actor, input, intent, queryPlan) {
  requireAccess(intent === 'query');
  const entity = queryPlan?.entity;
  const data = {actor,context:input.context,now:db.now(),adminOverview:null,adminClasses:[],schoolCatalog:null,
    adminLockedAccounts:0,adminOnlineCount:0,adminAuditCount:0,feedbackCount:0};
  if (['system_overview','admin_accounts','admin_content'].includes(entity)) data.adminOverview = await db.adminOverview();
  if (entity === 'admin_accounts') {
    data.adminLockedAccounts = await db.count('profiles',{account_locked:true});
    if (queryPlan.filter === 'online') data.adminOnlineCount = await db.adminOnlineCount();
  }
  if (entity === 'admin_classes') data.adminClasses = await db.adminClasses();
  if (entity === 'school_catalog') data.schoolCatalog = await db.schoolCatalog();
  if (entity === 'admin_audit') data.adminAuditCount = await db.count('admin_audit_logs',{});
  if (entity === 'user_feedback') data.feedbackCount = await db.count('user_feedback',{});
  return data;
}

const teacherAccountQueryEntities = new Set([
  'schedule','courses','topics','lessons','objectives','assignments','assignment_objectives',
  'assignment_questions','submissions','submission_answers','question_bank',
  'lesson_question_bank','question_objectives','resources',
]);
const teacherSubmissionQueryEntities = new Set(['submissions','submission_answers']);
const accountAssignmentFields = 'id,course_id,title,description,topic_id,lesson_id,status,due_at,allow_late,late_close_at,max_score,max_attempts,created_at';

function classCode(value) {
  return normalize(value).match(/\b(\d{1,2}\s*[a-z]\s*\d{1,2})\b/)?.[1].replaceAll(' ','') || '';
}

async function loadTeacherAccountQuery(db, actor, input, queryPlan) {
  const allClasses = (await db.select('classes','id,name,grade,school_year,admin_locked',{
    owner_teacher_id:actor.id,deleted_at:null,
  })).filter(row => row.admin_locked === false);
  const allClassIds = ids(allClasses);
  const allCourses = allClassIds.length
    ? await db.select('courses','id,class_id,title',{class_id:allClassIds,deleted_at:null})
    : [];
  const message = normalize(input.message);
  const hintedCode = classCode(input.message);
  const classMatches = hintedCode
    ? allClasses.filter(row => classCode(row.name) === hintedCode)
    : allClasses.filter(row => {
      const label = normalize(row.name);
      return label.length >= 4 && ` ${message} `.includes(` ${label} `);
    });
  let queryScopeError = '';
  let targetClass = classMatches.length === 1 ? classMatches[0] : null;
  if (hintedCode && !classMatches.length)
    queryScopeError = 'Mình không tìm thấy lớp đó trong các lớp thầy/cô đang phụ trách.';
  else if (classMatches.length > 1)
    queryScopeError = `Có nhiều lớp trùng mã ${hintedCode}. Thầy/cô vui lòng nêu rõ tên lớp đầy đủ.`;

  const allAssignmentRows = allCourses.length &&
    (teacherSubmissionQueryEntities.has(queryPlan.entity) || queryPlan.entity === 'schedule') && !queryScopeError
    ? await db.select('assignments',accountAssignmentFields,{course_id:allCourses.map(row => row.id),deleted_at:null})
    : [];
  if (!targetClass && teacherSubmissionQueryEntities.has(queryPlan.entity) && !hintedCode && !queryScopeError) {
    const matches = allAssignmentRows.filter(row => {
      const title = normalize(row.title);
      return title.length >= 8 && ` ${message} `.includes(` ${title} `);
    });
    const matchedCourseIds = new Set(matches.map(row => row.course_id));
    const matchedClassIds = new Set(allCourses.filter(row => matchedCourseIds.has(row.id)).map(row => row.class_id));
    if (matchedClassIds.size === 1)
      targetClass = allClasses.find(row => row.id === [...matchedClassIds][0]) || null;
    else if (matchedClassIds.size > 1)
      queryScopeError = 'Mình tìm thấy bài cùng tên ở nhiều lớp. Thầy/cô vui lòng nêu thêm tên lớp để chọn đúng bài.';
  }
  if (!targetClass && teacherSubmissionQueryEntities.has(queryPlan.entity) && !hintedCode && !queryScopeError) {
    const refId = input.refs.at(-1)?.assignmentId || input.context.assignmentId;
    const referenced = allAssignmentRows.find(row => row.id === refId);
    if (referenced) {
      const course = allCourses.find(row => row.id === referenced.course_id);
      targetClass = allClasses.find(row => row.id === course?.class_id) || null;
    }
  }
  if (!targetClass && !queryScopeError)
    targetClass = allClasses.find(row => row.id === input.context.classId) || null;
  const accountWide = queryPlan.entity === 'schedule';
  const queryClasses = accountWide ? allClasses : targetClass ? [targetClass] : [];
  const queryClassIds = ids(queryClasses);
  const queryCourses = allCourses.filter(row => queryClassIds.includes(row.class_id));
  const queryCourseIds = ids(queryCourses);
  const currentClass = queryClasses.find(row => row.id === input.context.classId);
  const sameContext = !accountWide && queryClasses.length === 1 && !!currentClass;
  const context = sameContext ? input.context : {
    ...input.context,assignmentId:null,lessonId:null,topicId:null,objectiveId:null,
  };
  const courseById = new Map(queryCourses.map(row => [row.id,row]));
  const classById = new Map(queryClasses.map(row => [row.id,row]));
  const assignments = queryCourseIds.length
    ? (teacherSubmissionQueryEntities.has(queryPlan.entity) && allAssignmentRows.length
      ? allAssignmentRows.filter(row => queryCourseIds.includes(row.course_id))
      : await db.select('assignments',accountAssignmentFields,{course_id:queryCourseIds,deleted_at:null}))
    : [];
  const mappedAssignments = assignments.map(row => {
    const course = courseById.get(row.course_id);
    const classroom = classById.get(course?.class_id);
    return {...row,class_id:classroom?.id,class_name:classroom?.name,course_title:course?.title,open:true,objectiveIds:[]};
  }).filter(row => row.class_id);
  let topics = [], lessons = [], objectives = [], links = [], questionBank = [], questionIds = [], questionObjectives = [], resources = [];
  if (queryCourseIds.length && ['topics','lessons','objectives','lesson_question_bank','question_objectives','resources','schedule'].includes(queryPlan.entity)) {
    topics = await db.select('course_topics','id,course_id,title,description,status,display_order,created_at',{
      course_id:queryCourseIds,deleted_at:null,
    });
    lessons = (await db.select('lessons','id,course_id,topic_id,title,description,status,display_order,created_at',{
      course_id:queryCourseIds,deleted_at:null,
    })).map(row => ({...row,class_id:courseById.get(row.course_id)?.class_id,open:true}));
    const lessonIds = ids(lessons);
    objectives = lessonIds.length
      ? await db.select('learning_objectives','id,lesson_id,code,description',{lesson_id:lessonIds})
      : [];
  }
  if (queryCourseIds.length && ['question_bank','lesson_question_bank','question_objectives'].includes(queryPlan.entity)) {
    const fields = queryPlan.entity === 'question_bank' && queryPlan.operation === 'count'
      ? null
      : queryPlan.operation === 'list' && queryPlan.entity !== 'question_objectives'
        ? 'id,course_id,content,kind,options,difficulty'
        : 'id,course_id';
    const rows = fields
      ? await db.select('questions',fields,{course_id:queryCourseIds,deleted_at:null})
      : [];
    questionBank = rows.map(row => {
      const course = courseById.get(row.course_id);
      const classroom = classById.get(course?.class_id);
      return {...row,class_id:classroom?.id,class_name:classroom?.name};
    });
    questionIds = fields ? ids(questionBank) : [];
    if (queryPlan.entity !== 'question_bank' || queryPlan.operation === 'list') {
      if (queryPlan.entity === 'question_bank' && queryPlan.operation === 'list')
        questionIds = ids(await db.select('questions','id',{course_id:queryCourseIds,deleted_at:null}));
      questionObjectives = questionIds.length
        ? await db.select('question_objectives','question_id,objective_id',{question_id:questionIds})
        : [];
    }
  }
  if (queryCourseIds.length && queryPlan.entity === 'assignment_objectives') {
    links = mappedAssignments.length
      ? await db.select('assignment_objectives','assignment_id,objective_id',{assignment_id:ids(mappedAssignments)})
      : [];
    const objectiveIds = [...new Set(links.map(row => row.objective_id))];
    objectives = objectiveIds.length
      ? await db.select('learning_objectives','id,lesson_id,code,description',{id:objectiveIds})
      : [];
  }
  if (queryCourseIds.length && queryPlan.entity === 'assignment_questions')
    links = mappedAssignments.length
      ? await db.select('assignment_questions','assignment_id,question_id,display_order',{assignment_id:ids(mappedAssignments)})
      : [];
  if (queryCourseIds.length && queryPlan.entity === 'resources')
    resources = (await db.select('resources','id,course_id,lesson_id,file_name,kind,file_size_bytes,mime_type,created_at',{
      course_id:queryCourseIds,deleted_at:null,
    })).map(row => ({...row,class_id:courseById.get(row.course_id)?.class_id}));

  let students = [], submissions = [];
  if (queryCourseIds.length && ['submissions','submission_answers','schedule'].includes(queryPlan.entity)) {
    const members = await db.select('class_members','class_id,student_id,joined_at',{class_id:queryClassIds});
    const memberIds = [...new Set(members.map(row => row.student_id))];
    const profiles = queryPlan.entity === 'submissions' && queryPlan.operation === 'list' && memberIds.length
      ? await db.select('profiles','id,full_name',{id:memberIds})
      : [];
    students = members.map(row => ({
      id:row.student_id,class_id:row.class_id,joined_at:row.joined_at,
      name:profiles.find(profile => profile.id === row.student_id)?.full_name?.trim() || 'Học sinh',
    }));
    const assignmentIds = ids(mappedAssignments);
    submissions = assignmentIds.length
      ? await db.select('assignment_submissions','id,assignment_id,student_id,status,graded_at,submitted_at,correct_count,evaluated_count',{
        assignment_id:assignmentIds,is_practice_attempt:false,
      })
      : [];
  }
  const assignmentAnswers = queryPlan.entity === 'submission_answers' && submissions.length
    ? await db.select('assignment_submission_answers','submission_id,question_id,is_correct',{submission_id:ids(submissions)})
    : [];
  return {
    actor,context,now:db.now(),topics,lessons,objectives,assignments:mappedAssignments,links,submissions,attempts:[],
    students,questionBank,questionIds,questionObjectives,resources,assignmentAnswers,allGaps:[],gaps:[],allRecommendations:[],recs:[],
    mastery:[],sessions:[],evidence:[],needsRoster:students.length>0,partial:false,
    accountQuery:true,queryScopeError,queryClasses,queryCourses,queryClassIds,queryCourseIds,
    queryClassName:queryClasses.length===1 ? queryClasses[0].name : null,
    queryContextMatches:sameContext,accountWide,queryPlanEntity:queryPlan.entity,
  };
}

// Không lấy tất cả hồ sơ hay kết quả khi chỉ cần giải thích một khái niệm.
export async function loadData(db, actor, input, intent, queryPlan) {
  if (actor.admin) return loadAdminData(db,actor,input,intent,queryPlan);
  if (intent === 'query' && actor.teacher && teacherAccountQueryEntities.has(queryPlan?.entity))
    return loadTeacherAccountQuery(db,actor,input,queryPlan);
  if (intent === 'query' && ['practice_plans','practice_content_alerts'].includes(queryPlan?.entity)) {
    const data = {actor,context:input.context,now:db.now(),topics:[],lessons:[],objectives:[],
      assignments:[],links:[],submissions:[],attempts:[],students:[],needsRoster:false,partial:false};
    if (queryPlan.entity === 'practice_plans') {
      data.practicePlanFilter = queryPlan.filter;
      data.practicePlanLimit = queryPlan.operation === 'count' ? 1 : 5;
      data.practicePlans = await db.practicePlanSummaries(actor.course.id,data.practicePlanFilter,data.practicePlanLimit);
    }
    return data;
  }
  const scope = [input.context, ...input.refs];
  const related = key => scope.some(r => r[key]);
  const teacher = actor.teacher;
  const queryNeedsWork = intent === 'query' &&
    ['class_overview','assignments','assignment_objectives','assignment_questions','submissions','submission_answers','content_sharing_items','practice_attempts'].includes(queryPlan?.entity);
  const queryNeedsLessons = intent === 'query' &&
    ['class_overview','topics','lessons','objectives','assignments','assignment_objectives','assignment_questions','content_sharing_items','resources',
      'question_bank','question_objectives','learning_evidence','knowledge_gaps','recommendations','practice_sessions'].includes(queryPlan?.entity);
  const needsWork = submissionIntents.includes(intent) || intent === 'navigate' || queryNeedsWork || input.target?.arg.id || related('assignmentId');
  const needsLessons = ['navigate','mastery','gaps','practice','unlock','study_plan','explain','overview','support','learner','review'].includes(intent)
    || queryNeedsLessons || input.target?.arg.lessonId || (!teacher && needsWork) || ['lessonId','topicId','objectiveId'].some(related);
  const queryRoster = intent === 'query' && ['class_roster','submissions','submission_answers','learning_evidence',
    'knowledge_gaps','recommendations','practice_sessions'].includes(queryPlan?.entity);
  const queryNames = queryRoster && queryPlan.operation === 'list';
  const needNames = ['learner','submission_rate','support','waiting','mastery','gaps'].includes(intent) || queryNames;
  const needsRoster = !teacher || needNames || ['overview','review'].includes(intent) ||
    queryRoster || related('studentId');
  const [learning, work, students] = await Promise.all([
    needsLessons ? readLessons(db,actor,intent,queryPlan,input) : {topics:[],lessons:[],objectives:[],resourceChunks:[]},
    needsWork ? readWork(db, actor, intent, queryPlan) : {assignments:[],links:[],submissions:[],attempts:[]},
    needsRoster ? roster(db,actor,needNames) : [],
  ]);
  const d = {...learning, ...work, students, actor, context:input.context, now:db.now(), partial:false, needsRoster};
  validateRefs(d,scope);
  const members = new Set(ids(students));
  d.submissions = d.submissions.filter(s => members.has(s.student_id));
  d.attempts = d.attempts.filter(s => members.has(s.student_id)).map(s => ({...s,submitted:true}));
  // Nếu dữ liệu trái ràng buộc “một bản chính” thì không công bố tổng sai.
  const pairs = new Set(d.submissions.map(s => `${s.student_id}:${s.assignment_id}`));
  if (d.submissions.length !== pairs.size) throw new BuddyError(503,'LMS_UNAVAILABLE');
  for (const a of d.assignments) {
    const linked = d.links.filter(l => l.assignment_id === a.id).map(l => l.objective_id);
    const visible = (!a.lesson_id || d.lessons.some(l => l.open && l.id === a.lesson_id))
      && linked.every(id => has(d.objectives,id));
    a.open = teacher || (visible && (!a.topic_id || has(d.topics,a.topic_id)));
    a.objectiveIds = linked;
  }
  const filters = {objective_id:ids(d.objectives), ...(teacher ? {} : {student_id:actor.id})};
  const queryLearning = intent === 'query' &&
    ['learning_evidence','knowledge_gaps','recommendations','practice_sessions'].includes(queryPlan?.entity);
  const metrics = ['mastery','gaps','study_plan','overview','support','learner','review'].includes(intent) || queryLearning;
  const optional = async query => {
    try { return await query; }
    catch (e) {
      if (intent !== 'study_plan' || !(e instanceof BuddyError) || e.status !== 503) throw e;
      d.partial = true;
      return [];
    }
  };
  const [mastery, gaps, recs, sessions] = await Promise.all([
    metrics ? optional(db.select('mastery','student_id,objective_id,mastery_score,evidence_count,updated_at',filters)) : [],
    metrics && (intent !== 'mastery' || queryPlan?.entity === 'knowledge_gaps')
      ? optional(db.select('knowledge_gaps','id,student_id,objective_id,status,opened_at,resolved_at,dismissed_at',filters))
      : [],
    ['practice','study_plan'].includes(intent) || queryPlan?.entity === 'recommendations'
      ? optional(db.select('recommendations','id,student_id,objective_id,kind,status,created_at,responded_at',filters))
      : [],
    intent === 'practice' || queryPlan?.entity === 'practice_sessions'
      ? db.select('practice_sessions','id,student_id,objective_id,kind,status,question_count,correct_count,score,success_threshold,started_at,completed_at',
        {...filters,class_id:actor.classroom.id})
      : [],
  ]);
  d.mastery = mastery.filter(m => members.has(m.student_id));
  if (d.mastery.some(m => !Number.isFinite(m.mastery_score) || m.mastery_score < 0 || m.mastery_score > 1))
    throw new BuddyError(503,'LMS_UNAVAILABLE');
  d.allGaps = gaps.filter(m => members.has(m.student_id));
  d.gaps = d.allGaps.filter(m => m.status === 'OPEN');
  d.allRecommendations = recs.filter(r => members.has(r.student_id));
  d.recs = d.allRecommendations.filter(r => ['ACTIVE','ACCEPTED'].includes(r.status));
  d.sessions = sessions;
  if (intent === 'query') {
    const queryScope = {course_id:actor.course.id};
    d.invites = queryPlan?.entity === 'class_invites'
      ? await db.select('class_invites','id,created_at,expires_at,revoked_at', {class_id:actor.classroom.id})
      : [];
    d.shares = queryPlan?.entity === 'content_sharing' || queryPlan?.entity === 'content_sharing_items'
      ? await db.select('class_content_shares','id,target_class_id,enabled,share_learning_folder,share_assignments,share_questions',
        {source_class_id:actor.classroom.id})
      : [];
    const shareIds = ids(d.shares);
    d.shareItems = shareIds.length && queryPlan?.entity === 'content_sharing_items'
      ? await db.select('class_content_share_items','share_id,item_type,source_id,target_id',{share_id:shareIds})
      : [];
    d.shareItemSettings = shareIds.length && queryPlan?.entity === 'content_sharing_items'
      ? await db.select('class_content_share_item_settings','share_id,item_type,source_id,enabled',{share_id:shareIds})
      : [];
    d.shareClasses = d.shares.length
      ? await db.select('classes','id,name',{id:[...new Set(d.shares.map(row => row.target_class_id))]})
      : [];
    d.questionBank = ['question_bank','question_objectives','content_sharing_items'].includes(queryPlan?.entity)
      && queryPlan.operation === 'list'
      ? await db.select('questions','id,content,kind,options,difficulty,source_type',{...queryScope,deleted_at:null})
      : [];
    d.questionIds = queryPlan?.entity === 'question_objectives'
      ? ids(await db.select('questions','id',{...queryScope,deleted_at:null}))
      : ids(d.questionBank);
    d.questionObjectives = d.questionIds.length && queryPlan?.entity === 'question_objectives' && queryPlan.operation === 'list'
      ? await db.select('question_objectives','question_id,objective_id',{question_id:d.questionIds})
      : [];
    d.assignmentAnswers = queryPlan?.entity === 'submission_answers' && d.submissions.length
      ? await db.select('assignment_submission_answers','submission_id,question_id,is_correct',
        {submission_id:ids(d.submissions)})
      : [];
    d.evidence = queryPlan?.entity === 'learning_evidence'
      ? await db.select('learning_evidence','student_id,objective_id,source_type,score,observed_at',
        {...filters,class_id:actor.classroom.id})
      : [];
    d.courseSettings = queryPlan?.entity === 'learning_settings'
      ? await db.select('courses','sequential_unlock,lesson_unlock_mastery_threshold,gap_open_threshold,gap_close_threshold,mastery_need_threshold,mastery_good_threshold,recommendation_review_threshold,recommendation_advanced_threshold,practice_review_question_count,practice_targeted_question_count,practice_advanced_question_count',
        {id:actor.course.id,class_id:actor.classroom.id,deleted_at:null})
      : [];
    d.resources = ['resources','content_sharing_items'].includes(queryPlan?.entity)
      ? await db.select('resources','id,lesson_id,file_name,kind,file_size_bytes,mime_type,created_at',{course_id:actor.course.id,deleted_at:null})
      : [];
    if (queryPlan?.entity === 'class_roster' && teacher) {
      d.invites = [];
    }
    if (!actor.teacher) d.resources = d.resources.filter(resource =>
      !resource.lesson_id || d.lessons.some(lesson => lesson.id === resource.lesson_id && lesson.open));
  }
  // Chỉ dùng sự kiện đã kiểm chứng; không suy diễn thành tích từ lời chat.
  d.milestone = !teacher && intent === 'mastery' ? db.confirmedObjective : null;
  return d;
}

// Kiểm tra cuối chỉ đọc ID và trạng thái: không công bố tên, tổng hoặc nội dung
// nếu đối tượng đã rời lớp, bị gỡ hoặc vừa bị khóa trong lúc tra cứu.
export async function recheckScope(db, d) {
  const {actor, students, assignments, lessons} = d;
  if (actor.admin) return;
  if (d.accountQuery) {
    const [classes,courses] = await Promise.all([
      db.select('classes','id,name',{id:d.queryClassIds,owner_teacher_id:actor.id,deleted_at:null}),
      db.select('courses','id,class_id,title',{id:d.queryCourseIds,class_id:d.queryClassIds,deleted_at:null}),
    ]);
    const keys = (rows,fields) => rows.map(row => fields.map(field => row[field]).join(':')).sort().join('|');
    requireAccess(keys(classes,['id','name']) === keys(d.queryClasses,['id','name']) &&
      keys(courses,['id','class_id','title']) === keys(d.queryCourses,['id','class_id','title']));
    const [currentAssignments,currentLessons,currentQuestions,currentMembers] = await Promise.all([
      assignments.length
        ? db.select('assignments','id,course_id',{id:ids(assignments),course_id:d.queryCourseIds,deleted_at:null})
        : [],
      lessons.length
        ? db.select('lessons','id,course_id,topic_id',{id:ids(lessons),course_id:d.queryCourseIds,deleted_at:null})
        : [],
      d.questionIds.length
        ? db.select('questions','id,course_id',{id:d.questionIds,course_id:d.queryCourseIds,deleted_at:null})
        : [],
      d.needsRoster
        ? db.select('class_members','class_id,student_id',{class_id:d.queryClassIds})
        : [],
    ]);
    requireAccess(keys(currentAssignments,['id','course_id']) === keys(assignments,['id','course_id']) &&
      keys(currentLessons,['id','course_id','topic_id']) === keys(lessons,['id','course_id','topic_id']) &&
      keys(currentQuestions,['id','course_id']) === keys(d.questionBank,['id','course_id']));
    if (d.needsRoster)
      requireAccess(keys(currentMembers,['class_id','student_id']) === keys(students,['class_id','id']));
    return;
  }
  if (Array.isArray(d.practicePlans)) {
    const current = await db.practicePlanSummaries(actor.course.id,d.practicePlanFilter,d.practicePlanLimit);
    requireAccess(JSON.stringify(current) === JSON.stringify(d.practicePlans));
    return;
  }
  const filter = published(actor,{course_id:actor.course.id,deleted_at:null});
  const [members, work, publishedLessons, topics, states] = await Promise.all([
    actor.teacher && d.needsRoster ? db.select('class_members','student_id',{class_id:actor.classroom.id}) : null,
    assignments.length ? db.select('assignments','id',filter) : [],
    lessons.length ? db.select('lessons','id,topic_id',filter) : [],
    lessons.length ? db.select('course_topics','id',filter) : [],
    !actor.teacher && lessons.length ? db.unlocks(actor.course.id) : [],
  ]);
  if (members) {
    const active = new Set(members.map(m => m.student_id));
    requireAccess(students.length === active.size && students.every(s => active.has(s.id)));
  }
  const available = new Set(ids(work)), current = new Map(publishedLessons.map(l => [l.id,l.topic_id]));
  const visible = new Set(ids(topics)), open = new Set(states.filter(s => s.unlocked === true).map(s => s.lesson_id));
  requireAccess(assignments.every(a => available.has(a.id)) && lessons.every(l =>
    current.get(l.id) === l.topic_id && visible.has(l.topic_id) && (!l.open || actor.teacher || open.has(l.id))));
}

export function verifyTarget(d, target) {
  if (target.arg.lessonId) requireAccess(d.lessons.some(l => l.open && l.id === target.arg.lessonId && l.topic_id === target.arg.topicId));
  if (target.arg.id) requireAccess(d.assignments.some(a => a.id === target.arg.id && a.open));
  return target;
}
