/*
 * Majed Sport — hls.js engine adapter (Shaka-like API)
 * v3.0.0 — مكتوب بـ ES5 ليعمل على متصفحات التلفاز وPlayStation القديمة.
 *
 * يصدّر window.MajedHls بنفس واجهة shaka التي يستخدمها المشغل، بدون استبدال
 * window.shaka، حتى يمكن للمشغل التبديل بين المحركين تلقائيًا عند الأعطال.
 */
(function () {
  "use strict";

  var Hls = window.Hls;
  if (!Hls || window.MajedHls) return;

  var DEBUG_DIAGNOSTICS = /[?&]debug=1(?:&|$)/.test(String(location.search || ""));
  var MAX_EVENTS = DEBUG_DIAGNOSTICS ? 1500 : 80;
  var INITIAL_MAX_HEIGHT = 360;
  var B2_SAFE_START_DELAY_SECONDS = 12;
  var B2_STARTUP_BUFFER_SECONDS = 6;
  /* حدود المخزون تتناسب مع تأخير البث الذي يحدده المصدر (المخزون لا يمكن أن يتجاوز التأخير). */
  function liveDelaySeconds() { var d = Number(window.__MAJED_LIVE_DELAY); return isFinite(d) && d > 0 ? d : 10; }
  function healthyBufferSeconds() { return Math.max(2.5, Math.min(6, liveDelaySeconds() * 0.6)); }
  function emergencyBufferSeconds() { return Math.max(1.5, Math.min(4, liveDelaySeconds() * 0.4)); }
  var UPGRADE_HOLD_MS = 12000;
  var SWITCH_COOLDOWN_MS = 12000;
  var STALL_COOLDOWN_MS = 25000;
  var UPGRADE_HEADROOM = 1.45;
  var DOWNGRADE_HEADROOM = 1.08;
  var CRITICAL = 2;

  function now() { return new Date().getTime(); }
  function perfNow() { return window.performance && performance.now ? performance.now() : now(); }
  function assign(target) {
    for (var i = 1; i < arguments.length; i += 1) {
      var source = arguments[i];
      if (!source) continue;
      for (var key in source) if (Object.prototype.hasOwnProperty.call(source, key)) target[key] = source[key];
    }
    return target;
  }
  function hostOf(url) {
    var match = /^[a-z][a-z0-9+.-]*:\/\/([^\/?#:]+)/i.exec(String(url || ""));
    return match ? match[1].toLowerCase() : String(location.hostname || "").toLowerCase();
  }

  var diagnostics = window.__MAJED_HLS_DIAGNOSTICS = {
    version: "3.0.0",
    engine: "hls.js " + (Hls.version || "unknown"),
    startedAt: new Date().toISOString ? new Date().toISOString() : String(new Date()),
    events: [],
    summary: { playlistLoads: 0, fragmentLoads: 0, fragmentBuffered: 0, mseAppends: 0, abrUps: 0, abrDowns: 0, stalls: 0, recoveries: 0, fatalErrors: 0 }
  };

  var diagnosticMetaNode = null;
  var lastMetaWriteAt = 0;
  function publishDiagnostics(row, force) {
    var t = perfNow();
    if (!force && !DEBUG_DIAGNOSTICS && t - lastMetaWriteAt < 5000) return;
    lastMetaWriteAt = t;
    try {
      if (!diagnosticMetaNode) {
        diagnosticMetaNode = document.querySelector('meta[name="majed-hls-diagnostics"]');
        if (!diagnosticMetaNode) {
          diagnosticMetaNode = document.createElement("meta");
          diagnosticMetaNode.name = "majed-hls-diagnostics";
          document.head.appendChild(diagnosticMetaNode);
        }
      }
      diagnosticMetaNode.content = JSON.stringify({
        engine: diagnostics.engine,
        summary: diagnostics.summary,
        last: row || diagnostics.events[diagnostics.events.length - 1] || null
      });
    } catch (_) {}
  }
  function record(type, details) {
    var row = assign({ at: new Date().toISOString ? new Date().toISOString() : "", monoMs: Math.round(perfNow()), type: type }, details || {});
    diagnostics.events.push(row);
    if (diagnostics.events.length > MAX_EVENTS) diagnostics.events.splice(0, diagnostics.events.length - MAX_EVENTS);
    publishDiagnostics(row, true);
    return row;
  }
  function heartbeat() { publishDiagnostics(null, false); }

  function bufferInfo(media) {
    var ranges = [];
    var ahead = 0;
    if (!media || !media.buffered) return { ahead: ahead, ranges: ranges };
    for (var i = 0; i < media.buffered.length; i += 1) {
      var start = media.buffered.start(i);
      var end = media.buffered.end(i);
      ranges.push([Math.round(start * 1000) / 1000, Math.round(end * 1000) / 1000]);
      if (start <= media.currentTime + 0.05 && media.currentTime <= end) ahead = Math.max(0, end - media.currentTime);
    }
    return { ahead: ahead, ranges: ranges };
  }

  function nativeHlsSupported(media) {
    if (!media || typeof media.canPlayType !== "function") return false;
    return Boolean(media.canPlayType("application/vnd.apple.mpegurl") || media.canPlayType("application/x-mpegurl") || media.canPlayType("audio/mpegurl"));
  }

  function hlsJsSupported() {
    try { return Boolean(Hls && Hls.isSupported && Hls.isSupported()); } catch (_) { return false; }
  }

  function merge(target, source) {
    for (var key in source || {}) {
      if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
      var value = source[key];
      if (value && typeof value === "object" && !(value instanceof Array) && typeof value !== "function") {
        if (!target[key] || typeof target[key] !== "object" || target[key] instanceof Array) target[key] = {};
        merge(target[key], value);
      } else {
        target[key] = value;
      }
    }
    return target;
  }

  function setPath(target, path, value) {
    var parts = String(path).split(".");
    var cursor = target;
    for (var i = 0; i < parts.length - 1; i += 1) {
      if (!cursor[parts[i]] || typeof cursor[parts[i]] !== "object") cursor[parts[i]] = {};
      cursor = cursor[parts[i]];
    }
    cursor[parts[parts.length - 1]] = value;
  }

  /* روابط قوائم التشغيل قد تكون .m3u8 أو مموهة بامتداد .css (والمقاطع .js) */
  function isManifestUrl(url) { return /\.(?:m3u8?|css)(?:$|[?#])/i.test(String(url || "")); }

  function AdapterNetworkingEngine() {
    this.requestFilters = [];
    this.responseFilters = [];
  }
  AdapterNetworkingEngine.prototype.registerRequestFilter = function (filter) { this.requestFilters.push(filter); };
  AdapterNetworkingEngine.prototype.registerResponseFilter = function (filter) { this.responseFilters.push(filter); };

  function AdapterPlayer() {
    this.listeners = {};
    this.media = null;
    this.container = null;
    this.hls = null;
    this.networkingEngine = new AdapterNetworkingEngine();
    this.configuration = { abr: { enabled: true, restrictions: {} }, streaming: {}, manifest: {}, drm: {}, hlsjs: {} };
    this.buffering = true;
    this.startupReady = false;
    this.startupResolve = null;
    this.startupPromise = null;
    this.nativePlay = null;
    this.mediaCleanup = [];
    this.nativeCleanup = [];
    this.startupTimers = [];
    this.lastStallAt = 0;
    this.lastSwitchAt = 0;
    this.healthySince = 0;
    this.capLevel = -1;
    this.loadUrl = "";
    this.nativeMode = false;
    this.safeStartDelay = 0;
    this.safeStartPrepared = false;
    this.pendingInitialSeek = false;
    this.gapRecoveryTimer = null;
    this.lastGapRecoveryAt = 0;
    this.networkRecoveries = 0;
    this.lastMediaRecoveryAt = 0;
    this.codecSwapped = false;
    this.recoverTimer = null;
    this.destroyed = false;
  }

  AdapterPlayer.isBrowserSupported = function () {
    return hlsJsSupported() || nativeHlsSupported(document.createElement("video"));
  };

  AdapterPlayer.prototype.addEventListener = function (type, listener) {
    (this.listeners[type] = this.listeners[type] || []).push(listener);
  };
  AdapterPlayer.prototype.removeEventListener = function (type, listener) {
    var list = this.listeners[type] || [];
    for (var i = list.length - 1; i >= 0; i -= 1) if (list[i] === listener) list.splice(i, 1);
  };
  AdapterPlayer.prototype.emit = function (type, detail) {
    var list = (this.listeners[type] || []).slice();
    var event = assign({ type: type, target: this }, detail || {});
    for (var i = 0; i < list.length; i += 1) {
      try { list[i].call(this, event); } catch (error) { (function (e) { setTimeout(function () { throw e; }, 0); })(error); }
    }
  };

  AdapterPlayer.prototype.attach = function (media) {
    var self = this;
    this.media = media;
    this.nativePlay = media.play;
    this.startupPromise = new Promise(function (resolve) { self.startupResolve = resolve; });
    media.play = function () {
      if (self.startupReady || self.destroyed) return self.nativePlay.call(media);
      return self.startupPromise.then(function () { return self.nativePlay.call(media); });
    };
    var onWaiting = function () {
      if (media.paused) return;
      self.buffering = true;
      self.lastStallAt = now();
      diagnostics.summary.stalls += 1;
      record("MEDIA_WAITING", { buffer: bufferInfo(media).ahead });
      self.emit("buffering", { buffering: true, detail: { buffering: true } });
      self._scheduleGapRecovery("media-waiting");
    };
    var onPlaying = function () {
      clearTimeout(self.gapRecoveryTimer);
      self.gapRecoveryTimer = null;
      self.buffering = false;
      self.emit("buffering", { buffering: false, detail: { buffering: false } });
    };
    media.addEventListener("waiting", onWaiting);
    media.addEventListener("playing", onPlaying);
    this.mediaCleanup.push(function () {
      media.removeEventListener("waiting", onWaiting);
      media.removeEventListener("playing", onPlaying);
    });
    return Promise.resolve(this);
  };

  AdapterPlayer.prototype.setVideoContainer = function (container) { this.container = container; };
  AdapterPlayer.prototype.getNetworkingEngine = function () { return this.networkingEngine; };

  AdapterPlayer.prototype.configure = function (pathOrObject, value) {
    if (typeof pathOrObject === "string") setPath(this.configuration, pathOrObject, value);
    else merge(this.configuration, pathOrObject || {});
    if (this.hls && this.configuration.abr.enabled !== false) {
      this.hls.loadLevel = -1;
      this.hls.autoLevelCapping = this.capLevel;
    }
    return true;
  };
  AdapterPlayer.prototype.getConfiguration = function () { return this.configuration; };

  AdapterPlayer.prototype._filterRequest = function (url, type) {
    var request = { uris: [url], headers: {} };
    var filters = this.networkingEngine.requestFilters;
    for (var i = 0; i < filters.length; i += 1) {
      try { filters[i](type, request); } catch (_) {}
    }
    return request;
  };

  /* يطبق رؤوس الطلب ومنع الكاش عبر XHR (المحمل الافتراضي في hls.js). */
  AdapterPlayer.prototype._xhrSetup = function (xhr, url) {
    var type = isManifestUrl(url) ? 0 : 1;
    var request = this._filterRequest(url, type);
    var headerNames = Object.keys(request.headers || {});
    var target = request.uris && request.uris[0] || url;
    if (target === url && !headerNames.length) return;
    xhr.open("GET", target, true);
    for (var i = 0; i < headerNames.length; i += 1) {
      try { xhr.setRequestHeader(headerNames[i], String(request.headers[headerNames[i]])); } catch (_) {}
    }
  };

  AdapterPlayer.prototype._fetchSetup = function (context, init) {
    var url = context.url;
    var request = this._filterRequest(url, isManifestUrl(url) ? 0 : 1);
    var headers = new Headers(init && init.headers || {});
    for (var key in request.headers) if (Object.prototype.hasOwnProperty.call(request.headers, key)) headers.set(key, request.headers[key]);
    return new Request(request.uris[0] || url, assign({}, init || {}, { headers: headers }));
  };

  AdapterPlayer.prototype._releaseStartup = function (reason) {
    if (this.startupReady) return;
    this.startupReady = true;
    for (var i = 0; i < this.startupTimers.length; i += 1) clearTimeout(this.startupTimers[i]);
    this.startupTimers = [];
    if (this.media && this.nativePlay) this.media.play = this.nativePlay;
    try { if (this.media && this.media.play === this.nativePlay) delete this.media.play; } catch (_) {}
    record("STARTUP_READY", { reason: reason, buffer: bufferInfo(this.media).ahead });
    if (this.startupResolve) this.startupResolve();
  };

  AdapterPlayer.prototype._actualSeekRange = function () {
    var media = this.media;
    var seekable = media && media.seekable;
    if (seekable && seekable.length) return { start: seekable.start(0), end: seekable.end(seekable.length - 1) };
    return { start: 0, end: media && isFinite(media.duration) ? media.duration : 0 };
  };

  AdapterPlayer.prototype._scheduleGapRecovery = function (reason) {
    var self = this;
    if (!this.hls || !this.media || !this.safeStartDelay || this.media.paused) return;
    clearTimeout(this.gapRecoveryTimer);
    this.gapRecoveryTimer = setTimeout(function () {
      if (!self.hls || !self.media || self.media.paused || bufferInfo(self.media).ahead > 0.25) return;
      if (now() - self.lastGapRecoveryAt < 8000) return;
      var range = self._actualSeekRange();
      var levelId = self.hls.currentLevel >= 0 ? self.hls.currentLevel : self.hls.nextAutoLevel;
      var details = self.hls.levels && self.hls.levels[levelId] && self.hls.levels[levelId].details;
      var playlistEnd = Number(details && details.edge);
      var syncPosition = Number(self.hls.liveSyncPosition);
      var target = isFinite(syncPosition) && syncPosition > 0 ? syncPosition : isFinite(playlistEnd) ? playlistEnd - self.safeStartDelay : range.end - self.safeStartDelay;
      target = Math.max(range.start, target);
      if (!isFinite(target) || target - self.media.currentTime < 4) return;
      var previous = self.media.currentTime;
      self.lastGapRecoveryAt = now();
      self.media.currentTime = target;
      if (typeof self.hls.startLoad === "function") self.hls.startLoad(target);
      record("LIVE_GAP_RECOVERY", { reason: reason, from: previous, to: target });
    }, 1500);
  };

  AdapterPlayer.prototype._prepareSafeStart = function (reason) {
    if (!this.media || !this.safeStartDelay || this.safeStartPrepared) return false;
    var range = this._actualSeekRange();
    if (!isFinite(range.end) || range.end - range.start <= this.safeStartDelay) return false;
    var target = Math.max(range.start, range.end - this.safeStartDelay);
    this.media.currentTime = target;
    this.safeStartPrepared = true;
    record("SAFE_START_SEEK", { reason: reason, actualEnd: range.end, target: target, delaySeconds: this.safeStartDelay });
    return true;
  };

  AdapterPlayer.prototype._setCap = function (level, reason) {
    if (!this.hls || !this.hls.levels || !this.hls.levels.length) return;
    var next = Math.max(0, Math.min(this.hls.levels.length - 1, Number(level) || 0));
    if (next === this.capLevel) return;
    var previous = this.capLevel;
    this.capLevel = next;
    this.hls.autoLevelCapping = next;
    if (this.hls.currentLevel > next) this.hls.nextLevel = next;
    this.lastSwitchAt = now();
    var up = previous >= 0 && next > previous;
    diagnostics.summary[up ? "abrUps" : "abrDowns"] += 1;
    record(up ? "ABR_CAP_UP" : "ABR_CAP_DOWN", { fromLevel: previous, toLevel: next, reason: reason });
  };

  /* التعافي الذاتي من أعطال hls.js القاتلة قبل إبلاغ المشغل. */
  AdapterPlayer.prototype._tryRecover = function (data) {
    var self = this;
    var hls = this.hls;
    if (!hls) return false;
    var details = String(data.details || "");
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
      if (/manifest/i.test(details)) return false;
      if (this.networkRecoveries >= 4) return false;
      this.networkRecoveries += 1;
      diagnostics.summary.recoveries += 1;
      record("HLS_RECOVER_NETWORK", { attempt: this.networkRecoveries, details: details });
      clearTimeout(this.recoverTimer);
      this.recoverTimer = setTimeout(function () {
        if (self.hls === hls && !self.destroyed) {
          try { hls.startLoad(self.media ? self.media.currentTime : -1); } catch (_) {}
        }
      }, Math.min(8000, 1000 * this.networkRecoveries));
      return true;
    }
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
      var t = now();
      if (!this.lastMediaRecoveryAt || t - this.lastMediaRecoveryAt > 6000) {
        this.lastMediaRecoveryAt = t;
        diagnostics.summary.recoveries += 1;
        record("HLS_RECOVER_MEDIA", { details: details });
        try { hls.recoverMediaError(); return true; } catch (_) { return false; }
      }
      if (!this.codecSwapped) {
        this.codecSwapped = true;
        this.lastMediaRecoveryAt = t;
        diagnostics.summary.recoveries += 1;
        record("HLS_RECOVER_MEDIA_SWAP", { details: details });
        try {
          if (typeof hls.swapAudioCodec === "function") hls.swapAudioCodec();
          hls.recoverMediaError();
          return true;
        } catch (_) { return false; }
      }
    }
    return false;
  };

  AdapterPlayer.prototype._govern = function () {
    if (this.hls && this.capLevel >= 0) {
      var lvl = this.hls.levels && this.hls.levels[Math.max(0, this.hls.currentLevel)];
      if (lvl && lvl.details && lvl.details.live === false) { this.capLevel = -1; this.hls.autoLevelCapping = -1; return; }
    }
    if (!this.hls || !this.media || !this.isLive() || this.configuration.abr.enabled === false) {
      this.healthySince = 0;
      return;
    }
    var levels = this.hls.levels || [];
    if (!levels.length) return;
    var current = this.hls.currentLevel >= 0 ? this.hls.currentLevel : this.hls.nextAutoLevel;
    if (!isFinite(current) || current < 0) current = 0;
    var info = bufferInfo(this.media);
    var estimate = Number(this.hls.bandwidthEstimate || 0);
    var active = levels[current] || levels[0];
    var t = now();
    var cooling = t - this.lastStallAt < STALL_COOLDOWN_MS || t - this.lastSwitchAt < SWITCH_COOLDOWN_MS;
    var emergency = emergencyBufferSeconds();
    if (this.buffering || info.ahead < emergency || (estimate && active && estimate < active.bitrate * DOWNGRADE_HEADROOM && info.ahead < 8)) {
      this._setCap(Math.max(0, Math.min(this.capLevel, current) - 1), info.ahead < emergency ? "buffer-low" : "bandwidth-headroom-lost");
      this.healthySince = 0;
      return;
    }
    if (info.ahead < healthyBufferSeconds() || cooling) {
      this.healthySince = 0;
      return;
    }
    if (!this.healthySince) this.healthySince = t;
    var next = Math.min(levels.length - 1, this.capLevel + 1);
    if (next === this.capLevel || t - this.healthySince < UPGRADE_HOLD_MS) return;
    if (!estimate || estimate < Number(levels[next].bitrate || 0) * UPGRADE_HEADROOM) return;
    this._setCap(next, "sustained-buffer-and-bandwidth");
    this.healthySince = 0;
  };


  /* الحد الأدنى للتأخير عن البث المباشر: إذا طلب المصدر أقل من minLiveDelaySeconds (10 ث) نعدّل
     سطر EXT-X-START في نسخة القائمة داخل المشغل فقط ليبدأ المحرك من 10 ث مباشرة (بدون قفز أو تحميل زائد).
     إذا كان المصدر يطلب أكثر من ذلك نتركه كما هو. */
  function liveStartRewrite(text, minDelay) {
    if (!text || !(minDelay > 0) || text.indexOf("#EXTINF") < 0 || text.indexOf("#EXT-X-ENDLIST") >= 0) return text;
    var total = 0, re = /#EXTINF:([\d.]+)/g, m;
    while ((m = re.exec(text))) total += Number(m[1]) || 0;
    var src = 0;
    var start = /#EXT-X-START:[^\r\n]*TIME-OFFSET=(-?[\d.]+)/.exec(text);
    if (start) { var off = Number(start[1]); src = off < 0 ? -off : (total > off ? total - off : 0); }
    if (!src) { var hold = /#EXT-X-SERVER-CONTROL:[^\r\n]*(?:^|[:,])HOLD-BACK=([\d.]+)/.exec(text); if (hold) src = Number(hold[1]) || 0; }
    if (!src) { var td = /#EXT-X-TARGETDURATION:(\d+(?:\.\d+)?)/.exec(text); if (td) src = Number(td[1]) * 3; }
    if (src >= minDelay) return text;
    var want = Math.min(minDelay, Math.max(0, total - 2));
    if (!(want > 0)) return text;
    var line = "#EXT-X-START:TIME-OFFSET=-" + want.toFixed(3) + ",PRECISE=YES";
    if (start) return text.replace(/#EXT-X-START:[^\r\n]*/, line);
    return text.replace(/(#EXT-X-TARGETDURATION:[^\r\n]*)/, "$1\n" + line);
  }

  /* التأخير الذي يطلبه المصدر نفسه: EXT-X-START ثم HOLD-BACK ثم 3 مقاطع (معيار HLS). */
  function sourceLiveOffset(text) {
    if (!text || text.indexOf("#EXTINF") < 0 || text.indexOf("#EXT-X-ENDLIST") >= 0) return 0;
    var total = 0, re = /#EXTINF:([\d.]+)/g, m;
    while ((m = re.exec(text))) total += Number(m[1]) || 0;
    var start = /#EXT-X-START:[^\r\n]*TIME-OFFSET=(-?[\d.]+)/.exec(text);
    if (start) { var off = Number(start[1]); if (off < 0) return -off; if (total > off) return total - off; }
    var hold = /#EXT-X-SERVER-CONTROL:[^\r\n]*(?:^|[:,])HOLD-BACK=([\d.]+)/.exec(text);
    if (hold && Number(hold[1]) > 0) return Number(hold[1]);
    var td = /#EXT-X-TARGETDURATION:(\d+(?:\.\d+)?)/.exec(text);
    return td ? Number(td[1]) * 3 : 0;
  }
  function minLiveDelaySeconds() {
    var cfg = window.PLAYER_CONFIG || {};
    var settings = window.PLAYER_SETTINGS || {};
    var v = Number(settings.minLiveDelaySeconds != null ? settings.minLiveDelaySeconds : cfg.minLiveDelaySeconds);
    return isFinite(v) && v >= 0 ? Math.min(v, 60) : 0;
  }
  /* حماية فك الترميز: بعض الأجهزة (متصفح PS4 وتلفزيونات قديمة) لا تفك جودات معينة (مثل 1080p60 بملف High 4.2)
     أو لا تتحمل تغيير ملف الترميز (Main <-> High) أثناء البث. نحذف هذه الجودات من نسخة القائمة داخل المشغل فقط.
     limits = { maxHeight: أقصى ارتفاع أو 0, profileLock: إبقاء ملف ترميز واحد } */
  function filterVariants(text, limits) {
    if (!text || text.indexOf("#EXT-X-STREAM-INF") < 0) return text;
    var lines = text.split(/\r?\n/), items = [], i, heights = [];
    for (i = 0; i < lines.length - 1; i += 1) {
      if (lines[i].indexOf("#EXT-X-STREAM-INF") !== 0) continue;
      var res = /RESOLUTION=\d+x(\d+)/.exec(lines[i]);
      var codecs = /CODECS="([^"]*)"/.exec(lines[i]);
      var prof = codecs && /avc[13]\.([0-9a-f]{2})/i.exec(codecs[1]);
      var h = res ? Number(res[1]) : 0;
      items.push({ at: i, h: h, p: prof ? prof[1].toLowerCase() : "" });
      if (h && heights.indexOf(h) < 0) heights.push(h);
    }
    heights.sort(function (a, b) { return a - b; });
    try { window.__MAJED_VARIANT_HEIGHTS = heights; } catch (_) {}
    if (!limits || !(limits.maxHeight > 0 || limits.profileLock) || items.length < 2) return text;
    var keep = [], j, lowest = heights.length ? heights[0] : 0;
    for (j = 0; j < items.length; j += 1) if (!limits.maxHeight || !items[j].h || items[j].h <= limits.maxHeight) keep.push(items[j]);
    if (!keep.length) for (j = 0; j < items.length; j += 1) if (items[j].h === lowest) keep.push(items[j]);
    if (limits.profileLock && keep.length > 1) {
      var best = keep[0];
      for (j = 1; j < keep.length; j += 1) if (keep[j].h > best.h) best = keep[j];
      if (best.p) {
        var same = [];
        for (j = 0; j < keep.length; j += 1) if (!keep[j].p || keep[j].p === best.p) same.push(keep[j]);
        keep = same;
      }
    }
    if (keep.length === items.length) return text;
    var drop = {};
    for (j = 0; j < items.length; j += 1) drop[items[j].at] = true;
    for (j = 0; j < keep.length; j += 1) delete drop[keep[j].at];
    var out = [];
    for (i = 0; i < lines.length; i += 1) {
      if (drop[i]) { i += 1; continue; }
      out.push(lines[i]);
    }
    return out.join("\n");
  }
  /* محمّل قوائم hls.js يطبّق الحد الأدنى للتأخير على قوائم البث المباشر وحدود فك الترميز على القائمة الرئيسية. */
  function makePlaylistLoader(Base) {
    function PlaylistLoader(config) { this.inner = new Base(config); this.context = null; }
    PlaylistLoader.prototype.load = function (context, config, callbacks) {
      this.context = context;
      var wrapped = {};
      for (var key in callbacks) if (Object.prototype.hasOwnProperty.call(callbacks, key)) wrapped[key] = callbacks[key];
      wrapped.onSuccess = function (response, stats, ctx, details) {
        try {
          if (response && typeof response.data === "string") {
            if (!(window.__MAJED_SRC_OFFSET > 0)) {
              var off = sourceLiveOffset(response.data);
              if (off > 0) window.__MAJED_SRC_OFFSET = off;
            }
            response.data = liveStartRewrite(filterVariants(response.data, window.__MAJED_DECODE_LIMITS), minLiveDelaySeconds());
          }
        } catch (_) {}
        callbacks.onSuccess(response, stats, ctx, details);
      };
      this.inner.load(context, config, wrapped);
    };
    PlaylistLoader.prototype.abort = function () { this.inner.abort(); };
    PlaylistLoader.prototype.destroy = function () { this.inner.destroy(); };
    PlaylistLoader.prototype.getCacheAge = function () { return this.inner.getCacheAge ? this.inner.getCacheAge() : null; };
    PlaylistLoader.prototype.getResponseHeader = function (name) { return this.inner.getResponseHeader ? this.inner.getResponseHeader(name) : null; };
    Object.defineProperty(PlaylistLoader.prototype, "stats", { get: function () { return this.inner.stats; } });
    return PlaylistLoader;
  }

  AdapterPlayer.prototype._bindHlsEvents = function (resolveLoad, rejectLoad) {
    var self = this;
    var hls = this.hls;
    var Events = Hls.Events;
    var manifestParsed = false;
    var settled = false;
    function resolveOnce() {
      if (settled || !manifestParsed || !self.startupReady) return;
      settled = true;
      self.pendingInitialSeek = self.safeStartDelay > 0;
      resolveLoad();
    }
    function on(event, handler) { if (event) hls.on(event, handler); }

    on(Events.MANIFEST_PARSED, function (_, data) {
      manifestParsed = true;
      diagnostics.summary.playlistLoads += 1;
      /* مثل Shaka: نبدأ بأقل جودة (<= 360p أو الأدنى) ثم نرفعها تدريجيًا حسب المخزون والسرعة.
         بدون ذلك يقفز hls.js إلى 1080p من أول مقطع ويفرغ المخزون فيتوقف البث. */
      var startCap = 0, lv = hls.levels || [];
      for (var li = 0; li < lv.length; li += 1) if (lv[li].height && lv[li].height <= INITIAL_MAX_HEIGHT) startCap = li;
      self.capLevel = lv.length > 1 ? startCap : -1;
      hls.autoLevelCapping = self.capLevel;
      record("PLAYLIST_LOADED", { kind: "master", levels: data && data.levels ? data.levels.length : 0, startCap: self.capLevel });
      self.emit("trackschanged");
      resolveOnce();
    });
    on(Events.LEVEL_LOADED, function (_, data) {
      diagnostics.summary.playlistLoads += 1; heartbeat();
      /* خادم البث يعلّم قائمة المحتوى البديل؛ المشغل يجدد رابطه عند رؤيتها */
      try {
        var nd = data && data.networkDetails;
        if (nd && nd.getAllResponseHeaders && /(^|\n)x-smarter-route:\s*PLAYLIST-GUARD/i.test(nd.getAllResponseHeaders()) && typeof window.MajedGuardHit === "function") window.MajedGuardHit();
      } catch (e) {}
    });
    on(Events.FRAG_LOADED, function (_, data) {
      diagnostics.summary.fragmentLoads += 1;
      try {
        var st = data && (data.frag && data.frag.stats || data.stats);
        self.bytesLoaded = (self.bytesLoaded || 0) + (st && st.loaded || data && data.payload && data.payload.byteLength || 0);
      } catch (_) {}
      self.networkRecoveries = 0;
      heartbeat();
    });
    on(Events.BUFFER_APPENDING, function () { diagnostics.summary.mseAppends += 1; heartbeat(); });
    on(Events.FRAG_BUFFERED, function () {
      diagnostics.summary.fragmentBuffered += 1;
      var info = bufferInfo(self.media);
      if (self.safeStartDelay) {
        self._prepareSafeStart("first-fragment-buffered");
        info = bufferInfo(self.media);
        if (self.safeStartPrepared && info.ahead >= B2_STARTUP_BUFFER_SECONDS) self._releaseStartup("safe-buffer-ready");
      } else if (info.ahead >= 1.5) {
        self._releaseStartup("first-fragment-buffered");
      }
      resolveOnce();
    });
    on(Events.LEVEL_SWITCHED, function (_, data) {
      var level = hls.levels[data.level] || {};
      record("ABR_SWITCHED", { level: data.level, height: level.height, bitrate: level.bitrate });
      self.emit("adaptation");
      self.emit("variantchanged");
    });
    on(Events.AUDIO_TRACKS_UPDATED, function () { self.emit("trackschanged"); });
    on(Events.SUBTITLE_TRACKS_UPDATED, function () { self.emit("trackschanged"); });
    on(Events.AUDIO_TRACK_SWITCHED, function () { self.emit("audiotrackchanged"); });
    on(Events.SUBTITLE_TRACK_SWITCH, function () { self.emit("textchanged"); });
    on(Events.ERROR, function (_, data) {
      record("HLS_ERROR", { fatal: Boolean(data.fatal), errorType: data.type, details: data.details });
      if (!data.fatal) {
        if (/bufferStalledError|bufferNudgeOnStall|bufferSeekOverHole/i.test(String(data.details || ""))) self._scheduleGapRecovery("hls-stall");
        return;
      }
      if (settled && self._tryRecover(data)) return;
      diagnostics.summary.fatalErrors += 1;
      var status = data.response && data.response.code || data.networkDetails && data.networkDetails.status || 0;
      var category = data.type === Hls.ErrorTypes.NETWORK_ERROR ? (/manifest/i.test(String(data.details)) ? 3 : 1) : 2;
      var error = {
        severity: CRITICAL,
        category: category,
        code: data.details,
        httpStatus: status,
        message: data.reason || (data.error && data.error.message) || data.details || "hls.js fatal error",
        data: [data.url || data.frag && data.frag.url || "", status]
      };
      if (!settled) {
        settled = true;
        rejectLoad(error);
        return;
      }
      self.emit("error", { detail: error });
    });
  };

  AdapterPlayer.prototype.load = function (url, startTime, mimeType) {
    var self = this;
    if (!this.media) return Promise.reject(new Error("Attach a media element before load"));
    if (/dash/i.test(String(mimeType || "")) || /\.mpd(?:$|[?#])/i.test(url)) {
      return Promise.reject({ severity: CRITICAL, category: 3, code: "DASH_NOT_SUPPORTED", message: "HLS.js mode accepts HLS sources only" });
    }
    this.loadUrl = url;
    this.safeStartDelay = 0; // نفس السلوك لكل الروابط؛ الحد الأدنى للتأخير يطبقه player.js
    if (!hlsJsSupported()) {
      if (nativeHlsSupported(this.media)) return this._loadNative(url, startTime);
      return Promise.reject({ severity: CRITICAL, category: 2, code: "UNSUPPORTED", message: "MSE/HLS not supported" });
    }
    var config = {
      autoStartLoad: true,
      startPosition: typeof startTime === "number" && isFinite(startTime) ? startTime : -1,
      enableWorker: true,
      lowLatencyMode: false,
      backBufferLength: 30,
      maxBufferLength: 30,
      maxMaxBufferLength: 60,
      maxBufferHole: 0.5,
      nudgeMaxRetry: 6,
      liveDurationInfinity: false,
      /* مثل Shaka: طلب مقطع لا يرد خلال 6 ث يُعاد فورًا (الخادم أحيانًا يتأخر 7-11 ث في مقطع واحد). */
      fragLoadPolicy: {
        default: {
          maxTimeToFirstByteMs: 6000,
          maxLoadTimeMs: 20000,
          timeoutRetry: { maxNumRetry: 4, retryDelayMs: 0, maxRetryDelayMs: 0 },
          errorRetry: { maxNumRetry: 6, retryDelayMs: 750, maxRetryDelayMs: 8000 }
        }
      },
      manifestLoadingTimeOut: 15000,
      manifestLoadingMaxRetry: 3,
      manifestLoadingRetryDelay: 1000,
      manifestLoadingMaxRetryTimeout: 8000,
      levelLoadingTimeOut: 15000,
      levelLoadingMaxRetry: 4,
      levelLoadingRetryDelay: 1000,
      levelLoadingMaxRetryTimeout: 8000,
      xhrSetup: function (xhr, requestUrl) { return self._xhrSetup(xhr, requestUrl); },
      fetchSetup: function (context, init) { return self._fetchSetup(context, init); }
    };
    if (Hls.DefaultConfig && Hls.DefaultConfig.loader) config.pLoader = makePlaylistLoader(Hls.DefaultConfig.loader);
    merge(config, this.configuration.hlsjs || {});
    this.hls = new Hls(config);
    clearInterval(this.governTimer);
    this.governTimer = setInterval(function () { try { self._govern(); } catch (_) {} }, 1000);
    return new Promise(function (resolve, reject) {
      self._bindHlsEvents(resolve, reject);
      self.hls.attachMedia(self.media);
      self.hls.loadSource(url);
      self.startupTimers.push(setTimeout(function () {
        if (self.hls && self.hls.levels && self.hls.levels.length && bufferInfo(self.media).ahead >= (self.safeStartDelay ? 4 : 0.01)) {
          self._releaseStartup("startup-safety-timeout");
        }
      }, self.safeStartDelay ? 20000 : 12000));
      self.startupTimers.push(setTimeout(function () {
        if (self.hls && self.hls.levels && self.hls.levels.length && bufferInfo(self.media).ahead > 0) {
          self._releaseStartup("startup-final-safety-timeout");
        }
      }, 30000));
    });
  };

  AdapterPlayer.prototype._loadNative = function (url, startTime) {
    var self = this;
    this.nativeMode = true;
    diagnostics.engine = "Native HLS";
    record("NATIVE_HLS_ENABLED", {});
    return new Promise(function (resolve, reject) {
      var settled = false;
      function finish() {
        if (settled) return;
        settled = true;
        self.pendingInitialSeek = self.safeStartDelay > 0;
        if (typeof startTime === "number" && isFinite(startTime) && startTime > 0) {
          try { self.media.currentTime = startTime; } catch (_) {}
        }
        self._releaseStartup("native-can-play");
        resolve();
      }
      function fail() {
        var error = { severity: CRITICAL, category: 2, code: self.media && self.media.error && self.media.error.code || "NATIVE_ERROR", message: "Native HLS media error" };
        diagnostics.summary.fatalErrors += 1;
        record("NATIVE_HLS_ERROR", error);
        if (!settled) {
          settled = true;
          reject(error);
        } else {
          self.emit("error", { detail: error });
        }
      }
      function prepare() { self._prepareSafeStart("native-metadata"); }
      function ready() {
        prepare();
        if (!self.safeStartDelay || self.safeStartPrepared) finish();
      }
      var events = [["loadedmetadata", prepare], ["durationchange", prepare], ["canplay", ready], ["error", fail]];
      for (var i = 0; i < events.length; i += 1) {
        (function (entry) {
          self.media.addEventListener(entry[0], entry[1]);
          self.nativeCleanup.push(function () { if (self.media) self.media.removeEventListener(entry[0], entry[1]); });
        })(events[i]);
      }
      self.media.src = url;
      try { self.media.load(); } catch (_) {}
      self.startupTimers.push(setTimeout(function () {
        prepare();
        if (self.media && self.media.readyState >= 2) finish();
      }, 15000));
    });
  };

  AdapterPlayer.prototype.getVideoTracks = function () {
    var media = this.media;
    if (this.nativeMode) return [{ id: 0, active: true, width: media && media.videoWidth || 0, height: media && media.videoHeight || 0, bandwidth: 0, frameRate: 0, videoCodec: "", hdr: "" }];
    if (!this.hls) return [];
    var current = this.hls.currentLevel >= 0 ? this.hls.currentLevel : this.hls.nextAutoLevel;
    var levels = this.hls.levels || [];
    var out = [];
    for (var id = 0; id < levels.length; id += 1) {
      var level = levels[id];
      out.push({
        id: id,
        active: id === current,
        width: level.width,
        height: level.height,
        bandwidth: level.bitrate,
        frameRate: level.frameRate || 0,
        videoCodec: level.videoCodec,
        hdr: level.videoRange && level.videoRange !== "SDR" ? level.videoRange : ""
      });
    }
    return out;
  };

  AdapterPlayer.prototype.selectVideoTrack = function (track) {
    if (!this.hls || !track) return;
    this.hls.nextLevel = Number(track.id);
    this.hls.loadLevel = Number(track.id);
    record("QUALITY_SELECTED", { level: Number(track.id), height: track.height || 0 });
    this.emit("variantchanged");
  };

  AdapterPlayer.prototype.getAudioTracks = function () {
    if (this.nativeMode || !this.hls) return [];
    var current = this.hls.audioTrack;
    var tracks = this.hls.audioTracks || [];
    var out = [];
    for (var id = 0; id < tracks.length; id += 1) {
      out.push({ id: id, active: id === current, language: tracks[id].lang || "", label: tracks[id].name || "", channelsCount: Number(tracks[id].channels) || 0, spatialAudio: false });
    }
    return out;
  };
  AdapterPlayer.prototype.selectAudioTrack = function (track) { if (this.hls && track) this.hls.audioTrack = Number(track.id); };

  AdapterPlayer.prototype.getTextTracks = function () {
    if (this.nativeMode || !this.hls) return [];
    var current = this.hls.subtitleTrack;
    var tracks = this.hls.subtitleTracks || [];
    var out = [];
    for (var id = 0; id < tracks.length; id += 1) {
      out.push({ id: id, active: id === current && this.hls.subtitleDisplay !== false, language: tracks[id].lang || "", label: tracks[id].name || "", kind: "subtitles", roles: [], forced: Boolean(tracks[id].forced) });
    }
    return out;
  };
  AdapterPlayer.prototype.selectTextTrack = function (track) {
    if (!this.hls) return;
    this.hls.subtitleTrack = track ? Number(track.id) : -1;
    this.hls.subtitleDisplay = Boolean(track);
    this.emit("textchanged");
  };

  AdapterPlayer.prototype.isLive = function () {
    if (this.nativeMode) return Boolean(this.media && (this.media.duration === Infinity || (this.media.seekable && this.media.seekable.length && !isFinite(this.media.duration))));
    var levels = this.hls && this.hls.levels || [];
    for (var i = 0; i < levels.length; i += 1) if (levels[i].details && levels[i].details.live) return true;
    return false;
  };

  AdapterPlayer.prototype.seekRange = function () {
    var range = this._actualSeekRange();
    if (!this.pendingInitialSeek || !this.safeStartDelay || !isFinite(range.end)) return range;
    this.pendingInitialSeek = false;
    var safeEnd = Math.max(range.start, range.end - this.safeStartDelay);
    record("SAFE_INITIAL_SEEK", { actualEnd: range.end, safeEnd: safeEnd, delaySeconds: this.safeStartDelay });
    return { start: range.start, end: safeEnd };
  };

  AdapterPlayer.prototype.goToLive = function () {
    if (!this.media) return;
    var range = this._actualSeekRange();
    var edge = this.hls ? Number(this.hls.liveSyncPosition) : NaN;
    var target = this.safeStartDelay ? range.end - this.safeStartDelay : (isFinite(edge) && edge > 0 ? edge : range.end - 3);
    this.media.currentTime = Math.max(range.start, target);
  };

  AdapterPlayer.prototype.retryStreaming = function () {
    if (!this.hls) return false;
    try { this.hls.startLoad(this.media ? this.media.currentTime : -1); return true; } catch (_) { return false; }
  };

  AdapterPlayer.prototype.getStats = function () {
    var levelId = this.hls ? (this.hls.currentLevel >= 0 ? this.hls.currentLevel : this.hls.nextAutoLevel) : -1;
    var level = this.hls && this.hls.levels && this.hls.levels[levelId] || {};
    var range = this._actualSeekRange();
    var latency = NaN;
    if (this.hls && isFinite(Number(this.hls.latency))) latency = Number(this.hls.latency);
    else if (this.media) latency = Math.max(0, range.end - this.media.currentTime);
    return {
      width: level.width || this.media && this.media.videoWidth || 0,
      height: level.height || this.media && this.media.videoHeight || 0,
      streamBandwidth: level.bitrate || 0,
      estimatedBandwidth: this.hls && this.hls.bandwidthEstimate || 0,
      bytesDownloaded: this.bytesLoaded || 0,
      liveLatency: latency
    };
  };

  AdapterPlayer.prototype.isBuffering = function () { return this.buffering; };
  AdapterPlayer.prototype.keySystem = function () { return ""; };
  AdapterPlayer.prototype.engineName = function () { return this.nativeMode ? "Native HLS" : "hls.js " + (Hls.version || ""); };

  AdapterPlayer.prototype.destroy = function () {
    this.destroyed = true;
    clearInterval(this.governTimer);
    clearTimeout(this.gapRecoveryTimer);
    clearTimeout(this.recoverTimer);
    for (var i = 0; i < this.startupTimers.length; i += 1) clearTimeout(this.startupTimers[i]);
    this.startupTimers = [];
    for (var j = 0; j < this.nativeCleanup.length; j += 1) this.nativeCleanup[j]();
    for (var k = 0; k < this.mediaCleanup.length; k += 1) this.mediaCleanup[k]();
    this.nativeCleanup = [];
    this.mediaCleanup = [];
    if (this.media && this.nativePlay) {
      this.media.play = this.nativePlay;
      try { if (this.media.play === this.nativePlay) delete this.media.play; } catch (_) {}
    }
    if (this.startupResolve) this.startupResolve();
    if (this.hls) {
      try { this.hls.destroy(); } catch (_) {}
    }
    this.hls = null;
    if (this.media && this.nativeMode) {
      try { this.media.removeAttribute("src"); this.media.load(); } catch (_) {}
    }
    this.media = null;
    this.listeners = {};
    return Promise.resolve();
  };

  window.MajedHls = {
    Player: AdapterPlayer,
    polyfill: { installAll: function () {} },
    net: { NetworkingEngine: { RequestType: { MANIFEST: 0, SEGMENT: 1, LICENSE: 2 } } },
    util: {
      Error: { Category: { NETWORK: 1, MEDIA: 2, MANIFEST: 3, DRM: 4 }, Severity: { RECOVERABLE: 1, CRITICAL: 2 } },
      StringUtils: { fromBytesAutoDetect: function (bytes) { return String.fromCharCode.apply(null, bytes); } }
    },
    drm: { FairPlay: { initDataTransform: function (data) { return data; } } },
    isHlsJs: true,
    record: record
  };

  record("ENGINE_READY", { supported: AdapterPlayer.isBrowserSupported(), mse: hlsJsSupported() });
})();
