/* EducMind · js/03-supabase.js
   Kết nối Supabase: địa chỉ dự án, khóa công khai, client, và EducMindDB (mọi lệnh đọc/ghi cơ sở dữ liệu).
   Lưu ý: Chỉ dùng khóa công khai (publishable key). Mọi quyền truy cập dữ liệu do RLS trong cơ sở dữ liệu quyết định. */
const SUPABASE_URL='https://jzjaxxhvhfzjkinbbuxf.supabase.co';
const SUPABASE_PUBLISHABLE_KEY='sb_publishable_VOx-63Nb8xNbmSbeF5sVJA_uARLSAqp';
const supabaseClient=window.supabase?.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})||null;
/* backendBusy: đang chờ Supabase trả lời ở màn hình đăng nhập. backendRecovery: người dùng đã xác minh yêu cầu đặt lại mật khẩu. */
let backendBusy=false,backendRecovery=false,backendInvitePasswordSetup=false;
if(supabaseClient)supabaseClient.auth.onAuthStateChange((event)=>{
  if(event==='PASSWORD_RECOVERY'){backendRecovery=true;authMode='reset';authErr='';if(appReady)render()}
  /* Phiên Supabase kết thúc ngoài ý muốn (hết hạn, đăng xuất ở thẻ khác): quay về màn hình đăng nhập.
     Khi người dùng tự bấm Đăng xuất thì logged đã là false trước khi sự kiện này tới, nên nhánh này không chạy. */
  if(event==='SIGNED_OUT'&&appReady&&logged&&sess?.backend){
    if(typeof dbReset==='function')dbReset();
    logged=false;sess=null;role='T';authMode='login';authMsg='';authErr='Phiên đăng nhập đã kết thúc. Hãy đăng nhập lại.';render();
  }
});

/* EducMindDB: mỗi hàm là MỘT lệnh gửi tới Supabase và trả về { data, error } như supabase-js.
   Quy ước:
   - Các bảng do máy chủ quản lý không cho trình duyệt tạo hoặc xóa vật lý; notifications hỗ trợ cập nhật trạng thái đã đọc và xóa cứng.
   - Thao tác nhiều bước dùng RPC hoặc Edge Function để máy chủ kiểm tra quyền và thực hiện an toàn.
   - Không nhúng bảng liên quan trong select; màn hình tự ghép dữ liệu theo mã (id). */
