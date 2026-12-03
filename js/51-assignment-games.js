/* EducMind · js/51-assignment-games.js
   Giao diện duy nhất “Ai là triệu phú” khi làm bài tập câu hỏi. */
function millionaireAnswerState(q,v){
  if(!q)return 'Hãy chọn câu trả lời.';
  if(q.type==='MULTIPLE_CHOICE')return Array.isArray(v)&&v.length?v.length+' phương án đã chọn':'Chưa chọn phương án nào';
  if(q.type==='SHORT_ANSWER'||q.type==='ESSAY')return String(v||'').trim()?'Đã nhập câu trả lời':'Chưa nhập câu trả lời';
  return v==null?'Chưa chọn đáp án':'Đã chọn một đáp án';
}
function millionaireOptions(opts,value,multi,qi,handler,disabled){
  return `<div class='millionaire-options'>${opts.map((o,oi)=>{
    const on=multi?(Array.isArray(value)&&value.includes(oi)):value===oi;
    return `<button type='button' class='millionaire-choice ${on?'selected':''}' ${disabled?'disabled':''} aria-pressed='${on}' onclick='${handler}(${qi},${oi})'><span class='millionaire-key'>${String.fromCharCode(65+oi)}</span><span class='millionaire-option-text'>${esc(o)}</span><span class='millionaire-check' aria-hidden='true'>${on?'✓':'+'}</span></button>`;
  }).join('')}</div>`;
}
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.repeat||e.altKey||e.ctrlKey||e.metaKey||!redo||!document.getElementById('rd-top'))return;
  if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
  const target=e.target,field=target&&target.closest&&target.closest('input,textarea,select,[contenteditable="true"]');
  if(field)return;
  if(target&&target.closest&&target.closest('a,button')&&!target.closest('#rd-top'))return;
  const R=rdR(),dir=e.key==='ArrowLeft'?-1:1;
  const i=R&&Number.isInteger(R.gameIndex)?R.gameIndex:0,q=R&&R.qs[i];
  if(!R||!q||dir<0&&i===0)return;
  const willRender=dir<0||!!(R.feedback||{})[i];
  e.preventDefault();if(willRender)focusId='rd-top';
  millionaireMove(dir);
});
function millionaireSet(qi,v){const R=rdR();if(!R)return;delete (R.feedback||{})[qi];rdSet(qi,v);const el=document.getElementById('millionaire-answer-status');if(el)el.textContent=millionaireAnswerState(R.qs[qi],v)}
function millionaireChoose(qi,oi){millionaireSet(qi,oi);render()}
function millionaireToggle(qi,oi){const R=rdR();if(!R)return;const id=R.qs[qi].id,r=R.ans[id]||[];R.ans[id]=r.includes(oi)?r.filter(x=>x!==oi):r.concat([oi]);delete (R.feedback||{})[qi];rdTouch(qi);render()}
function millionaireCheck(){
  const c=redo&&redo.c,R=rdR();if(!R)return;const qi=R.gameIndex||0,q=R.qs[qi],v=R.ans[q.id];
  if(!rdAnswered(q,v)){toast('Chọn hoặc nhập câu trả lời trước khi kiểm tra.');return}
  R.feedback=R.feedback||{};if(R.feedback[qi])return;const source=qOf(c,q.id);
  if(!source||!isObj(source)){R.feedback[qi]={kind:'manual',ok:null,text:'Câu trả lời đã lưu; giáo viên sẽ chấm câu này.'};DbSfx.playAssignment('click')}
  else{const ok=autoScore(source,1,v)===1;const answer=source.ans==null?'':q.type==='MULTIPLE_CHOICE'?[].concat(source.ans).map(i=>source.opts[i]).join(' · '):source.opts&&source.opts[source.ans]!=null?source.opts[source.ans]:String(source.ans);R.feedback[qi]={kind:'auto',ok,text:source.explain||'Hãy xem lại mục tiêu liên quan rồi thử tiếp.',answer};DbSfx.playAssignment(ok?'right':'wrong')}
  render();
}
function millionaireMove(dir){const R=rdR();if(!R)return;const i=Number.isInteger(R.gameIndex)?R.gameIndex:0;if(dir<0){R.gameIndex=Math.max(0,i-1);render();return}if(!R.feedback||!R.feedback[i]){toast('Kiểm tra câu này để chốt câu trả lời trước khi tiếp tục.');return}if(i>=R.qs.length-1){rdSubmit();return}R.gameIndex=i+1;render()}
function examMillionaireHtml(c,a,b,R,first,pv,prev,tw,tot,done){
  if(!tot)return `<section class='${pv?'':'panel'}'><h2>Ai là triệu phú?</h2><div class='empty'>Bài chưa có câu hỏi.</div></section>`;
  if(!Number.isInteger(R.gameIndex))R.gameIndex=0;R.gameIndex=Math.max(0,Math.min(tot-1,R.gameIndex));R.feedback=R.feedback||{};
  const qi=R.gameIndex,q=R.qs[qi],v=R.ans[q.id],fb=R.feedback[qi];let streak=0;
  for(let j=0;j<=qi;j++){const z=R.feedback[j];if(z&&z.ok)streak++;else if(z&&z.ok===false)streak=0}
  const locked=!!fb;let answer='';
  if(q.type==='MULTIPLE_CHOICE')answer=millionaireOptions(q.opts,v,true,qi,'millionaireToggle',pv||locked);
  else if(q.type==='SHORT_ANSWER')answer=`<input class='millionaire-text' ${pv||locked?'disabled':''} value='${esc(v||'')}' oninput='millionaireSet(${qi},this.value)' aria-label='Câu trả lời câu ${qi+1}'>`;
  else if(q.type==='ESSAY')answer=`<textarea class='millionaire-textarea' rows='4' ${pv||locked?'disabled':''} oninput='millionaireSet(${qi},this.value)' aria-label='Câu trả lời câu ${qi+1}'>${esc(v||'')}</textarea>`;
  else answer=millionaireOptions(q.opts,v,false,qi,'millionaireChoose',pv||locked);
  const feedback=!fb?'':fb.kind==='manual'?`<div class='millionaire-feedback neutral' role='status'><b>📮 Đã ghi nhận câu trả lời</b><p>${esc(fb.text)}</p></div>`:fb.ok?`<div class='millionaire-feedback success' role='status'><b>✨ Chính xác! Em đã vượt qua câu hỏi.</b><p>${esc(fb.text)}</p></div>`:`<div class='millionaire-feedback miss' role='status'><b>✗ Chưa chính xác. Hãy ghi nhớ cho lần sau nhé.</b><p><strong>Đáp án phù hợp:</strong> ${esc(fb.answer||'')}</p><p>${esc(fb.text)}</p></div>`;
  const submitLabel=first?'Nộp bài':'Nộp lại';
  const buttons=pv?'':`<div class='millionaire-nav'><button type='button' class='btn light' data-noicon='1' onclick='millionaireMove(-1)' ${qi===0?'disabled':''}>${ic('arrowLeft',18)}<span>Câu trước</span></button><span class='game-keyboard-help'><kbd>←</kbd> <kbd>→</kbd> chuyển câu</span><button type='button' class='btn light' onclick='rdPause()'>Tạm dừng</button>${fb?`<button type='button' class='btn millionaire-next' data-noicon='1' onclick='millionaireMove(1)'>${qi===tot-1?submitLabel:'Câu tiếp theo'} ${ic('arrow',18)}</button>`:`<button type='button' class='btn millionaire-next' data-noicon='1' onclick='millionaireCheck()'>Chốt đáp án ⚡</button>`}</div>`;
  return `<section class='panel millionaire-game' ${pv?'':`id='rd-top' tabindex='-1'`} aria-labelledby='millionaire-title'><div class='millionaire-banner'><div class='row between'><div class='millionaire-kicker'>${pv?'MẪU GIAO DIỆN':'AI LÀ TRIỆU PHÚ? · LƯỢT '+(pTriesOf(b)+1)+'/'+pMax(a,b)}</div>${pv?'':`<button type='button' class='btn light mini' data-noicon='1' aria-pressed='${DbSfx.assignmentEnabled}' onclick='toggleAssignmentGameSound(this)'>${DbSfx.assignmentEnabled?'🔊 Âm thanh: Bật':'🔇 Âm thanh: Tắt'}</button>`}</div><div class='millionaire-top'><div><h2 id='millionaire-title'>💰 Ai là triệu phú?</h2><p>${esc(a.name)} · Chốt đáp án từng câu và nhận phản hồi ngay. Kết quả bài tập vẫn được lưu như bình thường.</p></div><div class='millionaire-streak'><b>${streak}</b><span>ĐÚNG LIÊN TIẾP</span></div></div><div class='millionaire-progress'><span style='width:${tot?Math.round(done/tot*100):0}%'></span></div><div class='millionaire-progress-label'>Câu ${qi+1} / ${tot} · đã chốt ${done}/${tot}</div></div><div class='millionaire-content'>${prev?`<p class='muted'>${prev}</p>`:''}<div class='millionaire-q-label'>CÂU HỎI ${String(qi+1).padStart(2,'0')} <span>${q.w} điểm</span></div><h3>${esc(q.content)}</h3>${answer}<div class='millionaire-answer-status' id='millionaire-answer-status' aria-live='polite'>${millionaireAnswerState(q,v)}</div>${feedback}${buttons}<p class='millionaire-note'>Mỗi câu chỉ được chốt một lần. Câu trả lời và kết quả vẫn được lưu trong Kết quả học tập.</p></div></section>`;
}
