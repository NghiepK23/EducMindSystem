import assert from 'node:assert/strict';
import test from 'node:test';
import {askModel} from '../../supabase/functions/buddy-chat/ai.mjs';
import {createGoogleProvider} from '../../supabase/functions/buddy-chat/providers/google.mjs';

test('Google provider requires a server-side key and valid model name', () => {
  assert.equal(createGoogleProvider('gemini-4-hydrogen',''),null);
  assert.equal(createGoogleProvider('invalid/model','test-key'),null);
});

test('Google provider exposes a structured generation contract without exposing its key', () => {
  const provider = createGoogleProvider('gemini-4-hydrogen','test-key',async () =>
    new Response(JSON.stringify({candidates:[{content:{parts:[{text:'{"explanation":"Một câu giải thích."}'}]}}]}),{status:200}));

  assert.equal(provider.key,'google');
  assert.equal(provider.model,'gemini-4-hydrogen');
  assert.deepEqual(Object.keys(provider).sort(),['generateStructured','key','model']);
});

test('Google provider emits token usage without logging prompt or account data', async () => {
  const events = [];
  const provider = createGoogleProvider('gemini-4-hydrogen','test-key',async () =>
    new Response(JSON.stringify({
      candidates:[{content:{parts:[{text:'{"explanation":"Một câu giải thích."}'}]}}],
      usageMetadata:{promptTokenCount:11,candidatesTokenCount:4,totalTokenCount:15},
    }),{status:200}),event => events.push(event));

  await provider.generateStructured(
    {task:'explain',concept:'phân số',userId:'private-user'},
    new AbortController().signal,
    {requestId:'7769c5e1-1b3a-419c-8e92-06c40f22e14e'},
  );

  assert.equal(events.length,1);
  assert.ok(Number.isSafeInteger(events[0].latencyMs));
  assert.deepEqual(events[0],{
    event:'buddy.provider.usage',
    requestId:'7769c5e1-1b3a-419c-8e92-06c40f22e14e',
    provider:'google',
    model:'gemini-4-hydrogen',
    task:'explain',
    latencyMs:events[0].latencyMs,
    promptTokens:11,
    outputTokens:4,
    totalTokens:15,
  });
  assert.equal('userId' in events[0],false);
  assert.equal(JSON.stringify(events[0]).includes('phân số'),false);
});

test('orchestration accepts the structured provider contract', async () => {
  const payload = {task:'classify',candidates:['work']};
  const result = await askModel({
    model:{generateStructured:async input => ({intent:input.task,period:'unspecified'})},
  },payload,new AbortController().signal,() => true);

  assert.deepEqual(result,{intent:'classify',period:'unspecified'});
  assert.equal(await askModel({model:{}},payload,new AbortController().signal,() => true),null);
});

test('Google provider preserves upstream failure status for gateway policy', async () => {
  const provider = createGoogleProvider('gemini-4-hydrogen','test-key',async () => new Response('',{status:429}));

  await assert.rejects(
    provider.generateStructured({task:'classify',candidates:['work']},new AbortController().signal),
    error => error.message === 'AI_UNAVAILABLE' && error.status === 429,
  );
});

test('Google 4 resource answers use low thinking to stay within the response budget', async () => {
  let generationConfig;
  const provider = createGoogleProvider('gemini-4-hydrogen','test-key',async (_url,options) => {
    generationConfig = JSON.parse(options.body).generationConfig;
    return Response.json({candidates:[{content:{parts:[{text:'{"claims":[{"text":"Tóm tắt.","locators":["Slide 1"]}]}'}]}}]});
  });

  await provider.generateStructured({
    task:'resource_answer',language:'vi',question:'Tóm tắt nội dung.',
    evidence:[{locator:'Slide 1',content:'Nội dung bài học.'}],
  },new AbortController().signal);

  assert.deepEqual(generationConfig.thinkingConfig,{thinkingLevel:'low'});
});

test('Google provider sends teacher-sized plans under the 16 KB prompt budget', async () => {
  let requests = 0;
  const provider = createGoogleProvider('gemini-4-hydrogen','test-key',async () => {
    requests++;
    return Response.json({candidates:[{content:{parts:[{text:'{"intent":"query","entity":"lesson","operation":"list","filter":"all"}'}]}}]});
  });
  const catalog = Array.from({length:30},(_,index) => ({
    entity:`entity_${index}_${'x'.repeat(220)}`,
    operations:['list'],
    filters:['all'],
  }));
  const payload = {
    task:'plan',language:'vi',text:'danh sách nội dung',catalog,
  };
  assert.ok(new TextEncoder().encode(JSON.stringify(payload)).length > 6000);
  const result = await provider.generateStructured(payload,new AbortController().signal);

  assert.equal(requests,1);
  assert.ok(result);
});

test('Google Gemini 3/4 tasks use suitable output limits and low thinking', async () => {
  const configs = [];
  const provider = createGoogleProvider('gemini-4-hydrogen','test-key',async (_url,options) => {
    configs.push(JSON.parse(options.body).generationConfig);
    return Response.json({candidates:[{content:{parts:[{text:'{"explanation":"Một câu."}'}]}}]});
  });

  for (const [task,payload] of [
    ['classify',{candidates:['work']}],
    ['plan',{text:'danh sách bài học',catalog:[]}],
    ['explain',{concept:'phân số'}],
    ['resource_answer',{question:'Tóm tắt',evidence:[]}],
  ]) {
    await provider.generateStructured({task,...payload},new AbortController().signal);
  }

  assert.deepEqual(configs.map(config => config.maxOutputTokens),[512,512,1024,2048]);
  assert.ok(configs.every(config => config.thinkingConfig?.thinkingLevel === 'low'));
});

test('Google resource answer usage is recorded as other', async () => {
  const events = [];
  const provider = createGoogleProvider('gemini-4-hydrogen','test-key',async () =>
    Response.json({
      candidates:[{content:{parts:[{text:'{"claims":[{"text":"Tóm tắt.","locators":["Slide 1"]}]}'}]}}],
      usageMetadata:{promptTokenCount:11,candidatesTokenCount:4,totalTokenCount:15},
    }),event => events.push(event));

  await provider.generateStructured({
    task:'resource_answer',question:'Tóm tắt',evidence:[{locator:'Slide 1',content:'Nội dung'}],
  },new AbortController().signal);

  assert.equal(events[0].task,'other');
});
