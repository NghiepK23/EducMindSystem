// Lưu trạng thái phiên Buddy trong sessionStorage; dữ liệu phải khớp identity mới được khôi phục.
const key = 'educmind.buddy.session.v1';

// Ghi cảnh báo tóm tắt loại lỗi storage mà không lộ dữ liệu phiên.
function report(action,error) {
  console.warn(`Buddy session state ${action} failed`,{name:error?.name || 'StorageError'});
}

// Đọc phiên chỉ khi identity khớp và phiên có đúng schema/version đang hỗ trợ.
export function readBuddySession(identity,storage = () => window.sessionStorage) {
  try {
    const store = storage();
    const raw = store.getItem(key);
    if (raw === null) return null;
    const state = JSON.parse(raw);
    if (!state || state.version !== 1 || state.identity !== identity) {
      store.removeItem(key);
      return null;
    }
    return state;
  } catch (error) {
    report('read',error);
    return null;
  }
}

// Ghi phiên JSON; thất bại storage được cô lập để giao diện vẫn hoạt động.
export function writeBuddySession(state,storage = () => window.sessionStorage) {
  try {
    storage().setItem(key,JSON.stringify(state));
    return true;
  } catch (error) {
    report('write',error);
    return false;
  }
}

// Xóa phiên Buddy; lỗi storage được báo nhưng không lan ra luồng gọi.
export function clearBuddySession(storage = () => window.sessionStorage) {
  try {
    storage().removeItem(key);
  } catch (error) {
    report('clear',error);
  }
}
