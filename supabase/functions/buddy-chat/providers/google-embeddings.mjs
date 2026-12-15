export const BUDDY_EMBEDDING_DIMENSIONS = 768;
export const BUDDY_EMBEDDING_MODEL = 'gemini-embedding-001';

export function createGoogleEmbeddingProvider(key,request = fetch) {
  if (!key) return null;
  return async function embed(texts,taskType,signal) {
    if (!Array.isArray(texts) || !texts.length || texts.some(text =>
      typeof text !== 'string' || !text.trim() || text.length > 2800)) {
      throw Object.assign(new Error('EMBEDDING_INVALID_INPUT'),{code:'EMBEDDING_INVALID_INPUT'});
    }
    if (!['RETRIEVAL_QUERY','RETRIEVAL_DOCUMENT'].includes(taskType)) {
      throw Object.assign(new Error('EMBEDDING_INVALID_INPUT'),{code:'EMBEDDING_INVALID_INPUT'});
    }
    const embeddings = [];
    for (let offset = 0; offset < texts.length; offset += 100) {
      const batch = texts.slice(offset,offset+100);
      const started = performance.now();
      let response;
      try {
        response = await request(
          `https://generativelanguage.googleapis.com/v1beta/models/${BUDDY_EMBEDDING_MODEL}:batchEmbedContents`,
          {
            method:'POST',signal,redirect:'error',
            headers:{'x-goog-api-key':key,'content-type':'application/json'},
            body:JSON.stringify({requests:batch.map(text => ({
              model:`models/${BUDDY_EMBEDDING_MODEL}`,
              content:{parts:[{text}]},
              taskType,
              outputDimensionality:BUDDY_EMBEDDING_DIMENSIONS,
            }))}),
          },
        );
      } catch {
        throw Object.assign(new Error('EMBEDDING_UNAVAILABLE'),{code:'EMBEDDING_UNAVAILABLE'});
      }
      if (!response.ok) {
        throw Object.assign(new Error('EMBEDDING_UNAVAILABLE'),{
          code:'EMBEDDING_UNAVAILABLE',status:response.status,
        });
      }
      let result;
      try { result = await response.json(); }
      catch {
        throw Object.assign(new Error('EMBEDDING_FAILED'),{code:'EMBEDDING_FAILED'});
      }
      const vectors = result?.embeddings;
      if (!Array.isArray(vectors) || vectors.length !== batch.length || vectors.some(vector =>
        !Array.isArray(vector?.values) || vector.values.length !== BUDDY_EMBEDDING_DIMENSIONS
        || vector.values.some(value => typeof value !== 'number' || !Number.isFinite(value)))) {
        throw Object.assign(new Error('EMBEDDING_FAILED'),{code:'EMBEDDING_FAILED'});
      }
      const tokens = result?.usageMetadata?.promptTokenCount;
      console.info(JSON.stringify({
        event:'buddy.embedding.usage',
        provider:'google',
        model:BUDDY_EMBEDDING_MODEL,
        task:taskType,
        inputCount:batch.length,
        latencyMs:Math.max(0,Math.round(performance.now()-started)),
        promptTokens:Number.isSafeInteger(tokens)&&tokens>=0?tokens:null,
      }));
      embeddings.push(...vectors.map(vector => vector.values));
    }
    return embeddings;
  };
}
