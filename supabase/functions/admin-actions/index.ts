import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    if (!supabaseUrl || !serviceRoleKey || !anonKey) throw new Error('Máy chủ chưa được cấu hình đầy đủ.');

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) throw new Error('Phiên đăng nhập không hợp lệ. Hãy đăng nhập lại.');
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) throw new Error('Phiên đăng nhập không hợp lệ. Hãy đăng nhập lại.');

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: actor, error: actorError } = await admin
      .from('profiles')
      .select('id,email,role')
      .eq('id', userData.user.id)
      .maybeSingle();
    if (actorError || !actor) throw new Error('Không xác định được tài khoản đang đăng nhập.');

    const body = await req.json();
    const action = body.action;
    const targetId = body.user_id;

    if (action === 'create-student-account') {
      if (actor.role !== 'TEACHER') throw new Error('Chỉ giáo viên mới được tạo tài khoản học sinh.');

      const email = String(body.email || '').trim().toLowerCase();
      const fullName = String(body.full_name || '').trim();
      const password = String(body.password || '');
      const classId = String(body.class_id || '');
      if (!/^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/.test(email) || email.length > 254) {
        throw new Error('Địa chỉ email không hợp lệ.');
      }
      if (fullName.length < 2 || fullName.length > 120) throw new Error('Họ và tên phải dài từ 2 đến 120 ký tự.');
      if (password.length < 6 || password.length > 72) throw new Error('Mật khẩu phải dài từ 6 đến 72 ký tự.');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(classId)) {
        throw new Error('Không xác định được lớp cần thêm học sinh.');
      }

      const { data: ownedClass, error: classError } = await admin
        .from('classes')
        .select('id')
        .eq('id', classId)
        .eq('owner_teacher_id', actor.id)
        .is('deleted_at', null)
        .maybeSingle();
      if (classError) throw classError;
      if (!ownedClass) throw new Error('Bạn không quản lý lớp này.');

      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName, role: 'STUDENT' },
      });
      if (createError) {
        if (createError.code === 'email_exists' || /already (?:been )?registered/i.test(createError.message)) {
          throw new Error('Email đã được sử dụng cho một tài khoản khác.');
        }
        throw createError;
      }
      if (!created.user) throw new Error('Không nhận được kết quả tạo tài khoản học sinh.');

      const { data: membership, error: membershipError } = await userClient.rpc('add_student_by_email', {
        p_class: classId,
        p_email: email,
      });
      if (membershipError || membership !== 'ADDED') {
        const membershipMessages: Record<string, string> = {
          ALREADY_MEMBER: 'Học sinh này đã ở trong lớp.',
          NOT_FOUND: 'Không tìm thấy hồ sơ tài khoản vừa tạo.',
          NOT_A_STUDENT: 'Tài khoản vừa tạo không có vai trò học sinh.',
        };
        const reason = membershipError?.message || membershipMessages[String(membership)] || 'Không thể thêm học sinh vào lớp.';
        const { error: cleanupError } = await admin.auth.admin.deleteUser(created.user.id);
        if (cleanupError) {
          throw new Error(`${reason} Tài khoản đã được tạo nhưng không thể xóa sau khi thêm vào lớp thất bại: ${cleanupError.message}`);
        }
        throw new Error(`${reason} Tài khoản vừa tạo đã được xóa.`);
      }

      return new Response(JSON.stringify({ ok: true, user_id: created.user.id }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (actor.role !== 'ADMIN') throw new Error('Chỉ quản trị viên mới được thực hiện thao tác này.');

    if (action === 'reset-account-password') {
      if (!targetId) throw new Error('Không xác định được tài khoản cần thao tác.');
      if (targetId === actor.id) throw new Error('Không thể đặt lại mật khẩu của chính tài khoản quản trị viên đang đăng nhập.');
      const password = String(body.password || '');
      if (password.length < 8 || password.length > 72) {
        throw new Error('Mật khẩu mặc định cần từ 8 đến 72 ký tự.');
      }

      const { data: target, error: targetError } = await admin
        .from('profiles')
        .select('id,email,role')
        .eq('id', targetId)
        .maybeSingle();
      if (targetError || !target) throw new Error('Không tìm thấy tài khoản.');
      if (target.role === 'ADMIN') throw new Error('Không thể đặt lại mật khẩu của tài khoản quản trị viên.');

      const { error: passwordError } = await admin.auth.admin.updateUserById(targetId, { password });
      if (passwordError) throw passwordError;

      await admin.from('admin_audit_logs').insert({
        actor_user_id: actor.id,
        actor_email: actor.email || '',
        action: 'RESET_DEFAULT_PASSWORD',
        target_type: 'ACCOUNT',
        target_id: targetId,
        target_label: target.email || '',
        result: 'SUCCESS',
        details: { scope: 'single', password_changed: true },
      });
      return new Response(JSON.stringify({ ok: true, updated: 1 }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (action === 'reset-all-passwords') {
      const password = String(body.password || '');
      if (password.length < 8 || password.length > 72) {
        throw new Error('Mật khẩu mặc định cần từ 8 đến 72 ký tự.');
      }

      const { data: targets, error: targetsError } = await admin
        .from('profiles')
        .select('id,email,role')
        .in('role', ['TEACHER', 'STUDENT']);
      if (targetsError) throw targetsError;

      let updated = 0;
      let failed = 0;
      const errors: Array<{ user_id: string; error: string }> = [];
      for (const target of targets || []) {
        if (target.id === actor.id) continue;
        const { error: passwordError } = await admin.auth.admin.updateUserById(target.id, { password });
        if (passwordError) {
          failed++;
          errors.push({ user_id: target.id, error: passwordError.message });
          continue;
        }
        updated++;
      }

      await admin.from('admin_audit_logs').insert({
        actor_user_id: actor.id,
        actor_email: actor.email || '',
        action: 'RESET_DEFAULT_PASSWORD',
        target_type: 'ACCOUNT_BULK',
        target_label: 'Tài khoản Giáo viên/Học sinh',
        result: failed ? 'PARTIAL' : 'SUCCESS',
        details: {
          scope: 'all_non_administrators',
          updated,
          failed,
          ...(errors.length ? { errors } : {}),
        },
      });
      return new Response(JSON.stringify({ ok: true, updated, failed }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (action === 'lock-account' || action === 'unlock-account') {
      if (!targetId) throw new Error('Không xác định được tài khoản cần thao tác.');
      if (targetId === actor.id) throw new Error('Không thể khóa chính tài khoản quản trị viên đang đăng nhập.');
      const { data: target, error: targetError } = await admin
        .from('profiles')
        .select('id,email,role')
        .eq('id', targetId)
        .maybeSingle();
      if (targetError || !target) throw new Error('Không tìm thấy tài khoản.');
      if (target.role === 'ADMIN') throw new Error('Không thể khóa tài khoản quản trị viên.');
      const locked = action === 'lock-account';
      const { error: authError } = await admin.auth.admin.updateUserById(targetId, {
        ban_duration: locked ? '876000h' : 'none',
      });
      if (authError) throw authError;
      const { error: profileError } = await admin
        .from('profiles')
        .update({ account_locked: locked, updated_at: new Date().toISOString() })
        .eq('id', targetId);
      if (profileError) throw profileError;
      await admin.from('admin_audit_logs').insert({
        actor_user_id: actor.id,
        actor_email: actor.email || '',
        action: locked ? 'LOCK_ACCOUNT' : 'UNLOCK_ACCOUNT',
        target_type: 'ACCOUNT',
        target_id: targetId,
        target_label: target.email || '',
        result: 'SUCCESS',
        details: { account_locked: locked, via: 'auth.admin' },
      });
      return new Response(JSON.stringify({ ok: true }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    if (action === 'delete-account') {
      if (!targetId) throw new Error('Không xác định được tài khoản cần thao tác.');
      if (targetId === actor.id) throw new Error('Không thể xóa chính tài khoản quản trị viên đang đăng nhập.');
      const classHandling = body.class_handling;
      const classTransfers = body.class_transfers;
      const { data: target, error: targetError } = await admin
        .from('profiles')
        .select('id,email,role')
        .eq('id', targetId)
        .maybeSingle();
      if (targetError || !target) throw new Error('Không tìm thấy tài khoản.');
      if (target.role === 'ADMIN') throw new Error('Không thể xóa tài khoản quản trị viên.');
      if (target.role === 'TEACHER') {
        if (!['delete', 'transfer'].includes(classHandling)) {
          throw new Error('Hãy chọn có chuyển lớp giáo viên đang quản lý hay không.');
        }
        if (classHandling === 'delete' && classTransfers !== undefined) {
          throw new Error('Không thể gửi phân công lớp khi chọn xóa lớp.');
        }
        if (classHandling === 'transfer' && !Array.isArray(classTransfers)) {
          throw new Error('Thiếu danh sách phân công lớp cho giáo viên khác.');
        }
      } else if (classHandling !== undefined || classTransfers !== undefined) {
        throw new Error('Chỉ áp dụng lựa chọn chuyển lớp cho tài khoản giáo viên.');
      }
      const { data: attempt, error: auditError } = await admin.from('admin_audit_logs').insert({
        actor_user_id: actor.id,
        actor_email: actor.email || '',
        action: 'DELETE_ACCOUNT',
        target_type: 'ACCOUNT',
        target_id: targetId,
        target_label: target.email || '',
        result: 'ATTEMPT',
        details: {
          initiated: true,
          ...(target.role === 'TEACHER' ? { class_handling: classHandling, requested_transfer_count: classTransfers?.length || 0 } : {}),
        },
      }).select('id').single();
      if (auditError || !attempt) throw auditError || new Error('Không thể ghi nhật ký bắt đầu xóa tài khoản.');
      let transferredClasses = 0;
      if (target.role === 'TEACHER' && classHandling === 'transfer') {
        const { data: transferCount, error: transferError } = await userClient.rpc('admin_transfer_teacher_classes', {
          p_teacher_id: targetId,
          p_transfers: classTransfers,
        });
        if (transferError) {
          const { error: failureAuditError } = await admin.from('admin_audit_logs')
            .update({
              result: 'FAILURE',
              details: { initiated: true, class_handling: classHandling, requested_transfer_count: classTransfers.length, error: transferError.message },
            })
            .eq('id', attempt.id);
          if (failureAuditError) {
            throw new Error(`${transferError.message}. Không thể ghi nhận lỗi chuyển lớp vào nhật ký quản trị: ${failureAuditError.message}`);
          }
          throw transferError;
        }
        transferredClasses = Number(transferCount || 0);
      }
      const { error: deleteError } = await admin.auth.admin.deleteUser(targetId);
      if (deleteError) {
        const { error: failureAuditError } = await admin.from('admin_audit_logs')
          .update({
            result: 'FAILURE',
            details: {
              initiated: true,
              ...(target.role === 'TEACHER' ? { class_handling: classHandling, transferred_classes: transferredClasses } : {}),
              error: deleteError.message,
            },
          })
          .eq('id', attempt.id);
        if (failureAuditError) {
          throw new Error(`${deleteError.message}. Không thể ghi nhận lỗi xóa tài khoản vào nhật ký quản trị: ${failureAuditError.message}`);
        }
        if (transferredClasses) {
          throw new Error(`Đã chuyển ${transferredClasses} lớp nhưng không thể xóa tài khoản: ${deleteError.message}`);
        }
        throw deleteError;
      }
      await admin.from('admin_audit_logs').insert({
        actor_user_id: actor.id,
        actor_email: actor.email || '',
        action: 'DELETE_ACCOUNT',
        target_type: 'ACCOUNT',
        target_id: targetId,
        target_label: target.email || '',
        result: 'SUCCESS',
        details: {
          auth_user_deleted: true,
          ...(target.role === 'TEACHER' ? { class_handling: classHandling, transferred_classes: transferredClasses } : {}),
        },
      });
      return new Response(JSON.stringify({ ok: true }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    if (action === 'invite-accounts') {
      const accounts = body.accounts;
      if (!Array.isArray(accounts) || accounts.length < 1 || accounts.length > 50) {
        throw new Error('Mỗi lần cần cung cấp từ 1 đến 50 tài khoản.');
      }
      /** @type {Set<string>} */
      const seen = new Set();
      const results = [];
      const redirectTo = Deno.env.get('APP_SITE_URL');
      for (const [index, account] of accounts.entries()) {
        const email = String(account?.email || '').trim().toLowerCase();
        const fullName = String(account?.full_name || '').trim();
        const role = String(account?.role || '').toUpperCase();
        if (!/^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/.test(email) || email.length > 254) {
          results.push({ index, email, status: 'failed', error: 'Địa chỉ email không hợp lệ.' });
          continue;
        }
        if (seen.has(email)) {
          results.push({ index, email, status: 'failed', error: 'Email bị lặp trong danh sách.' });
          continue;
        }
        seen.add(email);
        if (!['STUDENT', 'TEACHER'].includes(role)) {
          results.push({ index, email, status: 'failed', error: 'Vai trò phải là Học sinh hoặc Giáo viên.' });
          continue;
        }
        if (fullName.length > 120) {
          results.push({ index, email, status: 'failed', error: 'Họ và tên tối đa 120 ký tự.' });
          continue;
        }

        const inviteOptions = {
          data: { full_name: fullName, role, educmind_password_setup_required: true },
          ...(redirectTo ? { redirectTo } : {}),
        };
        const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, inviteOptions);
        if (inviteError || !invited.user) {
          results.push({ index, email, status: 'failed', error: inviteError?.message || 'Không nhận được kết quả tạo lời mời.' });
          continue;
        }

        const { error: auditError } = await admin.from('admin_audit_logs').insert({
          actor_user_id: actor.id,
          actor_email: actor.email || '',
          action: 'INVITE_ACCOUNT',
          target_type: 'ACCOUNT',
          target_id: invited.user.id,
          target_label: email,
          result: 'SUCCESS',
          details: { role, full_name: fullName, invite_sent: true },
        });
        results.push({
          index,
          email,
          full_name: fullName,
          role,
          status: 'invited',
          audit_error: auditError?.message || null,
        });
      }
      return new Response(JSON.stringify({ results }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    throw new Error('Thao tác không được hỗ trợ.');
  } catch (error) {
    return new Response(JSON.stringify({ error: error?.message || String(error) }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
