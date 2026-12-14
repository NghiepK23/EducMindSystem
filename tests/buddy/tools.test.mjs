import assert from 'node:assert/strict';
import test from 'node:test';
import {createReadToolRegistry,resolveReadTool} from '../../supabase/functions/buddy-chat/tools.mjs';

const noop = () => null;
const registry = createReadToolRegistry({
  work:noop,
  result:noop,
  study_plan:noop,
  query:noop,
},['work']);

test('registry marks tools read-only and disables configured tools before execution', () => {
  assert.equal(registry.work.risk,'read');
  assert.equal(registry.work.requiresConfirmation,false);
  assert.equal(registry.work.enabled,false);
  assert.deepEqual(resolveReadTool(registry,'work',{teacher:false}),{key:'work',enabled:false});
  assert.equal('execute' in resolveReadTool(registry,'work',{teacher:false}),false);
});

test('registry rejects unknown and role-forbidden tools', () => {
  assert.equal(resolveReadTool(registry,'missing',{teacher:false}),null);
  assert.equal(resolveReadTool(registry,'work',{teacher:true}),null);
  assert.equal(resolveReadTool(registry,'study_plan',{teacher:true}),null);
  assert.equal(resolveReadTool(registry,'result',{admin:true}),null);
});

test('registry allows administrators only the aggregate query tool', () => {
  assert.equal(resolveReadTool(registry,'query',{admin:true}),registry.query);
});

test('registry fails closed for write-like or unknown tool registrations', () => {
  assert.throws(() => createReadToolRegistry({publish:noop}),/Invalid Buddy read tool/);
  assert.throws(() => createReadToolRegistry({work:noop},['publish']),/Unknown disabled Buddy tool/);
});
