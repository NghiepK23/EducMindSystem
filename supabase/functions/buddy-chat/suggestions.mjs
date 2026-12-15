import {promptId} from '../../../js/buddy/common.mjs';
import {loadData} from './data.mjs';
import {calendar,classStats,objectiveRows,workItems} from './facts.mjs';
import {BuddyError} from './contract.mjs';

const limit = 8;
const day = 86400000;
const fail = () => { throw new BuddyError(503,'LMS_UNAVAILABLE'); };
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : fail();
const candidate = (label,available,score = 0) => ({id:promptId(label),label,available,score});

function select(candidates,minimum = 4) {
  const active = candidates.filter(item => item.available).sort((a,b) => b.score-a.score);
  if (active.length < minimum) {
    const activeIds = new Set(active.map(item => item.id));
    active.push(...candidates.filter(item => !activeIds.has(item.id)).sort((a,b) => b.score-a.score)
      .slice(0,minimum-active.length));
  }
  return [...new Map(active.slice(0,limit).map(item => [item.id,item])).values()].map(item => item.id);
}

function adminSuggestions(overview,classes,lockedAccounts,onlineCount) {
  const users = overview?.users, classStats = overview?.classes, content = overview?.content;
  const students = count(users?.students), teachers = count(users?.teachers);
  const online = count(onlineCount);
  const newUsers = count(users?.new_7d);
  const activeClasses = count(classStats?.active);
  const lockedClasses = classes.filter(item => item.locked).length;
  const contentCount = count(content?.courses) + count(content?.lessons) + count(content?.assignments);
  return select([
    candidate('Tổng quan hệ thống',true,100),
    candidate('Tài khoản',true,90),
    candidate('Tài khoản bị khóa',lockedAccounts > 0,110 + lockedAccounts),
    candidate('Tài khoản mới',newUsers > 0,80 + newUsers),
    candidate('Tài khoản học sinh',students > 0,70 + students),
    candidate('Tài khoản giáo viên',teachers > 0,70 + teachers),
    candidate('Đang trực tuyến',online > 0,75 + online),
    candidate('Lớp hoạt động',activeClasses > 0,60 + activeClasses),
    candidate('Lớp bị khóa',lockedClasses > 0,105 + lockedClasses),
    candidate('Danh sách lớp hoạt động',activeClasses > 0,55 + activeClasses),
    candidate('Nội dung hệ thống',contentCount > 0,50 + contentCount),
    candidate('Nhật ký quản trị',true,15),
    candidate('Góp ý',true,14),
  ]);
}

function teacherSuggestions(data,context) {
  const home = classStats(data,'home'), report = classStats(data,'report');
  const objectives = objectiveRows(data);
  const hasReviewData = objectives.some(item => item.n > 0);
  const lowObjectives = objectives.some(item => item.avg != null && item.avg < .8);
  const hasClassData = data.lessons.length > 0 || data.assignments.length > 0;
  if (context.studentId) return ['Học sinh','Mục tiêu'].map(promptId);
  if (context.assignmentId) {
    const assignment = data.assignments.find(item => item.id === context.assignmentId);
    if (!assignment) fail();
    const submissions = data.submissions.filter(item => item.assignment_id === assignment.id);
    const waiting = submissions.some(item => !item.graded_at);
    const missing = data.students.length > submissions.length;
    return select([
      candidate('Tỷ lệ nộp',true,70),
      candidate('Chưa nộp',missing,100),
      candidate('Chờ đánh giá',waiting,90),
      candidate('Hướng dẫn',true,10),
    ],4);
  }
  if (context.lessonId) return select([
    candidate('Bài đang xem',true,80),
    candidate('Cả lớp',hasReviewData,90),
    candidate('Phần cần ôn',data.gaps.length > 0 || lowObjectives,100),
    candidate('Hỗ trợ học sinh',home.watch.length > 0,85),
  ]);
  if (context.page === 'report') return select([
    candidate('Cần quan tâm',report.watch.length > 0,105),
    candidate('Báo cáo',data.assignments.length > 0,90),
    candidate('Ôn tập',hasReviewData,85),
    candidate('So sánh',true,30),
    candidate('Chờ đánh giá',report.waiting > 0,100),
    candidate('Lỗ hổng mở',data.gaps.length > 0,95),
    candidate('Sĩ số lớp',data.students.length > 0,70),
    candidate('Tình hình lớp',true,40),
  ]);
  return select([
    candidate('Hỗ trợ học sinh',home.watch.length > 0,100 + home.watch.length),
    candidate('Bài nộp',home.waiting > 0,95 + home.waiting),
    candidate('Củng cố kiến thức',hasReviewData && lowObjectives,90),
    candidate('Lỗ hổng mở',data.gaps.length > 0,105 + data.gaps.length),
    candidate('Tỷ lệ nộp',data.assignments.length > 0,75 + home.total),
    candidate('Bài tập đã giao',data.assignments.length > 0,70 + data.assignments.length),
    candidate('Nội dung lớp',hasClassData,65),
    candidate('Sĩ số lớp',data.students.length > 0,60 + data.students.length),
    candidate('Tổng quan lớp',true,80),
    candidate('Cần quan tâm',report.watch.length > 0,85 + report.watch.length),
  ]);
}

