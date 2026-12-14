import {action, normalize, objectFields, only, uuid, validAction} from '../../../js/buddy/common.mjs';
import {BuddyError, check, createLimiter, maxBytes, parseInput, requireAccess} from './contract.mjs';
import {authorize, identify, loadData, recheckScope, resourceTerms, verifyTarget} from './data.mjs';
import {interpret,interpretAdminQuery} from './language.mjs';
import {assignmentButton, calendar, clarify, lessonButton} from './facts.mjs';
import {resolveAssignment, resolveLesson, named, blocked} from './resolve.mjs';
import {practice,progress,result,trend,unlock,work} from './student.mjs';
import {learner,overview,review,submissionRate,support,waiting} from './teacher.mjs';
import {approvedConcept, approvedSubject, explain, readableResourceText, retrieveLessonEvidence, retrieveResourceEvidence, studyPlan} from './learning.mjs';
import {acceptClassification, acceptExplanation, acceptResourceAnswer, askModel, classification, explanation, isQueryLike} from './ai.mjs';
import {query} from './query.mjs';
import {createReadToolRegistry,resolveReadTool} from './tools.mjs';

function navigate(d,p) {
  if (/bai tap|nop|han/.test(p.q) || named(p.q,d.assignments).length || (d.context.assignmentId && !p.lesson && !/bai hoc/.test(p.q))) {
    const {item,reply} = resolveAssignment(d,p,d.assignments,true);
    if (reply) return reply;
    if (!item.open) return blocked();
    return {answer:'Chọn nút bên dưới để xem bài tập.',actions:[assignmentButton(item,d.actor.teacher && /bai nop/.test(p.q))],ref:{assignmentId:item.id}};
  }
  const {lesson,reply} = resolveLesson(d,p,true);
  if (reply) return reply;
  return {answer:'Chọn nút bên dưới để xem bài học.',actions:[lessonButton(d,lesson)],ref:{lessonId:lesson.id}};
}
const handlers = {
  work:(db,d,p) => work(d,p),
  result:(db,d,p) => result(d,p),
  trend:(db,d,p) => trend(d,p),
  mastery:(db,d,p) => progress(d,p),
  gaps:(db,d,p) => progress(d,p),
  practice:(db,d,p) => practice(d,p),
  unlock:(db,d,p) => unlock(d,p),
  overview:(db,d,p) => overview(d,p),
  support:(db,d,p) => support(d,p),
  learner:(db,d,p) => learner(d,p),
  submission_rate:(db,d,p) => submissionRate(d,p),
  waiting:(db,d,p) => waiting(d,p),
  review:(db,d,p) => review(d,p),
  study_plan:(db,d,p) => studyPlan(d,p),
  explain:(db,d,p) => explain(d,p),
  navigate:(db,d,p) => navigate(d,p),
  query,
};
const defaultToolRegistry = createReadToolRegistry(handlers);

function response(input,now,intent,source,out,role) {
  const status = out.status || 'ok';
  const ok = status !== 'refused';
  const ref = ok && out.ref && intent !== 'unknown' ? {intent,...out.ref} : null;
  return {version:1,requestId:input.requestId,status,intent,intentSource:intent === 'unknown' ? 'unresolved' : source,
    ref,asOf:new Date(now).toISOString(),sources:ok ? out.sources || [] : [],answer:out.answer,
    advice:ok ? out.advice || null : null,explanation:ok ? out.explanation || null : null,
    actions:ok ? (out.actions || []).filter(a => validAction(a,role)).slice(0,2) : [],
    choices:status === 'clarify' ? (out.choices || []).slice(0,4) : [],code:out.code || null};
}

const question = teacher => clarify(teacher ? 'Thầy/cô muốn xem tình hình lớp, bài nộp hay kết quả một học sinh?' :
  'Em muốn xem bài chưa nộp, kết quả một bài hay tỷ lệ câu đúng 7 ngày qua?');

function resourceSections(rows,maxSections = 6,maxLength = 700) {
  const sections = [];
  for (const row of rows.filter(row => readableResourceText(row.content))) {
    const locator = row.source_locator || `Phần ${row.chunk_index + 1}`;
    const previous = sections.at(-1);
    if (previous?.locator === locator) previous.content += `\n${row.content}`;
    else sections.push({locator,content:row.content});
  }
  return sections.slice(0,maxSections).map(section => {
    const content = section.content.replace(/\s+/g,' ').trim();
    return {
      locator:section.locator,
      content:content.length > maxLength ? `${content.slice(0,maxLength - 1).trimEnd()}…` : content,
    };
  });
}

