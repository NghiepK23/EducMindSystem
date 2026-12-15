import assert from 'node:assert/strict';
import test from 'node:test';
import {resourcePreviewKind,resourcePreviewTarget} from '../../js/buddy/resource-preview.mjs';

test('classifies common resource formats for in-app preview',() => {
  for (const [fileName,mime,expected] of [
    ['book.pdf','application/pdf','pdf'],
    ['notes.docx','','document'],
    ['grades.xlsx','','spreadsheet'],
    ['macros.xlsm','','spreadsheet'],
    ['lesson.html','text/html','html'],
    ['recording.mp4','video/mp4','video'],
    ['voice.wav','audio/wav','audio'],
    ['slides.pptx','','slides'],
    ['unknown.bin','','unsupported'],
  ]) assert.equal(resourcePreviewKind(fileName,mime),expected,fileName);
});

test('maps citations to PDF pages, slides, workbook sheets and media timestamps',() => {
  assert.deepEqual(resourcePreviewTarget('Trang 12'),{type:'page',number:12});
  assert.deepEqual(resourcePreviewTarget('Slide 3'),{type:'slide',number:3});
  assert.deepEqual(resourcePreviewTarget('Trang tính: Đại số'),{type:'sheet',name:'Đại số'});
  assert.deepEqual(resourcePreviewTarget('Khung hình video khoảng 01:30'),{type:'time',seconds:90});
  assert.equal(resourcePreviewTarget('Trang 0'),null);
  assert.equal(resourcePreviewTarget('Nguồn tổng hợp'),null);
});
