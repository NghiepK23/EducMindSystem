import {normalize} from './common.mjs';

export function resourceMentionAtCursor(value,cursor) {
  const before=String(value).slice(0,cursor);
  const match=/(?:^|[\s([{])@([^\s@]*)$/u.exec(before);
  if(!match)return null;
  return {start:before.length-match[1].length-1,end:cursor,query:match[1]};
}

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

export function filterResourceSuggestions(resources,query) {
  const term=normalize(query);
  return (resources||[]).filter(resource =>
    normalize(`${resource.file_name} ${resource.lesson_title||''} ${resource.topic_title||''}`).includes(term));
}
