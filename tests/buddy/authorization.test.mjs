import assert from 'node:assert/strict';
import test from 'node:test';
import {authorize} from '../../supabase/functions/buddy-chat/data.mjs';
import {BuddyError, parseInput} from '../../supabase/functions/buddy-chat/contract.mjs';

const classId = 'c3e6e2fc-7d70-4ac7-a74f-2ac5c001ed44';
const courseId = '3b01ec51-151e-48f0-ac0a-f6b71deeb922';
const studentId = '7769c5e1-1b3a-419c-8e92-06c40f22e14e';
const context = {classId, courseId};
const student = {teacher:false,admin:false};
const classrooms = [{id:classId,name:'10A1',grade:10,admin_locked:false,owner_teacher_id:'a503aa50-2517-447a-b138-f4d03a80b640'}];
const courses = [{id:courseId,class_id:classId,title:'Tin học',sequential_unlock:false}];

test('allows an admin Buddy request from AI Control Center', () => {
  const request = parseInput({
    version:1,
    requestId:'b2388920-3fcf-46a1-b8d3-e7685d4cb687',
    message:'Buddy có thể hỗ trợ những việc gì trong EducMind?',
    context:{page:'adminAiGovernance',timeZone:'Asia/Ho_Chi_Minh'},
  },{teacher:false,admin:true});

  assert.equal(request.context.page,'adminAiGovernance');
});

test('parses resource-list requests only for a class-scoped non-admin context', () => {
  const request = parseInput({
    version:1,
    requestId:'b2388920-3fcf-46a1-b8d3-e7685d4cb687',
    context:{...context,page:'home',timeZone:'Asia/Ho_Chi_Minh'},
  },student,'resources');
  assert.deepEqual(request.context,{...context,page:'home',timeZone:'Asia/Ho_Chi_Minh'});
  assert.throws(() => parseInput({
    version:1,
    requestId:'b2388920-3fcf-46a1-b8d3-e7685d4cb687',
    context:{page:'adminAiGovernance',timeZone:'Asia/Ho_Chi_Minh'},
  },{teacher:false,admin:true},'resources'),{message:'INVALID_INPUT'});
});

test('accepts a valid file scope and rejects malformed resource identifiers', () => {
  const input = {
    version:1,
    requestId:'b2388920-3fcf-46a1-b8d3-e7685d4cb687',
    message:'Giải thích nội dung',
    resourceId:'f7f2037e-29c2-42de-9ab1-98ac44af0144',
    context:{...context,page:'home',timeZone:'Asia/Ho_Chi_Minh'},
  };
  assert.equal(parseInput(input,student).resourceId,input.resourceId);
  assert.throws(() => parseInput({...input,resourceId:'not-a-uuid'},student),{message:'INVALID_INPUT'});
  const fallback = parseInput({...input,aiFallback:true},student);
  assert.equal(fallback.aiFallback,true);
  assert.equal(parseInput({...input,aiFallback:true,forceAI:true},student).forceAI,true);
  assert.deepEqual(parseInput({...input,previous:{question:'Giải thích slide 2',answer:'Đoạn trả lời trước.'}},student).previous,{
    question:'Giải thích slide 2',answer:'Đoạn trả lời trước.',
  });
  assert.throws(() => parseInput({...input,previous:{question:'',answer:'x'.repeat(1601)}},student),{message:'INVALID_INPUT'});
  assert.throws(() => parseInput({
    version:1,requestId:input.requestId,message:input.message,
    aiFallback:true,context:input.context,
  },student),{message:'ACCESS_DENIED'});
  assert.throws(() => parseInput({...input,aiFallback:false,forceAI:true},student),{message:'INVALID_INPUT'});
});

function dbWithStudentMembership(member) {
  const tables = [];
  return {
    tables,
    async select(table) {
      tables.push(table);
      if (table === 'classes') return classrooms;
      if (table === 'courses') return courses;
      if (table === 'class_members') return member ? [{student_id:studentId}] : [];
      throw new Error(`Unexpected table: ${table}`);
    },
  };
}

test('allows an enrolled student without consulting unfinished adaptive practice sessions', async () => {
  const db = dbWithStudentMembership(true);
  const actor = await authorize(db, {id:studentId,teacher:false}, context);

  assert.equal(actor.id, studentId);
  assert.deepEqual(db.tables.sort(), ['class_members','classes','courses']);
});

test('continues to reject a student who is not a class member', async () => {
  const db = dbWithStudentMembership(false);

  await assert.rejects(
    authorize(db, {id:studentId,teacher:false}, context),
    error => error instanceof BuddyError && error.status === 403,
  );
});
