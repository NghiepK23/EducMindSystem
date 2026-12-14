import assert from 'node:assert/strict';
import test from 'node:test';
import {filterResourceSuggestions,removeResourceMention,resourceMentionAtCursor} from '../../js/buddy/resource-picker.mjs';

test('detects an @ mention at the cursor without matching email addresses or later text', () => {
  assert.deepEqual(resourceMentionAtCursor('Giải thích @bai',15),{
    start:11,end:15,query:'bai',
  });
  assert.equal(resourceMentionAtCursor('user@example.test',17),null);
  assert.equal(resourceMentionAtCursor('@file rồi',9),null);
});

test('removes the editable @ query while preserving the question around the cursor', () => {
  assert.deepEqual(removeResourceMention('Xem @bai và giải thích', {start:4,end:8}),{
    text:'Xem và giải thích',
    cursor:4,
  });
  assert.deepEqual(removeResourceMention('@bai slide này', {start:0,end:4}),{
    text:'slide này',
    cursor:0,
  });
});

test('filters indexed resource suggestions by Vietnamese-normalized filename and lesson', () => {
  const resources = [
    {file_name:'Bài giảng.pdf',lesson_title:'Số nguyên',topic_title:'Toán'},
    {file_name:'Tế bào.pptx',lesson_title:'Cấu tạo tế bào',topic_title:'Sinh học'},
  ];
  assert.deepEqual(filterResourceSuggestions(resources,'bai giang'),[resources[0]]);
  assert.deepEqual(filterResourceSuggestions(resources,'cau tao'),[resources[1]]);
});
