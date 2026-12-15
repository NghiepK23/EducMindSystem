import assert from 'node:assert/strict';
import test from 'node:test';
import {parseResourceAnswer,sourceLine,validate} from '../../js/buddy/view.mjs';

test('preserves the request ID required to render Buddy feedback controls', () => {
  const requestId = 'b2388920-3fcf-46a1-b8d3-e7685d4cb687';
  const reply = validate({
    version:1,
    requestId,
    intent:'unknown',
    intentSource:'unresolved',
    status:'clarify',
    answer:'Bạn muốn tìm hiểu nội dung nào?',
    advice:null,
    explanation:null,
    ref:null,
    sources:[],
    asOf:'2026-12-13T15:00:00.000Z',
    actions:[],
    choices:[],
    code:null,
  },requestId,false);

  assert.equal(reply.requestId,requestId);
});

test('accepts and labels citations from indexed learning resources',() => {
  const requestId = 'b2388920-3fcf-46a1-b8d3-e7685d4cb687';
  const reply = validate({
    version:1,requestId,intent:'explain',intentSource:'rules',status:'ok',
    answer:'Nội dung trích từ slide.',advice:null,explanation:null,
    ref:{intent:'explain'},sources:['resources'],asOf:'2026-12-13T15:00:00.000Z',
    actions:[],choices:[],code:null,
  },requestId,true);

  assert.match(sourceLine(reply,'Asia/Ho_Chi_Minh'),/Tài liệu học tập/);
});

test('accepts Gemini answers grounded in selected learning resources only',() => {
  const requestId = 'b2388920-3fcf-46a1-b8d3-e7685d4cb687';
  const reply = {
    version:1,requestId,intent:'explain',intentSource:'assisted',status:'ok',
    answer:'Máy tính biến đổi dữ liệu thành thông tin có ích.',advice:null,explanation:null,
    ref:{intent:'explain',lessonId:'d40a85c1-21c5-448f-a2f0-a75569f67d7f'},
    sources:['resources'],asOf:'2026-12-13T15:00:00.000Z',actions:[],choices:[],code:null,
  };

  assert.equal(validate(reply,requestId,false).answer,reply.answer);
  assert.throws(() => validate({...reply,sources:[]},requestId,false),{message:'LMS_UNAVAILABLE'});
  assert.throws(() => validate({...reply,sources:null},requestId,false),{message:'LMS_UNAVAILABLE'});
});

test('formats extracted resource text into readable headings and numbered items',() => {
  const parsed = parseResourceAnswer([
    '12',
    'CÔNG VIỆC CẦN PHÂN LOẠI',
    '6 NHÓM',
    '1',
    'điều khiển CPU và bộ nhớ',
    '7',
    'hiển thị cửa sổ/biểu tượng',
    'Nguồn: Máy tính · Bài 1 · bai-giang.pptx · Slide 12',
  ].join('\n'));

  assert.equal(parsed.citation,'Máy tính · Bài 1 · bai-giang.pptx · Slide 12');
  assert.deepEqual(parsed.blocks.slice(0,2),[
    {type:'heading',text:'CÔNG VIỆC CẦN PHÂN LOẠI'},
    {type:'heading',text:'6 NHÓM'},
  ]);
  assert.deepEqual(parsed.blocks[2],{
    type:'list',items:['1. điều khiển CPU và bộ nhớ','7. hiển thị cửa sổ/biểu tượng'],
  });

  const flatItems = [
    '1 viec mot','7 viec bay','2 viec hai','8 viec tam','3 viec ba','9 viec chin',
    '4 viec bon','10 viec muoi','5 viec nam','11 viec muoi mot','6 viec sau','12 viec muoi hai',
    '1 nhom mot','2 nhom hai','3 nhom ba','4 nhom bon','5 nhom nam','6 nhom sau GV: Tên giáo viên',
  ];
  const flat = parseResourceAnswer(
    `12 CÔNG VIỆC CẦN PHÂN LOẠI 6 NHÓM ${flatItems.join(' ')}\nNguồn: Máy tính · Bài 1 · bai-giang.pptx · Slide 12`);
  assert.deepEqual(flat.blocks.map(block => block.type),['heading','ordered-list','heading','ordered-list','paragraph']);
  assert.match(flat.blocks[0].text,/12 CÔNG VIỆC/);
  assert.match(flat.blocks[2].text,/6 NHÓM/);
  assert.equal(flat.blocks[1].items.length,12);
  assert.equal(flat.blocks[1].items[0],'viec mot');
  assert.equal(flat.blocks[1].items.at(-1),'viec muoi hai');
  assert.equal(flat.blocks[3].items.length,6);
  assert.equal(flat.blocks[3].items[0],'nhom mot');
  assert.equal(flat.blocks[3].items.at(-1),'nhom sau');
  assert.deepEqual(flat.blocks[4],{type:'paragraph',text:'GV: Tên giáo viên'});
  assert.equal(parseResourceAnswer('Câu trả lời thông thường.'),null);
});