function resourceOverview(rows) {
  const selected = resourceSections(rows);
  if (!selected.length) return {
    answer:'Phần văn bản trích xuất từ tài liệu chưa đủ rõ để Buddy tóm tắt đáng tin cậy. Hãy thử hỏi về một slide cụ thể hoặc kiểm tra lại nội dung đã lập chỉ mục.',
    sources:['resources'],
  };
  const excerpt = selected.map(section => {
    const label = section.locator.toLocaleUpperCase('vi');
    return `${label}\n${section.content}`;
  }).join('\n\n');
  const first = rows[0];
  return {
    answer:`Một số nội dung đầu tiên trong tài liệu đã lập chỉ mục:\n${excerpt}\nNguồn: ${first.topic_title} · ${first.lesson_title} · ${first.file_name} · ${selected.map(section => section.locator).join(', ')}`,
    ref:{lessonId:first.lesson_id},sources:['resources'],
  };
}

function resourceAnswer(answer,rows,citation = null,selected = resourceSections(rows)) {
  const first = rows[0];
  return {
    answer:`${answer}\nNguồn: ${citation || `${first.topic_title} · ${first.lesson_title} · ${first.file_name} · ${selected.map(section => section.locator).join(', ')}`}`,
    ref:{lessonId:first.lesson_id},sources:['resources'],
  };
}

function resourceMetadataQuestion(message) {
  const query = normalize(message);
  return {
    lesson:/\b(bai nao|bai hoc nao|thuoc bai nao|thuoc bai hoc nao)\b/.test(query),
    grade:/\b(lop may|khoi may)\b/.test(query),
  };
}

