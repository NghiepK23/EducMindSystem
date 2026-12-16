import {normalize} from './common.mjs';

// Hỗ trợ cú pháp @tài-liệu và lọc gợi ý tài liệu theo tên tệp và ngữ cảnh bài học.
// Tìm phạm vi mention từ ô nhập; kết quả gồm vị trí thay thế và chuỗi đang gõ.
export function resourceMentionAtCursor(value,cursor) {
  const before=String(value).slice(0,cursor);
  const match=/(?:^|[\s([{])@([^\s@]*)$/u.exec(before);
  if(!match)return null;
  return {start:before.length-match[1].length-1,end:cursor,query:match[1]};
}

// Bỏ mention đã chọn đồng thời dọn khoảng trắng để văn bản không bị gãy khi thay thế.
export function removeResourceMention(value,range) {
  let before=String(value).slice(0,range.start);
  let after=String(value).slice(range.end);
  if(!before) after=after.replace(/^\s+/,'');
  else if(/\s$/.test(before)){
    if(/^[,.;:!?)]/.test(after)) before=before.replace(/\s+$/,'');
    else after=after.replace(/^\s+/,'');
  }else if(/^\s/.test(after)) after=after.replace(/^\s+/,' ');
  return {text:before+after,cursor:before.length};
}

// Tìm tài liệu theo chuỗi chuẩn hóa trong tên tệp, bài học và chủ đề.
export function filterResourceSuggestions(resources,query) {
  const term=normalize(query);
  return (resources||[]).filter(resource =>
    normalize(`${resource.file_name} ${resource.lesson_title||''} ${resource.topic_title||''}`).includes(term));
}
