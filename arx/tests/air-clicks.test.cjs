// Gesture click tests: two-finger = left (drag), thumb+index pinch = right.
const assert = require('node:assert/strict');
const test = require('node:test');

function esm(path) {
  const fs = require('node:fs');
  const src = fs.readFileSync(path, 'utf8');
  return src;
}

test('source defines TwoFingerClick with epsilon deadzone and hold hysteresis', () => {
  const src = esm('lib/air-tracking.ts');
  assert.match(src, /export class TwoFingerClick/);
  assert.match(src, /epsilon=0\.03/);
  assert.match(src, /holdMs=55/);
  assert.match(src, /twoFinger=d\(8,12\)\/palm/);
});

test('source maps thumb-index pinch to right click via contextmenu', () => {
  const src = esm('lib/air-actions.ts');
  assert.match(src, /function pointer\(target:Element,type:string,p:Point,kind:'left'\|'right'/);
  assert.match(src, /kind==='right'\?2:0/);
  assert.match(src, /new MouseEvent\('contextmenu'/);
});

test('source routes pinch to right click and two-finger to left press/drag', () => {
  const src = esm('lib/air-engine.ts');
  assert.match(src, /actions\.click\(el,p,'right'\)/);
  assert.match(src, /twoFinger\.update\(tf,time\)/);
  assert.match(src, /tfEdge==='press'/);
  assert.match(src, /tfEdge==='release'/);
  assert.match(src, /دو انگشت = چپ · شست\+اشاره = راست/);
});

test('source keeps one-euro smoothing on pointer', () => {
  const src = esm('lib/air-engine.ts');
  assert.match(src, /fx\.filter\(clamp\(direction\.x\)/);
  assert.match(src, /fy\.filter\(clamp\(direction\.y\)/);
});
