/* EducMind · js/14-student-game-lobby.js
   Học sinh bắt đầu bài tập theo một lối chơi thống nhất. */
let gameLaunch=null;
function openAssignmentMode(ai){
  const returnPage=page==='results'?'results':'assignments';
  page='assignments';
  gameLaunch={type:'asg',ai,game:'millionaire',returnPage};render();window.scrollTo(0,0)
}
function cancelAssignmentMode(){const back=gameLaunch&&gameLaunch.returnPage||'assignments';gameLaunch=null;page=back;render();window.scrollTo(0,0)}
function startAssignmentGame(ai,game){
  const c=selected(),s=me(),a=c.assignments[ai],b=a.subs[c.students.indexOf(s)];
  if(!a||!asgIsQ(a)||game!=='millionaire'){toast('Không mở được trò chơi này cho bài tập.');return}
  const presentation='millionaire';
  gameLaunch=null;
  if(!b.redo)b.redo={qs:rdBuild(c,a),ans:{},miss:[],presentation,playMode:'solo',gameIndex:0,hp:3,feedback:{}};
  else{b.redo.presentation=presentation;b.redo.gameIndex=0;b.redo.miss=[];b.redo.playMode='solo';b.redo.feedback={}}
  DbSfx.startAssignmentMusic();
  workOpen(ai,presentation);
}
function toggleAssignmentGameSound(button){
  const on=DbSfx.toggleAssignment();
  button.setAttribute('aria-pressed',String(on));
  button.textContent=on?'🔊 Âm thanh: Bật':'🔇 Âm thanh: Tắt';
}
function millionaireIntroPage(c,a,ai){
  const questions=Array.isArray(a.qs)?a.qs:[];
  const objectives=objLabels(c).filter(o=>(a.objs||[]).includes(o.j))
    .sort((x,y)=>String(x.code||'').localeCompare(String(y.code||''),undefined,{numeric:true,sensitivity:'base'}));
  const objectiveSummary=objectives.length
    ?objectives.map(o=>esc(o.label)).join('<br>')
    :'Bài tập chưa gắn mục tiêu học tập.';
  return `<div class='assignment-game-layout'>
    <section class='panel millionaire-intro assignment-game-main' aria-labelledby='millionaire-mode-title'>
      <div class='millionaire-hero'>
        <span class='millionaire-kicker'>✦ NHIỆM VỤ HỌC TẬP · ${esc(questions.length)} CÂU · ${esc(a.max)} ĐIỂM</span>
        <h2 id='millionaire-mode-title'>Ai là triệu phú?</h2>
        <p><b>${esc(a.name)}</b> · Chốt đáp án cho từng câu, nhận phản hồi ngay và tiến từng bước tới câu cuối. Kết quả vẫn được ghi nhận cho bài tập này.</p>
      </div>
      <div class='assignment-game-content'>
        <div class='assignment-game-heading'>
          <div><h3>Sẵn sàng chinh phục?</h3><p>Âm thanh nền và hiệu ứng phản hồi sẽ phát khi bắt đầu.</p></div>
        </div>
        <div class='assignment-game-actions'>
          <button type='button' class='btn light' data-noicon='1' onclick='cancelAssignmentMode()'>Quay lại</button>
          <button type='button' class='btn light mini' data-noicon='1' aria-pressed='${DbSfx.assignmentEnabled}' onclick='toggleAssignmentGameSound(this)'>${DbSfx.assignmentEnabled?'🔊 Âm thanh: Bật':'🔇 Âm thanh: Tắt'}</button>
          <button type='button' class='btn millionaire-primary' data-noicon='1' onclick="startAssignmentGame(${ai},'millionaire')">Bắt đầu chơi ${ic('arrow',18)}</button>
        </div>
        <p class='assignment-game-privacy'>Mỗi câu chỉ được chốt một lần; câu trả lời và kết quả vẫn được lưu theo bài tập.</p>
      </div>
    </section>
    <aside class='panel assignment-game-aside' aria-labelledby='assignment-mission-title'>
      <h3 id='assignment-mission-title'>Mục tiêu học tập</h3>
      <div class='assignment-mission'>
        <span class='assignment-mission-icon' aria-hidden='true'>🎯</span>
        <div><span>${objectiveSummary}</span></div>
      </div>
    </aside>
  </div>`;
}
