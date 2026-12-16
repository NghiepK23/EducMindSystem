/* EducMind · js/db/19-buddy-resource-ingestion.js
   Hàng đợi đánh chỉ mục tài liệu cho Buddy.
   Mỗi tài nguyên chỉ xử lý một lần trong chu kỳ hiện tại; tiến độ và tệp tải lên được lưu tạm trong bộ nhớ. */

const DB_BUDDY_RESOURCE_INGESTION_ACTIVE = new Set();
const DB_BUDDY_RESOURCE_INGESTION_FILES = new Map();
const DB_BUDDY_RESOURCE_INGESTION_PROGRESS = new Map();
let DB_BUDDY_RESOURCE_INGESTION_QUEUE = Promise.resolve();

function dbRememberBuddyResourceFile(resourceId,file) {
  DB_BUDDY_RESOURCE_INGESTION_FILES.set(resourceId,file);
}

function dbBuddyResourceIngestionProgress(resourceId) {
  return DB_BUDDY_RESOURCE_INGESTION_PROGRESS.get(resourceId) || null;
}

function dbSetBuddyResourceIngestionProgress(resourceId,message,percent) {
  const previous=DB_BUDDY_RESOURCE_INGESTION_PROGRESS.get(resourceId);
  const requested=Math.min(100,Math.max(0,Math.round(Number(percent)||0)));
  const value=Math.max(previous?.percent||0,requested);
  const currentMessage=previous&&requested<previous.percent?previous.message:message;
  DB_BUDDY_RESOURCE_INGESTION_PROGRESS.set(resourceId,{message:currentMessage,percent:value});
  if(typeof document==='undefined')return;
  const status=[...document.querySelectorAll('[data-buddy-resource-id]')]
    .find(element=>element.dataset.buddyResourceId===resourceId);
  if(!status)return;
  status.title=`${currentMessage} · ${value}%`;
  status.setAttribute('aria-label',`${status.dataset.buddyResourceName}: ${currentMessage} Buddy: ${value}%`);
  status.style.setProperty('--db-index-progress',`${value}%`);
  const percentLabel=status.querySelector('.db-file-index-percent');
  if(percentLabel)percentLabel.textContent=`${value}%`;
}

function dbScheduleBuddyResourceIngestion(resources) {
  for (const resource of resources) {
    if (resource.kind !== 'FILE' || resource.ingestion?.status !== 'PENDING'
      || DB_BUDDY_RESOURCE_INGESTION_ACTIVE.has(resource.id)) continue;
    DB_BUDDY_RESOURCE_INGESTION_ACTIVE.add(resource.id);
    dbSetBuddyResourceIngestionProgress(resource.id,'Đang chờ xử lý',0);
    const schedule = () => {
      const process = async () => {
        let refresh = true;
        try {
          const run = async () => {
            const latest = await dbCall(EducMindDB.listBuddyResourceIngestion([resource.id]));
            if (latest[0]?.status !== 'PENDING') return;
            dbSetBuddyResourceIngestionProgress(resource.id,'Đang tải tài liệu từ kho…',3);
            await dbIndexResourceContent(
              resource,DB_BUDDY_RESOURCE_INGESTION_FILES.get(resource.id)||null,
              (message,percent)=>dbSetBuddyResourceIngestionProgress(resource.id,message,percent),
            );
          };
          if (globalThis.navigator?.locks?.request) {
            await globalThis.navigator.locks.request(`buddy-resource-ingestion:${resource.id}`,run);
          } else {
            await run();
          }
        } catch (indexError) {
          try {
            await dbCall(EducMindDB.recordBuddyResourceIngestionFailure(
              resource.id,dbResourceIndexErrorCode(indexError),
            ));
          } catch (statusError) {
            refresh = false;
            dbLogError(statusError);
            toast(`Buddy chưa cập nhật được trạng thái xử lý của “${resource.file_name}”. Tệp vẫn an toàn; hệ thống sẽ thử lại khi giáo viên mở ứng dụng.`);
          }
          if (refresh) {
            dbLogError(indexError);
            toast(`Buddy chưa xử lý được “${resource.file_name}”: ${indexError.message}`);
          }
        } finally {
          DB_BUDDY_RESOURCE_INGESTION_FILES.delete(resource.id);
          DB_BUDDY_RESOURCE_INGESTION_ACTIVE.delete(resource.id);
          DB_BUDDY_RESOURCE_INGESTION_PROGRESS.delete(resource.id);
          if (refresh && DB.page === 'content' && DB.course) {
            try {
              await dbReload();
            } catch (error) {
              dbLogError(error);
            }
          }
        }
      };
      DB_BUDDY_RESOURCE_INGESTION_QUEUE = DB_BUDDY_RESOURCE_INGESTION_QUEUE.then(process,process);
    };
    if (typeof window.requestIdleCallback === 'function')
      window.requestIdleCallback(schedule,{timeout:3000});
    else window.setTimeout(schedule,0);
  }
}
