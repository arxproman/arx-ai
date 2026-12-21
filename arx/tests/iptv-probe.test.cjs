const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');

test('IPTV uses full jsDelivr source with raw fallback', () => {
  const src = fs.readFileSync('lib/public-iptv.ts', 'utf8');
  assert.match(src, /cdn\.jsdelivr\.net\/gh\/Free-TV\/IPTV/);
  assert.match(src, /freeTvFallback/);
  assert.match(src, /cdn\.jsdelivr\.net\/gh\/iMerl\/Free-IPTV/);
});

test('probe verifies stream before UI lists it', () => {
  const src = fs.readFileSync('lib/iptv-probe.ts', 'utf8');
  assert.match(src, /method === 'GET' \? \{ Range: 'bytes=0-0' \}/);
  assert.match(src, /status >= 200 && status < 400/);
  assert.match(src, /export async function filterLive/);
  assert.match(src, /probeChannel\(item\.url, signal\)/);
});
