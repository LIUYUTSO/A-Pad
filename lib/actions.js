'use strict';
// 動作層：client 只送 action id，指令一律由 Mac 端 config 決定。
// 全部用 execFile + 參數陣列，不經 shell。

const { execFile } = require('node:child_process');

const KEY_MODIFIERS = { cmd: 'command down', ctrl: 'control down', alt: 'option down', shift: 'shift down' };

function osa(script) {
  return ['osascript', ['-e', script]];
}

function esc(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

// 把 action 轉成 [指令, 參數陣列]；不合法就丟錯。
function buildCommand(action, { micStateFile } = {}) {
  switch (action.type) {
    case 'media': {
      const verb = { playpause: 'playpause', next: 'next track', prev: 'previous track' }[action.cmd];
      if (!verb) throw new Error('未知的 media 指令：' + action.cmd);
      return osa(
        'if application "Spotify" is running then\n' +
        'tell application "Spotify" to ' + verb + '\n' +
        'else if application "Music" is running then\n' +
        'tell application "Music" to ' + verb + '\n' +
        'end if'
      );
    }
    case 'volume': {
      const delta = Number(action.delta);
      if (!Number.isFinite(delta)) throw new Error('volume.delta 必須是數字');
      return osa(
        'set v to output volume of (get volume settings)\n' +
        'set volume output volume (v + (' + Math.round(delta) + '))'
      );
    }
    case 'volume-set': {
      const v = Math.max(0, Math.min(100, Math.round(Number(action.value))));
      if (!Number.isFinite(v)) throw new Error('volume-set.value 必須是數字');
      return osa('set volume output volume ' + v);
    }
    case 'mic-toggle':
      return osa(
        'set v to input volume of (get volume settings)\n' +
        'if v is 0 then\nset volume input volume 75\nelse\nset volume input volume 0\nend if'
      );
    case 'app':
      if (!action.name) throw new Error('app 缺少 name');
      return ['open', ['-a', String(action.name)]];
    case 'url': {
      const u = new URL(String(action.url));
      if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('只允許 http/https 連結');
      return ['open', [u.href]];
    }
    case 'keys': {
      if (!action.key || String(action.key).length !== 1) throw new Error('keys.key 必須是單一字元');
      const mods = (action.mods || []).map((m) => {
        if (!KEY_MODIFIERS[m]) throw new Error('未知的修飾鍵：' + m);
        return KEY_MODIFIERS[m];
      });
      const using = mods.length ? ' using {' + mods.join(', ') + '}' : '';
      return osa('tell application "System Events" to keystroke "' + esc(action.key) + '"' + using);
    }
    default:
      throw new Error('未知的 action type：' + action.type);
  }
}

function run(action, opts = {}) {
  const exec = opts.exec || execFile;
  return new Promise((resolve, reject) => {
    let cmd;
    try {
      cmd = buildCommand(action, opts);
    } catch (err) {
      return reject(err);
    }
    exec(cmd[0], cmd[1], { timeout: 5000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr && String(stderr).trim()) || err.message));
      resolve(String(stdout || '').trim());
    });
  });
}

// 讀 Mac 狀態：音量、麥克風、正在播放。任何一項失敗就給 null，不編造。
async function readState(opts = {}) {
  const exec = opts.exec || execFile;
  const ask = (script) => new Promise((resolve) => {
    exec('osascript', ['-e', script], { timeout: 3000 }, (err, stdout) => {
      resolve(err ? null : String(stdout).trim());
    });
  });
  const [vol, micVol, track] = await Promise.all([
    ask('output volume of (get volume settings)'),
    ask('input volume of (get volume settings)'),
    ask(
      'if application "Spotify" is running then\n' +
      'tell application "Spotify" to return (name of current track) & "\\t" & (artist of current track)\n' +
      'else if application "Music" is running then\n' +
      'tell application "Music" to return (name of current track) & "\\t" & (artist of current track)\n' +
      'end if'
    ),
  ]);
  const [title, artist] = track ? track.split('\t') : [null, null];
  return {
    volume: vol === null || vol === 'missing value' ? null : Number(vol),
    micLive: micVol === null ? null : Number(micVol) > 0,
    nowPlaying: title ? { title, artist: artist || '' } : null,
    time: new Date().toISOString(),
  };
}

module.exports = { buildCommand, run, readState };
