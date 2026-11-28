/* صفحة المشغل على GitHub Pages (2026-11-28): تجيب إعدادات المشغل وتصريحه من الهوست اللي اختاره الموقع،
 * تضيف الجلسة (Bearer) لطلبات المشغل لهذا الهوست فقط، ثم تحمّل config.js و player.js كما هم. ES5 للتلفزيونات. */
(function () {
  var W = window, D = document;
  function ls(k) { try { return W.localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  var api = ls('mv-api'), tok = ls('mv-t'), dev = ls('mv-d');
  var m = /[?&]channel=([0-9a-f]{6,200})(?:&|$)/i.exec(W.location.search), ch = m ? m[1].toLowerCase() : '';
  function show(title, msg) {
    var p = D.getElementById('player'); if (p) p.className = p.className.replace(/\bis-loading\b/, '');
    var s = D.getElementById('spinner'); if (s) s.style.display = 'none';
    var dlg = D.getElementById('errorDialog'), t = D.getElementById('errorTitle'), b = D.getElementById('errorMessage'), r = D.getElementById('retryButton');
    if (t) t.textContent = title; if (b) b.textContent = msg;
    if (dlg) dlg.className = dlg.className.replace(/\bis-hidden\b/, '');
    if (r) r.onclick = function () { W.location.reload(); };
  }
  if (!api || !tok || !ch) { show('تعذر تشغيل البث', 'سجّل الدخول من جديد ثم اختر القناة.'); return; }

  // كل طلب من المشغل لهوست الموقع: نضيف الجلسة (ما نرسلها لأي عنوان ثاني أبداً)
  var X = W.XMLHttpRequest && W.XMLHttpRequest.prototype;
  if (X) {
    var open = X.open, send = X.send;
    X.open = function (method, url) { this.__mv = String(url).indexOf(api + '/') === 0; return open.apply(this, arguments); };
    X.send = function () {
      if (this.__mv) { try { this.setRequestHeader('Authorization', 'Bearer ' + tok); this.setRequestHeader('X-MV', '1'); if (dev) this.setRequestHeader('X-MVD', dev); } catch (e) { /* */ } }
      return send.apply(this, arguments);
    };
  }
  function load(src, done) {
    var s = D.createElement('script'); s.src = src; s.async = false;
    s.onload = done; s.onerror = function () { show('تعذر تحميل المشغل', 'تحقق من الاتصال وحاول مرة ثانية.'); };
    D.body.appendChild(s);
  }
  function meta(name, value) { var e = D.querySelector('meta[name="' + name + '"]'); if (e) e.setAttribute('content', value); }

  var x = new XMLHttpRequest();
  x.open('GET', api + '/x/look?channel=' + ch + '&_=' + Date.now(), true);
  x.timeout = 15000;
  x.onreadystatechange = function () {
    if (x.readyState !== 4) return;
    var j = null; try { j = JSON.parse(x.responseText); } catch (e) { /* */ }
    if (x.status === 401) { show('انتهت الجلسة', 'سجّل الدخول من جديد.'); return; }
    if (!j || !j.ok) { show('تعذر تشغيل البث', (j && j.message) || 'السيرفر غير متاح حالياً، حاول بعد لحظات.'); return; }
    meta('majed-player-authorization', j.token); meta('majed-player-channel', j.channel); meta('theme-color', j.bg1);
    var st = D.createElement('style'); st.textContent = ':root{' + j.css + '}'; D.head.appendChild(st);
    W.PLAYER_SETTINGS = j.settings;
    if (j.brandName) D.title = j.brandName;
    load('config.js?v=20261126.1.gh1', function () {
      if (W.PLAYER_CONFIG) { W.PLAYER_CONFIG.streamEndpoint = api + '/v2/api/stream.php'; W.PLAYER_CONFIG.tokenEndpoint = api + '/v2/api/token.php'; }
      load('assets/player.js?v=20261126.1.gh1');
    });
  };
  x.ontimeout = function () { show('تعذر تشغيل البث', 'انتهت مهلة الاتصال، حاول مرة ثانية.'); };
  x.send();
})();
