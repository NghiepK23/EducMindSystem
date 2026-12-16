/* Phiên xác thực Supabase. */
const SESS_IDLE = 15; // thời gian hoạt động tối đa của một phiên (phút).
const PW_MIN = 8; // độ dài mật khẩu tối thiểu dùng ở các màn hình xác thực.
/* Lấy tên hiển thị ngắn gọn của tài khoản; đồng thời tránh ném lỗi khi phiên chưa tồn tại. */
const acctName = () => sess?.email || '';

/* authGuard() ghi lại hoạt động theo từng lần render để phiên đăng nhập hết hạn sau 15 phút không hoạt động. */
function authGuard() {
  if (backendRecovery && logged) {
    logged = false;
    sess = null;
    role = 'T';
  }
  if (!logged || !sess) return;
  if (Date.now() - sess.t > SESS_IDLE * 60000) {
    logged = false;
    sess = null;
    role = 'T';
    authMode = 'login';
    authMsg = '';
    authErr = 'Phiên làm việc đã hết hạn do không hoạt động. Thao tác chưa lưu không được ghi nhận. Hãy đăng nhập lại.';
    if (typeof dbReset === 'function') dbReset();
    if (supabaseClient) supabaseClient.auth.signOut().catch(console.error);
    return;
  }
  sess.t = Date.now();
}
