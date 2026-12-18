'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Pairing, MAX_FAILS, CODE_TTL_MS } = require('../lib/pairing');
const { buildCommand } = require('../lib/actions');
const { createServer } = require('../server');

function tmpStore() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'apad-')), 'devices.json');
}

test('配對碼正確 → 發 token，且該碼用過即換', () => {
  const p = new Pairing({ storeFile: tmpStore() });
  const code = p.currentCode();
  const token = p.pair(code, 'iPad mini');
  assert.ok(token && p.isValid(token));
  assert.notEqual(p.currentCode(), code);
  assert.equal(p.pair(code, 'x'), null);
});

test('連錯 5 次會換碼，之後原本的碼失效', () => {
  const p = new Pairing({ storeFile: tmpStore() });
  const code = p.currentCode();
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < MAX_FAILS; i++) assert.equal(p.pair(wrong, 'x'), null);
  assert.equal(p.pair(code, 'x'), null);
});

test('碼超過 5 分鐘自動輪替', () => {
  let t = 1000;
  const p = new Pairing({ storeFile: tmpStore(), now: () => t });
  const code = p.currentCode();
  t += CODE_TTL_MS + 1;
  assert.equal(p.pair(code, 'x'), null);
});

test('已配對裝置重啟後仍有效', () => {
  const file = tmpStore();
  const a = new Pairing({ storeFile: file });
  const token = a.pair(a.currentCode(), 'iPad');
  assert.ok(new Pairing({ storeFile: file }).isValid(token));
});

test('buildCommand：拒絕非 http(s) 連結與未知類型', () => {
  assert.throws(() => buildCommand({ type: 'url', url: 'file:///etc/passwd' }));
  assert.throws(() => buildCommand({ type: 'url', url: 'javascript:alert(1)' }));
  assert.throws(() => buildCommand({ type: 'nope' }));
  assert.deepEqual(buildCommand({ type: 'url', url: 'https://example.com' }), ['open', ['https://example.com/']]);
});

test('buildCommand：keys 會跳脫引號，不能注入 AppleScript', () => {
  const [, args] = buildCommand({ type: 'keys', key: '"', mods: ['cmd'] });
  assert.ok(args[1].includes('keystroke "\\""'));
  assert.throws(() => buildCommand({ type: 'keys', key: 'ab' }));
  assert.throws(() => buildCommand({ type: 'keys', key: 'a', mods: ['root'] }));
});

test('HTTP：未配對擋 401；配對後可取 config 並觸發 action；client 不能送任意指令', async () => {
  const ran = [];
  const config = { pages: [{ id: 'h', name: 'h', keys: [{ id: 'k1', label: 'k', action: { type: 'media', cmd: 'playpause' } }] }] };
  const pairing = new Pairing({ storeFile: tmpStore() });
  const server = createServer({
    pairing,
    getConfig: () => config,
    runner: { run: async (a) => { ran.push(a); }, readState: async () => ({ volume: 10 }) },
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const j = (p, o) => fetch(base + p, o).then(async (r) => ({ s: r.status, b: await r.json().catch(() => null) }));
  try {
    assert.equal((await j('/api/config')).s, 401);
    assert.equal((await j('/api/pair', { method: 'POST', body: JSON.stringify({ code: 'abcdef' }) })).s, 403);
    const paired = await j('/api/pair', { method: 'POST', body: JSON.stringify({ code: pairing.currentCode(), name: 't' }) });
    assert.equal(paired.s, 200);
    const h = { Authorization: 'Bearer ' + paired.b.token };
    assert.equal((await j('/api/config', { headers: h })).s, 200);
    assert.equal((await j('/api/action', { method: 'POST', headers: h, body: JSON.stringify({ id: 'k1' }) })).s, 200);
    assert.deepEqual(ran, [{ type: 'media', cmd: 'playpause' }]);
    const evil = await j('/api/action', { method: 'POST', headers: h, body: JSON.stringify({ id: 'x', action: { type: 'app', name: 'Evil' } }) });
    assert.equal(evil.s, 404);
    assert.equal(ran.length, 1);
    assert.equal((await fetch(base + '/../package.json')).status, 404);
  } finally {
    server.close();
  }
});

test('mic-toggle：靜音前記住原音量，取消靜音時還原；逾時給出授權提示', async () => {
  const { run } = require('../lib/actions');
  let mic = 59;
  const exec = (cmd, args, o, cb) => {
    const s = args[1];
    if (s.startsWith('input volume of')) return cb(null, String(mic), '');
    const m = s.match(/set volume input volume (\d+)/);
    if (m) { mic = Number(m[1]); return cb(null, '', ''); }
    cb(new Error('?'));
  };
  await run({ type: 'mic-toggle' }, { exec });
  assert.equal(mic, 0);
  await run({ type: 'mic-toggle' }, { exec });
  assert.equal(mic, 59);
  const killed = (c, a, o, cb) => { const e = new Error('Command failed'); e.killed = true; cb(e, '', ''); };
  await assert.rejects(run({ type: 'media', cmd: 'playpause' }, { exec: killed }), /授權彈窗/);
});
