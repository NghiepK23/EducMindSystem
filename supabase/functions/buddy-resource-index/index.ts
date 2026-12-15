import {createGoogleEmbeddingProvider} from '../buddy-chat/providers/google-embeddings.mjs';
import {createResourceIndexHandler} from './handler.mjs';

const get = (key: string) => Deno.env.get(key) || '';
const allowedOrigins = get('BUDDY_ALLOWED_ORIGINS').split(',').map(value => value.trim()).filter(Boolean);
const embeddingEnabled = get('BUDDY_ENABLED') === 'true'
  && get('BUDDY_RESOURCE_EMBEDDINGS_ENABLED') === 'true';

Deno.serve(createResourceIndexHandler({
  supabaseUrl:get('SUPABASE_URL'),
  anonKey:get('SUPABASE_ANON_KEY'),
  allowedOrigins,
  embeddingEnabled,
  embed:embeddingEnabled ? createGoogleEmbeddingProvider(get('GEMINI_API_KEY'),fetch) : null,
}));
