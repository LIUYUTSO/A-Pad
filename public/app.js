/* iPad 端：刻意寫 ES5 + XMLHttpRequest，讓舊版 Safari 也能跑。 */
(function () {
  'use strict';
  var TOKEN_KEY = 'apad-token';
  var $ = function (id) { return document.getElementById(id); };
  var token = null;
  try { token = localStorage.getItem(TOKEN_KEY); } catch (e) {}
  var config = null, pageIdx = 0, keyEls = {}, toastTimer = null;

  function api(method, path, body, cb) {
    var x = new XMLHttpRequest();
    x.open(method, path, true);
    if (token) x.setRequestHeader('Authorization', 'Bearer ' + token);
    if (body) x.setRequestHeader('Content-Type', 'application/json');
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      var data = null;
      try { data = JSON.parse(x.responseText); } catch (e) {}
      if (x.status === 401) { forget(); return; }
      cb(x.status >= 200 && x.status < 300 ? null : ((data && data.error) || '連不上 Mac'), data);
    };
    x.send(body ? JSON.stringify(body) : null);
  }

  function forget() {
    token = null;
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
    show('pair');
  }

  function show(which) {
    $('pair').hidden = which !== 'pair';
    $('board').hidden = which !== 'board';
    if (which === 'board') loadConfig();
  }

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'on';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = ''; }, 2500);
  }

  // ---- 配對 ----
  $('pair-go').onclick = function () {
    $('pair-msg').textContent = '';
    api('POST', '/api/pair', { code: $('code').value, name: navigator.platform || 'iPad' }, function (err, data) {
      if (err) { $('pair-msg').textContent = err; return; }
      token = data.token;
      try { localStorage.setItem(TOKEN_KEY, token); } catch (e) {}
      show('board');
    });
  };

  // ---- 按鍵板 ----
  function loadConfig() {
    api('GET', '/api/config', null, function (err, data) {
      if (err) { toast(err); return; }
      config = data;
      render();
      poll();
    });
  }

  function render() {
    var pages = $('pages'), dots = $('dots');
    pages.innerHTML = ''; dots.innerHTML = ''; keyEls = {};
    config.pages.forEach(function (page, i) {
      var el = document.createElement('div');
      el.className = 'page';
      page.keys.forEach(function (k) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'key';
        b.setAttribute('aria-label', k.label);
        b.innerHTML = '<span class="g"></span><span class="t"></span>';
        b.firstChild.textContent = k.glyph || '';
        b.lastChild.textContent = k.label;
        b.onclick = function () { press(k, b); };
        keyEls[k.id] = b;
        el.appendChild(b);
      });
      pages.appendChild(el);
      var d = document.createElement('button');
      d.type = 'button';
      d.textContent = page.name;
      d.onclick = function () { go(i); };
      dots.appendChild(d);
    });
    go(Math.min(pageIdx, config.pages.length - 1));
  }

  function go(i) {
    pageIdx = Math.max(0, Math.min(config.pages.length - 1, i));
    var els = $('pages').children, ds = $('dots').children;
    for (var n = 0; n < els.length; n++) {
      els[n].style.transform = 'translateX(' + ((n - pageIdx) * 105) + '%)';
      els[n].style.visibility = n === pageIdx ? 'visible' : 'hidden';
      ds[n].setAttribute('aria-current', n === pageIdx ? 'true' : 'false');
    }
  }

  function press(k, el) {
    el.className = 'key pressed';
    setTimeout(function () { el.className = 'key'; applyIndicators(); }, 150);
    api('POST', '/api/action', { id: k.id }, function (err) {
      if (err) toast(k.label + '：' + err);
      else poll();
    });
  }

  // 左右滑換頁
  var sx = null;
  document.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; }, false);
  document.addEventListener('touchend', function (e) {
    if (sx === null || !config) return;
    var dx = e.changedTouches[0].clientX - sx;
    sx = null;
    if (Math.abs(dx) > 60) go(pageIdx + (dx < 0 ? 1 : -1));
  }, false);

  // ---- 狀態 widget ----
  var last = null;
  function applyIndicators() {
    if (!last || !keyEls.mic) return;
    keyEls.mic.setAttribute('data-ind', last.micLive === null ? '' : (last.micLive ? 'live' : 'muted'));
  }
  function poll() {
    api('GET', '/api/state', null, function (err, s) {
      if (err || !s) return;
      last = s;
      $('vol-num').textContent = s.volume === null ? '--' : s.volume;
      $('vol-bar').style.width = (s.volume || 0) + '%';
      $('now-title').textContent = s.nowPlaying ? s.nowPlaying.title : '—';
      $('now-artist').textContent = s.nowPlaying ? s.nowPlaying.artist : '';
      applyIndicators();
    });
  }
  function tick() {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    $('clock').textContent = p(d.getHours()) + ':' + p(d.getMinutes());
    $('date').textContent = (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
  }
  tick();
  setInterval(tick, 1000);
  setInterval(function () { if (token && config) poll(); }, 3000);

  show(token ? 'board' : 'pair');
})();
