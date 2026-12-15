import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';

const readerSource = await readFile(new URL('../../js/46-file-readers.js',import.meta.url),'utf8');
const readerContext = vm.createContext({});
vm.runInContext(`${readerSource}
globalThis.testResourceChunks=resourceChunks;
globalThis.testResourceIndexSupported=dbResourceIndexSupported;
globalThis.testResourceIndexErrorCode=dbResourceIndexErrorCode;
globalThis.testDbIndexResourceContent=dbIndexResourceContent;
globalThis.testResourcePdfSections=resourcePdfSections;
globalThis.testResourceOfficeImageTargets=resourceOfficeImageTargets;
globalThis.testResourceOcrEmbeddedImages=resourceOcrEmbeddedImages;
globalThis.testResourceParseMediaDuration=resourceParseMediaDuration;
globalThis.testResourceEnforceMediaDuration=resourceEnforceMediaDuration;
globalThis.testResourceEnforceVideoFrameLimit=resourceEnforceVideoFrameLimit;
globalThis.testResourceTranscriptText=resourceTranscriptText;`,readerContext);
readerContext.TextDecoder=TextDecoder;
readerContext.Blob=Blob;
readerContext.Uint8Array=Uint8Array;

test('chunks extracted text with source locators and Vietnamese-insensitive search text',() => {
  const chunks = readerContext.testResourceChunks([{
    locator:'Slide 2',
    text:`Thông tin và dữ liệu\n${'Nội dung trình bày. '.repeat(100)}`,
  }]);

  assert.ok(chunks.length > 1);
  assert.equal(chunks[0].source_locator,'Slide 2');
  assert.match(chunks[0].content,/Thông tin và dữ liệu/);
  assert.match(chunks[0].search_text,/thong tin va du lieu/);
  assert.ok(chunks.every(chunk => chunk.content.length <= 1300 && chunk.search_text.length <= 2800));
});

test('rejects empty or oversized extracted text with explicit error codes',() => {
  assert.throws(() => readerContext.testResourceChunks([{locator:'PDF',text:'  '}]),
    error => error.code === 'EMPTY_CONTENT');
  assert.throws(() => readerContext.testResourceChunks([{locator:'PDF',text:'x'.repeat(224001)}]),
    error => error.code === 'CONTENT_LIMIT');
});

test('supports existing document formats and local OCR/transcription formats',() => {
  assert.equal(readerContext.testResourceIndexSupported('slides.pptx'),true);
  assert.equal(readerContext.testResourceIndexSupported('worksheet.xlsx'),true);
  assert.equal(readerContext.testResourceIndexSupported('worksheet.xlsm'),true);
  assert.equal(readerContext.testResourceIndexSupported('poster.jpg','image/jpeg'),true);
  assert.equal(readerContext.testResourceIndexSupported('lesson.html','text/html'),true);
  assert.equal(readerContext.testResourceIndexSupported('lecture.mp4','video/mp4'),true);
  assert.equal(readerContext.testResourceIndexSupported('lecture.wav','audio/wav'),true);
  assert.equal(readerContext.testResourceIndexSupported('vector.svg','image/svg+xml'),false);
  assert.equal(readerContext.testResourceIndexSupported('archive.docm'),false);
});

test('maps extraction failures to the bounded ingestion error vocabulary',() => {
  assert.equal(readerContext.testResourceIndexErrorCode({code:'CONTENT_LIMIT'}),'CONTENT_LIMIT');
  assert.equal(readerContext.testResourceIndexErrorCode({raw:{code:'EMBEDDING_UNAVAILABLE'}}),'EMBEDDING_UNAVAILABLE');
  assert.equal(readerContext.testResourceIndexErrorCode(new Error('unexpected')),'EXTRACTION_FAILED');
});

test('creates embeddings through the authorized index function before marking chunks ready',async() => {
  const content='Mô tả một khái niệm học tập có nghĩa rõ ràng.';
  const bytes=new TextEncoder().encode(content);
  const calls=[],progress=[];
  readerContext.crypto=webcrypto;
  readerContext.EducMindDB={
    indexBuddyResourceChunks:async(resourceId,contentHash,chunks)=>{
      calls.push({resourceId,contentHash,chunks});
      return {data:chunks.length,error:null};
    },
  };
  readerContext.dbCall=async promise=>{
    const {data,error}=await promise;
    if(error)throw Object.assign(new Error(error.message),{raw:error});
    return data;
  };
  const file={
    name:'lesson.txt',type:'text/plain',size:bytes.length,
    text:async()=>content,arrayBuffer:async()=>bytes.buffer,
  };

  const count=await readerContext.testDbIndexResourceContent(
    {id:'resource-1'},file,(message,percent)=>progress.push({message,percent}),
  );
  assert.equal(count,1);
  assert.equal(calls.length,1);
  assert.equal(calls[0].resourceId,'resource-1');
  assert.match(calls[0].contentHash,/^[0-9a-f]{64}$/);
  assert.equal(calls[0].chunks[0].content,content);
  assert.ok(progress.some(item=>item.percent===86&&item.message.includes('embedding')));
});

