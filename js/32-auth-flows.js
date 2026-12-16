/* Luồng điều hướng và bước xác thực Supabase: đăng nhập, đăng ký, quên mật khẩu, xác nhận OTP và đặt lại mật khẩu. */
/* Các hàm go* chỉ đổi authMode và vẽ lại, giữ nội dung thông báo/tình trạng xác thực nhất quán. */
function goLogin() {
  authMode = 'login';
  authErr = '';
  authMsg = '';
  render();
}

function goSignup() {
  authMode = 'signup';
  authErr = '';
  authMsg = '';
  render();
}

function goForgot() {
  authMode = 'forgot';
  authErr = '';
  authMsg = '';
  render();
}

/* Điểm gọi đăng nhập; backendLogin() làm validation và kiểm tra trạng thái tài khoản ở tệp màn hình. */
function doLogin() {
  backendLogin();
}

/* RPC này có thể không công khai trạng thái người dùng; null nghĩa là không xác định được, không phải tài khoản chưa tồn tại. */
async function getAccountAuthStatus(email) {
  if (!supabaseClient) return null;
  const { data, error } = await supabaseClient.rpc('account_auth_status', {
    p_email: email,
  });
  if (error) return null;
  return data && typeof data === 'object' ? data : null;
}

async function accountExistsForPasswordRecovery(email) {
  const status = await getAccountAuthStatus(email);
  return status?.exists === true ? true : status?.exists === false ? false : null;
}

/* Trả về mã khôi phục qua email, đồng thời che tồn tại tài khoản bằng thông báo chung để giảm rò rỉ. */
async function doForgot() {
  const email = (document.getElementById('em')?.value || '').trim().toLowerCase();
  authEmail = email;
  authErr = '';
  authMsg = '';
  if (!email) {
    authErr = 'Nhập địa chỉ email.';
    render();
    return;
  }
  backendBusy = true;
  render();
  try {
    const status = await getAccountAuthStatus(email);
    if (status?.exists === false) {
      backendBusy = false;
      authErr = 'Email này chưa có tài khoản. Hãy tạo tài khoản trước.';
      render();
      return;
    }
    if (status?.locked) {
      backendBusy = false;
      authErr = 'Tài khoản với email này đã bị khóa. Không thể đăng nhập hoặc yêu cầu đặt lại mật khẩu.';
      render();
      return;
    }
    const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
      redirectTo: location.href.split('#')[0],
    });
    backendBusy = false;
    if (error) {
      authErr = 'Không gửi được mã đặt lại mật khẩu: ' + backendErrorText(error);
      render();
      return;
    }
    authMode = 'verify-recovery';
    authMsg = 'Nếu email tồn tại, mã đặt lại mật khẩu đã được gửi.';
    render();
  } catch (error) {
    backendBusy = false;
    authErr = 'Không gửi được mã đặt lại mật khẩu: ' + backendErrorText(error);
    render();
  }
}

/* verifyOtp() phân biệt xác nhận đăng ký và khôi phục; recovery cần giữ phiên mở để đổi mật khẩu. */
async function verifyBackendCode(purpose) {
  const token = (document.getElementById('auth-code')?.value || '').trim();
  if (!/^\d{6,10}$/.test(token)) {
    authErr = 'Nhập mã gồm 6–10 chữ số trong email.';
    render();
    return;
  }
  const email = authEmail.trim().toLowerCase();
  backendBusy = true;
  authErr = '';
  authMsg = '';
  render();
  try {
    if (purpose === 'recovery') {
      const status = await getAccountAuthStatus(email);
      if (status?.exists === false) {
        backendBusy = false;
        authMode = 'forgot';
        authErr = 'Email này chưa có tài khoản. Hãy tạo tài khoản trước.';
        render();
        return;
      }
      if (status?.locked) {
        backendBusy = false;
        authMode = 'forgot';
        authErr = 'Tài khoản với email này đã bị khóa. Không thể đăng nhập hoặc yêu cầu đặt lại mật khẩu.';
        render();
        return;
      }
    }
    const { data, error } = await supabaseClient.auth.verifyOtp({
      email,
      token,
      type: purpose === 'signup' ? 'email' : 'recovery',
    });
    backendBusy = false;
    if (error) {
      authErr = 'Mã xác nhận không hợp lệ hoặc đã hết hạn: ' + backendErrorText(error);
      render();
      return;
    }
    if (purpose === 'recovery') {
      if (!data.session) {
        authErr = 'Mã đã được xác nhận nhưng chưa mở được phiên đặt lại mật khẩu. Hãy gửi mã mới.';
        authMode = 'login';
        render();
        return;
      }
      backendRecovery = true;
      authMode = 'reset';
      authMsg = 'Mã đã xác nhận. Hãy đặt mật khẩu mới.';
      render();
      return;
    }
    if (!data.session) {
      authErr = 'Mã đã xác nhận nhưng chưa mở được phiên đăng nhập. Hãy thử đăng nhập lại.';
      authMode = 'login';
      render();
      return;
    }
    authSignupName = '';
    authSignupClassName = '';
    authSignupSubject = '';
    await activateBackendSession(data.session, purpose === 'signup');
  } catch (error) {
    backendBusy = false;
    authErr = 'Không xác nhận được mã: ' + backendErrorText(error);
    render();
  }
}

