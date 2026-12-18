'use strict';

const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Pairing } = require('./lib/pairing');
const actions = require('./lib/actions');

const PORT = Number(process.env.APAD_PORT) || 7341;
const DATA_DIR = process.env.APAD_DATA || path.join(os.homedir(), '.a-pad');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
};

function loadConfig() {
  const userFile = path.join(DATA_DIR, 'config.json');
  const file = fs.existsSync(userFile) ? userFile : path.join(__dirname, 'config.default.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function findKey(config, id) {
  for (const page of config.pages) {
    for (const key of page.keys) if (key.id === id) return key;
  }
  return null;
}

function send(res, status, body, headers) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, Object.assign(
    { 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    headers
  ));
  res.end(isObj ? JSON.stringify(body) : body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 8192) { reject(new Error('請求過大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(new Error('JSON 格式錯誤')); }
    });
  });
}

function createServer({ pairing, getConfig = loadConfig, runner = actions } = {}) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const auth = (req.headers.authorization || '').replace(/^Bearer /, '');
    try {
      if (req.method === 'POST' && url.pathname === '/api/pair') {
        const body = await readJson(req);
        const token = pairing.pair(body.code, body.name);
        if (!token) return send(res, 403, { error: '配對碼錯誤或已過期' });
        return send(res, 200, { token });
      }
      if (url.pathname.startsWith('/api/')) {
        if (!pairing.isValid(auth)) return send(res, 401, { error: '尚未配對' });
        if (req.method === 'GET' && url.pathname === '/api/config') return send(res, 200, getConfig());
        if (req.method === 'GET' && url.pathname === '/api/state') return send(res, 200, await runner.readState());
        if (req.method === 'POST' && url.pathname === '/api/action') {
          const body = await readJson(req);
          const key = findKey(getConfig(), body.id);
          if (!key) return send(res, 404, { error: '找不到這個按鍵' });
          try {
            await runner.run(key.action);
            return send(res, 200, { ok: true });
          } catch (err) {
            return send(res, 500, { error: err.message });
          }
        }
        return send(res, 404, { error: '不存在' });
      }
      if (req.method !== 'GET') return send(res, 405, 'Method Not Allowed');
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = path.join(PUBLIC_DIR, rel);
      if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file)) return send(res, 404, 'Not Found');
      return send(res, 200, fs.readFileSync(file), { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    } catch (err) {
      return send(res, 400, { error: err.message });
    }
  });
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  }
  return out;
}

if (require.main === module) {
  const pairing = new Pairing({
    storeFile: path.join(DATA_DIR, 'devices.json'),
    onCode: (code) => console.log('\n配對碼：' + code + '（5 分鐘內有效，只能用一次）'),
  });
  setInterval(() => pairing.currentCode(), 30 * 1000).unref();
  createServer({ pairing }).listen(PORT, '0.0.0.0', () => {
    console.log('A-Pad 已啟動。在 iPad 的 Safari 開：');
    for (const ip of lanAddresses()) console.log('  http://' + ip + ':' + PORT);
  });
}

module.exports = { createServer, findKey };
