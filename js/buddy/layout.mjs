// Khung HTML tĩnh trong Shadow DOM của Buddy.
// Mọi dữ liệu động (tên lớp, người dùng, tin nhắn) phải được gán bằng textContent hoặc thuộc tính an toàn.
export const layout = `
  <svg xmlns="http://www.w3.org/2000/svg" class="symbols" aria-hidden="true">
    <symbol id="pause" viewBox="0 0 24 24"><path d="M8 6v12m8-12v12" stroke-width="3.4"/></symbol>
    <symbol id="play" viewBox="0 0 24 24"><path d="m7 5 11 7-11 7z" fill="currentColor"/></symbol>
    <symbol id="new" viewBox="0 0 24 24"><path d="M12 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-6M16 5l3 3m1.7-4.7a2 2 0 0 1 0 2.9L11 16l-4 1 1-4 9.8-9.7a2 2 0 0 1 2.9 0Z"/></symbol>
    <symbol id="minus" viewBox="0 0 24 24"><path d="M5 12h14"/></symbol>
    <symbol id="shrink" viewBox="0 0 24 24"><path d="M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3"/></symbol>
    <symbol id="expand" viewBox="0 0 24 24"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/></symbol>
    <symbol id="sidebar" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/></symbol>
    <symbol id="more" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="19" cy="12" r="1.7" fill="currentColor"/></symbol>
    <symbol id="close" viewBox="0 0 24 24"><path d="m5 5 14 14M5 19 19 5"/></symbol>
    <symbol id="trash" viewBox="0 0 24 24"><path d="M3 6h18M8 6V3h8v3m-9 0 1 15h8l1-15M10 10v7m4-7v7"/></symbol>
    <symbol id="book" viewBox="0 0 24 24"><path d="M12 6c-3-2-6-2.5-10-1v14c4-1.5 7-1 10 1 3-2 6-2.5 10-1V5c-4-1.5-7-1-10 1Zm0 0v14"/></symbol>
    <symbol id="work" viewBox="0 0 24 24"><path d="M8 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M8.5 13l2.5 2.5 5-5"/><rect x="8" y="2" width="8" height="5" rx="2"/></symbol>
    <symbol id="plan" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.3"/><path d="M12 7v5l3.5 2.5"/></symbol>
    <symbol id="progress" viewBox="0 0 24 24"><path d="M4 20v-3m7 3v-7m7 7V9M3 12l6-6 4 3 7-6m-5 0h5v5"/></symbol>
    <symbol id="trend" viewBox="0 0 24 24"><path d="m3 17 6-6 4 4 8-9M15 6h6v6"/></symbol>
    <symbol id="practice" viewBox="0 0 24 24"><path d="M6 8v8m12-8v8M3 10v4m18-4v4M6 12h12"/></symbol>
    <symbol id="query" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5M8 10.5h5m-2.5-2.5v5"/></symbol>
    <symbol id="overview" viewBox="0 0 24 24"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5"/><rect x="13" y="10" width="8" height="11" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/></symbol>
    <symbol id="people" viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 6 0 0 1 14 0m0-15a3.5 3.5 0 0 1 0 6.5m2 3a6 6 0 0 1 4 5.5"/></symbol>
    <symbol id="arrow" viewBox="0 0 24 24"><path d="M5 19 19 5M6 5h13v13"/></symbol>
    <symbol id="spark" viewBox="0 0 24 24"><path d="M10 4c1.3 6.5 2.5 8 8 9-5.5 1-6.7 2.5-8 9-1.3-6.5-2.5-8-8-9 5.5-1 6.7-2.5 8-9Zm9-2v6m-3-3h6m-2 12v4m-2-2h4"/></symbol>
    <symbol id="send" viewBox="0 0 24 24"><path d="m4 12 8-8 8 8M12 4v16" stroke-width="2.2"/></symbol>
    <symbol id="stop" viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></symbol>
    <symbol id="info" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v5m0-9v.5"/></symbol>
    <symbol id="idea" viewBox="0 0 24 24"><path d="M9 16c0-3-4-3-4-8a7 7 0 0 1 14 0c0 5-4 5-4 8ZM9 19h6m-5 3h4M9 8l3 3 3-3m-3 3v4"/></symbol>
    <symbol id="heart" viewBox="0 0 24 24"><path d="M12 21C-6 10 5-1 12 6c7-7 18 4 0 15Z"/></symbol>
    <symbol id="hand" viewBox="0 0 24 24"><path d="m8 13-4-7a1.4 1.4 0 0 1 2.4-1.4l3 5.2L7 5a1.4 1.4 0 0 1 2.5-1.3l3.4 6-2.1-4a1.4 1.4 0 0 1 2.5-1.3l4.4 8V10a1.6 1.6 0 0 1 3.2 0v4A7.5 7.5 0 0 1 7 18l-4-7a1.4 1.4 0 0 1 2.5-1.3ZM2 17q1 4 5 5M17 2q4 1 5 5"/></symbol>
    <symbol id="puzzle" viewBox="0 0 24 24"><path d="M4 6h5a3 3 0 1 1 5 0h4v5a3 3 0 1 1 0 5v5h-5a3 3 0 1 0-5 0H3v-5a3 3 0 1 0 0-5V7q0-1 1-1Z"/></symbol>
    <symbol id="shield" viewBox="0 0 24 24"><path d="m12 2 8 3v6q0 7-8 11-8-4-8-11V5Zm-4 9 3 3 5-5"/></symbol>
    <symbol id="trophy" viewBox="0 0 24 24"><path d="M6 3h12v5a6 6 0 0 1-12 0ZM6 5H2q0 6 5 6m11-6h4q0 6-5 6m-5 3v4m-4 3 1-3h6l1 3Zm-2 0h12"/></symbol>
    <symbol id="rocket" viewBox="0 0 24 24"><path d="M8 13Q12 2 22 2q0 10-11 14Zm0-1H3l3-5 6-1m0 10v5l5-3 1-6M7 17q-4 0-5 5 5-1 5-5Z"/><circle cx="16" cy="8" r="1.7"/></symbol>
    <symbol id="no-network" viewBox="0 0 24 24"><path d="m2 2 20 20M2 9l3-2m4-2q7-1 13 4M5 13l4-2m5-1q3 0 5 3M8 17q4-3 7-1m-3 4h.1"/></symbol>
    <symbol id="empty-box" viewBox="0 0 24 24"><path d="m2 6 7-3 3 4-7 3Zm20 0-7-3-3 4 7 3ZM4 10v8l8 4 8-4v-8M4 11l8 4 8-4m-8 4v7"/></symbol>
    <symbol id="gear" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.5"/><path d="M10 2h4l.6 2.7 2.2.9 2.4-1.2 2.2 3.7-2.1 1.9v4l2.1 1.9-2.2 3.7-2.4-1.2-2.2.9L14 22h-4l-.6-2.7-2.2-.9-2.4 1.2-2.2-3.7L4.7 14v-4L2.6 8.1l2.2-3.7 2.4 1.2 2.2-.9Z"/></symbol>
  </svg>
  <div class="experience">
    <section id="buddy" tabindex="-1" aria-label="Cửa sổ EducMind Buddy" data-mood="welcome">
      <aside class="scene" aria-label="Biểu cảm của Buddy">
        <svg class="sky" viewBox="0 0 500 700" preserveAspectRatio="none" aria-hidden="true">
          <g fill="white">
            <path opacity=".45" d="M500 110q-25-14-43 5c-30-16-58 3-64 24-13-4-26 2-32 13h139Z"/>
            <path opacity=".42" d="M0 298q21-10 34 6c25-6 42 9 44 20 12 0 20 4 23 12H0Z"/>
            <path opacity=".4" d="M0 523c22-26 63-19 75 2 42-16 91 18 93 44q45-10 64 41h268v90H0Z"/>
            <path opacity=".47" d="M500 460c-39-14-71 5-79 29-22-4-50 8-50 35-32-8-81 19-75 54H0v122h500Z"/>
            <path opacity=".5" d="M0 562c78-41 151-2 166 34 63-23 152-21 180-5 45-55 84-39 110-33 5-14 30-16 44-10v152H0Z"/>
          </g>
        </svg>
        <div class="scene-tools">
          <span class="status" role="status" aria-atomic="true">Sẵn sàng</span>
          <button type="button" id="motion" class="icon-button" aria-label="Tạm dừng chuyển động" title="Tạm dừng chuyển động"><svg aria-hidden="true"><use href="#pause"/></svg></button>
        </div>
        <div class="stage">
          <svg class="plane" viewBox="0 0 152 124" fill="none" aria-hidden="true">
            <path d="M-3 110C39 111 70 94 54 75c-15-18-36 9-11 13 19 4 43-6 64-43" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-dasharray="4 7"/>
            <g stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m71 22 72-14-37 50-7-22Z" fill="#ffffff"/><path d="m99 36 44-28-53 18-19-4Z" fill="#bfd3ff"/><path d="m90 26 9 10-3 11Z" fill="#afbcff"/></g>
          </svg>
          <svg class="atom" viewBox="-36 -36 72 72" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><ellipse rx="32" ry="11"/><ellipse rx="32" ry="11" transform="rotate(60)"/><ellipse rx="32" ry="11" transform="rotate(-60)"/><circle r="4" fill="currentColor"/></svg>
          <i class="glint star-a" aria-hidden="true"></i><i class="glint star-b" aria-hidden="true"></i><i class="glint star-c" aria-hidden="true"></i><i class="glint star-d" aria-hidden="true"></i>
          <div class="speech"><span id="phrase">Mình là Buddy!</span><svg aria-hidden="true"><use href="#spark"/></svg></div>
          <div class="performer" aria-hidden="true"></div>
          <div class="confetti" aria-hidden="true"></div>
        </div>
        <aside id="history-panel" class="history-panel" aria-label="Lịch sử hội thoại" hidden>
          <div class="history-heading">
            <div class="history-heading-title">
              <h2 title="Lịch sử gần đây">Lịch sử gần đây</h2>
              <button type="button" id="history-settings" class="history-settings" title="Cài đặt EducMind Buddy" aria-label="Cài đặt EducMind Buddy"><svg aria-hidden="true"><use href="#gear"/></svg></button>
            </div>
            <button type="button" id="history-new-chat" class="history-new-chat"><svg aria-hidden="true"><use href="#new"/></svg><span>Cuộc trò chuyện mới</span></button>
          </div>
          <p id="history-status" role="status" hidden></p>
          <div id="history-list" role="list"></div>
        </aside>
        <aside id="resource-viewer" class="resource-viewer" aria-label="Xem trước tài liệu" hidden>
          <div class="resource-viewer-header">
            <div class="resource-viewer-title">
              <span>Xem trước tài liệu</span>
              <strong id="resource-viewer-file"></strong>
            </div>
            <button type="button" class="resource-viewer-close" id="resource-viewer-close"
              title="Đóng phần xem trước" aria-label="Đóng phần xem trước"><svg aria-hidden="true"><use href="#close"/></svg></button>
          </div>
          <div id="resource-viewer-status" class="resource-viewer-status" role="status" hidden></div>
          <div id="resource-viewer-content" class="resource-viewer-content"></div>
        </aside>
      </aside>

      <section class="chat" aria-label="Trò chuyện">
        <header class="chat-tools" data-drag-handle>
          <div class="chat-tools-leading">
            <div class="window-controls" aria-label="Điều khiển cửa sổ">
              <button type="button" class="window-control close" id="dismiss" title="Đóng Buddy" aria-label="Đóng Buddy"><svg aria-hidden="true"><use href="#close"/></svg></button>
              <button type="button" class="window-control minimize" id="minimize" title="Thu nhỏ" aria-label="Thu nhỏ"><svg aria-hidden="true"><use href="#minus"/></svg></button>
              <button type="button" class="window-control zoom" id="dock" title="Khôi phục cửa sổ nhỏ" aria-label="Khôi phục cửa sổ nhỏ"><svg aria-hidden="true"><use href="#shrink"/></svg></button>
            </div>
            <button type="button" class="icon-button" id="history-toggle" title="Lịch sử hội thoại" aria-label="Lịch sử hội thoại" aria-controls="history-panel" aria-expanded="false"><svg aria-hidden="true"><use href="#sidebar"/></svg></button>
          </div>
          <div class="context"><svg aria-hidden="true"><use href="#book"/></svg><span id="class-label"></span><img id="greeting-avatar" class="greeting-avatar" alt="" aria-hidden="true" draggable="false"></div>
          <button type="button" class="icon-button" id="new-chat" title="Cuộc trò chuyện mới" aria-label="Cuộc trò chuyện mới"><svg aria-hidden="true"><use href="#new"/></svg></button>
        </header>
        <div id="notice" role="status" hidden></div>
        <div id="welcome">
          <h2><span id="greeting"></span></h2>
          <p id="invitation"></p>
          <div class="prompts"></div>
          <p id="prompt-status" role="status" aria-live="polite" hidden></p>
        </div>
        <div id="messages" role="log" aria-live="polite" aria-label="Tin nhắn" aria-relevant="additions" tabindex="0" hidden></div>
        <div id="followups" aria-label="Hỏi tiếp" hidden></div>
        <form id="composer">
          <div class="input-row">
            <svg class="input-icon" aria-hidden="true"><use href="#spark"/></svg>
            <textarea id="question" rows="1" autocomplete="off" placeholder="Cứ thoải mái hỏi Buddy…" aria-label="Nhập câu hỏi cho Buddy" aria-describedby="counter" aria-haspopup="listbox" aria-controls="resource-picker" aria-expanded="false"></textarea>
            <div id="resource-picker" role="listbox" aria-label="Tài liệu đã được Buddy lập chỉ mục" hidden></div>
            <button id="send-button" aria-label="Gửi" title="Gửi" disabled><svg aria-hidden="true"><use href="#send"/></svg></button>
          </div>
          <div id="resource-selection" class="resource-selection" hidden>
            <svg aria-hidden="true"><use href="#book"/></svg><span id="resource-selection-name"></span>
            <button type="button" id="resource-selection-preview" class="resource-selection-preview">Xem trước</button>
            <button type="button" id="resource-selection-remove" aria-label="Bỏ chọn tài liệu"><svg aria-hidden="true"><use href="#close"/></svg></button>
          </div>
          <div id="ai-fallback-row" class="ai-fallback" hidden>
            <div class="ai-fallback-copy">
              <span>Gemini hỗ trợ khi cần</span>
              <small id="ai-fallback-description"></small>
            </div>
            <button type="button" id="ai-fallback-toggle" class="ai-fallback-toggle" role="switch" aria-checked="false">
              <img id="ai-fallback-image" alt="" aria-hidden="true" draggable="false">
            </button>
          </div>
          <div class="form-meta">
            <span><svg aria-hidden="true"><use href="#info"/></svg><span id="disclaimer"></span></span>
            <span id="counter">0/1.500</span>
          </div>
        </form>
      </section>
      <button type="button" class="resize-handle" data-resize="n" title="Kéo cạnh trên để thay đổi kích thước" aria-label="Kéo cạnh trên để thay đổi kích thước cửa sổ"></button>
      <button type="button" class="resize-handle" data-resize="ne" title="Kéo góc trên bên phải để thay đổi kích thước" aria-label="Kéo góc trên bên phải để thay đổi kích thước cửa sổ"></button>
      <button type="button" class="resize-handle" data-resize="e" title="Kéo cạnh phải để thay đổi kích thước" aria-label="Kéo cạnh phải để thay đổi kích thước cửa sổ"></button>
      <button type="button" class="resize-handle" data-resize="se" title="Kéo góc dưới bên phải để thay đổi kích thước" aria-label="Kéo góc dưới bên phải để thay đổi kích thước cửa sổ"></button>
      <button type="button" class="resize-handle" data-resize="s" title="Kéo cạnh dưới để thay đổi kích thước" aria-label="Kéo cạnh dưới để thay đổi kích thước cửa sổ"></button>
      <button type="button" class="resize-handle" data-resize="sw" title="Kéo góc dưới bên trái để thay đổi kích thước" aria-label="Kéo góc dưới bên trái để thay đổi kích thước cửa sổ"></button>
      <button type="button" class="resize-handle" data-resize="w" title="Kéo cạnh trái để thay đổi kích thước" aria-label="Kéo cạnh trái để thay đổi kích thước cửa sổ"></button>
      <button type="button" class="resize-handle" data-resize="nw" title="Kéo góc trên bên trái để thay đổi kích thước" aria-label="Kéo góc trên bên trái để thay đổi kích thước cửa sổ"></button>
    </section>
    <button type="button" id="launcher" aria-label="Mở EducMind Buddy" aria-controls="buddy" hidden>
      <img alt=""><span>Buddy</span>
    </button>
  </div>`;