/* Gửi lại mã theo đúng mục đích và áp dụng cùng quy tắc khóa/tồn tại tài khoản. */
async function resendBackendCode(purpose) {
  const email = authEmail.trim().toLowerCase();
  backendBusy = true;
  authErr = '';
  authMsg = '';
  render();
  try {
    if (purpose === 'recovery') {
      const status = await getAccountAuthStatus(email);
      if (status?.exists === false) {
        backendBusy = false;
        authMode = 'forgot';
        authErr = 'Email này chưa có tài khoản. Hãy tạo tài khoản trước.';
        render();
        return;
      }
      if (status?.locked) {
        backendBusy = false;
        authMode = 'forgot';
        authErr = 'Tài khoản với email này đã bị khóa. Không thể đăng nhập hoặc yêu cầu đặt lại mật khẩu.';
        render();
        return;
      }
    }
    const result = purpose === 'signup'
      ? await supabaseClient.auth.resend({ type: 'signup', email })
      : await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] });
    backendBusy = false;
    if (result.error) {
      authErr = 'Không gửi lại được mã: ' + backendErrorText(result.error);
      render();
      return;
    }
    authMsg = purpose === 'signup'
      ? 'Nếu tài khoản chưa được xác nhận, mã xác nhận đã được gửi lại.'
      : 'Nếu email tồn tại, mã đặt lại mật khẩu đã được gửi lại.';
    render();
  } catch (error) {
    backendBusy = false;
    authErr = 'Không gửi lại được mã: ' + backendErrorText(error);
    render();
  }
}

/* Cập nhật mật khẩu mới, rồi đóng phiên để bắt buộc người dùng đăng nhập lại. */
async function doReset() {
  const password = document.getElementById('np')?.value || '';
  const confirmation = document.getElementById('np2')?.value || '';
  if (password.length < PW_MIN) {
    authErr = 'Mật khẩu mới phải có ít nhất ' + PW_MIN + ' ký tự.';
    render();
    return;
  }
  if (password !== confirmation) {
    authErr = 'Hai lần nhập mật khẩu không khớp.';
    render();
    return;
  }
  backendBusy = true;
  authErr = '';
  render();
  try {
    let data;
    if (backendInvitePasswordSetup) {
      const { data: current, error: currentError } = await supabaseClient.auth.getUser();
      if (currentError || !current.user) throw currentError || new Error('Không đọc được hồ sơ lời mời.');
      data = { ...current.user.user_metadata, educmind_password_setup_required: false };
    }
    const { error } = await supabaseClient.auth.updateUser({ password, ...(data ? { data } : {}) });
    backendBusy = false;
    if (error) {
      authErr = 'Không cập nhật được mật khẩu: ' + backendErrorText(error);
      render();
      return;
    }
    backendRecovery = false;
    backendInvitePasswordSetup = false;
    await supabaseClient.auth.signOut();
    logged = false;
    sess = null;
    role = 'T';
    authMode = 'login';
    authEmail = '';
    authMsg = 'Đã cập nhật mật khẩu. Hãy đăng nhập lại.';
    render();
  } catch (error) {
    backendBusy = false;
    authErr = 'Không cập nhật được mật khẩu: ' + backendErrorText(error);
    render();
  }
}
