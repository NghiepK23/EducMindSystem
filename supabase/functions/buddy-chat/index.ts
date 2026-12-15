// EducMind · Edge Function buddy-chat. Mặc định đóng; chỉ mở sau khi xác minh RLS trên môi trường thử.
import {createHandler} from './service.mjs';
import {connect} from './supabase.mjs';
import {createGoogleProvider} from './providers/google.mjs';
import {createGoogleEmbeddingProvider} from './providers/google-embeddings.mjs';

const get = (key: string) => Deno.env.get(key) || '';
const enabled = (key: string) => get(key) === 'true';
const list = (key: string) => get(key).split(',').map(s => s.trim()).filter(Boolean);
const origins = list('BUDDY_ALLOWED_ORIGINS');
// Optional deployment allowlist. When empty, authorize() still enforces class ownership/membership.
const classes = list('BUDDY_CLASS_IDS');
const disabledTools = list('BUDDY_DISABLED_TOOLS');
const ai = enabled('BUDDY_AI_ENABLED');
const aiEnabledPerRequest = (key: string) => enabled('BUDDY_AI_ENABLED') && enabled(key);
const embeddingEnabled = enabled('BUDDY_ENABLED') && enabled('BUDDY_RESOURCE_EMBEDDINGS_ENABLED');
const embeddingProvider = embeddingEnabled
  ? createGoogleEmbeddingProvider(get('GEMINI_API_KEY'),fetch) : null;
if (embeddingEnabled && !embeddingProvider)
  console.warn('Buddy semantic retrieval disabled',{reason:'missing_gemini_api_key'});
const usageServiceKey = get('SUPABASE_SERVICE_ROLE_KEY');
let usageConfigWarningLogged = false;
const observe = async (event: Record<string, unknown>) => {
  console.info(JSON.stringify(event));
  if (event.event !== 'buddy.provider.usage') return;
  if (!usageServiceKey) {
    if (!usageConfigWarningLogged) {
      console.warn('Buddy usage persistence disabled',{reason:'missing_service_role_key'});
      usageConfigWarningLogged = true;
    }
    return;
  }
  const query = new URLSearchParams({on_conflict:'request_id,task'});
  let response: Response;
  try {
    response = await fetch(`${get('SUPABASE_URL')}/rest/v1/buddy_ai_usage_events?${query}`,{
      method:'POST',
      headers:{
        authorization:`Bearer ${usageServiceKey}`,
        apikey:usageServiceKey,
        'content-type':'application/json',
        Prefer:'resolution=ignore-duplicates,return=minimal',
      },
      signal:AbortSignal.timeout(1500),
      body:JSON.stringify({
        request_id:event.requestId,
        provider:event.provider,
        model:event.model,
        task:event.task,
        latency_ms:event.latencyMs,
        prompt_tokens:event.promptTokens,
        output_tokens:event.outputTokens,
        total_tokens:event.totalTokens,
      }),
    });
  } catch (error) {
    if (!(error instanceof TypeError) && !(error instanceof DOMException)) throw error;
    console.warn('Buddy usage persistence failed',{
      requestId:event.requestId,task:event.task,reason:'network_error',
    });
    return;
  }
  if (!response.ok) console.warn('Buddy usage persistence failed',{
    requestId:event.requestId,task:event.task,status:response.status,
  });
};

Deno.serve(createHandler({
  enabled: origins.length > 0,
  adminEnabled:true,
  classes,
  disabledTools,
  requireRuntimePolicy:true,
  runtimeEnvironment: () => ({
    buddyEnabled:enabled('BUDDY_ENABLED'),
    adminEnabled:(get('BUDDY_ADMIN_ENABLED') === '' || enabled('BUDDY_ADMIN_ENABLED')),
    intentAI:aiEnabledPerRequest('BUDDY_AI_INTENT_ENABLED'),
    explainAI:aiEnabledPerRequest('BUDDY_AI_EXPLAIN_ENABLED'),
  }),
  observe,
  allowOrigin: (origin: string) => origins.includes(origin),
  authenticate: (req: Request, signal: AbortSignal) => connect(
    get('SUPABASE_URL'),get('SUPABASE_ANON_KEY'),req,signal,fetch,
    embeddingProvider ? async query =>
      (await embeddingProvider([query],'RETRIEVAL_QUERY',signal))[0] : null,
  ),
  model: ai ? createGoogleProvider(get('BUDDY_MODEL'),get('GEMINI_API_KEY'),fetch,observe) : null,
  intentAI: ai && enabled('BUDDY_AI_INTENT_ENABLED'),
  explainAI: ai && enabled('BUDDY_AI_EXPLAIN_ENABLED'),
}));
