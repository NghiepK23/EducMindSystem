import assert from 'node:assert/strict';
import test from 'node:test';
import {historyContextKey,historyTurn,normalizeHistoryRows,titleFromQuestion} from '../../js/buddy/history.mjs';

test('builds a concise title from the first user question', () => {
  assert.equal(titleFromQuestion('  Lớp   nên ôn mục tiêu nào?  '),'Lớp nên ôn mục tiêu nào?');
  assert.equal(Array.from(titleFromQuestion('câu hỏi '.repeat(20))).length,64);
});

test('fills optional fields on failed replies before synchronizing history', () => {
  assert.deepEqual(historyTurn({question:'Câu hỏi',answer:'Lỗi tạm thời.'}),{
    question:'Câu hỏi',answer:'Lỗi tạm thời.',advice:null,explanation:null,source:null,
  });
});

test('history scope follows account, role, class, and course but not the current page', () => {
  const first = {user:'user-1',teacher:true,context:{classId:'class-1',courseId:'course-1',page:'report'}};
  const same = {...first,context:{...first.context,page:'settings'}};

  assert.equal(historyContextKey(first),historyContextKey(same));
  assert.notEqual(historyContextKey(first),historyContextKey({...first,user:'user-2'}));
  assert.notEqual(historyContextKey(first),historyContextKey({...first,context:{...first.context,classId:'class-2'}}));
});

test('validates synchronized history rows before rendering them', () => {
  const row = {
    id:'7769c5e1-1b3a-419c-8e92-06c40f22e14e',
    title:'Lớp nên ôn mục tiêu nào?',
    turns:[{question:'Lớp nên ôn mục tiêu nào?',answer:'Ưu tiên LO03.',advice:null,explanation:null,source:null}],
    context_key:'["user-1","teacher","class-1","course-1",""]',
    created_at:'2026-12-13T00:00:00.000Z',
    updated_at:'2026-12-13T01:00:00.000Z',
    expires_at:'2026-12-23T01:00:00.000Z',
  };
  const rows = normalizeHistoryRows([row,{...row,turns:[{question:'',answer:'',advice:null,explanation:null,source:null}]}]);

  assert.equal(rows.length,1);
  assert.equal(rows[0].title,row.title);
  assert.equal(rows[0].turns[0].answer,'Ưu tiên LO03.');
});
