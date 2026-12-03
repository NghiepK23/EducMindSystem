/* EducMind · js/10-mastery-engine.js
   Tính lại mức nắm vững và lỗ hổng kiến thức từ bằng chứng học tập (US-H01). */
/* ===== US-H01: tính lại mức nắm vững, lỗ hổng ===== */
function recalcPair(s,j){
  const e=s.ev[j],g=s.gaps[j];let w=0,t=0;
  e.forEach(x=>{const k=Math.pow(.5,(today-x.day)/HL);w+=k*x.s;t+=k});
  const m=t?w/t:null;s.mastery[j]=m;
  if(m==null)return;
  if(g.status==='OPEN'){if(m>=T_CLOSE){g.status='RESOLVED';g.at=today}}
  else if(m<T_OPEN&&e.length>=2&&!(g.status==='DISMISSED'&&evSig(e)===g.sig)){g.status='OPEN';g.reason='Mức nắm vững '+pct(m)+'% với '+e.length+' bằng chứng'}
}
function recalcClass(c){c.scores=c.goals.map((_,j)=>{const v=c.students.map(s=>s.mastery[j]).filter(x=>x!=null);return v.length?mean(v):0})}
function attemptTable(c){
  return `<div class="tablewrap" style="margin-top:14px"><table><thead><tr><th scope="col">Học sinh</th><th scope="col">Lượt đã làm</th><th scope="col">Lượt gần nhất</th><th scope="col">Làm lại</th></tr></thead><tbody>${c.students.map(s=>`<tr><td class="student">${s.name}</td><td>${s.att.used}/${c.maxAtt}</td><td><b>${pct(s.att.last)}%</b></td><td>${s.att.used<c.maxAtt?'Còn '+(c.maxAtt-s.att.used)+' lượt':'Hết lượt'}</td></tr>`).join('')}</tbody></table></div>`;
}
