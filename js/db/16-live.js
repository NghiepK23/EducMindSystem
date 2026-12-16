/* EducMind · js/db/16-live.js
   Đồng bộ dữ liệu trang đang mở và chuông thông báo qua Supabase Realtime.
   Khi Realtime không khả dụng, polling định kỳ được dùng làm phương án dự phòng. */

const DB_LIVE_POLL_MS = 10000;
const DB_ACCOUNT_LOCK_POLL_MS = 3000;
const DB_ACCOUNT_PRESENCE_HEARTBEAT_MS = 30000;
const DB_ACCOUNT_PRESENCE_SESSION_ID = globalThis.crypto?.randomUUID?.()
  || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const DB_LIVE_DATA_TABLES = [
  'profiles', 'courses', 'class_invites', 'class_content_shares', 'class_content_share_item_settings',
  'course_topics', 'lessons', 'learning_objectives', 'resources',
  'assignments', 'assignment_objectives', 'assignment_submissions', 'assignment_questions', 'assignment_submission_answers',
  'questions', 'question_objectives', 'mastery', 'learning_evidence', 'knowledge_gaps',
  'recommendations', 'practice_sessions', 'admin_audit_logs',
];
const DB_LIVE = {
  channel: null, accessChannel: null, poll: null, dataPoll: null, lockPoll: null, accessPoll: null,
  accountLockPoll: null, accessRefreshTimer: null, refreshTimer: null,
  presenceHeartbeat: null,
  mainSubscribed: false, accessSubscribed: false,
  accountLockChecking: false, accessRefreshChecking: false, accessRefreshPending: false,
  dataRefreshChecking: false, dataRefreshPending: false,
};

/* Realtime và polling là hai cơ chế bổ sung: nếu kênh chính hoặc kênh quyền truy cập
   không đăng ký thành công, polling tương ứng tiếp tục duy trì dữ liệu mới. */
function dbSyncRealtimeFallbacks() {
  if (DB_LIVE.mainSubscribed) {
    if (DB_LIVE.poll) { clearInterval(DB_LIVE.poll); DB_LIVE.poll = null; }
    if (DB_LIVE.dataPoll) { clearInterval(DB_LIVE.dataPoll); DB_LIVE.dataPoll = null; }
    if (DB_LIVE.lockPoll) { clearInterval(DB_LIVE.lockPoll); DB_LIVE.lockPoll = null; }
  } else {
    if (!DB_LIVE.poll) DB_LIVE.poll = setInterval(dbLoadNotifications, DB_LIVE_POLL_MS);
    if (!DB_LIVE.dataPoll) DB_LIVE.dataPoll = setInterval(dbScheduleRealtimeDataRefresh, DB_LIVE_POLL_MS);
    if (!DB_LIVE.lockPoll) DB_LIVE.lockPoll = setInterval(dbRefreshCurrentClassLock, DB_LIVE_POLL_MS);
  }
  if (DB_LIVE.mainSubscribed && DB_LIVE.accessSubscribed) {
    if (DB_LIVE.accessPoll) { clearInterval(DB_LIVE.accessPoll); DB_LIVE.accessPoll = null; }
  } else if (!DB_LIVE.accessPoll) {
    DB_LIVE.accessPoll = setInterval(dbRefreshRealtimeAccess, DB_LIVE_POLL_MS);
  }
}

