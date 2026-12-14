import {objectFields, only, pageAllowed, uuid, validAction, lookup, intents, allowedIntents, validRef} from '../../../js/buddy/common.mjs';

export class BuddyError extends Error {
  constructor(status, code) { super(code); this.status = status; }
}
export function requireAccess(condition) {
  if (!condition) throw new BuddyError(403, 'ACCESS_DENIED');
}
export function check(condition) {
  if (!condition) throw new BuddyError(400, 'INVALID_INPUT');
}
export {lookup, intents, allowedIntents};
export const maxBytes = 16384;
const validIds = value => objectFields.every(field => !(field in value) || uuid(value[field]));

export function parseInput(input, role, verify = false) {
  const teacher = typeof role === 'object' ? role.teacher === true : role;
  const admin = typeof role === 'object' && role.admin === true;
  const resources = verify === 'resources';
  const verifying = verify === true || verify === 'verify';
  check(only(input, ['version','requestId','context',
    ...(resources ? [] : verifying ? ['target'] : ['message','refs','resourceId','aiFallback','forceAI','previous'])]));
  const {version, requestId, context, refs = []} = input;
  check(version === 1 && uuid(requestId));
  check(only(context, ['classId','courseId','timeZone','page', ...objectFields]));
  if (admin) {
    check(!('classId' in context) && !('courseId' in context) && !objectFields.some(field => field in context));
  } else check(uuid(context.classId) && uuid(context.courseId) && validIds(context));
  check(typeof context.page === 'string' && (pageAllowed(context.page, teacher, admin) || context.page === 'settings' || (teacher && context.page === 'questions')));
  check(typeof context.timeZone === 'string' && context.timeZone.length < 80 && /^[A-Za-z_+\/0-9-]+$/.test(context.timeZone));
  try { new Intl.DateTimeFormat('vi', {timeZone:context.timeZone}); } catch { check(false); }
  requireAccess(teacher || admin || !context.studentId);
  if (resources) {
    check(!admin && uuid(context.classId) && uuid(context.courseId));
    return {...input,refs:[]};
  }
  if (verifying) {
    check(validAction(input.target, role));
    return {...input, refs:[]};
  }
  check(typeof input.message === 'string');
  const message = input.message.normalize('NFC').trim();
  check(message.length > 0 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(message));
  if ([...message].length > 1500) throw new BuddyError(413, 'INPUT_TOO_LONG');
  if ('resourceId' in input) {
    check(uuid(input.resourceId));
    requireAccess(!admin);
  }
  if ('aiFallback' in input) check(typeof input.aiFallback === 'boolean');
  if ('forceAI' in input) check(typeof input.forceAI === 'boolean' && input.forceAI === true && input.aiFallback === true);
  requireAccess(!(input.aiFallback || input.forceAI) || !!input.resourceId);
  if ('previous' in input) {
    check(only(input.previous,['question','answer'])
      && typeof input.previous.question === 'string' && [...input.previous.question].length <= 1500
      && typeof input.previous.answer === 'string' && [...input.previous.answer].length <= 1600);
    requireAccess(!!input.resourceId);
  }
  check(Array.isArray(refs) && refs.length <= 4);
  requireAccess(!admin || refs.length === 0);
  for (const r of refs) {
    check(validRef(r));
    requireAccess(teacher || admin || !r.studentId);
    requireAccess(lookup.includes(r.intent) ? allowedIntents(role).includes(r.intent) : !teacher || r.intent !== 'study_plan');
  }
  return {version, requestId, message, context, refs,
    ...(input.resourceId ? {resourceId:input.resourceId} : {}),
    ...(input.aiFallback ? {aiFallback:true} : {}),
    ...(input.forceAI ? {forceAI:true} : {}),
    ...(input.previous ? {previous:{...input.previous}} : {})};
}

// Cửa sổ trượt trong một tiến trình. Khi chạy nhiều máy, cần bộ đếm dùng chung.
export function createLimiter(now = Date.now) {
  const buckets = new Map();
  return (key, maximum) => {
    const time = now();
    if (buckets.size >= 2048) {
      for (const [k, values] of buckets) if (values.at(-1) <= time - 60000) buckets.delete(k);
      if (!buckets.has(key) && buckets.size >= 2048) return false;
    }
    const active = (buckets.get(key) || []).filter(t => t > time - 60000);
    if (active.length >= maximum) return false;
    active.push(time);
    buckets.set(key, active);
    return true;
  };
}
