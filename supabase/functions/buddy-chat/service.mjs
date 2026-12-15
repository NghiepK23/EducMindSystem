import {action, normalize, objectFields, only, uuid, validAction} from '../../../js/buddy/common.mjs';
import {BuddyError, check, createLimiter, maxBytes, parseInput, requireAccess} from './contract.mjs';
import {authorize, identify, isLessonObjectiveQuestion, loadData, recheckScope, resourceTerms, verifyTarget} from './data.mjs';
import {loadSuggestions} from './suggestions.mjs';
import {interpret,interpretAdminQuery} from './language.mjs';
import {assignmentButton, calendar, clarify, lessonButton} from './facts.mjs';
import {resolveAssignment, resolveLesson, named, blocked} from './resolve.mjs';
import {practice,progress,result,trend,unlock,work} from './student.mjs';
import {learner,overview,review,submissionRate,support,waiting} from './teacher.mjs';
import {approvedConcept, approvedSubject, explain, readableResourceText, retrieveLessonEvidence, retrieveResourceEvidence, studyPlan} from './learning.mjs';
import {acceptCitedResourceAnswer, acceptClassification, acceptExplanation, askModel, classification, explanation, isQueryLike} from './ai.mjs';
import {query} from './query.mjs';
import {createReadToolRegistry,resolveReadTool} from './tools.mjs';
import {classifyResourceQuestion,explicitResourceGrade,requestedResourceLocator,selectResourceRows} from './resource-question.mjs';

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
  const sections = new Map();
  for (const row of rows.filter(row => readableResourceText(row.content))) {
    const locator = row.source_locator || `Phần ${row.chunk_index + 1}`;
    const previous = sections.get(locator);
    if (previous) previous.content += `\n${row.content}`;
    else sections.set(locator,{locator,content:row.content});
  }
  return [...sections.values()].slice(0,maxSections).map(section => {
    const content = section.content.replace(/\s+/g,' ').trim();
    return {
      locator:section.locator,
      content:content.length > maxLength ? `${content.slice(0,maxLength - 1).trimEnd()}…` : content,
    };
  });
}

