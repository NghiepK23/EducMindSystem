/* Chọn màn hình xác thực hoặc giao diện dữ liệu Supabase. */
function render() {
  authGuard();
  try {
    if (logged && sess?.backend) {
      prepareFirstLoginSetup();
      if (typeof dbIsAccountLocked === 'function' && dbIsAccountLocked()) dbRender();
      else if (firstLoginSetupWelcome || firstLoginSetupRequired()) firstLoginSetupHtml();
      else dbRender();
    } else {
      document.title = 'Đăng nhập | EducMind';
      authHtml();
    }
    window.EducMindBuddy?.sync();
    if (focusId) {
      const element = document.getElementById(focusId);
      if (element) element.focus({ preventScroll: true });
      focusId = null;
    }
  } catch (error) {
    window.EducMindBuddy?.reset();
    console.error('Render error:', error);
    app.innerHTML = `<main class="login-wrap"><div class="login" style="padding:2rem;color:#dc2626"><h2>Lỗi hiển thị</h2><p>${h(backendErrorText(error))}</p><button class="btn" onclick="location.reload()">Tải lại trang</button></div></main>`;
  }
}
