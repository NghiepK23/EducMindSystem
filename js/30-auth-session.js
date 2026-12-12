/* Phiên xác thực Supabase. */
const SESS_IDLE = 15; // thời gian hoạt động (phút)
const PW_MIN = 8; // độ dài mật khẩu tối thiểu
const acctName = () => sess?.email || '';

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
