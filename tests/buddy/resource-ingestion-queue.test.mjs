import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../../js/db/19-buddy-resource-ingestion.js',import.meta.url),'utf8');

function createQueueHarness({failId=null,expectedJobs=1}={}) {
  const callbacks=[],indexed=[],failures=[],errors=[],messages=[],locks=[],statusNodes=[];
  const statuses=new Map();
  let completed=0,resolveComplete;
  const complete=new Promise(resolve=>{resolveComplete=resolve});
  const makeStatusNode=id=>{
    const children=new Map([
      ['progress',{value:0}],
      ['.db-file-index-percent',{textContent:'0%'}],
    ]);
    return {
      dataset:{buddyResourceId:id,buddyResourceName:'lesson.pdf'},
      title:'',
      attributes:{},
      style:{values:new Map(),setProperty(name,value){this.values.set(name,value);}},
      setAttribute(name,value){this.attributes[name]=value;},
      querySelector:selector=>children.get(selector),
      children,
    };
  };
  const context=vm.createContext({
    window:{setTimeout:callback=>callbacks.push(callback)},
    document:{querySelectorAll:()=>statusNodes},
    navigator:{locks:{request:async(name,run)=>{locks.push(name);return run();}}},
    DB:{page:'content',course:{id:'course-1'}},
    dbCall:promise=>promise,
    EducMindDB:{
      listBuddyResourceIngestion:async ids=>ids.map(id=>({resource_id:id,status:statuses.get(id)||'PENDING'})),
      recordBuddyResourceIngestionFailure:async(id,code)=>{
        statuses.set(id,'FAILED');
        failures.push({id,code});
      },
    },
    dbIndexResourceContent:async(resource,file,onProgress)=>{
      indexed.push({id:resource.id,file});
      onProgress?.('Đang trích xuất nội dung…',35);
      onProgress?.('Đang lưu nội dung…',68);
      onProgress?.('Đang chờ xác nhận…',54);
      completed++;
      if(resource.id===failId){
        const error=new Error('local OCR failed');
        error.code='CONTENT_LIMIT';
        throw error;
      }
      statuses.set(resource.id,'READY');
      if(completed===expectedJobs)resolveComplete();
    },
    dbResourceIndexErrorCode:error=>error.code||'EXTRACTION_FAILED',
    dbLogError:error=>errors.push(error.message),
    toast:message=>messages.push(message),
    dbReload:async()=>{},
  });
  vm.runInContext(`${source}
globalThis.testScheduleBuddyResourceIngestion=dbScheduleBuddyResourceIngestion;
globalThis.testRememberBuddyResourceFile=dbRememberBuddyResourceFile;`,context);
  return {context,callbacks,indexed,failures,errors,messages,locks,statuses,complete,statusNodes,makeStatusNode};
}

test('resumes pending resources sequentially and reuses the upload file',async() => {
  const h=createQueueHarness({expectedJobs:2});
  const first={id:'resource-1',kind:'FILE',file_name:'one.pdf',ingestion:{status:'PENDING'}};
  const second={id:'resource-2',kind:'FILE',file_name:'two.mp4',ingestion:{status:'PENDING'}};
  const localFile={name:'one.pdf'};
  h.context.testRememberBuddyResourceFile(first.id,localFile);
  h.context.testScheduleBuddyResourceIngestion([first,second,first]);
  assert.equal(h.callbacks.length,2);
  h.callbacks.splice(0).forEach(callback=>callback());
  await h.complete;
  await new Promise(resolve=>setImmediate(resolve));

  assert.deepEqual(h.indexed.map(item=>item.id),['resource-1','resource-2']);
  assert.equal(h.indexed[0].file.name,'one.pdf');
  assert.deepEqual([...h.statuses.values()],['READY','READY']);
  assert.deepEqual(h.locks,['buddy-resource-ingestion:resource-1','buddy-resource-ingestion:resource-2']);
  assert.deepEqual(h.failures,[]);
});

test('records background extraction failures without blocking later jobs',async() => {
  const h=createQueueHarness({failId:'resource-1',expectedJobs:2});
  const resources=['resource-1','resource-2'].map(id=>({
    id,kind:'FILE',file_name:`${id}.pdf`,ingestion:{status:'PENDING'},
  }));
  h.context.testScheduleBuddyResourceIngestion(resources);
  h.callbacks.splice(0).forEach(callback=>callback());
  await h.complete;
  await new Promise(resolve=>setImmediate(resolve));

  assert.deepEqual(h.failures,[{id:'resource-1',code:'CONTENT_LIMIT'}]);
  assert.deepEqual(h.indexed.map(item=>item.id),['resource-1','resource-2']);
  assert.deepEqual([...h.statuses.values()],['FAILED','READY']);
  assert.match(h.messages[0],/local OCR failed/);
  assert.deepEqual(h.errors,['local OCR failed']);
});

test('updates the circular indexing button with a monotonic percentage',async() => {
  const h=createQueueHarness();
  const resource={id:'resource-progress',kind:'FILE',file_name:'lesson.pdf',ingestion:{status:'PENDING'}};
  const status=h.makeStatusNode(resource.id);
  h.statusNodes.push(status);
  h.context.testScheduleBuddyResourceIngestion([resource]);
  h.callbacks.splice(0).forEach(callback=>callback());
  await h.complete;
  await new Promise(resolve=>setImmediate(resolve));

  assert.equal(status.children.get('.db-file-index-percent').textContent,'68%');
  assert.equal(status.title,'Đang lưu nội dung… · 68%');
  assert.equal(status.attributes['aria-label'],'lesson.pdf: Đang lưu nội dung… Buddy: 68%');
  assert.equal(status.style.values.get('--db-index-progress'),'68%');
});