async function processChat(db,input,actor,options,signal,guard) {
  const {teacher,admin} = actor;
  const model = payload => askModel(options,payload,signal,() => options.consume(`ai:${db.userId}`,5),{requestId:input.requestId});
  if (input.resourceId) {
    const terms = resourceTerms(input.message);
    const metadataQuestion = resourceMetadataQuestion(input.message);
    const overview = !terms.length || metadataQuestion.lesson || metadataQuestion.grade;
    const indexedRows = (overview
      ? await db.resourceFileOverview(actor.course.id,input.resourceId,12)
      : await db.searchResourceFileChunks(actor.course.id,input.resourceId,terms,8));
    let rows = indexedRows.filter(row => readableResourceText(row.content));
    const topics = [...new Map(rows.map(row => [row.topic_id,{
      id:row.topic_id,title:row.topic_title,status:'PUBLISHED',
    }])).values()];
    const lessons = [...new Map(rows.map(row => [row.lesson_id,{
      id:row.lesson_id,topic_id:row.topic_id,title:row.lesson_title,status:'PUBLISHED',open:true,
    }])).values()];
    const evidence = overview ? null : retrieveResourceEvidence({topics,lessons,resourceChunks:rows},input.message);
    let source = 'rules';
    let out = overview && rows.length
      ? resourceOverview(rows)
      : evidence
      ? resourceAnswer(evidence.excerpt,rows,evidence.citation)
      : {
        answer:'Mình chưa tìm thấy thông tin phù hợp trong tài liệu đã chọn. Hãy thử hỏi bằng từ khóa khác hoặc bỏ chọn tài liệu để Buddy tìm trong bài học.',
        sources:['resources'],
      };
    const metadata = metadataQuestion.lesson || metadataQuestion.grade;
    if (metadata && indexedRows.length) {
      const first = indexedRows[0];
      const details = [];
      if (metadataQuestion.lesson) details.push(`bài “${first.lesson_title}” trong chủ đề “${first.topic_title}”`);
      if (metadataQuestion.grade) details.push(`lớp ${actor.classroom.grade}`);
      out = resourceAnswer(
        `Tài liệu “${first.file_name}” được gắn với ${details.join(' và ')}.`,
        indexedRows,
        `${first.topic_title} · ${first.lesson_title} · ${first.file_name}`,
      );
    }
    const needsAI = !metadata && input.aiFallback;
    if (needsAI) {
      if (!rows.length) rows = (await db.resourceFileOverview(actor.course.id,input.resourceId,12))
        .filter(row => readableResourceText(row.content));
      const aiEvidence = resourceSections(rows,4,500);
      let generated = false;
      if (aiEvidence.length && options.explainAI && options.model) {
        const first = rows[0];
        await guard();
        const suggestion = await model({
          task:'resource_answer',
          language:'vi',
          question:input.message,
          source:{
            fileName:first.file_name,
            topicTitle:first.topic_title,
            lessonTitle:first.lesson_title,
            grade:actor.classroom.grade,
          },
          evidence:aiEvidence,
        });
        await guard();
        const answer = acceptResourceAnswer(suggestion);
        if (answer) {
          out = resourceAnswer(answer,rows,null,aiEvidence);
          generated = true;
          source = 'assisted';
        }
      }
      if (!generated) {
        if (!evidence) out = resourceOverview(rows);
        if (rows.length) {
          const notice = options.explainAI && options.model
            ? 'Gemini hiện chưa phản hồi được; bên dưới là các trích đoạn đọc được trong tài liệu.'
            : 'Gemini chưa được bật cho Buddy ở môi trường này; bên dưới là các trích đoạn đọc được trong tài liệu.';
          out = {...out,answer:`${out.answer}\n\n${notice}`};
        }
      }
    }
    await guard();
    return response(input,db.now(),'explain',source,out,actor);
  }
  const parsed = admin
    ? interpretAdminQuery(input)
    : (options.interpret || interpret)(input,actor);
  parsed.queryLike = isQueryLike(parsed.q || '');
  let source = 'rules', intent = parsed.intent || parsed.direct?.intent || 'unknown';
  let out = parsed.direct, data;
  let now = db.now();
  // Kiểm tra đối tượng và tham chiếu ngay cả khi chưa nhận ra ý định.
  if ((out || intent === 'unknown') && out?.status !== 'refused' && [input.context,...input.refs].some(r => objectFields.some(k => r[k]))) {
    data = await loadData(db,actor,input,'verify');
  }
  if (!out && intent === 'unknown' && options.intentAI && options.model) {
    const candidate = classification({...parsed,context:input.context},actor);
    if (candidate) {
      const suggested = await model(candidate.payload);
      await guard();
      if (acceptClassification(candidate,suggested)) {
        source = 'assisted';
        intent = suggested.intent;
        parsed.intent = intent;
        if (candidate.kind === 'plan') {
          parsed.plan = {entity:suggested.entity,operation:suggested.operation,filter:suggested.filter};
        } else parsed.period = suggested.period === 'unspecified' ? undefined : suggested.period;
      }
    }
  }
  if (!out && intent === 'unknown') out = parsed.queryLike
    ? clarify(admin
      ? 'Mình chưa xác định được dữ liệu quản trị cần tra cứu. Hãy hỏi rõ hơn về tổng quan hệ thống, tài khoản theo số lượng, lớp học hoặc danh mục trường.'
      : 'Mình chưa xác định được dữ liệu cần tra cứu. Hãy hỏi rõ hơn về bài học, bài tập, câu hỏi, tiến độ hoặc thông báo.')
    : admin ? clarify('Buddy quản trị chỉ hỗ trợ tra cứu số liệu và danh mục được phép trong giao diện quản trị.')
      : question(teacher);
  if (!out) {
    const tool = resolveReadTool(options.toolRegistry || defaultToolRegistry,intent,actor);
    requireAccess(tool);
    if (!tool.enabled) throw new BuddyError(503,'TOOL_DISABLED');
    requireAccess(tool.risk === 'read' && !tool.requiresConfirmation);
    data = await loadData(db,actor,input,intent,parsed.plan);
    now = data.now;
    data.cal = calendar(input.context.timeZone,now);
    out = await tool.execute(db,data,parsed);
    if (source === 'rules' && intent === 'explain' &&
        !approvedConcept(approvedSubject(actor.course.title),out.ref?.concept)) {
      const evidence = retrieveResourceEvidence(data,parsed.q,out.ref?.lessonId)
        || retrieveLessonEvidence(data,parsed.q,out.ref?.lessonId);
      if (evidence) {
        const fromResource = Boolean(evidence.resource_id);
        out = {
          ...out,
          status:'ok',
          answer:`${evidence.excerpt}\nNguồn: ${evidence.citation}`,
          ref:{...out.ref,lessonId:evidence.lesson.id},
          sources:[...new Set([...(out.sources || []),fromResource ? 'resources' : 'lessons'])],
          actions:[lessonButton(data,evidence.lesson)],
        };
      }
    }
    if (source === 'rules' && ['explain','study_plan'].includes(intent)) {
      const memoryStyle = intent === 'explain' && approvedConcept(approvedSubject(actor.course.title),out.ref?.concept)
        && options.explainAI && options.model && typeof db.memoryContext === 'function'
        ? await db.memoryContext()
        : null;
      const payload = explanation(parsed,actor,out,memoryStyle);
      if (payload) {
        if (options.explainAI && options.model) {
          const text = acceptExplanation(await model(payload));
          if (text) out.explanation = text;
        }
        if (!out.explanation && (options.explainAI || payload.method || out.answer === 'Giải thích chung')) {
          out.status = 'partial';
          out.code = 'AI_UNAVAILABLE';
          if (out.answer === 'Giải thích chung') {
            out.answer = 'Mình chưa có nội dung được phép dùng để giải thích khái niệm này. Hãy mở bài học hoặc hỏi giáo viên nhé.';
            out.actions = [action(teacher ? 'content' : 'lessons')];
          } else out.answer += ' Mình chưa thể giải thích thêm lúc này.';
        }
      }
    }
  }
  await guard(data);
  return response(input,now,intent,source,out,actor);
}

