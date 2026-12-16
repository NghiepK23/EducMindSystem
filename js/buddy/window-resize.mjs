// Tính toán vị trí kéo/thay đổi kích thước mà không thao tác trực tiếp lên DOM.
// Di chuyển panel với margin an toàn 22px theo trục ngang và 20px theo trục dọc.
export function moveBuddyPanel(start,deltaX,deltaY) {
  const left = Math.max(22,Math.min(start.viewportWidth - 22 - start.width,start.left + deltaX));
  const top = Math.max(20,Math.min(start.viewportHeight - 22 - start.height,start.top + deltaY));
  return {
    offsetX:start.offsetX + left - start.left,
    offsetY:start.offsetY + top - start.top,
  };
}

// Thay đổi kích thước theo hướng kéo và tính offset để neo panel ở cạnh/tâm hợp lý.
export function resizeBuddyPanel(start,direction,deltaX,deltaY) {
  const horizontal = direction.includes('e') ? 1 : direction.includes('w') ? -1 : 0;
  const vertical = direction.includes('s') ? 1 : direction.includes('n') ? -1 : 0;
  const width = horizontal
    ? Math.min(start.maxWidth,Math.max(start.minWidth,start.width + horizontal * deltaX))
    : start.width;
  const height = vertical
    ? Math.min(start.maxHeight,Math.max(start.minHeight,start.height + vertical * deltaY))
    : start.height;
  const widthDelta = width - start.width;
  const heightDelta = height - start.height;

  return {
    width,
    height,
    offsetX: start.offsetX + (start.docked
      ? horizontal > 0 ? widthDelta : 0
      : horizontal * widthDelta / 2),
    offsetY: start.offsetY + (start.docked
      ? vertical > 0 ? heightDelta : 0
      : vertical * heightDelta / 2),
  };
}
