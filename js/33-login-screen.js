/* EducMind · js/33-login-screen.js
   Màn hình đăng nhập (authHtml), ảnh nền đăng nhập và ảnh nền ứng dụng. */
const LOGIN_BG_KEY='educmind.login.background.v1';
const LOGIN_CARD_THEME_KEY='educmind.login-card.theme';
const DEFAULT_BACKGROUND_URL='assets/pictures/background.png';
let authBgOpen=false;
let loginAppearance={background:'',card_theme:'light'};
let loginAppearanceLoaded=false;
let loginAppearanceLoading=null;
let loginAppearanceLegacyMigrated=false;
let systemAppearanceChannel=null;
/* Các hàm lấy/trinh bày ảnh nền đăng nhập; cấu hình được quản lý riêng so với ảnh nền màn hình chính. */
function loginBgValue(){return loginAppearance.background||''}
function loginCardDarkEnabled(){return loginAppearance.card_theme==='dark'}
function applyLoginBackground(){
  const card=document.querySelector('.login');
  if(card)card.classList.toggle('login-dark',loginCardDarkEnabled());
  const el=document.querySelector('.login-wrap');if(!el)return;
  const src=loginBgValue();
  if(!src){
    el.style.backgroundImage='linear-gradient(135deg,rgba(11,22,40,.10),rgba(11,22,40,.02)),url("'+DEFAULT_BACKGROUND_URL+'")';
    el.style.backgroundPosition='center,center';
    el.style.backgroundSize='cover,cover';
    el.style.backgroundRepeat='no-repeat,no-repeat';
    return;
  }
  const escaped=src.replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/[\n\r]/g,'');
  el.style.backgroundImage='linear-gradient(135deg,rgba(11,22,40,.10),rgba(11,22,40,.02)),url("'+escaped+'")';
  el.style.backgroundPosition='center,center';el.style.backgroundSize='cover,cover';el.style.backgroundRepeat='no-repeat,no-repeat';
}
/* Dữ liệu giao diện chỉ được nhận khi đúng object và card_theme thuộc light/dark; ảnh giới hạn dung lượng. */
function validLoginAppearance(value){
  return value&&typeof value==='object'&&!Array.isArray(value)
    &&typeof value.background==='string'
    &&typeof value.card_theme==='string'
    &&['light','dark'].includes(value.card_theme)
    &&value.background.length<=6000000
    &&(!value.background||/^(https?:\/\/|data:image\/(jpeg|png|webp|gif);base64,)/i.test(value.background));
}
/* Dừng realtime trước khi đăng xuất hoặc chuyển tài khoản để tránh nhận sự kiện của lớp phiên cũ. */
function stopSystemAppearanceUpdates(){
  if(!systemAppearanceChannel)return;
  const channel=systemAppearanceChannel;
  systemAppearanceChannel=null;
  void supabaseClient.removeChannel(channel).catch(error=>console.error('Không thể dừng đồng bộ giao diện hệ thống:',error));
}
/* Đăng ký realtime cho sự kiện đổi giao diện hệ thống; admin thay đổi sẽ kích hoạt refresh của mọi tài khoản. */
function startSystemAppearanceUpdates(){
  stopSystemAppearanceUpdates();
  if(!dbActive()||!supabaseClient)return;
  systemAppearanceChannel=supabaseClient.channel(`system-appearance:${DB.me.id}`)
    .on('postgres_changes',{
      event:'*',schema:'public',table:'system_appearance_events',filter:'singleton=eq.true',
    },()=>refreshSystemAppearance())
    .subscribe(status=>{
      if(status==='CHANNEL_ERROR'||status==='TIMED_OUT') {
        console.error('Không thể đăng ký cập nhật giao diện toàn hệ thống:',status);
      }
    });
}
/* Tải lại preference và cả cấu hình đăng nhập khi hệ thống phát realtime thay đổi giao diện. */
async function refreshSystemAppearance(){
  try{
    await window.EducMindUserPreferences.refresh();
    await loadLoginAppearance({refresh:true});
    const savedTheme=window.EducMindUserPreferences.get('theme');
    THEME=savedTheme==='light'||savedTheme==='dark'?savedTheme:SYSTEM_THEME;
    applyTheme();
    applyLayer4Background();
    render();
  }catch(error){
    console.error('Không thể đồng bộ giao diện toàn hệ thống:',error);
    toast(`Không thể đồng bộ giao diện toàn hệ thống: ${backendErrorText(error)}`);
  }
}
function applyFirstLoginAppearance(){
  const screen=document.querySelector('.first-setup-screen');
  if(!screen)return;
  screen.classList.toggle('first-setup-login-dark',THEME==='dark');
  if(THEME==='dark'){
    screen.style.backgroundImage='none';
  }else{
    const personalBackground=firstLoginSetupRequired()?'':layer4BackgroundUrl(layer4BackgroundData());
    const globalBackground=layer4BackgroundUrl(loginBgValue());
    const background=personalBackground||globalBackground||new URL(DEFAULT_BACKGROUND_URL,document.baseURI).href;
    screen.style.backgroundImage=`linear-gradient(135deg,rgba(11,22,40,.10),rgba(11,22,40,.02)),url("${background}")`;
  }
  screen.style.backgroundPosition='center,center';
  screen.style.backgroundSize='cover,cover';
  screen.style.backgroundRepeat='no-repeat,no-repeat';
}
/* Chuyển lựa chọn giao diện cũ trong localStorage sang server một lần, sau đó xóa khóa cũ. */
async function migrateLegacyLoginAppearance(){
  if(loginAppearanceLegacyMigrated||!dbIsAdmin())return;
  let background=null,cardTheme=null;
  try{
    background=localStorage.getItem(LOGIN_BG_KEY);
    cardTheme=localStorage.getItem(LOGIN_CARD_THEME_KEY);
  }catch(error){
    console.warn('Không thể đọc tùy chọn màn hình đăng nhập cũ:',error);
    return;
  }
  if(background===null&&cardTheme===null){loginAppearanceLegacyMigrated=true;return}
  if(!loginAppearance.background&&loginAppearance.card_theme==='light'){
    const migratedBackground=background||'';
    const migratedTheme=cardTheme==='dark'?'dark':'light';
    await saveLoginAppearance(migratedBackground,migratedTheme);
  }
  try{
    localStorage.removeItem(LOGIN_BG_KEY);
    localStorage.removeItem(LOGIN_CARD_THEME_KEY);
  }catch(error){
    console.warn('Không thể xóa tùy chọn màn hình đăng nhập cũ:',error);
    return;
  }
  loginAppearanceLegacyMigrated=true;
}
/* Tải/làm mới cấu hình đăng nhập dùng chung; cộng gộp một promise để nhiều render không gọi trùng. */
async function loadLoginAppearance({migrateLegacy=false,refresh=false}={}){
  if(loginAppearanceLoading){
    await loginAppearanceLoading;
  }else if(!loginAppearanceLoaded||refresh){
    loginAppearanceLoading=(async()=>{
      const value=await dbCall(EducMindDB.loginAppearanceGet());
      if(!validLoginAppearance(value))throw new Error('Dữ liệu giao diện đăng nhập không hợp lệ.');
      loginAppearance={background:value.background,card_theme:value.card_theme};
      loginAppearanceLoaded=true;
      setSystemTheme(loginAppearance.card_theme);
      applyLoginBackground();
      applyLayer4Background();
    })();
    try{await loginAppearanceLoading}
    finally{loginAppearanceLoading=null}
  }
  if(migrateLegacy)await migrateLegacyLoginAppearance();
  return loginAppearance;
}
function loginBgStatus(message,id='login-bg-status'){const el=document.getElementById(id);if(el)el.textContent=message}
/* Điều khiển popup ảnh nền đăng nhập dành cho admin. */
function toggleLoginBgPanel(){
  const panel=document.getElementById('login-bg-panel'),btn=document.getElementById('login-bg-trigger');if(!panel)return;
  authBgOpen=!authBgOpen;panel.hidden=!authBgOpen;if(btn)btn.setAttribute('aria-expanded',String(authBgOpen));
}
function closeLoginBgPanel(){
  authBgOpen=false;
  const panel=document.getElementById('login-bg-panel'),btn=document.getElementById('login-bg-trigger');
  if(panel)panel.hidden=true;
  if(btn)btn.setAttribute('aria-expanded','false');
}
document.addEventListener('click',(event)=>{
  const target=event.target;
  if(!(target instanceof Element))return;
  if(authBgOpen&&!document.getElementById('login-bg-panel')?.contains(target)&&!document.getElementById('login-bg-trigger')?.contains(target))closeLoginBgPanel();
  if(layer4BgOpen&&!document.getElementById('app-bg-panel')?.contains(target)&&!target.closest('.settings-row-background'))closeLayer4BgPanel();
});
document.addEventListener('keydown',(event)=>{
  if(event.key!=='Escape')return;
  if(authBgOpen)closeLoginBgPanel();
  if(layer4BgOpen)closeLayer4BgPanel();
});
/* Lưu cấu hình toàn hệ thống và áp dụng ngay cho tài khoản admin đang xem. */
async function saveLoginAppearance(background,cardTheme=loginAppearance.card_theme){
  if(!dbIsAdmin())throw new Error('Chỉ quản trị viên mới có thể thay đổi giao diện mặc định toàn hệ thống.');
  const saved=await dbCall(EducMindDB.loginAppearanceSet(background,cardTheme));
  if(!validLoginAppearance(saved))throw new Error('Không xác nhận được giao diện đăng nhập đã lưu.');
  loginAppearance={background:saved.background,card_theme:saved.card_theme};
  loginAppearanceLoaded=true;
  window.EducMindUserPreferences?.clearAppearanceOverrides();
  setSystemTheme(loginAppearance.card_theme);
  applyLoginBackground();
  applyLayer4Background();
  updateLoginAppearanceControls();
  return true;
}
async function storeLoginBackground(value){
  try{
    await saveLoginAppearance(value);
    loginBgStatus('Ảnh nền đăng nhập dùng chung đã được cập nhật.');
    return true;
  }catch(error){
    console.error('Không lưu được ảnh nền đăng nhập dùng chung:',error);
    loginBgStatus(`Không lưu được ảnh nền: ${backendErrorText(error)}`);
    return false;
  }
}
/* Chuẩn hóa URL Pexels/Unsplash; Pexels mã trang được đổi sang URL ảnh CDN trực tiếp. */
function loginBgImageUrl(raw){
  const u=new URL(raw),host=u.hostname.toLowerCase();if(!['http:','https:'].includes(u.protocol))throw new Error('protocol');
  if((host==='pexels.com'||host.endsWith('.pexels.com'))&&!host.startsWith('images.')){
    const m=u.pathname.match(/-(\d+)\/?$/);if(!m)throw new Error('pexels-page');
    return 'https://images.pexels.com/photos/'+m[1]+'/pexels-photo-'+m[1]+'.jpeg?auto=compress&cs=tinysrgb&w=1920';
  }
  if((host==='unsplash.com'||host.endsWith('.unsplash.com'))&&!host.startsWith('images.'))throw new Error('unsplash-page');
  return u.href;
}
function applyLoginBgUrl(){
  const input=document.getElementById('login-bg-url'),raw=(input&&input.value||'').trim();if(!raw){loginBgStatus('Hãy dán liên kết ảnh trực tiếp.');return}
  let url;try{url=loginBgImageUrl(raw)}catch(e){
    loginBgStatus(e.message==='pexels-page'?'Không tìm thấy mã ảnh trong liên kết Pexels. Hãy dùng liên kết trang ảnh hoặc URL CDN trực tiếp.':e.message==='unsplash-page'?'Đây là link trang Unsplash, không phải tệp ảnh. Mở ảnh, nhấp phải và chọn “Sao chép địa chỉ hình ảnh”, rồi dán URL images.unsplash.com.':'Liên kết chưa hợp lệ. Hãy dùng URL công khai bắt đầu bằng http:// hoặc https://.');return
  }
  loginBgStatus('Đang kiểm tra ảnh…');const probe=new Image();probe.onload=()=>{storeLoginBackground(url)};
  probe.onerror=()=>loginBgStatus('Không tải được ảnh từ liên kết này (có thể đây là trang web, không phải ảnh, hoặc bản xem trước đang chặn mạng). Hãy dùng địa chỉ ảnh trực tiếp hoặc tải ảnh về rồi chọn “Tải ảnh lên”.');
  probe.src=url;
}
/* Nén ảnh nền đăng nhập xuống tối đa 1920×1200 và lưu dạng JPEG base64. */
function uploadLoginBg(file){
  if(!file)return;
  if(!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)){loginBgStatus('Hãy chọn ảnh PNG, JPG, WEBP hoặc GIF.');return}
  if(file.size>15*1024*1024){loginBgStatus('Ảnh tải lên cần nhỏ hơn 15 MB.');return}
  const reader=new FileReader();
  reader.onerror=()=>loginBgStatus('Không đọc được tệp ảnh.');
  reader.onload=()=>{const img=new Image();img.onerror=()=>loginBgStatus('Tệp này không phải ảnh hợp lệ.');img.onload=()=>{
    try{
      const maxW=1920,maxH=1200,scale=Math.min(1,maxW/img.naturalWidth,maxH/img.naturalHeight),
        w=Math.max(1,Math.round(img.naturalWidth*scale)),h=Math.max(1,Math.round(img.naturalHeight*scale)),
        canvas=document.createElement('canvas');
      canvas.width=w;canvas.height=h;
      const cx=canvas.getContext('2d');
      if(!cx)throw new Error('Canvas 2D không khả dụng.');
      cx.fillStyle='#fff';cx.fillRect(0,0,w,h);cx.drawImage(img,0,0,w,h);
      storeLoginBackground(canvas.toDataURL('image/jpeg',.84));
    }catch(error){console.error('Không thể xử lý ảnh nền đăng nhập:',error);loginBgStatus('Không thể xử lý ảnh này. Hãy thử PNG, JPG hoặc WEBP khác.')}
  };img.src=String(reader.result||'')};
  reader.readAsDataURL(file);
}
function updateLoginAppearanceControls(){
  const light=document.getElementById('login-card-theme-light');
  const dark=document.getElementById('login-card-theme-dark');
  if(light)light.setAttribute('aria-pressed',String(!loginCardDarkEnabled()));
  if(dark)dark.setAttribute('aria-pressed',String(loginCardDarkEnabled()));
}
async function setLoginCardTheme(theme){
  if(!['light','dark'].includes(theme))throw new Error('Chế độ thẻ đăng nhập không hợp lệ.');
  try{
    loginBgStatus('Đang lưu chế độ sáng/tối mặc định toàn hệ thống…');
    if(!loginAppearanceLoaded)await loadLoginAppearance();
    await saveLoginAppearance(loginAppearance.background,theme);
    loginBgStatus('Đã cập nhật chế độ sáng/tối mặc định toàn hệ thống.');
  }catch(error){
    console.error('Không lưu được chế độ sáng/tối mặc định toàn hệ thống:',error);
    loginBgStatus(`Không lưu được giao diện: ${backendErrorText(error)}`);
  }
}
function loginBackgroundControls(){
  const light=!loginCardDarkEnabled();
  return `<div class='login-appearance-admin-controls'>
    <div class='login-appearance-controls'>
      <div class='login-appearance-theme-control'>
        <span class='login-appearance-control-label'>Chế độ sáng/tối toàn hệ thống</span>
        <div class='settings-theme-btn login-appearance-theme-options' role='group' aria-label='Chế độ sáng tối mặc định toàn hệ thống'>
          <button type='button' class='settings-theme-option' id='login-card-theme-light' data-noicon='1' aria-label='Đặt chế độ sáng mặc định' title='Chế độ sáng' aria-pressed='${light}' onclick="setLoginCardTheme('light')">${ic('sun',18)}</button>
          <button type='button' class='settings-theme-option' id='login-card-theme-dark' data-noicon='1' aria-label='Đặt chế độ tối mặc định' title='Chế độ tối' aria-pressed='${!light}' onclick="setLoginCardTheme('dark')">${ic('moon',18)}</button>
        </div>
      </div>
      <div class='login-appearance-background-control'>
        <span class='login-appearance-control-label'>Hình nền toàn hệ thống</span>
        <button type='button' class='btn light login-bg-trigger' id='login-bg-trigger' aria-expanded='${authBgOpen}' aria-controls='login-bg-panel' onclick='toggleLoginBgPanel()'>Đổi hình nền chung</button>
      </div>
    </div>
    <section class='login-bg-panel login-bg-settings-panel' id='login-bg-panel' aria-labelledby='login-bg-title' ${authBgOpen?'':'hidden'}>
      <h3 id='login-bg-title'>Hình nền mặc định toàn hệ thống</h3>
      <p>Dán URL ảnh trực tiếp hoặc tải ảnh lên. Hình nền này dùng chung cho màn hình xác thực và màn hình chính khi tài khoản chưa đặt ảnh riêng.</p>
      <label for='login-bg-url'>Liên kết ảnh</label>
      <input id='login-bg-url' type='url' placeholder='https://images.unsplash.com/photo-…' inputmode='url' onkeydown='if(event.key==="Enter"){event.preventDefault();applyLoginBgUrl()}'>
      <div class='login-bg-links'>Tìm ảnh tại <a href='https://unsplash.com/' target='_blank' rel='noopener noreferrer'>Unsplash</a><a href='https://www.pexels.com/' target='_blank' rel='noopener noreferrer'>Pexels</a></div>
      <label for='login-bg-file'>Hoặc tải ảnh lên</label>
      <input id='login-bg-file' type='file' accept='image/png,image/jpeg,image/webp,image/gif' onchange='uploadLoginBg(this.files&&this.files[0]);this.value=""'>
      <div class='login-bg-panel-actions'>
        <button type='button' class='app-bg-default-btn' onclick="storeLoginBackground('')">Dùng nền hệ thống mặc định</button>
      </div>
    </section>
    <p id='login-bg-status' class='app-bg-status' role='status' aria-live='polite'></p>
  </div>`;
}
function loginAppearanceControls(){
  return `<div class='settings-row login-appearance-row'>
    <span class='settings-row-icon'>${ic('display',20)}</span>
    <div class='settings-row-copy'>
      <h2>Mặc định giao diện toàn hệ thống</h2>
      <p>Admin quản lý hình nền và chế độ sáng/tối cho toàn hệ thống. Mỗi khi admin thay đổi mặc định, theme và hình nền riêng hiện có của mọi tài khoản sẽ được thay bằng cấu hình mới; người dùng có thể tùy chỉnh lại sau đó.</p>
      ${loginBackgroundControls()}
    </div>
  </div>`;
}
/* Dựng cây màn hình xác thực theo authMode, đồng thời khôi phục giá trị đang nhập trên mỗi lần render. */
function authHtml(){
  document.title='Đăng nhập | EducMind';
  const logo=brandLogoHtml();
  const err=authErr?`<div class='notice' role='alert' style='background:var(--err-bg);color:var(--err-ink)'>${ic('alert',16)}<div>${h(authErr)}</div></div>`:'',msg=authMsg?`<div class='notice' role='status'>${ic('info',16)}<div>${h(authMsg)}</div></div>`:'';
  const back=`<button class='login-back-button' type='button' aria-label='Quay lại đăng nhập' title='Quay lại đăng nhập' onclick='goLogin()'><svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M15 18 9 12 15 6'/></svg></button>`;
  let b;
  if(authMode==='forgot')b=`<h1 id='pageTitle' tabindex='-1'>Quên mật khẩu</h1><p class='sub'>Nhập email để nhận mã đặt lại mật khẩu.</p>${err}<form onsubmit='doForgot();return false'><div class='field'><label for='em'>Email</label><input id='em' type='email' value="${h(authEmail)}" autocomplete='username' required></div><button class='btn' id='loginBtn' type='submit' ${backendBusy?'disabled':''}>${backendBusy?'Đang gửi…':'Gửi mã đặt lại'}</button></form>${back}`;
  else if(authMode==='verify-signup'||authMode==='verify-recovery'){
    const purpose=authMode==='verify-signup'?'signup':'recovery',heading=purpose==='signup'?'Xác nhận email':'Xác nhận đặt lại mật khẩu';
    b=`<h1 id='pageTitle' tabindex='-1'>${heading}</h1><p class='sub'>Nhập mã 6–10 chữ số trong thư gửi tới <b>${h(authEmail)}</b>. Kiểm tra cả thư rác nếu chưa thấy.</p>${msg}${err}<form onsubmit='verifyBackendCode("${purpose}");return false'><div class='field'><label for='auth-code'>Mã xác nhận</label><input id='auth-code' type='text' inputmode='numeric' autocomplete='one-time-code' pattern='[0-9]{6,10}' maxlength='10' required></div><button class='btn' id='loginBtn' type='submit' ${backendBusy?'disabled':''}>${backendBusy?'Đang xác nhận…':'Xác nhận mã'}</button></form><button class='btn light login-action-resend' type='button' onclick='resendBackendCode("${purpose}")' ${backendBusy?'disabled':''}>Gửi lại mã</button>${back}`;
  }
  else if(authMode==='signup')b=`<h1 id='pageTitle' tabindex='-1'>Tạo tài khoản</h1>${err}${msg}<form onsubmit='backendSignup();return false' novalidate><fieldset class='su-role'><legend>Tôi là</legend><label><input type='radio' name='su-role' value='STUDENT' onchange='signupRoleChanged(this.value)' ${authSignupRole!=='TEACHER'?'checked':''}><span>Học sinh</span></label><label><input type='radio' name='su-role' value='TEACHER' onchange='signupRoleChanged(this.value)' ${authSignupRole==='TEACHER'?'checked':''}><span>Giáo viên</span></label></fieldset><div class='field'><label for='su-name'>Họ và tên</label><input id='su-name' autocomplete='name' value="${h(authSignupName)}" required></div><div class='field'><label for='em'>Email</label><input id='em' type='email' value="${h(authEmail)}" autocomplete='email' required></div><div id='su-teacher-fields' class='su-teacher-fields' ${authSignupRole==='TEACHER'?'':'hidden'}><div class='field'><label for='su-class'>Lớp</label>${educmindClassPicker('su-class','teacher_class_name',authSignupClassName)}</div><div class='field'><label for='su-subject'>Môn học</label>${educmindSubjectSelect('su-subject','teacher_subject_name',authSignupSubject)}</div></div><div class='field'><label for='pw'>Mật khẩu</label><input id='pw' type='password' autocomplete='new-password' aria-describedby='pw-hint' required><div class='muted' id='pw-hint' style='font-size:.78rem'>Tối thiểu ${PW_MIN} ký tự.</div></div><div class='field'><label for='pw2'>Nhập lại mật khẩu</label><input id='pw2' type='password' autocomplete='new-password' required></div><button class='btn' type='submit' ${backendBusy?'disabled':''}>${backendBusy?'Đang tạo tài khoản…':'Tạo tài khoản'}</button></form>${back}`;
  else if(authMode==='reset')b=`<h1 id='pageTitle' tabindex='-1'>${backendInvitePasswordSetup?'Tạo mật khẩu tài khoản':'Đặt mật khẩu mới'}</h1><p class='sub'>${backendInvitePasswordSetup?'Tạo mật khẩu để hoàn tất kích hoạt tài khoản.':'Mật khẩu tối thiểu '+PW_MIN+' ký tự. Mã hoặc liên kết xác minh chỉ dùng được một lần.'}</p>${msg}${err}<form onsubmit='doReset();return false'><div class='field'><label for='np'>Mật khẩu mới</label><input id='np' type='password' autocomplete='new-password' required></div><div class='field'><label for='np2'>Nhập lại mật khẩu mới</label><input id='np2' type='password' autocomplete='new-password' required></div><button class='btn' id='loginBtn' type='submit' ${backendBusy?'disabled':''}>Lưu mật khẩu</button></form>${back}`;
  else{
    b=`<h1 id='pageTitle' tabindex='-1'>Đăng nhập</h1><p class='sub'>Đăng nhập bằng email và mật khẩu bạn đã đăng ký.</p>${msg}${err}<form onsubmit='doLogin();return false'><div class='field'><label for='em'>Email</label><input id='em' type='email' value="${h(authEmail)}" autocomplete='username' required></div><div class='field'><label for='pw'>Mật khẩu</label><input id='pw' type='password' autocomplete='current-password' required></div><div class='login-form-options'><button class='btn login-action-forgot' type='button' onclick='goForgot()'>Quên mật khẩu?</button></div><button class='btn login-primary' id='loginBtn' type='submit' ${backendBusy?'disabled':''}>${backendBusy?'Đang đăng nhập…':'Đăng nhập'}</button></form><div class='login-signup-prompt'><span>Chưa có tài khoản?</span><button class='btn login-action-signup' type='button' onclick='goSignup()'>Đăng ký<span aria-hidden='true'>▶</span></button></div>`;
  }
  app.innerHTML=`<main class='login-wrap${authMode==='signup'?' signup-mode':''}'><div class='login ${loginCardDarkEnabled()?'login-dark':''}'>${logo}${b}</div></main>`;
  applyLoginBackground();
  loadLoginAppearance().catch(error=>console.error('Không tải được giao diện đăng nhập dùng chung:',error));
  return true;
}
/* Nền riêng của layer 4, lưu theo tài khoản. */
let layer4BgOpen=false;
function layer4BackgroundData(){return window.EducMindUserPreferences?.get('background','')||''}
function layer4BackgroundUrl(value){
  if(/^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(value))return value;
  try{const url=new URL(value);if(url.protocol==='http:'||url.protocol==='https:')return url.href}catch(error){}
  return '';
}
function layer4BgStatus(message){const el=document.getElementById('app-bg-status');if(el){el.textContent=message;el.hidden=!message}}
function toggleLayer4BgPanel(event){
  if(event?.target?.closest?.('.app-bg-panel'))return;
  const panel=document.getElementById('app-bg-panel');if(!panel)return;
  layer4BgOpen=!layer4BgOpen;panel.hidden=!layer4BgOpen;
  document.querySelector('.settings-row-background')?.setAttribute('aria-expanded',String(layer4BgOpen));
}
function closeLayer4BgPanel(){
  layer4BgOpen=false;
  const panel=document.getElementById('app-bg-panel');
  if(panel)panel.hidden=true;
  document.querySelector('.settings-row-background')?.setAttribute('aria-expanded','false');
}
async function storeLayer4Background(value){
  try{
    await window.EducMindUserPreferences.set({background:value});
    applyLayer4Background();
    layer4BgStatus('Ảnh nền màn hình chính đã được cập nhật và lưu vào tài khoản.');
    return true;
  }catch(error){
    console.error('Không lưu được ảnh nền tài khoản:',error);
    layer4BgStatus(`Không lưu được ảnh nền vào tài khoản: ${backendErrorText(error)}`);
    return false;
  }
}
async function useDefaultLayer4Background(){
  if(!await storeLayer4Background(''))return;
  applyLayer4Background();
  const input=document.getElementById('app-bg-url');
  if(input)input.value='';
  layer4BgStatus('Đã chuyển sang hình nền mặc định toàn hệ thống.');
}
function applyLayer4BgUrl(){
  const input=document.getElementById('app-bg-url'),raw=(input&&input.value||'').trim();if(!raw){layer4BgStatus('Hãy dán liên kết ảnh trực tiếp.');return}
  let url;try{url=loginBgImageUrl(raw)}catch(e){
    layer4BgStatus(e.message==='pexels-page'?'Không tìm thấy mã ảnh trong liên kết Pexels. Hãy dùng liên kết trang ảnh hoặc URL CDN trực tiếp.':e.message==='unsplash-page'?'Đây là link trang Unsplash, không phải tệp ảnh. Hãy dùng URL ảnh images.unsplash.com.':'Liên kết chưa hợp lệ. Hãy dùng URL công khai bắt đầu bằng http:// hoặc https://.');return
  }
  layer4BgStatus('Đang kiểm tra ảnh…');const probe=new Image();probe.onload=()=>storeLayer4Background(url);
  probe.onerror=()=>layer4BgStatus('Không tải được ảnh từ liên kết này. Hãy dùng địa chỉ ảnh trực tiếp hoặc tải ảnh lên.');
  probe.src=url;
}
function layer4BackgroundFileError(code){
  return ({
    type:'Hãy chọn ảnh PNG, JPG, WEBP hoặc GIF.',
    size:'Ảnh tải lên cần nhỏ hơn 15 MB.',
    read:'Không đọc được tệp ảnh.',
    invalid:'Tệp này không phải ảnh hợp lệ.',
    process:'Không thể xử lý ảnh này. Hãy thử PNG, JPG hoặc WEBP khác.',
  })[code]||'Không thể xử lý ảnh này.';
}
/* Xử lý ảnh nền cá nhân với giới hạn 15 MB và giảm kích thước tối đa 1920×1200. */
function processLayer4BackgroundFile(file,onSuccess,onError){
  if(!file)return;
  if(!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)){onError('type');return}
  if(file.size>15*1024*1024){onError('size');return}
  const reader=new FileReader();
  reader.onerror=()=>onError('read');
  reader.onload=()=>{
    const img=new Image();
    img.onerror=()=>onError('invalid');
    img.onload=()=>{
      let data;
      try{
        const maxW=1920,maxH=1200,scale=Math.min(1,maxW/img.naturalWidth,maxH/img.naturalHeight),
          w=Math.max(1,Math.round(img.naturalWidth*scale)),h=Math.max(1,Math.round(img.naturalHeight*scale)),
          canvas=document.createElement('canvas');
        canvas.width=w;canvas.height=h;
        const cx=canvas.getContext('2d');
        if(!cx)throw new Error('Canvas 2D không khả dụng.');
        cx.fillStyle='#fff';cx.fillRect(0,0,w,h);cx.drawImage(img,0,0,w,h);
        data=canvas.toDataURL('image/jpeg',.84);
      }catch(error){console.error('Không thể xử lý ảnh nền:',error);onError('process');return}
      onSuccess(data);
    };
    img.src=String(reader.result||'');
  };
  reader.readAsDataURL(file);
}
function uploadLayer4Bg(file){
  processLayer4BackgroundFile(file,storeLayer4Background,code=>layer4BgStatus(layer4BackgroundFileError(code)));
}
function layer4BackgroundControls(){
  return `<div class='app-bg-controls'>
    <section class='app-bg-panel' id='app-bg-panel' aria-labelledby='app-bg-title' ${layer4BgOpen?'':'hidden'}>
      <h2 id='app-bg-title'>Ảnh nền màn hình chính</h2>
      <details class='db-info app-bg-info'>
        <summary aria-label='Thông tin ảnh nền' title='Thông tin ảnh nền'>${ic('info',18)}</summary>
        <div class='db-info-popover' role='note'>Ảnh riêng được lưu trong tài khoản và đồng bộ trên các thiết bị. Nếu chưa đặt ảnh riêng, màn hình chính dùng mặc định toàn hệ thống của admin.</div>
      </details>
      <label for='app-bg-url'>Liên kết ảnh</label>
      <input id='app-bg-url' type='url' placeholder='https://images.unsplash.com/photo-…' inputmode='url' onkeydown='if(event.key==="Enter"){event.preventDefault();applyLayer4BgUrl()}'>
      <div class='app-bg-links'>Tìm ảnh tại <a href='https://unsplash.com/' target='_blank' rel='noopener noreferrer'>Unsplash</a><a href='https://www.pexels.com/' target='_blank' rel='noopener noreferrer'>Pexels</a></div>
      <div class='app-bg-file-row'>
        <input class='app-bg-file-input' id='app-bg-file' type='file' accept='image/png,image/jpeg,image/webp,image/gif' onchange='uploadLayer4Bg(this.files&&this.files[0]);this.value=""'>
        <label class='app-bg-file-label' for='app-bg-file'>${ic('upload',16)} Chọn ảnh từ thiết bị</label>
        <button type='button' class='app-bg-default-btn' onclick='useDefaultLayer4Background()'>Dùng hình nền mặc định hệ thống</button>
      </div>
      <p id='app-bg-status' class='app-bg-status' role='status' aria-live='polite' hidden></p>
    </section>
  </div>`;
}
/* Ưu tiên ảnh cá nhân; nếu trống thì dùng mặc định toàn hệ thống, cuối cùng dùng ảnh background.png. */
function applyLayer4Background({systemDefault=false}={}){
  const appRoot=document.getElementById('app');
  if(!appRoot)return;
  const layout=appRoot.querySelector('.layout');
  if(layout){
    layout.style.removeProperty('background-image');
    layout.style.removeProperty('background-size');
    layout.style.removeProperty('background-position');
    layout.style.removeProperty('background-repeat');
    layout.style.removeProperty('--layer4-bg-image');
  }
  const personalBackground=systemDefault?'':layer4BackgroundUrl(layer4BackgroundData());
  const globalBackground=layer4BackgroundUrl(loginBgValue());
  const src=personalBackground||globalBackground||new URL(DEFAULT_BACKGROUND_URL,document.baseURI).href;
  appRoot.style.setProperty('--layer4-bg-image',`url("${src}")`);
}