// Các thao tác chỉ đọc; quyền được xác nhận lại trước khi trả dữ liệu hoặc điều hướng.
export async function execute(db,body,operation,options,signal) {
  if (!options.enabled) throw new BuddyError(503,'BUDDY_DISABLED');
  if (!options.consume(`chat:${db.userId}`,20)) throw new BuddyError(429,'RATE_LIMITED');
  const user = await identify(db);
  const {teacher,admin} = user;
  if (options.requireRuntimePolicy && typeof db.runtimePolicy !== 'function')
    throw new BuddyError(503,'LMS_UNAVAILABLE');
  const runtime = typeof db.runtimePolicy === 'function'
    ? await db.runtimePolicy()
    : {buddyEnabled:true,adminEnabled:true,intentAIEnabled:true,explainAIEnabled:true};
  const environment = typeof options.runtimeEnvironment === 'function'
    ? options.runtimeEnvironment()
    : {buddyEnabled:true,adminEnabled:true,intentAI:true,explainAI:true};
  const effective = {
    ...options,
    enabled:options.enabled && environment.buddyEnabled !== false && runtime.buddyEnabled,
    adminEnabled:options.adminEnabled && environment.adminEnabled !== false && runtime.adminEnabled,
    intentAI:options.intentAI && environment.intentAI !== false && runtime.intentAIEnabled,
    explainAI:options.explainAI && environment.explainAI !== false && runtime.explainAIEnabled,
  };
  if (admin) requireAccess(effective.adminEnabled === true);
  const probe = operation === 'access';
  if (probe) {
    check(only(body,['version','requestId','context']) && uuid(body.requestId) && body.version === 1);
    if (body.context === null) return {
      version:1,requestId:body.requestId,enabled:effective.enabled,intentAI:false,explainAI:false,
    };
  }
  if (!effective.enabled && !probe) throw new BuddyError(503,'BUDDY_DISABLED');
  const input = parseInput(probe ? {...body,message:'access'} : body,user,
    operation === 'verify' ? 'verify' : operation === 'resources' ? 'resources' : false);
  if (!admin && options.classes?.length) requireAccess(options.classes.includes(input.context.classId));
  const actor = await authorize(db,user,input.context);
  for (const ref of input.refs) {
    if (ref.concept) check(approvedConcept(approvedSubject(actor.course.title),ref.concept));
  }
  const guard = async data => {
    signal.throwIfAborted();
    const fresh = await identify(db);
    requireAccess(fresh.id === user.id && fresh.teacher === user.teacher && fresh.admin === user.admin);
    await Promise.all([authorize(db,fresh,input.context), data && recheckScope(db,data)]);
    signal.throwIfAborted();
  };
  if (operation === 'resources') {
    const resources = await db.listBuddyResources(actor.course.id);
    await guard();
    return {version:1,requestId:input.requestId,resources:resources.map(resource => ({
      id:resource.resource_id,file_name:resource.file_name,lesson_title:resource.lesson_title,
      topic_title:resource.topic_title,chunk_count:resource.chunk_count,
    }))};
  }
  if (probe) {
    if (!effective.enabled) return {
      version:1,requestId:input.requestId,enabled:false,intentAI:false,explainAI:false,
    };
    if (objectFields.some(k => input.context[k])) await loadData(db,actor,input,'verify');
    return {
      version:1,requestId:input.requestId,enabled:true,
      intentAI:!!(effective.model && effective.intentAI),explainAI:!!(effective.model && effective.explainAI),
    };
  }
  if (operation === 'verify') {
    const data = await loadData(db,actor,input,'verify');
    verifyTarget(data,input.target);
    await guard(data);
    return {version:1,requestId:input.requestId,verified:true};
  }
  return processChat(db,input,actor,effective,signal,guard);
}

