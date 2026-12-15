import assert from 'node:assert/strict';
import test from 'node:test';
import {createHandler} from '../../supabase/functions/buddy-chat/service.mjs';
import {buildSuggestionIds} from '../../supabase/functions/buddy-chat/suggestions.mjs';
import {interpret,interpretAdminQuery} from '../../supabase/functions/buddy-chat/language.mjs';
import {validQueryPlan} from '../../supabase/functions/buddy-chat/query.mjs';
import {promptCatalog,prompts} from '../../js/buddy/view.mjs';

const classId = 'c3e6e2fc-7d70-4ac7-a74f-2ac5c001ed44';
const courseId = '3b01ec51-151e-48f0-ac0a-f6b71deeb922';
const lessonId = '8d45acd6-4dd7-4af6-951a-e94bd4758643';
const assignmentId = '29e0e737-ff45-424e-a21c-a068247e81c8';
const studentId = 'f7f2037e-29c2-42de-9ab1-98ac44af0144';
const baseContext = {classId,courseId,timeZone:'Asia/Ho_Chi_Minh',page:'home'};

test('every dynamic welcome card maps to a supported role-authorized question',() => {
  const scopes = [
    {admin:true,context:{page:'adminClasses',timeZone:'UTC'}},
    {teacher:true,context:baseContext},
    {teacher:true,context:{...baseContext,page:'report'}},
    {teacher:true,context:{...baseContext,lessonId}},
    {teacher:true,context:{...baseContext,assignmentId}},
    {teacher:true,context:{...baseContext,studentId}},
    {student:true,context:baseContext},
    {student:true,context:{...baseContext,page:'progress'}},
    {student:true,context:{...baseContext,lessonId}},
    {student:true,context:{...baseContext,assignmentId}},
    {student:true,context:{...baseContext,lessonId},locked:true},
  ];

  for (const scope of scopes) {
    const cards = promptCatalog(scope);
    assert.ok(cards.length >= 4,JSON.stringify(scope.context));
    assert.equal(new Set(cards.map(card => card.id)).size,cards.length);
    assert.deepEqual(prompts(scope,cards.map(card => card.id)).length,cards.length);
    for (const card of cards) {
      if (scope.admin) {
        const parsed = interpretAdminQuery({message:card.text,context:scope.context});
        assert.equal(parsed.intent,'query',card.text);
        assert.equal(validQueryPlan(parsed.plan,{admin:true}),true,card.text);
      } else {
        const actor = {teacher:scope.teacher,classroom:{name:'10A1'}};
        const parsed = interpret({message:card.text,context:scope.context,refs:[]},actor);
        assert.notEqual(parsed.intent,'unknown',card.text);
        if (parsed.plan) assert.equal(validQueryPlan(parsed.plan,actor),true,card.text);
      }
    }
  }
});

test('suggestion selection changes with scoped data and remains capped at eight',() => {
  const adminContext = {page:'adminClasses',timeZone:'UTC'};
  const adminBase = buildSuggestionIds({admin:true},adminContext,null,{
    overview:{
      users:{total:10,students:6,teachers:3,administrators:1,new_7d:0},
      classes:{total:4,active:3,archived:1},
      content:{courses:4,lessons:9,assignments:8},
    },
    classes:[],lockedAccounts:0,onlineCount:0,
  });
  const adminChanged = buildSuggestionIds({admin:true},adminContext,null,{
    overview:{
      users:{total:10,students:6,teachers:3,administrators:1,new_7d:2},
      classes:{total:4,active:3,archived:1},
      content:{courses:4,lessons:9,assignments:8},
    },
    classes:[{locked:true}],lockedAccounts:2,onlineCount:3,
  });
  assert.ok(adminChanged.length <= 8);
  assert.ok(adminChanged.includes('tai-khoan-bi-khoa'));
  assert.ok(adminChanged.includes('lop-bi-khoa'));
  assert.ok(adminChanged.includes('tai-khoan-moi'));
  assert.notDeepEqual(adminBase,adminChanged);

  const emptyStudent = {
    now:Date.now(),assignments:[],submissions:[],lessons:[],objectives:[],mastery:[],gaps:[],recs:[],
  };
  const studentBase = buildSuggestionIds({teacher:false,admin:false},baseContext,emptyStudent,{unreadCount:0});
  const studentChanged = buildSuggestionIds({teacher:false,admin:false},baseContext,{
    ...emptyStudent,
    lessons:[{id:lessonId,open:true}],
    objectives:[{id:'objective-1'}],
    mastery:[{objective_id:'objective-1'}],
    recs:[{id:'recommendation-1'}],
  },{unreadCount:2});
  assert.equal(studentBase.length,4);
  assert.ok(studentChanged.length > studentBase.length);
  assert.ok(studentChanged.includes('thong-bao-chua-doc'));
  assert.ok(studentChanged.length <= 8);
  const lockedStudent = buildSuggestionIds({teacher:false,admin:false},{...baseContext,lessonId},{
    ...emptyStudent,lessons:[{id:lessonId,open:false}],
  },{unreadCount:0});
  assert.ok(lockedStudent.includes('dieu-kien-mo-bai'));

  const emptyTeacher = {
    assignments:[],students:[],submissions:[],lessons:[],objectives:[],mastery:[],gaps:[],recs:[],
  };
  const teacherBase = buildSuggestionIds({teacher:true},baseContext,emptyTeacher);
  const teacherChanged = buildSuggestionIds({teacher:true},baseContext,{
    ...emptyTeacher,
    assignments:[{id:assignmentId,status:'PUBLISHED'}],
    students:[{id:studentId,name:'Học sinh'}],
    lessons:[{id:lessonId,topic_id:'topic-1',title:'Bài 1'}],
    objectives:[{id:'objective-1',lesson_id:lessonId,code:'LO01'}],
    mastery:[{student_id:studentId,objective_id:'objective-1',mastery_score:.4}],
    gaps:[{student_id:studentId,objective_id:'objective-1'}],
  });
  assert.ok(teacherChanged.length > teacherBase.length);
  assert.ok(teacherChanged.includes('ho-tro-hoc-sinh') || teacherChanged.includes('lo-hong-mo'));
  assert.ok(teacherChanged.length <= 8);
});

