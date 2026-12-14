import {layout} from './layout.mjs?v=buddy-resource-gemini-1';
import {localReply, normalize, validAction} from './common.mjs?v=admin-guide-action-1';
import {filterResourceSuggestions,removeResourceMention,resourceMentionAtCursor} from './resource-picker.mjs?v=buddy-resource-chip-1';
import {artFor, artURL, createStage, moodFor} from './mood.mjs';
import {historyContextKey,historyTurn,normalizeHistoryRows,titleFromQuestion} from './history.mjs?v=buddy-resource-1';
import {actionName, button, el, greetingCopy, icon, messages as errors, nextQuestions, parseResourceAnswer, personalizeTeacherText, prompts, sourceLine, tool, validate} from './view.mjs?v=honorific-greeting-2';

// Một widget cho hai adapter. Đồng bộ lịch sử chỉ qua các RPC được bridge cấp.
export function mountBuddy(host,bridge,{installPicker,expanded = false} = {}) {
  const lifetime = new AbortController(), signal = lifetime.signal;
  const shadow = host.shadowRoot || host.attachShadow({mode:'open'});
  const css = el('link');
  css.rel = 'stylesheet';
  css.href = new URL('../../css/18-buddy.css?v=buddy-resource-gemini-2',import.meta.url).href;
  shadow.innerHTML = layout; // Chỉ HTML tĩnh cục bộ.
  shadow.prepend(css);
  const $ = selector => shadow.querySelector(selector);
  const root = $('.experience'), panel = $('#buddy'), launcher = $('#launcher');
  const resizeHandle = $('#resize-handle');
  const question = $('#question'), send = $('#send-button'), log = $('#messages'), follow = $('#followups');
  const resourcePicker = $('#resource-picker'), resourceSelection = $('#resource-selection');
  const aiFallbackToggle = $('#ai-fallback-toggle'), aiFallbackImage = $('#ai-fallback-image');
  const aiFallbackRow = $('#ai-fallback-row'), aiFallbackDescription = $('#ai-fallback-description');
  const aiFallbackOff = new URL('../../assets/pictures/OFF.jpg',import.meta.url).href;
  const aiFallbackOn = new URL('../../assets/pictures/ON.jpg',import.meta.url).href;
  aiFallbackImage.src = aiFallbackOff;
  const wide = matchMedia('(min-width:901px) and (min-height:531px)');
  const celebrated = new Set();
  let scope, owner, screen, pending, retryTimer, blockedUntil = 0;
  let selectedResource = null, resourceItems = [], resourceCacheKey = '', resourceListState = 'idle';
  let aiFallbackEnabled = false, lastResourceQuestion = null;
  let resourceListError = '', resourcePickerController = null, resourcePickerIndex = -1, mentionRange = null;
  let refs = [], epoch = 0, open = expanded, docked = !expanded;
  let conversation = null, historyItems = [], historyOwner = null, historyOpen = false, historyReadOnly = false, historyStatusText = '';
  let historyWrite = Promise.resolve();
  root.style.visibility = 'hidden';
  css.addEventListener('load',() => {root.style.visibility = ''; if (scope) display();});
  css.addEventListener('error',() => {if (!signal.aborted) hide();});
  shadow.addEventListener('error',event => {
    if (event.target instanceof HTMLImageElement) event.target.hidden = true;
  },true);
  $('#launcher img').src = artURL('welcome');
  const stage = createStage($,signal,installPicker);

  resizeHandle.addEventListener('pointerdown',event => {
    if (event.button !== 0) return;
    event.preventDefault();
    const rect = panel.getBoundingClientRect();
    const style = getComputedStyle(panel);
    const start = {
      x:event.clientX,
      y:event.clientY,
      width:rect.width,
      height:rect.height,
      minWidth:parseFloat(style.minWidth) || 360,
      minHeight:parseFloat(style.minHeight) || 420,
      maxWidth:parseFloat(style.maxWidth) || window.innerWidth - 44,
      maxHeight:parseFloat(style.maxHeight) || window.innerHeight - 42,
    };
    resizeHandle.classList.add('resizing');
    const move = moveEvent => {
      moveEvent.preventDefault();
      const width = Math.min(start.maxWidth,Math.max(start.minWidth,start.width + moveEvent.clientX - start.x));
      const height = Math.min(start.maxHeight,Math.max(start.minHeight,start.height + moveEvent.clientY - start.y));
      panel.style.width = `${width}px`;
      panel.style.height = `${height}px`;
    };
    const end = endEvent => {
      resizeHandle.classList.remove('resizing');
      window.removeEventListener('pointermove',move);
      window.removeEventListener('pointerup',end);
      window.removeEventListener('pointercancel',end);
    };
    window.addEventListener('pointermove',move,{passive:false});
    window.addEventListener('pointerup',end);
    window.addEventListener('pointercancel',end);
  });

  function controls() {
    const count = [...question.value.normalize('NFC').trim()].length;
    mentionRange = resourceMentionAtCursor(question.value,question.selectionStart ?? question.value.length);
    $('#counter').textContent = `${count.toLocaleString('vi-VN')}/1.500`;
    $('#counter').classList.toggle('over',count > 1500);
    question.disabled = historyReadOnly;
    question.title = historyReadOnly ? 'Mở đúng lớp và môn của hội thoại để tiếp tục.' : '';
    question.placeholder = historyReadOnly ? 'Mở đúng lớp và môn để tiếp tục hội thoại này…' : 'Nhắn tin cho Buddy…';
    question.setAttribute('aria-invalid',String(count > 1500));
    question.readOnly = !!pending;
    question.style.height = 'auto';
    question.style.height = `${question.scrollHeight}px`;
    const requestText = question.value.trim();
    send.disabled = historyReadOnly || (!pending && (!count || count > 1500
      || mentionRange || (selectedResource && !requestText)));
    renderResourceSelection();
    updateAiFallbackToggle();
    updateResourcePicker();
    tool(send,pending ? 'stop' : 'send',pending ? 'Dừng' : 'Gửi');
    for (const b of log.querySelectorAll('button')) b.disabled = !!pending || b.hasAttribute('data-stale');
    if ($('.retry')) $('.retry').disabled = !navigator.onLine || Date.now() < blockedUntil;
  }
  function updateAiFallbackToggle() {
    const retryContext = !question.value.trim() && !!lastResourceQuestion?.resource;
    aiFallbackRow.hidden = !selectedResource && !retryContext;
    const headers = log.querySelectorAll('.answer-header');
    const header = headers[headers.length - 1];
    if (header) header.append(aiFallbackRow);
    else $('#composer').insertBefore(aiFallbackRow,$('.form-meta'));
    aiFallbackToggle.disabled = !!pending;
    aiFallbackToggle.setAttribute('aria-checked',String(aiFallbackEnabled));
    aiFallbackToggle.setAttribute('aria-label',aiFallbackEnabled ? 'Tắt Gemini hỗ trợ' : 'Bật Gemini hỗ trợ');
    aiFallbackImage.src = aiFallbackEnabled ? aiFallbackOn : aiFallbackOff;
    aiFallbackDescription.textContent = retryContext && !selectedResource
      ? 'Chỉ gửi trích đoạn tài liệu.'
      : 'Chỉ gửi trích đoạn tệp đã chọn.';
  }
  function renderResourceSelection() {
    resourceSelection.hidden = !selectedResource;
    $('#resource-selection-name').textContent = selectedResource
      ? `Đang hỏi theo: ${selectedResource.file_name}` : '';
  }
  function closeResourcePicker() {
    resourcePicker.hidden = true;
    resourcePickerIndex = -1;
    question.setAttribute('aria-expanded','false');
    question.removeAttribute('aria-activedescendant');
  }
  function resetResourceSuggestions() {
    resourcePickerController?.abort();
    resourcePickerController = null;
    resourceItems = [];
    resourceCacheKey = '';
    resourceListState = 'idle';
    resourceListError = '';
    closeResourcePicker();
  }
  function resourceScopeKey() {
    return scope?.context
      ? JSON.stringify([scope.user,scope.context.classId,scope.context.courseId])
      : '';
  }
  function renderResourcePicker() {
    resourcePicker.replaceChildren();
    const empty = message => {
      const item = el('div','resource-picker-empty',message);
      item.setAttribute('role','status');
      resourcePicker.append(item);
    };
    if (resourceListState === 'loading') {
      empty('Đang tải tài liệu đã được Buddy lập chỉ mục…');
      return;
    }
    if (resourceListState === 'error') {
      const wrapper = el('div','resource-picker-empty resource-picker-error');
      const message = el('span','',resourceListError || 'Không tải được danh sách tài liệu.');
      message.setAttribute('role','status');
      wrapper.append(message);
      const retry = button('Thử lại','resource-picker-retry',() => {
        resourceCacheKey = '';
        resourceListState = 'idle';
        updateResourcePicker();
      });
      retry.setAttribute('aria-label','Tải lại danh sách tài liệu');
      wrapper.append(retry);
      resourcePicker.append(wrapper);
      return;
    }
    const matches = filterResourceSuggestions(resourceItems,mentionRange?.query || '');
    if (!matches.length) {
      empty(resourceItems.length
        ? 'Không tìm thấy tài liệu khớp tên. Hãy thử từ khóa khác.'
        : 'Chưa có tài liệu được Buddy lập chỉ mục trong lớp đang chọn.');
      return;
    }
    const visible = matches.slice(0,30);
    visible.forEach((resource,index) => {
      const option = button('','resource-option',() => selectResource(resource));
      option.type = 'button';
      option.id = `resource-option-${index}`;
      option.setAttribute('role','option');
      option.setAttribute('aria-selected',String(index === resourcePickerIndex));
      option.append(icon('book'));
      const copy = el('span','resource-option-copy');
      copy.append(el('span','resource-option-name',resource.file_name));
      copy.append(el('span','resource-option-meta',
        `${resource.topic_title} · ${resource.lesson_title} · ${resource.chunk_count} phần`));
      option.append(copy);
      resourcePicker.append(option);
    });
    if (matches.length > visible.length) {
      empty(`Có ${matches.length} kết quả. Nhập thêm tên tệp để thu hẹp danh sách.`);
    }
    if (resourcePickerIndex >= 0 && resourcePickerIndex < visible.length)
      question.setAttribute('aria-activedescendant',`resource-option-${resourcePickerIndex}`);
  }
  async function loadResourceSuggestions(key) {
    if (!scope?.context || resourceCacheKey === key && resourceListState !== 'idle') return;
    resourcePickerController?.abort();
    const controller = new AbortController();
    resourcePickerController = controller;
    resourceCacheKey = key;
    resourceListState = 'loading';
    resourceListError = '';
    renderResourcePicker();
    try {
      const requestId = crypto.randomUUID();
      const result = await bridge.call('resources',{
        version:1,requestId,context:{...scope.context},
      },controller.signal);
      if (controller.signal.aborted || resourceCacheKey !== key) return;
      if (result?.version !== 1 || result.requestId !== requestId || !Array.isArray(result.resources)
          || result.resources.some(resource => typeof resource?.id !== 'string'
            || typeof resource.file_name !== 'string' || typeof resource.lesson_title !== 'string'
            || typeof resource.topic_title !== 'string' || !Number.isSafeInteger(resource.chunk_count))) {
        throw new Error('Dữ liệu gợi ý tài liệu không hợp lệ.');
      }
      resourceItems = result.resources;
      resourceListState = 'ready';
    } catch (error) {
      if (controller.signal.aborted || resourceCacheKey !== key) return;
      resourceListState = 'error';
      resourceListError = error?.code === 'ACCESS_DENIED'
        ? 'Bạn không có quyền xem tài liệu của lớp này.'
        : navigator.onLine ? 'Không tải được danh sách tài liệu. Hãy thử lại.' : 'Cần kết nối Internet để tải danh sách tài liệu.';
      console.warn('Không tải được gợi ý tài liệu Buddy:',error?.code || error?.message || 'NETWORK_ERROR');
    } finally {
      if (resourcePickerController === controller) resourcePickerController = null;
      if (!controller.signal.aborted && resourceCacheKey === key) updateResourcePicker();
    }
  }
  function updateResourcePicker() {
    const active = mentionRange && scope?.context?.classId && scope.context.courseId
      && open && !pending && !historyReadOnly;
    if (!active) { closeResourcePicker(); return; }
    const key = resourceScopeKey();
    resourcePicker.hidden = false;
    question.setAttribute('aria-expanded','true');
    if (resourceCacheKey !== key) {
      resourceListState = 'idle';
      resourceItems = [];
    }
    if (resourceListState === 'idle') void loadResourceSuggestions(key);
    else renderResourcePicker();
  }
  function selectResource(resource) {
    if (!mentionRange) return;
    const replacement = removeResourceMention(question.value,mentionRange);
    question.value = replacement.text;
    question.setSelectionRange(replacement.cursor,replacement.cursor);
    selectedResource = {...resource};
    mentionRange = null;
    closeResourcePicker();
    controls();
    question.focus({preventScroll:true});
  }
  function removeSelectedResource() {
    if (!selectedResource) return;
    selectedResource = null;
    aiFallbackEnabled = false;
    controls();
    question.focus({preventScroll:true});
  }
  function unread(value) {
    launcher.classList.toggle('unread',value);
    launcher.setAttribute('aria-label','Mở EducMind Buddy' + (value ? ', có phản hồi mới' : ''));
  }
  function display() {
    panel.hidden = !open;
    launcher.hidden = open;
    root.classList.toggle('docked',docked && wide.matches);
    tool($('#dock'),docked ? 'expand' : 'shrink',docked ? 'Phóng to' : 'Khôi phục cửa sổ nhỏ');
    if (open) unread(false);
    controls(); stage.view();
    const mode = open ? docked && wide.matches ? 'compact' : 'expanded' : 'hidden';
    if (host.hasAttribute('data-in-lms')) {
      panel.setAttribute('role',mode === 'expanded' ? 'dialog' : 'region');
      if (mode === 'expanded') panel.setAttribute('aria-modal','true');
      else panel.removeAttribute('aria-modal');
    }
    bridge.onView?.(mode);
  }
  function minimize(focus = true) {
    open = false;
    display();
    if (focus && !host.hidden) launcher.focus({preventScroll:true});
  }
  function resume(large = false) {
    if (!canInteract()) return;
    open = true;
    if (large) docked = false;
    display();
    (wide.matches ? question : panel).focus({preventScroll:true});
    log.scrollTop = log.scrollHeight;
  }
  function notice(text = '') {
    $('#notice').textContent = text;
    $('#notice').hidden = !text;
  }
  function welcome() {
    const {context,teacher,student,admin,classLabel} = scope;
    const copy = greetingCopy(scope), avatar = $('#greeting-avatar');
    $('#class-label').textContent = [classLabel || 'EducMind',scope.objectLabel].filter(Boolean).join(' · ');
    $('.context').title = $('#class-label').textContent;
    $('#greeting').textContent = copy.greeting;
    $('#invitation').textContent = !context && teacher ? `${copy.invitation} Chọn lớp và môn để bắt đầu nhé.`
      : !context && student ? `${copy.invitation} Hãy chọn lớp để bắt đầu nhé.`
      : !context && admin ? 'Hôm nay bạn cần tra cứu gì?'
      : copy.invitation;
    avatar.hidden = !scope.avatarUrl;
    if (scope.avatarUrl) avatar.src = scope.avatarUrl;
    else avatar.removeAttribute('src');
    const ai = [scope.intentAI && 'hiểu ý hỏi',scope.explainAI && 'giải thích bài'].filter(Boolean).join(' và ');
    $('#disclaimer').textContent = `${ai ? `AI có thể giúp ${ai}. ` : scope.demo ? 'Dữ liệu mẫu · ' : ''}Không nhập thông tin riêng tư.`;
    $('.prompts').replaceChildren(...prompts(scope).map(([symbol,label,text]) => {
      const prompt = button('','prompt',() => submit(text));
      const tile = el('span','tile'), arrow = icon('arrow');
      arrow.classList.add('arrow');
      tile.append(icon(symbol));
      prompt.append(tile,arrow,el('b','',label),el('small','',text));
      return prompt;
    }));
  }
  function setHistoryOpen(value) {
    historyOpen = !!value;
    const scene = $('.scene');
    scene.dataset.historyOpen = String(historyOpen);
    $('.scene-tools').hidden = historyOpen;
    $('.stage').hidden = historyOpen;
    $('#history-panel').hidden = !historyOpen;
    $('#history-toggle').setAttribute('aria-expanded',String(historyOpen));
    $('#history-toggle').setAttribute('aria-pressed',String(historyOpen));
    if (historyOpen) void loadHistory();
  }
  async function deleteHistory(item) {
    if (!canInteract()) return;
    const confirmed = await bridge.confirm?.(
      'Xóa cuộc trò chuyện?',
      `Cuộc trò chuyện “${item.title}” sẽ bị xóa vĩnh viễn. Thao tác này không thể hoàn tác.`,
      'Xóa cuộc trò chuyện'
    );
    if (!confirmed) return;
    const deleteButton = list => list?.querySelector(`[data-history-id="${item.id}"]`);
    if (deleteButton($('#history-list'))) deleteButton($('#history-list')).disabled = true;
    try {
      await historyWrite;
      const {data,error} = await bridge.historyDelete(item.id);
      if (error) throw error;
      if (data !== true && item.synced !== false) throw new Error('Không thể xác nhận đã xóa cuộc trò chuyện.');
      historyItems = historyItems.filter(entry => entry.id !== item.id);
      if (conversation?.id === item.id) {
        reset();
        setHistoryOpen(true);
      } else {
        renderHistoryList();
      }
    } catch (error) {
      console.error('Không xóa được lịch sử EducMind Buddy:',error);
      historyStatusText = 'Không thể xóa cuộc trò chuyện này. Hãy thử lại.';
      renderHistoryList();
    }
  }
  function renderHistoryList() {
    const list = $('#history-list'), status = $('#history-status');
    const active = conversation?.turns.length ? conversation : null;
    const items = active ? [active,...historyItems.filter(item => item.id !== active.id)] : historyItems;
    list.replaceChildren(...items.map(item => {
      const wrapper = el('div','history-entry');
      wrapper.setAttribute('role','listitem');
      const entry = button('','history-item',() => openHistory(item));
      entry.title = item.title;
      if (item.id === conversation?.id) entry.setAttribute('aria-current','true');
      const dot = el('span','history-item-dot');
      dot.setAttribute('aria-hidden','true');
      entry.append(dot,el('span','history-item-title',item.title));
      const remove = button('','history-item-delete',() => deleteHistory(item));
      remove.type = 'button';
      remove.dataset.historyId = item.id;
      remove.title = 'Xóa cuộc trò chuyện';
      remove.setAttribute('aria-label',`Xóa cuộc trò chuyện: ${item.title}`);
      remove.append(icon('trash'));
      wrapper.append(entry,remove);
      return wrapper;
    }));
    const unsynced = items.some(item => item.synced === false);
    status.textContent = historyStatusText || (unsynced
      ? items.some(item => item.synced === false && item.pendingSaves)
        ? 'Đang đồng bộ cuộc trò chuyện…' : 'Chưa đồng bộ được cuộc trò chuyện này.'
      : items.length ? '' : 'Chưa có cuộc trò chuyện nào trong 10 ngày gần đây.');
    status.hidden = !status.textContent;
  }
  async function loadHistory() {
    const user = scope?.user;
    if (historyOwner !== user) {
      historyItems = [];
      historyOwner = user;
    }
    historyStatusText = 'Đang tải lịch sử…';
    renderHistoryList();
    try {
      const {data,error} = await bridge.historyList();
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error('Dữ liệu lịch sử không đúng định dạng.');
      if (!scope || scope.user !== user || !historyOpen) return;
      const localUnsynced = historyItems.filter(item => item.synced === false);
      historyItems = normalizeHistoryRows(data);
      historyItems = [
        ...localUnsynced.filter(local => !historyItems.some(item => item.id === local.id)),
        ...historyItems
      ];
      if (conversation?.synced && !historyItems.some(item => item.id === conversation.id))
        historyItems.unshift(conversation);
      historyStatusText = '';
      renderHistoryList();
    } catch (error) {
      console.error('Không tải được lịch sử EducMind Buddy:',error);
      if (scope?.user === user && historyOpen) {
        historyStatusText = 'Không thể tải lịch sử lúc này. Hãy thử đóng rồi mở lại.';
        renderHistoryList();
      }
    }
  }
  function openHistory(item) {
    if (!canInteract()) return;
    reset();
    conversation = item;
    if (!Object.hasOwn(item,'synced')) item.synced = true;
    if (!Object.hasOwn(item,'pendingSaves')) item.pendingSaves = 0;
    historyReadOnly = item.context_key !== historyContextKey(scope);
    question.placeholder = historyReadOnly ? 'Mở đúng lớp và môn để tiếp tục hội thoại này…' : 'Nhắn tin cho Buddy…';
    $('#welcome').hidden = true;
    log.hidden = false;
    follow.hidden = true;
    for (const turn of item.turns) {
      log.append(el('div','message user-message',turn.question));
      const line = row('welcome',turn.answer), body = line.querySelector('.answer');
      const resource = presentAnswer(body,turn.answer);
      for (const [text,title,cls] of [[turn.advice,'Gợi ý','note'],[turn.explanation,'Giải thích bằng AI','note ai']]) {
        if (text) {
          const note = el('div',cls);
          note.append(el('b','',title),el('p','',text));
          body.append(note);
        }
      }
      if (turn.source || resource) {
        const sourceText = resource
          ? `${turn.source?.startsWith('Gemini hỗ trợ ·') ? 'Gemini hỗ trợ · ' : ''}Tài liệu học tập · ${resource.citation}`
          : turn.source;
        body.append(citationCard(sourceText));
      }
      log.append(line);
    }
    if (historyReadOnly) notice('Hội thoại này thuộc lớp hoặc môn khác. Hãy mở đúng lớp và môn để tiếp tục.');
    $('#question').value = '';
    setHistoryOpen(false);
    controls();
    log.scrollTop = log.scrollHeight;
  }
  function saveTurn(turn) {
    if (!conversation || historyReadOnly) return;
    const active = conversation;
    const user = scope?.user;
    active.turns = [...active.turns,turn];
    active.synced = false;
    active.pendingSaves = (active.pendingSaves || 0) + 1;
    const turns = active.turns.map(item => ({...item}));
    if (historyOwner === user) historyStatusText = '';
    if (historyOpen) renderHistoryList();
    historyWrite = historyWrite.then(async () => {
      try {
        const {data,error} = await bridge.historySave(active.id,active.title,turns,active.context_key,active.created_at);
        if (error) throw error;
        const saved = Array.isArray(data) ? data[0] : null;
        if (saved?.id !== active.id || !saved.created_at || !saved.updated_at || !saved.expires_at)
          throw new Error('Không nhận được xác nhận lưu lịch sử.');
        active.created_at = saved.created_at;
        active.updated_at = saved.updated_at;
        active.expires_at = saved.expires_at;
        active.pendingSaves = Math.max(0,active.pendingSaves-1);
        active.synced = active.pendingSaves === 0 && active.turns.length === turns.length;
        if (scope?.user === user) {
          if (historyOwner !== user) {
            historyItems = [];
            historyOwner = user;
          }
          historyItems = [active,...historyItems.filter(item => item.id !== active.id)];
          historyStatusText = '';
          if (historyOpen) renderHistoryList();
        }
      } catch (error) {
        active.pendingSaves = Math.max(0,active.pendingSaves-1);
        active.synced = false;
        console.error('Không đồng bộ được lịch sử EducMind Buddy:',error);
        if (scope?.user === user) {
          if (historyOwner !== user) {
            historyItems = [];
            historyOwner = user;
          }
          historyItems = [active,...historyItems.filter(item => item.id !== active.id)];
        }
        if (conversation?.id === active.id) {
          notice('Không thể đồng bộ lịch sử. Hãy kiểm tra kết nối rồi thử gửi tin nhắn tiếp theo.');
          historyStatusText = 'Chưa đồng bộ được cuộc trò chuyện này.';
          if (historyOpen) renderHistoryList();
        }
      }
    });
    return historyWrite;
  }
  function takePending() {
    const job = pending;
    if (!job) return;
    clearTimeout(job.indicator); clearTimeout(job.deadline);
    job.loading?.remove();
    pending = null;
    return job;
  }
  function cancel(restore = false) {
    const job = takePending();
    if (!job) return;
    job.controller.abort();
    if (job.aiFallback) aiFallbackEnabled = false;
    job.user?.remove();
    if (restore && job.text) question.value = job.text;
    if (conversation && !conversation.turns.length) conversation = null;
    log.hidden = !log.childElementCount;
    $('#welcome').hidden = !log.hidden;
    follow.hidden = !follow.childElementCount;
    stage.set(navigator.onLine ? 'welcome' : 'offline');
    controls();
    if (historyOpen) renderHistoryList();
    if (restore && open) question.focus({preventScroll:true});
  }
  function reset() {
    epoch++;
    cancel();
    clearTimeout(retryTimer);
    refs = [];
    selectedResource = null;
    aiFallbackEnabled = false;
    lastResourceQuestion = null;
    resetResourceSuggestions();
    conversation = null;
    historyReadOnly = false;
    historyStatusText = '';
    setHistoryOpen(false);
    question.value = '';
    notice(); unread(false);
    log.replaceChildren(); follow.replaceChildren();
    log.hidden = follow.hidden = true;
    $('#welcome').hidden = false;
    stage.set(navigator.onLine ? 'welcome' : 'offline');
    controls();
  }
  function hide() {
    reset();
    host.hidden = true;
    bridge.onView?.('hidden');
    owner = screen = scope = null;
    open = false;
    docked = true;
    panel.hidden = true;
    $('#class-label').textContent = $('#greeting').textContent = $('.context').title = '';
    $('.prompts').replaceChildren();
    stage.halt();
    celebrated.clear();
  }
  // Đổi lớp/phiên/xem HS khác xóa toàn bộ. Vẽ lại cùng trang không động vào DOM của tin nhắn và nháp.
  function sync() {
    const next = bridge.read();
    if (!next) { if (scope) hide(); return false; }
    const context = next.context;
    const who = JSON.stringify([next.user,next.teacher,context?.classId,context?.courseId,context?.studentId,next.session]);
    const where = JSON.stringify([context,next.locked,next.revision]);
    if (!scope || who !== owner) {
      if (scope && next.user !== scope.user) { celebrated.clear(); blockedUntil = 0; }
      reset();
    } else if (screen !== where) {
      epoch++;
      cancel(); notice();
      follow.replaceChildren(); follow.hidden = true;
      for (const b of log.querySelectorAll('.choice')) { b.dataset.stale = ''; b.disabled = true; }
    }
    const update = !scope || owner !== who || screen !== where || scope.classLabel !== next.classLabel || scope.objectLabel !== next.objectLabel
      || scope.display !== next.display || scope.avatarUrl !== next.avatarUrl || scope.honorific !== next.honorific
      || scope.honorificConfigured !== next.honorificConfigured || scope.honorificIsDefault !== next.honorificIsDefault;
    scope = next; owner = who; screen = where;
    root.dataset.theme = scope.dark ? 'dark' : 'light';
    host.hidden = false;
    if (update) { welcome(); display(); }
    return true;
  }
  function canInteract() {
    if (!sync() || scope.blocked) return false;
    return bridge.touch?.() !== false;
  }
  function valid(job) {
    return pending === job && sync() && pending === job && epoch === job.epoch;
  }
  function row(state,answer) {
    const line = el('div','message'),avatar = el('div','avatar');
    avatar.setAttribute('aria-hidden','true');
    avatar.dataset.art = artFor(state);
    const body = el('div','answer');
    const header = el('div','answer-header');
    header.append(el('strong','','Buddy'));
    body.append(header,el('p','',answer));
    line.append(avatar,body);
    return line;
  }
  function citationCard(text) {
    const source = el('div','reference'), marker = el('span','reference-icon');
    const copy = el('div','reference-copy');
    marker.append(icon('book'));
    copy.append(el('span','reference-label','Nguồn trích dẫn'),el('span','reference-detail',text));
    source.append(marker,copy);
    return source;
  }
  function presentAnswer(body,text) {
    const resource = parseResourceAnswer(text);
    const paragraph = body.querySelector('p');
    if (!resource || !paragraph) {
      if (paragraph) paragraph.textContent = text;
      return resource;
    }
    const content = el('div','resource-answer');
    content.append(el('div','resource-answer-label','Nội dung từ tài liệu'));
    for (const block of resource.blocks) {
      if (block.type === 'heading') content.append(el('h3','resource-answer-heading',block.text));
      else if (block.type === 'list' || block.type === 'ordered-list') {
        const list = el(block.type === 'ordered-list' ? 'ol' : 'ul','resource-answer-list');
        for (const item of block.items) list.append(el('li','',item));
        content.append(list);
      } else content.append(el('p','',block.text));
    }
    paragraph.replaceWith(content);
    return resource;
  }
  function scrollToReply(line) {
    log.scrollTop = Math.max(0,Math.min(line.offsetTop - 10,log.scrollHeight-log.clientHeight));
  }
  function finish(reply,job) {
    const personalize = text => personalizeTeacherText(text,scope.honorific);
    if (reply.ref) refs = [...refs,reply.ref].slice(-4);
    if (job.resource) lastResourceQuestion = {
      text:job.text,choice:job.choice,resource:{...job.resource},
    };
    if (job.aiFallback) aiFallbackEnabled = false;
    const state = moodFor(reply,scope,celebrated);
    stage.set(state);
    const line = row(state,reply.answer),body = line.querySelector('.answer');
    const parsedResource = parseResourceAnswer(reply.answer);
    const answer = parsedResource
      ? `${personalize(parsedResource.content)}\nNguồn: ${parsedResource.citation}`
      : personalize(reply.answer);
    const resource = presentAnswer(body,answer);
    let sourceText = null;
    if (resource || reply.sources?.length) {
      sourceText = resource
        ? `${reply.intentSource === 'assisted' ? 'Gemini hỗ trợ · ' : ''}Tài liệu học tập · ${resource.citation}`
        : (reply.intentSource === 'assisted' ? 'AI hỗ trợ hiểu ý hỏi · ' : '')
          + sourceLine(reply,scope.context.timeZone);
      body.append(citationCard(sourceText));
    }
    for (const [text,title,cls] of [[reply.advice,'Gợi ý','note'],[reply.explanation,'Giải thích bằng AI','note ai']]) {
      if (!text) continue;
      const note = el('div',cls);
      note.append(el('b','',title),el('p','',personalize(text)));
      body.append(note);
    }
    const actions = el('div','actions');
    for (const target of reply.actions || []) {
      if (!validAction(target,{teacher:scope.teacher,admin:scope.admin}) || (!scope.context && !['classes','userGuide'].includes(target.page))) continue;
      const link = button(actionName(target,scope.teacher,scope.admin),'action',() => go(target,link));
      link.append(icon('arrow')); actions.append(link);
    }
    for (const c of reply.choices || []) {
      const b = button(personalize(c.label),'choice action',() => submit(job.text,c));
      actions.append(b);
    }
    if (actions.childElementCount) body.append(actions);
    if (job.text && typeof reply.requestId === 'string' && typeof reply.intent === 'string'
        && typeof bridge.feedback === 'function') {
      const feedback = el('div','feedback'),label = el('span','feedback-label','Câu trả lời này có hữu ích không?');
      const status = el('span','feedback-status');
      status.setAttribute('role','status');
      status.setAttribute('aria-live','polite');
      const helpful = button('Hữu ích','feedback-option',() => submitFeedback(true));
      const notHelpful = button('Chưa hữu ích','feedback-option',() => submitFeedback(false));
      feedback.append(label,helpful,notHelpful,status);
      body.append(feedback);
      async function submitFeedback(value) {
        helpful.disabled = true;
        notHelpful.disabled = true;
        try {
          if (await bridge.feedback(reply.requestId,reply.intent,value) !== true) throw new Error('FEEDBACK_NOT_SAVED');
          label.textContent = 'Cảm ơn bạn đã đánh giá.';
          helpful.remove();
          notHelpful.remove();
        } catch (error) {
          console.warn('Buddy feedback save failed',{code:error?.code || 'NETWORK_ERROR'});
          status.textContent = 'Chưa lưu được đánh giá. Hãy thử lại.';
          helpful.disabled = false;
          notHelpful.disabled = false;
        }
      }
    }
    log.append(line);
    follow.replaceChildren();
    if (reply.retryable) follow.append(button('Thử lại','retry',() => submit(job.text,job.choice,true,job.resource)));
    else if (scope.context && !reply.failure) {
      for (const text of nextQuestions(reply,scope.teacher,scope.admin)) follow.append(button(personalize(text),'',() => submit(text)));
    }
    follow.hidden = !follow.childElementCount;
    if (job.text) void saveTurn(historyTurn({
      question:`${job.resource ? `@${job.resource.file_name} ` : ''}${job.text}`,
      answer,advice:personalize(reply.advice),explanation:personalize(reply.explanation),source:sourceText,
    }));
    if (!open) unread(true);
    controls(); scrollToReply(line);
  }
  function busy(job,state) {
    if (!valid(job)) return;
    stage.set(state,true);
    const label = {searching:'Đang tra cứu',thinking:'Đang suy nghĩ',retry:'Đang thử lại'}[state];
    const loading = row(state,label), dots = el('span','dots');
    dots.append(el('i'),el('i'),el('i'));
    loading.querySelector('p').append(dots);
    job.loading = loading;
    log.append(loading);
    log.scrollTop = log.scrollHeight;
  }
  function failure(job,error) {
    if (!valid(job)) return;
    takePending();
    job.controller.abort();
    const code = error?.code || error?.message;
    if (['SESSION_EXPIRED','ACCESS_DENIED','CONTEXT_CHANGED','ATTEMPT_ACTIVE','BUDDY_DISABLED'].includes(code)) {
      hide(); bridge.invalidate(code); return;
    }
    if (code === 'RATE_LIMITED') {
      const delay = Math.max(1,Number(error.retryAfter) || 60)*1000;
      blockedUntil = Date.now()+delay;
      retryTimer = setTimeout(controls,delay+10);
    }
    const offline = !navigator.onLine || code === 'NETWORK';
    const answer = offline ? errors.NETWORK : errors[code] || errors.LMS_UNAVAILABLE;
    if (!job.text) { notice(answer); stage.set(offline ? 'offline' : 'apologizing'); controls(); return; }
    finish({answer,status:offline ? 'offline' : 'error',failure:true,retryable:offline || error.retryable !== false},job);
  }
  function start(job) {
    notice();
    job.epoch = epoch;
    job.controller = new AbortController();
    job.deadline = setTimeout(() => failure(job,{code:'TIMEOUT'}),14000);
    pending = job;
    follow.hidden = true;
    controls();
    stage.set('listening',true);
  }
  async function go(target,b) {
    if (pending || !canInteract() || b.disabled || !b.isConnected || !validAction(target,{teacher:scope.teacher,admin:scope.admin})) return;
    const job = {requestId:crypto.randomUUID()};
    start(job);
    job.indicator = setTimeout(() => busy(job,'searching'),200);
    try {
      if (scope.context) {
        const res = await bridge.call('verify',{version:1,requestId:job.requestId,context:scope.context,target},job.controller.signal);
        if (res?.version !== 1 || res.requestId !== job.requestId || res.verified !== true) throw new Error('ACCESS_DENIED');
      } else if (!['classes','userGuide'].includes(target.page)) throw new Error('ACCESS_DENIED');
      if (!valid(job)) return;
      takePending();
      stage.set('guiding'); controls();
      follow.hidden = !follow.childElementCount;
      docked = true;
      if (!wide.matches) minimize(false);
      else display();
      bridge.go(target.page,{...target.arg});
    } catch (e) { failure(job,e); }
  }
  async function submit(raw,choice = null,retry = false,resource = null,forceAI = false) {
    const text = raw.normalize('NFC').trim();
    if (pending || !open || historyReadOnly || !text || [...text].length > 1500 || !canInteract()) return;
    if (choice && (!scope.context || !log.isConnected)) return;
    const targetResource = resource || selectedResource;
    const useAI = !!(targetResource && (aiFallbackEnabled || forceAI));
    const requestText = text;
    if (targetResource && !requestText) return;
    let local = targetResource ? null : localReply(text,scope.teacher,scope.admin);
    if (!scope.context && (!local || local.actions?.some(a => !['classes','userGuide'].includes(a.page)))) {
      local = {intent:'guide',answer:'Hãy chọn lớp và hoàn tất thiết lập môn trước khi hỏi về kết quả.',actions:[{page:'classes',arg:{}}]};
    }
    if (!local && blockedUntil > Date.now()) {notice(errors.RATE_LIMITED);return;}
    if (!wide.matches) question.blur();
    if (conversation?.expires_at && Date.parse(conversation.expires_at)<=Date.now()) {
      reset();
    }
    if (!conversation) {
      conversation = {
        id:crypto.randomUUID(),title:titleFromQuestion(text),turns:[],
        context_key:historyContextKey(scope),created_at:null,updated_at:null,expires_at:null,synced:false,pendingSaves:0,
      };
    }
    const job = {
      text,choice,resource:targetResource ? {...targetResource} : null,
      aiFallback:useAI,
      forceAI:!!(targetResource && forceAI),
      user:el('div','message user-message',
        `${targetResource ? `@${targetResource.file_name} ` : ''}${choice ? `${text}\n${choice.label}` : text}`),
    };
    lastResourceQuestion = targetResource ? {
      text,choice,resource:{...targetResource},
    } : null;
    $('#welcome').hidden = true;
    log.hidden = false;
    question.value = '';
    selectedResource = null;
    closeResourcePicker();
    renderResourceSelection();
    log.append(job.user);
    start(job);
    log.scrollTop = log.scrollHeight;
    if (local) {
      takePending();
      finish(local,job);
      return;
    }
    if (!navigator.onLine) { failure(job,{code:'NETWORK'}); return; }
    const context = {...scope.context};
    if (choice) {
      if (choice.field === 'lessonId' || choice.field === 'objectiveId') {
        delete context.topicId; delete context.lessonId; delete context.objectiveId;
      }
      context[choice.field] = choice.id;
    }
    const thinking = /\b(la gi|giai thich|vi du|tai sao|de hieu|dinh nghia)\b/.test(normalize(text));
    job.indicator = setTimeout(() => busy(job,retry ? 'retry' : thinking ? 'thinking' : 'searching'),200);
    try {
      const requestId = crypto.randomUUID();
      const result = await bridge.call('chat',{
        version:1,requestId,message:requestText,context,refs,
        ...(job.resource ? {resourceId:job.resource.id} : {}),
        ...(job.aiFallback ? {aiFallback:true,...(job.forceAI ? {forceAI:true} : {})} : {}),
      },job.controller.signal);
      if (!valid(job)) return;
      const reply = validate(result,requestId,{teacher:scope.teacher,admin:scope.admin});
      takePending();
      finish(reply,job);
    } catch (e) { failure(job,e); }
  }
  question.addEventListener('input',() => {
    resourcePickerIndex = -1;
    controls();
  });
  question.addEventListener('click',controls);
  question.addEventListener('keyup',event => {
    if (['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) controls();
  });
  question.addEventListener('keydown',event => {
    if (!resourcePicker.hidden && ['ArrowDown','ArrowUp'].includes(event.key)) {
      event.preventDefault();
      const matches = filterResourceSuggestions(resourceItems,mentionRange?.query || '').slice(0,30);
      if (matches.length) {
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        resourcePickerIndex = resourcePickerIndex < 0
          ? direction > 0 ? 0 : matches.length - 1
          : (resourcePickerIndex + direction + matches.length) % matches.length;
        renderResourcePicker();
        resourcePicker.querySelector(`[role="option"][aria-selected="true"]`)
          ?.scrollIntoView({block:'nearest'});
      }
      return;
    }
    if (!resourcePicker.hidden && event.key === 'Escape') {
      event.stopPropagation();
      closeResourcePicker();
      return;
    }
    if (!resourcePicker.hidden && event.key === 'Enter' && !event.shiftKey && resourcePickerIndex >= 0) {
      event.preventDefault();
      const resource = filterResourceSuggestions(resourceItems,mentionRange?.query || '')[resourcePickerIndex];
      if (resource) selectResource(resource);
      return;
    }
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!pending && !send.disabled) submit(question.value);
  });
  $('#resource-selection-remove').addEventListener('click',removeSelectedResource);
  aiFallbackToggle.addEventListener('click',() => {
    if (pending || !canInteract() || aiFallbackRow.hidden) return;
    aiFallbackEnabled = !aiFallbackEnabled;
    const retry = !question.value.trim() && !selectedResource && lastResourceQuestion;
    updateAiFallbackToggle();
    if (aiFallbackEnabled && retry)
      void submit(retry.text,retry.choice,true,retry.resource,true);
  });
  resourcePicker.addEventListener('pointerdown',event => {
    if (event.target.closest('[role="option"]')) event.preventDefault();
  });
  $('#composer').addEventListener('submit',event => {
    event.preventDefault();
    if (pending) cancel(true);
    else if (!send.disabled) submit(question.value);
  });
  const startNewChat = () => {
    if (!canInteract()) return;
    reset();
    if (wide.matches) question.focus();
  };
  $('#new-chat').addEventListener('click',startNewChat);
  $('#history-new-chat').addEventListener('click',startNewChat);
  $('#history-settings').addEventListener('click',() => {
    if (!canInteract()) return;
    bridge.go('settings',{buddy:'1'});
    minimize();
  });
  $('#history-toggle').addEventListener('click',() => {
    if (canInteract()) setHistoryOpen(!historyOpen);
  });
  $('#dismiss').addEventListener('click',() => {reset(); minimize();});
  $('#minimize').addEventListener('click',() => minimize());
  $('#dock').addEventListener('click',() => {docked = !docked; display();});
  launcher.addEventListener('click',() => resume());
  root.addEventListener('click',event => {if (event.target === root) minimize();});
  document.addEventListener('keydown',event => {
    if (open && !host.hidden && !scope?.blocked && !event.isComposing && event.key === 'Escape') minimize();
  },{signal,capture:true});
  wide.addEventListener('change',display,{signal});
  window.addEventListener('offline',() => {
    if (!scope) return;
    if (pending) failure(pending,{code:'NETWORK'});
    else {stage.set('offline');controls();}
  },{signal});
  window.addEventListener('online',() => {
    if (stage.current === 'offline') stage.set('welcome');
    controls();
  },{signal});
  window.addEventListener('pagehide',hide,{signal});
  window.addEventListener('pageshow',event => { if (event.persisted) sync(); },{signal});
  sync();
  return {sync,hide,resume,reset,destroy() {hide(); lifetime.abort(); shadow.replaceChildren();}};
}
