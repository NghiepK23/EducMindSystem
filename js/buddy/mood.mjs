import {el,icon,tool} from './view.mjs';

// Ánh xạ trạng thái hội thoại sang tư thế, biểu cảm và mô tả hiển thị của Buddy.
export const poses = {
  welcome: {label:'Chào hỏi', phrase:'Mình là Buddy!', status:'Sẵn sàng'},
  thinking: {label:'Suy nghĩ', phrase:'Để mình xem nhé…', status:'Đang suy nghĩ'},
  explain: {label:'Giảng bài', phrase:'Cùng tìm hiểu nhé!'},
  encourage: {label:'Động viên', phrase:'Mình luôn ở đây!'},
  celebrate: {label:'Ăn mừng', phrase:'Tuyệt vời quá!', status:'Chúc mừng'},
  listening: {label:'Lắng nghe', phrase:'Mình nghe đây!'},
  searching: {label:'Tra cứu', phrase:'Mình kiểm tra nhé…', status:'Đang tra cứu'},
  confused: {label:'Thắc mắc', phrase:'Mình hỏi thêm nhé?'},
  analyzing: {label:'Phân tích tiến độ', phrase:'Cùng xem kết quả!'},
  planning: {label:'Lập kế hoạch', phrase:'Từng bước một nhé!'},
  reminding: {label:'Nhắc nhở', phrase:'Sắp đến hạn rồi!'},
  guiding: {label:'Dẫn đường', phrase:'Mình chỉ đường nhé!'},
  empathizing: {label:'Đồng cảm', phrase:'Mình ở đây với em.'},
  apologizing: {label:'Xin lỗi, gặp sự cố', phrase:'Mình xin lỗi nhé!', status:'Gặp sự cố'},
  sleeping: {label:'Ngủ, tạm nghỉ', phrase:'Nghỉ một chút nhé…', status:'Tạm nghỉ'},
};
const states = {
  ...poses,
  hint:  {art:'explain', icon:'idea', label:'Gợi mở', phrase:'Thử nghĩ xem…'},
  waiting: {art:'listening', icon:'plan', label:'Chờ đợi', phrase:'Cứ từ từ nhé!'},
  thanks:  {art:'empathizing', icon:'heart', label:'Cảm ơn', phrase:'Rất vui được giúp!'},
  goodbye: {art:'welcome', icon:'hand', label:'Tạm biệt', phrase:'Hẹn gặp lại!'},
  gap:   {art:'analyzing', icon:'puzzle', label:'Phần cần ôn', phrase:'Cùng ôn lại nhé!'},
  guard:   {art:'guiding', icon:'shield', label:'Bảo vệ', phrase:'Mình sẽ giải thích.'},
  proud:   {art:'encourage', icon:'trophy', label:'Tự hào', phrase:'Em làm tốt lắm!'},
  ready:   {art:'encourage', icon:'rocket', label:'Sẵn sàng chinh phục', phrase:'Bắt đầu nhé!'},
  offline: {art:'apologizing', icon:'no-network', label:'Mất kết nối', phrase:'Chờ kết nối nhé!'},
  empty:   {art:'confused', icon:'empty-box', label:'Chưa có dữ liệu', phrase:'Chưa có kết quả.'},
  retry:   {art:'searching', icon:'gear', label:'Thử lại', phrase:'Mình thử lại nhé…'}
};
export const artFor = state => states[state].art || state;
export const artURL = state => new URL(`../../assets/buddy/art/${artFor(state)}.webp`, import.meta.url).href;

// Chọn biểu cảm ưu tiên trạng thái phản hồi, rồi mã nghiệp vụ, cuối cùng là ý định.
export function moodFor(reply,scope,celebrated) {
  if (reply.status && reply.status !== 'ok') {
    return {empty:'empty',clarify:'confused',refused:'guard',offline:'offline',partial:'apologizing'}[reply.status] || 'apologizing';
  }
  if (!scope.teacher && reply.intent === 'mastery' && reply.code === 'MASTERY_REACHED' && reply.ref?.objectiveId) {
    const event = `${scope.user}:${scope.context.courseId}:${reply.ref.objectiveId}`;
    if (celebrated.has(event)) return 'proud';
    celebrated.add(event);
    return 'celebrate';
  }
  if (reply.code === 'DUE_SOON' && reply.intent === 'work') return 'reminding';
  if (reply.code === 'OPEN_GAP') return 'gap';
  if (reply.mood) return reply.mood; // Chỉ nhận ở luồng tại chỗ, không phải từ API.
  const pose = {guide:'guiding',navigate:'guiding',study_plan:'planning',explain:'explain',unlock:'guiding',unknown:'welcome'};
  return pose[reply.intent] || 'analyzing';
}

