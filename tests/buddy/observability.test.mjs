import assert from 'node:assert/strict';
import test from 'node:test';
import {createHandler} from '../../supabase/functions/buddy-chat/service.mjs';

test('request logs contain trace metadata but no request body or account identity', async () => {
  const events = [];
  const requestId = '7769c5e1-1b3a-419c-8e92-06c40f22e14e';
  const userId = '3b01ec51-151e-48f0-ac0a-f6b71deeb922';
  const handler = createHandler({
    enabled:true,
    authenticate:async () => ({
      userId,
      select:async () => [{id:userId,role:'STUDENT',account_locked:true}],
    }),
    observe:event => events.push(event),
  });
  const response = await handler(new Request('https://educmind.test/functions/v1/buddy-chat',{
    method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({requestId,message:'nội dung chat riêng tư'}),
  }));
  const body = await response.json();

  assert.equal(response.status,403);
  assert.equal(body.code,'ACCESS_DENIED');
  assert.equal(events.length,1);
  assert.equal(events[0].event,'buddy.request');
  assert.equal(events[0].requestId,requestId);
  assert.equal(events[0].operation,'chat');
  assert.equal(events[0].httpStatus,403);
  assert.equal(events[0].code,'ACCESS_DENIED');
  assert.equal(typeof events[0].durationMs,'number');
  assert.equal('message' in events[0],false);
  assert.equal('userId' in events[0],false);
  assert.equal(JSON.stringify(events[0]).includes('nội dung chat riêng tư'),false);
});
