/* EducMind · js/31-supabase-screens.js
   Đăng nhập / đăng ký bằng Supabase và khôi phục phiên. Sau khi đăng nhập, các màn hình dữ liệu thật nằm trong js/db/. */
/* Giữ lại họ tên và vai trò đã nhập ở biểu mẫu đăng ký khi biểu mẫu được vẽ lại (ví dụ sau một lỗi nhập liệu). */
let authSignupName='',authSignupRole='STUDENT',authSignupClassName='',authSignupSubject='';
function signupRoleChanged(value){
  authSignupRole=value==='TEACHER'?'TEACHER':'STUDENT';
  const fields=document.getElementById('su-teacher-fields');
  if(fields)fields.hidden=authSignupRole!=='TEACHER';
}
function backendErrorText(e){
  const m=String(e?.message||'');
  if(/Invalid login credentials/i.test(m))return 'Email hoặc mật khẩu không đúng.';
  if(/Email not confirmed/i.test(m))return 'Email chưa được xác nhận. Hãy mở thư và nhập mã xác nhận rồi đăng nhập lại.';
  if(/User already registered/i.test(m))return 'Email này đã có tài khoản.';
  if(/Password should be at least/i.test(m))return 'Mật khẩu quá ngắn.';
  if(/Choose a subject from the supported list/i.test(m))return 'Hãy chọn môn học trong danh sách.';
  if(/rate limit|too many requests|over_email_send_rate_limit/i.test(m))return 'Hệ thống gửi quá nhiều thư trong thời gian ngắn. Hãy thử lại sau ít phút.';
  if(/Failed to fetch|NetworkError|Load failed/i.test(m))return 'Không kết nối được Supabase. Hãy kiểm tra mạng rồi thử lại.';
  return m||'Không thể kết nối Supabase. Hãy kiểm tra mạng và cấu hình Auth.';
}
async function backendLogin(){
  if(!supabaseClient){authErr='Không tải được Supabase SDK. Hãy kết nối Internet rồi tải lại trang.';render();return}
  const em=(document.getElementById('em')?.value||'').trim().toLowerCase(),pw=document.getElementById('pw')?.value||'';
  authEmail=em;authErr='';authMsg='';
  if(!em||!pw){authErr='Nhập email và mật khẩu.';render();return}
  backendBusy=true;render();
  const {data,error}=await supabaseClient.auth.signInWithPassword({email:em,password:pw});
  backendBusy=false;
  if(error){authErr='Đăng nhập thất bại: '+backendErrorText(error);render();return}
  await activateBackendSession(data.session);
}
/* Đăng ký: người dùng tự chọn vai trò (học sinh hoặc giáo viên). Máy chủ ghi vai trò vào hồ sơ một lần duy nhất khi tạo tài khoản. */
async function backendSignup(){
  if(!supabaseClient){authErr='Không tải được Supabase SDK. Hãy kết nối Internet rồi tải lại trang.';render();return}
  try{await educmindEnsureSchoolCatalog()}catch(error){authErr='Không tải được danh sách lớp và môn học: '+backendErrorText(error);render();return}
  const name=(document.getElementById('su-name')?.value||'').trim(),email=(document.getElementById('em')?.value||'').trim().toLowerCase(),
    pw=document.getElementById('pw')?.value||'',pw2=document.getElementById('pw2')?.value||'',
    suRole=document.querySelector('input[name="su-role"]:checked')?.value==='TEACHER'?'TEACHER':'STUDENT',
    className=(document.getElementById('su-class')?.value||'').trim(),
    subject=(document.getElementById('su-subject')?.value||'').trim();
  authEmail=email;authSignupName=name;authSignupRole=suRole;
  authSignupClassName=className;authSignupSubject=subject;
  if(!name){authErr='Nhập họ và tên.';render();return}
  if(name.length>120){authErr='Họ và tên tối đa 120 ký tự.';render();return}
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){authErr='Nhập đúng địa chỉ email.';render();return}
  if(pw.length<PW_MIN){authErr='Mật khẩu cần ít nhất '+PW_MIN+' ký tự.';render();return}
  if(pw!==pw2){authErr='Hai mật khẩu không khớp.';render();return}
  if(suRole==='TEACHER'&&!!className!==!!subject){authErr='Hãy chọn cả Lớp và Môn học, hoặc để trống cả hai.';render();return}
  if(suRole==='TEACHER'&&className&&!educmindClassIsValid(className)){authErr='Hãy chọn lớp trong danh mục hiện tại.';render();return}
  if(suRole==='TEACHER'&&subject&&!educmindSubjectIsValid(subject)){authErr='Hãy chọn môn học trong danh sách.';render();return}
  backendBusy=true;authErr='';authMsg='';render();
  const metadata={full_name:name,role:suRole};
  if(suRole==='TEACHER'&&className&&subject){metadata.teacher_class_name=className;metadata.teacher_subject_name=subject}
  const {data,error}=await supabaseClient.auth.signUp({email,password:pw,options:{data:metadata,emailRedirectTo:location.href.split('#')[0]}});
  backendBusy=false;
  if(error){authErr='Không tạo được tài khoản: '+backendErrorText(error);render();return}
  if(data.session){authSignupName='';authSignupClassName='';authSignupSubject='';await activateBackendSession(data.session,true);return}
  /* Supabase trả về người dùng không có "identities" khi email đã được đăng ký từ trước: không có thư nào được gửi. */
  if(data.user&&Array.isArray(data.user.identities)&&data.user.identities.length===0){
    authMode='login';authMsg='';authErr='Email '+email+' đã có tài khoản. Hãy đăng nhập, hoặc bấm “Quên mật khẩu?” nếu không nhớ mật khẩu.';render();return;
  }
  authMode='verify-signup';
  authMsg='Đã tạo tài khoản '+(suRole==='TEACHER'?(className?'giáo viên cùng lớp '+className+' · môn '+subject:'giáo viên; có thể bổ sung lớp và môn học trong Tài khoản sau khi đăng nhập'):'học sinh')+'. Hãy nhập mã xác nhận trong thư gửi tới '+email+'.';render();
}
async function activateBackendSession(session,isNewAccount=false){
  if(!session?.user){authErr='Không nhận được phiên đăng nhập.';render();return}
  if(session.user.user_metadata?.educmind_password_setup_required===true){
    backendInvitePasswordSetup=true;backendRecovery=true;authMode='reset';authErr='';
    authMsg='Bạn vừa nhận lời mời tham gia EducMind. Hãy tạo mật khẩu để hoàn tất kích hoạt tài khoản.';render();return;
  }
  /* Yêu cầu khôi phục mật khẩu: không vào app, hiện màn hình đặt mật khẩu mới. */
  if(backendRecovery){authMode='reset';render();return}
  /* Hồ sơ (bảng profiles) cho biết vai trò. Chỉ khi đọc được hồ sơ mới coi là đã đăng nhập. */
  const {data:profile,error}=await supabaseClient.from('profiles').select('id,email,full_name,role,account_locked').eq('id',session.user.id).maybeSingle();
  if(error||!profile){
    await supabaseClient.auth.signOut();
    authErr='Không đọc được hồ sơ tài khoản'+(error?': '+backendErrorText(error):'. Tài khoản chưa có hồ sơ trong bảng profiles.');render();return;
  }
  const sessionRole=profile.role==='ADMIN'?'A':profile.role==='TEACHER'?'T':profile.role==='STUDENT'?'S':'';
  if(!sessionRole){
    await supabaseClient.auth.signOut();
    authErr='Vai trò tài khoản không hợp lệ. Hãy liên hệ quản trị viên.';render();return;
  }
  sess={email:profile.email||session.user.email,role:sessionRole,t:Date.now(),backend:true,userId:profile.id};
  if(isNewAccount){prepareFirstLoginSetup();markFirstLoginSetupPending()}
  role=sess.role;logged=true;authErr='';authMsg='';authEmail='';
  await dbStart(profile);
}
async function restoreBackendSession(){
  if(!supabaseClient||backendRecovery)return;
  const {data,error}=await supabaseClient.auth.getSession();
  if(error||!data.session||backendRecovery)return;
  await activateBackendSession(data.session);
}