test('OCRs textless PDF pages locally and preserves the page locator',async() => {
  let recognizedCanvas=false;
  readerContext.document={
    createElement:()=>({
      width:0,
      height:0,
      getContext:()=>({}),
    }),
  };
  readerContext.Tesseract={
    createWorker:async()=>({
      recognize:async canvas=>{
        recognizedCanvas=Boolean(canvas);
        return {data:{text:'Nội dung được OCR'}};
      },
      terminate:async()=>{},
    }),
  };
  readerContext.pdfjsLib={
    GlobalWorkerOptions:{},
    getDocument:()=>({promise:Promise.resolve({
      numPages:1,
      getPage:async()=>({
        getTextContent:async()=>({items:[]}),
        getViewport:({scale})=>({width:1000*scale,height:1400*scale}),
        render:()=>({promise:Promise.resolve()}),
      }),
      destroy:async()=>{},
    })}),
  };

  const sections=await readerContext.testResourcePdfSections({
    arrayBuffer:async()=>new ArrayBuffer(0),
  });
  assert.equal(recognizedCanvas,true);
  assert.deepEqual(Array.from(sections,section=>section.locator),['Trang 1']);
  assert.match(sections[0].text,/Nội dung được OCR/);
});

test('rejects PDFs that exceed the scanned-page OCR cap and releases the document',async() => {
  let destroyed=false;
  readerContext.pdfjsLib={
    GlobalWorkerOptions:{},
    getDocument:()=>({promise:Promise.resolve({
      numPages:21,
      getPage:async()=>({getTextContent:async()=>({items:[]})}),
      destroy:async()=>{destroyed=true;},
    })}),
  };
  await assert.rejects(readerContext.testResourcePdfSections({
    arrayBuffer:async()=>new ArrayBuffer(0),
  }),error=>error.code==='CONTENT_LIMIT');
  assert.equal(destroyed,true);
});

test('resolves embedded Office raster images from package relationships',() => {
  const zip=new Map([
    ['ppt/media/image1.png',new Uint8Array([1])],
    ['ppt/slides/_rels/slide2.xml.rels',new TextEncoder().encode(
      '<Relationships><Relationship Id="rId7" Target="../media/image1.png"/>' +
      '<Relationship Id="rId8" Target="https://example.test/image.png"/></Relationships>',
    )],
  ]);
  const paths=readerContext.testResourceOfficeImageTargets(
    zip,'<p:pic><a:blip r:embed="rId7"/></p:pic><a:blip r:embed="rId8"/>',
    'ppt/slides/slide2.xml','ppt/slides/_rels/slide2.xml.rels',
  );
  assert.deepEqual(Array.from(paths),['ppt/media/image1.png']);
});

test('rejects Office files above the embedded-image OCR cap',async() => {
  const zip=new Map(Array.from({length:25},(_,index)=>[
    `word/media/image${index+1}.png`,new Uint8Array([1]),
  ]));
  await assert.rejects(readerContext.testResourceOcrEmbeddedImages(
    zip,[...zip.keys()],'Word',
  ),error=>error.code==='CONTENT_LIMIT');
});

test('enforces the media duration cap and preserves transcript timestamps',() => {
  assert.equal(readerContext.testResourceParseMediaDuration('Duration: 00:10:00.00'),600);
  assert.equal(readerContext.testResourceParseMediaDuration('Duration: 00:10:01.50'),601.5);
  assert.equal(readerContext.testResourceParseMediaDuration('Duration: N/A'),null);
  assert.throws(()=>readerContext.testResourceEnforceMediaDuration(601),
    error=>error.code==='CONTENT_LIMIT');
  assert.doesNotThrow(()=>readerContext.testResourceEnforceMediaDuration(600));
  assert.throws(()=>readerContext.testResourceEnforceVideoFrameLimit(11,null),
    error=>error.code==='CONTENT_LIMIT');
  assert.doesNotThrow(()=>readerContext.testResourceEnforceVideoFrameLimit(10,null));
  assert.doesNotThrow(()=>readerContext.testResourceEnforceVideoFrameLimit(10,600));
  assert.equal(readerContext.testResourceTranscriptText({
    chunks:[
      {text:'Chào mừng.',timestamp:[0,1.9]},
      {text:'Bài học hôm nay.',timestamp:[60,62]},
    ],
  }),'[00:00 - 00:01] Chào mừng.\n[01:00 - 01:02] Bài học hôm nay.');
});
