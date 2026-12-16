import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {layout} from '../../js/buddy/layout.mjs';
import {moveBuddyPanel,resizeBuddyPanel} from '../../js/buddy/window-resize.mjs';

const styles = readFileSync(new URL('../../css/18-buddy.css',import.meta.url),'utf8');
const start = {
  width:800,height:600,minWidth:360,minHeight:420,maxWidth:1200,maxHeight:800,
  offsetX:0,offsetY:0,docked:false,
};

test('renders resize handles for all four edges and corners',() => {
  const directions = [...layout.matchAll(/class="resize-handle" data-resize="([^"]+)"/g)]
    .map(([,direction]) => direction);

  assert.deepEqual(directions,['n','ne','e','se','s','sw','w','nw']);
});

test('marks the Buddy title bar as the drag handle',() => {
  assert.match(layout,/<header class="chat-tools" data-drag-handle>/);
});

test('keeps the dock control and compact panel available at small viewport sizes',() => {
  const dockedPanelRule = styles.indexOf('.experience.docked #buddy {');
  const desktopMediaRule = styles.indexOf('@media (min-width:901px) and (min-height:531px)');

  assert.match(layout,/class="window-control zoom" id="dock"/);
  assert.ok(dockedPanelRule >= 0 && dockedPanelRule < desktopMediaRule);
  assert.doesNotMatch(styles,/#dock\s*\{\s*display\s*:\s*none\s*;?\s*\}/);
});

test('moves the Buddy window while keeping it inside the viewport',() => {
  const position = {
    left:100,top:80,width:400,height:500,viewportWidth:1200,viewportHeight:800,
    offsetX:0,offsetY:0,
  };

  assert.deepEqual(moveBuddyPanel(position,120,75),{offsetX:120,offsetY:75});
  assert.deepEqual(moveBuddyPanel(position,-500,-500),{offsetX:-78,offsetY:-60});
  assert.deepEqual(moveBuddyPanel(position,1000,1000),{offsetX:678,offsetY:198});
});

test('resizes independently from every edge and corner',() => {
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

  for (const [direction,deltaX,deltaY,width,height,offsetX,offsetY] of cases) {
    assert.deepEqual(resizeBuddyPanel(start,direction,deltaX,deltaY),{
      width,height,offsetX,offsetY,
    },direction);
  }
});

test('resizing from the top-left keeps the opposite edges in place in the expanded window',() => {
  assert.deepEqual(resizeBuddyPanel(start,'nw',-40,-20),{
    width:840,height:620,offsetX:-20,offsetY:-10,
  });
});

test('resizing right and bottom edges keeps the opposite edges in place in the docked window',() => {
  assert.deepEqual(resizeBuddyPanel({...start,docked:true},'se',60,40),{
    width:860,height:640,offsetX:60,offsetY:40,
  });
});

test('clamps dimensions and bases edge offsets on the resulting size',() => {
  assert.deepEqual(resizeBuddyPanel({...start,minWidth:760,minHeight:520},'nw',100,100),{
    width:760,height:520,offsetX:20,offsetY:40,
  });
});
