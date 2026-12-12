/* EducMind · js/33-login-screen.js
   Màn hình đăng nhập (authHtml), ảnh nền đăng nhập và ảnh nền ứng dụng. */
const LOGIN_BG_KEY='educmind.login.background.v1';
const DEFAULT_BACKGROUND_URL='assets/pictures/background.png';
let authBgOpen=false;
function loginBgValue(){try{return localStorage.getItem(LOGIN_BG_KEY)||''}catch(e){return ''}}
function applyLoginBackground(){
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
function loginBgStatus(message){const el=document.getElementById('login-bg-status');if(el)el.textContent=message}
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
function storeLoginBackground(value){
  try{localStorage.setItem(LOGIN_BG_KEY,value);applyLoginBackground();loginBgStatus('Nền đăng nhập đã được cập nhật và lưu trên thiết bị này.');return true}
  catch(e){loginBgStatus('Không lưu được ảnh nền. Hãy dùng ảnh nhỏ hơn hoặc giải phóng dung lượng trình duyệt.');return false}
}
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
function uploadLoginBg(file){
  if(!file)return;if(!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)){loginBgStatus('Hãy chọn ảnh PNG, JPG, WEBP hoặc GIF.');return}
  if(file.size>15*1024*1024){loginBgStatus('Ảnh tải lên cần nhỏ hơn 15 MB.');return}
  const reader=new FileReader();reader.onerror=()=>loginBgStatus('Không đọc được tệp ảnh.');
  reader.onload=()=>{const img=new Image();img.onerror=()=>loginBgStatus('Tệp này không phải ảnh hợp lệ.');img.onload=()=>{
    try{const maxW=1920,maxH=1200,scale=Math.min(1,maxW/img.naturalWidth,maxH/img.naturalHeight),w=Math.max(1,Math.round(img.naturalWidth*scale)),h=Math.max(1,Math.round(img.naturalHeight*scale)),canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const cx=canvas.getContext('2d');cx.fillStyle='#fff';cx.fillRect(0,0,w,h);cx.drawImage(img,0,0,w,h);storeLoginBackground(canvas.toDataURL('image/jpeg',.84))}
    catch(e){loginBgStatus('Không thể xử lý ảnh này. Hãy thử PNG, JPG hoặc WEBP khác.')}
  };img.src=String(reader.result||'')};reader.readAsDataURL(file)
}
function loginBackgroundControls(){return `<div class='login-bg-controls'><button type='button' class='login-bg-trigger' id='login-bg-trigger' aria-expanded='${authBgOpen}' aria-controls='login-bg-panel' onclick='toggleLoginBgPanel()'><span aria-hidden='true'>▧</span> Đổi ảnh nền</button><section class='login-bg-panel' id='login-bg-panel' aria-labelledby='login-bg-title' ${authBgOpen?'':'hidden'}><h2 id='login-bg-title'>Ảnh nền đăng nhập</h2><p>Dán URL ảnh trực tiếp, sau đó nhấn Enter để áp dụng. Với Unsplash hoặc Pexels, hãy dùng liên kết ảnh trực tiếp. Có thể tải ảnh PNG, JPG, WEBP hoặc GIF.</p><label for='login-bg-url'>Liên kết ảnh</label><input id='login-bg-url' type='url' placeholder='https://images.unsplash.com/photo-…' inputmode='url' onkeydown='if(event.key==="Enter"){event.preventDefault();applyLoginBgUrl()}'><div class='login-bg-links'>Tìm ảnh tại <a href='https://unsplash.com/' target='_blank' rel='noopener noreferrer'>Unsplash</a><a href='https://www.pexels.com/' target='_blank' rel='noopener noreferrer'>Pexels</a></div><label for='login-bg-file'>Hoặc tải ảnh lên</label><input id='login-bg-file' type='file' accept='image/png,image/jpeg,image/webp,image/gif' onchange='uploadLoginBg(this.files&&this.files[0]);this.value=""'></section></div>`}
const LOGIN_CARD_THEME_KEY='educmind.login-card.theme';
function loginCardDarkEnabled(){try{return localStorage.getItem(LOGIN_CARD_THEME_KEY)==='dark'}catch(e){return false}}
function loginCardThemeIcon(dark){return dark?`<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><circle cx='12' cy='12' r='4'/><path d='M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42'/></svg>`:`<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M20.8 13A8.5 8.5 0 0 1 11 3.2 8.7 8.7 0 1 0 20.8 13Z'/><path d='M16.5 3.5v3m-1.5-1.5h3'/></svg>`}
function loginCardThemeButton(){const dark=loginCardDarkEnabled();return `<button type='button' class='login-theme-toggle' id='login-card-theme-toggle' aria-label='${dark?'Bật chế độ sáng':'Bật chế độ tối'} riêng cho thẻ đăng nhập' title='${dark?'Bật chế độ sáng':'Bật chế độ tối'} cho thẻ đăng nhập' aria-pressed='${dark}' onclick='toggleLoginCardTheme()'>${loginCardThemeIcon(dark)}</button>`}
function toggleLoginCardTheme(){
  const card=document.querySelector('.login'),btn=document.getElementById('login-card-theme-toggle');if(!card)return;
  const dark=!card.classList.contains('login-dark');card.classList.toggle('login-dark',dark);
  try{localStorage.setItem(LOGIN_CARD_THEME_KEY,dark?'dark':'light')}catch(e){}
  if(btn){btn.setAttribute('aria-pressed',String(dark));btn.setAttribute('aria-label',(dark?'Bật chế độ sáng':'Bật chế độ tối')+' riêng cho thẻ đăng nhập');btn.title=(dark?'Bật chế độ sáng':'Bật chế độ tối')+' cho thẻ đăng nhập';btn.innerHTML=loginCardThemeIcon(dark)}
}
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
  app.innerHTML=`<main class='login-wrap${authMode==='signup'?' signup-mode':''}'><div class='login ${loginCardDarkEnabled()?'login-dark':''}'>${logo}${loginCardThemeButton()}${b}</div>${loginBackgroundControls()}</main>`;
  applyLoginBackground();
  return true;
}
/* Nền riêng của layer 4, lưu cục bộ theo từng tài khoản giáo viên/học sinh. */
let layer4BgOpen=false;
function layer4BackgroundKey(){return 'educmind.layer4-background:'+String((sess&&sess.email)||'guest').toLowerCase()}
function layer4BackgroundData(){try{return localStorage.getItem(layer4BackgroundKey())||''}catch(e){return ''}}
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
function storeLayer4Background(value){
  try{localStorage.setItem(layer4BackgroundKey(),value);applyLayer4Background();layer4BgStatus('Ảnh nền màn hình chính đã được cập nhật và lưu cho tài khoản này.');return true}
  catch(e){layer4BgStatus('Không lưu được ảnh nền. Hãy dùng ảnh nhỏ hơn hoặc giải phóng dung lượng trình duyệt.');return false}
}
function useDefaultLayer4Background(){
  try{localStorage.removeItem(layer4BackgroundKey())}
  catch(e){layer4BgStatus('Không thể đặt lại ảnh nền mặc định do trình duyệt không cho phép cập nhật cài đặt.');return}
  applyLayer4Background();
  const input=document.getElementById('app-bg-url');
  if(input)input.value='';
  layer4BgStatus('Đã chuyển sang hình nền mặc định.');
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
        <div class='db-info-popover' role='note'>Nền được lưu riêng cho tài khoản này trên thiết bị. Dán URL ảnh trực tiếp và nhấn Enter hoặc tải ảnh lên.</div>
      </details>
      <label for='app-bg-url'>Liên kết ảnh</label>
      <input id='app-bg-url' type='url' placeholder='https://images.unsplash.com/photo-…' inputmode='url' onkeydown='if(event.key==="Enter"){event.preventDefault();applyLayer4BgUrl()}'>
      <div class='app-bg-links'>Tìm ảnh tại <a href='https://unsplash.com/' target='_blank' rel='noopener noreferrer'>Unsplash</a><a href='https://www.pexels.com/' target='_blank' rel='noopener noreferrer'>Pexels</a></div>
      <div class='app-bg-file-row'>
        <input class='app-bg-file-input' id='app-bg-file' type='file' accept='image/png,image/jpeg,image/webp,image/gif' onchange='uploadLayer4Bg(this.files&&this.files[0]);this.value=""'>
        <label class='app-bg-file-label' for='app-bg-file'>${ic('upload',16)} Chọn ảnh từ thiết bị</label>
        <button type='button' class='app-bg-default-btn' onclick='useDefaultLayer4Background()'>Dùng hình nền mặc định</button>
      </div>
      <p id='app-bg-status' class='app-bg-status' role='status' aria-live='polite' hidden></p>
    </section>
  </div>`;
}
function applyLayer4Background(){
  const appRoot=document.getElementById('app');
  if(!appRoot)return;
  const data=layer4BackgroundData();
  const layout=appRoot.querySelector('.layout');
  if(layout){
    layout.style.removeProperty('background-image');
    layout.style.removeProperty('background-size');
    layout.style.removeProperty('background-position');
    layout.style.removeProperty('background-repeat');
    layout.style.removeProperty('--layer4-bg-image');
  }
  let src='';
  if(/^data:image\/(?:png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(data))src=data;
  else{try{const url=new URL(data);if(url.protocol==='http:'||url.protocol==='https:')src=url.href}catch(e){}}
  appRoot.style.setProperty('--layer4-bg-image',`url("${src||new URL(DEFAULT_BACKGROUND_URL,document.baseURI).href}")`);
}