const EducMindDB=(()=>{
  const from=(t)=>supabaseClient.from(t);
  const rpc=(fn,args)=>supabaseClient.rpc(fn,args);
  const now=()=>new Date().toISOString();
  const me=()=>sess?.userId;
  /* Các thao tác quản trị chạy qua Edge Function để luôn thực thi với quyền máy chủ được kiểm soát. */
  const invokeAdmin=async(body)=>{
    const {data,error}=await supabaseClient.functions.invoke('admin-actions',{body});
    if(error){
      if(error.name==='FunctionsFetchError')throw new Error('Không kết nối được chức năng quản trị trên máy chủ. Hãy kiểm tra kết nối hoặc cấu hình CORS.');
      const response=error.context;
      if(response&&typeof response.clone==='function'){
        let payload;
        try{payload=await response.clone().json()}catch(_){}
        if(payload?.error||payload?.message)throw new Error(payload.error||payload.message);
      }
      throw error;
    }
    if(data?.error)throw new Error(data.error);
    return data||{ok:true};
  };
  /* Tải tệp lên kho bằng thân nhị phân thô (Supabase Storage nhận body nguyên bản; tránh multipart
     để giữ nguyên từng byte tệp). Trả về { data, error } như supabase-js để dbCall dùng chung. */
  const storageUpload=async(bucket,path,file,contentType,upsert,onProgress)=>{
    try{
      const { data: s } = await supabaseClient.auth.getSession();
      const body = await file.arrayBuffer();
      /* XMLHttpRequest thay cho fetch: fetch không báo tiến trình tải lên; xhr.upload.onprogress
         cho biết số byte đã gửi để vẽ thanh tiến trình cho người dùng. */
      return await new Promise((resolve)=>{
        const xhr=new XMLHttpRequest();
        xhr.open('POST',SUPABASE_URL+'/storage/v1/object/'+bucket+'/'+path.split('/').map(encodeURIComponent).join('/'));
        xhr.setRequestHeader('Authorization','Bearer '+(s?.session?.access_token||SUPABASE_PUBLISHABLE_KEY));
        xhr.setRequestHeader('apikey',SUPABASE_PUBLISHABLE_KEY);
        xhr.setRequestHeader('content-type',contentType||file.type||'application/octet-stream');
        xhr.setRequestHeader('x-upsert',String(!!upsert));
        if(onProgress&&xhr.upload)xhr.upload.onprogress=(e)=>{if(e.lengthComputable)onProgress(e.loaded,e.total);};
        xhr.onload=()=>{let j=null;try{j=JSON.parse(xhr.responseText);}catch(_){}
          if(xhr.status>=200&&xhr.status<300)resolve({data:j,error:null});
          else resolve({data:null,error:{message:(j&&j.message)||('HTTP '+xhr.status)}});};
        xhr.onerror=()=>resolve({data:null,error:{message:'HTTP '+xhr.status}});
        xhr.send(body);
      });
    } catch (e) { return { data: null, error: { message: String(e && e.message || e) } }; }
  };
  return {
    /* ----- Giờ máy chủ (để tính hạn nộp và đồng hồ làm bài không phụ thuộc đồng hồ của máy người dùng) ----- */
    serverNow:()=>rpc('server_now',{}),

    /* Buddy: phiên của người dùng hiện hành. Không dùng kênh quản trị, không ghi nội dung chat vào log. */
    async buddyChat(operation,body,signal){
      const path={chat:'buddy-chat',access:'buddy-chat/access',verify:'buddy-chat/verify',resources:'buddy-chat/resources',suggestions:'buddy-chat/suggestions'};
      if(!Object.hasOwn(path,operation))throw new Error('INVALID_INPUT');
      const {data,error}=await supabaseClient.functions.invoke(path[operation],{
        body,signal,timeout:operation==='chat'?42000:14000,
      });
      if(!error)return data;
      const response=error.context;
      let detail;
      try{detail=await response.clone().json()}catch(_){}
      const fallback={401:'SESSION_EXPIRED',403:'ACCESS_DENIED',409:'CONTEXT_CHANGED',429:'RATE_LIMITED'};
      const code=detail?.version===1?detail.code:fallback[response?.status]||'LMS_UNAVAILABLE';
      throw Object.assign(new Error(code),{code,retryable:detail?.retryable,retryAfter:response?.headers?.get('Retry-After')});
    },
    async indexBuddyResourceChunks(resourceId,contentHash,chunks){
      const {data,error}=await supabaseClient.functions.invoke('buddy-resource-index',{
        body:{resourceId,contentHash,chunks},timeout:120000,
      });
      if(!error){
        if(!Number.isSafeInteger(data?.count))return {data:null,error:Object.assign(
          new Error('Máy chủ chưa xác nhận đã lập chỉ mục đủ nội dung.'),{code:'INDEXING_UNAVAILABLE'},
        )};
        return {data:data.count,error:null};
      }
      const response=error.context;
      let detail;
      try{detail=await response.clone().json()}catch(_){}
      const fallback={401:'SESSION_EXPIRED',403:'ACCESS_DENIED',409:'INDEXING_IN_PROGRESS',429:'RATE_LIMITED'};
      const code=typeof detail?.error==='string'?detail.error:fallback[response?.status]||'EMBEDDING_UNAVAILABLE';
      const messages={
        SESSION_EXPIRED:'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.',
        ACCESS_DENIED:'Bạn không có quyền lập chỉ mục tài liệu này.',
        INDEXING_IN_PROGRESS:'Tài liệu đang được lập chỉ mục ở một thẻ khác.',
        EMBEDDING_FAILED:'Dịch vụ embedding trả về dữ liệu không hợp lệ.',
        EMBEDDING_UNAVAILABLE:'Không kết nối được dịch vụ embedding Gemini. Hãy kiểm tra cấu hình rồi thử lại.',
        INDEXING_UNAVAILABLE:'Máy chủ chưa lưu được chỉ mục ngữ nghĩa. Hãy thử lại.',
        INVALID_INPUT:'Dữ liệu lập chỉ mục không hợp lệ.',
        INPUT_TOO_LARGE:'Tài liệu có quá nhiều nội dung để lập chỉ mục.',
      };
      return {data:null,error:Object.assign(new Error(messages[code]||'Không lập chỉ mục được tài liệu.'),{code})};
    },
    buddyHistoryList:()=>rpc('buddy_chat_history_list',{}),
    buddyHistorySave:(id,title,turns,contextKey,createdAt)=>rpc('buddy_chat_history_save',{
      p_id:id,p_title:title,p_turns:turns,p_context_key:contextKey,p_created_at:createdAt,
    }),
    buddyHistoryDelete:id=>rpc('buddy_chat_history_delete',{p_id:id}),
    buddyMemoryGet:()=>rpc('buddy_memory_get',{}),
    buddyMemorySave:(enabled,responseStyle=null)=>rpc('buddy_memory_save',{
      p_enabled:enabled,p_response_style:responseStyle,
    }),
    buddyPreferenceGet:()=>rpc('buddy_enabled_preference_get',{}),
    buddyPreferenceSet:enabled=>rpc('buddy_enabled_preference_set',{p_enabled:enabled}),
    accountPreferencesGet:()=>rpc('account_preferences_get',{}),
    accountPreferencesSet:preferences=>rpc('account_preferences_set',{p_preferences:preferences}),
    accountPreferenceResetTheme:()=>rpc('account_preference_reset_theme',{}),
    loginAppearanceGet:()=>rpc('login_appearance_get',{}),
    loginAppearanceSet:(background,cardTheme)=>rpc('login_appearance_set',{
      p_background:background,p_card_theme:cardTheme,
    }),
    accountPreferenceSoundUpload:file=>storageUpload(
      'account-preference-files',me()+'/assignment-custom-sound',file,file.type,true,
    ),
    accountPreferenceSoundDownload:()=>supabaseClient.storage.from('account-preference-files')
      .download(me()+'/assignment-custom-sound'),
    accountPreferenceSoundRemove:()=>supabaseClient.storage.from('account-preference-files')
      .remove([me()+'/assignment-custom-sound']),
    buddyAiRuntimePolicy:()=>rpc('buddy_ai_runtime_policy',{}),
    buddyAiGovernanceGet:()=>rpc('buddy_ai_governance_get',{}),
    buddyAiGovernanceSave:(policy,changeNote)=>rpc('buddy_ai_governance_save',{
      p_buddy_enabled:policy.buddyEnabled,
      p_admin_enabled:policy.adminEnabled,
      p_intent_ai_enabled:policy.intentAIEnabled,
      p_explain_ai_enabled:policy.explainAIEnabled,
      p_change_note:changeNote,
    }),
    buddyAiFeedback:(requestId,intent,helpful)=>rpc('buddy_ai_feedback_submit',{
      p_request_id:requestId,p_intent:intent,p_helpful:helpful,
    }),
    buddyAiFeedbackSummary:()=>rpc('buddy_ai_feedback_summary',{}),

    /* ----- Hồ sơ ----- */
    getProfile:(id)=>from('profiles').select('id,email,full_name,role,account_locked').eq('id',id).maybeSingle(),
    listProfiles:(ids)=>from('profiles').select('id,email,full_name,role').in('id',ids),
    renameMe:(fullName)=>from('profiles').update({full_name:fullName}).eq('id',me()).select('id,email,full_name,role,account_locked').single(),
    adminOverview:()=>rpc('admin_overview',{}),
    adminListAccounts:()=>rpc('admin_list_accounts',{}),
    adminListOnlineAccountIds:async()=>{
      const {data,error}=await rpc('admin_list_online_account_ids',{});
      return {data:data?.map((row)=>row.user_id),error};
    },
    updateAccountPresence:(sessionId,active)=>rpc('update_account_presence',{p_session_id:sessionId,p_active:active}),
    adminListClasses:()=>rpc('admin_list_classes',{}),
    adminSetAccountRole:(id,role)=>rpc('admin_set_account_role',{p_user_id:id,p_role:role}),
    adminAction:(action,userId,password)=>{
      const body={action};
      if(userId!==undefined&&userId!==null)body.user_id=userId;
      if(password!==undefined&&password!==null)body.password=password;
      return invokeAdmin(body);
    },
    adminDeleteAccount:(userId,classHandling=null,classTransfers=null)=>{
      const body={action:'delete-account',user_id:userId};
      if(classHandling!==null)body.class_handling=classHandling;
      if(classTransfers!==null)body.class_transfers=classTransfers;
      return invokeAdmin(body);
    },
    adminInviteAccounts:(accounts)=>invokeAdmin({action:'invite-accounts',accounts}),
    getSchoolCatalog:async()=>{
      const [grades,classes,subjects]=await Promise.all([
        from('school_grades').select('grade').order('grade'),
        from('school_classes').select('class_name,grade,class_number').order('grade').order('class_number'),
        from('school_subjects').select('name').order('name'),
      ]);
      const error=grades.error||classes.error||subjects.error;
      return error?{data:null,error}:{data:{
        grades:(grades.data||[]).map((row)=>row.grade),
        classes:(classes.data||[]).map((row)=>({name:row.class_name,grade:row.grade,number:row.class_number})),
        subjects:(subjects.data||[]).map((row)=>row.name),
      },error:null};
    },
    adminSaveSchoolCatalog:(grades,classes,subjects,classRenames=[],subjectRenames=[])=>rpc('admin_save_school_catalog',{
      p_grades:grades,p_classes:classes,p_subjects:subjects,p_class_renames:classRenames,p_subject_renames:subjectRenames,
    }),
    adminDeleteClass:(id)=>rpc('admin_delete_class',{p_class_id:id}),
    adminLockClass:(id,locked)=>rpc('admin_lock_class',{p_class_id:id,p_locked:locked}),
    adminTransferClass:(id,teacherId)=>rpc('admin_transfer_class',{p_class_id:id,p_teacher_id:teacherId}),
    adminListLogs:(limit)=>rpc('admin_list_account_logs',{p_limit:limit||100}),
    adminRestoreLog:(id)=>rpc('admin_restore_audit_log',{p_log_id:id}),
    adminSendNotification:(userId,title,content,broadcastId,attachments,action=null)=>rpc('admin_send_notification',{
      p_user_id:userId,p_title:title,p_content:content,p_broadcast_id:broadcastId,p_attachments:attachments,p_action:action,
    }),
    adminSendNotificationToRecipients:(userIds,recipientRole,title,content,broadcastId,attachments)=>rpc('admin_send_notification_to_recipients',{
      p_user_ids:userIds,p_role:recipientRole,p_title:title,p_content:content,p_broadcast_id:broadcastId,p_attachments:attachments,
    }),
    uploadAdminNotificationFile:(path,file,contentType)=>storageUpload('admin-notification-files',path,file,contentType,false),
    removeAdminNotificationFiles:(paths)=>supabaseClient.storage.from('admin-notification-files').remove(paths),
    adminNotificationFileUrl:(path)=>supabaseClient.storage.from('admin-notification-files').createSignedUrl(path,3600),
    submitUserFeedback:(feedbackId,title,content,attachments)=>rpc('submit_user_feedback',{
      p_feedback_id:feedbackId,p_title:title,p_content:content,p_attachments:attachments,
    }),
    adminListUserFeedback:()=>rpc('admin_list_user_feedback',{}),
    adminCanDeleteUserFeedback:(feedbackId)=>rpc('admin_can_delete_user_feedback',{p_feedback_id:feedbackId}),
    adminDeleteUserFeedback:(feedbackId)=>rpc('admin_delete_user_feedback',{p_feedback_id:feedbackId}),
    uploadUserFeedbackFile:(path,file,contentType)=>storageUpload('user-feedback-files',path,file,contentType,false),
    removeUserFeedbackFiles:(paths)=>supabaseClient.storage.from('user-feedback-files').remove(paths),
    adminUserFeedbackFileUrls:(paths)=>supabaseClient.storage.from('user-feedback-files').createSignedUrls(paths,3600),
    /* ----- Lớp học ----- */
    listClasses:()=>from('classes').select('id,name,grade,school_year,owner_teacher_id,allow_advanced_recommendation_skip,admin_locked,created_at').order('created_at',{ascending:false}),
    getClassLockStatus:(id)=>from('classes').select('id,admin_locked').eq('id',id).maybeSingle(),
    createClass:(name,grade,year)=>rpc('create_class_with_code',{n:name,g:grade||null,y:year||null}),
    createClassWithSubject:(name,grade,year,subject)=>rpc('create_class_with_subject',{p_name:name,p_grade:grade||null,p_school_year:year||null,p_subject:subject}),
    updateClassWithSubject:(id,row)=>rpc('update_class_with_subject',{p_class:id,p_name:row.name,p_grade:row.grade,p_school_year:row.school_year,p_subject:row.subject}),
    updateClass:(id,row)=>from('classes').update(row).eq('id',id).select('id,name,grade,school_year,owner_teacher_id,allow_advanced_recommendation_skip,admin_locked,created_at').single(),
    deleteClass:(id)=>from('classes').delete().eq('id',id).select('id'),
    joinClass:(code)=>rpc('join_class_with_code',{k:code}),
    listInvites:(classIds)=>from('class_invites').select('id,class_id,code,created_at,expires_at,revoked_at').in('class_id',classIds).order('created_at',{ascending:false}),
    listMembers:(classIds)=>from('class_members').select('class_id,student_id,joined_at').in('class_id',classIds).order('joined_at'),
    addStudentByEmail:(classId,email)=>rpc('add_student_by_email',{p_class:classId,p_email:email}),
    removeMember:(classId,studentId)=>rpc('remove_student_from_class',{p_class:classId,p_student:studentId}),
    /* Mã lớp: tạo mã mới (máy chủ thu hồi mọi mã cũ trong cùng giao dịch). */
    regenClassCode:(classId)=>rpc('regen_class_code',{p_class:classId}),
    /* GV tạo tài khoản học sinh qua Auth Admin API rồi thêm vào lớp của mình. */
    createStudentAccount:(email,fullName,password,classId)=>invokeAdmin({action:'create-student-account',email,full_name:fullName,password,class_id:classId||null}),

    /* ----- Khóa học (mỗi lớp dùng một khóa học chứa toàn bộ nội dung) ----- */
    listCourses:(classId)=>from('courses').select('id,class_id,title,description,sequential_unlock,created_at').eq('class_id',classId).order('created_at'),
    listCoursesForClasses:(classIds)=>classIds.length?from('courses').select('id,class_id,title,description,sequential_unlock,created_at').in('class_id',classIds).order('created_at'):Promise.resolve({data:[],error:null}),
    createCourse:(row)=>from('courses').insert(row).select('id,class_id,title,description,sequential_unlock,created_at').single(),
    getCourseLearningSettings:(id)=>from('courses').select('id,sequential_unlock,lesson_unlock_mastery_threshold,gap_open_threshold,gap_close_threshold,mastery_need_threshold,mastery_good_threshold,recommendation_review_threshold,recommendation_advanced_threshold,practice_review_question_count,practice_targeted_question_count,practice_advanced_question_count').eq('id',id).single(),
    saveLearningSettings:(row)=>rpc('update_learning_settings',{p_class:row.class_id,p_sequential_unlock:row.sequential_unlock,p_lesson_unlock_mastery_threshold:row.lesson_unlock_mastery_threshold,p_gap_open_threshold:row.gap_open_threshold,p_gap_close_threshold:row.gap_close_threshold,p_mastery_need_threshold:row.mastery_need_threshold,p_mastery_good_threshold:row.mastery_good_threshold,p_recommendation_review_threshold:row.recommendation_review_threshold,p_recommendation_advanced_threshold:row.recommendation_advanced_threshold,p_practice_review_question_count:row.practice_review_question_count,p_practice_targeted_question_count:row.practice_targeted_question_count,p_practice_advanced_question_count:row.practice_advanced_question_count,p_allow_advanced_recommendation_skip:row.allow_advanced_recommendation_skip}),
    listClassContentShares:(classId)=>from('class_content_shares').select('id,source_class_id,target_class_id,enabled,share_learning_folder,share_assignments,share_questions').eq('source_class_id',classId),
    listClassContentShareItemSettings:(shareIds)=>shareIds.length?from('class_content_share_item_settings').select('share_id,item_type,source_id,enabled').in('share_id',shareIds):Promise.resolve({data:[],error:null}),
    setClassContentShare:(sourceClass,targetClass,enabled,learningFolder,assignments,questions)=>rpc('set_class_content_share',{p_source_class:sourceClass,p_target_class:targetClass,p_enabled:enabled,p_share_learning_folder:learningFolder,p_share_assignments:assignments,p_share_questions:questions}),
    setClassContentShareItem:(shareId,itemType,itemId,enabled)=>rpc('set_class_content_share_item',{p_share:shareId,p_item_type:itemType,p_item_id:itemId,p_enabled:enabled}),
    listClassContentShareFiles:(classId)=>rpc('list_class_content_share_files',{p_source_class:classId}),
    copyResourceFile:(sourcePath,targetPath)=>supabaseClient.storage.from('educmind-resources').copy(sourcePath,targetPath),
    getStudentLessonUnlockStates:(courseId)=>rpc('student_course_lesson_unlock_states',{p_course:courseId}),

    /* ----- Chủ đề, bài học, mục tiêu ----- */
    listTopics:(courseId)=>from('course_topics').select('id,course_id,title,description,display_order,status').eq('course_id',courseId).order('display_order').order('created_at'),
    createTopic:(row)=>from('course_topics').insert(row).select().single(),
    updateTopic:(id,row)=>from('course_topics').update(row).eq('id',id).select().single(),
    deleteTopic:(id)=>from('course_topics').delete().eq('id',id).select('id'),
    listLessons:(courseId)=>from('lessons').select('id,course_id,topic_id,title,description,display_order,status').eq('course_id',courseId).order('display_order').order('created_at'),
    createLesson:(row)=>from('lessons').insert(row).select().single(),
    updateLesson:(id,row)=>from('lessons').update(row).eq('id',id).select().single(),
    deleteLesson:(id)=>from('lessons').delete().eq('id',id).select('id'),
    listObjectives:(lessonIds)=>from('learning_objectives').select('id,lesson_id,code,description').in('lesson_id',lessonIds).order('code'),
    createObjective:(row)=>from('learning_objectives').insert(row).select().single(),
    createObjectives:(rows)=>from('learning_objectives').insert(rows).select('id,lesson_id,code,description'),
    updateObjective:(id,row)=>from('learning_objectives').update(row).eq('id',id).select().single(),
    deleteObjective:(id)=>from('learning_objectives').delete().eq('id',id).select('id'),

    /* ----- Tài liệu đính kèm bài học (resources + kho educmind-resources) -----
       Đường dẫn tệp: <mã lớp>/<thời gian>-<tên tệp>. Máy chủ kiểm tra quyền đọc/ghi theo đường dẫn. */
    listResources:(courseId)=>from('resources').select('id,course_id,lesson_id,kind,url,file_name,storage_path,file_size_bytes,mime_type,created_at').eq('course_id',courseId).order('created_at'),
    createResource:(row)=>from('resources').insert(row).select().single(),
    /* Xóa hẳn dòng và tệp trong kho (tệp đã xóa không khôi phục được). */
    deleteResource:(id)=>from('resources').delete().eq('id',id).select('id,storage_path'),
    uploadResourceFile:(path,file,contentType,onProgress)=>storageUpload('educmind-resources',path,file,contentType,false,onProgress),
    removeResourceFile:(path)=>supabaseClient.storage.from('educmind-resources').remove([path]),
    downloadResourceFile:(path)=>supabaseClient.storage.from('educmind-resources').download(path),
    resourcePreviewFileInfo:(id)=>from('resources').select('id,storage_path,file_name,mime_type,kind')
      .eq('id',id).eq('kind','FILE').is('deleted_at',null).single(),
    resourceFileUrl:(path,name)=>supabaseClient.storage.from('educmind-resources').createSignedUrl(path,3600,name?{download:name}:undefined),
    listBuddyResourceIngestion:(resourceIds)=>resourceIds.length
      ?from('buddy_resource_ingestion').select('resource_id,status,chunk_count,error_code,updated_at').in('resource_id',resourceIds)
      :Promise.resolve({data:[],error:null}),
    queueBuddyResourceIngestion:(resourceId)=>rpc('queue_buddy_resource_ingestion',{
      p_resource:resourceId,
    }),
    saveBuddyResourceChunks:(resourceId,contentHash,chunks)=>rpc('save_buddy_resource_chunks',{
      p_resource:resourceId,p_content_hash:contentHash,p_chunks:chunks,
    }),
    recordBuddyResourceIngestionFailure:(resourceId,errorCode)=>rpc('record_buddy_resource_ingestion_failure',{
      p_resource:resourceId,p_error_code:errorCode,
    }),

    /* ----- Bài tập và bài nộp ----- */
    listAssignments:(courseId)=>from('assignments').select('id,course_id,topic_id,lesson_id,title,description,due_at,allow_late,late_close_at,post_deadline_attempts,max_score,unlock_mastery_threshold,status,created_at').eq('course_id',courseId).order('due_at'),
    createAssignment:(row)=>from('assignments').insert({...row,created_by:me()}).select().single(),
    updateAssignment:(id,row)=>from('assignments').update(row).eq('id',id).select().single(),
    deleteAssignment:(id)=>from('assignments').delete().eq('id',id).select('id'),
    listAssignmentObjectives:(assignmentIds)=>from('assignment_objectives').select('assignment_id,objective_id').in('assignment_id',assignmentIds),
    addAssignmentObjectives:(rows)=>from('assignment_objectives').insert(rows).select(),
    removeAssignmentObjectives:(assignmentId,objectiveIds)=>from('assignment_objectives').delete().eq('assignment_id',assignmentId).in('objective_id',objectiveIds).select(),
    listSubmissions:(assignmentIds)=>assignmentIds.length?from('assignment_submissions').select('id,assignment_id,student_id,status,feedback,graded_at,submitted_at,question_grading_enabled,correct_count,evaluated_count').in('assignment_id',assignmentIds).eq('is_practice_attempt',false):Promise.resolve({data:[],error:null}),
    listPracticeAttempts:(assignmentIds)=>assignmentIds.length?from('assignment_submissions').select('id,assignment_id,student_id,status,feedback,graded_at,submitted_at,question_grading_enabled,correct_count,evaluated_count,is_practice_attempt,practice_attempt_number,submission_token').in('assignment_id',assignmentIds).eq('is_practice_attempt',true):Promise.resolve({data:[],error:null}),
    updateAssignmentSubmissionFeedback:(submissionId,feedback)=>from('assignment_submissions').update({feedback}).eq('id',submissionId).select('id').single(),
    /* Học sinh nộp hoặc sửa bài: một bài nộp cho mỗi (bài tập, học sinh). status: SUBMITTED trước hạn, LATE sau hạn (khi bài cho nộp muộn). */
    submitAssignmentAttempt:(assignmentId,attemptToken,answers)=>rpc('submit_assignment_attempt',{p_assignment:assignmentId,p_attempt_token:attemptToken,p_answers:answers}).single(),
    abandonAssignmentAttempt:(assignmentId,attemptToken)=>rpc('abandon_assignment_attempt',{p_assignment:assignmentId,p_attempt_token:attemptToken}).single(),
    deleteUngradedSubmission:(submissionId)=>rpc('delete_ungraded_submission',{p_submission:submissionId}),
    listAssignmentQuestions:(assignmentIds)=>from('assignment_questions').select('assignment_id,question_id,display_order,weight').in('assignment_id',assignmentIds).order('display_order'),
    addAssignmentQuestions:(rows)=>from('assignment_questions').insert(rows).select(),
    updateAssignmentQuestion:(assignmentId,questionId,row)=>from('assignment_questions').update(row).eq('assignment_id',assignmentId).eq('question_id',questionId).select(),
    removeAssignmentQuestion:(assignmentId,questionId)=>from('assignment_questions').delete().eq('assignment_id',assignmentId).eq('question_id',questionId).select(),
    listAssignmentQuestionDetails:(courseId)=>from('questions').select('id,course_id,content,kind,options,correct_answer,difficulty,bloom_level,media').eq('course_id',courseId),
    listAssignmentAnswers:(submissionIds)=>from('assignment_submission_answers').select('submission_id,question_id,answer_content,is_correct,feedback,graded_by,graded_at').in('submission_id',submissionIds),
    saveAssignmentAnswers:(rows)=>from('assignment_submission_answers').upsert(rows,{onConflict:'submission_id,question_id'}).select(),
    gradeAssignmentAnswer:(submission,question,isCorrect,feedback)=>rpc('grade_assignment_answer',{p_submission:submission,p_question:question,p_is_correct:isCorrect,p_feedback:feedback}),
    getAssignmentQuestions:(assignmentId)=>rpc('student_assignment_questions',{x:assignmentId}),
    checkAssignmentAnswer:(assignmentId,questionId,answer)=>rpc('check_student_assignment_answer',{p_assignment:assignmentId,p_question:questionId,p_answer:answer}),

    /* ----- Ngân hàng câu hỏi -----
       options: mảng chuỗi lựa chọn. correct_answer: SINGLE_CHOICE = số thứ tự lựa chọn (từ 0); MULTIPLE_CHOICE = mảng số thứ tự;
       TRUE_FALSE = true/false; SHORT_ANSWER = câu trả lời ngắn do giáo viên đánh dấu đúng/sai. */
    listQuestions:(courseId)=>from('questions').select('id,course_id,content,kind,options,correct_answer,explain,difficulty,bloom_level,media,source_type,source_file_name,imported_at').eq('course_id',courseId),
    /* Nhập hàng loạt từ tệp Excel/CSV. */
    createQuestions:(rows)=>from('questions').insert(rows.map((r)=>({...r,created_by:me()}))).select('id'),
    createQuestion:(row)=>from('questions').insert({...row,created_by:me()}).select().single(),
    updateQuestion:(id,row)=>from('questions').update(row).eq('id',id).select().single(),
    deleteQuestion:(id)=>from('questions').delete().eq('id',id).select('id'),
    deleteQuestions:(courseId)=>from('questions').delete().eq('course_id',courseId).select('id'),
    listQuestionObjectives:(questionIds)=>from('question_objectives').select('question_id,objective_id').in('question_id',questionIds),
    addQuestionObjectives:(rows)=>from('question_objectives').insert(rows).select(),
    removeQuestionObjectives:(questionId,objectiveIds)=>from('question_objectives').delete().eq('question_id',questionId).in('objective_id',objectiveIds).select(),

    /* ----- Đánh giá học tập (máy chủ tự tính; ở đây chỉ đọc) ----- */
    listMastery:(objectiveIds)=>from('mastery').select('student_id,objective_id,mastery_score,evidence_count,updated_at').in('objective_id',objectiveIds),
    listEvidence:(objectiveIds)=>from('learning_evidence').select('id,student_id,objective_id,source_type,source_id,score,observed_at').in('objective_id',objectiveIds).order('observed_at',{ascending:false}),
    listGaps:(objectiveIds)=>from('knowledge_gaps').select('id,student_id,objective_id,status,reason,dismiss_reason,opened_at,resolved_at,dismissed_at').in('objective_id',objectiveIds).order('opened_at',{ascending:false}),
    dismissGap:(gapId,reason)=>rpc('dismiss_knowledge_gap',{p_gap:gapId,p_reason:reason}),
    listRecommendations:()=>from('recommendations').select('id,student_id,objective_id,kind,reason,status,created_at,responded_at').order('created_at',{ascending:false}),
    /* Học sinh trả lời gợi ý: ACCEPTED hoặc DISMISSED. */
    respondRecommendation:(id,status)=>from('recommendations').update({status,responded_at:now()}).eq('id',id).select('id,status').single(),
    startPractice:(recommendationId)=>rpc('start_practice_session_with_media',{p_recommendation:recommendationId}),
    submitPracticeAnswer:(sessionId,questionId,answer)=>rpc('submit_practice_answer',{p_session:sessionId,p_question:questionId,p_answer:answer}),
    listPracticeSessions:(objectiveIds)=>objectiveIds.length?from('practice_sessions').select('id,objective_id,recommendation_id,kind,status,question_count,correct_count,score,success_threshold,started_at,completed_at').in('objective_id',objectiveIds).order('started_at',{ascending:false}):Promise.resolve({data:[],error:null}),

    /* ----- Thông báo ----- */
    listNotifications:(classId,limit)=>from('notifications').select('id,type,title,content,is_read,created_at,payload').eq('user_id',me()).or(classId?`payload->>class_id.eq.${classId},payload->>class_id.is.null`:'payload->>class_id.is.null').order('created_at',{ascending:false}).limit(limit||30),
    markNotificationRead:(id)=>from('notifications').update({is_read:true,read_at:now()}).eq('id',id).eq('user_id',me()).select('id'),
    markAllNotificationsRead:(classId)=>from('notifications').update({is_read:true,read_at:now()}).eq('user_id',me()).eq('is_read',false).or(classId?`payload->>class_id.eq.${classId},payload->>class_id.is.null`:'payload->>class_id.is.null').select('id'),
    deleteNotification:(id)=>from('notifications').delete().eq('id',id).eq('user_id',me()).select('id'),
    deleteAllNotifications:(classId)=>from('notifications').delete().eq('user_id',me()).or(classId?`payload->>class_id.eq.${classId},payload->>class_id.is.null`:'payload->>class_id.is.null').select('id'),

    /* ----- Nhóm 3: trò chơi ôn tập ----- */
    /* Câu hỏi trắc nghiệm cho trò chơi (học sinh chỉ đọc được qua RPC này). */
  };
})();