test('suggestions operation returns only prompt IDs after authorization and scope recheck',async () => {
  const userId = '7769c5e1-1b3a-419c-8e92-06c40f22e14e';
  const db = {
    userId,
    select:async table => table === 'profiles' ? [{id:userId,role:'ADMIN',account_locked:false}] : [],
    runtimePolicy:async () => ({
      version:3,buddyEnabled:true,adminEnabled:true,intentAIEnabled:false,explainAIEnabled:false,
    }),
    adminOverview:async () => ({
      users:{total:10,students:6,teachers:3,administrators:1,new_7d:2},
      classes:{total:4,active:3,archived:1},
      content:{courses:4,lessons:9,assignments:8},
    }),
    adminClasses:async () => [{locked:true}],
    adminOnlineCount:async () => 2,
    count:async () => 1,
  };
  const requestId = 'd40a85c1-21c5-448f-a2f0-a75569f67d7f';
  const handler = createHandler({
    enabled:true,adminEnabled:true,
    authenticate:async () => db,
    allowOrigin:() => true,
  });
  const response = await handler(new Request('https://educmind.test/functions/v1/buddy-chat/suggestions',{
    method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({version:1,requestId,context:{page:'adminClasses',timeZone:'UTC'}}),
  }));
  const result = await response.json();

  assert.equal(response.status,200);
  assert.deepEqual(Object.keys(result).sort(),['requestId','suggestions','version']);
  assert.equal(result.requestId,requestId);
  assert.ok(result.suggestions.includes('lop-bi-khoa'));
  assert.ok(result.suggestions.every(id => typeof id === 'string'));

  const invalid = await handler(new Request('https://educmind.test/functions/v1/buddy-chat/suggestions',{
    method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({version:1,requestId,context:{page:'adminClasses',timeZone:'UTC'},message:'ignored'}),
  }));
  assert.equal(invalid.status,400);
});

test('student and teacher suggestion requests load only their authorized class scope',async () => {
  const teacherId = '7769c5e1-1b3a-419c-8e92-06c40f22e14e';
  const studentUserId = 'f7f2037e-29c2-42de-9ab1-98ac44af0144';
  const rows = {
    profiles:[
      {id:teacherId,role:'TEACHER',account_locked:false,full_name:'Giáo viên'},
      {id:studentUserId,role:'STUDENT',account_locked:false,full_name:'Học sinh'},
    ],
    classes:[{
      id:classId,name:'10A1',grade:10,admin_locked:false,owner_teacher_id:teacherId,deleted_at:null,
    }],
    courses:[{
      id:courseId,class_id:classId,title:'Tin học',deleted_at:null,sequential_unlock:false,
      mastery_need_threshold:.5,mastery_good_threshold:.8,
    }],
    class_members:[{class_id:classId,student_id:studentUserId,joined_at:'2026-01-01T00:00:00Z'}],
  };
  const handler = createHandler({
    enabled:true,adminEnabled:true,
    authenticate:async request => {
      const userId = request.headers.get('x-user-id');
      return {
        userId,
        runtimePolicy:async () => ({
          version:3,buddyEnabled:true,adminEnabled:true,intentAIEnabled:false,explainAIEnabled:false,
        }),
        now:() => Date.now(),
        unlocks:async () => [],
        unreadNotificationCount:async () => 0,
        select:async (table,_fields,filters = {}) => (rows[table] || []).filter(row =>
          Object.entries(filters).every(([field,value]) =>
            value === null ? row[field] == null : Array.isArray(value) ? value.includes(row[field]) : row[field] === value)),
      };
    },
  });
  const ask = async (userId,requestId) => {
    const response = await handler(new Request('https://educmind.test/functions/v1/buddy-chat/suggestions',{
      method:'POST',
      headers:{'content-type':'application/json','x-user-id':userId},
      body:JSON.stringify({version:1,requestId,context:{...baseContext}}),
    }));
    assert.equal(response.status,200);
    return response.json();
  };
  const [teacherReply,studentReply] = await Promise.all([
    ask(teacherId,'00000000-0000-4000-8000-000000000001'),
    ask(studentUserId,'00000000-0000-4000-8000-000000000002'),
  ]);
  assert.ok(teacherReply.suggestions.every(id => promptCatalog({teacher:true,context:baseContext}).some(card => card.id === id)));
  assert.ok(studentReply.suggestions.every(id => promptCatalog({student:true,context:baseContext}).some(card => card.id === id)));
  assert.notDeepEqual(teacherReply.suggestions,studentReply.suggestions);
  assert.doesNotMatch(JSON.stringify([teacherReply,studentReply]),/10A1|Giáo viên|Học sinh/);
});
