import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUDDY_EMBEDDING_DIMENSIONS,
  BUDDY_EMBEDDING_MODEL,
  createGoogleEmbeddingProvider,
} from '../../supabase/functions/buddy-chat/providers/google-embeddings.mjs';

const vector = () => Array(BUDDY_EMBEDDING_DIMENSIONS).fill(0.125);

test('creates bounded retrieval embeddings using separate query and document task types',async() => {
  const calls = [];
  const embed = createGoogleEmbeddingProvider('test-key',async(url,options) => {
    calls.push({url,options,body:JSON.parse(options.body)});
    return Response.json({embeddings:JSON.parse(options.body).requests.map(() => ({values:vector()}))});
  });

  const result = await embed(['câu hỏi','nội dung tài liệu'],'RETRIEVAL_QUERY');
  assert.equal(result.length,2);
  assert.equal(result[0].length,BUDDY_EMBEDDING_DIMENSIONS);
  assert.equal(calls[0].url,`https://generativelanguage.googleapis.com/v1beta/models/${BUDDY_EMBEDDING_MODEL}:batchEmbedContents`);
  assert.equal(calls[0].options.headers['x-goog-api-key'],'test-key');
  assert.deepEqual(calls[0].body.requests.map(request => request.taskType),[
    'RETRIEVAL_QUERY','RETRIEVAL_QUERY',
  ]);
  assert.ok(calls[0].body.requests.every(request =>
    request.outputDimensionality === BUDDY_EMBEDDING_DIMENSIONS));

  await embed(['đoạn nguồn'],'RETRIEVAL_DOCUMENT');
  assert.equal(calls[1].body.requests[0].taskType,'RETRIEVAL_DOCUMENT');
});

test('batches long resource indexes and rejects malformed embedding results',async() => {
  let batchSizes = [];
  const embed = createGoogleEmbeddingProvider('test-key',async(_url,options) => {
    const body = JSON.parse(options.body);
    batchSizes.push(body.requests.length);
    return Response.json({embeddings:body.requests.map(() => ({values:vector()}))});
  });
  const result = await embed(Array.from({length:101},() => 'đoạn'), 'RETRIEVAL_DOCUMENT');
  assert.deepEqual(batchSizes,[100,1]);
  assert.equal(result.length,101);

  const invalid = createGoogleEmbeddingProvider('test-key',async() =>
    Response.json({embeddings:[{values:[1]}]}));
  await assert.rejects(invalid(['câu hỏi'],'RETRIEVAL_QUERY'),{code:'EMBEDDING_FAILED'});
  await assert.rejects(embed([''],'RETRIEVAL_QUERY'),{code:'EMBEDDING_INVALID_INPUT'});
});

test('reports provider outages with a stable error code',async() => {
  const embed = createGoogleEmbeddingProvider('test-key',async() => Response.json({}, {status:429}));
  await assert.rejects(embed(['câu hỏi'],'RETRIEVAL_QUERY'),{code:'EMBEDDING_UNAVAILABLE'});
});
