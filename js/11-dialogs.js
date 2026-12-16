/* Thông báo nhanh dùng chung cho giao diện; mỗi lần gọi làm mới timer để thông báo mới thay thế thông báo cũ. */
let toastTimer;

function toast(message) {
  const element = document.getElementById('toast');
  if (!element) return;
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), 2800);
}