function dbStartAccountLockPolling() {
  if (!dbActive() || !DB.me || DB_LIVE.accountLockPoll) return;
  void dbRefreshAccountLock();
  DB_LIVE.accountLockPoll = setInterval(dbRefreshAccountLock, DB_ACCOUNT_LOCK_POLL_MS);
}
function dbSendAccountPresence(active = true) {
  if (!DB.me?.id || !supabaseClient) return;
  void dbCall(EducMindDB.updateAccountPresence(DB_ACCOUNT_PRESENCE_SESSION_ID, active))
    .catch((error) => console.error(`Không thể ${active ? 'cập nhật' : 'kết thúc'} trạng thái phiên:`, error));
}
function dbHeartbeatAccountPresence() {
  if (dbActive()) dbSendAccountPresence(true);
}
function dbScheduleRealtimeAccessRefresh() {
  if (!dbActive() || dbIsAdmin()) return;
  // Gộp nhiều sự kiện lớp/thành viên trong cùng đợt để tránh refresh quyền liên tiếp.
  if (DB_LIVE.accessRefreshTimer) clearTimeout(DB_LIVE.accessRefreshTimer);
  DB_LIVE.accessRefreshTimer = setTimeout(() => {
    DB_LIVE.accessRefreshTimer = null;
    void dbRefreshRealtimeAccess();
  }, 150);
}
function dbScheduleRealtimeDataRefresh() {
  if (!dbActive()) return;
  // Gộp các thay đổi liên quan vừa nhận; hàm refresh bên dưới giữ tối đa một lượt chạy,
  // rồi xử lý thêm một lượt nếu sự kiện đến trong khi đang chờ.
  if (DB_LIVE.refreshTimer) clearTimeout(DB_LIVE.refreshTimer);
  DB_LIVE.refreshTimer = setTimeout(() => {
    DB_LIVE.refreshTimer = null;
    void dbRefreshRealtimeData();
  }, 120);
}
async function dbRefreshRealtimeData() {
  if (!dbActive()) return;
  if (DB_LIVE.dataRefreshChecking) {
    // Chỉ cần một lượt refresh bổ sung cho mọi sự kiện dồn trong lúc request đang chạy.
    DB_LIVE.dataRefreshPending = true;
    return;
  }
  DB_LIVE.dataRefreshChecking = true;
  try {
    await dbReload();
  } catch (error) {
    console.error('Không thể làm mới dữ liệu sau thay đổi Realtime:', error);
  } finally {
    DB_LIVE.dataRefreshChecking = false;
    if (DB_LIVE.dataRefreshPending) {
      DB_LIVE.dataRefreshPending = false;
      dbScheduleRealtimeDataRefresh();
    }
  }
}
function dbLiveStart() {
  dbLiveStop(false);
  if (!dbActive() || !DB.me) return;
  dbHeartbeatAccountPresence();
  DB_LIVE.presenceHeartbeat = setInterval(dbHeartbeatAccountPresence, DB_ACCOUNT_PRESENCE_HEARTBEAT_MS);
  dbStartAccountLockPolling();
  /* Dự phòng bật ngay: nếu kênh realtime đăng ký thành công thì dừng polling. */
  DB_LIVE.poll = setInterval(dbLoadNotifications, DB_LIVE_POLL_MS);
  DB_LIVE.dataPoll = setInterval(dbScheduleRealtimeDataRefresh, DB_LIVE_POLL_MS);
  DB_LIVE.lockPoll = setInterval(dbRefreshCurrentClassLock, DB_LIVE_POLL_MS);
  DB_LIVE.accessPoll = setInterval(dbRefreshRealtimeAccess, DB_LIVE_POLL_MS);
  try {
    if (typeof supabaseClient === 'undefined' || !supabaseClient.channel) return;
    const ch = supabaseClient.channel('db-notifs-' + DB.me.id);
    // Kênh chính cập nhật thông báo, hồ sơ/khóa và dữ liệu trang; callback chỉ lên lịch
    // refresh để không tạo nhiều request khi nhiều bảng cùng thay đổi.
    ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + DB.me.id }, (payload) => {
      const n = payload && payload.new;
      if (!n || !n.id || DB.notifs.some((x) => x.id === n.id)) return;
      DB.notifs.unshift(n);
      if (DB.notifs.length > 30) DB.notifs.length = 30;
      dbPaintBell();
      if (DB.dialog && DB.dialog.title === 'Thông báo') {
        void dbLoadNotifications().then(() => dbShowNotifications());
      }
    })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + DB.me.id }, () => {
        void dbLoadNotifications().then(() => {
          if (DB.dialog && DB.dialog.title === 'Thông báo') dbShowNotifications();
        });
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: 'id=eq.' + DB.me.id }, () => {
        void dbRefreshAccountLock();
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'profiles' }, (payload) => {
        if (payload?.old?.id === DB.me?.id) logout();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'classes' }, () => {
        if (dbIsAdmin()) dbScheduleRealtimeDataRefresh();
        else dbScheduleRealtimeAccessRefresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'class_members' }, () => {
        if (dbIsAdmin()) dbScheduleRealtimeDataRefresh();
        else dbScheduleRealtimeAccessRefresh();
      });
    for (const table of DB_LIVE_DATA_TABLES) {
      ch.on('postgres_changes', { event: '*', schema: 'public', table }, dbScheduleRealtimeDataRefresh);
    }
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        const wasSubscribed = DB_LIVE.mainSubscribed;
        DB_LIVE.mainSubscribed = true;
        if (!wasSubscribed) dbScheduleRealtimeDataRefresh();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        DB_LIVE.mainSubscribed = false;
      }
      dbSyncRealtimeFallbacks();
    });
    DB_LIVE.channel = ch;
    // Kênh riêng báo thay đổi quyền truy cập; vẫn duy trì polling nếu kênh này lỗi,
    // độc lập với trạng thái đăng ký của kênh dữ liệu chính.
    const accessChannel = supabaseClient.channel('educmind-access:' + DB.me.id, { config: { private: true } })
      .on('broadcast', { event: 'class_access_changed' }, () => {
        dbScheduleRealtimeAccessRefresh();
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          DB_LIVE.accessSubscribed = true;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          DB_LIVE.accessSubscribed = false;
        }
        dbSyncRealtimeFallbacks();
      });
    DB_LIVE.accessChannel = accessChannel;
  } catch (e) {
    console.warn('Realtime không khả dụng, dùng chế độ tự nạp lại:', e.message || e);
    dbSyncRealtimeFallbacks();
  }
}
function dbLiveStop(clearPresence = true) {
  // Dừng tất cả heartbeat, kênh, interval và timeout khi đổi phiên/đăng xuất;
  // clearPresence=false dùng khi khởi động lại để không báo phiên đã kết thúc.
  if (DB_LIVE.presenceHeartbeat) { clearInterval(DB_LIVE.presenceHeartbeat); DB_LIVE.presenceHeartbeat = null; }
  if (clearPresence && DB.me?.id) dbSendAccountPresence(false);
  if (typeof dbAdminStopAccountPresencePolling === 'function') dbAdminStopAccountPresencePolling();
  if (DB_LIVE.channel) {
    try { supabaseClient.removeChannel(DB_LIVE.channel); } catch (_) { /* kênh đã đóng */ }
    DB_LIVE.channel = null;
  }
  if (DB_LIVE.accessChannel) {
    try { supabaseClient.removeChannel(DB_LIVE.accessChannel); } catch (_) { /* kênh đã đóng */ }
    DB_LIVE.accessChannel = null;
  }
  if (DB_LIVE.poll) { clearInterval(DB_LIVE.poll); DB_LIVE.poll = null; }
  if (DB_LIVE.dataPoll) { clearInterval(DB_LIVE.dataPoll); DB_LIVE.dataPoll = null; }
  if (DB_LIVE.lockPoll) { clearInterval(DB_LIVE.lockPoll); DB_LIVE.lockPoll = null; }
  if (DB_LIVE.accessPoll) { clearInterval(DB_LIVE.accessPoll); DB_LIVE.accessPoll = null; }
  if (DB_LIVE.accountLockPoll) { clearInterval(DB_LIVE.accountLockPoll); DB_LIVE.accountLockPoll = null; }
  if (DB_LIVE.accessRefreshTimer) { clearTimeout(DB_LIVE.accessRefreshTimer); DB_LIVE.accessRefreshTimer = null; }
  if (DB_LIVE.refreshTimer) { clearTimeout(DB_LIVE.refreshTimer); DB_LIVE.refreshTimer = null; }
  DB_LIVE.mainSubscribed = false;
  DB_LIVE.accessSubscribed = false;
  DB_LIVE.accessRefreshPending = false;
  DB_LIVE.dataRefreshPending = false;
}
