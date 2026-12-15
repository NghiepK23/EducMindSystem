import assert from 'node:assert/strict';
import test from 'node:test';
import {clearBuddySession,readBuddySession,writeBuddySession} from '../../js/buddy/session-state.mjs';

function memoryStorage() {
  const values = new Map();
  return {
    getItem:key => values.get(key) ?? null,
    setItem:(key,value) => values.set(key,value),
    removeItem:key => values.delete(key),
  };
}

test('restores a Buddy session only for the same identity and page context',() => {
  const storage = memoryStorage();
  const state = {version:1,identity:'same-user-same-context',open:true,draft:'Câu hỏi đang nhập'};

  assert.equal(writeBuddySession(state,() => storage),true);
  assert.deepEqual(readBuddySession(state.identity,() => storage),state);
  assert.equal(readBuddySession('different-context',() => storage),null);
  assert.equal(readBuddySession(state.identity,() => storage),null);
});

test('clears saved Buddy session state explicitly',() => {
  const storage = memoryStorage();
  writeBuddySession({version:1,identity:'same-user',open:true},() => storage);
  clearBuddySession(() => storage);

  assert.equal(readBuddySession('same-user',() => storage),null);
});
