/* EducMind · js/08-theme.js
   Chế độ sáng / tối được đồng bộ theo tài khoản. */
let SYSTEM_THEME=(function(){
  try{return (window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light'}catch(e){}
  return 'light';
})();
let THEME=SYSTEM_THEME;
/* Ghi đè giao diện hệ thống, nhưng không ghi đè tùy chọn tài khoản nếu tài khoản đã có theme riêng. */
function setSystemTheme(theme){
  SYSTEM_THEME=theme==='dark'?'dark':'light';
  const preferences=window.EducMindUserPreferences;
  if(!dbActive()||!preferences?.has('theme')){
    THEME=SYSTEM_THEME;
    applyTheme();
  }
  syncSettingsThemeButtons();
}
function applyTheme(){
  const r=document.documentElement;
  r.setAttribute('data-theme',THEME);
  r.style.colorScheme=THEME;
  const m=document.querySelector('meta[name="theme-color"]:not([media])');
  if(m)m.setAttribute('content',THEME==='dark'?'#000000':'#f5f5f7');
}
function syncSettingsThemeButtons(){
  const light=document.getElementById('settings-theme-light');
  const dark=document.getElementById('settings-theme-dark');
  if(light)light.setAttribute('aria-pressed',String(THEME==='light'));
  if(dark)dark.setAttribute('aria-pressed',String(THEME==='dark'));
}
function setTheme(t){
  if(!['light','dark'].includes(t))throw new Error('Chế độ hiển thị không hợp lệ.');
  const previous=THEME,next=t;
  THEME=next;applyTheme();
  syncSettingsThemeButtons();
  if(dbActive()){
    const saving=window.EducMindUserPreferences.set({theme:next});
    void saving.then(()=>{
      syncSettingsThemeButtons();
      if(typeof toast==='function')toast(THEME==='dark'?'Đã bật chế độ tối':'Đã bật chế độ sáng');
    }).catch(error=>{
      if(THEME===next){THEME=previous;applyTheme();render();syncSettingsThemeButtons()}
      console.error('Không lưu được giao diện tài khoản:',error);
      toast(`Không lưu được giao diện vào tài khoản: ${backendErrorText(error)}`);
    });
  }
  render();
  syncSettingsThemeButtons();
}
function toggleTheme(){setTheme(THEME==='dark'?'light':'dark')}
function themeBtn(){
  /* data-noicon + data-iconified: không để iconifyButtons() thay icon mặt trời/mặt trăng */
  const dark=THEME==='dark',label=dark?'Chuyển sang chế độ sáng':'Chuyển sang chế độ tối';
  return `<button type='button' class='btn light icon-only theme-btn' data-noicon='1' data-iconified='1' onclick='toggleTheme()' aria-label='${label}' title='${label}' aria-pressed='${dark}'>${ic(dark?'sun':'moon',18)}<span class='sr'>${label}</span></button>`;
}
applyTheme();