// Chỉ đổi hình. Không gọi mạng, điều hướng, ghi nhận hoạt động LMS hay gửi câu đang gõ.
// Tạo sân khấu biểu cảm, quản lý idle/sleep/reduced-motion và xử lý confetti khi ăn mừng.
export function createStage($,signal,installPicker) {
  const root = $('.experience'), panel = $('#buddy'), stage = $('.performer');
  const question = $('#question'), confetti = $('.confetti'), motion = $('#motion');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let wait, sleep, paused = false, current = 'welcome', idle = '', preview = '', busy = false, showing = '';
  const actors = new Map();
  const picker = installPicker?.($,signal,name => {
    if (busy) return;
    preview = preview === name ? '' : name;
    refresh(true);
    restart();
  });
  function celebrate() {
    if (paused || reduced.matches || document.hidden || panel.hidden) return;
    const colors = ['#ffb538','#e76aa7','#20c5c9','#957dfa'];
    for (let i = 0; i < 24; i++) {
      const piece = el('i');
      piece.style.setProperty('--x', (i * 37 % 100) + '%');
      piece.style.setProperty('--drift', (i * 41 % 96 - 48) + 'px');
      piece.style.setProperty('--delay', (i * 83 % 440) + 'ms');
      piece.style.setProperty('--color',colors[i % colors.length]);
      piece.addEventListener('animationend',() => piece.remove(),{once:true});
      confetti.append(piece);
    }
  }
  function actor(art) {
    if (actors.has(art)) return actors.get(art);
    const container = el('div','actor');
    const img = el('img');
    img.alt = '';
    img.addEventListener('error',() => {
      container.hidden = true;
      if (container.classList.contains('active')) refresh();
    },{once:true});
    img.src = artURL(art);
    container.dataset.art = art;
    container.append(img);
    actors.set(art,container);
    stage.append(container);
    return container;
  }
  function refresh(burst = false,reveal = true) {
    const state = busy || current === 'offline' ? current : preview || idle || (question.value.trim() ? 'listening' : current);
    const meta = states[state], art = artFor(state);
    panel.dataset.mood = state;
    const label = preview ? 'Xem thử · ' + meta.label : meta.status || meta.label;
    if ($('.status').textContent !== label) {
      $('.status').textContent = label;
      if (meta.icon) $('.status').prepend(icon(meta.icon));
    }
    $('#phrase').textContent = meta.phrase;
    if (showing !== state) confetti.replaceChildren();
    showing = state;
    const selected = actor(art), active = selected.hidden ? actor('welcome') : selected;
    for (const item of actors.values()) item.classList.toggle('active',item === active && !item.hidden);
    stage.classList.toggle('no-art',active.hidden);
    if (burst && state === 'celebrate') celebrate();
    picker?.update(art,busy || current === 'offline',reveal);
  }
  function halt() {
    clearTimeout(wait); clearTimeout(sleep);
    confetti.replaceChildren();
  }
  function restart(event) {
    clearTimeout(wait); clearTimeout(sleep);
    if (idle) { idle = ''; refresh(false,!event?.target.closest('.expressions')); }
    if (panel.hidden || document.hidden || busy || preview || current === 'offline') return;
    if (question.value.trim()) wait = setTimeout(() => { idle = 'waiting'; refresh(); },6000);
    else if (current === 'apologizing') return;
    sleep = setTimeout(() => {
      if (current === 'celebrate') current = 'proud';
      idle = 'sleeping'; refresh();
    },60000);
  }
  function set(next,processing = false) {
    current = next;
    busy = processing;
    idle = preview = '';
    refresh(true);
    restart();
  }
  function view() {
    if (panel.hidden || document.hidden) {
      halt(); preview = '';
      if (current === 'celebrate') current = 'proud';
    }
    root.classList.toggle('suspended',document.hidden);
    refresh(); restart();
  }
  function animate() {
    const off = reduced.matches || paused;
    root.dataset.motion = off ? 'off' : 'on';
    motion.hidden = reduced.matches;
    if (off) confetti.replaceChildren();
    tool(motion,off ? 'play' : 'pause',off ? 'Bật chuyển động' : 'Tạm dừng chuyển động');
  }
  question.addEventListener('input',() => {
    if (current === 'celebrate') current = 'proud';
    preview = idle = '';
    refresh(); restart();
  });
  motion.addEventListener('click',() => { paused = !paused; animate(); });
  reduced.addEventListener('change',animate,{signal});
  for (const name of ['pointerdown','keydown','wheel','focusin']) panel.addEventListener(name,restart,{passive:true});
  document.addEventListener('visibilitychange',view,{signal});
  signal.addEventListener('abort',halt,{once:true});
  animate();
  return {set,view,halt,get current() {return current;}};
}
