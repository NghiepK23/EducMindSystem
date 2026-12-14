const key = 'educmind.buddy.session.v1';

function report(action,error) {
  console.warn(`Buddy session state ${action} failed`,{name:error?.name || 'StorageError'});
}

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

export function writeBuddySession(state,storage = () => window.sessionStorage) {
  try {
    storage().setItem(key,JSON.stringify(state));
    return true;
  } catch (error) {
    report('write',error);
    return false;
  }
}

export function clearBuddySession(storage = () => window.sessionStorage) {
  try {
    storage().removeItem(key);
  } catch (error) {
    report('clear',error);
  }
}