function resourceQuote(rows) {
  const selected = [];
  for (const row of rows.filter(row => readableResourceText(row.content))) {
    const locator = row.source_locator || `Phần ${row.chunk_index + 1}`;
    const previous = selected.at(-1);
    if (previous?.locator === locator) previous.content += `\n${row.content}`;
    else selected.push({locator,content:row.content});
  }
  selected.splice(6);
  if (!selected.length) return {
    answer:'Không có đoạn văn bản đọc được để trích nguyên văn từ tài liệu đã chọn.',
    sources:['resources'],
  };
  const excerpt = selected.map(section => {
    const label = section.locator.toLocaleUpperCase('vi');
    return `${label}\n${section.content}`;
  }).join('\n\n');
  const first = rows[0];
  return {
    answer:`Trích đoạn từ tài liệu đã chọn:\n${excerpt}\nNguồn: ${first.topic_title} · ${first.lesson_title} · ${first.file_name} · ${selected.map(section => section.locator).join(', ')}`,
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

function resourceFallback(classification,rows,aiRequested,locator,metadata = null,evidence = []) {
  const first = metadata || rows[0];
  if (classification.intent === 'quote' && rows.length) return resourceQuote(rows);
  if (classification.intent === 'identify' && first) {
    const details = [];
    if (classification.wantsLesson) details.push(`bài “${first.lesson_title}” trong chủ đề “${first.topic_title}”`);
    if (classification.wantsGrade) {
      const grade = explicitResourceGrade(evidence);
      details.push(grade ? `lớp ${grade}` : 'khối lớp chưa xác định được từ nội dung file');
    }
    if (classification.wantsSubject && first.course_title) details.push(`khóa học “${first.course_title}”`);
    const locators = [...new Set(evidence.map(section => section.locator).filter(Boolean))];
    const answer = `Tài liệu “${first.file_name}” ${details.length ? `được gắn với ${details.join(' và ')}` : 'đã được tìm thấy'}.${aiRequested ? ' Gemini chưa tổng hợp thêm được câu trả lời lần này.' : ''}`;
    const citation = `${first.topic_title} · ${first.lesson_title} · ${first.file_name}${locators.length ? ` · ${locators.join(', ')}` : ''}`;
    return rows.length
      ? resourceAnswer(answer,rows,citation,evidence)
      : {answer:`${answer}\nNguồn: ${citation}`,ref:{lessonId:first.lesson_id},sources:['resources']};
  }
  if (!rows.length) return {
    answer:locator
      ? `Mình chưa tìm thấy nội dung đọc được ở Slide/Trang ${locator} trong tài liệu đã chọn.`
      : 'Mình chưa tìm thấy nội dung đọc được phù hợp trong tài liệu đã chọn.',
    sources:['resources'],
  };
  const locators = [...new Set(evidence.map(section => section.locator).filter(Boolean))].slice(0,4);
  const where = locators.length ? ` tại ${locators.join(', ')}` : '';
  const citation = `${first.topic_title} · ${first.lesson_title} · ${first.file_name}${locators.length ? ` · ${locators.join(', ')}` : ''}`;
  return {
    answer:`Mình tìm thấy phần liên quan${where}, nhưng ${aiRequested
      ? 'Gemini chưa tổng hợp được câu trả lời lần này.'
      : 'chưa thể tổng hợp câu trả lời nếu chưa bật Hỗ trợ AI.'} Bạn có thể hỏi về một slide cụ thể hoặc yêu cầu trích nguyên văn.\nNguồn: ${citation}`,
    ref:{lessonId:first.lesson_id},sources:['resources'],
  };
}

async function processChat(db,input,actor,options,signal,guard) {
  const {teacher,admin} = actor;
  const model = payload => askModel(options,payload,signal,() => options.consume(`ai:${db.userId}`,5),{requestId:input.requestId});
  if (input.resourceId) {
    const resourceQuestion = classifyResourceQuestion(input.message);
    console.info('Buddy resource question received',{
      requestId:input.requestId,
      aiFallbackRequested:input.aiFallback === true,
      resourceIntent:resourceQuestion.intent,
    });
    const terms = resourceTerms(`${input.message} ${input.previous?.question || ''}`);
    const locator = requestedResourceLocator(input.message,input.previous?.question);
    const overview = !terms.length || resourceQuestion.intent === 'identify' || resourceQuestion.intent === 'summary';
    const indexedRows = (overview
      ? await db.resourceFileOverview(actor.course.id,input.resourceId,20)
      : await db.searchResourceFileChunks(actor.course.id,input.resourceId,terms,8,
        `${input.message} ${input.previous?.question || ''}`.slice(0,2800)));
    const metadata = indexedRows[0] ? {...indexedRows[0],course_title:actor.course.title} : null;
    const rows = selectResourceRows(indexedRows.filter(row => readableResourceText(row.content)),resourceQuestion,locator);
    const aiEvidence = resourceSections(rows,resourceQuestion.intent === 'summary' ? 8 : 5,500);
    let source = 'rules';
    let out = resourceFallback(resourceQuestion,rows,!!input.aiFallback,locator,metadata,aiEvidence);
    const needsAI = !!input.aiFallback && resourceQuestion.intent !== 'quote';
    if (needsAI) {
      const skipReason = !options.explainAI ? 'explain_ai_disabled'
        : !options.model ? 'model_unavailable'
          : !aiEvidence.length ? 'no_readable_evidence' : null;
      if (skipReason) console.warn('Buddy Gemini resource answer skipped',{
        requestId:input.requestId,reason:skipReason,
      });
      let generated = false;
      if (aiEvidence.length && options.explainAI && options.model) {
        const first = rows[0];
        await guard();
        const suggestion = await model({
          task:'resource_answer',
          language:'vi',
          resourceIntent:resourceQuestion.intent,
          question:input.message,
          ...(input.previous ? {previous:{
            question:input.previous.question,
            answer:input.previous.answer,
          }} : {}),
          source:{
            fileName:first.file_name,
            courseTitle:actor.course.title,
            topicTitle:first.topic_title,
            lessonTitle:first.lesson_title,
          },
          evidence:aiEvidence,
        });
        await guard();
        const answer = acceptCitedResourceAnswer(suggestion,aiEvidence);
        if (answer) {
          const citedEvidence = aiEvidence.filter(section => answer.locators.includes(section.locator));
          const claims = answer.claims.map(claim =>
            `${claim.text} [${claim.locators.join(', ')}]`).join('\n');
          out = resourceAnswer(claims,rows,null,citedEvidence);
          generated = true;
          source = 'assisted';
        } else if (suggestion) {
          console.warn('Buddy Gemini resource answer rejected',{
            requestId:input.requestId,
            reason:'invalid_claims_or_citations',
          });
        }
      }
      if (!generated) out = resourceFallback(resourceQuestion,rows,true,locator,metadata,aiEvidence);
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
    if (source === 'rules' && intent === 'explain' && !isLessonObjectiveQuestion(parsed.q) &&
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
  if (operation === 'suggestions')
    check(only(body,['version','requestId','context']) && uuid(body.requestId) && body.version === 1);
  if (!effective.enabled && !probe) throw new BuddyError(503,'BUDDY_DISABLED');
  const input = parseInput(probe || operation === 'suggestions'
    ? {...body,message:probe ? 'access' : 'suggestions'} : body,user,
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
  if (operation === 'suggestions') {
    const suggestions = await loadSuggestions(db,actor,input,guard,signal);
    return {version:1,requestId:input.requestId,suggestions};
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
      const op = new URL(req.url).pathname.match(/\/buddy-chat(?:\/(access|verify|resources|suggestions))?\/?$/);
      check(op && req.method === 'POST');
      operation = op[1] || 'chat';
      timer = setTimeout(() => controller.abort(),operation === 'chat' ? 40000 : 12000);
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
