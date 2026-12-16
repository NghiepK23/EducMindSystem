import {only,uuid} from './common.mjs?v=buddy-resource-1';

// Chuẩn hóa và kiểm tra dữ liệu lịch sử Buddy trước khi lưu hoặc hiển thị trên giao diện.
const turnFields = ['question','answer','advice','explanation','source'];
const rowFields = ['id','title','turns','context_key','created_at','updated_at','expires_at'];

// Tạo tiêu đề ngắn bằng 64 ký tự Unicode; phần dư được thay bằng dấu ba chấm.
export function titleFromQuestion(question) {
  const text = String(question || '').normalize('NFC').replace(/\s+/g,' ').trim();
  const chars = Array.from(text);
  return chars.length > 64 ? chars.slice(0,63).join('').trimEnd() + '…' : text;
}

// Gom một lượt hội thoại thành cấu trúc dữ liệu duy nhất để lưu lịch sử.
export function historyTurn({question,answer,advice = null,explanation = null,source = null}) {
  return {question,answer,advice,explanation,source};
}

// Tạo khóa ngữ cảnh ổn định để phân biệt lịch sử theo người dùng, vai trò và lớp/môn.
export function historyContextKey(scope) {
  const context = scope.context || {};
  const role = scope.admin ? 'admin' : scope.teacher ? 'teacher' : scope.student ? 'student' : 'unknown';
  return JSON.stringify([scope.user || '',role,context.classId || '',context.courseId || '',context.studentId || '']);
}

// Kiểm tra sâu từng lượt hội thoại trước khi lịch sử được đưa vào widget.
function validTurn(turn) {
  return only(turn,turnFields) && typeof turn.question === 'string' && turn.question.length > 0
    && typeof turn.answer === 'string' && turn.answer.length > 0
    && (turn.advice === null || typeof turn.advice === 'string')
    && (turn.explanation === null || typeof turn.explanation === 'string')
    && (turn.source === null || typeof turn.source === 'string');
}

// Chỉ giữ các bản ghi lịch sử đúng hợp đồng và sao chép turn để tránh chia sẻ tham chiếu.
export function normalizeHistoryRows(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.filter(row => only(row,rowFields) && uuid(row.id)
    && typeof row.title === 'string' && row.title.length > 0 && row.title.length <= 160
    && Array.isArray(row.turns) && row.turns.length > 0 && row.turns.every(validTurn)
    && typeof row.context_key === 'string' && row.context_key.length <= 500
    && ['created_at','updated_at','expires_at'].every(key => typeof row[key] === 'string' && Number.isFinite(Date.parse(row[key]))))
    .map(row => ({...row,turns:row.turns.map(turn => ({...turn}))}));
}