function studentSuggestions(data,context,unreadCount) {
  const items = workItems(data);
  const outstanding = items.filter(item => !item.submission);
  const graded = data.submissions.some(item => !!item.graded_at);
  const hasLessons = data.lessons.some(item => item.open);
  const hasObjectives = data.objectives.length > 0;
  const hasRecommendations = data.recs.length > 0;
  const hasGaps = data.gaps.length > 0;
  const hasSoonDue = outstanding.some(item => item.actionable && item.end - data.now <= 7*day);
  const cal = calendar(context.timeZone,data.now);
  const today = cal.today;
  const hasDueToday = outstanding.some(item => item.actionable
    && cal.key(Date.parse(item.due_at)) === today);
  const workCandidate = candidate('Việc cần làm',data.assignments.length > 0,70 + outstanding.length);
  const planCandidate = candidate('Kế hoạch học',hasLessons,60);
  const progressCandidate = candidate('Tiến độ của em',hasObjectives,65 + data.mastery.length);
  const gapCandidate = candidate('Lỗ hổng',hasGaps,85 + data.gaps.length);
  const trendCandidate = candidate('Xu hướng 7 ngày',graded,55);
  const practiceCandidate = candidate('Luyện tập',hasRecommendations,70 + data.recs.length);
  const notificationCandidate = candidate('Thông báo mới',unreadCount > 0,75 + unreadCount);
  const contentCandidate = candidate('Nội dung lớp',data.lessons.length > 0 || data.assignments.length > 0,50);
  const soonCandidate = candidate('Hạn sắp đến',hasSoonDue,100);
  const todayCandidate = candidate('Hạn hôm nay',hasDueToday,80);
  const canSubmitCandidate = candidate('Bài có thể nộp',outstanding.some(item => item.actionable),90);
  const lockedLesson = context.lessonId
    && data.lessons.some(item => item.id === context.lessonId && !item.open);
  const overviewCandidates = [
    workCandidate,planCandidate,
    candidate('Hỏi bài',hasLessons,58),
    progressCandidate,trendCandidate,practiceCandidate,notificationCandidate,contentCandidate,
    soonCandidate,todayCandidate,
    candidate('Thông báo chưa đọc',unreadCount > 0,76 + unreadCount),
    canSubmitCandidate,
  ];
  if (context.assignmentId) return select([
    candidate('Hạn nộp',data.assignments.some(item => item.id === context.assignmentId),100),
    candidate('Kết quả',data.submissions.some(item => item.assignment_id === context.assignmentId),90),
    candidate('Luyện thêm',data.assignments.some(item => item.id === context.assignmentId),80),
    candidate('Hướng dẫn',true,10),
    trendCandidate,gapCandidate,notificationCandidate,contentCandidate,
  ]);
  if (lockedLesson) return select([
    candidate('Điều kiện mở bài',context.lessonId != null,100),
    workCandidate,planCandidate,trendCandidate,gapCandidate,
    candidate('Mức nắm vững',hasObjectives,70 + data.mastery.length),
    notificationCandidate,contentCandidate,
  ]);
  if (context.lessonId) return select([
    candidate('Bài đang học',hasLessons,100),
    candidate('Tiến độ',hasObjectives,95 + data.mastery.length),
    candidate('Phần cần ôn',hasGaps,105 + data.gaps.length),
    candidate('Kế hoạch',hasLessons,70),
    trendCandidate,practiceCandidate,notificationCandidate,contentCandidate,
  ]);
  if (context.page === 'progress' || context.page === 'gaps' || context.page === 'recommend') return select([
    candidate('Mức nắm vững',hasObjectives,95 + data.mastery.length),
    candidate('Ôn tập',hasGaps,105 + data.gaps.length),
    candidate('Gợi ý học tập',hasRecommendations,100 + data.recs.length),
    candidate('Xu hướng',graded,65),
    workCandidate,planCandidate,notificationCandidate,contentCandidate,
  ]);
  return select(overviewCandidates);
}

export function buildSuggestionIds(actor,context,data,stats = {}) {
  if (actor.admin) return adminSuggestions(stats.overview,stats.classes,
    count(stats.lockedAccounts),count(stats.onlineCount));
  return actor.teacher ? teacherSuggestions(data,context)
    : studentSuggestions(data,context,count(stats.unreadCount));
}

export async function loadSuggestions(db,actor,input,guard,signal) {
  if (actor.admin) {
    const [overview,classes,lockedAccounts,onlineCount] = await Promise.all([
      db.adminOverview(),db.adminClasses(),db.count('profiles',{account_locked:true}),db.adminOnlineCount(),
    ]);
    signal.throwIfAborted();
    await guard();
    return buildSuggestionIds(actor,input.context,null,{overview,classes,lockedAccounts,onlineCount});
  }
  const intent = actor.teacher ? 'overview' : 'study_plan';
  const [data,unreadCount] = await Promise.all([
    loadData(db,actor,input,intent),db.unreadNotificationCount(),
  ]);
  signal.throwIfAborted();
  await guard(data);
  return buildSuggestionIds(actor,input.context,data,{unreadCount});
}
