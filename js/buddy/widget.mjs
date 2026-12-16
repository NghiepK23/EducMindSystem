import {layout} from './layout.mjs?v=buddy-drag-1';
import {localReply, normalize, only, uuid, validAction} from './common.mjs?v=admin-guide-action-1';
import {filterResourceSuggestions,removeResourceMention,resourceMentionAtCursor} from './resource-picker.mjs?v=buddy-resource-chip-1';
import {artFor, artURL, createStage, moodFor} from './mood.mjs';
import {historyContextKey,historyTurn,normalizeHistoryRows,titleFromQuestion} from './history.mjs?v=buddy-resource-1';
import {clearBuddySession,readBuddySession,writeBuddySession} from './session-state.mjs?v=buddy-session-state-1';
import {actionName, button, el, greetingCopy, icon, messages as errors, nextQuestions, parseResourceAnswer, personalizeTeacherText, promptCatalog, prompts, sourceLine, tool, validate} from './view.mjs?v=buddy-dynamic-prompts-1';
import {resourcePreviewKind,resourcePreviewTarget} from './resource-preview.mjs?v=buddy-resource-preview-1';
import {moveBuddyPanel,resizeBuddyPanel} from './window-resize.mjs?v=buddy-drag-1';

// Điều phối vòng đời widget, trạng thái phiên, lịch sử, gửi tin nhắn và xem trước tài liệu.
// Một widget cho hai adapter; mọi thao tác lịch sử/LMS đi qua bridge thay vì truy cập dữ liệu trực tiếp.
export function mountBuddy(host,bridge,{installPicker,expanded = false} = {}) {
  const lifetime = new AbortController(), signal = lifetime.signal;
  const shadow = host.shadowRoot || host.attachShadow({mode:'open'});
  const css = el('link');
  css.rel = 'stylesheet';
  css.href = new URL('../../css/18-buddy.css?v=buddy-dynamic-prompts-1',import.meta.url).href;
  shadow.innerHTML = layout; // Chỉ HTML tĩnh cục bộ.
  shadow.prepend(css);
  const $ = selector => shadow.querySelector(selector);
  const root = $('.experience'), panel = $('#buddy'), launcher = $('#launcher');
  const resizeHandles = [...panel.querySelectorAll('.resize-handle')];
  const question = $('#question'), send = $('#send-button'), log = $('#messages'), follow = $('#followups');
  const resourcePicker = $('#resource-picker'), resourceSelection = $('#resource-selection');
  const aiFallbackToggle = $('#ai-fallback-toggle'), aiFallbackImage = $('#ai-fallback-image');
  const aiFallbackRow = $('#ai-fallback-row'), aiFallbackDescription = $('#ai-fallback-description');
  const aiFallbackOff = new URL('../../assets/pictures/OFF.jpg',import.meta.url).href;
  const aiFallbackOn = new URL('../../assets/pictures/ON.jpg',import.meta.url).href;
  aiFallbackImage.src = aiFallbackOff;
  const wide = matchMedia('(min-width:901px) and (min-height:531px)');
  const splitLayoutBreakpoint = 900;
  const celebrated = new Set();
  let scope, owner, screen, pending, retryTimer, blockedUntil = 0;
  let promptController = null, promptSequence = 0, promptSignature = '';
  let selectedResource = null, resourceItems = [], resourceCacheKey = '', resourceListState = 'idle';
  let aiFallbackEnabled = false, lastResourceQuestion = null;
  let resourceListError = '', resourcePickerController = null, resourcePickerIndex = -1, mentionRange = null;
  let refs = [], epoch = 0, open = expanded, docked = !expanded;
  let panelOffsetX = 0, panelOffsetY = 0;
  let conversation = null, historyItems = [], historyOwner = null, historyOpen = false, historyReadOnly = false, historyStatusText = '';
  let historyWrite = Promise.resolve();
  let sessionSaveTimer = null, restoredSessionIdentity = null;
  let resourceViewerState = null, resourceViewerRequest = 0, resourceViewerObjectUrl = null, resourceViewerReturnFocus = null;
  root.style.visibility = 'hidden';
  signal.addEventListener('abort',() => {
    promptController?.abort();
    promptSequence++;
  },{once:true});
  css.addEventListener('load',() => {root.style.visibility = ''; if (scope) display();});
  css.addEventListener('error',() => {if (!signal.aborted) hide();});
  shadow.addEventListener('error',event => {
    if (event.target instanceof HTMLImageElement) event.target.hidden = true;
  },true);
  $('#launcher img').src = artURL('welcome');
  const stage = createStage($,signal,installPicker);
  const splitLayoutObserver = new ResizeObserver(([entry]) => {
    if (entry) panel.toggleAttribute('data-auto-split',entry.target.getBoundingClientRect().width >= splitLayoutBreakpoint);
  });
  splitLayoutObserver.observe(panel);
  signal.addEventListener('abort',() => splitLayoutObserver.disconnect(),{once:true});

  function sessionIdentity(value = scope) {
    const context = value?.context || {};
    return JSON.stringify([historyContextKey(value),context.page || '']);
  }
  function storedResource(value) {
    return value && typeof value === 'object' && uuid(value.id)
      && typeof value.file_name === 'string' && value.file_name.length <= 512
      ? {id:value.id,file_name:value.file_name} : null;
  }
  function validStoredTurn(turn) {
    return only(turn,['question','answer','advice','explanation','source'])
      && typeof turn.question === 'string' && typeof turn.answer === 'string'
      && ['advice','explanation','source'].every(key => turn[key] === null || typeof turn[key] === 'string');
  }
  function validStoredConversation(value) {
    return value === null || (only(value,['id','title','turns','context_key','created_at','updated_at','expires_at'])
      && uuid(value.id) && typeof value.title === 'string' && value.title.length <= 160
      && value.context_key === historyContextKey(scope) && Array.isArray(value.turns)
      && value.turns.every(validStoredTurn)
      && ['created_at','updated_at','expires_at'].every(key =>
        value[key] === null || (typeof value[key] === 'string' && Number.isFinite(Date.parse(value[key])))));
  }
  // Snapshot trạng thái UI phiên hiện tại để pagehide/pageshow có thể khôi phục an toàn.
  function saveSessionState() {
    clearTimeout(sessionSaveTimer);
    sessionSaveTimer = null;
    if (!scope) return;
    const activeResource = selectedResource || pending?.resource;
    const pendingDraft = !!(pending?.text && !question.value);
    const questionText = pendingDraft ? pending.text : question.value;
    const state = {
      version:1,
      identity:sessionIdentity(),
      open,
      docked,
      draft:questionText,
      selectionStart:pendingDraft ? questionText.length : question.selectionStart ?? questionText.length,
      selectionEnd:pendingDraft ? questionText.length : question.selectionEnd ?? questionText.length,
      questionFocused:shadow.activeElement === question && !pending,
      logScrollTop:log.scrollTop,
      panelWidth:panel.style.width,
      panelHeight:panel.style.height,
      panelOffsetX,
      panelOffsetY,
      unread:launcher.classList.contains('unread'),
      historyOpen,
      selectedResource:storedResource(activeResource),
      aiFallbackEnabled:!!(activeResource && aiFallbackEnabled),
      conversation:conversation ? {
        id:conversation.id,title:conversation.title,turns:conversation.turns.map(turn => ({...turn})),
        context_key:conversation.context_key,
        created_at:conversation.created_at,updated_at:conversation.updated_at,expires_at:conversation.expires_at,
      } : null,
      lastResourceQuestion:lastResourceQuestion ? {
        text:lastResourceQuestion.text,
        resource:storedResource(lastResourceQuestion.resource),
        aiFallback:!!lastResourceQuestion.aiFallback,
      } : null,
      followups:[...follow.children].filter(item => !item.classList.contains('retry'))
        .map(item => item.textContent).filter(Boolean).slice(0,4),
      retryAvailable:!!follow.querySelector('.retry'),
    };
    writeBuddySession(state);
  }
  function scheduleSessionSave() {
    clearTimeout(sessionSaveTimer);
    sessionSaveTimer = setTimeout(saveSessionState,120);
  }
  // Khôi phục snapshot chỉ khi identity trùng ngữ cảnh và mọi trường vượt qua kiểm tra schema.
  function restoreSessionState() {
    const identity = sessionIdentity();
    if (restoredSessionIdentity === identity) return false;
    restoredSessionIdentity = identity;
    const state = readBuddySession(identity);
    if (!state) return false;
    const valid = state.version === 1 && typeof state.open === 'boolean' && typeof state.docked === 'boolean'
      && typeof state.draft === 'string' && [...state.draft].length <= 1500
      && Number.isInteger(state.selectionStart) && Number.isInteger(state.selectionEnd)
      && state.selectionStart >= 0 && state.selectionEnd >= state.selectionStart
      && state.selectionEnd <= state.draft.length && Number.isFinite(state.logScrollTop) && state.logScrollTop >= 0
      && typeof state.panelWidth === 'string' && /^(?:|\d+(?:\.\d+)?px)$/.test(state.panelWidth)
      && typeof state.panelHeight === 'string' && /^(?:|\d+(?:\.\d+)?px)$/.test(state.panelHeight)
      && (state.panelOffsetX === undefined || (Number.isFinite(state.panelOffsetX) && Math.abs(state.panelOffsetX) <= 10000))
      && (state.panelOffsetY === undefined || (Number.isFinite(state.panelOffsetY) && Math.abs(state.panelOffsetY) <= 10000))
      && typeof state.questionFocused === 'boolean' && typeof state.unread === 'boolean'
      && typeof state.historyOpen === 'boolean'
      && typeof state.aiFallbackEnabled === 'boolean' && Array.isArray(state.followups)
      && state.followups.length <= 4 && state.followups.every(text =>
        typeof text === 'string' && [...text].length <= 160)
      && typeof state.retryAvailable === 'boolean' && validStoredConversation(state.conversation)
      && (state.lastResourceQuestion === null || (state.lastResourceQuestion
        && typeof state.lastResourceQuestion.text === 'string'
        && [...state.lastResourceQuestion.text].length <= 1500
        && storedResource(state.lastResourceQuestion.resource)
        && typeof state.lastResourceQuestion.aiFallback === 'boolean'));
    if (!valid) {
      clearBuddySession();
      return false;
    }
    open = state.open && !scope.blocked;
    docked = state.docked;
    question.value = state.draft;
    selectedResource = storedResource(state.selectedResource);
    aiFallbackEnabled = !!(selectedResource && state.aiFallbackEnabled);
    lastResourceQuestion = state.lastResourceQuestion ? {
      ...state.lastResourceQuestion,resource:storedResource(state.lastResourceQuestion.resource),
    } : null;
    conversation = state.conversation ? {
      ...state.conversation,turns:state.conversation.turns.map(turn => ({...turn})),
      synced:false,pendingSaves:0,
    } : null;
    historyReadOnly = false;
    panel.style.width = state.panelWidth;
    panel.style.height = state.panelHeight;
    panelOffsetX = state.panelOffsetX || 0;
    panelOffsetY = state.panelOffsetY || 0;
    applyPanelOffset();
    unread(state.unread);
    if (conversation?.turns.length) {
      renderConversationTurns(conversation.turns);
      log.hidden = false;
      $('#welcome').hidden = true;
    }
    for (const text of state.followups) {
      follow.append(button(text,'',() => submit(text,null,false,
        lastResourceQuestion?.resource,!!(lastResourceQuestion?.resource && lastResourceQuestion.aiFallback),
        lastResourceQuestion?.text || null)));
    }
    if (state.retryAvailable && lastResourceQuestion?.resource) {
      follow.append(button('Thử lại','retry',() => submit(lastResourceQuestion.text,null,true,
        lastResourceQuestion.resource,true)));
    }
    follow.hidden = !follow.childElementCount;
    if (state.historyOpen) setHistoryOpen(true);
    controls();
    requestAnimationFrame(() => {
      if (!scope || sessionIdentity() !== identity) return;
      log.scrollTop = Math.min(state.logScrollTop,Math.max(0,log.scrollHeight-log.clientHeight));
      question.setSelectionRange(state.selectionStart,state.selectionEnd);
      controls();
      if (state.questionFocused && open) question.focus({preventScroll:true});
    });
    return true;
  }
  function clearSessionState() {
    clearTimeout(sessionSaveTimer);
    sessionSaveTimer = null;
    restoredSessionIdentity = null;
    clearBuddySession();
  }

  function applyPanelOffset() {
    panel.style.translate = panelOffsetX || panelOffsetY ? `${panelOffsetX}px ${panelOffsetY}px` : '';
  }
  function resetPanelDimensions() {
    panel.style.removeProperty('width');
    panel.style.removeProperty('height');
    panel.removeAttribute('data-auto-split');
  }
  const dragHandle = $('.chat-tools');
  dragHandle.addEventListener('pointerdown',event => {
    if (event.button !== 0 || !wide.matches
        || event.target.closest?.('button,a,input,select,textarea,[role="button"],[contenteditable="true"]')) return;
    event.preventDefault();
    const rect = panel.getBoundingClientRect();
    const start = {
      x:event.clientX,y:event.clientY,left:rect.left,top:rect.top,width:rect.width,height:rect.height,
      viewportWidth:window.innerWidth,viewportHeight:window.innerHeight,
      offsetX:panelOffsetX,offsetY:panelOffsetY,
    };
    dragHandle.classList.add('dragging');
    const move = moveEvent => {
      if (moveEvent.pointerId !== event.pointerId) return;
      moveEvent.preventDefault();
      const moved = moveBuddyPanel(start,moveEvent.clientX - start.x,moveEvent.clientY - start.y);
      panelOffsetX = moved.offsetX;
      panelOffsetY = moved.offsetY;
      applyPanelOffset();
    };
    const end = endEvent => {
      if (endEvent.pointerId !== event.pointerId) return;
      dragHandle.classList.remove('dragging');
      window.removeEventListener('pointermove',move);
      window.removeEventListener('pointerup',end);
      window.removeEventListener('pointercancel',end);
      scheduleSessionSave();
    };
    window.addEventListener('pointermove',move,{passive:false});
    window.addEventListener('pointerup',end);
    window.addEventListener('pointercancel',end);
  });
  resizeHandles.forEach(resizeHandle => resizeHandle.addEventListener('pointerdown',event => {
    if (event.button !== 0 || !wide.matches) return;
    event.preventDefault();
    const rect = panel.getBoundingClientRect();
    const style = getComputedStyle(panel);
    const direction = resizeHandle.dataset.resize;
    const start = {
      x:event.clientX,
      y:event.clientY,
      width:rect.width,
      height:rect.height,
      minWidth:parseFloat(style.minWidth) || 360,
      minHeight:parseFloat(style.minHeight) || 420,
      maxWidth:Math.min(parseFloat(style.maxWidth) || window.innerWidth - 44,
        direction.includes('w') ? rect.right - 22 : window.innerWidth - 22 - rect.left),
      maxHeight:Math.min(parseFloat(style.maxHeight) || window.innerHeight - 42,
        direction.includes('n') ? rect.bottom - 21 : window.innerHeight - 21 - rect.top),
      offsetX:panelOffsetX,
      offsetY:panelOffsetY,
      docked,
    };
    resizeHandle.classList.add('resizing');
    const move = moveEvent => {
      moveEvent.preventDefault();
      const resized = resizeBuddyPanel(start,direction,
        moveEvent.clientX - start.x,moveEvent.clientY - start.y);
      panel.style.width = `${resized.width}px`;
      panel.style.height = `${resized.height}px`;
      panelOffsetX = resized.offsetX;
      panelOffsetY = resized.offsetY;
      applyPanelOffset();
    };
    const end = () => {
      resizeHandle.classList.remove('resizing');
      window.removeEventListener('pointermove',move);
      window.removeEventListener('pointerup',end);
      window.removeEventListener('pointercancel',end);
      scheduleSessionSave();
    };
    window.addEventListener('pointermove',move,{passive:false});
    window.addEventListener('pointerup',end);
    window.addEventListener('pointercancel',end);
  }));

  function controls() {
    const count = [...question.value.normalize('NFC').trim()].length;
    mentionRange = resourceMentionAtCursor(question.value,question.selectionStart ?? question.value.length);
    $('#counter').textContent = `${count.toLocaleString('vi-VN')}/1.500`;
    $('#counter').classList.toggle('over',count > 1500);
    question.disabled = historyReadOnly;
    question.title = historyReadOnly ? 'Mở đúng lớp và môn của hội thoại để tiếp tục.' : '';
    question.placeholder = historyReadOnly ? 'Mở đúng lớp và môn để tiếp tục hội thoại này…' : 'Cứ thoải mái hỏi Buddy…';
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
    const geminiAvailable = scope?.explainAI === true;
    const checked = geminiAvailable && aiFallbackEnabled;
    aiFallbackToggle.disabled = !!pending || !geminiAvailable;
    aiFallbackToggle.setAttribute('aria-checked',String(checked));
    aiFallbackToggle.setAttribute('aria-label',!geminiAvailable
      ? 'Gemini chưa khả dụng' : checked ? 'Tắt Gemini hỗ trợ' : 'Bật Gemini hỗ trợ');
    aiFallbackImage.src = checked ? aiFallbackOn : aiFallbackOff;
    aiFallbackDescription.textContent = !geminiAvailable
      ? 'Gemini hiện chưa khả dụng theo cấu hình hệ thống.'
      : retryContext && !selectedResource
        ? 'Chỉ gửi trích đoạn tài liệu.'
        : 'Chỉ gửi trích đoạn tệp đã chọn.';
  }
  function renderResourceSelection() {
    resourceSelection.hidden = !selectedResource;
    $('#resource-selection-name').textContent = selectedResource
      ? `Đang hỏi theo: ${selectedResource.file_name}` : '';
    $('#resource-selection-preview').hidden = !selectedResource;
  }
  function renderScenePanels() {
    const viewerOpen = !!resourceViewerState;
    const scene = $('.scene');
    scene.dataset.historyOpen = String(historyOpen);
    scene.dataset.viewerOpen = String(viewerOpen);
    $('.scene-tools').hidden = historyOpen || viewerOpen;
    $('.stage').hidden = historyOpen || viewerOpen;
    $('#history-panel').hidden = !historyOpen;
    $('#resource-viewer').hidden = !viewerOpen;
  }
  function setResourceViewerStatus(message,retry = null) {
    const status = $('#resource-viewer-status');
    status.replaceChildren(el('span','',message));
    if (retry) status.append(button('Thử lại','resource-picker-retry',retry));
    status.hidden = !message;
  }
  function closeResourcePreview(restoreFocus = true) {
    resourceViewerRequest++;
    if (resourceViewerObjectUrl) URL.revokeObjectURL(resourceViewerObjectUrl);
    resourceViewerObjectUrl = null;
    resourceViewerState = null;
    $('#resource-viewer-content').replaceChildren();
    $('#resource-viewer-file').textContent = '';
    setResourceViewerStatus('');
    renderScenePanels();
    const focusTarget = resourceViewerReturnFocus;
    resourceViewerReturnFocus = null;
    if (restoreFocus && focusTarget?.isConnected && !focusTarget.disabled)
      focusTarget.focus({preventScroll:true});
  }
  function sandboxedFrame(title,source) {
    const frame = el('iframe','resource-viewer-frame');
    frame.title = title;
    frame.setAttribute('sandbox','');
    frame.referrerPolicy = 'no-referrer';
    frame.srcdoc = source;
    return frame;
  }
  function safeDocumentMarkup(markup) {
    const parsed = new DOMParser().parseFromString(String(markup || ''),'text/html');
    const allowed = new Set(['P','H1','H2','H3','H4','H5','H6','STRONG','B','EM','I','U','S',
      'UL','OL','LI','BLOCKQUOTE','BR','HR','TABLE','THEAD','TBODY','TFOOT','TR','TH','TD']);
    const discarded = new Set(['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','FORM','SVG','MATH']);
    const copy = node => {
      if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent || '');
      if (node.nodeType !== Node.ELEMENT_NODE || discarded.has(node.tagName)) return null;
      if (!allowed.has(node.tagName)) {
        const fragment = document.createDocumentFragment();
        for (const child of node.childNodes) {
          const safe = copy(child);
          if (safe) fragment.append(safe);
        }
        return fragment;
      }
      const clean = document.createElement(node.tagName.toLowerCase());
      for (const child of node.childNodes) {
        const safe = copy(child);
        if (safe) clean.append(safe);
      }
      return clean;
    };
    const body = document.createElement('div');
    for (const child of parsed.body.childNodes) {
      const safe = copy(child);
      if (safe) body.append(safe);
    }
    return body.innerHTML;
  }
  function appendPreviewSections(sections,target) {
    const content = $('#resource-viewer-content'), matches = [];
    for (const section of sections || []) {
      const item = el('section','resource-viewer-section');
      item.dataset.previewLocator = String(section.locator || '');
      const heading = el('h3','',section.locator || 'Nội dung');
      const text = el('pre','resource-viewer-text',section.text || '');
      item.append(heading,text);
      if (target?.type === 'slide' && resourcePreviewTarget(section.locator)?.number === target.number) {
        item.classList.add('is-target');
        matches.push(item);
      }
      content.append(item);
    }
    if (!content.childElementCount) content.append(el('p','resource-viewer-empty','Tài liệu không có nội dung xem trước.'));
    matches[0]?.scrollIntoView({block:'start'});
  }
  function appendWorkbookPreview(sheets,target) {
    const content = $('#resource-viewer-content'), matches = [];
    const visibleSheets = (sheets || []).slice(0,30);
    for (const sheet of visibleSheets) {
      const section = el('section','resource-viewer-sheet');
      section.dataset.sheetName = String(sheet.name || '');
      const heading = el('h3','',sheet.name || 'Trang tính');
      const wrap = el('div','resource-viewer-table-wrap');
      const table = el('table','resource-viewer-table'), body = el('tbody');
      const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
      const maxColumns = Math.min(30,rows.reduce((maximum,row) => Math.max(maximum,Array.isArray(row) ? row.length : 0),0));
      for (const row of rows.slice(0,200)) {
        const tr = el('tr');
        for (const value of (Array.isArray(row) ? row : []).slice(0,maxColumns))
          tr.append(el('td','',String(value ?? '')));
        body.append(tr);
      }
      table.append(body);
      wrap.append(table);
      section.append(heading,wrap);
      if (rows.length > 200 || (Array.isArray(sheet.rows) && sheet.rows.some(row => row.length > 30)))
        section.append(el('p','resource-viewer-note','Đang hiển thị tối đa 200 dòng và 30 cột của trang tính này.'));
      if (target?.type === 'sheet' && String(sheet.name || '').toLocaleLowerCase('vi') === target.name.toLocaleLowerCase('vi')) {
        section.classList.add('is-target');
        matches.push(section);
      }
      content.append(section);
    }
    if ((sheets || []).length > visibleSheets.length)
      content.append(el('p','resource-viewer-note','Đang hiển thị 30 trang tính đầu tiên.'));
    if (!content.childElementCount) content.append(el('p','resource-viewer-empty','Không tìm thấy trang tính để xem trước.'));
    matches[0]?.scrollIntoView({block:'start'});
  }
  // Tải tệp qua bridge/db, bảo vệ bằng request epoch rồi render preview theo MIME/loại tệp.
  async function openResourcePreview(resource,target = null,trigger = null) {
    if (!resource || !uuid(resource.id) || !canInteract() || !scope?.context) return;
    closeResourcePreview(false);
    const request = ++resourceViewerRequest;
    const current = () => request === resourceViewerRequest && !!resourceViewerState;
    resourceViewerState = {resource:{id:resource.id,file_name:resource.file_name},target};
    resourceViewerReturnFocus = trigger || shadow.activeElement;
    renderScenePanels();
    $('#resource-viewer-file').textContent = resource.file_name;
    setResourceViewerStatus('Đang tải tệp an toàn từ kho tài liệu…');
    try {
      const info = await dbCall(EducMindDB.resourcePreviewFileInfo(resource.id));
      if (!current()) return;
      if (!info || info.id !== resource.id || info.kind !== 'FILE' || typeof info.storage_path !== 'string'
          || !info.storage_path || typeof info.file_name !== 'string' || !info.file_name) {
        throw new Error('Không tìm thấy tệp hoặc bạn không có quyền xem tệp này.');
      }
      const blob = await dbCall(EducMindDB.downloadResourceFile(info.storage_path));
      if (!current()) return;
      if (!(blob instanceof Blob) || !blob.size) throw new Error('Tệp tải về rỗng hoặc không đúng định dạng.');
      if (blob.size > 50 * 1048576) throw new Error('Tệp vượt quá giới hạn 50 MB để xem trước.');
      const file = new File([blob],info.file_name,{type:info.mime_type || blob.type || 'application/octet-stream'});
      const kind = resourcePreviewKind(info.file_name,file.type);
      if (kind === 'unsupported') throw new Error('Định dạng tệp này chưa có chế độ xem trước.');
      const content = $('#resource-viewer-content');
      content.replaceChildren();
      setResourceViewerStatus(kind === 'slides' || kind === 'text' ? 'Đang chuẩn bị nội dung xem trước…' : '');
      if (kind === 'pdf') {
        resourceViewerObjectUrl = URL.createObjectURL(blob);
        const frame = el('iframe','resource-viewer-frame pdf');
        frame.title = `PDF: ${info.file_name}`;
        frame.referrerPolicy = 'no-referrer';
        frame.src = `${resourceViewerObjectUrl}#page=${target?.type === 'page' ? target.number : 1}`;
        content.append(frame);
      } else if (kind === 'image') {
        resourceViewerObjectUrl = URL.createObjectURL(blob);
        const image = el('img','resource-viewer-media');
        image.alt = info.file_name;
        image.src = resourceViewerObjectUrl;
        content.append(image);
      } else if (kind === 'video' || kind === 'audio') {
        resourceViewerObjectUrl = URL.createObjectURL(blob);
        const media = el(kind,'resource-viewer-media' + (kind === 'audio' ? ' audio' : ''));
        media.controls = true;
        media.preload = 'metadata';
        if (kind === 'video') media.playsInline = true;
        media.src = resourceViewerObjectUrl;
        if (target?.type === 'time') media.addEventListener('loadedmetadata',() => {
          if (Number.isFinite(media.duration)) media.currentTime = Math.min(target.seconds,media.duration);
          else media.currentTime = target.seconds;
        },{once:true});
        content.append(media);
      } else if (kind === 'html') {
        const source = await file.text();
        if (!current()) return;
        content.append(sandboxedFrame(info.file_name,
          `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; object-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; img-src data: blob:; style-src 'unsafe-inline'; media-src data: blob:">${source}`));
      } else {
        const preview = await dbReadResourcePreview(file,message => {
          if (current()) setResourceViewerStatus(message);
        });
        if (!current()) return;
        if (preview.kind === 'spreadsheet') {
          appendWorkbookPreview(preview.sheets,target);
        } else if (preview.kind === 'document-html') {
          const markup = safeDocumentMarkup(preview.html);
          content.append(sandboxedFrame(info.file_name,
            `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; object-src 'none'; connect-src 'none'; img-src data:; style-src 'unsafe-inline'"><style>body{font:15px/1.6 system-ui,sans-serif;color:#20243a;margin:24px}table{border-collapse:collapse;max-width:100%}td,th{border:1px solid #ccd0dd;padding:6px;vertical-align:top}img{max-width:100%;height:auto}</style><main class="resource-viewer-document">${markup}</main>`));
        } else {
          appendPreviewSections(preview.sections,target);
        }
      }
      if (!current()) return;
      setResourceViewerStatus('');
    } catch (error) {
      if (!current()) return;
      console.error('Không mở được bản xem trước tài liệu Buddy:',error);
      setResourceViewerStatus(error?.message || 'Không thể tải bản xem trước tài liệu.',() => {
        void openResourcePreview(resource,target,resourceViewerReturnFocus);
      });
    }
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
  // Tải danh sách tài liệu được lập chỉ mục theo khóa lớp/môn và hủy kết quả cũ nếu ngữ cảnh đổi.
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
    if (!wide.matches && (panelOffsetX || panelOffsetY)) {
      panelOffsetX = panelOffsetY = 0;
      applyPanelOffset();
    }
    panel.hidden = !open;
    launcher.hidden = open;
    root.classList.toggle('docked',docked);
    tool($('#dock'),docked ? 'expand' : 'shrink',docked ? 'Phóng to' : 'Khôi phục cửa sổ nhỏ');
    if (open) unread(false);
    controls(); stage.view();
    const mode = open ? docked ? 'compact' : 'expanded' : 'hidden';
    if (host.hasAttribute('data-in-lms')) {
      panel.setAttribute('role',mode === 'expanded' ? 'dialog' : 'region');
      panel.removeAttribute('aria-modal');
    }
    bridge.onView?.(mode);
    scheduleSessionSave();
  }
  function minimize(focus = true) {
    open = false;
    display();
    if (focus && !host.hidden) launcher.focus({preventScroll:true});
  }
  function resume(large = false) {
    if (!canInteract()) return;
    open = true;
    if (large && docked) {
      docked = false;
      resetPanelDimensions();
      panelOffsetX = panelOffsetY = 0;
      applyPanelOffset();
    }
    display();
    if (!$('#welcome').hidden) void refreshSuggestions(true);
    (wide.matches ? question : panel).focus({preventScroll:true});
    log.scrollTop = log.scrollHeight;
  }
  function notice(text = '') {
    $('#notice').textContent = text;
    $('#notice').hidden = !text;
  }
  function renderPrompts(cards) {
    $('.prompts').replaceChildren(...cards.map(([symbol,label,text]) => {
      const prompt = button('','prompt',() => submit(text));
      const tile = el('span','tile'), arrow = icon('arrow');
      arrow.classList.add('arrow');
      tile.append(icon(symbol));
      prompt.append(tile,arrow,el('b','',label),el('small','',text));
      return prompt;
    }));
  }
  async function refreshSuggestions(force = false) {
    if (!scope?.context || scope.demo || typeof bridge.call !== 'function') return;
    const signature = JSON.stringify([scope.user,scope.teacher,scope.student,scope.admin,scope.context,scope.locked]);
    if (promptController && promptSignature === signature) return;
    if (!force && promptSignature === signature) return;
    promptController?.abort();
    const controller = new AbortController();
    promptController = controller;
    const sequence = ++promptSequence, requestId = crypto.randomUUID();
    promptSignature = signature;
    const status = $('#prompt-status');
    status.textContent = 'Đang cập nhật gợi ý theo dữ liệu hiện tại…';
    status.hidden = false;
    try {
      const response = await bridge.call('suggestions',{version:1,requestId,context:scope.context},controller.signal);
      if (controller.signal.aborted || promptSequence !== sequence || !scope
          || JSON.stringify([scope.user,scope.teacher,scope.student,scope.admin,scope.context,scope.locked]) !== signature) return;
      const ids = response?.suggestions;
      if (!only(response,['version','requestId','suggestions']) || response.version !== 1 || response.requestId !== requestId
          || !Array.isArray(ids) || ids.length < 1 || ids.length > 8
          || ids.some(id => typeof id !== 'string') || new Set(ids).size !== ids.length) {
        throw new Error('Dữ liệu gợi ý Buddy không đúng định dạng.');
      }
      const known = new Set(promptCatalog(scope).map(card => card.id));
      if (ids.some(id => !known.has(id))) throw new Error('Gợi ý Buddy chưa có câu hỏi được hỗ trợ.');
      const cards = prompts(scope,ids);
      if (cards.length !== ids.length) throw new Error('Không thể ghép gợi ý với câu hỏi Buddy.');
      renderPrompts(cards);
      promptSignature = signature;
      status.textContent = '';
      status.hidden = true;
    } catch (error) {
      if (controller.signal.aborted || promptSequence !== sequence || !scope) return;
      console.error('Không tải được gợi ý Buddy theo dữ liệu hiện tại:',error);
      renderPrompts(prompts(scope));
      if (promptController === controller) promptSignature = '';
      status.textContent = 'Không tải được gợi ý mới; đang hiển thị các câu hỏi gợi ý cơ bản.';
      status.hidden = false;
    } finally {
      if (promptController === controller) promptController = null;
    }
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
    renderPrompts(prompts(scope));
    $('#prompt-status').textContent = '';
    $('#prompt-status').hidden = true;
  }
  function setHistoryOpen(value) {
    historyOpen = !!value;
    renderScenePanels();
    $('#history-toggle').setAttribute('aria-expanded',String(historyOpen));
    $('#history-toggle').setAttribute('aria-pressed',String(historyOpen));
    if (historyOpen) void loadHistory();
    scheduleSessionSave();
  }
  // Xóa lịch sử cần xác nhận người dùng rồi cập nhật danh sách và hội thoại hiện tại.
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
  // Đồng bộ lịch sử máy chủ nhưng giữ lại các mục local chưa lưu thành công.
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
  function renderConversationTurns(turns) {
    log.replaceChildren();
    for (const turn of turns) {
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
  }
  function openHistory(item) {
    if (!canInteract()) return;
    reset();
    conversation = item;
    if (!Object.hasOwn(item,'synced')) item.synced = true;
    if (!Object.hasOwn(item,'pendingSaves')) item.pendingSaves = 0;
    historyReadOnly = item.context_key !== historyContextKey(scope);
    question.placeholder = historyReadOnly ? 'Mở đúng lớp và môn để tiếp tục hội thoại này…' : 'Cứ thoải mái hỏi Buddy…';
    $('#welcome').hidden = true;
    log.hidden = false;
    follow.hidden = true;
    renderConversationTurns(item.turns);
    if (historyReadOnly) notice('Hội thoại này thuộc lớp hoặc môn khác. Hãy mở đúng lớp và môn để tiếp tục.');
    $('#question').value = '';
    setHistoryOpen(false);
    controls();
    log.scrollTop = log.scrollHeight;
    scheduleSessionSave();
  }
  // Đưa lượt hội thoại vào hàng lưu nối tiếp; phiên chưa lưu được đánh dấu để hiển thị trạng thái.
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
  function reset(preserveSession = false) {
    if (!preserveSession) clearSessionState();
    closeResourcePreview(false);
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
  function hide(preserveSession = false) {
    if (preserveSession) saveSessionState();
    reset(preserveSession);
    promptController?.abort();
    promptController = null;
    promptSequence++;
    promptSignature = '';
    host.hidden = true;
    bridge.onView?.('hidden');
    owner = screen = scope = null;
    if (preserveSession) restoredSessionIdentity = null;
    open = false;
    docked = true;
    panelOffsetX = panelOffsetY = 0;
    applyPanelOffset();
    panel.hidden = true;
    $('#class-label').textContent = $('#greeting').textContent = $('.context').title = '';
    $('.prompts').replaceChildren();
    stage.halt();
    celebrated.clear();
  }
  // Đổi lớp/phiên/xem HS khác xóa toàn bộ. Vẽ lại cùng trang không động vào DOM của tin nhắn và nháp.
  // Đồng bộ khi bridge trả ngữ cảnh mới: reset theo người dùng/lớp, hoặc đánh stale theo revision.
  function sync() {
    const next = bridge.read();
    if (!next) { if (scope) hide(); return false; }
    const context = next.context;
    const who = JSON.stringify([next.user,next.teacher,context?.classId,context?.courseId,context?.studentId,next.session]);
    const where = JSON.stringify([context,next.locked,next.revision]);
    let restoreSavedState = false;
    if (!scope || who !== owner) {
      if (scope && next.user !== scope.user) { celebrated.clear(); blockedUntil = 0; }
      restoreSavedState = !owner;
      reset(restoreSavedState);
    } else if (screen !== where) {
      epoch++;
      cancel(); notice();
      follow.replaceChildren(); follow.hidden = true;
      for (const b of log.querySelectorAll('.choice')) { b.dataset.stale = ''; b.disabled = true; }
    }
    const update = !scope || owner !== who || screen !== where || scope.classLabel !== next.classLabel || scope.objectLabel !== next.objectLabel
      || scope.display !== next.display || scope.avatarUrl !== next.avatarUrl || scope.honorific !== next.honorific
      || scope.honorificConfigured !== next.honorificConfigured || scope.honorificIsDefault !== next.honorificIsDefault
      || scope.explainAI !== next.explainAI;
    scope = next; owner = who; screen = where;
    if (!scope.explainAI) aiFallbackEnabled = false;
    root.dataset.theme = scope.dark ? 'dark' : 'light';
    host.hidden = false;
    if (update) {
      welcome();
      if (restoreSavedState) restoreSessionState();
      display();
      if (!$('#welcome').hidden) void refreshSuggestions();
    }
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
  function citationCard(text,resource = null,target = null) {
    const source = el('div','reference'), marker = el('span','reference-icon');
    const copy = el('div','reference-copy');
    marker.append(icon('book'));
    copy.append(el('span','reference-label','Nguồn trích dẫn'),el('span','reference-detail',text));
    source.append(marker,copy);
    if (resource) {
      const preview = button(target ? 'Mở vị trí' : 'Xem tệp','reference-preview',() =>
        void openResourcePreview(resource,target,preview));
      preview.setAttribute('aria-label',target ? `Mở vị trí trích dẫn trong ${resource.file_name}`
        : `Xem trước ${resource.file_name}`);
      source.append(preview);
    }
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
  // Kết thúc một job: render phản hồi/citation/actions, câu hỏi tiếp theo và lưu lịch sử.
  function finish(reply,job) {
    const personalize = text => personalizeTeacherText(text,scope.honorific);
    if (reply.ref) refs = [...refs,reply.ref].slice(-4);
    if (job.resource) lastResourceQuestion = {
      text:job.text,choice:job.choice,resource:{...job.resource},aiFallback:job.aiFallback,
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
      body.append(citationCard(sourceText,parsedResource && job.resource ? job.resource : null,
        parsedResource ? resourcePreviewTarget(parsedResource.citation) : null));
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
    if (reply.retryable) follow.append(button('Thử lại','retry',() =>
      submit(job.text,job.choice,true,job.resource,job.aiFallback,job.previous?.question,job.previous?.answer)));
    else if (scope.context && !reply.failure) {
      for (const text of nextQuestions(reply,scope.teacher,scope.admin)) {
        follow.append(button(personalize(text),'',() =>
          submit(text,null,false,job.resource,!!(job.resource && job.aiFallback),
            job.resource ? job.text : null,job.resource ? reply.answer : null)));
      }
    }
    follow.hidden = !follow.childElementCount;
    if (job.text) void saveTurn(historyTurn({
      question:`${job.resource ? `@${job.resource.file_name} ` : ''}${job.text}`,
      answer,advice:personalize(reply.advice),explanation:personalize(reply.explanation),source:sourceText,
    }));
    if (!open) unread(true);
    controls(); scrollToReply(line);
    scheduleSessionSave();
  }
  // Hiển thị loading sau 200ms để tránh nhấp nháy với phản hồi rất nhanh.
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
  // Chuẩn hóa lỗi thành thông báo/offline, thiết lập backoff và bật nút thử lại khi phù hợp.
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
  // Tạo pending job và timeout: job chỉ hợp lệ nếu cùng object và epoch khi nhận phản hồi.
  function start(job,timeout = 14000) {
    notice();
    job.epoch = epoch;
    job.controller = new AbortController();
    job.deadline = setTimeout(() => failure(job,{code:'TIMEOUT'}),timeout);
    pending = job;
    follow.hidden = true;
    controls();
    stage.set('listening',true);
    scheduleSessionSave();
  }
  // Xác thực action với LMS rồi điều hướng; không cho điều hướng khi job hoặc quyền không hợp lệ.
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
      panelOffsetX = panelOffsetY = 0;
      applyPanelOffset();
      if (!wide.matches) minimize(false);
      else display();
      bridge.go(target.page,{...target.arg});
    } catch (e) { failure(job,e); }
  }
  // Luồng gửi: kiểm tra/cô lập local reply, tạo pending job, gọi bridge và hoàn tất trong epoch hiện tại.
  async function submit(raw,choice = null,retry = false,resource = null,forceAI = false,priorQuestion = null,priorAnswer = null) {
    const text = raw.normalize('NFC').trim();
    if (pending || !open || historyReadOnly || !text || [...text].length > 1500 || !canInteract()) return;
    if (choice && (!scope.context || !log.isConnected)) return;
    const targetResource = resource || selectedResource;
    const useAI = !!(targetResource && scope.explainAI === true && (aiFallbackEnabled || forceAI));
    const previous = targetResource && priorQuestion && priorAnswer
      ? {question:[...priorQuestion].slice(0,1500).join(''),answer:[...priorAnswer].slice(0,1600).join('')}
      : null;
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
      ...(previous ? {previous} : {}),
      user:el('div','message user-message',
        `${targetResource ? `@${targetResource.file_name} ` : ''}${choice ? `${text}\n${choice.label}` : text}`),
    };
    lastResourceQuestion = targetResource ? {
      text,choice,resource:{...targetResource},aiFallback:useAI,
    } : null;
    $('#welcome').hidden = true;
    log.hidden = false;
    question.value = '';
    selectedResource = null;
    closeResourcePicker();
    renderResourceSelection();
    log.append(job.user);
    start(job,43000);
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
        version:1,requestId,message:text,context,refs,
        ...(job.resource ? {resourceId:job.resource.id} : {}),
        ...(job.aiFallback ? {aiFallback:true,...(job.forceAI ? {forceAI:true} : {})} : {}),
        ...(job.previous ? {previous:job.previous} : {}),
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
    scheduleSessionSave();
  });
  question.addEventListener('click',() => {controls();scheduleSessionSave();});
  question.addEventListener('select',scheduleSessionSave);
  question.addEventListener('focus',scheduleSessionSave);
  question.addEventListener('blur',scheduleSessionSave);
  question.addEventListener('keyup',event => {
    if (['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) {
      controls();
      scheduleSessionSave();
    }
  });
  log.addEventListener('scroll',scheduleSessionSave,{passive:true});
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
  $('#resource-selection-preview').addEventListener('click',event => {
    if (selectedResource) void openResourcePreview(selectedResource,null,event.currentTarget);
  });
  $('#resource-viewer-close').addEventListener('click',() => closeResourcePreview());
  aiFallbackToggle.addEventListener('click',() => {
    if (pending || !canInteract() || scope?.explainAI !== true || aiFallbackRow.hidden) return;
    aiFallbackEnabled = !aiFallbackEnabled;
    const retry = !question.value.trim() && !selectedResource && lastResourceQuestion;
    updateAiFallbackToggle();
    if (aiFallbackEnabled && retry)
      void submit(retry.text,retry.choice,true,retry.resource,true);
    scheduleSessionSave();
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
    void refreshSuggestions(true);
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
  $('#dock').addEventListener('click',() => {
    docked = !docked;
    resetPanelDimensions();
    panelOffsetX = panelOffsetY = 0;
    applyPanelOffset();
    display();
  });
  launcher.addEventListener('click',() => resume());
  root.addEventListener('click',event => {if (event.target === root) minimize();});
  document.addEventListener('keydown',event => {
    if (!open || host.hidden || scope?.blocked || event.isComposing || event.key !== 'Escape') return;
    if (resourceViewerState) {
      event.preventDefault();
      event.stopPropagation();
      closeResourcePreview();
      return;
    }
    minimize();
  },{signal,capture:true});
  wide.addEventListener('change',display,{signal});
  window.addEventListener('offline',() => {
    if (!scope) return;
    if (pending) failure(pending,{code:'NETWORK'});
    else {stage.set('offline');controls();}
  },{signal});
  window.addEventListener('online',() => {
    if (stage.current === 'offline') {
      stage.set('welcome');
      if (!$('#welcome').hidden) void refreshSuggestions(true);
    }
    controls();
  },{signal});
  window.addEventListener('pagehide',() => hide(true),{signal});
  window.addEventListener('pageshow',event => { if (event.persisted) sync(); },{signal});
  sync();
  return {sync,hide,resume,reset,destroy(preserveSession = false) {
    hide(preserveSession);
    lifetime.abort();
    shadow.replaceChildren();
  }};
}
