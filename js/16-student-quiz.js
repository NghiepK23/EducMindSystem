/* EducMind · js/16-student-quiz.js
   Học sinh làm bài kiểm tra: lựa chọn đáp án, giao diện “đường đua”, bảng kết quả. */
/* S03: làm bài kiểm tra trực tuyến (câu hỏi mẫu sinh từ mục tiêu) */
const QOPT=['Mô tả đúng nội dung mục tiêu','Chỉ đúng một phần','Không liên quan đến mục tiêu'];
const qs=c=>c.qs||(c.qs=c.goals.map((g,j)=>({text:'Phát biểu nào đúng nhất về mục tiêu “'+g+'”?',ans:j%3,w:2,objs:[j]})).concat([{text:'Tình huống tổng hợp: vận dụng đồng thời hai mục tiêu đầu của lớp.',ans:1,w:2,objs:[0,1]}]));
const optsOf=q=>{const o=[];for(let k=0;k<3;k++)o[(k+q.ans)%3]=QOPT[k];return o};
function gradeAttempt(c,s){
  const cur=s.att.cur,Q=qs(c),al={};let tot=0,max=0;
  Q.forEach((q,qi)=>{const got=cur.a[qi]===q.ans?q.w:0;tot+=got;max+=q.w;q.objs.forEach(j=>{const x=al[j]||(al[j]=[0,0]);x[0]+=got/q.objs.length;x[1]+=q.w/q.objs.length})});
  const r=tot/max,before=s.mastery.slice();s.att.used++;s.att.last=r;s.att.cur=null;s.att.best=Math.max(s.att.best||0,r);
  if(s.att.real==null||r>s.att.real){s.att.real=r;Object.keys(al).forEach(k=>{const j=+k,sc=al[k][0]/al[k][1],e=s.ev[j].find(x=>x.key==='Q');if(e){e.s=sc;e.day=today}else s.ev[j].push({s:sc,day:today,src:'Bài tập',key:'Q'});recalcPair(s,j)})}
  recalcClass(c);
  LOG.unshift('Bài tập của '+s.name+' ('+c.id+') lượt '+s.att.used+': '+pct(r)+'%; mục tiêu: '+Object.keys(al).map(k=>pct(before[k])+'%→'+pct(s.mastery[k])+'%').join(', '));
  return r;
}
/* S04: kết quả */
function sResultsA(){
  const c=selected(),s=me(),si=c.students.indexOf(s),a0=s.att,off=a0.best==null?a0.last:a0.best;
  const rows=c.assignments.map((a,i)=>({a,i,deleted:false})).filter(x=>x.a.status==='Đã xuất bản')
    .concat(c.trash.filter(t=>t.ref).map(t=>({a:t.ref,i:c.assignments.indexOf(t.ref),deleted:true})))
    .filter(x=>x.a.subs&&x.a.subs[si]&&x.a.subs[si].has);
  const resultCard=({a,i,deleted})=>{const b=a.subs[si],score=b.score!=null,wait=!score;
    return `<article class='student-task-card student-result-card ${score?'is-graded':'is-waiting'}' id='result-${i}' tabindex='-1'><div class='student-task-head'><div class='student-task-type-icon' aria-hidden='true'>${a.kind==='QUIZ'?'✎':'▤'}</div><div class='student-task-title'><div class='student-task-eyebrow'><span>${a.kind==='QUIZ'?'Ai là triệu phú':'Bài nộp'}</span><span class='pill ${deleted?'plain':score?'good':'prog'}'>${deleted?'Đã xóa · chỉ đọc':score?'Đã chấm':'Đang chờ chấm'}</span></div><h3>${esc(a.name)}</h3>${a.desc?`<p>${esc(a.desc)}</p>`:''}</div>${score?`<div class='student-task-score'><span>Kết quả</span><b>${esc(b.score)}<small> / ${esc(a.max)}</small></b></div>`:`<div class='student-result-pending'>Chờ chấm</div>`}</div><div class='student-task-meta'><span><b>${a.kind==='QUIZ'?(a.qs||[]).length+' câu hỏi':'Bài nộp'}</b></span><span>Đã nộp ${esc(b.status==='LATE'?'trễ':'đúng hạn')}</span><span>${pTriesOf(b)}/${pMax(a,b)} lượt đã dùng</span></div>${b.text||b.file?`<div class='student-task-submission'><span class='student-task-submission-label'>Bài nộp</span><span>${esc(b.text||'Đã gửi bài')}${b.file?' · '+esc(typeof b.file==='string'?b.file:b.file.name||'tệp đính kèm'):''}</span></div>`:''}${score&&b.fb?`<div class='student-task-feedback'><b>Nhận xét</b><span>${esc(b.fb)}</span></div>`:''}${score?rubricResultHtml(b):''}${pHist(a,b)}${qaView(b,false)}${!deleted&&score&&i>=0?`<div class='student-result-actions'>${pRedoBtn(c,s,a,i)}</div>`:''}</article>`;
  };
  return `<section class='panel student-results-page' aria-labelledby='h-sr'><header class='student-results-header'><div><span class='student-page-eyebrow'>${esc(c.id)} · ${esc(c.topic||'Lớp học')}</span><h2 id='h-sr'>Kết quả bài tập</h2><p>Điểm, nhận xét và bài làm đã nộp của em. Mở “Xem bài làm” để xem từng câu.</p></div><div class='student-assignment-summary' aria-label='Tóm tắt kết quả'><div><b>${rows.length}</b><span>Đã nộp</span></div><div><b>${rows.filter(x=>x.a.subs[si].score==null).length}</b><span>Chờ chấm</span></div><div><b>${rows.filter(x=>x.a.subs[si].score!=null).length}</b><span>Đã có điểm</span></div></div></header>${rows.length?`<div class='student-result-list'>${rows.map(resultCard).join('')}</div>`:`<div class='student-task-empty'><span aria-hidden='true'>📊</span><h3>Chưa có bài nộp</h3><p>Các bài em nộp và kết quả chấm sẽ xuất hiện tại đây.</p></div>`}</section><section class='panel'><h2>Kết quả bài kiểm tra</h2>${a0.used?`<p style='margin:0'>${esc(c.quiz.name)}${c.quiz.deleted?' (đã xóa · chỉ đọc)':''}: đã làm ${a0.used}/${c.maxAtt} lượt · lượt gần nhất <b>${pct(a0.last)}%</b> · điểm chính thức <b>${pct(off)}%</b> (lượt cao nhất)</p>`:`<p class='muted' style='margin:0'>Em chưa làm bài kiểm tra nào.</p>`}</section>`;
}
