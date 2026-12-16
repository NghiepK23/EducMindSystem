// Xác định loại xem trước từ tệp và phân tích các vị trí trích dẫn như trang, sheet hoặc thời gian.
// Ưu tiên MIME khi loại tệp không suy ra rõ ràng từ phần mở rộng.
export function resourcePreviewKind(fileName,mime = '') {
  const extension = String(fileName || '').split('.').pop()?.toLowerCase() || '';
  const contentType = String(mime || '').toLowerCase();
  if (extension === 'pdf' || contentType === 'application/pdf') return 'pdf';
  if (['png','jpg','jpeg','webp','bmp','gif'].includes(extension) || contentType.startsWith('image/')) return 'image';
  if (['mp4','webm','ogv','mov','m4v'].includes(extension) || contentType.startsWith('video/')) return 'video';
  if (['mp3','wav','ogg','oga','m4a','aac','flac','opus'].includes(extension) || contentType.startsWith('audio/')) return 'audio';
  if (['html','htm'].includes(extension) || contentType === 'text/html') return 'html';
  if (extension === 'docx') return 'document';
  if (['xlsx','xlsm','xls','csv'].includes(extension)) return 'spreadsheet';
  if (extension === 'pptx') return 'slides';
  if (['txt','md','json','xml','js','ts','jsx','tsx','css','scss','py','java','c','cpp','h','hpp','cs',
    'php','rb','go','rs','sql','yml','yaml','sh','toml','log'].includes(extension) || contentType.startsWith('text/')) return 'text';
  return 'unsupported';
}

// Chuyển dấu thời gian mm:ss hoặc hh:mm:ss thành tổng số giây; trả null nếu sai định dạng.
function timestampSeconds(value) {
  const parts = value.split(':').map(Number);
  if (parts.some(part => !Number.isFinite(part))) return null;
  const seconds = parts.length === 2 ? parts[0] * 60 + parts[1]
    : parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : NaN;
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
}

// Phân tích trích dẫn thành mục PDF/page, sheet hoặc thời điểm media để cuộn/nhảy tới vị trí.
export function resourcePreviewTarget(locator) {
  if (typeof locator !== 'string') return null;
  const location = locator.trim();
  const page = /\b(trang|page|slide)\s*(\d{1,5})\b/iu.exec(location);
  if (page) {
    const number = Number(page[2]);
    if (number < 1 || number > 10000) return null;
    return {type:page[1].toLocaleLowerCase('vi') === 'slide' ? 'slide' : 'page',number};
  }
  const sheet = /^(?:trang\s*tính|sheet)\s*:\s*(.+)$/iu.exec(location);
  if (sheet?.[1].trim()) return {type:'sheet',name:sheet[1].trim()};
  const time = /(?:khoảng|at|time)\s*((?:\d{1,2}:)?\d{1,2}:\d{2}(?:\.\d+)?)/iu.exec(location);
  if (time) {
    const seconds = timestampSeconds(time[1]);
    if (seconds !== null) return {type:'time',seconds};
  }
  return null;
}
