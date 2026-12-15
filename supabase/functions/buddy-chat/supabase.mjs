// Adapter chỉ đọc dành riêng cho Edge. Dùng Auth /user và PostgREST bằng JWT người gọi.
// Bảng, cột và bộ lọc chỉ do data.mjs/query.mjs allowlist; không lấy từ HTTP body hay AI.
import {BuddyError} from './contract.mjs';
import {uuid} from '../../../js/buddy/common.mjs';

const order = {class_members:'student_id',assignment_objectives:'assignment_id,objective_id',assignment_questions:'assignment_id,question_id',mastery:'student_id,objective_id'};
const fail = (code = 'LMS_UNAVAILABLE') => { throw new BuddyError(503,code); };

export async function connect(url,key,req,signal,request = fetch,embedQuery = null) {
  const authorization = req.headers.get('authorization');
  if (!authorization?.match(/^Bearer [^\s]+$/i)) throw new BuddyError(401,'SESSION_EXPIRED');
  if (!key || !url) fail();
  const headers = {authorization,apikey:key};
  async function read(path,init = {},missingRpcCode = null) {
    const res = await request(`${url}${path}`,{...init,headers:{...headers,...init.headers},signal,redirect:'error'});
    if (res.status === 401 || (path === '/auth/v1/user' && res.status === 403)) throw new BuddyError(401,'SESSION_EXPIRED');
    if (res.status === 403) throw new BuddyError(403,'ACCESS_DENIED');
    if (!res.ok) {
      if (missingRpcCode && [400,404].includes(res.status)) {
        const detail = await res.clone().json().catch(() => null);
        if (res.status === 404 || ['PGRST202','42883'].includes(detail?.code)) fail(missingRpcCode);
      }
      fail();
    }
    return res;
  }
  const user = await (await read('/auth/v1/user')).json();
  if (!uuid(user.id)) throw new BuddyError(401,'SESSION_EXPIRED');
  const rpc = (name,body,extra = {},missingRpcCode = null) => read(`/rest/v1/rpc/${name}`,{
    method:'POST',body:JSON.stringify(body),headers:{'Content-Type':'application/json',...extra},
  },missingRpcCode);
  const rpcJson = async (name,body,missingRpcCode = null) => {
    const value = await (await rpc(name,body,{},missingRpcCode)).json();
    if (value == null) fail();
    return value;
  };
  const searchEmbedding = async queryText => {
    if (typeof embedQuery !== 'function' || typeof queryText !== 'string' || !queryText.trim()) return null;
    try {
      const vector = await embedQuery(queryText);
      if (!Array.isArray(vector) || vector.length !== 768
          || vector.some(value => typeof value !== 'number' || !Number.isFinite(value))) fail();
      return `[${vector.join(',')}]`;
    } catch (error) {
      console.warn('Buddy semantic search fell back to keyword retrieval',{
        code:error?.code || error?.message || 'EMBEDDING_FAILED',
      });
      return null;
    }
  };
  const validResourceSearchRows = (rows,limit,hybrid) => {
    if (!Array.isArray(rows) || rows.length > limit || rows.some(row =>
      typeof row.resource_id !== 'string' || typeof row.lesson_id !== 'string'
      || typeof row.lesson_title !== 'string' || typeof row.topic_title !== 'string'
      || typeof row.file_name !== 'string' || typeof row.content !== 'string'
      || typeof row.source_locator !== 'string' || !Number.isSafeInteger(row.matched_terms)
      || (hybrid && (typeof row.hybrid_score !== 'number' || !Number.isFinite(row.hybrid_score)
        || (row.semantic_score !== null && (typeof row.semantic_score !== 'number'
          || !Number.isFinite(row.semantic_score))))))) fail();
    return rows;
  };
  const searchResourceChunks = async (courseId,lessonIds,terms,limit = 8,queryText = '') => {
    const embedding = await searchEmbedding(queryText);
    if (embedding) {
      const rows = await rpcJson('search_buddy_resource_chunks_hybrid',{
        p_course:courseId,p_lesson_ids:lessonIds,p_terms:terms,p_embedding:embedding,p_limit:limit,
      },'RESOURCE_INDEX_UNAVAILABLE');
      return validResourceSearchRows(rows,limit,true);
    }
    const rows = await rpcJson('search_buddy_resource_chunks',{
      p_course:courseId,p_lesson_ids:lessonIds,p_terms:terms,p_limit:limit,
    });
    return validResourceSearchRows(rows,limit,false);
  };
  const listBuddyResources = async courseId => {
    const rows = await rpcJson('list_buddy_resources',{p_course:courseId});
    if (!Array.isArray(rows) || rows.some(row =>
      typeof row.resource_id !== 'string' || typeof row.file_name !== 'string'
      || typeof row.lesson_title !== 'string' || typeof row.topic_title !== 'string'
      || !Number.isSafeInteger(Number(row.chunk_count)) || Number(row.chunk_count) < 1)) fail();
    return rows.map(row => ({...row,chunk_count:Number(row.chunk_count)}));
  };
  const searchResourceFileChunks = async (courseId,resourceId,terms,limit = 8,queryText = '') => {
    const embedding = await searchEmbedding(queryText);
    if (embedding) {
      const rows = await rpcJson('search_buddy_resource_file_chunks_hybrid',{
        p_course:courseId,p_resource:resourceId,p_terms:terms,p_embedding:embedding,p_limit:limit,
      },'RESOURCE_INDEX_UNAVAILABLE');
      if (!Array.isArray(rows) || rows.length > limit || rows.some(row =>
        typeof row.topic_id !== 'string')) fail();
      return validResourceSearchRows(rows,limit,true);
    }
    const rows = await rpcJson('search_buddy_resource_file_chunks',{
      p_course:courseId,p_resource:resourceId,p_terms:terms,p_limit:limit,
    });
    if (!Array.isArray(rows) || rows.length > limit || rows.some(row =>
      typeof row.resource_id !== 'string' || typeof row.lesson_id !== 'string'
      || typeof row.topic_id !== 'string' || typeof row.lesson_title !== 'string'
      || typeof row.topic_title !== 'string' || typeof row.file_name !== 'string'
      || typeof row.content !== 'string' || typeof row.source_locator !== 'string'
      || !Number.isSafeInteger(row.matched_terms))) fail();
    return rows;
  };
  const resourceFileOverview = async (courseId,resourceId,limit = 12) => {
    const rows = await rpcJson('buddy_resource_file_overview',{
      p_course:courseId,p_resource:resourceId,p_limit:limit,
    },'RESOURCE_INDEX_UNAVAILABLE');
    if (!Array.isArray(rows) || rows.length > limit || rows.some(row =>
      typeof row.resource_id !== 'string' || typeof row.lesson_id !== 'string'
      || typeof row.topic_id !== 'string' || typeof row.lesson_title !== 'string'
      || typeof row.topic_title !== 'string' || typeof row.file_name !== 'string'
      || typeof row.content !== 'string' || typeof row.source_locator !== 'string'
      || !Number.isSafeInteger(row.chunk_index))) fail();
    return rows;
  };
  async function memoryContext() {
    const value = await (await rpc('buddy_memory_context',{})).json();
    if (value === null) return null;
    if (!['concise','step_by_step','examples'].includes(value)) fail();
    return value;
  }
  async function runtimePolicy() {
    const value = await (await rpc('buddy_ai_runtime_policy',{})).json();
    if (!value || !Number.isSafeInteger(value.version) || value.version < 1 ||
        typeof value.buddyEnabled !== 'boolean' || typeof value.adminEnabled !== 'boolean' ||
        typeof value.intentAIEnabled !== 'boolean' || typeof value.explainAIEnabled !== 'boolean') fail();
    return value;
  }
  const serverTime = Date.parse(await (await rpc('server_now',{})).json());
  if (!Number.isFinite(serverTime)) fail();
  const start = performance.now();

  async function pageThrough(path,init = {}) {
    const result = [];
    let total;
    do {
      const response = await read(`${path}&limit=500&offset=${result.length}`,{...init,headers:{...init.headers,Prefer:'count=exact'}});
      const page = await response.json();
      const count = response.headers.get('content-range')?.match(/\/(\d+)$/);
      if (!count || !Array.isArray(page) || (total !== undefined && total !== +count[1])) fail();
      total = +count[1];
      if (!page.length && total > result.length) fail();
      result.push(...page);
    } while (result.length < total);
    if (result.length !== total) fail();
    return result;
  }
  async function select(table,fields,filters) {
    const query = new URLSearchParams({select:fields,order:order[table] || 'id'});
    for (const [field,value] of Object.entries(filters)) {
      if (Array.isArray(value)) {
        if (!value.length) return [];
        if (value.length > 80) {
          const all = [];
          for (let i = 0; i < value.length; i += 80) {
            all.push(...await select(table,fields,{...filters,[field]:value.slice(i,i+80)}));
          }
          return all;
        }
        query.set(field,`in.(${value.join(',')})`);
      } else query.set(field,value === null ? 'is.null' : `eq.${value}`);
    }
    return pageThrough(`/rest/v1/${table}?${query}`);
  }
  async function count(table,filters) {
    const query = new URLSearchParams({select:'id'});
    for (const [field,value] of Object.entries(filters)) {
      if (Array.isArray(value)) {
        if (!value.length) return 0;
        if (value.length > 80) {
          let total = 0;
          for (let i = 0; i < value.length; i += 80) total += await count(table,{...filters,[field]:value.slice(i,i+80)});
          return total;
        }
        query.set(field,`in.(${value.join(',')})`);
      } else query.set(field,value === null ? 'is.null' : `eq.${value}`);
    }
    const response = await read(`/rest/v1/${table}?${query}`,{method:'HEAD',headers:{Prefer:'count=exact',Range:'0-0'}});
    const total = response.headers.get('content-range')?.match(/\/(\d+)$/);
    if (!total) fail();
    const value = Number(total[1]);
    if (!Number.isSafeInteger(value)) fail();
    return value;
  }
  async function notifications(unreadOnly = false) {
    const userFilter = {user_id:user.id};
    const [total,unread] = await Promise.all([
      count('notifications',userFilter),
      count('notifications',{...userFilter,is_read:false}),
    ]);
    const query = new URLSearchParams({
      select:'title,content,is_read,created_at',user_id:`eq.${user.id}`,order:'created_at.desc',limit:'5',
    });
    if (unreadOnly) query.set('is_read','eq.false');
    const rows = await (await read(`/rest/v1/notifications?${query}`)).json();
    if (!Array.isArray(rows) || rows.length > 5) fail();
    return {total,unread,rows};
  }
  const unreadNotificationCount = () => count('notifications',{user_id:user.id,is_read:false});
  async function assignmentQuestionCount(assignmentId,teacher) {
    if (teacher) return (await select('assignment_questions','question_id',{assignment_id:assignmentId})).length;
    const unlocked = await (await rpc('student_assignment_unlocked',{p_assignment:assignmentId})).json();
    if (unlocked !== true) return null;
    const rows = await (await rpc('student_assignment_questions',{x:assignmentId})).json();
    if (!Array.isArray(rows)) fail();
    return rows.length;
  }
  async function assignmentQuestions(assignmentId,teacher) {
    if (!teacher) {
      const rows = await rpcJson('student_assignment_questions',{x:assignmentId});
      if (!Array.isArray(rows)) fail();
      return rows.map(({question_id,content,kind,options,display_order,difficulty}) =>
        ({question_id,content,kind,options,display_order,difficulty}));
    }
    const links = await select('assignment_questions','question_id,display_order',{assignment_id:assignmentId});
    if (!links.length) return [];
    const questions = await select('questions','id,content,kind,options,difficulty',{id:links.map(row => row.question_id)});
    const byId = new Map(questions.map(row => [row.id,row]));
    return links.map(link => ({...byId.get(link.question_id),display_order:link.display_order}))
      .filter(row => row.id);
  }
  async function adminClasses() {
    const rows = await rpcJson('admin_list_classes',{});
    if (!Array.isArray(rows)) fail();
    return rows.map(row => ({
      id:row.class_id,name:row.class_name,grade:row.grade,school_year:row.school_year,subject:row.subject,owner_name:row.owner_name,
      member_count:Number(row.member_count),locked:row.class_locked === true,
    }));
  }
  async function adminOnlineCount() {
    const rows = await rpcJson('admin_list_online_account_ids',{});
    if (!Array.isArray(rows)) fail();
    return rows.length;
  }
  async function schoolCatalog() {
    const [grades,classes,subjects] = await Promise.all([
      select('school_grades','grade',{}),
      select('school_classes','class_name,grade,class_number',{}),
      select('school_subjects','name',{}),
    ]);
    return {
      grades:grades.map(row => row.grade),
      classes:classes.map(row => ({name:row.class_name,grade:row.grade,number:row.class_number})),
      subjects:subjects.map(row => row.name),
    };
  }
  async function practicePlanSummaries(courseId,filter,limit) {
    const status = filter === 'all' ? null : filter.toUpperCase();
    const rows = await rpcJson('buddy_practice_plan_summaries',{
      p_course:courseId,p_status:status,p_limit:limit,
    });
    if (!Array.isArray(rows) || rows.length > limit) fail();
    return rows.map(row => {
      const total = Number(row.total_count), questionCount = Number(row.question_count);
      if (typeof row.student_name !== 'string' || typeof row.lesson_title !== 'string' ||
          typeof row.objective_code !== 'string' ||
          !['REVIEW_CONTENT','TARGETED_PRACTICE','ADVANCED_ACTIVITY'].includes(row.activity_kind) ||
          !['ACTIVE','ACCEPTED','COMPLETED','DISMISSED'].includes(row.recommendation_status) ||
          !Number.isSafeInteger(total) || total < rows.length ||
          !Number.isSafeInteger(questionCount) || questionCount < 1 || questionCount > 50) fail();
      return {
        total_count:total,student_name:row.student_name,lesson_title:row.lesson_title,
        objective_code:row.objective_code,activity_kind:row.activity_kind,
        question_count:questionCount,recommendation_status:row.recommendation_status,
      };
    });
  }
  async function practiceContentAlertCount(classId) {
    const value = Number(await rpcJson('buddy_practice_content_alert_count',{p_class:classId}));
    if (!Number.isSafeInteger(value) || value < 0) fail();
    return value;
  }
  return {userId:user.id,select,now:() => serverTime + Math.floor(performance.now()-start),
    count,notifications,unreadNotificationCount,assignmentQuestionCount,assignmentQuestions,
    adminOverview:() => rpcJson('admin_overview',{}),adminClasses,adminOnlineCount,schoolCatalog,
    practicePlanSummaries,practiceContentAlertCount,memoryContext,runtimePolicy,searchResourceChunks,
    listBuddyResources,searchResourceFileChunks,resourceFileOverview,
    unlocks:courseId => pageThrough('/rest/v1/rpc/student_course_lesson_unlock_states?order=lesson_id',{
      method:'POST',body:JSON.stringify({p_course:courseId}),headers:{'Content-Type':'application/json'},
    }),
  };
}
