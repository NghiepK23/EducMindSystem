/* EducMind · js/31-supabase-screens.js
   Đăng nhập / đăng ký bằng Supabase và khôi phục phiên. Sau khi đăng nhập, các màn hình dữ liệu thật nằm trong js/db/. */
/* Giữ lại họ tên và vai trò đã nhập ở biểu mẫu đăng ký khi biểu mẫu được vẽ lại (ví dụ sau một lỗi nhập liệu). */
let authSignupName='',authSignupRole='STUDENT',authSignupClassName='',authSignupSubject='';
/* Khi đổi vai trò đăng ký, ẩn/hiện nhóm lớp-môn để tránh gửi dữ liệu của vai trò không áp dụng. */
function signupRoleChanged(value){
  authSignupRole=value==='TEACHER'?'TEACHER':'STUDENT';
  const fields=document.getElementById('su-teacher-fields');
  if(fields)fields.hidden=authSignupRole!=='TEACHER';
}
/* Dịch thông báo Supabase thành hướng dẫn tiếng Việt ngắn gọn và giữ nguyên thông báo kỹ thuật nếu không nhận diện được. */
function backendErrorText(e){
  const m=String(e?.message||e?.error_description||'');
  if(/new password should be different from the old password|password should be different from the old password|new password must be different from the old password/i.test(m))return 'Mật khẩu mới phải khác mật khẩu cũ.';
  if(/Invalid login credentials/i.test(m))return 'Email hoặc mật khẩu không đúng.';
  if(/Email not confirmed/i.test(m))return 'Email chưa được xác nhận. Hãy mở thư và nhập mã xác nhận rồi đăng nhập lại.';
  if(/User already registered/i.test(m))return 'Email này đã có tài khoản.';
  const minimumLength=/Password should be at least\s+(\d+)\s+characters?/i.exec(m);
  if(minimumLength)return 'Mật khẩu phải có ít nhất '+minimumLength[1]+' ký tự.';
  if(/Password should be at least/i.test(m))return 'Mật khẩu chưa đủ độ dài.';
  if(/password.*(?:too weak|weak password)|weak password/i.test(m))return 'Mật khẩu chưa đủ an toàn. Hãy chọn mật khẩu mạnh hơn.';
  if(/invalid email|email address.*invalid/i.test(m))return 'Địa chỉ email không hợp lệ.';
  if(/user not found|account not found/i.test(m))return 'Không tìm thấy tài khoản.';
  if(/email.*(?:đã được sử dụng|đã có tài khoản|already (?:used|registered|exists))/i.test(m))return 'Email này đã có tài khoản. Hãy đăng nhập hoặc dùng chức năng Quên mật khẩu.';
  if(/token.*(?:expired|invalid)|(?:expired|invalid).*token|otp.*(?:expired|invalid)/i.test(m))return 'Mã xác nhận không hợp lệ hoặc đã hết hạn. Hãy yêu cầu mã mới.';
  if(/signup is disabled|signups? (?:are|is) disabled/i.test(m))return 'Hệ thống hiện không cho phép tạo tài khoản mới.';
  if(/bucket not found/i.test(m))return 'Không tìm thấy kho lưu trữ tệp.';
  if(/(?:failed to fetch|networkerror|load failed|network request failed)/i.test(m))return 'Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.';
  if(/Choose a subject from the supported list/i.test(m))return 'Hãy chọn môn học trong danh sách.';
  const securityDelay=/For security purposes, you can only request this after\s+(\d+)\s+(second|seconds|minute|minutes|hour|hours)\.?/i.exec(m);
  if(securityDelay){
    const unit=/^second/i.test(securityDelay[2])?'giây':/^minute/i.test(securityDelay[2])?'phút':'giờ';
    return 'Vì lý do bảo mật, bạn chỉ có thể yêu cầu gửi lại sau '+securityDelay[1]+' '+unit+'.';
  }
  if(/rate limit|too many requests|over_email_send_rate_limit/i.test(m))return 'Hệ thống gửi quá nhiều thư trong thời gian ngắn. Hãy thử lại sau ít phút.';
  if(/^HTTP\s+\d{3}$/i.test(m))return 'Máy chủ trả về lỗi '+m.match(/\d{3}/)[0]+'. Hãy thử lại sau.';
  const looksEnglish=/\b(?:the|is|are|has|have|was|were|not|failed|error|invalid|missing|must|cannot|should|does|too|already|exists|denied|unable|unexpected|please|request|password|email|user|account|file|storage|bucket|database|schema|function|permission|constraint|duplicate|conflict|you|couldn't|can't|try again)\b/i.test(m)
    ||(!/[ăâđêôơưàáạảãầấậẩẫằắặẳẵèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i.test(m)&&/\s/.test(m)&&/[a-z]{3,}/i.test(m));
  return looksEnglish?'Đã xảy ra lỗi khi xử lý yêu cầu. Vui lòng thử lại. Nếu lỗi vẫn tiếp diễn, hãy liên hệ quản trị viên.':m||'Không thể kết nối Supabase. Hãy kiểm tra mạng và cấu hình xác thực.';
}
/* Đăng nhập: kiểm tra tài khoản rồi gọi API xác thực; mọi lỗi được giữ trên cùng màn hình thay vì chuyển trang. */
async function backendLogin(){
  if(!supabaseClient){authErr='Không tải được thư viện Supabase. Hãy kết nối Internet rồi tải lại trang.';render();return}
  const em=(document.getElementById('em')?.value||'').trim().toLowerCase(),pw=document.getElementById('pw')?.value||'';
  authEmail=em;authErr='';authMsg='';
  if(!em||!pw){authErr='Nhập email và mật khẩu.';render();return}
  backendBusy=true;render();
  const accountStatus=await getAccountAuthStatus(em);
  backendBusy=false;
  if(accountStatus?.exists===false){
    authErr='Email này chưa có tài khoản. Hãy tạo tài khoản trước.';
    render();
    return;
  }
  if(accountStatus?.locked){
    authErr='Tài khoản với email này đã bị khóa. Không thể đăng nhập hoặc yêu cầu đặt lại mật khẩu.';
    render();
    return;
  }
  backendBusy=true;
  render();
  const {data,error}=await supabaseClient.auth.signInWithPassword({email:em,password:pw});
  backendBusy=false;
  if(error){authErr='Đăng nhập thất bại: '+backendErrorText(error);render();return}
  await activateBackendSession(data.session);
}
/* Đăng ký: người dùng tự chọn vai trò (học sinh hoặc giáo viên). Máy chủ ghi vai trò vào hồ sơ một lần duy nhất khi tạo tài khoản. */
async function backendSignup(){
  if(!supabaseClient){authErr='Không tải được thư viện Supabase. Hãy kết nối Internet rồi tải lại trang.';render();return}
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
  const accountStatus=await getAccountAuthStatus(email);
  if(accountStatus?.exists){
    if(accountStatus.locked){authErr='Tài khoản với email này đã bị khóa. Không thể đăng ký hoặc sử dụng email này.'}
    else authErr='Email này đã có tài khoản. Hãy đăng nhập hoặc dùng chức năng Quên mật khẩu.';
    render();
    return;
  }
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
    authErr='Không đọc được hồ sơ tài khoản'+(error?': '+backendErrorText(error):'. Tài khoản chưa được thiết lập đầy đủ.');render();return;
  }
  if(profile.account_locked){
    await supabaseClient.auth.signOut();
    authErr='Tài khoản với email này đã bị khóa. Không thể đăng nhập hoặc yêu cầu đặt lại mật khẩu.';render();return;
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
