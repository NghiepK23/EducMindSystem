import assert from 'node:assert/strict';
import test from 'node:test';
import {createResourceIndexHandler} from '../../supabase/functions/buddy-resource-index/handler.mjs';

const resourceId = 'c5e0d111-38cd-478c-9a0f-1aa000ee0114';
const chunks = [{source_locator:'Trang 1',content:'Nội dung trang một.',search_text:'noi dung trang mot'}];
const request = (body,headers = {}) => new Request('https://edge.test/buddy-resource-index',{
  method:'POST',
  headers:{authorization:'Bearer session-token',origin:'https://educmind.test','content-type':'application/json',...headers},
  body:JSON.stringify(body),
});

test('authorizes before embedding and saves generated document vectors',async() => {
  const calls = [];
  const handler = createResourceIndexHandler({
    supabaseUrl:'https://project.test',anonKey:'public-key',allowedOrigins:['https://educmind.test'],
    embeddingEnabled:true,
    embed:async(texts,taskType) => {
      calls.push({type:'embed',texts,taskType});
      return [Array(768).fill(0.25)];
    },
    request:async(url,options) => {
      calls.push({url,body:JSON.parse(options.body || '{}')});
      if (url.endsWith('/auth/v1/user')) return Response.json({id:'c5e0d111-38cd-478c-9a0f-1aa000ee0114'});
      if (url.endsWith('/rpc/claim_buddy_resource_indexing')) return Response.json(true);
      if (url.endsWith('/rpc/buddy_ai_runtime_policy')) return Response.json({
        version:1,buddyEnabled:true,adminEnabled:true,intentAIEnabled:true,explainAIEnabled:true,
      });
      if (url.endsWith('/rpc/save_buddy_resource_chunks')) return Response.json(1);
      throw new Error(`Unexpected request: ${url}`);
    },
  });
  const response = await handler(request({
    resourceId,contentHash:'a'.repeat(64),chunks,
  }));
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{count:1,semantic:true});
  assert.equal(calls[1].url,'https://project.test/rest/v1/rpc/claim_buddy_resource_indexing');
  assert.equal(calls[2].url,'https://project.test/rest/v1/rpc/buddy_ai_runtime_policy');
  assert.equal(calls[3].type,'embed');
  assert.equal(calls[3].taskType,'RETRIEVAL_DOCUMENT');
  assert.equal(calls[4].url,'https://project.test/rest/v1/rpc/save_buddy_resource_chunks');
  assert.equal(calls[4].body.p_chunks[0].embedding.length,768);
});

test('does not send resource text to the provider when indexing permission is denied',async() => {
  let embedded = false;
  const handler = createResourceIndexHandler({
    supabaseUrl:'https://project.test',anonKey:'public-key',allowedOrigins:['https://educmind.test'],
    embeddingEnabled:true,
    embed:async() => {embedded = true; return [];},
    request:async url => {
      if (url.endsWith('/auth/v1/user')) return Response.json({id:resourceId});
      if (url.endsWith('/rpc/claim_buddy_resource_indexing')) return Response.json({message:'ACCESS_DENIED'},{status:403});
      throw new Error(`Unexpected request: ${url}`);
    },
  });
  const response = await handler(request({resourceId,contentHash:'b'.repeat(64),chunks}));
  assert.equal(response.status,403);
  assert.deepEqual(await response.json(),{error:'ACCESS_DENIED'});
  assert.equal(embedded,false);
});

test('rejects invalid input and unapproved origins before any external calls',async() => {
  let called = false;
  const handler = createResourceIndexHandler({
    supabaseUrl:'https://project.test',anonKey:'public-key',allowedOrigins:['https://educmind.test'],
    embed:async() => {called = true; return [];},
    request:async() => {called = true; throw new Error('should not call');},
  });
  const invalid = await handler(request({resourceId,contentHash:'bad',chunks}));
  assert.equal(invalid.status,400);
  const denied = await handler(request({
    resourceId,contentHash:'c'.repeat(64),chunks,
  },{origin:'https://attacker.test'}));
  assert.equal(denied.status,403);
  assert.equal(called,false);
});

test('keeps lexical indexing available when semantic embeddings are disabled',async() => {
  const calls = [];
  const handler = createResourceIndexHandler({
    supabaseUrl:'https://project.test',anonKey:'public-key',
    allowedOrigins:['https://educmind.test'],
    request:async(url,options) => {
      calls.push({url,body:JSON.parse(options.body || '{}')});
      if (url.endsWith('/auth/v1/user')) return Response.json({id:resourceId});
      if (url.endsWith('/rpc/claim_buddy_resource_indexing')) return Response.json(true);
      if (url.endsWith('/rpc/save_buddy_resource_chunks')) return Response.json(1);
      throw new Error(`Unexpected request: ${url}`);
    },
  });
  const response = await handler(request({resourceId,contentHash:'d'.repeat(64),chunks}));
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{count:1,semantic:false});
  assert.deepEqual(calls[2].body.p_chunks,chunks);
});

test('respects the runtime Buddy kill switch before sending document content to Gemini',async() => {
  let embedded = false;
  const calls = [];
  const handler = createResourceIndexHandler({
    supabaseUrl:'https://project.test',anonKey:'public-key',allowedOrigins:['https://educmind.test'],
    embeddingEnabled:true,
    embed:async() => {embedded = true; return [Array(768).fill(0.1)];},
    request:async(url,options) => {
      calls.push({url,body:JSON.parse(options.body || '{}')});
      if (url.endsWith('/auth/v1/user')) return Response.json({id:resourceId});
      if (url.endsWith('/rpc/claim_buddy_resource_indexing')) return Response.json(true);
      if (url.endsWith('/rpc/buddy_ai_runtime_policy')) return Response.json({
        version:1,buddyEnabled:false,adminEnabled:true,intentAIEnabled:true,explainAIEnabled:true,
      });
      if (url.endsWith('/rpc/save_buddy_resource_chunks')) return Response.json(1);
      throw new Error(`Unexpected request: ${url}`);
    },
  });
  const response = await handler(request({resourceId,contentHash:'e'.repeat(64),chunks}));
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{count:1,semantic:false});
  assert.equal(embedded,false);
  assert.deepEqual(calls.at(-1).body.p_chunks,chunks);
});
