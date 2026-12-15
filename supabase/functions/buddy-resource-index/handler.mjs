import {BUDDY_EMBEDDING_DIMENSIONS} from '../buddy-chat/providers/google-embeddings.mjs';

const uuid = value => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const json = (body,status,headers = {}) => new Response(JSON.stringify(body),{
  status,headers:{'content-type':'application/json; charset=utf-8',...headers},
});

function validChunks(chunks) {
  if (!Array.isArray(chunks) || chunks.length < 1 || chunks.length > 160) return false;
  let total = 0;
  return chunks.every(chunk => {
    if (!chunk || typeof chunk !== 'object' || Array.isArray(chunk)
        || Object.keys(chunk).some(key => !['source_locator','content','search_text'].includes(key))
        || typeof chunk.source_locator !== 'string' || chunk.source_locator.length > 120
        || typeof chunk.content !== 'string' || chunk.content.length < 1 || chunk.content.length > 1400
        || typeof chunk.search_text !== 'string' || chunk.search_text.length < 1 || chunk.search_text.length > 2800
        || !/^[a-z0-9 ]+$/.test(chunk.search_text)) return false;
    total += chunk.content.length;
    return total <= 224000;
  });
}

export function createResourceIndexHandler({
  supabaseUrl,anonKey,allowedOrigins = [],embeddingEnabled = false,embed,request = fetch,
}) {
  const rpc = async (name,body,authorization,signal) => request(
    `${supabaseUrl}/rest/v1/rpc/${name}`,
    {
      method:'POST',signal,redirect:'error',
      headers:{authorization,apikey:anonKey,'content-type':'application/json'},
      body:JSON.stringify(body),
    },
  );
  return async req => {
    const origin = req.headers.get('origin');
    const headers = {
      Vary:'Origin',
      ...(origin && allowedOrigins.includes(origin) ? {'access-control-allow-origin':origin} : {}),
      'access-control-allow-headers':'authorization, apikey, content-type, x-client-info',
      'access-control-allow-methods':'POST, OPTIONS',
    };
    if (req.method === 'OPTIONS') return new Response(null,{status:204,headers});
    if (origin && !allowedOrigins.includes(origin)) return json({error:'ACCESS_DENIED'},403,headers);
    if (req.method !== 'POST') return json({error:'METHOD_NOT_ALLOWED'},405,headers);
    if (!supabaseUrl || !anonKey || (embeddingEnabled && typeof embed !== 'function'))
      return json({error:'EMBEDDING_UNAVAILABLE'},503,headers);
    const authorization = req.headers.get('authorization');
    if (!authorization?.match(/^Bearer [^\s]+$/i)) return json({error:'SESSION_EXPIRED'},401,headers);
    let body;
    try {
      const text = await req.text();
      if (new TextEncoder().encode(text).length > 1048576) return json({error:'INPUT_TOO_LARGE'},413,headers);
      body = JSON.parse(text);
    } catch {
      return json({error:'INVALID_INPUT'},400,headers);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).some(key => !['resourceId','contentHash','chunks'].includes(key))
        || !uuid(body.resourceId) || !/^[0-9a-f]{64}$/.test(body.contentHash || '')
        || !validChunks(body.chunks)) return json({error:'INVALID_INPUT'},400,headers);

    try {
      const userResponse = await request(`${supabaseUrl}/auth/v1/user`,{
        headers:{authorization,apikey:anonKey},signal:req.signal,redirect:'error',
      });
      if (!userResponse.ok) return json({error:'SESSION_EXPIRED'},401,headers);
      const user = await userResponse.json();
      if (!uuid(user?.id)) return json({error:'SESSION_EXPIRED'},401,headers);

      const claimed = await rpc('claim_buddy_resource_indexing',{
        p_resource:body.resourceId,
      },authorization,req.signal);
      if (!claimed.ok) {
        const detail = await claimed.json().catch(() => null);
        const status = detail?.message === 'INDEXING_IN_PROGRESS' ? 409
          : claimed.status === 401 ? 401 : claimed.status === 403 ? 403 : 503;
        const code = detail?.message === 'INDEXING_IN_PROGRESS' ? 'INDEXING_IN_PROGRESS'
          : status === 401 ? 'SESSION_EXPIRED' : status === 403 ? 'ACCESS_DENIED'
          : 'INDEXING_UNAVAILABLE';
        return json({error:code},status,headers);
      }
      if (await claimed.json() !== true) return json({error:'INDEXING_UNAVAILABLE'},503,headers);

      let chunks = body.chunks;
      let semantic = embeddingEnabled;
      if (semantic) {
        const policyResponse = await rpc('buddy_ai_runtime_policy',{},authorization,req.signal);
        if (!policyResponse.ok) return json({error:'INDEXING_UNAVAILABLE'},503,headers);
        const policy = await policyResponse.json();
        if (!policy || !Number.isSafeInteger(policy.version) || policy.version < 1
            || typeof policy.buddyEnabled !== 'boolean' || typeof policy.adminEnabled !== 'boolean'
            || typeof policy.intentAIEnabled !== 'boolean' || typeof policy.explainAIEnabled !== 'boolean') {
          return json({error:'INDEXING_UNAVAILABLE'},503,headers);
        }
        semantic = policy.buddyEnabled;
      }
      if (semantic) {
        const vectors = await embed(body.chunks.map(chunk => chunk.content),'RETRIEVAL_DOCUMENT',req.signal);
        if (!Array.isArray(vectors) || vectors.length !== body.chunks.length || vectors.some(vector =>
          !Array.isArray(vector) || vector.length !== BUDDY_EMBEDDING_DIMENSIONS
          || vector.some(value => typeof value !== 'number' || !Number.isFinite(value)))) {
          throw Object.assign(new Error('EMBEDDING_FAILED'),{code:'EMBEDDING_FAILED'});
        }
        chunks = body.chunks.map((chunk,index) => ({...chunk,embedding:vectors[index]}));
      }
      const saved = await rpc('save_buddy_resource_chunks',{
        p_resource:body.resourceId,
        p_content_hash:body.contentHash,
        p_chunks:chunks,
      },authorization,req.signal);
      if (!saved.ok) {
        const detail = await saved.json().catch(() => null);
        const status = saved.status === 401 ? 401 : saved.status === 403 ? 403
          : detail?.code === '22023' ? 400 : 503;
        const code = status === 401 ? 'SESSION_EXPIRED'
          : status === 403 ? 'ACCESS_DENIED'
          : status === 400 ? 'INVALID_INPUT' : 'INDEXING_UNAVAILABLE';
        return json({error:code},status,headers);
      }
      const count = await saved.json();
      if (count !== body.chunks.length) return json({error:'INDEXING_UNAVAILABLE'},503,headers);
      return json({count,semantic},200,headers);
    } catch (error) {
      const code = error?.code === 'EMBEDDING_INVALID_INPUT'
        ? 'INVALID_INPUT' : error?.code === 'EMBEDDING_FAILED'
          ? 'EMBEDDING_FAILED' : 'EMBEDDING_UNAVAILABLE';
      console.error('Buddy resource indexing failed',{resourceId:body.resourceId,code});
      return json({error:code},code === 'INVALID_INPUT' ? 400 : 503,headers);
    }
  };
}
