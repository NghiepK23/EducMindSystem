/* EducMind · js/48-import-templates.js
   Tạo tệp nhập trống từ cấu trúc cột, không nhúng dữ liệu ví dụ. */
async function impTemplateWord(kind){
  const S=IMPFMT[kind],name=S.file.replace(/\.xlsx$/,'.docx');
  if(typeof DBTF==='undefined'){toast('Không thể tạo mẫu Word trong phiên này.');return}
  DBTF.exportWord(name,S.title,[{table:{headers:S.head,rows:[],widths:S.w},note:S.note,landscape:true}],{footnote:''});
  toast('Đã tải tệp mẫu Word: '+name);
}
