import {normalize} from '../../../js/buddy/common.mjs';

const queryFromMessage = message => String(message || '').split(/\nCâu hỏi trước về tài liệu:/i,1)[0];

export function classifyResourceQuestion(message) {
  const query = normalize(queryFromMessage(message));
  const wantsLesson = /\b(bai nao|bai gi|bai hoc nao|ten bai|ten cua bai|thuoc bai)\b/.test(query);
  const wantsGrade = /\b(lop may|khoi may|lop nao|khoi nao)\b/.test(query);
  const wantsSubject = /\b(mon nao|mon gi|mon hoc nao|thuoc mon|thuoc mon hoc)\b/.test(query);
  const wantsFile = /\b(file nao|tai lieu nao|ten file|ten tai lieu|day la file gi|day la tai lieu gi)\b/.test(query);
  if (wantsLesson || wantsGrade || wantsSubject || wantsFile)
    return {intent:'identify',wantsLesson,wantsGrade,wantsSubject,wantsFile};
  if (/\b(trich nguyen van|trich doan|nguyen van|dung nguyen van)\b/.test(query))
    return {intent:'quote',wantsLesson:false,wantsGrade:false,wantsSubject:false,wantsFile:false};
  if (/\b(slide|trang|page)\s*(?:so|thu)?\s*\d+\b/.test(query))
    return {intent:'slide',wantsLesson:false,wantsGrade:false,wantsSubject:false,wantsFile:false};
  if (/\b(noi de hieu hon|giai thich de hieu hon|don gian hon)\b/.test(query))
    return {intent:'explain',wantsLesson:false,wantsGrade:false,wantsSubject:false,wantsFile:false};
  if (/\b(tom tat|noi dung chinh|y chinh|tong quan|noi ve gi|gioi thieu)\b/.test(query))
    return {intent:'summary',wantsLesson:false,wantsGrade:false,wantsSubject:false,wantsFile:false};
  if (/\b(giai thich|de hieu|don gian|khai niem|vi du|tai sao|y nghia)\b/.test(query))
    return {intent:'explain',wantsLesson:false,wantsGrade:false,wantsSubject:false,wantsFile:false};
  if (/\b(trich xuat|liet ke|cho biet|bao gom|thong tin nao|muc tieu nao)\b/.test(query))
    return {intent:'extract',wantsLesson:false,wantsGrade:false,wantsSubject:false,wantsFile:false};
  return {intent:'question',wantsLesson:false,wantsGrade:false,wantsSubject:false,wantsFile:false};
}

export function requestedResourceLocator(message,previousQuestion = '') {
  const query = normalize(`${message || ''} ${previousQuestion || ''}`);
  const match = query.match(/\b(?:slide|trang|page)\s*(?:so|thu)?\s*(\d{1,3})\b/);
  return match ? Number(match[1]) : null;
}

function locatorNumber(locator) {
  const match = normalize(locator || '').match(/\b(?:slide|trang|page)\s*(?:so|thu)?\s*(\d{1,3})\b/);
  return match ? Number(match[1]) : null;
}

function chunkOrder(row) {
  return Number.isSafeInteger(row.chunk_index) ? row.chunk_index : Number.MAX_SAFE_INTEGER;
}

function isExplicitGrade(content) {
  return /\b(?:lop|khoi|grade)\s*(1[0-2]|[1-9])(?:[a-z]\d*)?\b/.test(normalize(content));
}

export function selectResourceRows(rows,classification,locator = null) {
  if (locator !== null) return rows.filter(row => locatorNumber(row.source_locator) === locator);
  if (classification.intent === 'identify') {
    return rows.map(row => {
      const text = normalize(row.content);
      const grade = isExplicitGrade(row.content);
      const title = /\b(muc tieu|bai hoc|chu de|mon hoc|gioi thieu|lop|khoi|ten bai)\b/.test(text);
      const front = /^(slide|trang|page)\s*0?1\b/.test(normalize(row.source_locator))
        || chunkOrder(row) <= 1;
      const score = Number(classification.wantsGrade && grade) * 100
        + Number(classification.wantsLesson && title) * 50 + Number(front) * 20;
      return {row,score};
    }).sort((a,b) => b.score-a.score || chunkOrder(a.row)-chunkOrder(b.row))
      .map(item => item.row);
  }
  if (classification.intent === 'summary' && rows.length > 8) {
    return Array.from({length:8},(_,index) =>
      rows[Math.round(index*(rows.length-1)/7)]);
  }
  return rows;
}

export function explicitResourceGrade(rows) {
  const grades = new Set();
  for (const row of rows) {
    const text = normalize(row.content);
    for (const match of text.matchAll(/\b(?:lop|khoi|grade)\s*(1[0-2]|[1-9])(?:[a-z]\d*)?\b/g))
      grades.add(Number(match[1]));
  }
  return grades.size === 1 ? [...grades][0] : null;
}
