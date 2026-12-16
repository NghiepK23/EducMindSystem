/* EducMind · js/db/06-questions.js
   Ngân hàng câu hỏi của lớp (chỉ giáo viên): thêm, sửa, xóa câu hỏi và gắn mục tiêu.
   Quy ước lưu đáp án (máy chủ chấm tự động theo quy ước này):
     Một lựa chọn   : options = ["A","B",…], correct_answer = số thứ tự lựa chọn đúng (bắt đầu từ 0)
     Nhiều lựa chọn : correct_answer = mảng số thứ tự các lựa chọn đúng
     Đúng / Sai     : correct_answer = true hoặc false
     Trả lời ngắn: giáo viên đánh dấu đúng/sai; correct_answer là đáp án tham khảo (có thể để trống) */

const DB_QKIND = { SINGLE_CHOICE: 'Một lựa chọn', MULTIPLE_CHOICE: 'Nhiều lựa chọn', TRUE_FALSE: 'Đúng / Sai', FILL_IN_BLANK: 'Điền khuyết', MATCHING: 'Ghép đôi', SHORT_ANSWER: 'Tự luận ngắn' };
const DB_QDIFF = { EASY: 'Dễ', MEDIUM: 'Trung bình', HARD: 'Khó' };
/* Cấp độ tư duy Bloom. */
const DB_QBLOOM = { REMEMBER: 'Nhớ', UNDERSTAND: 'Hiểu', APPLY: 'Vận dụng', ANALYZE: 'Phân tích', EVALUATE: 'Đánh giá', CREATE: 'Sáng tạo' };
const DB_QAUTO = ['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'FILL_IN_BLANK', 'MATCHING'];
const DB_QOPTIONS = 26;
/* Chất lượng bộ câu hỏi dựa trên ba điều kiện độc lập: tối thiểu 10 câu,
   hiện diện đủ ba mức độ Dễ–Trung bình–Khó và ít nhất hai dạng câu hỏi. */
const DB_QUESTION_QUALITY_RULES = { minimumQuestions: 10, minimumKinds: 2, difficulties: ['EASY', 'MEDIUM', 'HARD'] };
const dbLetter = (i) => String.fromCharCode(65 + i);
function dbQuestionOptionText(option, index) {
  const letter = dbLetter(index);
  return String(option == null ? '' : option).replace(new RegExp(`^\\s*${letter}\\s*[.):]\\s*`, 'i'), '');
}
function dbQuestionChoiceCount(question) {
  if (!question) return 0;
  return question.kind === 'TRUE_FALSE' ? 2 : (Array.isArray(question.options) ? question.options.length : 0);
}
function dbQuestionChoiceShortcutIndex(key, count) {
  const value = String(key || '').toLowerCase();
  const index = /^[a-z]$/.test(value) ? value.charCodeAt(0) - 97
    : /^[1-9]$/.test(value) ? Number(value) - 1 : -1;
  return index >= 0 && index < count ? index : -1;
}
function dbQuestionChoiceShortcutHint(question) {
  const count = dbQuestionChoiceCount(question);
  return count > 1 ? `Phím tắt: A–${dbLetter(count - 1)} chọn · Enter chốt`
    : count === 1 ? 'Phím tắt: A chọn · Enter chốt' : 'Phím tắt: Enter chốt';
}
function dbQuestionQualityReport(questions) {
  const items = Array.isArray(questions) ? questions : [];
  const difficulties = Object.fromEntries(Object.keys(DB_QDIFF).map((key) => [key, 0]));
  const kinds = new Map();
  items.forEach((question) => {
    if (Object.prototype.hasOwnProperty.call(difficulties, question.difficulty)) difficulties[question.difficulty]++;
    if (question.kind) kinds.set(question.kind, (kinds.get(question.kind) || 0) + 1);
  });
  const missingDifficulties = DB_QUESTION_QUALITY_RULES.difficulties.filter((key) => !difficulties[key]);
  const warnings = [];
  if (items.length < DB_QUESTION_QUALITY_RULES.minimumQuestions) {
    warnings.push(`Cần ít nhất ${DB_QUESTION_QUALITY_RULES.minimumQuestions} câu (hiện có ${items.length}).`);
  }
  if (missingDifficulties.length) {
    warnings.push(`Thiếu mức độ: ${missingDifficulties.map((key) => DB_QDIFF[key]).join(', ')}.`);
  }
  if (kinds.size < DB_QUESTION_QUALITY_RULES.minimumKinds) {
    warnings.push(`Cần ít nhất ${DB_QUESTION_QUALITY_RULES.minimumKinds} dạng câu hỏi (hiện có ${kinds.size}).`);
  }
  return { total: items.length, difficulties, kinds, warnings, meets: warnings.length === 0 };
}
function dbQuestionQualityMarkup(report) {
  const difficultyCards = Object.entries(DB_QDIFF).map(([key, label]) =>
    `<div class="db-question-quality-level"><b>${report.difficulties[key]}</b><span>${h(label)}</span></div>`).join('');
  const kindCards = [...report.kinds.entries()].map(([kind, count]) =>
    `<span class="db-question-quality-kind"><b>${count}</b><span>${h(DB_QKIND[kind] || kind)}</span></span>`).join('')
    || '<span class="db-question-quality-empty">Chưa có dạng câu hỏi</span>';
  return `<section class="db-question-quality${report.meets ? ' is-ready' : ' needs-work'}" aria-label="Đánh giá chất lượng bộ câu hỏi">
    <div class="db-question-quality-head">
      <div class="db-question-quality-heading"><span class="db-question-quality-icon">${ic(report.meets ? 'check' : 'alert', 18)}</span>
        <span><b>${report.meets ? 'Bộ câu hỏi đạt tiêu chí' : 'Cần bổ sung để bộ câu hỏi phong phú hơn'}</b><small>Đánh giá theo số lượng, độ khó và dạng câu hỏi</small></span>
      </div>
      <div class="db-question-quality-total"><b>${report.total}</b><span>câu · ${report.kinds.size} dạng</span></div>
    </div>
    <div class="db-question-quality-metrics">
      <section class="db-question-quality-group"><b class="db-question-quality-label">Độ khó</b><div class="db-question-quality-levels">${difficultyCards}</div></section>
      <section class="db-question-quality-group"><b class="db-question-quality-label">Dạng câu hỏi</b><div class="db-question-quality-kinds">${kindCards}</div></section>
    </div>
    ${report.warnings.length
      ? `<ul class="db-question-quality-warnings">${report.warnings.map((warning) => `<li>${h(warning)}</li>`).join('')}</ul>`
      : `<p class="db-question-quality-status">${ic('check', 14)}Đủ số lượng tối thiểu, đủ ba mức độ và có nhiều dạng câu hỏi.</p>`}
  </section>`;
}
function dbQuestionSafeUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    return ['http:', 'https:'].includes(url.protocol) ? url : null;
  } catch (_) {
    return null;
  }
}
function dbQuestionYouTubeId(url) {
  if (!url) return '';
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const id = host === 'youtu.be'
    ? url.pathname.split('/').filter(Boolean)[0]
    : ['youtube.com', 'm.youtube.com', 'youtube-nocookie.com'].includes(host)
      ? url.searchParams.get('v') || url.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})(?:\/|$)/)?.[1]
      : '';
  return /^[\w-]{11}$/.test(id || '') ? id : '';
}
function dbQuestionMediaMarkup(media) {
  if (!Array.isArray(media) || !media.length) return '';
  const items = media.map((item) => {
    if (item && item.upload_name) return `<span class="db-question-media-upload-pending">${h(item.upload_name)} · chờ tải lên</span>`;
    const url = dbQuestionSafeUrl(item && (item.url || item.display_url));
    if (!url) return '';
    const type = ['image', 'audio', 'video', 'document'].includes(item.type) ? item.type : 'link';
    const label = String(item.label || item.alt || '').trim();
    if (type === 'image') return `<figure><img src="${h(url.href)}" alt="${h(label || 'Hình minh họa câu hỏi')}" loading="lazy">${label ? `<figcaption>${h(label)}</figcaption>` : ''}</figure>`;
    if (type === 'audio') return `<div class="db-question-media-item"><span>${h(label || 'Tệp âm thanh')}</span><audio controls preload="metadata" src="${h(url.href)}">Trình duyệt không hỗ trợ phát âm thanh.</audio></div>`;
    if (type === 'video') {
      const youtubeId = dbQuestionYouTubeId(url);
      return youtubeId
        ? `<div class="db-question-media-item"><span>${h(label || 'Video')}</span><iframe class="db-question-video-embed" src="https://www.youtube-nocookie.com/embed/${h(youtubeId)}?enablejsapi=1&amp;origin=${encodeURIComponent(window.location.origin)}" title="${h(label || 'Video câu hỏi')}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`
        : `<div class="db-question-media-item"><span>${h(label || 'Video')}</span><video controls playsinline preload="metadata" src="${h(url.href)}">Trình duyệt không hỗ trợ phát video.</video></div>`;
    }
    return `<a class="db-question-media-link" href="${h(url.href)}" target="_blank" rel="noopener noreferrer">${h(label || (type === 'document' ? 'Mở tài liệu đính kèm' : 'Mở tư liệu đính kèm'))}</a>`;
  }).filter(Boolean);
  return items.length ? `<div class="db-question-media" aria-label="Tư liệu đính kèm">${items.join('')}</div>` : '';
}
function dbQuestionMediaActionsMarkup(media) {
  if (!Array.isArray(media)) return '';
  return media.map((item) => {
    if (!item || item.upload_name) return '';
    const url = dbQuestionSafeUrl(item.display_url || item.url);
    if (!url) return '';
    const type = ['image', 'audio', 'video', 'document'].includes(item.type) ? item.type : 'link';
    const label = String(item.label || item.file_name || '').trim();
    const buttonLabel = type === 'image' ? 'Xem hình ảnh'
      : type === 'audio' ? 'Nghe âm thanh'
        : type === 'video' ? 'Xem video' : 'Xem tài liệu';
    if (type === 'link' || (type === 'document' && !/\.pdf$/i.test(url.pathname))) {
      return `<a class="btn light mini" href="${h(url.href)}" target="_blank" rel="noopener noreferrer"${label ? ` aria-label="${h(`Mở ${label} trong thẻ mới`)}" title="${h(label)}"` : ''}>${h(type === 'link' ? (label || 'Mở liên kết') : (label || 'Mở tài liệu'))}</a>`;
    }
    const accessibleLabel = label ? `${buttonLabel}: ${label}` : buttonLabel;
    return `<a class="btn light mini" href="${h(url.href)}" target="_blank" rel="noopener noreferrer" role="button" aria-haspopup="dialog" aria-label="${h(accessibleLabel)}" data-act="previewQuestionMedia" data-media-type="${h(type)}" data-media-url="${h(url.href)}" data-media-label="${h(label)}"${label ? ` title="${h(label)}"` : ''}>${h(buttonLabel)}</a>`;
  }).filter(Boolean).join('');
}
function dbQuestionMediaSummaryMarkup(media) {
  const items = Array.isArray(media) ? media.filter((item) => item && (item.url || item.display_url || item.storage_path)) : [];
  if (!items.length) return '<span class="muted">—</span>';
  const labels = { image: 'Ảnh', audio: 'Âm thanh', video: 'Video', document: 'Tài liệu', link: 'Liên kết' };
  const counts = new Map();
  items.forEach((item) => {
    const type = ['image', 'audio', 'video', 'document'].includes(item.type) ? item.type : 'link';
    counts.set(type, (counts.get(type) || 0) + 1);
  });
  const summary = [...counts].map(([type, count]) => `${labels[type]} ${count}`).join(' · ');
  return `<details class="db-question-media-summary"><summary class="btn light mini">Xem ${items.length} tư liệu</summary><small>${h(summary)}</small><div class="db-question-media-action-list">${dbQuestionMediaActionsMarkup(items)}</div></details>`;
}
DB_ACT.previewQuestionMedia = (el) => {
  const type = el.dataset.mediaType;
  const url = dbQuestionSafeUrl(el.dataset.mediaUrl);
  if (!url || !['image', 'audio', 'video', 'document'].includes(type)) throw new Error('Không thể xem tư liệu này vì liên kết hoặc loại tệp không hợp lệ.');
  const label = String(el.dataset.mediaLabel || '').trim();
  const title = label || (type === 'image' ? 'Hình ảnh câu hỏi' : type === 'audio' ? 'Âm thanh câu hỏi' : type === 'video' ? 'Video câu hỏi' : 'Tài liệu câu hỏi');
  const caption = label ? `<p class="db-question-media-preview-caption">${h(label)}</p>` : '';
  let preview;
  if (type === 'image') {
    preview = `<img src="${h(url.href)}" alt="${h(label || 'Hình ảnh câu hỏi')}">`;
  } else if (type === 'audio') {
    preview = `<audio controls preload="metadata" src="${h(url.href)}">Trình duyệt không hỗ trợ phát âm thanh.</audio>`;
  } else if (type === 'video') {
    const youtubeId = dbQuestionYouTubeId(url);
    preview = youtubeId
      ? `<iframe class="db-question-media-preview-video" src="https://www.youtube-nocookie.com/embed/${h(youtubeId)}?enablejsapi=1&amp;origin=${encodeURIComponent(window.location.origin)}" title="${h(title)}" loading="lazy" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`
      : `<video controls playsinline preload="metadata" src="${h(url.href)}">Trình duyệt không hỗ trợ phát video.</video>`;
  } else {
    preview = `<iframe class="db-question-media-preview-document" src="${h(url.href)}" title="${h(title)}"></iframe>`;
  }
  dbOpenDialog({
    title: h(title),
    wide: true,
    preservePage: true,
    body: `<div class="db-question-media-preview">${preview}${caption}</div>`,
  });
};
function dbQuestionMediaFileType(file) {
  const name = String(file && file.name || '').toLowerCase();
  const mime = String(file && file.type || '').toLowerCase();
  if (mime.startsWith('image/') || /\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/.test(name)) return 'image';
  if (mime.startsWith('audio/') || /\.(?:mp3|wav|ogg|oga|m4a|aac|flac|opus)$/.test(name)) return 'audio';
  if (mime.startsWith('video/') || /\.(?:mp4|webm|ogv|mov|m4v)$/.test(name)) return 'video';
  if (/\.(?:pdf|doc|docx|xls|xlsx|ppt|pptx|txt|rtf|odt|ods|odp)$/.test(name)) return 'document';
  throw new Error(`Định dạng tệp "${file.name}" chưa được hỗ trợ. Hãy chọn ảnh, âm thanh, video hoặc tài liệu phổ biến.`);
}
function dbQuestionValidateMediaFiles(files, currentMedia = []) {
  const existingMedia = Array.isArray(currentMedia) ? currentMedia.filter((item) => !item.upload_name) : [];
  if (files.length + existingMedia.length > 8) throw new Error('Mỗi câu hỏi chỉ được đính kèm tối đa 8 tư liệu, gồm cả URL và tệp.');
  if (files.some((file) => file.size > 50 * 1024 * 1024)) throw new Error('Mỗi tệp media không được vượt quá 50 MB.');
  const existingSize = existingMedia.reduce((total, item) => total + (Number(item.file_size) || 0), 0);
  if (files.reduce((total, file) => total + file.size, existingSize) > 50 * 1024 * 1024) throw new Error('Tổng dung lượng media tải lên của một câu hỏi không được vượt quá 50 MB.');
  files.forEach(dbQuestionMediaFileType);
}
async function dbQuestionMediaForDisplay(questions) {
  const items = Array.isArray(questions) ? questions : [];
  const mediaByPath = new Map(items.flatMap((question) => (Array.isArray(question.media) ? question.media : [])
    .filter((media) => media.storage_path).map((media) => [media.storage_path, media])));
  const paths = [...mediaByPath.keys()];
  const signedUrlEntries = await Promise.all(paths.map(async (path) => {
    const media = mediaByPath.get(path);
    const label = media.file_name || media.label || 'tệp đính kèm';
    try {
      const { data, error } = await EducMindDB.resourceFileUrl(path);
      if (error) throw error;
      if (!data?.signedUrl) throw new Error('máy chủ không trả về liên kết xem.');
      return [path, data.signedUrl];
    } catch (error) {
      throw new Error(`Không thể tạo liên kết xem cho "${label}": ${error.message || String(error)}`);
    }
  }));
  const signedUrls = new Map(signedUrlEntries);
  return items.map((question) => ({
    ...question,
    media: (Array.isArray(question.media) ? question.media : []).flatMap((media) => {
      if (media.url) return [{ ...media, display_url: media.url }];
      if (!media.storage_path) return [];
      const signedUrl = signedUrls.get(media.storage_path);
      return [{ ...media, display_url: signedUrl }];
    }),
  }));
}
async function dbQuestionUploadMediaFiles(questionId, files, currentMedia = []) {
  if (!files.length) return currentMedia;
  dbQuestionValidateMediaFiles(files, currentMedia);
  const classId = DB.classId;
  if (!classId || !questionId) throw new Error('Không xác định được lớp hoặc câu hỏi để tải media lên.');
  const uploaded = [];
  try {
    for (const file of files) {
      const type = dbQuestionMediaFileType(file);
      const safeName = String(file.name).normalize('NFKC').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-120) || 'media-file';
      const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
      const path = `${classId}/question-media/${questionId}/${token}-${safeName}`;
      await dbCall(EducMindDB.uploadResourceFile(path, file, file.type || 'application/octet-stream'));
      uploaded.push({ type, storage_path: path, file_name: file.name, file_size: file.size, label: file.name });
      const verification = await EducMindDB.resourceFileUrl(path);
      if (verification.error || !verification.data?.signedUrl) {
        throw new Error(`Tệp "${file.name}" đã tải lên nhưng máy chủ không xác nhận được đối tượng lưu trữ${verification.error?.message ? `: ${verification.error.message}` : '.'}`);
      }
    }
  } catch (error) {
    const cleanupErrors = [];
    for (const item of uploaded) {
      try { await dbCall(EducMindDB.removeResourceFile(item.storage_path)); }
      catch (cleanupError) { cleanupErrors.push(cleanupError.message || String(cleanupError)); }
    }
    if (cleanupErrors.length) throw new Error(`${error.message} Không thể dọn một số tệp đã tải lên: ${cleanupErrors.join('; ')}`);
    throw error;
  }
  const media = [...currentMedia.filter((item) => !item.upload_name), ...uploaded];
  try {
    await dbCall(EducMindDB.updateQuestion(questionId, { media }));
  } catch (error) {
    const cleanupErrors = [];
    for (const item of uploaded) {
      try { await dbCall(EducMindDB.removeResourceFile(item.storage_path)); }
      catch (cleanupError) { cleanupErrors.push(cleanupError.message || String(cleanupError)); }
    }
    if (cleanupErrors.length) throw new Error(`${error.message} Không thể dọn một số tệp đã tải lên: ${cleanupErrors.join('; ')}`);
    throw error;
  }
  await dbSyncSharedResourceFiles(classId, { itemType: 'QUESTION', itemId: questionId });
  return media;
}
async function dbQuestionRemoveMediaFiles(questions) {
  const paths = [...new Set((questions || []).flatMap((question) => Array.isArray(question.media) ? question.media : [])
    .map((item) => item.storage_path).filter(Boolean))];
  const failures = [];
  for (const path of paths) {
    try { await dbCall(EducMindDB.removeResourceFile(path)); }
    catch (error) { failures.push(`${path}: ${error.message || error}`); }
  }
  if (failures.length) throw new Error(`Câu hỏi đã xóa khỏi ngân hàng nhưng chưa xóa hết tệp media: ${failures.join('; ')}`);
}
function dbQuestionMatchingOptions(options) {
  return {
    left: options && Array.isArray(options.left) ? options.left : [],
    right: options && Array.isArray(options.right) ? options.right : [],
  };
}
function dbQuestionMatchingOrder(questionId, count, orderSeed) {
  const order = Array.from({ length: count }, (_, i) => i);
  // Hash seed + hoán vị Sattolo tạo thứ tự ổn định trong một lượt, nhưng vẫn đổi đáp án;
  // dùng cùng seed khi vẽ lại để lựa chọn đã nhập không bị nhảy sang mục khác.
  let seed = 2166136261;
  const seedText = orderSeed ? `${questionId}:${orderSeed}` : questionId;
  for (const char of String(seedText || '')) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0;
  // Sattolo shuffle keeps every option out of its original row.
  for (let i = count - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % i;
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}
function dbQuestionBlankCount(content) {
  return (dbQuestionNormalizeBlankMarkers(content).match(/_{3,}/g) || []).length;
}
function dbQuestionNormalizeBlankMarkers(content) {
  return String(content || '').replace(/(^|[^\p{L}\p{N}_])_(?=$|[^\p{L}\p{N}_])/gu, '$1___');
}
function dbQuestionFillMarkup(content, questionId, answer, surface, disabled = false) {
  const values = Array.isArray(answer) ? answer : [];
  let index = 0;
  return dbQuestionNormalizeBlankMarkers(content).split(/(_{3,})/g).map((part) => {
    if (!/^_{3,}$/.test(part)) return h(part);
    const gap = index++, id = `${surface}-${questionId}-${gap}`;
    const attrs = surface === 'exam'
      ? `data-q="${h(questionId)}" data-part-index="${gap}" data-input="examText" data-change="examTextNow"`
      : `data-assignment-answer="${h(questionId)}" data-part-index="${gap}" data-input="assignmentAnswerChanged"`;
    return `<input class="db-fill-gap" id="${h(id)}" type="text" maxlength="1000" aria-label="Đáp án chỗ trống ${gap + 1}" value="${h(values[gap] == null ? '' : values[gap])}" ${attrs}${disabled ? ' disabled' : ''}>`;
  }).join('');
}
function dbQuestionMatchingMarkup(questionId, options, answer, surface, disabled = false, orderSeed) {
  const matching = dbQuestionMatchingOptions(options), selected = Array.isArray(answer) ? answer : [];
  const order = dbQuestionMatchingOrder(questionId, matching.right.length, orderSeed);
  const assignments = matching.left.map((_, i) => {
    const value = selected[i];
    return value == null || value === '' || !Number.isInteger(Number(value))
      || Number(value) < 0 || Number(value) >= matching.right.length ? -1 : Number(value);
  });
  const controls = matching.left.map((left, i) => {
    const id = `${surface}-${questionId}-${i}`;
    const attrs = surface === 'exam'
      ? `data-q="${h(questionId)}" data-part-index="${i}" data-change="examAnswer"`
      : surface === 'practice'
        ? `name="match${i}" data-practice-answer="${h(questionId)}" data-part-index="${i}"`
        : `data-assignment-answer="${h(questionId)}" data-part-index="${i}" data-change="assignmentAnswerChanged"`;
    return `<select class="sr db-match-control" id="${h(id)}" data-match-control data-match-index="${i}" aria-label="Ghép ${h(left)} với đáp án" ${attrs}${disabled ? ' disabled' : ''}><option value="">Chưa nối</option>${order.map((rightIndex) => `<option value="${rightIndex}" ${assignments[i] === rightIndex ? 'selected' : ''}>${h(matching.right[rightIndex])}</option>`).join('')}</select>`;
  }).join('');
  const leftItems = matching.left.map((left, i) => {
    const assigned = assignments[i];
    return `<button type="button" class="db-match-card db-match-source${assigned >= 0 ? ' paired' : ''}" draggable="true" data-match-source data-match-index="${i}" aria-pressed="false" aria-label="Cột A, câu hỏi ${i + 1}: ${h(left)}${assigned >= 0 ? `, đã nối với đáp án ${assigned + 1}` : ', chưa nối'}"${disabled ? ' disabled' : ''}>
      <span class="db-match-index">A${i + 1}</span><span class="db-match-text">${h(left)}</span><span class="db-match-state">${assigned >= 0 ? `Đã nối · B${assigned + 1}` : 'Kéo để nối'}</span>
    </button>`;
  }).join('');
  const rightItems = order.map((rightIndex, displayIndex) => {
    const assigned = assignments.findIndex((value) => value === rightIndex);
    return `<button type="button" class="db-match-card db-match-target${assigned >= 0 ? ' paired' : ''}" data-match-target data-match-index="${rightIndex}" data-match-display-index="${displayIndex}" aria-label="Cột B, đáp án ${displayIndex + 1}: ${h(matching.right[rightIndex])}${assigned >= 0 ? `, đã nối với câu hỏi ${assigned + 1}` : ', chưa nối'}"${disabled ? ' disabled' : ''}>
      <span class="db-match-index">B${displayIndex + 1}</span><span class="db-match-text">${h(matching.right[rightIndex])}</span><span class="db-match-assigned">${assigned >= 0 ? `Nối với A${assigned + 1}: ${h(matching.left[assigned])}` : 'Thả câu hỏi vào đây'}</span>
    </button>`;
  }).join('');
  return `<div class="db-matching-dnd" data-matching-dnd>
    <p class="db-match-instructions">Kéo ô ở cột A vào đáp án tương ứng ở cột B, hoặc chọn ô A rồi chọn ô B. Bấm vào đáp án đã nối để bỏ nối.</p>
    <div class="db-match-columns">
      <section class="db-match-column" aria-label="Cột A, câu hỏi"><h3>Cột A · Câu hỏi</h3>${leftItems}</section>
      <section class="db-match-column" aria-label="Cột B, đáp án"><h3>Cột B · Đáp án</h3>${rightItems}</section>
    </div>
    <p class="db-match-live" data-match-live role="status" aria-live="polite"></p>
    <div class="sr">${controls}</div>
  </div>`;
}
function dbMatchingUpdateView(root, message) {
  const controls = [...root.querySelectorAll('[data-match-control]')];
  const assignments = controls.map((control) => control.value === '' ? -1 : Number(control.value));
  const active = root.dataset.activeMatchSource == null || root.dataset.activeMatchSource === ''
    ? -1 : Number(root.dataset.activeMatchSource);
  root.querySelectorAll('[data-match-source]').forEach((button) => {
    const index = Number(button.dataset.matchIndex), assigned = assignments[index];
    const target = assigned >= 0 ? root.querySelector(`[data-match-target][data-match-index="${assigned}"]`) : null;
    const displayIndex = target ? Number(target.dataset.matchDisplayIndex) : -1;
    button.classList.toggle('paired', assigned >= 0);
    button.classList.toggle('selected', index === active);
    button.setAttribute('aria-pressed', String(index === active));
    button.querySelector('.db-match-state').textContent = assigned >= 0 ? `Đã nối · B${displayIndex + 1}` : 'Kéo để nối';
    button.setAttribute('aria-label', `Cột A, câu hỏi ${index + 1}: ${button.querySelector('.db-match-text').textContent}${assigned >= 0 ? `, đã nối với đáp án ${displayIndex + 1}` : ', chưa nối'}`);
  });
  root.querySelectorAll('[data-match-target]').forEach((button) => {
    const index = Number(button.dataset.matchIndex), assigned = assignments.findIndex((value) => value === index);
    const displayIndex = Number(button.dataset.matchDisplayIndex);
    button.classList.toggle('paired', assigned >= 0);
    button.querySelector('.db-match-assigned').textContent = assigned >= 0
      ? `Nối với A${assigned + 1}: ${controls[assigned].closest('.db-matching-dnd').querySelector(`[data-match-source][data-match-index="${assigned}"] .db-match-text`).textContent}`
      : 'Thả câu hỏi vào đây';
    button.setAttribute('aria-label', `Cột B, đáp án ${displayIndex + 1}: ${button.querySelector('.db-match-text').textContent}${assigned >= 0 ? `, đã nối với câu hỏi ${assigned + 1}` : ', chưa nối'}`);
  });
  const live = root.querySelector('[data-match-live]');
  if (live && message) live.textContent = message;
}
function dbMatchingConnect(root, sourceIndex, targetIndex) {
  const controls = [...root.querySelectorAll('[data-match-control]')];
  if (!controls[sourceIndex] || targetIndex < -1 || targetIndex >= root.querySelectorAll('[data-match-target]').length) return;
  controls.forEach((control, index) => {
    const current = control.value === '' ? -1 : Number(control.value);
    const next = index === sourceIndex ? targetIndex : targetIndex >= 0 && current === targetIndex ? -1 : current;
    const value = next < 0 ? '' : String(next);
    if (control.value !== value) {
      control.value = value;
      control.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  root.dataset.activeMatchSource = '';
  const target = targetIndex >= 0 ? root.querySelector(`[data-match-target][data-match-index="${targetIndex}"]`) : null;
  const displayIndex = target ? Number(target.dataset.matchDisplayIndex) : -1;
  dbMatchingUpdateView(root, targetIndex < 0 ? 'Đã bỏ nối cặp.' : `Đã nối câu hỏi ${sourceIndex + 1} với đáp án ${displayIndex + 1}.`);
}
app.addEventListener('click', (event) => {
  if (!dbActive() || !(event.target instanceof Element)) return;
  const source = event.target.closest('[data-match-source]');
  const target = event.target.closest('[data-match-target]');
  const root = event.target.closest('[data-matching-dnd]');
  if (!root || !source && !target) return;
  event.preventDefault();
  if (source) {
    const index = Number(source.dataset.matchIndex);
    root.dataset.activeMatchSource = root.dataset.activeMatchSource !== '' && Number(root.dataset.activeMatchSource) === index ? '' : String(index);
    dbMatchingUpdateView(root, root.dataset.activeMatchSource === ''
      ? 'Đã bỏ chọn câu hỏi.'
      : `Đã chọn câu hỏi ${index + 1}. Chọn đáp án ở cột B để nối.`);
  } else {
    const targetIndex = Number(target.dataset.matchIndex);
    const activeValue = root.dataset.activeMatchSource;
    const activeIndex = activeValue === '' || activeValue == null ? -1 : Number(activeValue);
    if (Number.isInteger(activeIndex) && activeIndex >= 0) dbMatchingConnect(root, activeIndex, targetIndex);
    else {
      const currentIndex = [...root.querySelectorAll('[data-match-control]')].findIndex((control) => control.value !== '' && Number(control.value) === targetIndex);
      if (currentIndex >= 0) dbMatchingConnect(root, currentIndex, -1);
      else dbMatchingUpdateView(root, 'Hãy chọn hoặc kéo một câu hỏi từ cột A sang đây.');
    }
  }
});
app.addEventListener('dragstart', (event) => {
  if (!dbActive() || !(event.target instanceof Element)) return;
  const source = event.target.closest('[data-match-source]');
  const root = source && source.closest('[data-matching-dnd]');
  if (!source || !root || !event.dataTransfer) return;
  const index = source.dataset.matchIndex;
  event.dataTransfer.setData('text/plain', index);
  event.dataTransfer.effectAllowed = 'move';
  root.dataset.activeMatchSource = index;
  dbMatchingUpdateView(root, `Đang kéo câu hỏi ${Number(index) + 1}. Thả vào cột B.`);
});
app.addEventListener('dragover', (event) => {
  if (!(event.target instanceof Element) || !event.target.closest('[data-match-target]')) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
});
app.addEventListener('drop', (event) => {
  if (!(event.target instanceof Element)) return;
  const target = event.target.closest('[data-match-target]'), root = target && target.closest('[data-matching-dnd]');
  if (!target || !root || !event.dataTransfer) return;
  event.preventDefault();
  const rawIndex = event.dataTransfer.getData('text/plain');
  const sourceIndex = /^\d+$/.test(rawIndex) ? Number(rawIndex) : -1;
  if (sourceIndex >= 0) dbMatchingConnect(root, sourceIndex, Number(target.dataset.matchIndex));
});
app.addEventListener('change', (event) => {
  if (!(event.target instanceof Element)) return;
  const control = event.target.closest('[data-match-control]'), root = control && control.closest('[data-matching-dnd]');
  if (root) dbMatchingUpdateView(root);
});
function dbQuestionMatchingPreview(options) {
  const matching = dbQuestionMatchingOptions(options);
  return `<div class="db-matching-list">${matching.left.map((left, i) => `<div class="db-matching-row"><span>${h(left)}</span><span>${h(matching.right[i] || '')}</span></div>`).join('')}</div>`;
}
/* Đáp án đúng ở dạng chữ để hiển thị cho giáo viên. */
function dbChoiceAnswerText(i, opts) {
  const index = Number(i), letter = dbLetter(index);
  const content = dbQuestionOptionText(opts[index], index);
  return content ? `${letter}. ${content}` : letter;
}
function dbAnswerKeyText(q) {
  const a = q.correct_answer, opts = Array.isArray(q.options) ? q.options : [];
  if (a == null || a === '') return DB_QAUTO.includes(q.kind) ? 'Chưa có đáp án' : 'Giáo viên chấm tay';
  if (q.kind === 'TRUE_FALSE') return a === true || String(a).toLowerCase() === 'true' ? 'Đúng' : 'Sai';
  if (q.kind === 'SINGLE_CHOICE' || q.kind === 'MULTIPLE_CHOICE') return [].concat(a).map((i) => dbChoiceAnswerText(i, opts)).join('; ');
  if (q.kind === 'FILL_IN_BLANK') {
    const answers = [].concat(a);
    return answers.length === 1 ? String(answers[0]) : answers.map((answer, i) => `${i + 1}. ${answer}`).join(' · ');
  }
  if (q.kind === 'MATCHING') {
    const matching = dbQuestionMatchingOptions(q.options);
    return [].concat(a).map((rightIndex, i) => `${matching.left[i] || ''} → ${matching.right[Number(rightIndex)] || ''}`).join(' · ');
  }
  return String(a);
}
function dbQuestionExportAnswerText(q) {
  if (q.kind === 'SINGLE_CHOICE' || q.kind === 'MULTIPLE_CHOICE') {
    return q.correct_answer == null ? '' : [].concat(q.correct_answer).map((index) => dbLetter(Number(index))).join(', ');
  }
  if (q.kind === 'FILL_IN_BLANK' && Array.isArray(q.correct_answer)) return q.correct_answer.join('\n');
  return dbAnswerKeyText(q);
}
/* Câu trả lời của học sinh ở dạng chữ. */
function dbAnswerText(q, a) {
  const opts = Array.isArray(q.options) ? q.options : [];
  if (a == null || a === '' || (Array.isArray(a) && !a.length)) return '';
  if (q.kind === 'TRUE_FALSE') return a === true || String(a).toLowerCase() === 'true' ? 'Đúng' : 'Sai';
  if (q.kind === 'SINGLE_CHOICE' || q.kind === 'MULTIPLE_CHOICE') return [].concat(a).map((i) => dbChoiceAnswerText(i, opts)).join('; ');
  if (q.kind === 'FILL_IN_BLANK') {
    const answers = [].concat(a);
    return answers.length === 1 ? String(answers[0]) : answers.map((answer, i) => `${i + 1}. ${answer}`).join(' · ');
  }
  if (q.kind === 'MATCHING') {
    const matching = dbQuestionMatchingOptions(q.options);
    return [].concat(a).map((rightIndex, i) => rightIndex == null ? '' : `${matching.left[i] || ''} → ${matching.right[Number(rightIndex)] || ''}`).filter(Boolean).join(' · ');
  }
  return String(a);
}

DB_PAGES.questions = {
  title: 'Ngân hàng câu hỏi',
  sub: 'Câu hỏi dùng cho bài tập của lớp. Gắn mục tiêu để kết quả được tính vào mức nắm vững.',
  async load() {
    const content = await dbLoadContent();
    // Chỉ tải media có URL dùng được cho giao diện sau khi lấy danh sách câu hỏi;
    // liên kết mục tiêu giữ riêng để bảng nhóm câu theo đúng bài học/chủ đề.
    const questions = DB.course ? await dbQuestionMediaForDisplay(await dbCall(EducMindDB.listQuestions(DB.course.id))) : [];
    const links = await dbCallIn(EducMindDB.listQuestionObjectives, questions.map((q) => q.id));
    return { ...content, questions, qlinks: links };
  },
  view(d) {
    if (DB.arg.edit) return dbQuestionForm(d, DB.arg.edit === 'new' ? null : d.questions.find((q) => q.id === DB.arg.edit));
    const byId = dbById(d.objectives), lessonById = dbById(d.lessons), topicById = dbById(d.topics), linksBy = dbGroup(d.qlinks, 'question_id');
    const topicGroups = new Map();
    d.questions.forEach((q) => {
      const objs = (linksBy[q.id] || []).map((x) => byId[x.objective_id]).filter(Boolean);
      const lessons = [...new Set(objs.map((o) => lessonById[o.lesson_id]?.title).filter(Boolean))];
      const topics = [...new Set(objs.map((o) => topicById[lessonById[o.lesson_id]?.topic_id]?.title).filter(Boolean))];
      const lessonKey = lessons.join(' · ');
      const topicKey = topics.join(' · ');
      if (!topicGroups.has(topicKey)) topicGroups.set(topicKey, { topicKey, lessons: new Map() });
      const topic = topicGroups.get(topicKey);
      if (!topic.lessons.has(lessonKey)) topic.lessons.set(lessonKey, { lessonKey, questions: [] });
      topic.lessons.get(lessonKey).questions.push({ q, objs });
    });
    let topicIndex = 0, lessonIndex = 0;
    const rows = [...topicGroups.values()].flatMap((topic) => {
      const currentTopicIndex = topicIndex++;
      const topicQuestionCount = [...topic.lessons.values()].reduce((sum, lesson) => sum + lesson.questions.length, 0);
      let topicCellRendered = false;
      return [...topic.lessons.values()].flatMap((lesson) => {
        const currentLessonIndex = lessonIndex++;
        return lesson.questions.map(({ q, objs }, questionIndex) => {
      const lessonCell = questionIndex === 0
        ? `<td class="db-lesson-cell" rowspan="${lesson.questions.length}" data-act="toggleQuestionLesson" data-lesson-open="true" data-topic-group="${currentTopicIndex}" data-lesson-group="${currentLessonIndex}" title="Thu gọn câu hỏi của bài">${lesson.lessonKey ? h(lesson.lessonKey) : '<span class="muted">Chưa gắn</span>'}</td>`
        : '';
      const topicCell = !topicCellRendered
        ? `<td class="db-topic-cell" rowspan="${topicQuestionCount}" data-act="toggleQuestionTopic" data-topic-open="true" data-topic-group="${currentTopicIndex}" title="Thu gọn câu hỏi của chủ đề">${topic.topicKey ? h(topic.topicKey) : '<span class="muted">Chưa gắn</span>'}</td>`
        : '';
      topicCellRendered = true;
      return `<tr data-topic-group="${currentTopicIndex}" data-lesson-group="${currentLessonIndex}" data-kind="${h(q.kind)}" data-bloom="${h(q.bloom_level || '')}" data-text="${h((q.content || '').toLowerCase())}">
        ${topicCell}
        ${lessonCell}
        <th scope="row"><div class="db-qtext">${h(q.content)}</div><div class="db-question-answer"><span class="db-question-answer-label">Đáp án:</span><span class="db-question-answer-value">${h(dbAnswerKeyText(q))}</span></div></th>
        <td>${dbQuestionMediaSummaryMarkup(q.media)}</td>
        <td>${h(DB_QKIND[q.kind] || q.kind)}</td>
        <td>${h(DB_QDIFF[q.difficulty] || q.difficulty)}</td>
        <td>${q.bloom_level ? h(DB_QBLOOM[q.bloom_level] || q.bloom_level) : '<span class="muted">—</span>'}</td>
        <td>${objs.length ? objs.map((o) => `<span class="db-obj-code" title="${h(o.description)}">${h(dbFormatObjectiveCode(o.code))}</span>`).join(' ') : '<span class="muted">Chưa gắn</span>'}</td>
        <td class="db-cell-actions"><div class="row">${dbBtn('Sửa', 'go', { page: 'questions', edit: q.id }, 'light mini')}${dbBtn('Xóa', 'deleteQuestion', { id: q.id }, 'light mini danger-soft')}</div></td>
      </tr>`;
        });
      });
    });
    return `<section class="panel" aria-labelledby="db-h-q">
      <div class="row between"><div><h2 id="db-h-q">Câu hỏi của lớp</h2><p class="lead">${d.questions.length} câu hỏi</p></div>
        <div class="row">${dbBtn('Xuất Excel', 'exportQuestions', {}, 'light')}${d.questions.length ? `<button type="button" class="btn light icon-only danger-soft" data-iconified="1" data-act="deleteAllQuestions" aria-label="Xóa tất cả câu hỏi" title="Xóa tất cả câu hỏi">${ic('trash', 18)}<span class="sr">Xóa tất cả câu hỏi</span></button>` : ''}</div></div>
      <div class="db-create-source db-question-import-source" aria-label="Chọn cách tạo câu hỏi">
        <div class="db-info-top-right db-question-import-help">${dbInfo('Tải tệp mẫu, điền câu hỏi rồi xem lại trước khi nhập. Hỗ trợ .xlsx, .xls, .csv và .docx.', 'Hướng dẫn nhập câu hỏi')}</div>
        <article class="db-create-source-card db-question-import-card">
          <h3>Nhập từ Excel hoặc Word</h3>
          <form data-act="importQuestionFile" class="db-import-source" novalidate>
            <label class="db-label" for="db-q-import">Chọn tệp câu hỏi</label>
            <div class="db-import-controls">
              <input type="file" id="db-q-import" name="file" accept=".xlsx,.xls,.csv,.docx" class="db-input-file" data-change="importQuestionFileChange" aria-label="Chọn tệp câu hỏi Excel hoặc Word">
              <div class="row db-source-actions">
                ${dbQuestionTemplateMenu()}
              </div>
            </div>
            ${dbFormError()}
          </form>
        </article>
      </div>
      ${d.questions.length ? `<div class="row db-filter">
        <label class="sr" for="db-q-search">Tìm câu hỏi</label><input id="db-q-search" type="search" placeholder="Tìm theo nội dung" data-input="filterQuestions">
        ${dbQuestionFilterMenu(
          [['', 'Mọi dạng câu hỏi'], ...Object.entries(DB_QKIND)],
          [['', 'Mọi cấp độ Bloom'], ...Object.entries(DB_QBLOOM)]
        )}
        <select id="db-q-kind" data-change="filterQuestions" hidden><option value="">Mọi dạng câu hỏi</option>${Object.entries(DB_QKIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        <select id="db-q-bloom" data-change="filterQuestions" hidden><option value="">Mọi cấp độ Bloom</option>${Object.entries(DB_QBLOOM).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      </div>` : ''}
      ${rows.length ? `<details class="db-qtable-fold" open>
        <summary><span>Danh sách câu hỏi</span><span class="pill plain">${rows.length} câu</span></summary>
        ${dbTable(['Chủ đề', 'Bài học', 'Câu hỏi', 'Tư liệu', 'Dạng', 'Độ khó', 'Bloom', 'Mục tiêu', '<span class="sr">Thao tác</span>'], rows, 'Ngân hàng câu hỏi')}
      </details>` : dbEmpty('Chưa có câu hỏi nào.')}
    </section>`;
  },
};
/* Lọc ngay trên bảng đang hiển thị (không gọi máy chủ, không vẽ lại trang). */
function dbQuestionTemplateMenu(disabled = false) {
  const menuId = 'db-q-template-menu';
  return `<div class="db-question-filter-menu-wrap">
    <button type="button" class="btn light icon-only db-question-filter-trigger" data-act="questionFilterMenu" data-menu="${menuId}" aria-label="Tải tệp mẫu câu hỏi" title="Tải tệp mẫu câu hỏi" aria-haspopup="menu" aria-expanded="false" aria-controls="${menuId}" ${disabled ? 'disabled' : ''}>
      ${ic('download', 18)}
    </button>
    <div id="${menuId}" class="db-question-filter-menu db-question-template-menu" role="menu" aria-label="Tải tệp mẫu câu hỏi" hidden>
      <button type="button" class="db-question-template-option" role="menuitem" onclick="dbDownloadQuestionTemplate();dbQuestionFilterCloseMenus()">Tải mẫu Excel</button>
      <button type="button" class="db-question-template-option" role="menuitem" onclick="dbDownloadQuestionTemplateWord();dbQuestionFilterCloseMenus()">Tải mẫu Word</button>
    </div>
  </div>`;
}
function dbQuestionFilterMenu(kindOptions, bloomOptions) {
  const menuId = 'db-q-filter-menu';
  const section = (target, heading, options) => `<div class="db-question-filter-section" role="group" aria-label="${h(heading)}">
        <b>${h(heading)}</b>${options.map(([value, text], index) => `<button type="button" class="db-question-filter-option${index === 0 ? ' selected' : ''}" role="menuitemradio" aria-checked="${index === 0}" data-act="questionFilterOption" data-target="${target}" data-value="${h(value)}" data-label="${h(text)}">${h(text)}<span aria-hidden="true">${index === 0 ? '✓' : ''}</span></button>`).join('')}
      </div>`;
  return `<div class="db-question-filter-menu-wrap">
    <button type="button" class="btn light icon-only db-question-filter-trigger" data-act="questionFilterMenu" data-menu="${menuId}" aria-label="Lọc câu hỏi" title="Lọc câu hỏi" aria-haspopup="menu" aria-expanded="false" aria-controls="${menuId}">
      <span class="db-question-filter-lines" aria-hidden="true"><i></i><i></i><i></i></span>
    </button>
    <div id="${menuId}" class="db-question-filter-menu" role="menu" aria-label="Lọc câu hỏi" hidden>
      ${section('db-q-kind', 'Dạng câu hỏi', kindOptions)}
      ${section('db-q-bloom', 'Cấp độ Bloom', bloomOptions)}
    </div>
  </div>`;
}
function dbQuestionFilterCloseMenus(returnFocus = false) {
  document.querySelectorAll('.db-question-filter-menu-wrap').forEach((wrap) => {
    const trigger = wrap.querySelector('.db-question-filter-trigger');
    const menu = wrap.querySelector('.db-question-filter-menu');
    if (!trigger || !menu || menu.hidden) return;
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (returnFocus) trigger.focus();
  });
}
function dbQuestionFilterSyncMenus() {
  document.querySelectorAll('.db-question-filter-option').forEach((option) => {
    const select = document.getElementById(option.dataset.target);
    const selected = option.dataset.value === (select?.value || '');
    option.classList.toggle('selected', selected);
    option.setAttribute('aria-checked', String(selected));
    option.lastElementChild.textContent = selected ? '✓' : '';
  });
}
DB_ACT.questionFilterMenu = (el) => {
  const menu = document.getElementById(el.dataset.menu);
  if (!menu) return;
  const open = menu.hidden;
  dbQuestionFilterCloseMenus();
  menu.hidden = !open;
  el.setAttribute('aria-expanded', String(open));
  if (open) menu.querySelector('[role="menuitem"], [role="menuitemradio"]')?.focus();
};
DB_ACT.questionFilterOption = (el) => {
  const select = document.getElementById(el.dataset.target);
  if (!select) return;
  select.value = el.dataset.value;
  dbQuestionFilterSyncMenus();
  DB_ACT.filterQuestions();
};
document.addEventListener('click', (event) => {
  if (!event.target.closest('.db-question-filter-menu-wrap')) dbQuestionFilterCloseMenus();
});
DB_ACT.filterQuestions = () => {
  const text = (document.getElementById('db-q-search').value || '').trim().toLowerCase(), kind = document.getElementById('db-q-kind').value,
    bloom = document.getElementById('db-q-bloom').value;
  document.querySelectorAll('#main tbody tr[data-kind]').forEach((tr) => {
    tr.hidden = !((!kind || tr.dataset.kind === kind) && (!bloom || tr.dataset.bloom === bloom) && (!text || tr.dataset.text.includes(text)));
  });
  const topicGroups = new Map();
  document.querySelectorAll('#main tbody tr[data-lesson-group]').forEach((tr) => {
    if (!topicGroups.has(tr.dataset.topicGroup)) topicGroups.set(tr.dataset.topicGroup, new Map());
    const lessons = topicGroups.get(tr.dataset.topicGroup);
    if (!lessons.has(tr.dataset.lessonGroup)) lessons.set(tr.dataset.lessonGroup, []);
    lessons.get(tr.dataset.lessonGroup).push(tr);
  });
  topicGroups.forEach((lessons, topicKey) => {
    const topicRows = [...lessons.values()].flat();
    const topicCell = topicRows.map((tr) => tr.querySelector('.db-topic-cell')).find(Boolean);
    if (!topicCell) return;
    let topicVisibleRows = topicRows.filter((tr) => !tr.hidden);
    if (topicCell.dataset.topicOpen === 'false') {
      const keep = topicVisibleRows[0];
      topicRows.forEach((tr) => { tr.hidden = tr !== keep; });
      topicVisibleRows = keep ? [keep] : [];
    } else {
      lessons.forEach((lessonRows) => {
        const lessonCell = lessonRows.map((tr) => tr.querySelector('.db-lesson-cell')).find(Boolean);
        if (!lessonCell) return;
        let lessonVisibleRows = lessonRows.filter((tr) => !tr.hidden);
        if (lessonCell.dataset.lessonOpen === 'false') {
          const keep = lessonVisibleRows[0];
          lessonRows.forEach((tr) => { tr.hidden = tr !== keep; });
          lessonVisibleRows = keep ? [keep] : [];
        }
        lessonCell.rowSpan = Math.max(1, lessonVisibleRows.length);
        if (lessonVisibleRows.length && lessonCell.parentElement !== lessonVisibleRows[0]) lessonVisibleRows[0].prepend(lessonCell);
      });
      topicVisibleRows = topicRows.filter((tr) => !tr.hidden);
    }
    topicCell.rowSpan = Math.max(1, topicVisibleRows.length);
    if (topicVisibleRows.length && topicCell.parentElement !== topicVisibleRows[0]) topicVisibleRows[0].prepend(topicCell);
  });
};

DB_ACT.toggleQuestionTopic = (el) => {
  const open = el.dataset.topicOpen !== 'false';
  el.dataset.topicOpen = open ? 'false' : 'true';
  el.title = open ? 'Mở câu hỏi của chủ đề' : 'Thu gọn câu hỏi của chủ đề';
  document.querySelectorAll(`tr[data-topic-group="${el.dataset.topicGroup}"] .db-lesson-cell`).forEach((lessonCell) => {
    lessonCell.dataset.lessonOpen = open ? 'false' : 'true';
    lessonCell.title = open ? 'Mở câu hỏi của bài' : 'Thu gọn câu hỏi của bài';
  });
  DB_ACT.filterQuestions();
};

DB_ACT.toggleQuestionLesson = (el) => {
  const open = el.dataset.lessonOpen !== 'false';
  el.dataset.lessonOpen = open ? 'false' : 'true';
  el.title = open ? 'Mở câu hỏi của bài' : 'Thu gọn câu hỏi của bài';
  DB_ACT.filterQuestions();
};

function dbQuestionForm(d, q) {
  if (q) {
    const isChoice = q.kind === 'SINGLE_CHOICE' || q.kind === 'MULTIPLE_CHOICE';
    const choiceText = isChoice ? (q.options || []) : [];
    const editOptions = choiceText.length >= 2 ? choiceText : ['', '', '', ''];
    const choiceOptionsMarkup = editOptions.map((option, index) =>
      `<div class="db-question-edit-option"><span class="db-assignment-choice-letter">${dbLetter(index)}</span><input name="option_${index}" maxlength="1000" value="${h(dbQuestionOptionText(option, index))}" placeholder="Lựa chọn ${dbLetter(index)}"></div>`).join('');
    const correctIndexes = isChoice ? [].concat(q.correct_answer == null ? [] : q.correct_answer).map(Number) : [];
    const singleAnswerMarkup = editOptions.map((_, index) => `<label class="db-question-edit-answer-option"><input type="radio" name="qe_correct_single" value="${index}" ${q.kind === 'SINGLE_CHOICE' && correctIndexes.includes(index) ? 'checked' : ''}><span>Đáp án ${dbLetter(index)}</span></label>`).join('');
    const multipleAnswerMarkup = editOptions.map((_, index) => `<label class="db-question-edit-answer-option"><input type="checkbox" name="qe_correct_multiple" value="${index}" ${q.kind === 'MULTIPLE_CHOICE' && correctIndexes.includes(index) ? 'checked' : ''}><span>Đáp án ${dbLetter(index)}</span></label>`).join('');
    const matching = dbQuestionMatchingOptions(q.options);
    const fillAnswers = q.kind === 'FILL_IN_BLANK' ? [].concat(q.correct_answer || []).join('\n') : '';
    const shortAnswer = q.kind === 'SHORT_ANSWER' ? String(q.correct_answer == null ? '' : [].concat(q.correct_answer).join('\n')) : '';
    return `<nav class="folder-crumb db-assignment-crumb db-question-edit-crumb" aria-label="Đường dẫn"><button type="button" data-act="go" data-page="questions">Câu hỏi của lớp</button><span aria-hidden="true">›</span><b aria-current="page">Chỉnh sửa câu hỏi</b></nav>
    <section class="panel" aria-labelledby="db-h-qedit">
    <div class="row between"><h2 id="db-h-qedit">Chỉnh sửa câu hỏi</h2>${dbInfo('Có thể sửa nội dung, loại câu hỏi, đáp án đúng, giải thích, độ khó, Bloom và tư liệu. Hãy kiểm tra kỹ các câu đã được học sinh nộp.', 'Quy tắc chỉnh sửa câu hỏi')}</div>
    <form class="db-qedit" data-act="saveQuestionEdit" data-question-id="${h(q.id)}" data-kind="${h(q.kind)}" novalidate>
      ${dbField('Nội dung câu hỏi', 'db-qe-content', `<textarea id="db-qe-content" name="content" rows="4" maxlength="4000" required>${h(q.content || '')}</textarea>`)}
      ${dbField('Dạng câu hỏi', 'db-qe-kind', `<select id="db-qe-kind" name="kind" data-change="questionKind">${Object.entries(DB_QKIND).map(([key, label]) => `<option value="${key}" ${q.kind === key ? 'selected' : ''}>${h(label)}</option>`).join('')}</select>`)}
      <div class="db-qedit-only" data-for="SINGLE_CHOICE MULTIPLE_CHOICE">
        <div class="field"><label>Lựa chọn đáp án</label>${choiceOptionsMarkup}</div>
      </div>
      <div class="db-qedit-only" data-for="SINGLE_CHOICE">
        <div class="field"><label id="db-qe-answer-label">Đáp án đúng</label><div id="db-qe-answer" class="db-question-edit-answer-list" aria-labelledby="db-qe-answer-label">${singleAnswerMarkup}</div></div>
      </div>
      <div class="db-qedit-only" data-for="MULTIPLE_CHOICE">
        <div class="field"><label id="db-qe-answer-label-multi">Đáp án đúng</label><div id="db-qe-answer-multi" class="db-question-edit-answer-list" aria-labelledby="db-qe-answer-label-multi">${multipleAnswerMarkup}</div></div>
      </div>
      <div class="db-qedit-only" data-for="TRUE_FALSE">
        ${dbField('Đáp án đúng', 'db-qe-answer-tf', `<select id="db-qe-answer-tf" name="qe_tf"><option value="true" ${q.correct_answer === true ? 'selected' : ''}>Đúng</option><option value="false" ${q.correct_answer === false ? 'selected' : ''}>Sai</option></select>`)}
      </div>
      <div class="db-qedit-only" data-for="FILL_IN_BLANK">
        ${dbField('Đáp án đúng', 'db-qe-answer-fill', `<textarea id="db-qe-answer-fill" name="qe_fill_answers" rows="4" placeholder="Mỗi đáp án trên một dòng, theo thứ tự chỗ trống">${h(fillAnswers)}</textarea><small>Mỗi dòng tương ứng một chỗ trống ___ trong nội dung.</small>`)}
      </div>
      <div class="db-qedit-only" data-for="MATCHING">
        <div class="db-form-grid">
          ${dbField('Vế trái', 'db-qe-match-left', `<textarea id="db-qe-match-left" name="qe_match_left" rows="5" placeholder="Mỗi vế trái trên một dòng">${h(matching.left.join('\n'))}</textarea>`)}
          ${dbField('Vế phải', 'db-qe-match-right', `<textarea id="db-qe-match-right" name="qe_match_right" rows="5" placeholder="Mỗi vế phải trên một dòng">${h(matching.right.join('\n'))}</textarea>`)}
        </div>
        <small class="db-qedit-matching-note">Mỗi dòng ở Vế trái ghép với dòng cùng số thứ tự ở Vế phải — đây là một cặp đáp án đúng. Hệ thống sẽ tự động sắp xếp ngẫu nhiên các cặp khi hiển thị cho học sinh.</small>
      </div>
      <div class="db-qedit-only" data-for="SHORT_ANSWER">
        ${dbField('Đáp án tham khảo', 'db-qe-answer-short', `<textarea id="db-qe-answer-short" name="qe_short_answer" rows="3" maxlength="5000" placeholder="Đáp án tham khảo để giáo viên đối chiếu">${h(shortAnswer)}</textarea>`)}
      </div>
      ${dbField('Giải thích', 'db-qe-explain', `<textarea id="db-qe-explain" name="explain" rows="3" maxlength="5000">${h(q.explain || '')}</textarea>`)}
      <div class="db-form-grid">
        ${dbField('Độ khó', 'db-qe-difficulty', `<select id="db-qe-difficulty" name="difficulty">${Object.entries(DB_QDIFF).map(([key, label]) => `<option value="${key}" ${q.difficulty === key ? 'selected' : ''}>${h(label)}</option>`).join('')}</select>`)}
        ${dbField('Cấp độ Bloom', 'db-qe-bloom', `<select id="db-qe-bloom" name="bloom_level"><option value="">Không chọn</option>${Object.entries(DB_QBLOOM).map(([key, label]) => `<option value="${key}" ${q.bloom_level === key ? 'selected' : ''}>${h(label)}</option>`).join('')}</select>`)}
      </div>
      <fieldset class="field db-question-edit-media-list">
        <legend>Tư liệu hiện tại</legend>
        ${(q.media || []).length
          ? (q.media || []).map((item, index) => {
              const label = h(String(item.label || item.file_name || item.url || 'Tư liệu'));
              return `<div class="db-question-edit-media-item" data-media-index="${index}"><span class="db-question-edit-media-name"><b>${label}</b><small>${h(item.type || 'Tư liệu')}</small></span><button type="button" class="btn light mini icon-only danger-soft db-question-edit-media-remove" data-act="toggleQuestionMediaRemoval" data-media-action="remove" aria-label="Gỡ tư liệu ${label}" title="Gỡ tư liệu">${ic('trash', 16)}</button></div>`;
            }).join('')
          : '<span class="muted">Chưa có tư liệu đính kèm.</span>'}
        <div class="db-question-edit-media-removal-status" data-media-removal-status hidden>
          <span data-media-removal-count></span>
          <button type="button" class="btn light mini" data-act="restoreQuestionMediaRemoval">Hoàn tác</button>
        </div>
      </fieldset>
      <div class="field"><label for="db-qe-media-urls">Bổ sung liên kết tư liệu</label><textarea id="db-qe-media-urls" name="media_urls" rows="3" placeholder="Mỗi dòng hoặc dấu '|' là một URL: http:// hoặc https://"></textarea></div>
      <div class="field"><label for="db-qe-media-files">Bổ sung tệp tư liệu</label><input id="db-qe-media-files" name="media_files" type="file" multiple accept="image/*,audio/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.rtf,.odt,.ods,.odp"><small>Tối đa 8 tư liệu và 50 MB mỗi câu; có thể thêm ảnh, âm thanh, video, liên kết hoặc tài liệu.</small></div>
      ${dbFormError()}
      <div class="row db-form-actions">${dbBtn('Hủy', 'go', { page: 'questions' }, 'light')}<button type="submit" class="btn">Lưu thay đổi</button></div>
    </form>
    <div class="row db-question-edit-back">
      <button type="button" class="btn light db-question-edit-back-button" data-act="go" data-page="questions">Quay lại Câu hỏi của lớp</button>
    </div>
  </section>`;
  }
  if (DB.arg.edit === 'new') return `<section class="panel" aria-labelledby="db-h-qimport">
    <div class="row between"><h2 id="db-h-qimport">Tải bộ câu hỏi</h2>${dbInfo('Câu hỏi chỉ được nhập từ tệp mẫu Excel, CSV hoặc Word. Tải mẫu, điền nội dung rồi xem trước trước khi nhập.', 'Hướng dẫn tải bộ câu hỏi')}</div>
    <form data-act="importQuestionFile" class="db-import-source" novalidate>
      <label class="db-label" for="db-q-import-direct">Chọn tệp câu hỏi</label>
      <div class="db-import-controls">
        <input type="file" id="db-q-import-direct" name="file" accept=".xlsx,.xls,.csv,.docx" class="db-input-file" data-change="importQuestionFileChange" aria-label="Chọn tệp câu hỏi Excel, CSV hoặc Word">
        <div class="row db-source-actions">
          ${dbQuestionTemplateMenu()}
        </div>
      </div>
      ${dbFormError()}
    </form>
  </section>`;
  if (!q) return `<section class="panel">${dbEmpty('Không tìm thấy câu hỏi.')}</section>`;
  return `<section class="panel">${dbEmpty('Không tìm thấy câu hỏi.')}</section>`;
}
/* Đổi dạng câu hỏi: chỉ đổi thuộc tính data-kind của biểu mẫu, CSS tự hiện đúng phần đáp án (không vẽ lại, không mất nội dung đã nhập). */
DB_ACT.questionKind = (el) => { el.closest('form').dataset.kind = el.value; };
/* Đọc biểu mẫu theo loại câu hỏi hiện tại, xác thực cấu trúc đáp án và giữ media còn hợp lệ
   trước khi cập nhật câu hỏi; tệp media bị đánh dấu xóa chỉ dọn sau khi cập nhật thành công. */
DB_ACT.saveQuestionEdit = (form) => dbRun(form, async (v) => {
  const questionId = form.dataset.questionId;
  const q = DB.data.questions.find((item) => item.id === questionId);
  if (!questionId || !q) throw new Error('Không tìm thấy câu hỏi cần chỉnh sửa.');
  let content = String(v.content || '').trim();
  if (!content) throw new Error('Nhập nội dung câu hỏi.');
  if (content.length > 4000) throw new Error('Nội dung câu hỏi không được dài quá 4.000 ký tự.');
  const kind = String(v.kind || q.kind);
  if (!Object.prototype.hasOwnProperty.call(DB_QKIND, kind)) throw new Error('Chọn loại câu hỏi hợp lệ.');
  let options = [];
  let correctAnswer = null;
  if (kind === 'SINGLE_CHOICE' || kind === 'MULTIPLE_CHOICE') {
    const optionInputs = [...form.querySelectorAll('[name^="option_"]')];
    const updatedOptions = optionInputs.map((input, index) => {
      const text = String(input.value || '').trim();
      if (!text) throw new Error(`Nhập nội dung lựa chọn ${dbLetter(index)}.`);
      return text;
    });
    if (updatedOptions.length < 2) throw new Error('Câu hỏi trắc nghiệm cần ít nhất hai lựa chọn.');
    options = updatedOptions;
    if (kind === 'SINGLE_CHOICE') {
      const selected = form.querySelector('[name="qe_correct_single"]:checked');
      if (!selected) throw new Error('Chọn đáp án đúng cho câu một lựa chọn.');
      correctAnswer = Number(selected.value);
    } else {
      const selected = [...form.querySelectorAll('[name="qe_correct_multiple"]:checked')].map((input) => Number(input.value));
      if (!selected.length) throw new Error('Chọn ít nhất một đáp án đúng cho câu nhiều lựa chọn.');
      correctAnswer = selected;
    }
  } else if (kind === 'TRUE_FALSE') {
    if (v.qe_tf !== 'true' && v.qe_tf !== 'false') throw new Error('Chọn đáp án Đúng hoặc Sai.');
    correctAnswer = v.qe_tf === 'true';
  } else if (kind === 'FILL_IN_BLANK') {
    const normalizedContent = dbQuestionNormalizeBlankMarkers(content);
    const blankCount = dbQuestionBlankCount(normalizedContent);
    const answers = String(v.qe_fill_answers || '').split(/\r?\n/).map((answer) => answer.trim()).filter(Boolean);
    if (!blankCount) throw new Error('Dùng dấu _ đứng riêng hoặc cụm ____ cho mỗi chỗ trống trong nội dung.');
    if (answers.length !== blankCount) throw new Error(`Nhập đúng ${blankCount} đáp án, mỗi đáp án trên một dòng.`);
    content = normalizedContent;
    correctAnswer = answers;
  } else if (kind === 'MATCHING') {
    const left = String(v.qe_match_left || '').split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    const right = String(v.qe_match_right || '').split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    if (left.length < 2 || left.length !== right.length) throw new Error('Ghép đôi cần ít nhất hai cặp và số mục ở hai cột phải bằng nhau.');
    if (new Set(left.map((item) => item.toLocaleLowerCase())).size !== left.length
      || new Set(right.map((item) => item.toLocaleLowerCase())).size !== right.length) throw new Error('Mỗi cột ghép đôi không được có mục trùng.');
    options = { left, right };
    correctAnswer = left.map((_, index) => index);
  } else if (kind === 'SHORT_ANSWER') {
    correctAnswer = String(v.qe_short_answer || '').trim();
  }
  const manualMedia = dbQuestionManualMedia(v.media_urls, 'auto');
  const storedMedia = (Array.isArray(q.media) ? q.media : []).filter((item) => !item.upload_name).map((item) => {
    const result = {};
    ['type', 'url', 'storage_path', 'file_name', 'file_size', 'label', 'alt'].forEach((key) => {
      if (item[key] != null) result[key] = item[key];
    });
    return result;
  });
  const removeIndexes = new Set([...form.querySelectorAll('.db-question-edit-media-item.is-pending-removal')]
    .map((item) => Number(item.dataset.mediaIndex)).filter(Number.isInteger));
  const mediaToRemove = storedMedia.filter((item, index) => removeIndexes.has(index));
  const remainingStoredMedia = storedMedia.filter((item, index) => !removeIndexes.has(index));
  const existingMediaChecks = await Promise.all(remainingStoredMedia.map(async (item) => {
    if (item.url) return item;
    if (!item.storage_path) return null;
    try {
      const verification = await EducMindDB.resourceFileUrl(item.storage_path);
      return verification.error || !verification.data?.signedUrl ? null : item;
    } catch (_) {
      return null;
    }
  }));
  const existingMedia = existingMediaChecks.filter(Boolean);
  const knownUrls = new Set(existingMedia.map((item) => item.url).filter(Boolean));
  manualMedia.forEach((item) => {
    if (!knownUrls.has(item.url)) existingMedia.push(item);
  });
  const editFiles = [...(form.querySelector('#db-qe-media-files')?.files || [])];
  dbQuestionValidateMediaFiles(editFiles, existingMedia);
  await dbRemoveSharedResourceFiles(DB.classId, mediaToRemove);
  await dbCall(EducMindDB.updateQuestion(questionId, {
    content,
    kind,
    options,
    correct_answer: correctAnswer,
    explain: String(v.explain || '').trim(),
    difficulty: v.difficulty || q.difficulty || 'MEDIUM',
    bloom_level: v.bloom_level || null,
    media: existingMedia,
  }));
  if (editFiles.length) await dbQuestionUploadMediaFiles(questionId, editFiles, existingMedia);
  else await dbSyncSharedResourceFiles(DB.classId, { itemType: 'QUESTION', itemId: questionId });
  const removalFailures = [];
  for (const item of mediaToRemove) {
    if (!item.storage_path) continue;
    try { await dbCall(EducMindDB.removeResourceFile(item.storage_path)); }
    catch (error) { removalFailures.push(error.message || String(error)); }
  }
  if (removalFailures.length) throw new Error(`Đã cập nhật câu hỏi nhưng không xóa được một số tệp cũ: ${removalFailures.join('; ')}`);
  toast('Đã lưu thay đổi câu hỏi.');
  await dbGo('questions', {});
}, 'Đang lưu câu hỏi');
DB_ACT.toggleQuestionMediaRemoval = (el) => {
  const item = el.closest('.db-question-edit-media-item');
  if (!item) return;
  item.classList.add('is-pending-removal');
  item.hidden = true;
  const form = item.closest('form');
  const pending = form.querySelectorAll('.db-question-edit-media-item.is-pending-removal').length;
  const status = form.querySelector('[data-media-removal-status]');
  status.hidden = pending === 0;
  form.querySelector('[data-media-removal-count]').textContent = `Đã chọn gỡ ${pending} tư liệu khi lưu.`;
  form.querySelector('[data-act="restoreQuestionMediaRemoval"]')?.focus();
};
DB_ACT.restoreQuestionMediaRemoval = (el) => {
  const form = el.closest('form');
  const pendingItems = [...form.querySelectorAll('.db-question-edit-media-item.is-pending-removal')];
  pendingItems.forEach((item) => {
    item.classList.remove('is-pending-removal');
    item.hidden = false;
  });
  const status = form.querySelector('[data-media-removal-status]');
  status.hidden = true;
  pendingItems[pendingItems.length - 1]?.querySelector('[data-media-action="remove"]')?.focus();
};
/* Đọc biểu mẫu câu hỏi thành dòng dữ liệu của bảng questions. */
function dbReadQuestion(v) {
  if (!v.content) throw new Error('Nhập nội dung câu hỏi.');
  const row = { content: v.content, kind: v.kind, difficulty: v.difficulty || 'MEDIUM', options: [], correct_answer: null, explain: String(v.explain || '').trim(), bloom_level: v.bloom_level || null };
  if (v.kind === 'SINGLE_CHOICE' || v.kind === 'MULTIPLE_CHOICE') {
    const right = [];
    for (let i = 0; i < DB_QOPTIONS; i++) {
      const text = v['opt' + i];
      if (!text) { if (v['ok' + i]) throw new Error('Lựa chọn ' + dbLetter(i) + ' được đánh dấu đúng nhưng chưa có nội dung.'); continue; }
      if (v['ok' + i]) right.push(row.options.length);
      row.options.push(text);
    }
    if (row.options.length < 2) throw new Error('Cần ít nhất hai lựa chọn.');
    row.options = row.options.map((option, index) => dbQuestionOptionText(option, index).trim());
    if (!right.length) throw new Error('Đánh dấu lựa chọn đúng.');
    if (v.kind === 'SINGLE_CHOICE' && right.length !== 1) throw new Error('Câu một lựa chọn chỉ có đúng một đáp án đúng.');
    row.correct_answer = v.kind === 'SINGLE_CHOICE' ? right[0] : right;
  } else if (v.kind === 'TRUE_FALSE') {
    if (v.tf !== 'true' && v.tf !== 'false') throw new Error('Chọn đáp án đúng (Đúng hoặc Sai).');
    row.correct_answer = v.tf === 'true';
  } else if (v.kind === 'FILL_IN_BLANK') {
    row.content = dbQuestionNormalizeBlankMarkers(row.content);
    const blanks = dbQuestionBlankCount(row.content), answers = String(v.fill_answers || '').split(/\r?\n/).map((answer) => answer.trim());
    if (!blanks) throw new Error('Dùng ít nhất một dấu _ đứng riêng hoặc cụm ___ để đánh dấu chỗ trống trong nội dung.');
    if (answers.length !== blanks || answers.some((answer) => !answer)) throw new Error(`Nhập đúng ${blanks} đáp án, mỗi đáp án trên một dòng.`);
    row.correct_answer = answers;
  } else if (v.kind === 'MATCHING') {
    const left = String(v.match_left || '').split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    const right = String(v.match_right || '').split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    if (left.length < 2 || left.length !== right.length) throw new Error('Cần ít nhất hai cặp và số mục ở hai cột phải bằng nhau.');
    if (new Set(left.map((item) => item.toLocaleLowerCase())).size !== left.length
      || new Set(right.map((item) => item.toLocaleLowerCase())).size !== right.length) throw new Error('Mỗi cột không được có mục bị trùng.');
    row.options = { left, right };
    row.correct_answer = left.map((_, i) => i);
  } else row.correct_answer = v.ref ? v.ref : null;
  return row;
}
function dbQuestionImportPick(o, names) {
  const entries = Object.entries(o);
  for (const name of names) {
    const key = dbQuestionImportKey(name);
    const value = entries.find(([header]) => header === key)?.[1];
    if (value != null && String(value).trim() !== '') return String(value).trim();
  }
  for (const name of names) {
    const key = dbQuestionImportKey(name);
    const value = entries.find(([header]) => header.startsWith(key + ' '))?.[1];
    if (value != null && String(value).trim() !== '') return String(value).trim();
  }
  return '';
}
function dbQuestionObjectiveCode(code) {
  return String(code || '').trim().toUpperCase();
}
function dbQuestionObjectiveCodeKey(code) {
  return dbQuestionObjectiveCode(code).replace(/^LO0+(?=\d+$)/, 'LO');
}
function dbQuestionImportContentKey(content) {
  return String(content || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
}
function dbQuestionImportKey(value) {
  return dbSearchKey(value).replace(/[^a-z0-9]+/g, ' ').trim();
}
function dbQuestionImportLessonKey(value) {
  return dbQuestionImportKey(value).replace(/\bxu ly\b/g, 'xu li');
}
function dbQuestionImportHeader(rows) {
  const aliases = {
    content: ['nội dung', 'nội dung câu hỏi', 'content', 'câu hỏi'],
    kind: ['dạng', 'dạng câu hỏi', 'loại', 'kind'],
    difficulty: ['độ khó', 'difficulty'],
    options: ['lựa chọn', 'các lựa chọn', 'options', 'cặp ghép'],
    answer: ['đáp án', 'đáp án đúng', 'correct', 'correct answer'],
    bloom: ['mức bloom', 'mức độ bloom', 'cấp độ bloom', 'bloom', 'bloom level'],
    lesson: ['bài học', 'lesson', 'lesson name'],
    explain: ['giải thích đáp án', 'giải thích', 'explain'],
  };
  let best = null;
  rows.forEach((cells, index) => {
    const headers = cells.map(dbQuestionImportKey);
    const matches = Object.entries(aliases).filter(([, names]) => {
      const keys = names.map(dbQuestionImportKey);
      return headers.some((header) => keys.includes(header));
    }).map(([field]) => field);
    if (!matches.includes('content')) return;
    const score = matches.length;
    if (!best || score > best.score) best = { index, headers, score };
  });
  return best;
}
function dbQuestionImportMedia(o) {
  const fields = [
    { type: 'image', names: ['hình ảnh url', 'ảnh url', 'hình ảnh', 'ảnh', 'image url', 'image'] },
    { type: 'audio', names: ['âm thanh url', 'audio url', 'âm thanh', 'audio'] },
    { type: 'video', names: ['video url', 'video'] },
    { type: 'document', names: ['tài liệu liên kết url', 'tài liệu url', 'liên kết url', 'tài liệu', 'document url', 'link'] },
  ];
  const label = dbQuestionImportPick(o, ['mô tả tư liệu', 'tên tư liệu', 'media description', 'media label']);
  const media = [];
  fields.forEach(({ type, names }) => {
    const raw = dbQuestionImportPick(o, names);
    raw.split(/\r?\n|\|/).map((value) => value.trim()).filter(Boolean).forEach((value) => media.push({ type, url: value, label }));
  });
  const generic = dbQuestionImportPick(o, ['tư liệu url', 'media url', 'media']);
  generic.split(/\r?\n|\|/).map((value) => value.trim()).filter(Boolean).forEach((value) => {
    const url = dbQuestionSafeUrl(value);
    if (!url) throw new Error('liên kết tư liệu phải là URL http:// hoặc https:// hợp lệ');
    const path = url.pathname.toLowerCase();
    const type = /\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/.test(path) ? 'image'
      : /\.(?:mp3|wav|ogg|m4a|aac|flac|opus)$/.test(path) ? 'audio'
        : /\.(?:mp4|webm|mov|m4v|ogv)$/.test(path) || dbQuestionYouTubeId(url) ? 'video' : 'document';
    media.push({ type, url: url.href, label });
  });
  if (media.length > 8) throw new Error('mỗi câu hỏi chỉ hỗ trợ tối đa 8 tư liệu đính kèm');
  media.forEach((item) => {
    const url = dbQuestionSafeUrl(item.url);
    if (!url || url.href.length > 2048) throw new Error('liên kết tư liệu phải là URL http:// hoặc https:// hợp lệ, tối đa 2.048 ký tự');
    item.url = url.href;
    if (item.label.length > 200) item.label = item.label.slice(0, 200);
  });
  return media;
}
function dbQuestionMediaTypeFromUrl(value, fileName = '') {
  const url = dbQuestionSafeUrl(value);
  const path = (url ? url.pathname : String(value || '').split(/[?#]/)[0]).toLowerCase();
  const name = String(fileName || '').toLowerCase();
  if (/\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/.test(path) || /\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/.test(name)) return 'image';
  if (/\.(?:mp3|wav|ogg|oga|m4a|aac|flac|opus)$/.test(path) || /\.(?:mp3|wav|ogg|oga|m4a|aac|flac|opus)$/.test(name)) return 'audio';
  if (/\.(?:mp4|webm|mov|m4v|ogv)$/.test(path) || /\.(?:mp4|webm|mov|m4v|ogv)$/.test(name)
    || (url && dbQuestionYouTubeId(url))) return 'video';
  return 'document';
}
function dbQuestionManualMedia(raw, selectedType = 'auto') {
  const values = String(raw || '').split(/\r?\n|\|/).map((value) => value.trim()).filter(Boolean);
  return values.map((value) => {
    const url = dbQuestionSafeUrl(value);
    if (!url || url.href.length > 2048) throw new Error('Liên kết tư liệu phải là URL http:// hoặc https:// hợp lệ, tối đa 2.048 ký tự.');
    const detectedType = dbQuestionMediaTypeFromUrl(url.href);
    const type = selectedType === 'auto' ? detectedType : selectedType;
    if (!['image', 'audio', 'video', 'document'].includes(type)) throw new Error('Hãy chọn loại tư liệu hợp lệ.');
    return { type, url: url.href, label: '' };
  });
}
function dbQuestionImportPreviewItems(form, parsed) {
  return parsed.map((item, index) => {
    const linkInput = form.querySelector(`[data-question-media-urls="${index}"]`);
    const typeInput = form.querySelector(`[data-question-media-type="${index}"]`);
    const manualMedia = dbQuestionManualMedia(linkInput?.value, typeInput?.value || 'auto');
    const contentInput = form.querySelector(`[data-import-question-content="${index}"]`);
    let content = contentInput ? String(contentInput.value || '').trim() : item.row.content;
    if (!content) throw new Error(`Câu ${index + 1}: nhập nội dung câu hỏi.`);
    let options = item.row.options;
    if (item.row.kind === 'SINGLE_CHOICE' || item.row.kind === 'MULTIPLE_CHOICE') {
      options = (item.row.options || []).map((option, optionIndex) => {
        const input = form.querySelector(`[data-import-question-option="${index}:${optionIndex}"]`);
        const text = input ? String(input.value || '').trim() : String(option || '').trim();
        if (!text) throw new Error(`Câu ${index + 1}: nhập nội dung lựa chọn ${dbLetter(optionIndex)}.`);
        return text;
      });
    } else if (item.row.kind === 'FILL_IN_BLANK') {
      content = dbQuestionNormalizeBlankMarkers(content);
      const blankCount = dbQuestionBlankCount(content);
      const answerInput = form.querySelector(`[data-import-question-answer="${index}"]`);
      if (answerInput) {
        const answers = String(answerInput.value || '').split(/\r?\n/).map((answer) => answer.trim()).filter(Boolean);
        if (answers.length !== blankCount) throw new Error(`Câu ${index + 1}: cần đúng ${blankCount} đáp án điền khuyết, mỗi đáp án trên một dòng.`);
        item.row.correct_answer = answers;
      }
    } else if (item.row.kind === 'SHORT_ANSWER') {
      const answerInput = form.querySelector(`[data-import-question-answer="${index}"]`);
      if (answerInput) item.row.correct_answer = String(answerInput.value || '').trim();
    } else if (item.row.kind === 'TRUE_FALSE') {
      const answerInput = form.querySelector(`[data-import-question-answer="${index}"]`);
      if (answerInput) item.row.correct_answer = answerInput.value === 'true';
    }
    const media = [...(item.row.media || [])];
    const knownUrls = new Set(media.map((asset) => asset.url).filter(Boolean));
    manualMedia.forEach((asset) => {
      if (!knownUrls.has(asset.url)) media.push(asset);
      knownUrls.add(asset.url);
    });
    const files = [...(form.querySelector(`[data-question-media-upload="${index}"]`)?.files || [])];
    dbQuestionValidateMediaFiles(files, media);
    return { ...item, row: { ...item.row, content, options, media }, files };
  });
}
function dbParseQuestionImportRows(rows, lessonId) {
  // Chuẩn hóa tiêu đề, dạng câu và mã mục tiêu để nhận nhiều mẫu tiếng Việt/Anh;
  // mỗi dòng lỗi được ghi vào skipped thay vì làm hỏng cả lần nhập.
  const header = dbQuestionImportHeader(rows);
  if (!header) throw new Error('Không tìm thấy hàng tiêu đề câu hỏi. Hãy dùng sheet có cột “Nội dung” hoặc “Câu hỏi”.');
  const headerIndex = header.index;
  const headers = header.headers;
  const objects = rows.slice(headerIndex + 1).map((cells) => Object.fromEntries(headers.map((key, i) => [key, cells[i] == null ? '' : cells[i]])));
  const kindByText = Object.fromEntries([
    ...Object.entries(DB_QKIND).map(([key, value]) => [dbQuestionImportKey(value), key]),
    ...Object.keys(DB_QKIND).map((key) => [dbQuestionImportKey(key), key]),
  ]);
  const diffByText = Object.fromEntries(Object.entries(DB_QDIFF).map(([key, value]) => [dbQuestionImportKey(value), key]));
  const bloomByText = Object.fromEntries(Object.entries(DB_QBLOOM).map(([key, value]) => [dbQuestionImportKey(value), key]));
  bloomByText[dbQuestionImportKey('Thông hiểu')] = 'UNDERSTAND';
  const lessonOptions = (DB.data.lessons || []).filter((l) => !lessonId || l.id === lessonId);
  const objectives = (DB.data.objectives || []).filter((o) => lessonOptions.some((l) => l.id === o.lesson_id));
  const objectiveByCode = new Map(), objectivesByCodeKey = new Map(), objectivesByDescription = new Map(), lessonsByTitle = new Map();
  const addObjective = (map, code, id) => {
    if (!map.has(code)) map.set(code, new Set());
    map.get(code).add(id);
  };
  objectives.forEach((o) => {
    const code = dbQuestionObjectiveCode(o.code);
    if (!code || !o.id) return;
    addObjective(objectiveByCode, code, o.id);
    addObjective(objectivesByCodeKey, dbQuestionObjectiveCodeKey(code), o.id);
    const descriptionKey = dbQuestionImportKey(o.description);
    if (descriptionKey) addObjective(objectivesByDescription, descriptionKey, o.id);
  });
  lessonOptions.forEach((l) => {
    const key = dbQuestionImportLessonKey(l.title), matches = lessonsByTitle.get(key) || [];
    matches.push(l);
    lessonsByTitle.set(key, matches);
  });
  const lessonsMatchingTitle = (name) => {
    const key = dbQuestionImportLessonKey(name);
    const exact = lessonsByTitle.get(key) || [];
    if (exact.length || !key) return exact;
    return lessonOptions.filter((lesson) => {
      const titleKey = dbQuestionImportLessonKey(lesson.title);
      return titleKey && (key.endsWith(' ' + titleKey) || titleKey.endsWith(' ' + key));
    });
  };
  const parsed = [], skipped = [], duplicates = [], unknownCodes = new Set(), ambiguousCodes = new Set(), unknownLessons = new Set(), ambiguousLessons = new Set();
  const existingQuestionsByKey = new Map();
  (DB.data.questions || []).forEach((question) => {
    const key = dbQuestionImportContentKey(question.content);
    if (!existingQuestionsByKey.has(key)) existingQuestionsByKey.set(key, question);
  });
  const existingQuestionKeys = new Set(existingQuestionsByKey.keys());
  const seen = new Set(existingQuestionKeys);
  const addDuplicate = (contentKey, line, content) => {
    const existing = existingQuestionsByKey.get(contentKey);
    duplicates.push({
      line, content, source: existing ? 'ngân hàng câu hỏi' : 'tệp hiện tại',
      questionId: existing ? existing.id : null,
    });
  };
  objects.forEach((o, i) => {
    if (Object.values(o).every((value) => !String(value == null ? '' : value).trim())) return;
    try {
      let content = dbQuestionImportPick(o, ['nội dung', 'nội dung câu hỏi', 'content', 'câu hỏi']);
      let autoAddedBlanks = 0;
      if (!content) {
        if (Object.values(o).filter((value) => String(value == null ? '' : value).trim()).length <= 1) return;
        throw new Error('thiếu nội dung');
      }
      if (content.length > 4000) throw new Error('nội dung dài quá 4.000 ký tự');
      let contentKey = dbQuestionImportContentKey(content);
      if (seen.has(contentKey)) {
        addDuplicate(contentKey, headerIndex + i + 2, content);
        return;
      }
      const answer = dbQuestionImportPick(o, ['đáp án', 'đáp án đúng', 'correct', 'correct answer']);
      const rawOptions = dbQuestionImportPick(o, ['lựa chọn', 'các lựa chọn', 'options', 'cặp ghép']);
      let options = rawOptions
        .split(/\n|\|/).map((x) => x.trim()).filter(Boolean);
      if (!options.length) {
        options = Array.from({ length: DB_QOPTIONS }, (_, i) => {
          const letter = dbLetter(i);
          return dbQuestionImportPick(o, ['đáp án ' + letter, 'lựa chọn ' + letter, 'option ' + letter]);
        });
        options = options.filter(Boolean);
      }
      const answerParts = answer.split(/[,;|]|\bvà\b|\band\b/i).map((x) => x.trim()).filter(Boolean);
      const rawKind = dbQuestionImportPick(o, ['dạng', 'dạng câu hỏi', 'loại', 'kind']).toLowerCase();
      const kindAliases = {
        'single choice': 'SINGLE_CHOICE', 'multiple choice': 'MULTIPLE_CHOICE',
        'trac nghiem': answerParts.length > 1 ? 'MULTIPLE_CHOICE' : 'SINGLE_CHOICE',
        'trac nghiem mot lua chon': 'SINGLE_CHOICE', 'trac nghiem nhieu lua chon': 'MULTIPLE_CHOICE',
        'dung sai': 'TRUE_FALSE', 'true false': 'TRUE_FALSE',
        'dien khuyet': 'FILL_IN_BLANK', 'fill in the blank': 'FILL_IN_BLANK', 'fill in blank': 'FILL_IN_BLANK',
        'ghep doi': 'MATCHING', 'matching': 'MATCHING',
        'tra loi ngan': 'SHORT_ANSWER', 'short answer': 'SHORT_ANSWER', 'tu luan ngan': 'SHORT_ANSWER',
      };
      let kind = DB_QKIND[rawKind] ? rawKind : (kindByText[dbQuestionImportKey(rawKind)] || kindAliases[dbQuestionImportKey(rawKind)]);
      if (rawKind && !kind) throw new Error('dạng câu hỏi không hợp lệ');
      if (!kind) {
        if (rawOptions.includes('=>') || rawOptions.includes('→')) kind = 'MATCHING';
        else if (options.length >= 2) kind = answerParts.length > 1 ? 'MULTIPLE_CHOICE' : 'SINGLE_CHOICE';
        else if (/^(đúng|sai|true|false)$/i.test(answer)) kind = 'TRUE_FALSE';
        else kind = answer ? 'SHORT_ANSWER' : 'SHORT_ANSWER';
      }
      const answerIndex = (x) => {
        const token = x.trim().toUpperCase();
        const letter = token.match(/^([A-Z])(?:\s*[.):].*)?$/);
        if (letter) return letter[1].charCodeAt(0) - 65;
        const number = token.match(/^(\d+)(?:\s*[.):].*)?$/);
        return number ? Number(number[1]) - 1 : -1;
      };
      let correct_answer = null;
      if (kind === 'SINGLE_CHOICE' || kind === 'MULTIPLE_CHOICE') {
        if (options.length < 2 || options.length > DB_QOPTIONS) throw new Error('cần từ 2 đến ' + DB_QOPTIONS + ' lựa chọn (A–Z)');
        options = options.map((option, index) => dbQuestionOptionText(option, index).trim());
        const indices = answerParts.map(answerIndex);
        if (!indices.length || indices.some((x) => x < 0 || x >= options.length)) throw new Error('đáp án cần là chữ cái đúng trong phạm vi lựa chọn (ví dụ A hoặc A, C)');
        if (kind === 'SINGLE_CHOICE' && indices.length !== 1) throw new Error('câu một lựa chọn chỉ được có một đáp án đúng');
        correct_answer = kind === 'SINGLE_CHOICE' ? indices[0] : [...new Set(indices)];
        if (kind === 'MULTIPLE_CHOICE' && correct_answer.length < 2) throw new Error('câu nhiều lựa chọn cần ít nhất hai đáp án đúng');
      } else if (kind === 'TRUE_FALSE') {
        if (!/^(đúng|sai|true|false)$/i.test(answer)) throw new Error('đáp án Đúng/Sai không hợp lệ');
        correct_answer = /^(đúng|true)$/i.test(answer);
        options = [];
      } else if (kind === 'FILL_IN_BLANK') {
        const originalContentKey = contentKey;
        content = dbQuestionNormalizeBlankMarkers(content);
        contentKey = dbQuestionImportContentKey(content);
        if (content.length > 4000) throw new Error('nội dung dài quá 4.000 ký tự');
        if (contentKey !== originalContentKey && seen.has(contentKey)) {
          addDuplicate(contentKey, headerIndex + i + 2, content);
          return;
        }
        const answers = String(answer || '').split(/\r?\n|\|/).map((value) => value.trim()).filter(Boolean);
        let blankCount = dbQuestionBlankCount(content);
        if (!blankCount && answers.length) {
          autoAddedBlanks = answers.length;
          content = `${content.trimEnd()} ${Array.from({ length: answers.length }, () => '____').join(' ')}`;
          contentKey = dbQuestionImportContentKey(content);
          if (seen.has(contentKey)) {
            addDuplicate(contentKey, headerIndex + i + 2, content);
            return;
          }
          blankCount = answers.length;
        }
        if (!blankCount) throw new Error('nội dung cần đánh dấu mỗi chỗ trống bằng _ đứng riêng hoặc ___');
        if (answers.length !== blankCount) throw new Error('cần một đáp án cho mỗi chỗ trống, ngăn cách bằng | hoặc xuống dòng');
        options = [];
        correct_answer = answers;
      } else if (kind === 'MATCHING') {
        const pairs = rawOptions.split(/\r?\n|\|/).map((line) => line.split(/\s*(?:=>|→|\t)\s*/).map((part) => part.trim()));
        if (pairs.length < 2 || pairs.some((pair) => pair.length !== 2 || !pair[0] || !pair[1])) {
          throw new Error('cặp ghép phải có ít nhất hai dòng theo dạng “Mục bên trái => Mục bên phải”');
        }
        const left = pairs.map((pair) => pair[0]), right = pairs.map((pair) => pair[1]);
        if (new Set(left.map((x) => x.toLocaleLowerCase())).size !== left.length
          || new Set(right.map((x) => x.toLocaleLowerCase())).size !== right.length) throw new Error('cột ghép đôi không được có mục bị trùng');
        options = { left, right };
        correct_answer = left.map((_, index) => index);
      } else {
        options = [];
        correct_answer = answer || null;
      }
      const diffRaw = dbQuestionImportPick(o, ['độ khó', 'difficulty']);
      if (diffRaw && !diffByText[dbQuestionImportKey(diffRaw)] && !DB_QDIFF[diffRaw.toUpperCase()]) throw new Error('độ khó không hợp lệ');
      const difficulty = diffByText[dbQuestionImportKey(diffRaw)] || (DB_QDIFF[diffRaw.toUpperCase()] ? diffRaw.toUpperCase() : 'MEDIUM');
      const bloomRaw = dbQuestionImportPick(o, ['mức bloom', 'mức độ bloom', 'cấp độ bloom', 'bloom', 'bloom_level']);
      if (bloomRaw && !bloomByText[dbQuestionImportKey(bloomRaw)] && !DB_QBLOOM[bloomRaw.toUpperCase()]) throw new Error('mức Bloom không hợp lệ');
      const bloom = bloomByText[dbQuestionImportKey(bloomRaw)] || (DB_QBLOOM[bloomRaw.toUpperCase()] ? bloomRaw.toUpperCase() : null);
      const media = dbQuestionImportMedia(o);
      const lessonNames = dbQuestionImportPick(o, ['bài học', 'lesson', 'lesson name']).split(/[;|]/).map((x) => x.trim()).filter(Boolean);
      let rowObjectives = null;
      if (lessonNames.length) {
        const lessonIds = [];
        let invalidLesson = false;
        lessonNames.forEach((name) => {
          const matches = lessonsMatchingTitle(name);
          if (!matches.length) { unknownLessons.add(name); invalidLesson = true; }
          else if (matches.length > 1) { ambiguousLessons.add(name); invalidLesson = true; }
          else lessonIds.push(matches[0].id);
        });
        rowObjectives = invalidLesson ? null : objectives.filter((objective) => lessonIds.includes(objective.lesson_id));
      }
      const rawObjectives = dbQuestionImportPick(o, ['mục tiêu', 'mã mục tiêu', 'objectives']);
      const exactDescription = objectivesByDescription.has(dbQuestionImportKey(rawObjectives));
      const objectiveValues = (exactDescription ? [rawObjectives] : rawObjectives.split(/[;|]/))
        .map((value) => value.trim()).filter(Boolean)
        .flatMap((value) => {
          if (objectivesByDescription.has(dbQuestionImportKey(value))) return [value];
          const codes = value.split(',').map((code) => code.trim()).filter(Boolean);
          const allCodes = codes.length > 1 && codes.every((code) => objectiveByCode.has(dbQuestionObjectiveCode(code))
            || objectivesByCodeKey.has(dbQuestionObjectiveCodeKey(code)));
          return allCodes ? codes : [value];
        });
      const objectiveIds = [...new Set(objectiveValues.map((value) => {
        const code = dbQuestionObjectiveCode(value), descriptionKey = dbQuestionImportKey(value);
        const codeMatches = rowObjectives
          ? new Set(rowObjectives.filter((objective) => dbQuestionObjectiveCode(objective.code) === code
            || dbQuestionObjectiveCodeKey(objective.code) === dbQuestionObjectiveCodeKey(code)).map((objective) => objective.id))
          : objectiveByCode.get(code) || objectivesByCodeKey.get(dbQuestionObjectiveCodeKey(code));
        const descriptionMatches = rowObjectives
          ? new Set(rowObjectives.filter((objective) => dbQuestionImportKey(objective.description) === descriptionKey).map((objective) => objective.id))
          : objectivesByDescription.get(descriptionKey);
        const resolved = codeMatches && codeMatches.size ? codeMatches : descriptionMatches;
        if (!resolved || !resolved.size) { unknownCodes.add(value); return null; }
        if (resolved.size > 1) { ambiguousCodes.add(value); return null; }
        return resolved.values().next().value;
      }).filter(Boolean))];
      parsed.push({
        row: { course_id: DB.course.id, content, kind, difficulty, bloom_level: bloom, options, correct_answer, explain: dbQuestionImportPick(o, ['giải thích đáp án', 'giải thích', 'explain']), media },
        objectiveIds,
        autoAddedBlanks,
      });
      seen.add(contentKey);
    } catch (e) {
      skipped.push('Dòng ' + (headerIndex + i + 2) + ': ' + (e.message || 'dữ liệu không hợp lệ'));
    }
  });
  if (parsed.length > 200) throw new Error('Tệp có ' + parsed.length + ' câu hợp lệ; mỗi lần nhập tối đa 200 câu.');
  return {
    parsed, skipped, duplicates, unknownCodes: [...unknownCodes], ambiguousCodes: [...ambiguousCodes],
    unknownLessons: [...unknownLessons], ambiguousLessons: [...ambiguousLessons],
  };
}
async function dbReadQuestionImport(file, lessonId) {
  if (!file) throw new Error('Hãy chọn tệp câu hỏi.');
  if (file.size > 20 * 1024 * 1024) throw new Error('Tệp vượt giới hạn 20 MB.');
  // Chấm điểm các sheet có hàng tiêu đề, ưu tiên sheet có thể nhập dữ liệu/nhận diện trùng,
  // rồi trả về đúng một sheet để trang xem trước kết quả trước khi ghi.
  const sheets = await readWorkbookSheets(file);
  const candidates = sheets.map((sheet) => ({ sheet, header: dbQuestionImportHeader(sheet.rows) }))
    .filter((candidate) => candidate.header)
    .sort((a, b) => b.header.score - a.header.score);
  if (!candidates.length) throw new Error('Không tìm thấy sheet câu hỏi có cột “Nội dung” hoặc “Câu hỏi”. Hãy kiểm tra hàng tiêu đề trong tệp.');
  const results = candidates.map(({ sheet, header }) => {
    try { return { sheet, header, result: dbParseQuestionImportRows(sheet.rows, lessonId) }; }
    catch (error) { return { sheet, header, error }; }
  });
  const importable = results.filter((item) => item.result && (item.result.parsed.length || item.result.duplicates.length))
    .sort((a, b) => b.header.score - a.header.score
      || b.result.parsed.length - a.result.parsed.length
      || b.result.duplicates.length - a.result.duplicates.length
    );
  if (!importable.length) {
    const best = results[0];
    if (best.error) throw best.error;
    throw new Error(`Sheet “${best.sheet.name}” không có câu hỏi hợp lệ.${best.result.skipped.length ? ' ' + best.result.skipped.slice(0, 3).join(' · ') : ''}`);
  }
  const sheetName = /\.(?:xlsx|xls)$/i.test(file.name) ? importable[0].sheet.name : '';
  return { ...importable[0].result, sheetName };
}
function dbQuestionImportAnswerText(row) {
  const options = Array.isArray(row.options) ? row.options : [];
  if (row.kind === 'SINGLE_CHOICE' || row.kind === 'MULTIPLE_CHOICE') {
    return [].concat(row.correct_answer == null ? [] : row.correct_answer)
      .map((index) => {
        const letter = dbLetter(Number(index));
        const option = dbQuestionOptionText(options[Number(index)], Number(index));
        return `${letter}. ${option}`;
      }).join('; ');
  }
  if (row.kind === 'TRUE_FALSE') return row.correct_answer ? 'Đúng' : 'Sai';
  if (row.kind === 'FILL_IN_BLANK') return [].concat(row.correct_answer || []).join(' · ');
  if (row.kind === 'MATCHING') {
    const matching = dbQuestionMatchingOptions(row.options);
    return [].concat(row.correct_answer || []).map((rightIndex, i) => `${matching.left[i] || ''} → ${matching.right[Number(rightIndex)] || ''}`).join(' · ');
  }
  return row.correct_answer == null || row.correct_answer === '' ? 'Giáo viên chấm tay' : String(row.correct_answer);
}
function dbQuestionImportPreviewHtml(result, allowLocalMedia = false, assignmentMode = false) {
  const quality = dbQuestionQualityReport(result.parsed.map((item) => item.row));
  const duplicates = result.duplicates || [];
  const items = result.parsed.map((item, i) => {
    const objectives = item.objectiveIds.map((id) => {
      const objective = (DB.data.objectives || []).find((x) => x.id === id);
      return objective ? dbFormatObjectiveCode(objective.code) : '';
    }).filter(Boolean);
    const editableAnswer = item.row.kind === 'SINGLE_CHOICE' || item.row.kind === 'MULTIPLE_CHOICE'
      ? `<div class="db-question-import-option-edit">${(item.row.options || []).map((option, optionIndex) =>
        `<label>${dbLetter(optionIndex)}<input maxlength="1000" data-import-question-option="${i}:${optionIndex}" value="${h(dbQuestionOptionText(option, optionIndex))}"></label>`).join('')}</div>`
      : item.row.kind === 'FILL_IN_BLANK'
        ? `<label class="db-question-import-answer-edit">Đáp án đúng (mỗi dòng một chỗ trống)<textarea rows="3" data-import-question-answer="${i}">${h([].concat(item.row.correct_answer || []).join('\n'))}</textarea></label>`
        : item.row.kind === 'SHORT_ANSWER'
          ? `<label class="db-question-import-answer-edit">Đáp án tham khảo<input data-import-question-answer="${i}" value="${h(String(item.row.correct_answer || ''))}"></label>`
          : item.row.kind === 'TRUE_FALSE'
            ? `<label class="db-question-import-answer-edit">Đáp án đúng<select data-import-question-answer="${i}"><option value="true" ${item.row.correct_answer === true ? 'selected' : ''}>Đúng</option><option value="false" ${item.row.correct_answer === false ? 'selected' : ''}>Sai</option></select></label>`
            : '';
    return `<li><b>Câu ${i + 1} · ${h(DB_QKIND[item.row.kind] || item.row.kind)}</b>
      <label class="db-question-import-content-edit">Nội dung câu hỏi<textarea rows="3" maxlength="4000" data-import-question-content="${i}">${h(item.row.content)}</textarea></label>${editableAnswer}${item.autoAddedBlanks ? `<small class="db-question-import-adjustment">Tự thêm ${item.autoAddedBlanks} ô trống để học sinh nhập đáp án.</small>` : ''}${dbQuestionMediaMarkup(item.row.media)}
      ${allowLocalMedia ? `<details class="db-question-import-media">
        <summary>Thêm tư liệu <span>(không bắt buộc)</span></summary>
        <div class="db-question-import-media-fields">
          <label class="db-question-import-media-links">Liên kết tư liệu
            <textarea rows="2" data-question-media-urls="${i}" placeholder="Dán URL; mỗi dòng một liên kết hoặc phân tách bằng dấu |"></textarea>
            <small>Có thể dán URL công khai của ảnh, âm thanh, video hoặc tài liệu.</small>
          </label>
          <label class="db-question-import-media-type">Loại tư liệu
            <select data-question-media-type="${i}">
              <option value="auto">Tự nhận dạng</option><option value="image">Hình ảnh</option>
              <option value="audio">Âm thanh</option><option value="video">Video</option>
              <option value="document">Tài liệu / liên kết</option>
            </select>
          </label>
          <label class="db-question-media-upload">Chọn tệp từ máy tính
            <input type="file" data-question-media-upload="${i}" multiple accept="image/*,audio/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.rtf,.odt,.ods,.odp">
            <small>Tối đa 8 tư liệu và 50 MB tệp tải lên cho câu hỏi này.</small>
          </label>
        </div>
      </details>` : ''}
      <small class="db-question-import-answer"><span class="db-question-import-answer-row"><b class="db-question-import-answer-label">Đáp án</b><span class="db-question-import-answer-value">${h(dbQuestionImportAnswerText(item.row))}</span></span><span class="db-question-import-objectives${objectives.length ? '' : ' is-unlinked'}"><b>Mục tiêu</b><span>${objectives.length ? h(objectives.join(', ')) : 'Chưa gắn'}</span></span></small>
    </li>`;
  }).join('');
  const diagnostics = [
    ...result.unknownLessons.map((name) => `Tên bài học “${name}” chưa khớp với bài học trong hệ thống. Hãy sửa cột “Bài học” cho khớp; có thể để trống nếu không cần gắn bài học.`),
    ...result.ambiguousLessons.map((name) => `Tên bài học “${name}” khớp với nhiều bài học. Hãy chọn tên xác định đúng một bài học.`),
    ...result.unknownCodes.map((value) => `Mục tiêu “${value}” chưa khớp mã hoặc mô tả mục tiêu trong lớp. Hãy kiểm tra lại giá trị ở cột “Mục tiêu”.`),
    ...result.ambiguousCodes.map((value) => `Mục tiêu “${value}” khớp với nhiều mục tiêu. Hãy dùng mã mục tiêu duy nhất.`),
    ...result.skipped,
  ];
  const duplicateDetails = duplicates.slice(0, 20).map((item) =>
    `Dòng ${item.line}: đã có trong ${item.source}.`);
  return `<div class="db-question-import-stats" role="status">
      <span class="db-question-import-stat"><b>${result.parsed.length}</b><span>câu mới</span></span>
      <span class="db-question-import-stat"><b>${duplicates.length}</b><span>${assignmentMode ? 'câu đã có trong ngân hàng' : 'câu trùng được bỏ qua'}</span></span>
      <span class="db-question-import-stat"><b>${result.skipped.length}</b><span>dòng bỏ qua</span></span>
      ${result.sheetName ? `<span class="db-question-import-sheet">Sheet: <b>${h(result.sheetName)}</b></span>` : ''}
    </div>
    ${result.parsed.length ? dbQuestionQualityMarkup(quality) : `<p class="muted">${assignmentMode
    ? 'Không có câu mới cần thêm vào ngân hàng; câu đã có sẽ được dùng lại cho bài tập.'
    : 'Không có câu hỏi mới để nhập; các câu đã có trong ngân hàng sẽ được bỏ qua.'}</p>`}
    ${items ? `<ol class="db-import-question-preview db-import-question-preview-all">${items}</ol>` : ''}
    ${duplicates.length ? `<section class="db-question-import-warning" role="status">
      <div class="db-question-import-warning-head">${ic('alert', 18)}<b>${assignmentMode ? 'Câu đã có sẽ được dùng lại' : 'Đã bỏ qua câu hỏi trùng'}</b></div>
      <p>Hệ thống so khớp nội dung câu hỏi, không dựa vào tên tệp. ${assignmentMode
    ? 'Câu đã có trong ngân hàng sẽ được dùng lại trong bài tập, không tạo bản sao; câu lặp trong tệp sẽ được bỏ qua.'
    : 'Các câu đã có trong ngân hàng hoặc bị lặp trong tệp sẽ không được nhập lại.'}</p>
      <ul>${duplicateDetails.map((message) => `<li>${h(message)}</li>`).join('')}${duplicates.length > duplicateDetails.length ? `<li>Và ${duplicates.length - duplicateDetails.length} câu trùng khác.</li>` : ''}</ul>
    </section>` : ''}
    ${diagnostics.length ? `<section class="db-question-import-warning" role="alert" aria-labelledby="db-question-import-warning-title">
      <div class="db-question-import-warning-head">${ic('alert', 18)}<b id="db-question-import-warning-title">Cần kiểm tra một số dữ liệu</b></div>
      <p>Các câu hợp lệ vẫn có thể được nhập, nhưng một số bài học hoặc mục tiêu chưa được nhận diện chính xác. Hãy sửa các dòng sau trong tệp rồi tải lên lại để liên kết đầy đủ.</p>
      <ul>${diagnostics.map((message) => `<li>${h(message)}</li>`).join('')}</ul>
    </section>` : ''}`;
}
function dbQuestionCoreHeaders() {
  return ['Chủ đề', 'Bài học', 'Nội dung', 'Dạng', 'Độ khó', 'Bloom', 'Lựa chọn', 'Đáp án', 'Mục tiêu', 'Giải thích đáp án'];
}
function dbQuestionTemplateHeaders() {
  return [...dbQuestionCoreHeaders(), 'Hình ảnh (URL)', 'Âm thanh (URL)', 'Video (URL)', 'Tài liệu / liên kết (URL)', 'Mô tả tư liệu'];
}
function dbQuestionTemplateCriteria() {
  return [
    ['Số lượng câu hỏi', 'Tối thiểu 10 câu', 'Khuyến nghị dùng bộ từ 10 câu trở lên cho một bài luyện tập để đảm bảo bao phủ kiến thức.'],
    ['Độ khó', 'Đủ Dễ, Trung bình, Khó', 'Mỗi mức cần ít nhất 1 câu; phân bố hợp lý theo mục tiêu bài học và trình độ học sinh.'],
    ['Dạng câu hỏi', 'Ít nhất 2 dạng khác nhau', 'Có thể kết hợp: Một lựa chọn, Nhiều lựa chọn, Đúng / Sai, Điền khuyết, Ghép đôi hoặc Trả lời ngắn.'],
    ['Nội dung & Đáp án', 'Câu hỏi rõ ràng, không trùng lặp', 'Ghi chính xác đáp án; bổ sung giải thích chi tiết và mã mục tiêu học tập (LO) để tăng giá trị ôn luyện.'],
  ];
}
function dbQuestionTemplateSampleRows() {
  const lesson = 'Bài 1. Thông tin và xử lý thông tin';
  return [
    [1, lesson, 'Theo bài học, thông tin là gì?', 'Một lựa chọn', 'Dễ', 'Nhớ', 'A. Tất cả những gì mang lại cho chúng ta hiểu biết.\nB. Chỉ là những con số được lưu trong máy tính.\nC. Các thiết bị dùng để lưu trữ dữ liệu.\nD. Những kí hiệu 0 và 1.', 'A', 'LO01', 'Thông tin là tất cả những gì mang lại cho chúng ta hiểu biết. Thông tin gắn với quá trình nhận thức của con người.'],
    [2, lesson, 'Trong tin học, dữ liệu được hiểu là gì?', 'Một lựa chọn', 'Dễ', 'Nhớ', 'A. Ý nghĩa mà con người rút ra sau khi suy nghĩ.\nB. Thông tin đã được đưa vào máy tính để máy tính có thể nhận biết và xử lí.\nC. Chỉ những văn bản được tạo bằng phần mềm Word.\nD. Kết quả cuối cùng do máy tính hiển thị.', 'B', 'LO01', 'Trong tin học, dữ liệu là thông tin (âm thanh, hình ảnh, văn bản, số,...) đã được đưa vào máy tính để máy tính có thể nhận biết và xử lí.'],
    [3, lesson, 'Quá trình xử lí thông tin/dữ liệu bằng máy tính thường gồm những bước nào theo đúng thứ tự?', 'Một lựa chọn', 'Trung bình', 'Thông hiểu', 'A. Xử lí dữ liệu → Tiếp nhận dữ liệu → Đưa ra kết quả.\nB. Đưa ra kết quả → Tiếp nhận dữ liệu → Xử lí dữ liệu.\nC. Tiếp nhận dữ liệu → Xử lí dữ liệu → Đưa ra kết quả.\nD. Tiếp nhận dữ liệu → Đưa ra kết quả → Xử lí dữ liệu.', 'C', 'LO01', 'Quá trình gồm ba bước: Bước 1 tiếp nhận dữ liệu; Bước 2 xử lí dữ liệu; Bước 3 đưa ra kết quả.'],
    [4, lesson, 'Chọn tất cả phát biểu đúng về mối quan hệ giữa thông tin và dữ liệu.', 'Nhiều lựa chọn', 'Trung bình', 'Thông hiểu', 'A. Một thông tin có thể được thể hiện bằng nhiều loại dữ liệu khác nhau.\nB. Một dữ liệu có thể mang nhiều thông tin khác nhau.\nC. Thông tin và dữ liệu luôn hoàn toàn đồng nhất.\nD. Dữ liệu không đầy đủ có thể khiến thông tin sai lệch hoặc không xác định được.', 'A|B|D', 'LO01', 'Thông tin và dữ liệu có tính độc lập tương đối. Một thông tin có thể được thể hiện bằng nhiều loại dữ liệu; một dữ liệu có thể mang nhiều thông tin. Dữ liệu không đầy đủ có thể làm thông tin sai lệch hoặc không xác định được.'],
    [5, lesson, 'Máy tính tự nhận thức được ý nghĩa của thông tin như con người, không cần con người hỗ trợ.', 'Đúng / Sai', 'Dễ', 'Thông hiểu', '', 'Sai', 'LO01', 'Máy tính không tự nhận thức được; máy tính là công cụ hỗ trợ con người trong quá trình nhận thức.'],
    [6, lesson, 'Đổi 3 MB sang KB. Theo quy ước trong bài học, các đơn vị liền kề hơn kém nhau 2^10 lần.', 'Điền khuyết', 'Trung bình', 'Vận dụng', '', '3072 KB', 'LO02', '1 MB = 1024 KB, do đó 3 MB = 3 × 1024 = 3072 KB.'],
    [7, lesson, '___ là ý nghĩa của dữ liệu. Dữ liệu là các yếu tố thể hiện, xác định thông tin. Thông tin và dữ liệu có ___ tương đổi. Cùng một ___ có thể được thể hiện bởi nhiều loại dữ liệu khác nhau. Ngược lại, một dữ liệu có thể ___ nhiều thông tin khác nhau.', 'Điền khuyết', 'Khó', 'Vận dụng', '', 'Thông tin\ntính độc lập\nthông tin\nmang', 'LO02', '2 GB = 2 × 1024 MB = 2 × 1024 × 1024 KB = 2 097 152 KB.'],
    [8, lesson, '2048 byte bằng bao nhiêu kilobyte (KB)?', 'Điền khuyết', 'Trung bình', 'Vận dụng', '', '2 KB', 'LO02', '1 KB = 2^10 byte = 1024 byte. Vì 2048 : 1024 = 2 nên 2048 byte = 2 KB.'],
    [9, lesson, 'Những thiết bị nào dưới đây được nêu trong bài học là thiết bị số? Chọn tất cả đáp án đúng.', 'Nhiều lựa chọn', 'Dễ', 'Nhớ', 'A. Thẻ nhớ.\nB. Bộ thu phát Wi-Fi.\nC. Máy tính xách tay.\nD. Đồng hồ cơ.\nE. Đĩa hát.', 'A|B|C', 'LO03', 'Theo bài học, thẻ nhớ, bộ thu phát Wi-Fi và máy tính xách tay là thiết bị số. Đồng hồ cơ và đĩa hát trong hình minh họa không dùng dữ liệu số.'],
    [10, lesson, 'Thẻ nhớ, bộ thu phát Wi-Fi và máy tính xách tay là các thiết bị số; đồng hồ cơ và đĩa hát trong Hình 1.2 không dùng dữ liệu số.', 'Đúng / Sai', 'Trung bình', 'Thông hiểu', '', 'Đúng', 'LO03', 'Đây là nội dung được nêu trực tiếp ở phần giải thích sau Hoạt động 2.'],
    [11, lesson, 'Đâu là những ưu điểm của thiết bị số được tổng kết trong bài học? Chọn tất cả đáp án đúng.', 'Nhiều lựa chọn', 'Trung bình', 'Thông hiểu', 'A. Xử lí thông tin nhanh, chính xác và có thể làm việc liên tục.\nB. Lưu trữ dữ liệu dung lượng lớn, tìm kiếm nhanh và dễ dàng.\nC. Truyền tin với tốc độ rất lớn.\nD. Luôn loại bỏ hoàn toàn nhu cầu kiểm tra thông tin của con người.\nE. Hỗ trợ tự động hóa nhiều công việc với chi phí thấp và tiện lợi.', 'A|B|C|E', 'LO03', 'Bài học tổng kết các ưu điểm: xử lí nhanh và chính xác, làm việc liên tục; lưu trữ lớn và tìm kiếm dễ dàng; truyền tin tốc độ cao; hỗ trợ tự động hóa công việc. Bài không khẳng định thiết bị số loại bỏ hoàn toàn việc kiểm tra của con người.'],
    [12, lesson, 'Một thiết bị đo ghi được dữ liệu “39°C”. Vì sao chỉ dựa vào dữ liệu này chưa thể xác định chắc chắn thông tin là “trời rất nóng” hay “người bệnh sốt cao”?', 'Trả lời ngắn', 'Khó', 'Phân tích', '', 'Vì cần biết ngữ cảnh và các dữ liệu liên quan. 39°C trong dữ liệu thời tiết có thể mang ý nghĩa trời rất nóng, còn 39°C trong hồ sơ bệnh án có thể mang ý nghĩa người bệnh sốt cao.', 'LO01', 'Bài học dùng ví dụ 39°C để cho thấy cùng một dữ liệu có thể mang thông tin khác nhau tùy bộ dữ liệu và ngữ cảnh. Nếu dữ liệu không đầy đủ thì thông tin có thể sai lệch hoặc không xác định được.'],
    [13, lesson, 'Một trường có 2000 cuốn sách. Mỗi cuốn khi số hóa gồm văn bản và hình ảnh cần khoảng 50 MB. Ước tính dung lượng cần để lưu trữ toàn bộ sách và cho biết thẻ nhớ 256 GB có đủ không. Sử dụng 1 GB = 1024 MB.', 'Trả lời ngắn', 'Khó', 'Vận dụng', '', '2000 × 50 MB = 100 000 MB. 100 000 : 1024 ≈ 97,66 GB. Thẻ nhớ 256 GB đủ để lưu trữ.', 'LO02', 'Tổng dung lượng là 100 000 MB, tương đương khoảng 97,66 GB theo quy ước 1 GB = 1024 MB. Vì 97,66 GB nhỏ hơn 256 GB nên thẻ nhớ đủ dung lượng.'],
    [14, lesson, 'Hình 1.3 cho biết kích thước bốn ảnh lần lượt là 10 144 KB, 9 888 KB, 10 016 KB và 9 440 KB. Giả sử các ảnh có kích thước trung bình như bốn ảnh này và thẻ nhớ có dung lượng 16 GB (1 GB = 1024 MB; 1 MB = 1024 KB). Thẻ nhớ chứa được tối đa khoảng bao nhiêu ảnh?', 'Trả lời ngắn', 'Khó', 'Vận dụng', '', 'Kích thước trung bình = (10 144 + 9 888 + 10 016 + 9 440) : 4 = 9 872 KB. Dung lượng 16 GB = 16 × 1024 × 1024 = 16 777 216 KB. Số ảnh tối đa = 16 777 216 : 9 872 ≈ 1699 ảnh.', 'LO02', 'Trung bình mỗi ảnh có kích thước 9872 KB. Thẻ nhớ 16 GB tương đương 16 777 216 KB. Lấy tổng dung lượng chia cho kích thước trung bình mỗi ảnh được khoảng 1699,47; lấy phần nguyên nên lưu được tối đa khoảng 1699 ảnh.'],
    [15, lesson, 'Hãy nêu một ví dụ cho thấy cùng một thông tin có thể được thể hiện bằng nhiều loại dữ liệu khác nhau.', 'Trả lời ngắn', 'Trung bình', 'Vận dụng', '', 'Ví dụ: thông tin về một tiết học có thể được thể hiện bằng bài ghi trong vở, tệp văn bản do giáo viên soạn hoặc video ghi lại tiết giảng.', 'LO01', 'Bài học nêu ví dụ một bài giảng môn Tin học có thể được thể hiện bằng bài ghi trong vở, tệp Word hoặc video. Đây là các dạng dữ liệu khác nhau cùng thể hiện thông tin về bài giảng.'],
    [16, lesson, 'Hãy ghép mỗi đặc điểm, ưu việt của thiết bị số ở cột bên trái với biểu hiện tương ứng trong lưu trữ, xử lý và truyền thông tin ở cột bên phải.', 'Ghép đôi', 'Trung bình', 'Thông hiểu', 'Xử lí thông tin => Nhanh chóng, chính xác và có khả năng làm việc liên tục\nLưu trữ dữ liệu => Dung lượng lớn, gọn nhẹ, tìm kiếm nhanh và dễ dàng\nTruyền thông tin => Tốc độ rất lớn, kết nối và chia sẻ thuận tiện trên phạm vi rộng\nTự động hóa công việc => Thực hiện nhiều tác vụ lặp lại với chi phí thấp và hiệu quả cao', '', 'LO03', 'Thiết bị số có các ưu việt nổi bật: xử lí thông tin nhanh, chính xác và liên tục; lưu trữ dữ liệu dung lượng lớn, tìm kiếm dễ dàng; truyền thông tin với tốc độ rất lớn; đồng thời hỗ trợ tự động hóa nhiều công việc với chi phí thấp và tiện lợi.'],
  ];
}
function dbDownloadQuestionTemplate() {
  DBTF.exportExcel('Mau_tieu_chi_va_cau_hoi_EducMind.xlsx', [
    {
      name: 'Tiêu chí chất lượng',
      title: 'MẪU TIÊU CHÍ CHẤT LƯỢNG VÀ BỘ CÂU HỎI EDUCMIND',
      subtitle: 'Nhập câu hỏi và kiểm tra mức độ phong phú trước khi giao bài',
      preamble: [{ text: 'I. BẢNG TIÊU CHÍ ĐÁNH GIÁ CHẤT LƯỢNG BỘ CÂU HỎI', style: { b: true, color: '1F3864' } }],
      headers: ['STT', 'Tiêu chí', 'Yêu cầu tối thiểu', 'Hướng dẫn chi tiết'],
      rows: dbQuestionTemplateCriteria().map((row, index) => [index + 1, ...row]),
      widths: [8, 24, 30, 82],
      notes: ['Lưu ý: Các tiêu chí trên được dùng để cảnh báo và kiểm soát chất lượng bộ câu hỏi; giáo viên vẫn có thể tiếp tục sử dụng khi bộ câu hỏi chưa đạt đầy đủ các ngưỡng khuyến nghị.'],
    },
    {
      name: 'Câu hỏi',
      title: 'BIỂU MẪU NHẬP LIỆU CÂU HỎI ĐÁNH GIÁ',
      subtitle: 'Nhập câu hỏi và kiểm tra mức độ phong phú trước khi giao bài (có câu hỏi mẫu để tham khảo và chỉnh sửa)',
      preambleBeforeSpacer: true,
      preamble: [
        { text: '' },
        '• Dạng câu hỏi hợp lệ: Một lựa chọn  |  Nhiều lựa chọn  |  Đúng / Sai  |  Điền khuyết  |  Ghép đôi  |  Trả lời ngắn.',
        '• Mức độ khó: Dễ  |  Trung bình  |  Khó. Với câu trắc nghiệm, đáp án ghi ký tự A, B, C... (nhiều đáp án cách nhau bởi dấu |, VD: A|B|D); ghép đôi ghi mỗi dòng “Vế trái => Vế phải”. Với câu Điền khuyết: dùng dấu ____ cho mỗi chỗ trống trong cột “Nội dung câu hỏi”; ghi đáp án đúng theo đúng thứ tự chỗ trống, ngăn cách bằng xuống dòng hoặc dấu |.',
        '• Tư liệu đính kèm (nếu có): URL tư liệu phải ở chế độ công khai để học sinh có thể truy cập trực tiếp.',
      ],
      headers: ['STT', 'Bài học', 'Nội dung câu hỏi', 'Dạng câu hỏi', 'Độ khó', 'Mức độ Bloom', 'Các lựa chọn (nếu có)', 'Đáp án', 'Mục tiêu (LO)', 'Giải thích đáp án'],
      rows: dbQuestionTemplateSampleRows(),
      widths: [8, 34, 58, 20, 16, 18, 48, 34, 18, 60],
    },
  ]);
}
function dbDownloadQuestionTemplateWord() {
  const headers = ['STT', 'Bài học', 'Nội dung câu hỏi', 'Dạng câu hỏi', 'Độ khó', 'Mức độ Bloom', 'Các lựa chọn (nếu có)', 'Đáp án', 'Mục tiêu (LO)', 'Giải thích đáp án'];
  const rows = dbQuestionTemplateSampleRows().map((row) => row.map((value, index) => (
    index === 6 || index === 7 ? String(value).replace(/\r?\n/g, ' | ') : value
  )));
  DBTF.exportWord('Mau_cau_hoi_EducMind.docx', 'MẪU NHẬP CÂU HỎI', [{
    heading: 'Câu hỏi mẫu (có thể chỉnh sửa)',
    landscape: true,
    table: { headers, rows, widths: [6, 16, 30, 12, 9, 10, 30, 22, 10, 30], dash: false },
    bullets: [
      'Mỗi dòng là một câu hỏi. Giữ nguyên tên cột để hệ thống nhận diện.',
      'Với câu trắc nghiệm, đáp án ghi ký tự A, B, C...; nhiều đáp án cách nhau bằng dấu | (ví dụ A|B|D).',
      'Trong cột lựa chọn, các lựa chọn hoặc cặp ghép cách nhau bằng dấu |; cặp ghép ghi theo dạng “Vế trái => Vế phải”.',
      'Với câu Điền khuyết, dùng dấu ____ cho mỗi chỗ trống trong nội dung; đáp án theo đúng thứ tự chỗ trống, cách nhau bằng dấu |.',
      'Mục tiêu có thể dùng mã hoặc mô tả khớp với hệ thống; câu hỏi vẫn nhập được nếu mục tiêu chưa tự nhận diện.',
    ],
  }, {
    heading: 'Tiêu chí chất lượng bộ câu hỏi',
    table: { headers: ['Tiêu chí', 'Yêu cầu', 'Hướng dẫn'], rows: dbQuestionTemplateCriteria(), widths: [22, 28, 50] },
    note: 'Các tiêu chí dùng để cảnh báo, không ngăn giáo viên nhập hoặc giao bộ câu hỏi.',
  }]);
}
DB_ACT.deleteQuestion = (el) => {
  const q = DB.data.questions.find((x) => x.id === el.dataset.id);
  dbConfirm('Xóa vĩnh viễn câu hỏi?', 'Câu hỏi sẽ bị xóa khỏi ngân hàng và các bài tập đang sử dụng. Câu trả lời, điểm và nhận xét của học sinh đã làm bài vẫn được giữ. Thao tác này không thể hoàn tác.', 'Xóa câu hỏi vĩnh viễn', async () => {
    await dbRemoveSharedResourceFiles(DB.classId, q.media || []);
    const deleted = await dbCall(EducMindDB.deleteQuestion(q.id));
    if (!deleted.length) throw new Error('Không tìm thấy câu hỏi cần xóa.');
    await dbQuestionRemoveMediaFiles([q]);
    toast('Đã xóa vĩnh viễn câu hỏi; kết quả làm bài trước đây được giữ lại.');
  }, true);
};
DB_ACT.deleteAllQuestions = () => {
  const questions = DB.data.questions || [];
  if (!questions.length) {
    toast('Ngân hàng chưa có câu hỏi để xóa.');
    return;
  }
  dbConfirm(
    `Xóa tất cả ${questions.length} câu hỏi?`,
    'Tất cả câu hỏi trong ngân hàng của lớp đang chọn sẽ bị xóa vĩnh viễn khỏi ngân hàng và các bài tập đang sử dụng. Câu trả lời, điểm và nhận xét của học sinh đã làm bài vẫn được giữ. Thao tác này không thể hoàn tác.',
    'Xóa vĩnh viễn tất cả câu hỏi',
    async () => {
      await dbRemoveSharedResourceFiles(DB.classId, questions.flatMap((question) => question.media || []));
      const deleted = await dbCall(EducMindDB.deleteQuestions(DB.course.id));
      await dbQuestionRemoveMediaFiles(questions);
      toast(`Đã xóa vĩnh viễn ${deleted.length} câu hỏi; kết quả làm bài trước đây được giữ lại.`);
    },
    true,
  );
};

/* ----- Xuất / nhập ngân hàng câu hỏi bằng Excel, CSV hoặc Word ----- */
DB_ACT.exportQuestions = () => {
  const d = DB.data, byObj = dbById(d.objectives), byLesson = dbById(d.lessons), byTopic = dbById(d.topics), linksBy = dbGroup(d.qlinks, 'question_id');
  const rows = d.questions.map((q) => {
    const objs = (linksBy[q.id] || []).map((x) => byObj[x.objective_id]).filter(Boolean);
    const lessons = [...new Set(objs.map((o) => (byLesson[o.lesson_id] || {}).title).filter(Boolean))].join(' | ');
    const topics = [...new Set(objs.map((o) => byTopic[(byLesson[o.lesson_id] || {}).topic_id]?.title).filter(Boolean))].join(' | ');
    const codes = objs.map((o) => dbFormatObjectiveCode(o.code)).filter(Boolean).join(', ');
    const matching = dbQuestionMatchingOptions(q.options);
    const options = q.kind === 'MATCHING'
      ? matching.left.map((left, i) => `${left} => ${matching.right[i] || ''}`).join('\n')
      : (Array.isArray(q.options) ? q.options : []).join('\n');
    const answer = dbQuestionExportAnswerText(q);
    const media = Array.isArray(q.media) ? q.media : [];
    const mediaUrl = (item) => item.display_url || item.url || '';
    const mediaUrls = (type) => media.filter((item) => dbQuestionMediaTypeFromUrl(mediaUrl(item), item.file_name) === type)
      .map(mediaUrl).filter(Boolean).join('\n');
    return [topics, lessons, q.content, DB_QKIND[q.kind] || q.kind, DB_QDIFF[q.difficulty] || q.difficulty, DB_QBLOOM[q.bloom_level] || q.bloom_level || '',
      options, answer, codes, q.explain || '', mediaUrls('image'), mediaUrls('audio'), mediaUrls('video'),
      mediaUrls('document'), ''];
  });
  DBTF.exportExcel(dbExportName('ngan-hang-cau-hoi', 'xlsx'), [{ name: 'Câu hỏi', headers: dbQuestionTemplateHeaders(), rows }]);
  toast('Đã xuất ngân hàng câu hỏi ra tệp Excel.');
};
/* Đọc tệp Excel/CSV/Word và hỏi xác nhận trước khi nhập vào ngân hàng hoặc gắn vào bài tập. */
DB_ACT.importQuestionFileChange = (input) => DB_ACT.importQuestionFile(input.closest('form'));
DB_ACT.importQuestionFile = (form) => dbRun(form, async () => {
  const input = form.querySelector('input[type="file"]');
  const file = input.files && input.files[0], { parsed, skipped, duplicates, unknownCodes, ambiguousCodes, unknownLessons, ambiguousLessons } = await dbReadQuestionImport(file);
  const assignmentId = form.dataset.assignmentId;
  const importNote = `${assignmentId ? 'Câu hợp lệ sẽ vào ngân hàng và bài tập.' : 'Câu hợp lệ sẽ vào ngân hàng.'} Có thể thêm URL hoặc chọn tệp tư liệu riêng cho từng câu, bất kể dạng câu hỏi.`;
  let created = null;
  let importedMedia = null;
  const uploadedMediaKeys = new Set();
  dbOpenDialog({
    title: 'Nhập câu hỏi từ tệp',
    body: `<div class="db-question-import-meta"><strong class="db-question-import-file">${h(file.name)}</strong>${dbInfo(importNote, 'Thông tin về tệp nhập')}</div>${dbQuestionImportPreviewHtml({ parsed, skipped, unknownCodes, ambiguousCodes, unknownLessons, ambiguousLessons }, true)}`,
    okLabel: parsed.length ? (assignmentId ? 'Nhập và thêm ' : 'Nhập ') + parsed.length + ' câu hỏi' : 'Đóng',
    preservePage: true,
    onOk: async (_values, dialogForm) => {
      if (!parsed.length) return;
      const importItems = dbQuestionImportPreviewItems(dialogForm, parsed);
      if (!created) {
        importedMedia = importItems.map((item) => item.row.media);
        created = await dbCall(EducMindDB.createQuestions(importItems.map((item) => ({
        ...item.row,
        source_type: 'IMPORTED',
        source_file_name: file.name,
        imported_at: new Date().toISOString(),
        }))));
      }
      if (created.length !== parsed.length) throw new Error('Máy chủ không trả đủ mã câu hỏi đã nhập; hãy tải lại trang để kiểm tra trước khi nhập lại.');
      for (let i = 0; i < parsed.length; i++) {
        const files = importItems[i].files;
        if (!files.length) continue;
        const uploadKey = `${i}:${files.map((item) => `${item.name}|${item.size}|${item.lastModified}`).join(';')}`;
        if (uploadedMediaKeys.has(uploadKey)) continue;
        importedMedia[i] = await dbQuestionUploadMediaFiles(created[i].id, files, importedMedia[i]);
        uploadedMediaKeys.add(uploadKey);
      }
      const objectiveLinks = parsed.flatMap((item, i) => item.objectiveIds.map((objective_id) => ({ question_id: created[i].id, objective_id })));
      if (objectiveLinks.length) await dbCall(EducMindDB.addQuestionObjectives(objectiveLinks));
      if (assignmentId) {
        if (!created.length) throw new Error('Đã nhập nhưng máy chủ không trả về danh sách câu hỏi để gắn vào bài tập.');
        const links = await dbCall(EducMindDB.listAssignmentQuestions([assignmentId]));
        let order = links.reduce((max, link) => Math.max(max, Number(link.display_order) || 0), 0);
        await dbCall(EducMindDB.addAssignmentQuestions(created.map((q) => ({
          assignment_id: assignmentId,
          question_id: q.id,
          display_order: ++order,
        }))));
        toast(`Đã nhập và thêm ${created.length} câu hỏi vào bài tập${duplicates.length ? `; bỏ qua ${duplicates.length} câu trùng` : ''}.`);
        await dbGo('assignments', { id: assignmentId });
      } else {
        toast(`Đã nhập ${parsed.length} câu hỏi vào ngân hàng${duplicates.length ? `; bỏ qua ${duplicates.length} câu trùng` : ''}.`);
        await dbGo('questions', {});
      }
    },
  });
  return false;
});
