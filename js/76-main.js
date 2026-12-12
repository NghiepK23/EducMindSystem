/* EducMind · js/76-main.js
   Khởi động ứng dụng: vẽ màn hình đầu tiên và khôi phục phiên Supabase.
   Lưu ý: Tệp cuối cùng của ứng dụng. Mọi hàm và dữ liệu phải được nạp trước tệp này. */
/* Mọi tệp đã nạp xong: từ đây mới vẽ giao diện và khôi phục phiên đăng nhập Supabase (nếu có). */
appReady=true;
render();
educmindStartSchoolCatalogSync();
void educmindEnsureSchoolCatalog().catch(e=>console.warn('School catalog load:',e.message||e));
restoreBackendSession().catch(e=>{console.error('Supabase session restore:',e);authErr='Không khôi phục được phiên Supabase.';render()});


function closeResourcePreview(){
  const box=document.getElementById('resPreviewBox');
  if(!box || !box.dataset.previewId)return;
  const oldUrl=box.dataset.previewUrl;
  if(oldUrl)URL.revokeObjectURL(oldUrl);
  box.innerHTML='';
  delete box.dataset.previewId;
  delete box.dataset.previewUrl;
}
document.addEventListener('click',(e)=>{
  const box=document.getElementById('resPreviewBox');
  if(!box || !box.dataset.previewId || box.contains(e.target))return;
  closeResourcePreview();
});
document.addEventListener('keydown',(e)=>{
  if(e.key==='Escape')closeResourcePreview();
});
