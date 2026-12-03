/* EducMind · js/05-helpers.js
   Hàm tiện ích dùng chung: lớp đang chọn, phần trăm, mức nắm vững, danh mục điều hướng, tiêu đề trang. */
/* ===== Hàm tiện ích ===== */
const selected=()=>{const v=visClasses();return v.find(c=>c.id===current)||v[0]};
const pct=v=>Math.round((v||0)*100);
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
const sAvg=s=>{const v=s.mastery.filter(x=>x!=null);return v.length?mean(v):0};
const avg=c=>mean(c.students.map(sAvg));
const openGaps=c=>c.students.flatMap(s=>s.gaps.map((g,j)=>({s,j,g})).filter(x=>x.g.status==='OPEN'));
const gaps=c=>c.goals.map((g,i)=>({g,i,m:c.scores[i],n:c.students.filter(s=>s.gaps[i].status==='OPEN').length})).filter(x=>x.n>0);
const needHelp=c=>c.students.filter(s=>s.mastery.some(v=>v!=null)&&sAvg(s)<.5);
/* Âm thanh cho trò chơi bài tập. Khởi tạo Web Audio chỉ sau thao tác người dùng
   để tránh bị trình duyệt chặn autoplay. */
const DbSfx = (() => {
  let context = null;
  let musicTimer = null;
  let enabled = true;
  try {
    enabled = localStorage.getItem('educmind.assignment.sound') !== 'off';
  } catch (_) {}

  function getContext() {
    if (!enabled) return null;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!context) context = new AudioContextClass();
    if (context.state === 'suspended') context.resume().catch(() => {});
    return context;
  }

  function tone(frequency, duration = 0.12, volume = 0.05, delay = 0) {
    const ctx = getContext();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  function stopAssignmentMusic() {
    if (musicTimer) clearInterval(musicTimer);
    musicTimer = null;
  }

  function startAssignmentMusic() {
    stopAssignmentMusic();
    if (!enabled) return;
    let step = 0;
    const notes = [523.25, 659.25, 783.99, 659.25];
    const play = () => {
      tone(notes[step % notes.length], 0.09, 0.025);
      step += 1;
    };
    play();
    musicTimer = setInterval(play, 900);
  }

  function playAssignment(kind) {
    if (!enabled) return;
    if (kind === 'right') {
      tone(523.25, 0.12, 0.06);
      tone(659.25, 0.12, 0.06, 0.12);
      tone(783.99, 0.16, 0.06, 0.24);
    } else if (kind === 'wrong') {
      tone(220, 0.18, 0.05);
      tone(174.61, 0.22, 0.05, 0.16);
    } else {
      tone(440, 0.08, 0.035);
    }
  }

  function toggleAssignment() {
    enabled = !enabled;
    try {
      localStorage.setItem('educmind.assignment.sound', enabled ? 'on' : 'off');
    } catch (_) {}
    if (!enabled) stopAssignmentMusic();
    return enabled;
  }

  return {
    get assignmentEnabled() { return enabled; },
    toggleAssignment,
    playAssignment,
    startAssignmentMusic,
    stopAssignmentMusic,
  };
})();
/* Mức nắm vững: <40% Cần ôn · 40–69% Đang tiến bộ · ≥70% Vững (như bản gốc) */
const tier=v=>v<.4?'need':v<.7?'prog':'good';
const TIER={need:{label:'Cần ôn',icon:'alert'},prog:{label:'Đang tiến bộ',icon:'trend'},good:{label:'Vững',icon:'check'}};
const tierPill=v=>{const t=tier(v);return `<span class="pill ${t}">${ic(TIER[t].icon,14)}${TIER[t].label}</span>`};
const bar=(v,cls,label)=>`<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct(v)}" aria-label="${label}"><span class="${cls||''}" style="width:${pct(v)}%"></span></div>`;
const NAV=[
 ['',[['dashboard','Tổng quan']]],
 ['',[['overview','Thư mục học tập']]],
 ['Bài tập & Chấm điểm',[['calendar','Lịch & việc cần làm'],['assignments','Bài tập & kiểm tra'],['grading','Chấm điểm & Kết quả']]],
 ['Đánh giá học tập',[['report','Báo cáo tiến bộ'],['mastery','Mức độ nắm vững'],['gaps','Lỗ hổng kiến thức'],['recommend','Gợi ý học tập']]],
 ['Quản lý',[['classes','Lớp học phụ trách'],['students','Học sinh'],['questions','Ngân hàng câu hỏi'],['data','Nhập / xuất dữ liệu']]]
];
/* Các trang độc lập (không nằm trong thư mục Chủ đề > Bài học) */
const navIcon={assignments:'navAsg',grading:'navGrade',report:'trend',data:'overview',questions:'questionBank',assessments:'exam'};
const STANDALONE_PAGES=['dashboard','calendar','report','data','classes','students','questions','assignments','grading','mastery','gaps','recommend'];
const TITLES={dashboard:'Tổng quan',calendar:'Lịch & việc cần làm',report:'Báo cáo tiến bộ',data:'Nhập / xuất dữ liệu',overview:'Thư mục học tập',classes:'Lớp học phụ trách',students:'Học sinh',questions:'Ngân hàng câu hỏi',lessons:'Bài học và mục tiêu',assignments:'Bài tập & kiểm tra',grading:'Chấm điểm & Kết quả',assessments:'Bài tập',mastery:'Mức độ nắm vững',gaps:'Lỗ hổng kiến thức',recommend:'Gợi ý học tập'};
const title=()=>{if(role==='S'&&page==='lessons'&&typeof stuLessonView!=='undefined'&&stuLessonView){const c=classes.find(x=>x.id===stuLessonView.cid),l=c&&c.lessonsData[stuLessonView.li];if(l)return l.name}return role==='T'&&!STANDALONE_PAGES.includes(page)?folderTitle():((role==='S'&&STT[page])||TITLES[page])};
function brandLogoHtml(){return `<div class='logo' aria-label='EducMind'><span class='logo-mark' aria-hidden='true'><svg viewBox='0 0 48 48' fill='none' xmlns='http://www.w3.org/2000/svg'><path d='M8.5 15.8c5.5-2.1 10.7-1.1 15.5 2.8 4.8-3.9 10-4.9 15.5-2.8v17.1c-5.5-2.1-10.7-1.1-15.5 2.8-4.8-3.9-10-4.9-15.5-2.8V15.8Z' fill='rgba(255,255,255,.16)' stroke='white' stroke-width='2.2' stroke-linejoin='round'/><path d='M24 18.6v17' stroke='white' stroke-width='2' stroke-linecap='round'/><path d='M13.8 22c2.9-.5 5.3.1 7.5 1.5M13.8 27.2c2.9-.5 5.3.1 7.5 1.5M34.2 22c-2.9-.5-5.3.1-7.5 1.5M34.2 27.2c-2.9-.5-5.3.1-7.5 1.5' stroke='white' stroke-width='1.7' stroke-linecap='round'/><path d='M34.6 7.6v5.8M31.7 10.5h5.8M40.5 15.2v3.6m-1.8-1.8h3.6' stroke='white' stroke-width='1.8' stroke-linecap='round'/></svg></span><span class='logo-word'><strong>Educ</strong><i>Mind</i></span></div>`}
