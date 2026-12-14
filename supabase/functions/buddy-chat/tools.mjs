import {allowedIntents,lookup} from '../../../js/buddy/common.mjs';

const readOnlyKeys = new Set([
  'work','result','trend','mastery','gaps','practice','unlock',
  'overview','support','learner','submission_rate','waiting','review',
  'study_plan','explain','navigate','query',
]);

export function createReadToolRegistry(handlers,disabledKeys = []) {
  const registry = Object.create(null);
  for (const [key,execute] of Object.entries(handlers)) {
    if (!readOnlyKeys.has(key) || typeof execute !== 'function')
      throw new TypeError(`Invalid Buddy read tool: ${key}`);
    registry[key] = Object.freeze({
      key,version:1,risk:'read',requiresConfirmation:false,
      enabled:!disabledKeys.includes(key),execute,
    });
  }
  for (const key of disabledKeys) {
    if (!Object.hasOwn(registry,key)) throw new TypeError(`Unknown disabled Buddy tool: ${key}`);
  }
  return Object.freeze(registry);
}

export function resolveReadTool(registry,key,actor) {
  const tool = registry[key];
  if (!tool) return null;
  const allowed = actor.admin
    ? key === 'query'
    : (!lookup.includes(key) || allowedIntents(actor).includes(key)) &&
      (key !== 'study_plan' || !actor.teacher);
  if (!allowed) return null;
  return tool.enabled ? tool : Object.freeze({key,enabled:false});
}
