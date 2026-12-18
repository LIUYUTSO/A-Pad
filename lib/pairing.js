'use strict';
// 配對：Mac 終端機顯示 6 位數碼，iPad 輸入後換到長期 token。
// 碼只能用一次、每 5 分鐘輪替、連錯 5 次立即換碼。

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const CODE_TTL_MS = 5 * 60 * 1000;
const MAX_FAILS = 5;

class Pairing {
  constructor({ storeFile, now = Date.now, onCode = () => {} }) {
    this.storeFile = storeFile;
    this.now = now;
    this.onCode = onCode;
    this.devices = this._load();
    this.code = null;
    this.expiresAt = 0;
    this.fails = 0;
    this.rotate();
  }

  _load() {
    try {
      return JSON.parse(fs.readFileSync(this.storeFile, 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') return {};
      throw err;
    }
  }

  _save() {
    fs.mkdirSync(path.dirname(this.storeFile), { recursive: true });
    fs.writeFileSync(this.storeFile, JSON.stringify(this.devices, null, 2), { mode: 0o600 });
  }

  rotate() {
    this.code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    this.expiresAt = this.now() + CODE_TTL_MS;
    this.fails = 0;
    this.onCode(this.code);
  }

  currentCode() {
    if (this.now() >= this.expiresAt) this.rotate();
    return this.code;
  }

  // 成功回傳 token，失敗回傳 null。
  pair(code, deviceName) {
    const expected = this.currentCode();
    const given = String(code || '');
    const ok = given.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
    if (!ok) {
      this.fails += 1;
      if (this.fails >= MAX_FAILS) this.rotate();
      return null;
    }
    const token = crypto.randomBytes(24).toString('hex');
    this.devices[token] = {
      name: String(deviceName || '未命名裝置').slice(0, 60),
      pairedAt: new Date(this.now()).toISOString(),
    };
    this._save();
    this.rotate(); // 用過即換
    return token;
  }

  isValid(token) {
    return typeof token === 'string' && Object.prototype.hasOwnProperty.call(this.devices, token);
  }
}

module.exports = { Pairing, CODE_TTL_MS, MAX_FAILS };
