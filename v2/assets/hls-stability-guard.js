(function () {
  "use strict";

  var shaka = window.shaka;
  if (!shaka || !shaka.Player || shaka.Player.prototype.__majedHlsGuardInstalled) return;

  /* يعمل مع أي رابط HLS مباشر (لا يعتمد على اسم الخادم). */
  var INITIAL_MAX_HEIGHT = 360;
  /* حدود المخزون تتناسب مع تأخير البث الذي يحدده المصدر (المخزون لا يمكن أن يتجاوز التأخير). */
  function liveDelaySeconds() { var d = Number(window.__MAJED_LIVE_DELAY); return isFinite(d) && d > 0 ? d : 10; }
  function healthyBufferSeconds() { return Math.max(2.5, Math.min(6, liveDelaySeconds() * 0.6)); }
  function emergencyBufferSeconds() { return Math.max(1.5, Math.min(4, liveDelaySeconds() * 0.4)); }
  var UPGRADE_HOLD_MS = 12000;
  var SWITCH_COOLDOWN_MS = 12000;
  var STALL_COOLDOWN_MS = 25000;
  var UPGRADE_HEADROOM = 1.45;
  var DOWNGRADE_HEADROOM = 1.08;
  var DEBUG_DIAGNOSTICS = /[?&]debug=1(?:&|$)/.test(String(location.search || ""));
  var MAX_EVENTS = DEBUG_DIAGNOSTICS ? 1200 : 80;

  var diagnostics = window.__MAJED_HLS_DIAGNOSTICS = {
    version: "2.0.0",
    engine: "Shaka (HLS guard)",
    startedAt: new Date().toISOString(),
    events: [],
    summary: {
      playlistLoads: 0,
      fragmentLoads: 0,
      fragmentBuffered: 0,
      abrUps: 0,
      abrDowns: 0,
      stalls: 0,
      fatalErrors: 0
    }
  };

  var diagnosticMetaNode = null;
  var lastMetaWriteAt = 0;

  function diagnosticMeta() {
    if (!diagnosticMetaNode) {
      diagnosticMetaNode = document.querySelector('meta[name="majed-hls-diagnostics"]');
      if (!diagnosticMetaNode) {
        diagnosticMetaNode = document.createElement("meta");
        diagnosticMetaNode.name = "majed-hls-diagnostics";
        document.head.appendChild(diagnosticMetaNode);
      }
    }
    return diagnosticMetaNode;
  }

  function publishDiagnostics(row, force) {
    var now = performance.now();
    if (!force && !DEBUG_DIAGNOSTICS && now - lastMetaWriteAt < 5000) return;
    lastMetaWriteAt = now;
    diagnosticMeta().content = JSON.stringify({
      engine: diagnostics.engine,
      summary: diagnostics.summary,
      last: row || diagnostics.events[diagnostics.events.length - 1] || null
    });
  }

  function record(type, details) {
    var row = Object.assign({
      at: new Date().toISOString(),
      monoMs: Math.round(performance.now()),
      type: type
    }, details || {});
    diagnostics.events.push(row);
    if (diagnostics.events.length > MAX_EVENTS) diagnostics.events.splice(0, diagnostics.events.length - MAX_EVENTS);
    publishDiagnostics(row, true);
    return row;
  }

  function diagnosticHeartbeat() {
    publishDiagnostics(null, false);
  }

  function classifyUri(uri) {
    try {
      var url = new URL(uri, location.href);
      if (/\/master\.(?:css|m3u8)$/i.test(url.pathname)) return "master";
      if (/\/v\/[^/]+\.(?:css|m3u8)$/i.test(url.pathname)) return "playlist";
      if (/\/m\/[^/]+\/[^/]+\/\d+\.(?:js|ts|m4s)$/i.test(url.pathname)) return "segment";
      return "other";
    } catch (_) {
      return "other";
    }
  }

  function currentBuffer(media) {
    if (!media) return { ahead: 0, ranges: [] };
    var ranges = [];
    var ahead = 0;
    for (var i = 0; i < media.buffered.length; i += 1) {
      var start = media.buffered.start(i);
      var end = media.buffered.end(i);
      ranges.push([Number(start.toFixed(3)), Number(end.toFixed(3))]);
      if (start <= media.currentTime && media.currentTime <= end) {
        ahead = Math.max(0, end - media.currentTime);
      }
    }
    return { ahead: ahead, ranges: ranges };
  }

  function requestedChannel() {
    var match = /[?&]channel=([^&#]*)/.exec(String(location.search || ""));
    return match ? decodeURIComponent(match[1]) : "";
  }

  function distinctTracks(player) {
    var tracks = typeof player.getVideoTracks === "function" ? player.getVideoTracks() : [];
    var byHeight = new Map();
    tracks.filter(function (track) { return track && track.height && track.bandwidth; })
      .sort(function (a, b) { return a.height - b.height || a.bandwidth - b.bandwidth; })
      .forEach(function (track) {
        if (!byHeight.has(track.height)) byHeight.set(track.height, track);
      });
    return Array.from(byHeight.values());
  }

  function activeTrack(player) {
    var tracks = typeof player.getVideoTracks === "function" ? player.getVideoTracks() : [];
    return tracks.find(function (track) { return track.active; }) || null;
  }

  function setHeightCap(player, state, maxHeight, reason) {
    var next = Math.max(1, Number(maxHeight) || INITIAL_MAX_HEIGHT);
    if (state.maxHeight === next) return;
    var previous = state.maxHeight;
    state.maxHeight = next;
    state.lastSwitchAt = Date.now();
    player.configure("abr.restrictions.maxHeight", next);
    var direction = previous && next > previous ? "up" : "down";
    diagnostics.summary[direction === "up" ? "abrUps" : "abrDowns"] += 1;
    record("ABR_CAP_" + direction.toUpperCase(), {
      fromHeight: previous,
      toHeight: next,
      reason: reason
    });
  }

  /* نافذة البث تُثبَّت على طول قائمة المقاطع الفعلي (تقاس من أول قائمة). بدون ذلك تنهار النافذة لحظيًا
     عند تغيير الجودة فيقفز Shaka للأمام ويرمي المخزون (سبب تقطيع مثبت بالاختبار). */
  function fixWindow(player, state, response) {
    try {
      var data = response.data;
      var text = "";
      if (typeof data === "string") text = data;
      else if (window.TextDecoder) text = new TextDecoder("utf-8").decode(data);
      else { var bytes = new Uint8Array(data); for (var i = 0; i < bytes.length && i < 200000; i += 1) text += String.fromCharCode(bytes[i]); }
      if (text.indexOf("#EXTINF") < 0 || text.indexOf("#EXT-X-ENDLIST") >= 0) return;
      var total = 0, re = /#EXTINF:([\d.]+)/g, m;
      while ((m = re.exec(text))) total += Number(m[1]) || 0;
      if (!(total > 0)) return;
      var seconds = Math.max(20, Math.min(120, Math.floor(total)));
      state.windowSet = true;
      player.configure({ manifest: { availabilityWindowOverride: seconds } });
      record("WINDOW_FIXED", { seconds: seconds });
    } catch (_) {}
  }

  function installNetworkTrace(player, state) {
    var engine = player.getNetworkingEngine && player.getNetworkingEngine();
    if (!engine || state.networkTraceInstalled) return;
    state.networkTraceInstalled = true;
    var pending = new Map();
    var RequestType = shaka.net && shaka.net.NetworkingEngine && shaka.net.NetworkingEngine.RequestType || {};

    engine.registerRequestFilter(function (type, request) {
      var uri = String(request.uris && request.uris[0] || "");
      var kind = DEBUG_DIAGNOSTICS ? classifyUri(uri) : type === RequestType.MANIFEST ? "playlist" : type === RequestType.SEGMENT ? "segment" : "other";
      if (DEBUG_DIAGNOSTICS) {
        var key = type + "|" + uri;
        var queue = pending.get(key) || [];
        queue.push(performance.now());
        pending.set(key, queue);
      }
      if (kind === "master" || kind === "playlist" || type === RequestType.MANIFEST) {
        if (DEBUG_DIAGNOSTICS) record("PLAYLIST_LOADING", { kind: kind });
        else diagnosticHeartbeat();
      } else if (kind === "segment" || type === RequestType.SEGMENT) {
        if (DEBUG_DIAGNOSTICS) record("FRAG_LOADING", { kind: kind });
        else diagnosticHeartbeat();
      }
    });

    engine.registerResponseFilter(function (type, response) {
      var uri = String(response.uri || response.originalUri || "");
      if (state.managed && !state.windowSet && type === RequestType.MANIFEST) fixWindow(player, state, response);
      var kind = DEBUG_DIAGNOSTICS ? classifyUri(uri) : type === RequestType.MANIFEST ? "playlist" : type === RequestType.SEGMENT ? "segment" : "other";
      var details = null;
      if (DEBUG_DIAGNOSTICS) {
        var key = type + "|" + uri;
        var queue = pending.get(key) || [];
        var started = queue.shift();
        if (queue.length) pending.set(key, queue); else pending.delete(key);
        var elapsed = Number.isFinite(started) ? performance.now() - started : Number(response.timeMs || 0);
        var bytes = response.data && (response.data.byteLength || response.data.length) || 0;
        details = {
          kind: kind,
          elapsedMs: Math.round(elapsed),
          bytes: bytes,
          status: response.status || 200,
          fromCache: Boolean(response.fromCache)
        };
      }
      if (kind === "master" || kind === "playlist" || type === RequestType.MANIFEST) {
        diagnostics.summary.playlistLoads += 1;
        if (DEBUG_DIAGNOSTICS) record("PLAYLIST_LOADED", details);
        else diagnosticHeartbeat();
      } else if (kind === "segment" || type === RequestType.SEGMENT) {
        diagnostics.summary.fragmentLoads += 1;
        if (DEBUG_DIAGNOSTICS) record("FRAG_LOADED", details);
        else diagnosticHeartbeat();
      }
    });
  }

  function runGovernor(player, state) {
    if (!state.managed || !state.media || !player.isLive || !player.isLive()) return;
    var configuration = player.getConfiguration && player.getConfiguration();
    if (!configuration || !configuration.abr || configuration.abr.enabled === false) {
      state.healthySince = 0;
      return;
    }

    var tracks = distinctTracks(player);
    if (!tracks.length) return;
    if (!tracks.some(function (track) { return track.height <= state.maxHeight; })) {
      setHeightCap(player, state, tracks[0].height, "lowest-available-rendition");
    }

    var buffer = currentBuffer(state.media);
    var active = activeTrack(player);
    var currentHeight = active && active.height || state.media.videoHeight || tracks[0].height;
    var currentIndex = Math.max(0, tracks.findIndex(function (track) { return track.height === currentHeight; }));
    var stats = player.getStats ? player.getStats() : {};
    var estimate = Number(stats.estimatedBandwidth || 0);
    var now = Date.now();
    var cooldown = now - state.lastStallAt < STALL_COOLDOWN_MS || now - state.lastSwitchAt < SWITCH_COOLDOWN_MS;

    var emergency = emergencyBufferSeconds();
    if (player.isBuffering && player.isBuffering() || buffer.ahead < emergency || active && estimate && estimate < active.bandwidth * DOWNGRADE_HEADROOM && buffer.ahead < 8) {
      var lower = tracks[Math.max(0, currentIndex - 1)];
      var target = Math.min(state.maxHeight, lower.height);
      setHeightCap(player, state, target, buffer.ahead < emergency ? "buffer-low" : "bandwidth-headroom-lost");
      state.healthySince = 0;
      return;
    }

    if (buffer.ahead < healthyBufferSeconds() || cooldown) {
      state.healthySince = 0;
      return;
    }

    if (!state.healthySince) state.healthySince = now;
    var next = tracks[currentIndex + 1];
    if (!next || now - state.healthySince < UPGRADE_HOLD_MS) return;
    if (!estimate || estimate < next.bandwidth * UPGRADE_HEADROOM) return;
    setHeightCap(player, state, next.height, "sustained-buffer-and-bandwidth");
    state.healthySince = 0;
  }

  var states = new WeakMap();
  var prototype = shaka.Player.prototype;
  var originalAttach = prototype.attach;
  var originalLoad = prototype.load;
  var originalDestroy = prototype.destroy;
  var originalSeekRange = prototype.seekRange;

  function stateFor(player) {
    if (!states.has(player)) {
      states.set(player, {
        media: null,
        managed: false,
        maxHeight: 0,
        healthySince: 0,
        lastSwitchAt: 0,
        lastStallAt: 0,
        timer: null,
        networkTraceInstalled: false,
        safeStartDelay: 0,
        pendingInitialSeek: false
      });
    }
    return states.get(player);
  }

  prototype.attach = function (media) {
    watchMedia(stateFor(this), media);
    return originalAttach.apply(this, arguments);
  };

  function watchMedia(state, media) {
    state.media = media;
    if (media && !media.__majedHlsGuardMediaEvents) {
      media.__majedHlsGuardMediaEvents = true;
      media.addEventListener("waiting", function () {
        state.lastStallAt = Date.now();
        diagnostics.summary.stalls += 1;
        var buffer = currentBuffer(media);
        record("MSE_WAITING", { currentTime: Number(media.currentTime.toFixed(3)), bufferAhead: Number(buffer.ahead.toFixed(3)), ranges: buffer.ranges });
      });
      media.addEventListener("progress", function () {
        diagnostics.summary.fragmentBuffered += 1;
        if (DEBUG_DIAGNOSTICS) {
          var buffer = currentBuffer(media);
          record("FRAG_BUFFERED", { currentTime: Number(media.currentTime.toFixed(3)), bufferAhead: Number(buffer.ahead.toFixed(3)), ranges: buffer.ranges, readyState: media.readyState });
        }
        else diagnosticHeartbeat();
      });
      media.addEventListener("error", function () {
        diagnostics.summary.fatalErrors += 1;
        record("MEDIA_ERROR", { code: media.error && media.error.code || 0, message: media.error && media.error.message || "" });
      });
    }
  }

  prototype.load = function (uri, startTime, mimeType) {
    var state = stateFor(this);
    /* إن رُكِّب الحارس بعد attach نأخذ عنصر الفيديو من المشغل نفسه. */
    if (!state.media && typeof this.getMediaElement === "function") {
      try { var el = this.getMediaElement(); if (el) watchMedia(state, el); } catch (_) {}
    }
    var hostMatch = /^[a-z][a-z0-9+.-]*:\/\/([^\/?#:]+)/i.exec(String(uri || ""));
    var host = hostMatch ? hostMatch[1].toLowerCase() : "";
    state.managed = /mpegurl|m3u8|\.css(?:$|[?#])/i.test(String(mimeType || uri)) && !/dash|\.mpd(?:$|[?#])/i.test(String(mimeType || uri));
    state.safeStartDelay = 0;
    state.windowSet = false;
    state.pendingInitialSeek = false;
    if (state.managed) {
      state.maxHeight = INITIAL_MAX_HEIGHT;
      this.configure({
        abr: {
          restrictions: { maxHeight: INITIAL_MAX_HEIGHT },
          switchInterval: 12,
          useNetworkInformation: false
        },
        streaming: {
          /* بدون جلب مسبق: في البث المباشر يعيد Shaka تحميل كل مقطع مرتين (القائمة تتجدد فيضيع المقطع المجلوب مسبقًا)
             فيتضاعف استهلاك النت ويتأخر الفيديو عن الصوت — سبب التقطيع على الكمبيوتر (مُثبت بسجل الطلبات). */
          segmentPrefetchLimit: 0,
          updateIntervalSeconds: 0.25,
          lowLatencyMode: false,
          liveSync: { enabled: false }
        },
      });
      installNetworkTrace(this, state);
      record("HLS_GUARD_ENABLED", { host: host, initialMaxHeight: INITIAL_MAX_HEIGHT });
      var player = this;
      this.addEventListener("buffering", function (event) {
        var buffering = Boolean(event.buffering !== undefined ? event.buffering : event.detail && event.detail.buffering);
        record("BUFFERING_STATE", { buffering: buffering });
        if (buffering) {
          state.lastStallAt = Date.now();
          runGovernor(player, state);
        }
      });
      ["adaptation", "variantchanged"].forEach(function (name) {
        player.addEventListener(name, function () {
          var active = activeTrack(player);
          record("ABR_SWITCH", { event: name, height: active && active.height || 0, bandwidth: active && active.bandwidth || 0 });
        });
      });
    }
    var self = this;
    return Promise.resolve(originalLoad.apply(this, arguments)).then(function (result) {
      afterLoad(self, state);
      return result;
    });
  };

  function afterLoad(player, state) {
    if (state.managed) {
      state.pendingInitialSeek = state.safeStartDelay > 0;
      clearInterval(state.timer);
      state.timer = setInterval(function () {
        runGovernor(player, state);
        if (DEBUG_DIAGNOSTICS) {
          var buffer = currentBuffer(state.media);
          var stats = player.getStats ? player.getStats() : {};
          var active = activeTrack(player);
          record("MSE_BUFFER", {
            currentTime: state.media ? Number(state.media.currentTime.toFixed(3)) : 0,
            bufferAhead: Number(buffer.ahead.toFixed(3)),
            ranges: buffer.ranges,
            readyState: state.media && state.media.readyState || 0,
            estimatedBandwidth: Math.round(Number(stats.estimatedBandwidth || 0)),
            activeHeight: active && active.height || 0,
            maxHeight: state.maxHeight
          });
        } else diagnosticHeartbeat();
      }, 1000);
    }
  }

  if (typeof originalSeekRange === "function") {
    prototype.seekRange = function () {
      var range = originalSeekRange.apply(this, arguments);
      var state = stateFor(this);
      if (!state.pendingInitialSeek || !range || !Number.isFinite(range.end)) return range;
      state.pendingInitialSeek = false;
      var safeEnd = Math.max(Number(range.start || 0), range.end - state.safeStartDelay);
      record("SAFE_INITIAL_SEEK", {
        actualEnd: Number(range.end.toFixed(3)),
        safeEnd: Number(safeEnd.toFixed(3)),
        delaySeconds: state.safeStartDelay
      });
      return { start: range.start, end: safeEnd };
    };
  }

  prototype.destroy = function () {
    var state = states.get(this);
    if (state) clearInterval(state.timer);
    return originalDestroy.apply(this, arguments);
  };

  prototype.__majedHlsGuardInstalled = true;
  record("GUARD_READY");
})();
