/* Trạng thái dùng chung của ứng dụng Supabase. */
const app = document.getElementById('app');
let appReady = false;
let logged = false;
let role = 'T';
let sess = null;
let focusId = null;
let page = 'home';
let sidebarCollapsed = false;
let sidebarWidth = 232;
let authMode = 'login';
let authErr = '';
let authMsg = '';
let authEmail = '';
