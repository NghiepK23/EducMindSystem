import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {layout} from '../../js/buddy/layout.mjs';
import {moveBuddyPanel,resizeBuddyPanel} from '../../js/buddy/window-resize.mjs';

// Đọc CSS và bố cục Buddy để kiểm tra cả cấu trúc HTML lẫn quy tắc hiển thị.
const styles = readFileSync(new URL('../../css/18-buddy.css',import.meta.url),'utf8');

// Kích thước bắt đầu dùng chung cho các bài kiểm tra thay đổi kích thước.
// offsetX/offsetY là độ lệch vị trí; docked cho biết cửa sổ đang ở chế độ ghim.
const start = {
  width:800,height:600,minWidth:360,minHeight:420,maxWidth:1200,maxHeight:800,
  offsetX:0,offsetY:0,docked:false,
};

// Đảm bảo giao diện có tay nắm ở đủ 4 cạnh và 4 góc để kéo thay đổi kích thước.
test('renders resize handles for all four edges and corners',() => {
  // Trích hướng kéo từ các phần tử tay nắm rồi so sánh với đủ 8 hướng hợp lệ.
  const directions = [...layout.matchAll(/class="resize-handle" data-resize="([^"]+)"/g)]
    .map(([,direction]) => direction);

  assert.deepEqual(directions,['n','ne','e','se','s','sw','w','nw']);
});

// Thanh tiêu đề được đánh dấu riêng để phần xử lý kéo cửa sổ nhận diện đúng vùng kéo.
test('marks the Buddy title bar as the drag handle',() => {
  assert.match(layout,/<header class="chat-tools" data-drag-handle>/);
});

// Nút ghim và kiểu cửa sổ gọn phải dùng được ở viewport nhỏ, không bị CSS ẩn đi.
test('keeps the dock control and compact panel available at small viewport sizes',() => {
  // Xác định vị trí các quy tắc CSS để bảo đảm kiểu docked được khai báo
  // trước media query chỉ áp dụng cho màn hình đủ rộng và đủ cao.
  const dockedPanelRule = styles.indexOf('.experience.docked #buddy {');
  const desktopMediaRule = styles.indexOf('@media (min-width:901px) and (min-height:531px)');

  assert.match(layout,/class="window-control zoom" id="dock"/);
  assert.ok(dockedPanelRule >= 0 && dockedPanelRule < desktopMediaRule);
  assert.doesNotMatch(styles,/#dock\s*\{\s*display\s*:\s*none\s*;?\s*\}/);
});

// Kiểm tra kéo cửa sổ và giới hạn vị trí để cửa sổ nằm trong viewport,
// chừa lề tối thiểu 22px bên trái/phải/dưới và 20px phía trên.
test('moves the Buddy window while keeping it inside the viewport',() => {
  const position = {
    left:100,top:80,width:400,height:500,viewportWidth:1200,viewportHeight:800,
    offsetX:0,offsetY:0,
  };

  // Kéo bình thường: độ lệch đầu ra bằng đúng khoảng di chuyển.
  assert.deepEqual(moveBuddyPanel(position,120,75),{offsetX:120,offsetY:75});
  // Kéo quá xa về trái/trên: vị trí bị chặn ở lề tối thiểu (22px, 20px).
  assert.deepEqual(moveBuddyPanel(position,-500,-500),{offsetX:-78,offsetY:-60});
  // Kéo quá xa về phải/dưới: vị trí bị chặn để cửa sổ không vượt lề viewport.
  assert.deepEqual(moveBuddyPanel(position,1000,1000),{offsetX:678,offsetY:198});
});

// Kiểm tra thay đổi kích thước độc lập theo từng cạnh và kết hợp theo từng góc.
test('resizes independently from every edge and corner',() => {
  // Mỗi dòng gồm: hướng kéo, deltaX/deltaY, kích thước mới và độ lệch mới.
  // Cửa sổ không ghim nở/thu quanh tâm nên độ lệch vị trí bằng một nửa
  // phần thay đổi kích thước theo hướng đang kéo.
  const cases = [
    ['n',0,-20,800,620,0,-10],
    ['ne',30,-20,830,620,15,-10],
    ['e',30,0,830,600,15,0],
    ['se',30,20,830,620,15,10],
    ['s',0,20,800,620,0,10],
    ['sw',-30,20,830,620,-15,10],
    ['w',-30,0,830,600,-15,0],
    ['nw',-30,-20,830,620,-15,-10],
  ];

  // Duyệt toàn bộ hướng; truyền hướng vào assertion để dễ xác định ca lỗi.
  for (const [direction,deltaX,deltaY,width,height,offsetX,offsetY] of cases) {
    assert.deepEqual(resizeBuddyPanel(start,direction,deltaX,deltaY),{
      width,height,offsetX,offsetY,
    },direction);
  }
});

// Khi kéo góc trên-trái, cạnh phải và cạnh dưới cần đứng yên.
// Vì vậy cửa sổ rộng thêm 40px/cao thêm 20px thì vị trí dịch trái 20px/lên 10px.
test('resizing from the top-left keeps the opposite edges in place in the expanded window',() => {
  assert.deepEqual(resizeBuddyPanel(start,'nw',-40,-20),{
    width:840,height:620,offsetX:-20,offsetY:-10,
  });
});

// Với cửa sổ đã ghim, kéo cạnh phải/dưới làm cạnh đối diện cố định:
// toàn bộ phần tăng kích thước được cộng vào offset, không chia đôi như cửa sổ thường.
test('resizing right and bottom edges keeps the opposite edges in place in the docked window',() => {
  assert.deepEqual(resizeBuddyPanel({...start,docked:true},'se',60,40),{
    width:860,height:640,offsetX:60,offsetY:40,
  });
});

// Kích thước phải bị chặn trong minWidth/minHeight; độ lệch được tính từ
// kích thước thực tế sau khi chặn, không phải từ delta kéo ban đầu.
test('clamps dimensions and bases edge offsets on the resulting size',() => {
  assert.deepEqual(resizeBuddyPanel({...start,minWidth:760,minHeight:520},'nw',100,100),{
    width:760,height:520,offsetX:20,offsetY:40,
  });
});