async function readBody(req,signal) {
  check(req.headers.get('content-type')?.split(';')[0].trim() === 'application/json' && req.body);
  if (Number(req.headers.get('content-length')) > maxBytes) throw new BuddyError(413,'INPUT_TOO_LONG');
  const reader = req.body.getReader(), decoder = new TextDecoder();
  signal.addEventListener('abort',() => {void reader.cancel().catch(() => {});},{once:true});
  let bytes = 0, json = '';
  while (true) {
    const {value,done} = await reader.read();
    signal.throwIfAborted();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) { void reader.cancel(); throw new BuddyError(413,'INPUT_TOO_LONG'); }
    json += decoder.decode(value,{stream:true});
  }
  try { return JSON.parse(json + decoder.decode()); } catch { throw new BuddyError(400,'INVALID_INPUT'); }
}

// Lõi Web Request/Response dùng nguyên vẹn trong Node demo và Deno Edge.
export function createHandler(config) {
  const options = {
    consume:createLimiter(),
    ...config,
    observe:config?.observe || (event => console.info(JSON.stringify(event))),
    toolRegistry:createReadToolRegistry(handlers,config?.disabledTools || []),
  };
  return async req => {
    const headers = {'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8','Vary':'Origin'};
    const origin = req.headers.get('origin');
    const json = (body,status = 200) => new Response(JSON.stringify(body),{headers,status});
    let requestId = null, operation = 'unknown', status = 500, code = 'LMS_UNAVAILABLE', intent = null;
    const started = performance.now();
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal,req.signal]);
    let timer;
    try {
      if (origin) {
        requireAccess(options.allowOrigin(origin,req));
        headers['Access-Control-Allow-Origin'] = origin;
        headers['Access-Control-Allow-Headers'] = 'authorization, apikey, x-client-info, content-type';
        headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
        headers['Access-Control-Expose-Headers'] = 'Retry-After';
      }
      if (req.method === 'OPTIONS') {
        status = 204;
        operation = 'options';
        return new Response(null,{status:204,headers});
      }
      const op = new URL(req.url).pathname.match(/\/buddy-chat(?:\/(access|verify|resources))?\/?$/);
      check(op && req.method === 'POST');
      operation = op[1] || 'chat';
      timer = setTimeout(() => controller.abort(),operation === 'chat' ? 20000 : 12000);
      if (!options.enabled) throw new BuddyError(503,'BUDDY_DISABLED');
      const body = await readBody(req,signal);
      if (uuid(body?.requestId)) requestId = body.requestId;
      const db = await options.authenticate(req,signal);
      const result = await execute(db,body,op[1] || 'chat',options,signal);
      signal.throwIfAborted();
      status = 200;
      code = result?.code || null;
      intent = typeof result?.intent === 'string' ? result.intent : null;
      return json(result);
    } catch (error) {
      const err = error instanceof BuddyError ? error : new BuddyError(503,'LMS_UNAVAILABLE');
      status = err.status;
      code = err.message;
      if (err.status === 429) headers['Retry-After'] = '60';
      return json({version:1,requestId,code:err.message,retryable:err.status === 429 || err.message === 'LMS_UNAVAILABLE'},err.status);
    } finally {
      if (timer) clearTimeout(timer);
      if (operation !== 'options') options.observe({
        event:'buddy.request',
        requestId,
        operation,
        httpStatus:status,
        code,
        intent,
        durationMs:Math.max(0,Math.round(performance.now()-started)),
      });
    }
  };
}
