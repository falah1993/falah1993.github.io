/*!
 * Majed Sport Player v3.0.0
 * واجهة Material Design 3 + محرك تشغيل ذاتي التعافي.
 *
 * مكتوب بـ ES5 فقط (بدون ?. أو ?? أو async/await أو arrow functions)
 * حتى يعمل على متصفحات Samsung Tizen وLG webOS وPlayStation 4/5 القديمة.
 */
(function () {
  "use strict";

  var W = window;
  var D = document;
  var CFG = deepMerge(W.PLAYER_CONFIG || {}, W.PLAYER_SETTINGS || {});
  var VERSION = "3.1.0";

  /* ================================================================ */
  /* Helpers                                                          */
  /* ================================================================ */
  function $(id) { return D.getElementById(id); }
  function noop() {}
  function now() { return new Date().getTime(); }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function num(v, fallback) { var n = Number(v); return isFinite(n) ? n : fallback; }
  function each(list, fn) { if (!list) return; for (var i = 0; i < list.length; i += 1) fn(list[i], i); }
  function setClass(el, name, on) {
    if (!el) return;
    if (on) el.classList.add(name); else el.classList.remove(name);
  }
  function hasClass(el, name) { return !!el && el.classList.contains(name); }
  function show(el, on) { setClass(el, "is-hidden", !on); }
  function pad2(n) { return n < 10 ? "0" + n : String(n); }
  function assign(target) {
    for (var i = 1; i < arguments.length; i += 1) {
      var src = arguments[i];
      if (!src) continue;
      for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) target[k] = src[k];
    }
    return target;
  }
  function deepMerge(target, source) {
    var out = assign({}, target || {});
    for (var k in source || {}) {
      if (!Object.prototype.hasOwnProperty.call(source, k)) continue;
      var v = source[k];
      if (v && typeof v === "object" && !(v instanceof Array)) out[k] = deepMerge(out[k] || {}, v);
      else if (v !== undefined) out[k] = v;
    }
    return out;
  }
  function closest(el, selector) {
    var proto = W.Element && Element.prototype;
    var matches = proto && (proto.matches || proto.webkitMatchesSelector || proto.msMatchesSelector || proto.mozMatchesSelector);
    while (el && el.nodeType === 1) {
      if (matches && matches.call(el, selector)) return el;
      el = el.parentNode;
    }
    return null;
  }
  function meta(name) {
    var node = D.querySelector('meta[name="' + name + '"]');
    return node ? node.getAttribute("content") || "" : "";
  }
  var QUERY = (function () {
    var out = {};
    var search = String(W.location.search || "").replace(/^\?/, "");
    each(search.split("&"), function (part) {
      if (!part) return;
      var i = part.indexOf("=");
      var key = i < 0 ? part : part.slice(0, i);
      var val = i < 0 ? "" : part.slice(i + 1);
      try { out[decodeURIComponent(key)] = decodeURIComponent(val.replace(/\+/g, " ")); } catch (_) {}
    });
    return out;
  })();
  function isHttpUrl(url) { return /^https?:\/\//i.test(String(url || "")); }
  function absUrl(url) {
    try { return new URL(url, W.location.href).toString(); } catch (_) {
      var a = D.createElement("a");
      a.href = url;
      return a.href;
    }
  }
  function addQuery(url, key, value) {
    var hashIndex = url.indexOf("#");
    var hash = hashIndex >= 0 ? url.slice(hashIndex) : "";
    var base = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
    return base + (base.indexOf("?") >= 0 ? "&" : "?") + encodeURIComponent(key) + "=" + encodeURIComponent(value) + hash;
  }
  function detectFormat(url, format) {
    var f = String(format || "auto").toLowerCase();
    if (f === "dash" || f === "mpd") return "dash";
    if (f === "hls" || f === "m3u8") return "hls";
    return /\.mpd(?:$|[?#])/i.test(String(url || "").split("?")[0] + "") ? "dash" : "hls";
  }
  function storageGet(key) { try { return W.localStorage ? W.localStorage.getItem(key) : null; } catch (_) { return null; } }
  function storageSet(key, value) { try { if (W.localStorage) W.localStorage.setItem(key, value); } catch (_) {} }
  function safePlay(media) {
    var result;
    try { result = media.play(); } catch (error) { return Promise.reject(error); }
    return result && typeof result.then === "function" ? result : Promise.resolve();
  }
  function formatTime(seconds) {
    if (!isFinite(seconds) || seconds < 0) seconds = 0;
    var s = Math.floor(seconds);
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var r = s % 60;
    return h ? h + ":" + pad2(m) + ":" + pad2(r) : pad2(m) + ":" + pad2(r);
  }
  function log() {
    if (QUERY.debug !== "1" || !W.console || !console.log) return;
    try { console.log.apply(console, ["[MajedPlayer]"].concat([].slice.call(arguments))); } catch (_) {}
  }

  /* ================================================================ */
  /* Environment detection                                            */
  /* ================================================================ */
  var UA = String(navigator.userAgent || "");
  var ENV = (function () {
    var e = {};
    e.playstation = /PlayStation|PLAYSTATION/i.test(UA);
    e.xbox = /Xbox/i.test(UA);
    e.tizen = /Tizen/i.test(UA);
    e.webos = /Web0S|webOS|NetCast/i.test(UA);
    e.ios = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1);
    e.android = /Android/i.test(UA);
    e.tv = QUERY.tv === "1" || (QUERY.tv !== "0" && (e.playstation || e.xbox || e.tizen || e.webos ||
      /SMART-?TV|SmartTV|HbbTV|BRAVIA|AFT[A-Z0-9]|Android TV|GoogleTV|CrKey|VIDAA|Hisense|Roku|Philips|NETTV|Viera|AQUOSBrowser|TV Safari|Large Screen|Opera TV|OMI\/|DTV|\bTV\b/i.test(UA)));
    e.touch = !e.tv && (("ontouchstart" in W) || (navigator.maxTouchPoints || 0) > 0);
    e.mobile = !e.tv && (e.ios || e.android);
    e.secure = W.isSecureContext !== undefined ? !!W.isSecureContext : (W.location.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/.test(W.location.hostname));
    e.hasMSE = !!(W.MediaSource || W.ManagedMediaSource || W.WebKitMediaSource);
    /* أجهزة Apple: نستخدم HLS الأصلي مثل Twitch ليعمل AirPlay وانعكاس الشاشة بالصوت والصورة */
    e.apple = e.ios || (/Macintosh/.test(UA) && /Safari/.test(UA) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|Android/.test(UA));
    return e;
  })();

  /* ================================================================ */
  /* Icons (Material Symbols — Apache 2.0)                            */
  /* ================================================================ */
  var ICONS = {
    play: "M8 5.14v13.72c0 .79.87 1.27 1.54.84l10.78-6.86a1 1 0 0 0 0-1.69L9.54 4.3A1 1 0 0 0 8 5.14z",
    pause: "M7 19h2.5c.83 0 1.5-.67 1.5-1.5v-11C11 5.67 10.33 5 9.5 5H7c-.83 0-1.5.67-1.5 1.5v11c0 .83.67 1.5 1.5 1.5zm7.5-12.5v11c0 .83.67 1.5 1.5 1.5H17c.83 0 1.5-.67 1.5-1.5v-11C18.5 5.67 17.83 5 17 5h-2.5c-.83 0-1.5.67-1.5 1.5z",
    volumeUp: "M3 10v4c0 .55.45 1 1 1h3l3.29 3.29c.63.63 1.71.18 1.71-.71V6.41c0-.89-1.08-1.34-1.71-.71L7 9H4c-.55 0-1 .45-1 1zm13.5 2A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 4.45v.2c0 .38.25.71.6.85C17.18 6.53 19 9.06 19 12s-1.82 5.47-4.4 6.5c-.36.14-.6.47-.6.85v.2c0 .63.63 1.07 1.21.85C18.6 19.11 21 15.84 21 12s-2.4-7.11-5.79-8.4c-.58-.23-1.21.22-1.21.85z",
    volumeDown: "M18.5 12A4.5 4.5 0 0 0 16 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM5 10v4c0 .55.45 1 1 1h3l3.29 3.29c.63.63 1.71.18 1.71-.71V6.41c0-.89-1.08-1.34-1.71-.71L9 9H6c-.55 0-1 .45-1 1z",
    volumeOff: "M3.63 3.63a.996.996 0 0 0 0 1.41L7.29 8.7 7 9H4c-.55 0-1 .45-1 1v4c0 .55.45 1 1 1h3l3.29 3.29c.63.63 1.71.18 1.71-.71v-4.17l4.18 4.18c-.49.37-1.02.68-1.6.91-.36.15-.58.53-.58.92 0 .72.73 1.18 1.39.91.8-.33 1.55-.77 2.22-1.31l1.34 1.34a.996.996 0 1 0 1.41-1.41L5.05 3.63c-.39-.39-1.02-.39-1.42 0zM19 12c0 .82-.15 1.61-.41 2.34l1.53 1.53c.56-1.17.88-2.48.88-3.87 0-3.83-2.4-7.11-5.78-8.4-.59-.23-1.22.23-1.22.86v.19c0 .38.25.71.61.85C17.18 6.54 19 9.06 19 12zm-8.71-6.29l-.17.17L12 7.76V6.41c0-.89-1.08-1.33-1.71-.7zM16.5 12A4.5 4.5 0 0 0 14 7.97v1.79l2.48 2.48c.01-.08.02-.16.02-.24z",
    fullscreen: "M6 14c-.55 0-1 .45-1 1v3c0 .55.45 1 1 1h3c.55 0 1-.45 1-1s-.45-1-1-1H7v-2c0-.55-.45-1-1-1zm0-4c.55 0 1-.45 1-1V7h2c.55 0 1-.45 1-1s-.45-1-1-1H6c-.55 0-1 .45-1 1v3c0 .55.45 1 1 1zm11 7h-2c-.55 0-1 .45-1 1s.45 1 1 1h3c.55 0 1-.45 1-1v-3c0-.55-.45-1-1-1s-1 .45-1 1v2zM14 6c0 .55.45 1 1 1h2v2c0 .55.45 1 1 1s1-.45 1-1V6c0-.55-.45-1-1-1h-3c-.55 0-1 .45-1 1z",
    fullscreenExit: "M6 16h2v2c0 .55.45 1 1 1s1-.45 1-1v-3c0-.55-.45-1-1-1H6c-.55 0-1 .45-1 1s.45 1 1 1zm2-8H6c-.55 0-1 .45-1 1s.45 1 1 1h3c.55 0 1-.45 1-1V6c0-.55-.45-1-1-1s-1 .45-1 1v2zm7 11c.55 0 1-.45 1-1v-2h2c.55 0 1-.45 1-1s-.45-1-1-1h-3c-.55 0-1 .45-1 1v3c0 .55.45 1 1 1zm1-11V6c0-.55-.45-1-1-1s-1 .45-1 1v3c0 .55.45 1 1 1h3c.55 0 1-.45 1-1s-.45-1-1-1h-2z",
    settings: "M19.5 12c0-.23-.01-.45-.03-.68l1.86-1.41c.4-.3.51-.86.26-1.3l-1.87-3.23a.987.987 0 0 0-1.25-.42l-2.15.91c-.37-.26-.76-.49-1.17-.68l-.29-2.31c-.06-.5-.49-.88-.99-.88h-3.73c-.51 0-.94.38-1 .88l-.29 2.31c-.41.19-.8.42-1.17.68l-2.15-.91c-.46-.2-1-.02-1.25.42L2.41 8.62c-.25.44-.14.99.26 1.3l1.86 1.41a7.343 7.343 0 0 0 0 1.35l-1.86 1.41c-.4.3-.51.86-.26 1.3l1.87 3.23c.25.44.79.62 1.25.42l2.15-.91c.37.26.76.49 1.17.68l.29 2.31c.06.5.49.88.99.88h3.73c.5 0 .93-.38.99-.88l.29-2.31c.41-.19.8-.42 1.17-.68l2.15.91c.46.2 1 .02 1.25-.42l1.87-3.23c.25-.44.14-.99-.26-1.3l-1.86-1.41c.03-.23.04-.45.04-.68zm-7.46 3.5c-1.93 0-3.5-1.57-3.5-3.5s1.57-3.5 3.5-3.5 3.5 1.57 3.5 3.5-1.57 3.5-3.5 3.5z",
    cc: "M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm-8 6.5c0 .28-.22.5-.5.5h-.5c-.28 0-.5-.22-.5-.5h-2v3h2c0-.28.22-.5.5-.5h.5c.28 0 .5.22.5.5v.5c0 .55-.45 1-1 1H7c-.55 0-1-.45-1-1v-4c0-.55.45-1 1-1h3c.55 0 1 .45 1 1v.5zm7 0c0 .28-.22.5-.5.5H17c-.28 0-.5-.22-.5-.5h-2v3h2c0-.28.22-.5.5-.5h.5c.28 0 .5.22.5.5v.5c0 .55-.45 1-1 1h-3c-.55 0-1-.45-1-1v-4c0-.55.45-1 1-1h3c.55 0 1 .45 1 1v.5z",
    pip: "M18 11h-6c-.55 0-1 .45-1 1v4c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-4c0-.55-.45-1-1-1zm5 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-3 .02H4c-.55 0-1-.45-1-1V5.97c0-.55.45-1 1-1h16c.55 0 1 .45 1 1v12.05c0 .55-.45 1-1 1z",
    cast: "M1 18v2c0 .55.45 1 1 1h2c0-1.66-1.34-3-3-3zm0-2.94c-.01.51.32.93.82 1.02 2.08.36 3.74 2 4.1 4.08.09.48.5.84.99.84.61 0 1.09-.54 1-1.14a6.998 6.998 0 0 0-5.79-5.78c-.59-.09-1.12.38-1.12.98zm0-4.03c-.01.52.34.96.85 1.01 4.26.43 7.68 3.82 8.1 8.08.05.5.48.88.99.88.59 0 1.06-.51 1-1.1-.52-5.21-4.66-9.34-9.87-9.85-.57-.05-1.05.4-1.07.98zM21 3H3c-1.1 0-2 .9-2 2v3h2V5h18v14h-7v2h7c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z",
    airplay: "M8.41 22h7.17c.89 0 1.34-1.08.71-1.71L12.7 16.7a.996.996 0 0 0-1.41 0L7.7 20.29c-.62.63-.18 1.71.71 1.71zM21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h3c.55 0 1-.45 1-1s-.45-1-1-1H4c-.55 0-1-.45-1-1V6c0-.55.45-1 1-1h16c.55 0 1 .45 1 1v10c0 .55-.45 1-1 1h-2c-.55 0-1 .45-1 1s.45 1 1 1h3c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z",
    replay: "M12 5V2.21c0-.45-.54-.67-.85-.35l-3.8 3.79c-.2.2-.2.51 0 .71l3.79 3.79c.32.31.86.09.86-.36V7c3.73 0 6.68 3.42 5.86 7.29-.47 2.27-2.31 4.1-4.57 4.57-3.57.75-6.75-1.7-7.23-5.01a.998.998 0 0 0-.98-.85c-.6 0-1.08.53-1 1.13.62 4.39 4.8 7.64 9.53 6.72 3.12-.61 5.63-3.12 6.24-6.24C20.84 9.48 16.94 5 12 5z",
    forward: "M18.92 13c-.5 0-.91.37-.98.86-.48 3.37-3.77 5.84-7.42 4.96-2.25-.54-3.91-2.27-4.39-4.53C5.32 10.42 8.27 7 12 7v2.79c0 .45.54.67.85.35l3.79-3.79c.2-.2.2-.51 0-.71l-3.79-3.79a.5.5 0 0 0-.85.36V5c-4.94 0-8.84 4.48-7.84 9.6.6 3.11 2.9 5.5 5.99 6.19 4.83 1.08 9.15-2.2 9.77-6.67.09-.59-.4-1.12-1-1.12z",
    replay10: "M11.99 5V2.21c0-.45-.54-.67-.85-.35l-3.8 3.79c-.2.2-.2.51 0 .71l3.79 3.79c.32.31.86.09.86-.36V7c3.73 0 6.68 3.42 5.86 7.29-.47 2.26-2.14 3.99-4.39 4.53-3.64.88-6.93-1.6-7.42-4.96a.998.998 0 0 0-.98-.86c-.6 0-1.08.53-1 1.13.62 4.39 4.8 7.64 9.55 6.72 3.13-.61 5.65-3.13 6.26-6.26.99-5.13-2.91-9.59-7.88-9.59zm-1.1 11h-.85v-3.26l-1.01.31v-.69l1.77-.63h.09V16zm4.28-1.76c0 .32-.03.6-.1.82s-.17.42-.29.57-.28.26-.45.33-.37.1-.59.1-.41-.03-.59-.1-.33-.18-.46-.33-.23-.34-.3-.57-.11-.5-.11-.82v-.74c0-.32.03-.6.1-.82s.17-.42.29-.57.28-.26.45-.33.37-.1.59-.1.41.03.59.1.33.18.46.33.23.34.3.57.11.5.11.82v.74zm-.85-.86c0-.19-.01-.35-.04-.48s-.07-.23-.12-.31-.11-.14-.19-.17-.16-.05-.25-.05-.18.02-.25.05-.14.09-.19.17-.09.18-.12.31-.04.29-.04.48v.97c0 .19.01.35.04.48s.07.24.12.32.11.14.19.17.16.05.25.05.18-.02.25-.05.14-.09.19-.17.09-.19.11-.32.04-.29.04-.48v-.97z",
    forward10: "M18.92 13c-.5 0-.91.37-.98.86-.48 3.37-3.77 5.84-7.42 4.96-2.25-.54-3.91-2.27-4.39-4.53C5.32 10.42 8.27 7 12 7v2.79c0 .45.54.67.85.35l3.79-3.79c.2-.2.2-.51 0-.71l-3.79-3.79a.5.5 0 0 0-.85.36V5c-4.94 0-8.84 4.48-7.84 9.6.6 3.11 2.9 5.5 5.99 6.19 4.83 1.08 9.15-2.2 9.77-6.67.09-.59-.4-1.12-1-1.12zm-8.02 3h-.85v-3.26l-1.01.31v-.69l1.77-.63h.09V16zm4.28-1.76c0 .32-.03.6-.1.82s-.17.42-.29.57-.28.26-.45.33-.37.1-.59.1-.41-.03-.59-.1-.33-.18-.46-.33-.23-.34-.3-.57-.11-.5-.11-.82v-.74c0-.32.03-.6.1-.82s.17-.42.29-.57.28-.26.45-.33.37-.1.59-.1.41.03.59.1.33.18.46.33.23.34.3.57.11.5.11.82v.74zm-.85-.86c0-.19-.01-.35-.04-.48s-.07-.23-.12-.31-.11-.14-.19-.17-.16-.05-.25-.05-.18.02-.25.05-.14.09-.19.17-.09.18-.12.31-.04.29-.04.48v.97c0 .19.01.35.04.48s.07.24.12.32.11.14.19.17.16.05.25.05.18-.02.25-.05.14-.09.19-.17.09-.19.11-.32.04-.29.04-.48v-.97z",
    check: "M9 16.17 5.53 12.7a.996.996 0 1 0-1.41 1.41l4.18 4.18c.39.39 1.02.39 1.41 0L20.29 7.71a.996.996 0 1 0-1.41-1.41L9 16.17z",
    chevron: "M9.29 6.71a.996.996 0 0 0 0 1.41L13.17 12l-3.88 3.88a.996.996 0 1 0 1.41 1.41l4.59-4.59a.996.996 0 0 0 0-1.41L10.7 6.7c-.38-.38-1.02-.38-1.41.01z",
    arrowBack: "M19 11H7.83l4.88-4.88c.39-.39.39-1.03 0-1.42a.996.996 0 0 0-1.41 0l-6.59 6.59a.996.996 0 0 0 0 1.41l6.59 6.59a.996.996 0 1 0 1.41-1.41L7.83 13H19c.55 0 1-.45 1-1s-.45-1-1-1z",
    close: "M18.3 5.71a.996.996 0 0 0-1.41 0L12 10.59 7.11 5.7A.996.996 0 1 0 5.7 7.11L10.59 12 5.7 16.89a.996.996 0 1 0 1.41 1.41L12 13.41l4.89 4.89a.996.996 0 1 0 1.41-1.41L13.41 12l4.89-4.89c.38-.38.38-1.02 0-1.4z",
    info: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 15c-.55 0-1-.45-1-1v-4c0-.55.45-1 1-1s1 .45 1 1v4c0 .55-.45 1-1 1zm1-8h-2V7h2v2z",
    hd: "M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-8.5 12c-.41 0-.75-.34-.75-.75v-1.75h-2v1.75c0 .41-.34.75-.75.75S6.25 14.66 6.25 14.25v-4.5c0-.41.34-.75.75-.75s.75.34.75.75V11.5h2V9.75c0-.41.34-.75.75-.75s.75.34.75.75v4.5c0 .41-.34.75-.75.75zM13 14V10c0-.55.45-1 1-1h3c.55 0 1 .45 1 1v4c0 .55-.45 1-1 1h-3c-.55 0-1-.45-1-1zm1.5-.5h2v-3h-2v3z",
    audio: "M12 3v9.28a4.39 4.39 0 0 0-1.5-.28C8.01 12 6 14.01 6 16.5S8.01 21 10.5 21c2.31 0 4.2-1.75 4.45-4H15V6h3c.55 0 1-.45 1-1V4c0-.55-.45-1-1-1h-6z",
    aspect: "M18 12c-.55 0-1 .45-1 1v2h-2c-.55 0-1 .45-1 1s.45 1 1 1h3c.55 0 1-.45 1-1v-3c0-.55-.45-1-1-1zM7 9h2c.55 0 1-.45 1-1s-.45-1-1-1H6c-.55 0-1 .45-1 1v3c0 .55.45 1 1 1s1-.45 1-1V9zm14-6H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-1 16.01H4c-.55 0-1-.45-1-1V5.99c0-.55.45-1 1-1h16c.55 0 1 .45 1 1v12.02c0 .55-.45 1-1 1z",
    speed: "M20.38 8.57l-1.23 1.85a8 8 0 0 1-.22 7.58H5.07A8 8 0 0 1 15.58 6.85l1.85-1.23A10 10 0 0 0 3.35 19a2 2 0 0 0 1.72 1h13.85a2 2 0 0 0 1.74-1 10 10 0 0 0-.27-10.44zm-9.79 6.84a2 2 0 0 0 2.83 0l5.66-8.49-8.49 5.66a2 2 0 0 0 0 2.83z",
    refresh: "M17.65 6.35a7.95 7.95 0 0 0-6.48-2.31c-3.67.37-6.69 3.35-7.1 7.02C3.52 15.91 7.27 20 12 20a7.98 7.98 0 0 0 7.21-4.56c.32-.67-.16-1.44-.9-1.44-.37 0-.72.2-.88.53a5.994 5.994 0 0 1-6.8 3.31c-2.22-.49-4.01-2.3-4.48-4.52A6.002 6.002 0 0 1 12 6c1.66 0 3.14.69 4.22 1.78l-1.51 1.51c-.63.63-.19 1.71.7 1.71H19c.55 0 1-.45 1-1V6.41c0-.89-1.08-1.34-1.71-.71l-.64.65z",
    error: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 11c-.55 0-1-.45-1-1V8c0-.55.45-1 1-1s1 .45 1 1v4c0 .55-.45 1-1 1zm1 4h-2v-2h2v2z",
    wifiOff: "M21.33 9.7c.51-.43.54-1.2.06-1.66-3.3-3.16-8.08-4.27-12.42-2.97l2.08 2.08c2.85-.15 5.75.85 7.98 2.99.62.6 1.62.64 2.3-.44zM19.1 12.04l-2.6-2.6c.45.21.89.47 1.31.78.52.38.73 1.02 1.29 1.82zM3.51 2.81a.996.996 0 0 0-1.41 0c-.39.39-.39 1.02 0 1.41l1.59 1.59c-.93.57-1.79 1.24-2.59 2.01-.48.47-.45 1.24.06 1.67.45.38 1.11.35 1.54-.06.77-.75 1.62-1.38 2.53-1.9l2.25 2.25c-1.15.42-2.24 1.05-3.19 1.88-.48.43-.5 1.17-.04 1.63.42.42 1.08.44 1.53.05 1.04-.9 2.31-1.47 3.65-1.69l2.42 2.42c-1.47-.06-2.97.43-4.1 1.47-.45.42-.46 1.13-.03 1.56l4.05 4.05c.39.39 1.02.39 1.41 0l1.82-1.82 3.67 3.67a.996.996 0 1 0 1.41-1.41L3.51 2.81z",
    live: "M12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM7.76 7.76a6 6 0 0 0 0 8.48l1.42-1.42a4 4 0 0 1 0-5.64L7.76 7.76zm8.48 0-1.42 1.42a4 4 0 0 1 0 5.64l1.42 1.42a6 6 0 0 0 0-8.48zM4.93 4.93a10 10 0 0 0 0 14.14l1.41-1.41a8 8 0 0 1 0-11.32L4.93 4.93zm14.14 0-1.41 1.41a8 8 0 0 1 0 11.32l1.41 1.41a10 10 0 0 0 0-14.14z",
    lock: "M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zM9 8V6c0-1.66 1.34-3 3-3s3 1.34 3 3v2H9z",
    openNew: "M18 19H6c-.55 0-1-.45-1-1V6c0-.55.45-1 1-1h5c.55 0 1-.45 1-1s-.45-1-1-1H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2v-6c0-.55-.45-1-1-1s-1 .45-1 1v5c0 .55-.45 1-1 1zM14 4c0 .55.45 1 1 1h2.59l-9.13 9.13a.996.996 0 1 0 1.41 1.41L19 6.41V9c0 .55.45 1 1 1s1-.45 1-1V4c0-.55-.45-1-1-1h-5c-.55 0-1 .45-1 1z",
    tv: "M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h5v1c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-1h5c1.1 0 1.99-.9 1.99-2L23 5a2 2 0 0 0-2-2zm-1 14H4c-.55 0-1-.45-1-1V6c0-.55.45-1 1-1h16c.55 0 1 .45 1 1v10c0 .55-.45 1-1 1z",
    phone: "M16 1H8C6.34 1 5 2.34 5 4v16c0 1.66 1.34 3 3 3h8c1.66 0 3-1.34 3-3V4c0-1.66-1.34-3-3-3zm-2 20h-4v-1h4v1zm3.25-3H6.75V4h10.5v14z",
    skipLive: "M7.58 16.89l5.77-4.07c.56-.4.56-1.24 0-1.63L7.58 7.11C6.91 6.65 6 7.12 6 7.93v8.14c0 .81.91 1.28 1.58.82zM16 7v10c0 .55.45 1 1 1s1-.45 1-1V7c0-.55-.45-1-1-1s-1 .45-1 1z"
  };
  function iconSvg(name) {
    var path = ICONS[name];
    return path ? '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + path + '"></path></svg>' : "";
  }
  function setIcon(el, name) {
    if (!el) return;
    if (el.getAttribute("data-icon-current") === name) return;
    el.setAttribute("data-icon-current", name);
    el.innerHTML = iconSvg(name);
  }
  function icon(name, extraClass) {
    return '<i class="mp-ico' + (extraClass ? " " + extraClass : "") + '">' + iconSvg(name) + "</i>";
  }
  function hydrateIcons(root) {
    each((root || D).querySelectorAll("[data-icon]"), function (el) { setIcon(el, el.getAttribute("data-icon")); });
  }

  /* ================================================================ */
  /* Pure-JS crypto fallback (SHA-256 + AES-256-GCM decrypt)          */
  /* يستخدم عندما لا يتوفر crypto.subtle (اتصال HTTP أو متصفح قديم)   */
  /* ================================================================ */
  var SHA_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  function ror(x, n) { return (x >>> n) | (x << (32 - n)); }
  function sha256(bytes) {
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var len = bytes.length;
    var total = ((len + 9 + 63) >> 6) << 6;
    var m = new Uint8Array(total);
    m.set(bytes);
    m[len] = 0x80;
    var bitsHi = Math.floor(len / 0x20000000);
    var bitsLo = (len << 3) >>> 0;
    m[total - 8] = (bitsHi >>> 24) & 255; m[total - 7] = (bitsHi >>> 16) & 255; m[total - 6] = (bitsHi >>> 8) & 255; m[total - 5] = bitsHi & 255;
    m[total - 4] = (bitsLo >>> 24) & 255; m[total - 3] = (bitsLo >>> 16) & 255; m[total - 2] = (bitsLo >>> 8) & 255; m[total - 1] = bitsLo & 255;
    var w = new Array(64);
    for (var off = 0; off < total; off += 64) {
      var i;
      for (i = 0; i < 16; i += 1) {
        var j = off + i * 4;
        w[i] = (m[j] << 24) | (m[j + 1] << 16) | (m[j + 2] << 8) | m[j + 3];
      }
      for (i = 16; i < 64; i += 1) {
        var x = w[i - 15], y = w[i - 2];
        var s0 = ror(x, 7) ^ ror(x, 18) ^ (x >>> 3);
        var s1 = ror(y, 17) ^ ror(y, 19) ^ (y >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i += 1) {
        var S1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25);
        var ch = (e & f) ^ (~e & g);
        var t1 = (h + S1 + ch + SHA_K[i] + w[i]) | 0;
        var S0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22);
        var mj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + mj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    var out = new Uint8Array(32);
    for (var k = 0; k < 8; k += 1) {
      out[k * 4] = (H[k] >>> 24) & 255; out[k * 4 + 1] = (H[k] >>> 16) & 255; out[k * 4 + 2] = (H[k] >>> 8) & 255; out[k * 4 + 3] = H[k] & 255;
    }
    return out;
  }

  var AES_SBOX = (function () {
    var sbox = new Uint8Array(256);
    var p = 1, q = 1;
    function rotl8(x, s) { return ((x << s) | (x >>> (8 - s))) & 255; }
    do {
      p = (p ^ ((p << 1) & 255) ^ (p & 0x80 ? 0x1b : 0)) & 255;
      q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255;
      if (q & 0x80) q ^= 0x09;
      sbox[p] = (q ^ rotl8(q, 1) ^ rotl8(q, 2) ^ rotl8(q, 3) ^ rotl8(q, 4) ^ 0x63) & 255;
    } while (p !== 1);
    sbox[0] = 0x63;
    return sbox;
  })();
  function xtime(b) { return ((b << 1) ^ (b & 0x80 ? 0x1b : 0)) & 255; }
  function aesExpandKey(key) {
    var nk = key.length / 4, nr = nk + 6, words = 4 * (nr + 1);
    var w = new Uint8Array(words * 4);
    w.set(key);
    var rcon = 1;
    for (var i = nk; i < words; i += 1) {
      var t0 = w[(i - 1) * 4], t1 = w[(i - 1) * 4 + 1], t2 = w[(i - 1) * 4 + 2], t3 = w[(i - 1) * 4 + 3];
      if (i % nk === 0) {
        var tmp = t0;
        t0 = AES_SBOX[t1] ^ rcon; t1 = AES_SBOX[t2]; t2 = AES_SBOX[t3]; t3 = AES_SBOX[tmp];
        rcon = xtime(rcon);
      } else if (nk > 6 && i % nk === 4) {
        t0 = AES_SBOX[t0]; t1 = AES_SBOX[t1]; t2 = AES_SBOX[t2]; t3 = AES_SBOX[t3];
      }
      w[i * 4] = w[(i - nk) * 4] ^ t0; w[i * 4 + 1] = w[(i - nk) * 4 + 1] ^ t1;
      w[i * 4 + 2] = w[(i - nk) * 4 + 2] ^ t2; w[i * 4 + 3] = w[(i - nk) * 4 + 3] ^ t3;
    }
    return { w: w, nr: nr };
  }
  function aesEncryptBlock(ks, input) {
    var s = new Uint8Array(input), w = ks.w, nr = ks.nr, i, r, c;
    for (i = 0; i < 16; i += 1) s[i] ^= w[i];
    for (r = 1; r <= nr; r += 1) {
      for (i = 0; i < 16; i += 1) s[i] = AES_SBOX[s[i]];
      var t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
      t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
      t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
      if (r !== nr) {
        for (c = 0; c < 4; c += 1) {
          var o = c * 4, a0 = s[o], a1 = s[o + 1], a2 = s[o + 2], a3 = s[o + 3], all = a0 ^ a1 ^ a2 ^ a3;
          s[o] ^= all ^ xtime(a0 ^ a1); s[o + 1] ^= all ^ xtime(a1 ^ a2);
          s[o + 2] ^= all ^ xtime(a2 ^ a3); s[o + 3] ^= all ^ xtime(a3 ^ a0);
        }
      }
      for (i = 0; i < 16; i += 1) s[i] ^= w[r * 16 + i];
    }
    return s;
  }
  function gcmDecryptNoAuth(keyBytes, iv, cipher) {
    var ks = aesExpandKey(keyBytes);
    var counter = new Uint8Array(16);
    counter.set(iv.subarray(0, 12));
    var ctr = 2;
    var out = new Uint8Array(cipher.length);
    for (var off = 0; off < cipher.length; off += 16) {
      counter[12] = (ctr >>> 24) & 255; counter[13] = (ctr >>> 16) & 255; counter[14] = (ctr >>> 8) & 255; counter[15] = ctr & 255;
      var stream = aesEncryptBlock(ks, counter);
      for (var i = 0; i < 16 && off + i < cipher.length; i += 1) out[off + i] = cipher[off + i] ^ stream[i];
      ctr = (ctr + 1) >>> 0;
    }
    return out;
  }
  function asciiBytes(text) {
    var out = new Uint8Array(text.length);
    for (var i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i) & 255;
    return out;
  }
  function utf8Encode(text) {
    if (W.TextEncoder) return new TextEncoder().encode(text);
    return asciiBytes(unescape(encodeURIComponent(text)));
  }
  function utf8Decode(bytes) {
    if (W.TextDecoder) {
      try { return new TextDecoder("utf-8").decode(bytes); } catch (_) {}
    }
    var bin = "";
    for (var i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, Array.prototype.slice.call(bytes.subarray(i, i + 8192)));
    return decodeURIComponent(escape(bin));
  }
  function b64urlBytes(value) {
    var s = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = W.atob(s);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }

  var AAD_LABEL = "majed-player-stream-v1";
  function decryptEnvelope(env, token) {
    if (!env || env.v !== 1 || env.alg !== "A256GCM" || !env.iv || !env.tag || !env.data) {
      return Promise.reject(makeError("bad_envelope", "استجابة القناة المشفرة غير صالحة"));
    }
    var iv = b64urlBytes(env.iv);
    var data = b64urlBytes(env.data);
    var tag = b64urlBytes(env.tag);
    function jsPath() {
      var key = sha256(utf8Encode(AAD_LABEL + "|" + token));
      return JSON.parse(utf8Decode(gcmDecryptNoAuth(key, iv, data)));
    }
    var subtle = W.crypto && (W.crypto.subtle || W.crypto.webkitSubtle);
    if (!subtle || !ENV.secure) {
      try { return Promise.resolve(jsPath()); } catch (e) { return Promise.reject(makeError("decrypt_failed", "تعذر فك حماية بيانات البث")); }
    }
    return Promise.resolve().then(function () {
      return subtle.digest("SHA-256", utf8Encode(AAD_LABEL + "|" + token));
    }).then(function (digest) {
      return subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["decrypt"]);
    }).then(function (key) {
      var joined = new Uint8Array(data.length + tag.length);
      joined.set(data);
      joined.set(tag, data.length);
      return subtle.decrypt({ name: "AES-GCM", iv: iv, additionalData: utf8Encode(AAD_LABEL), tagLength: 128 }, key, joined);
    }).then(function (plain) {
      return JSON.parse(utf8Decode(new Uint8Array(plain)));
    })["catch"](function () {
      return jsPath();
    });
  }

  /* ================================================================ */
  /* Networking                                                       */
  /* ================================================================ */
  function makeError(code, message, extra) {
    var e = new Error(message || code);
    e.code = code;
    if (extra) assign(e, extra);
    return e;
  }
  function getJson(url, headers, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        try { xhr.abort(); } catch (_) {}
        reject(makeError("timeout", "انتهت مهلة الاتصال بالخادم", { status: 0 }));
      }, timeoutMs || 15000);
      xhr.open("GET", url, true);
      try { xhr.setRequestHeader("Accept", "application/json"); } catch (_) {}
      for (var name in headers || {}) {
        if (Object.prototype.hasOwnProperty.call(headers, name)) {
          try { xhr.setRequestHeader(name, headers[name]); } catch (_) {}
        }
      }
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4 || done) return;
        done = true;
        clearTimeout(timer);
        var body = null;
        try { body = JSON.parse(xhr.responseText); } catch (_) {}
        if (xhr.status >= 200 && xhr.status < 300 && body) resolve(body);
        else reject(makeError(body && body.error || ("http_" + xhr.status), body && body.message || "", { status: xhr.status, body: body }));
      };
      try { xhr.send(); } catch (error) {
        done = true;
        clearTimeout(timer);
        reject(makeError("network", "", { status: 0 }));
      }
    });
  }

  /* ================================================================ */
  /* DOM references                                                   */
  /* ================================================================ */
  var ui = {
    root: $("player"),
    video: $("video"),
    poster: $("poster"),
    spinner: $("spinner"),
    spinnerText: $("spinnerText"),
    bigPlay: $("bigPlay"),
    unmute: $("unmuteButton"),
    banner: $("reconnectBanner"),
    bannerText: $("reconnectText"),
    dialog: $("errorDialog"),
    dialogIcon: $("errorIcon"),
    dialogTitle: $("errorTitle"),
    dialogMessage: $("errorMessage"),
    dialogMeta: $("errorMeta"),
    dialogCode: $("errorCode"),
    dialogDetails: $("errorDetailsButton"),
    retry: $("retryButton"),
    controls: $("controls"),
    progress: $("progressWrap"),
    progressBuffer: $("progressBuffer"),
    progressPlayed: $("progressPlayed"),
    progressThumb: $("progressThumb"),
    progressTip: $("progressTip"),
    seek: $("seekBar"),
    play: $("playButton"),
    back: $("backButton"),
    forward: $("forwardButton"),
    volumeWrap: $("volumeWrap"),
    mute: $("muteButton"),
    volume: $("volumeSlider"),
    volumeLevel: $("volumeLevel"),
    live: $("liveButton"),
    time: $("timeLabel"),
    captions: $("captionsButton"),
    pip: $("pipButton"),
    airplay: $("airplayButton"),
    cast: $("castButton"),
    settings: $("settingsButton"),
    badge: $("qualityBadge"),
    fullscreen: $("fullscreenButton"),
    sheet: $("sheet"),
    sheetBack: $("sheetBack"),
    sheetClose: $("sheetClose"),
    sheetTitle: $("sheetTitle"),
    sheetBody: $("sheetBody"),
    snackbar: $("snackbar"),
    offline: $("offlineChip"),
    channelTitle: $("channelTitle"),
    channelSubtitle: $("channelSubtitle"),
    rippleBack: $("rippleBack"),
    rippleFwd: $("rippleFwd")
  };
  if (!ui.root || !ui.video) return;
  var video = ui.video;

  /* ================================================================ */
  /* State                                                            */
  /* ================================================================ */
  var CHANNEL = String(QUERY.channel || QUERY.id || meta("majed-player-channel") || "").toLowerCase().replace(/[^a-z0-9_-]/g, "");
  var S = {
    token: meta("majed-player-authorization"),
    enginePref: String(QUERY.player || meta("majed-player-engine") || "auto").toLowerCase(),
    formatHint: meta("majed-player-format"),
    channelName: meta("majed-player-channel-name"),
    source: null,
    player: null,
    api: null,
    engine: "",
    order: [],
    engineIndex: 0,
    loadId: 0,
    attempts: 0,
    engineFailures: 0,
    loaded: false,
    everPlayed: false,
    userPaused: false,
    suppressPause: false,
    autoplayBlocked: false,
    autoMuted: false,
    live: false,
    resumeAt: NaN,
    latencyTarget: 0,
    lastTime: -1,
    lastProgressAt: 0,
    stallStage: 0,
    recoverTimer: null,
    recoverAt: 0,
    stableTimer: null,
    statsTimer: null,
    watchdogTimer: null,
    countdownTimer: null,
    hideTimer: null,
    snackTimer: null,
    lastError: null,
    waitingOnline: false,
    sheetPage: "",
    menuReturnFocus: null,
    softRetryAt: 0,
    destroyed: false,
    wakeLock: null,
    fit: "contain",
    lastTap: 0,
    tapTimer: null,
    tokenRefreshedAt: 0
  };
  var FITS = ["contain", "cover", "fill"];
  var FIT_LABELS = { contain: "الحجم الأصلي", cover: "ملء الشاشة (قص)", fill: "تمدد كامل" };
  var BACKOFF = [1500, 3000, 5000, 8000, 12000, 20000, 30000];

  /* ================================================================ */
  /* Branding                                                         */
  /* ================================================================ */
  function hexToRgb(hex) {
    var h = String(hex || "").replace("#", "").trim();
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    if (!/^[0-9a-f]{6}$/i.test(h)) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function applyBrand() {
    var brand = CFG.brand || {};
    var event = CFG.event || {};
    var mark = brand.mark || "MS";
    setText("posterMark", mark);
    $("brandMark").textContent = mark;
    setText("posterTitle", event.posterTitle || brand.name || "البث المباشر");
    setText("posterSubtitle", event.posterSubtitle || "");
    // العنوان العلوي يعرض اسم الموقع فقط (بدون اسم القناة الداخلي)
    ui.channelTitle.textContent = brand.name || "ماجد سبورت";
    ui.channelSubtitle.textContent = "";
    if (brand.showWatermark) {
      show($("watermark"), true);
      $("watermarkMark").textContent = mark;
      $("watermarkTitle").textContent = brand.watermark || brand.name || "MAJED SPORT";
      $("watermarkSub").textContent = brand.watermarkSubtitle || "";
      $("watermark").style.opacity = String(clamp(num(brand.watermarkOpacity, 0.78), 0.3, 0.95));
    }
    D.title = (brand.name || "ماجد سبورت") + " | " + (S.channelName || event.title || "البث المباشر");
  }

  /* ================================================================ */
  /* UI state helpers                                                 */
  /* ================================================================ */
  function setLoading(on, title, subtitle) {
    setClass(ui.root, "is-loading", !!on);
    if (on) {
      var strong = ui.spinnerText.querySelector("strong");
      var small = ui.spinnerText.querySelector("small");
      strong.textContent = title || "جاري تشغيل البث";
      small.textContent = subtitle || "";
      show(ui.bigPlay, false);
      setClass(ui.root, "show-fab", false);
      setPosterStatus(title || "جاري تشغيل البث");
    }
  }
  function setText(id, text) { var el = $(id); if (el) el.textContent = text; }
  function setPosterStatus(text) {
    var el = $("posterStatus");
    if (el) el.textContent = text;
  }
  function setBuffering(on) {
    setClass(ui.root, "is-buffering", !!on && !video.paused);
  }
  function showBanner(text) {
    ui.bannerText.textContent = text;
    show(ui.banner, true);
  }
  function hideBanner() { show(ui.banner, false); }
  function snackbar(text, ms) {
    clearTimeout(S.snackTimer);
    ui.snackbar.textContent = text;
    setClass(ui.snackbar, "is-visible", true);
    S.snackTimer = setTimeout(function () { setClass(ui.snackbar, "is-visible", false); }, ms || 2600);
  }

  /* رسالة تظهر مرة واحدة عند أول تشغيل للبث ولمدة 10 ثوانٍ. تُغيَّر من config.js: startNotice (نص فارغ = بدون رسالة). */
  function startNotice() {
    var el = D.getElementById("startNotice");
    var text = typeof CFG.startNotice === "string" ? CFG.startNotice : "لا تجعل المباريات تلهيك عن أداء الصلوات في وقتها";
    if (!el || !text) return;
    el.textContent = text;
    setClass(el, "is-visible", true);
    setTimeout(function () { setClass(el, "is-visible", false); }, 10000);
  }

  function showDialog(opts) {
    clearInterval(S.countdownTimer);
    ui.dialogTitle.textContent = opts.title || "تعذر تشغيل البث";
    ui.dialogMessage.textContent = opts.message || "";
    setIcon(ui.dialogIcon, opts.icon || "error");
    setClass(ui.dialogIcon, "is-info", opts.icon === "info" || opts.icon === "live");
    ui.dialogCode.textContent = opts.code || "";
    show(ui.dialogCode, false);
    show(ui.dialogDetails, !!opts.code);
    show(ui.retry, opts.retry !== false);
    ui.dialogMeta.textContent = "";
    show(ui.dialog, true);
    setClass(ui.root, "has-dialog", true);
    setLoading(false);
    setBuffering(false);
    hideBanner();
    show(ui.bigPlay, false);
    closeSheet();
    if (opts.retryAt) {
      var tick = function () {
        var left = Math.max(0, Math.ceil((opts.retryAt - now()) / 1000));
        ui.dialogMeta.textContent = S.waitingOnline ? "سنعاود التشغيل تلقائيًا عند عودة الاتصال" : (left > 0 ? "إعادة المحاولة تلقائيًا خلال " + left + " ث" : "جاري إعادة المحاولة…");
      };
      tick();
      S.countdownTimer = setInterval(tick, 1000);
    }
    if (isKeyboardMode() && opts.retry !== false) setTimeout(function () { try { ui.retry.focus(); } catch (_) {} }, 30);
  }
  function hideDialog() {
    clearInterval(S.countdownTimer);
    show(ui.dialog, false);
    setClass(ui.root, "has-dialog", false);
  }
  function dialogVisible() { return !hasClass(ui.dialog, "is-hidden"); }

  /* ================================================================ */
  /* Engine loading                                                   */
  /* ================================================================ */
  var ASSET_BASE = (function () {
    var script = D.currentScript;
    if (!script) {
      var scripts = D.getElementsByTagName("script");
      for (var i = scripts.length - 1; i >= 0; i -= 1) {
        if (/\/player(?:\.min)?\.js(?:\?|$)/.test(scripts[i].src)) { script = scripts[i]; break; }
      }
    }
    var src = script && script.src ? script.src : absUrl("assets/player.js");
    return src.replace(/[^\/]*$/, "");
  })();
  var ENGINE_FILES = {
    /* يجب أن يطابق PLAYER_ASSET_VERSION في index.php حتى يُستخدم التحميل المسبق ولا يُحمَّل الملف مرتين */
    shaka: ["shaka-player.compiled.js?v=5.2.4", "hls-stability-guard.js?v=20261111.4"],
    hls: ["hls.min.js?v=1.7.3", "hls-shaka-adapter.js?v=20261111.4"]
  };
  var scriptCache = {};
  var enginePromises = {};
  function loadScript(src) {
    if (scriptCache[src]) return scriptCache[src];
    scriptCache[src] = new Promise(function (resolve, reject) {
      var el = D.createElement("script");
      el.src = src;
      el.async = false;
      el.onload = function () { resolve(); };
      el.onerror = function () {
        delete scriptCache[src];
        if (el.parentNode) el.parentNode.removeChild(el);
        reject(makeError("script_load_failed", "تعذر تحميل ملف المشغل " + src.split("?")[0].split("/").pop()));
      };
      (D.head || D.body).appendChild(el);
    });
    return scriptCache[src];
  }
  /* ---------------------------------------------------------------- */
  /* Native HLS engine — يستخدمه iPhone/iPad/Safari: يعمل معه AirPlay   */
  /* وانعكاس الشاشة بالصوت والصورة، ولا يحتاج تحميل أي ملف إضافي.      */
  /* ---------------------------------------------------------------- */
  function canNativeHls() {
    try { return !!(video.canPlayType("application/vnd.apple.mpegurl") || video.canPlayType("application/x-mpegurl")); } catch (_) { return false; }
  }
  function NativeEngine() {
    this.listeners = {};
    this.media = null;
    this.config = { abr: { enabled: true } };
    this.cleanup = [];
    this.masterUrl = "";
    this.variants = [];
    this.selected = -1;
  }
  /* قائمة الجودات في وضع iPhone: نقرأ القائمة الرئيسية بأنفسنا (Safari لا يعرضها)،
     و«تلقائي» يشغّل القائمة الرئيسية، واختيار جودة يشغّل قائمتها مباشرة. AirPlay يبقى يعمل. */
  function resolveRel(rel, base) {
    try { return new W.URL(rel, base).href; } catch (_) {}
    if (/^[a-z][a-z0-9+.-]*:/i.test(rel)) return rel;
    if (rel.charAt(0) === "/") return base.replace(/^([a-z][a-z0-9+.-]*:\/\/[^\/]+).*$/i, "$1") + rel;
    return base.split("?")[0].replace(/[^\/]*$/, "") + rel;
  }
  function parseMasterVariants(text, base) {
    var out = [];
    if (!text || text.indexOf("#EXT-X-STREAM-INF") < 0) return out;
    /* الصوت في ملفات مستقلة: قائمة الجودة وحدها بدون صوت، فلا نعرض اختيارًا يدويًا في مشغل Safari. */
    if (/#EXT-X-MEDIA:[^\r\n]*TYPE=AUDIO[^\r\n]*URI=/.test(text)) return out;
    var lines = text.split(/\r?\n/);
    for (var i = 0; i < lines.length - 1; i += 1) {
      if (lines[i].indexOf("#EXT-X-STREAM-INF") !== 0) continue;
      var uri = "";
      for (var j = i + 1; j < lines.length; j += 1) { var l = lines[j].replace(/^\s+|\s+$/g, ""); if (l && l.charAt(0) !== "#") { uri = l; break; } }
      if (!uri) continue;
      var res = /RESOLUTION=(\d+)x(\d+)/.exec(lines[i]);
      var bw = /[:,]BANDWIDTH=(\d+)/.exec(lines[i]);
      var fr = /FRAME-RATE=([\d.]+)/.exec(lines[i]);
      if (!res) continue;
      out.push({ width: Number(res[1]), height: Number(res[2]), bandwidth: bw ? Number(bw[1]) : 0, frameRate: fr ? Number(fr[1]) : 0, uri: resolveRel(uri, base) });
    }
    out.sort(function (a, b) { return b.height - a.height || b.bandwidth - a.bandwidth; });
    var seen = {}, unique = [];
    for (var k = 0; k < out.length; k += 1) { if (seen[out[k].height]) continue; seen[out[k].height] = true; out[k].id = unique.length; unique.push(out[k]); }
    return unique;
  }
  NativeEngine.isBrowserSupported = function () { return canNativeHls(); };
  NativeEngine.prototype.addEventListener = function (type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); };
  NativeEngine.prototype.removeEventListener = noop;
  NativeEngine.prototype.emit = function (type, extra) {
    var list = (this.listeners[type] || []).slice();
    var event = assign({ type: type, target: this }, extra || {});
    for (var i = 0; i < list.length; i += 1) {
      try { list[i].call(this, event); } catch (e) { log(e); }
    }
  };
  NativeEngine.prototype.listen = function (target, type, fn) {
    if (!target || !target.addEventListener) return;
    target.addEventListener(type, fn);
    this.cleanup.push(function () { target.removeEventListener(type, fn); });
  };
  NativeEngine.prototype.attach = function (media) { this.media = media; return Promise.resolve(); };
  NativeEngine.prototype.configure = function (a) {
    if (a && typeof a === "object") {
      this.config = deepMerge(this.config, a);
      if (a.abr && a.abr.enabled === true && this.selected >= 0) { this.selected = -1; this.switchSource(this.masterUrl); }
    }
    return true;
  };
  NativeEngine.prototype.fetchVariants = function (url) {
    var self = this;
    try {
      var xhr = new XMLHttpRequest();
      xhr.open("GET", url, true);
      xhr.timeout = 10000;
      xhr.onload = function () {
        if (xhr.status < 200 || xhr.status >= 300 || self.masterUrl !== url) return;
        self.variants = parseMasterVariants(xhr.responseText, xhr.responseURL || url);
        log("native variants", self.variants.length);
        self.emit("trackschanged");
      };
      xhr.send();
    } catch (_) {}
  };
  /* تغيير مصدر الفيديو بدون هدم المشغل (لتغيير الجودة). */
  NativeEngine.prototype.switchSource = function (url) {
    var m = this.media;
    if (!m || !url) return;
    var self = this;
    var wasPlaying = !m.paused;
    var resumeAt = this.isLive() ? -1 : m.currentTime;
    var done = function () {
      m.removeEventListener("loadedmetadata", done);
      if (resumeAt > 0) { try { m.currentTime = resumeAt; } catch (_) {} }
      if (wasPlaying) safePlay(m)["catch"](noop);
      self.emit("variantchanged");
      self.emit("trackschanged");
    };
    m.addEventListener("loadedmetadata", done);
    this.emit("buffering", { buffering: true });
    m.src = url;
    try { m.load(); } catch (_) {}
  };
  NativeEngine.prototype.getConfiguration = function () { return this.config; };
  NativeEngine.prototype.getNetworkingEngine = function () { return null; };
  NativeEngine.prototype.load = function (url, startTime) {
    var self = this;
    var media = this.media;
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () { fail({ severity: 2, category: 1, code: "NATIVE_TIMEOUT", message: "Native HLS timeout" }); }, 25000);
      function ok() {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (typeof startTime === "number" && startTime > 0) { try { media.currentTime = startTime; } catch (_) {} }
        resolve();
      }
      function fail(err) {
        if (settled) { self.emit("error", { detail: err }); return; }
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
      var trackChange = function () { self.emit("trackschanged"); };
      self.listen(media, "loadedmetadata", ok);
      self.listen(media, "error", function () {
        var e = media.error;
        // المحاولة الأولى بوضع CORS (ترسل Origin الذي تطلبه بعض الخوادم).
        // إن فشلت قبل بدء التشغيل نعيد مرة واحدة بدونه للخوادم التي لا تدعم CORS.
        if (!settled && !self.triedNoCors && media.hasAttribute("crossorigin")) {
          self.triedNoCors = true;
          media.removeAttribute("crossorigin");
          media.src = url;
          try { media.load(); } catch (_) {}
          return;
        }
        fail({ severity: 2, category: e && e.code === 2 ? 1 : (e && e.code === 4 ? 3 : 2), code: "NATIVE_" + (e ? e.code : 0), message: e && e.message || "Native HLS error" });
      });
      self.listen(media, "waiting", function () { if (!media.paused) self.emit("buffering", { buffering: true }); });
      self.listen(media, "playing", function () { self.emit("buffering", { buffering: false }); });
      each(["addtrack", "removetrack", "change"], function (type) {
        self.listen(media.audioTracks, type, trackChange);
        self.listen(media.textTracks, type, trackChange);
      });
      self.triedNoCors = false;
      self.masterUrl = url;
      self.variants = [];
      self.selected = -1;
      self.fetchVariants(url);
      media.setAttribute("crossorigin", "anonymous");
      media.src = url;
      try { media.load(); } catch (_) {}
    });
  };
  NativeEngine.prototype.isLive = function () { return !!this.media && this.media.duration === Infinity; };
  NativeEngine.prototype.seekRange = function () {
    var m = this.media;
    if (m && m.seekable && m.seekable.length) return { start: m.seekable.start(0), end: m.seekable.end(m.seekable.length - 1) };
    return { start: 0, end: m && isFinite(m.duration) ? m.duration : 0 };
  };
  NativeEngine.prototype.goToLive = function () {
    var r = this.seekRange();
    if (isFinite(r.end) && r.end > 0) setTime(Math.max(r.start, r.end - 1));
  };
  NativeEngine.prototype.getVideoTracks = function () {
    var m = this.media;
    if (this.variants.length > 1) {
      var out = [], playing = m && m.videoHeight || 0, sel = this.selected;
      for (var i = 0; i < this.variants.length; i += 1) {
        var v = this.variants[i];
        out.push({ id: v.id, active: sel >= 0 ? v.id === sel : v.height === playing, width: v.width, height: v.height, bandwidth: v.bandwidth, frameRate: v.frameRate });
      }
      return out;
    }
    return m && m.videoHeight ? [{ id: 0, active: true, width: m.videoWidth, height: m.videoHeight, bandwidth: 0, frameRate: 0 }] : [];
  };
  NativeEngine.prototype.selectVideoTrack = function (track) {
    if (!track || !this.variants.length) return;
    var v = null;
    for (var i = 0; i < this.variants.length; i += 1) if (this.variants[i].id === track.id) v = this.variants[i];
    if (!v || this.selected === v.id) return;
    this.selected = v.id;
    this.config = deepMerge(this.config, { abr: { enabled: false } });
    this.switchSource(v.uri);
  };
  NativeEngine.prototype.getAudioTracks = function () {
    var out = [];
    var list = this.media && this.media.audioTracks;
    for (var i = 0; list && i < list.length; i += 1) out.push({ id: i, active: !!list[i].enabled, language: list[i].language || "", label: list[i].label || "", channelsCount: 0 });
    return out;
  };
  NativeEngine.prototype.selectAudioTrack = function (track) {
    var list = this.media && this.media.audioTracks;
    for (var i = 0; list && i < list.length; i += 1) list[i].enabled = track && i === track.id;
  };
  NativeEngine.prototype.textList = function () {
    var out = [];
    var list = this.media && this.media.textTracks;
    for (var i = 0; list && i < list.length; i += 1) {
      if (/subtitles|captions|forced/.test(list[i].kind)) out.push(list[i]);
    }
    return out;
  };
  NativeEngine.prototype.getTextTracks = function () {
    var list = this.textList();
    var out = [];
    for (var i = 0; i < list.length; i += 1) out.push({ id: i, active: list[i].mode === "showing", language: list[i].language || "", label: list[i].label || "", kind: list[i].kind, forced: list[i].kind === "forced", roles: [] });
    return out;
  };
  NativeEngine.prototype.selectTextTrack = function (track) {
    var list = this.textList();
    for (var i = 0; i < list.length; i += 1) list[i].mode = track && i === track.id ? "showing" : "disabled";
  };
  NativeEngine.prototype.getStats = function () {
    var m = this.media || {};
    return { width: m.videoWidth || 0, height: m.videoHeight || 0, streamBandwidth: 0, estimatedBandwidth: 0 };
  };
  NativeEngine.prototype.retryStreaming = function () { return false; };
  NativeEngine.prototype.keySystem = function () { return ""; };
  NativeEngine.prototype.engineName = function () { return "Native HLS"; };
  NativeEngine.prototype.destroy = function () {
    each(this.cleanup, function (fn) { try { fn(); } catch (_) {} });
    this.cleanup = [];
    this.listeners = {};
    if (this.media) {
      try { this.media.removeAttribute("src"); this.media.load(); } catch (_) {}
      this.media.setAttribute("crossorigin", "anonymous");
    }
    this.media = null;
    return Promise.resolve();
  };
  var NATIVE_API = {
    Player: NativeEngine,
    util: { Error: { Category: { NETWORK: 1, MEDIA: 2, MANIFEST: 3, DRM: 4 }, Severity: { RECOVERABLE: 1, CRITICAL: 2 } } },
    net: { NetworkingEngine: { RequestType: { MANIFEST: 0, SEGMENT: 1, LICENSE: 2 } } }
  };

  function engineApi(name) {
    if (name === "native") return NATIVE_API;
    if (name === "shaka") return W.shaka && W.shaka.Player && !W.shaka.__majedFake ? W.shaka : null;
    return W.MajedHls || null;
  }
  function loadEngine(name) {
    /* ننتظر سلسلة الملفات كاملة (Shaka ثم حارس الاستقرار)؛ وإلا يُنشأ المشغل قبل تركيب الحارس فلا يعمل. */
    if (enginePromises[name]) return enginePromises[name];
    if (engineApi(name) && (name !== "shaka" || W.shaka.Player.prototype.__majedHlsGuardInstalled)) return Promise.resolve(engineApi(name));
    var files = ENGINE_FILES[name];
    var chain = Promise.resolve();
    each(files, function (file) { chain = chain.then(function () { return loadScript(ASSET_BASE + file); }); });
    enginePromises[name] = chain.then(function () {
      var api = engineApi(name);
      if (!api) throw makeError("engine_missing", "تعذر تشغيل محرك " + name);
      if (name === "shaka") {
        try { api.polyfill.installAll(); } catch (_) {}
      }
      return api;
    })["catch"](function (error) {
      delete enginePromises[name];
      throw error;
    });
    return enginePromises[name];
  }
  function engineSupported(name, api) {
    try { return !!(api && api.Player && api.Player.isBrowserSupported()); } catch (_) { return false; }
  }
  function engineOrder(source) {
    if (source.format === "dash") return ["shaka"];
    var drm = source.drm || {};
    var needsEme = drm.widevine && drm.widevine.licenseUrl || drm.playready && drm.playready.licenseUrl || drm.fairplay && drm.fairplay.licenseUrl || (drm.clearKeys && drm.clearKeys.length);
    if (needsEme) return ["shaka"];
    /* «تلقائي»: hls.js لروابط HLS (أثبت في الاختبار: بدون تجميد على HEVC/HDR والصوت المستقل)، وShaka احتياطي.
       Shaka يبقى الأساسي لـ DASH وDRM (أعلاه). */
    var pref = source.player === "hls" || source.player === "shaka" ? source.player : "";
    if (QUERY.player === "hls" || QUERY.player === "shaka") pref = QUERY.player;
    if (pref !== "shaka") pref = "hls";
    var order = pref === "hls" ? ["hls", "shaka"] : ["shaka", "hls"];
    /* iPhone/Safari: نفس محرك الكمبيوتر (hls.js عبر ManagedMediaSource في iOS 17.1+) مثل المشروع الأصلي:
       جودات صحيحة مع الصوت المستقل، وصوت عربي افتراضي، ونفس منطق المخزون. مشغل Safari المدمج احتياطي فقط
       (iPhone قديم بدون MSE) أو عند الطلب ?player=native أو appleNativeHls: true في الإعدادات. */
    var forceNative = QUERY.player === "native" || (ENV.apple && (CFG.appleNativeHls === true || !ENV.hasMSE));
    if (forceNative && canNativeHls() && QUERY.player !== "hls" && QUERY.player !== "shaka") order.unshift("native");
    else if (ENV.apple && !QUERY.player && canNativeHls()) order.push("native");
    /* المشغل المدمج في التلفاز/PS4 يجلب البث بنفسه بدون Origin الصفحة، فترفضه الخوادم المقيدة بالنطاق (403)
       ويظهر «تعذر الوصول لخادم البث». لذلك لا نستخدمه إلا إذا لم يكن في الجهاز MSE إطلاقًا. */
    else if (!QUERY.player && !ENV.hasMSE && canNativeHls()) order.push("native");
    return order;
  }

  /* يبدأ تحميل المحرك المتوقع مبكرًا بالتوازي مع جلب بيانات القناة. */
  function preloadEngine() {
    if (ENV.apple && (CFG.appleNativeHls === true || !ENV.hasMSE) && S.formatHint !== "dash" && canNativeHls()) return;
    var guess = S.formatHint === "dash" ? "shaka" : (S.enginePref === "shaka" ? "shaka" : "hls");
    loadEngine(guess)["catch"](noop);
  }

  /* ================================================================ */
  /* Source resolution                                                */
  /* ================================================================ */
  function tokenEndpoint() {
    if (CFG.tokenEndpoint) return absUrl(CFG.tokenEndpoint);
    return absUrl(String(CFG.streamEndpoint || "./api/stream.php").replace(/stream\.php(\?.*)?$/, "token.php"));
  }
  function refreshToken() {
    var url = addQuery(addQuery(tokenEndpoint(), "id", CHANNEL), "_", String(now()));
    return getJson(url, {}, 12000).then(function (body) {
      if (!body || !body.token) throw makeError("token_failed", "تعذر تجديد تصريح المشغل");
      S.token = String(body.token);
      S.tokenRefreshedAt = now();
      log("token refreshed");
      return S.token;
    });
  }
  function normalizeSource(raw) {
    var drm = deepMerge(CFG.drm || {}, raw.drm || {});
    var useFallback = !!(S.fallbackUsed && raw.fallbackUrl && isHttpUrl(raw.fallbackUrl));
    var url = useFallback ? raw.fallbackUrl : raw.url;
    return {
      url: url,
      stableUrl: useFallback ? url : raw.stableUrl || raw.url,
      external: isExternalUrl(raw.stableUrl || raw.url),
      fallbackUrl: raw.fallbackUrl || "",
      format: detectFormat(raw.url, raw.format || CFG.streamFormat),
      player: raw.player || "",
      cacheBustManifest: !!raw.cacheBustManifest,
      expiresAt: raw.expiresAt || null,
      drm: drm,
      name: raw.channel && raw.channel.name || ""
    };
  }
  /* رابط خاص بهذا المشاهد: نبدّل تذكرة الموقع (60 ثانية) من خادم البث برابط مربوط بشبكة المشاهد.
     طلب واحد عند كل تشغيل. إذا تعذر التبديل نكمل بالرابط العادي كما كان. */
  function viewerLink(data) {
    var v = data.viewer;
    if (!v || !v.ticket || !isHttpUrl(v.issue)) return Promise.resolve(data);
    /* 2026-11-28: أكثر من دومين بث. لو الأول ما رد (محظور/واقف) نجرب اللي بعده، والرابط يرجع على نفس الدومين اللي رد */
    var list = [v.issue].concat(Object.prototype.toString.call(v.alt) === "[object Array]" ? v.alt : []).filter(isHttpUrl);
    var i = 0;
    function attempt() {
      var issue = list[i];
      return getJson(addQuery(issue, "t", v.ticket), {}, i + 1 < list.length ? 6000 : 8000).then(function (body) {
        if (body && isHttpUrl(body.url)) {
          data.stableUrl = data.url;
          data.url = body.url;
          log("viewer link issued, ttl", body.ttl, "via", issue);
          return data;
        }
        throw makeError("viewer_bad", "", { status: 0 });
      })["catch"](function (error) {
        log("viewer link failed", issue, error && (error.status || error.code));
        /* 403 = الخادم رد ورفض (تذكرة منتهية...): دومين ثاني ما راح يفرق */
        if (++i < list.length && !(error && error.status === 403)) return attempt();
        return data;
      });
    }
    return attempt();
  }
  /* خادم البث يرد بالمحتوى البديل إذا استُخدم الرابط الخاص من شبكة غير شبكته (تغيّرت شبكة المشاهد).
     عندها نطلب رابطًا جديدًا ونكمل. مرة كل 15 ثانية على الأكثر. */
  function guardHit() {
    if (S.destroyed || !S.source || !S.source.stableUrl || S.source.stableUrl === S.source.url) return;
    if (S.guardAt && now() - S.guardAt < 15000) return;
    S.guardAt = now();
    log("guard playlist seen, renewing viewer link");
    start("viewer-renew");
  }
  W.MajedGuardHit = function () { setTimeout(guardHit, 0); };
  /* ماذا يفك هذا المتصفح: h = H.265، d = HDR (H.265 Main10 + شاشة HDR). الموقع يختار نسخة المصدر المناسبة. */
  function mediaCaps() {
    if (S.caps != null) return S.caps;
    var c = "";
    try {
      var MS = W.ManagedMediaSource || W.MediaSource || W.WebKitMediaSource;
      var ok = function (t) {
        try { if (MS && MS.isTypeSupported && MS.isTypeSupported(t)) return true; } catch (_) {}
        try { return video.canPlayType(t) === "probably"; } catch (_) { return false; }
      };
      var hevc = ok('video/mp4; codecs="hvc1.1.6.L120.90"') || ok('video/mp4; codecs="hev1.1.6.L120.90"');
      var main10 = ok('video/mp4; codecs="hvc1.2.4.L120.90"') || ok('video/mp4; codecs="hev1.2.4.L120.90"');
      var hdr = false;
      try { hdr = !!(W.matchMedia && W.matchMedia("(dynamic-range: high)").matches); } catch (_) {}
      if (hevc) c += "h";
      if (hevc && main10 && hdr) c += "d";
    } catch (_) {}
    S.caps = c;
    log("media caps", c || "none");
    return c;
  }
  function fetchSource(allowRefresh) {
    if (CFG.allowQuerySource && QUERY.src && isHttpUrl(QUERY.src)) {
      return Promise.resolve(normalizeSource({ url: QUERY.src, format: QUERY.format || CFG.streamFormat, cacheBustManifest: CFG.cacheBustManifest }));
    }
    if (CFG.streamEndpoint && CHANNEL) {
      var go = function () {
        var url = addQuery(addQuery(addQuery(absUrl(CFG.streamEndpoint), "id", CHANNEL), "cap", mediaCaps() || "-"), "_", String(now()));
        return getJson(url, { "X-Player-Authorization": S.token }, 15000).then(function (env) {
          return decryptEnvelope(env, S.token);
        }).then(function (data) {
          if (!data || !isHttpUrl(data.url)) throw makeError("invalid_stream", "واجهة القناة لم تُرجع رابط بث صحيحًا");
          return viewerLink(data).then(normalizeSource);
        });
      };
      var first = S.token ? go() : refreshToken().then(go);
      return first["catch"](function (error) {
        if (allowRefresh && (error.status === 403 || error.code === "decrypt_failed")) {
          return refreshToken().then(go);
        }
        throw error;
      });
    }
    if (CFG.streamUrl && isHttpUrl(CFG.streamUrl)) {
      return Promise.resolve(normalizeSource({ url: CFG.streamUrl, format: CFG.streamFormat, cacheBustManifest: CFG.cacheBustManifest }));
    }
    return Promise.resolve(null);
  }

  /* ================================================================ */
  /* Playback lifecycle                                               */
  /* ================================================================ */
  function start(reason) {
    if (S.destroyed) return;
    var id = ++S.loadId;
    clearTimeout(S.recoverTimer);
    S.recoverTimer = null;
    S.loaded = false;
    stopTimers();
    if (S.attempts) setLoading(!S.everPlayed, "جاري إعادة الاتصال", "نحاول استعادة البث تلقائيًا");
    else setLoading(true);
    log("start", reason, "attempt", S.attempts);
    return fetchSource(true).then(function (source) {
      if (id !== S.loadId) return null;
      if (!source) {
        destroyPlayer();
        showDialog({ title: CHANNEL ? "القناة غير متاحة" : "لم يتم تحديد قناة", message: CHANNEL ? "لا توجد بيانات بث لهذه القناة." : "أضف ?channel=ID إلى رابط المشغل أو رابط HLS في ملف الإعدادات.", icon: "info", retry: !!CHANNEL });
        return null;
      }
      var key = (source.stableUrl || source.url) + "|" + source.format;
      if (!S.source || S.sourceKey !== key) {
        S.order = engineOrder(source);
        S.engineIndex = 0;
        S.engineFailures = 0;
      }
      S.source = source;
      S.sourceKey = key;
      if (source.name && !S.channelName) {
        S.channelName = source.name;
        applyBrand();
      }
      if (W.location.protocol === "https:" && /^http:\/\//i.test(source.url)) {
        source = assign({}, source, { url: source.url.replace(/^http:/i, "https:"), upgradedFromHttp: true });
      }
      return tryEngines(id, source, 0);
    })["catch"](function (error) {
      if (id !== S.loadId) return;
      handleFatal(error, "start");
    });
  }

  function tryEngines(id, source, tried) {
    var name = S.order[S.engineIndex % S.order.length];
    return loadEngine(name).then(function (api) {
      if (id !== S.loadId) return null;
      if (!engineSupported(name, api)) throw makeError("engine_unsupported", "", { engine: name, unsupported: true });
      return createPlayer(id, api, name, source);
    })["catch"](function (error) {
      if (id !== S.loadId) return null;
      var switchable = error && (error.unsupported || error.code === "script_load_failed" || error.code === "engine_missing");
      if (switchable && tried + 1 < S.order.length) {
        S.engineIndex += 1;
        log("engine", name, "unavailable, switching");
        return tryEngines(id, source, tried + 1);
      }
      if (error && error.unsupported) throw makeError("browser_unsupported", "", { permanent: true });
      throw error;
    });
  }

  function destroyPlayer() {
    var player = S.player;
    S.player = null;
    S.api = null;
    S.loaded = false;
    stopTimers();
    clearTimeout(S.netErrorTimer);
    S.netErrorTimer = null;
    show(ui.badge, false);
    if (!player) return S.destroying || Promise.resolve();
    S.suppressPause = true;
    var pending = (S.destroying || Promise.resolve()).then(function () { return player.destroy(); })["catch"](noop).then(function () {
      if (!S.player) {
        try { video.removeAttribute("src"); video.load(); } catch (_) {}
      }
      S.suppressPause = false;
    });
    S.destroying = pending;
    pending.then(function () { if (S.destroying === pending) S.destroying = null; });
    return pending;
  }

  /* نفس الإعداد لأي رابط: المحرك يبدأ حيث يطلب المصدر (EXT-X-START أو 3 مقاطع حسب معيار HLS)،
     ثم نطبّق حدًا أدنى للتأخير بعد التحميل (positionAtLive). */
  var SHAKA_PD = 1;
  function liveDelays() {
    return { presentation: SHAKA_PD, segments: 3 };
  }
  /* التأخير الذي يطلبه المصدر نفسه من قائمة HLS: EXT-X-START ثم HOLD-BACK ثم 3 مقاطع (معيار HLS). */
  function playlistLiveOffset(text) {
    if (!text || text.indexOf("#EXTINF") < 0 || text.indexOf("#EXT-X-ENDLIST") >= 0) return 0;
    var total = 0, re = /#EXTINF:([\d.]+)/g, m;
    while ((m = re.exec(text))) total += Number(m[1]) || 0;
    var start = /#EXT-X-START:[^\r\n]*TIME-OFFSET=(-?[\d.]+)/.exec(text);
    if (start) {
      var off = Number(start[1]);
      if (off < 0) return -off;
      if (off >= 0 && total > off) return total - off;
    }
    var hold = /#EXT-X-SERVER-CONTROL:[^\r\n]*(?:^|[:,])HOLD-BACK=([\d.]+)/.exec(text);
    if (hold && Number(hold[1]) > 0) return Number(hold[1]);
    var td = /#EXT-X-TARGETDURATION:(\d+(?:\.\d+)?)/.exec(text);
    return td ? Number(td[1]) * 3 : 0;
  }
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
  var DECODE_KEY = "majed-player-decode-cap";
  var DECODE_TTL = 3 * 24 * 3600 * 1000;
  function hasChangeType() {
    try { var SB = W.ManagedSourceBuffer || W.SourceBuffer; return !!(SB && SB.prototype && SB.prototype.changeType); } catch (_) { return false; }
  }
  /* سقف الجودة بعد خطأ فك ترميز: يُحفظ 3 أيام على أجهزة التلفاز/الكونسول، وللجلسة فقط على غيرها. */
  function savedDecodeCap() {
    if (S.decodeCap > 0) return S.decodeCap;
    var raw = String(storageGet(DECODE_KEY) || "").split("|");
    var h = Number(raw[0]) || 0, at = Number(raw[1]) || 0;
    return h > 0 && now() - at < DECODE_TTL ? h : 0;
  }
  function decodeLimits() {
    var saved = savedDecodeCap();
    /* متصفح PS4: لا يفك 1080p60 (High 4.2) بشكل موثوق، ولا يدعم changeType لتبديل ملف الترميز أثناء البث. */
    var cap = ENV.playstation ? num(CFG.playstationMaxHeight, 720) : 0;
    if (saved > 0) cap = cap ? Math.min(cap, saved) : saved;
    return { maxHeight: cap, profileLock: (ENV.playstation || saved > 0) && !hasChangeType() };
  }
  /* بعد خطأ فك ترميز: ننزل جودة واحدة تحت الجودة التي فشلت ونعيد بنفس المحرك. */
  function lowerDecodeCap() {
    var heights = (W.__MAJED_VARIANT_HEIGHTS || []).slice();
    if (heights.length < 2) return false;
    var limits = decodeLimits();
    var top = limits.maxHeight || heights[heights.length - 1];
    var failed = S.failHeight > 0 ? Math.min(S.failHeight, top) : 0;
    if (!failed) return false;
    var next = 0;
    for (var i = 0; i < heights.length; i += 1) if (heights[i] < failed) next = heights[i];
    if (!next) return false;
    S.decodeCap = next;
    if (ENV.tv) storageSet(DECODE_KEY, next + "|" + now());
    log("decode error at", failed, "-> max height", next);
    return true;
  }
  function isDecodeError(error) {
    return !!error && (error.kind === "media" || error.engineCode === 3016 || error.engineCode === 3014 || error.engineCode === 3015 ||
      /bufferAppendError|bufferAddCodecError|fragParsingError|mediaError/i.test(String(error.engineCode || "")));
  }
  function textToBytes(str) {
    if (W.TextEncoder) return new W.TextEncoder().encode(str).buffer;
    var bin = unescape(encodeURIComponent(str)), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  function bytesToText(data) {
    if (typeof data === "string") return data;
    try {
      if (W.TextDecoder) return new W.TextDecoder("utf-8").decode(data);
      var bytes = new Uint8Array(data.buffer || data), out = "";
      for (var i = 0; i < bytes.length && i < 300000; i += 1) out += String.fromCharCode(bytes[i]);
      return out;
    } catch (_) { return ""; }
  }
  function minLiveDelay() { return clamp(num(CFG.minLiveDelaySeconds, 0), 0, 60); }
  /* إذا لم نعرف تأخير المصدر (نادر): 3 مقاطع تقريبًا كما في معيار HLS. */
  function fallbackLiveDelay() { var m = minLiveDelay(); return m > 0 ? m : 6; }
  function hostOf(url) {
    var m = /^[a-z][a-z0-9+.-]*:\/\/([^\/?#:]+)/i.exec(String(url || ""));
    return m ? m[1].toLowerCase() : "";
  }

  function buildShakaConfig(source) {
    var drm = source.drm || {};
    var servers = {}, advanced = {};
    var wv = drm.widevine || {}, pr = drm.playready || {}, fp = drm.fairplay || {}, adv = drm.advanced || {};
    if (wv.licenseUrl) {
      servers["com.widevine.alpha"] = wv.licenseUrl;
      advanced["com.widevine.alpha"] = { headers: wv.headers || {}, videoRobustness: adv.widevineVideoRobustness || [], audioRobustness: adv.widevineAudioRobustness || [] };
    }
    if (pr.licenseUrl) {
      servers["com.microsoft.playready"] = pr.licenseUrl;
      servers["com.microsoft.playready.recommendation"] = pr.licenseUrl;
      advanced["com.microsoft.playready"] = { headers: pr.headers || {}, videoRobustness: adv.playreadyVideoRobustness || [] };
      advanced["com.microsoft.playready.recommendation"] = advanced["com.microsoft.playready"];
    }
    if (fp.licenseUrl) {
      servers["com.apple.fps"] = fp.licenseUrl;
      advanced["com.apple.fps"] = { headers: fp.headers || {}, videoRobustness: [""] };
      if (fp.certificateUrl) advanced["com.apple.fps"].serverCertificateUri = fp.certificateUrl;
    }
    var delays = liveDelays();
    var tv = ENV.tv;
    /* طلب مقطع لا يصله أي بيانات خلال 4 ث (أو لا يرد خلال 6 ث) يُلغى ويُعاد فورًا بدل الانتظار حتى 20 ث.
       الاتصال البطيء الذي تصل بياناته باستمرار لا يتأثر. */
    var retry = tv
      ? { maxAttempts: 8, baseDelay: 700, backoffFactor: 1.6, fuzzFactor: 0.35, timeout: 30000, stallTimeout: 8000, connectionTimeout: 12000 }
      : { maxAttempts: 6, baseDelay: 500, backoffFactor: 2, fuzzFactor: 0.35, timeout: 20000, stallTimeout: 4000, connectionTimeout: 6000 };
    var config = {
      abr: { enabled: true, useNetworkInformation: false, defaultBandwidthEstimate: tv ? 4000000 : 2500000, switchInterval: 8 },
      drm: { servers: servers, advanced: advanced, retryParameters: retry },
      streaming: {
        lowLatencyMode: false,
        bufferingGoal: tv ? 20 : 30,
        rebufferingGoal: source.external ? 6 : tv ? 3 : 4,
        bufferBehind: tv ? 10 : 30,
        evictionGoal: 1,
        ignoreTextStreamFailures: true,
        stallEnabled: true,
        stallThreshold: 1,
        stallSkip: 0.1,
        gapDetectionThreshold: 0.5,
        retryParameters: retry
      },
      manifest: {
        defaultPresentationDelay: delays.presentation,
        hls: { liveSegmentsDelay: delays.segments },
        retryParameters: { maxAttempts: tv ? 6 : 4, baseDelay: 700, backoffFactor: 2, fuzzFactor: 0.35, timeout: tv ? 25000 : 15000, stallTimeout: 0, connectionTimeout: 0 }
      }
    };
    var keys = {};
    each(drm.clearKeys || [], function (item) {
      var kid = String(item.kid || "").replace(/[^0-9a-f]/gi, "").toLowerCase();
      var key = String(item.key || "").replace(/[^0-9a-f]/gi, "").toLowerCase();
      if (kid.length === 32 && key.length === 32) keys[kid] = key;
    });
    if (Object.keys(keys).length) config.drm.clearKeys = keys;
    return config;
  }

  function configureShaka(player, api, source) {
    var config = buildShakaConfig(source);
    try { player.configure(config); } catch (error) { log("configure error", error); }
    var fp = source.drm && source.drm.fairplay || {};
    if (fp.licenseUrl && fp.contentIdMode && fp.contentIdMode !== "default" && api.drm && api.drm.FairPlay) {
      try {
        player.configure("drm.initDataTransform", function (initData, initDataType, drmInfo) {
          if (initDataType !== "skd") return initData;
          var uri = api.util.StringUtils.fromBytesAutoDetect(initData);
          var contentId = uri.replace(/^skd:\/\//, "");
          try {
            var parsed = new URL(uri);
            if (fp.contentIdMode === "hostname") contentId = parsed.hostname;
            else if (fp.contentIdMode === "pathname") contentId = parsed.pathname.replace(/^\//, "");
          } catch (_) {}
          return api.drm.FairPlay.initDataTransform(initData, contentId, drmInfo.serverCertificate);
        });
      } catch (_) {}
    }
    var provider = String(fp.provider || "default").toLowerCase();
    var map = {
      ezdrm: ["ezdrmFairPlayRequest", "commonFairPlayResponse", "ezdrmInitDataTransform"],
      verimatrix: ["verimatrixFairPlayRequest", "commonFairPlayResponse", "verimatrixInitDataTransform"],
      conax: ["conaxFairPlayRequest", "commonFairPlayResponse", "conaxInitDataTransform"],
      expressplay: ["expressplayFairPlayRequest", "commonFairPlayResponse", "expressplayInitDataTransform"],
      mux: ["muxFairPlayRequest", "commonFairPlayResponse", "muxInitDataTransform"],
      gumlet: ["gumletFairPlayRequest", null, null]
    }[provider];
    var net = player.getNetworkingEngine && player.getNetworkingEngine();
    var FP = api.drm && api.drm.FairPlay;
    if (map && net && FP) {
      if (map[0] && typeof FP[map[0]] === "function") net.registerRequestFilter(FP[map[0]]);
      if (map[1] && typeof FP[map[1]] === "function") net.registerResponseFilter(FP[map[1]]);
      if (map[2] && typeof FP[map[2]] === "function") player.configure("drm.initDataTransform", FP[map[2]]);
    }
  }

  function configureHlsJs(player) {
    var tv = ENV.tv;
    player.configure({
      abr: { enabled: true },
      hlsjs: tv ? {
        fragLoadPolicy: { default: { maxTimeToFirstByteMs: 12000, maxLoadTimeMs: 30000,
          timeoutRetry: { maxNumRetry: 6, retryDelayMs: 0, maxRetryDelayMs: 0 },
          errorRetry: { maxNumRetry: 8, retryDelayMs: 1000, maxRetryDelayMs: 8000 } } },
        manifestLoadingTimeOut: 25000,
        manifestLoadingMaxRetry: 5,
        levelLoadingTimeOut: 25000,
        levelLoadingMaxRetry: 6,
        maxBufferLength: 20,
        maxMaxBufferLength: 30,
        backBufferLength: 10,
        maxBufferSize: 30 * 1000 * 1000
      } : {
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        backBufferLength: 30
      }
    });
  }

  function installRequestFilters(player, api, source) {
    var net = player.getNetworkingEngine && player.getNetworkingEngine();
    if (!net) return;
    var RT = api.net && api.net.NetworkingEngine && api.net.NetworkingEngine.RequestType || { MANIFEST: 0, SEGMENT: 1, LICENSE: 2 };
    var drm = source.drm || {};
    var commonHeaders = drm.requestHeaders || {};
    var licenseSystems = [drm.widevine || {}, drm.playready || {}, drm.fairplay || {}];
    S.srcLiveOffset = 0;
    if (S.engine === "shaka" && net.registerResponseFilter) {
      net.registerResponseFilter(function (type, response) {
        if (type !== RT.MANIFEST) return;
        if (response.headers && response.headers["x-smarter-route"] === "PLAYLIST-GUARD") W.MajedGuardHit();
        var text = bytesToText(response.data);
        if (!S.srcLiveOffset) {
          var off = playlistLiveOffset(text);
          if (off > 0) { S.srcLiveOffset = off; log("source live offset", off); }
        }
        var fixed = liveStartRewrite(filterVariants(text, decodeLimits()), minLiveDelay());
        if (fixed !== text) response.data = textToBytes(fixed);
      });
    }
    net.registerRequestFilter(function (type, request) {
      if (source.cacheBustManifest && type === RT.MANIFEST && request.uris) {
        for (var i = 0; i < request.uris.length; i += 1) request.uris[i] = addQuery(request.uris[i].replace(/([?&])_msv=\d+&?/, "$1").replace(/[?&]$/, ""), "_msv", String(now()));
      }
      var headers = commonHeaders;
      if (type === RT.LICENSE) {
        var uri = String(request.uris && request.uris[0] || "");
        headers = {};
        each(licenseSystems, function (sys) { if (sys.licenseUrl && uri.indexOf(sys.licenseUrl) === 0) headers = sys.headers || {}; });
      }
      for (var name in headers) if (Object.prototype.hasOwnProperty.call(headers, name)) request.headers[name] = String(headers[name]);
    });
  }

  function createPlayer(id, api, name, source) {
    return destroyPlayer().then(function () {
      if (id !== S.loadId) return null;
      var player = new api.Player();
      S.player = player;
      S.api = api;
      S.engine = name;
      return Promise.resolve(player.attach(video)).then(function () {
        if (id !== S.loadId) return null;
        if (player.setVideoContainer) {
          try { player.setVideoContainer(ui.root); } catch (_) {}
        }
        if (name === "shaka") configureShaka(player, api, source);
        else configureHlsJs(player);
        S.srcLiveOffset = 0;
        S.latEma = 0;
        S.audioPrefApplied = false;
        W.__MAJED_LIVE_DELAY = 0;
        W.__MAJED_SRC_OFFSET = 0;
        installRequestFilters(player, api, source);
        bindEngine(player, api);
        var mime = source.format === "dash" ? "application/dash+xml" : "application/x-mpegurl";
        W.__MAJED_DECODE_LIMITS = decodeLimits();
        if (W.__MAJED_DECODE_LIMITS.maxHeight || W.__MAJED_DECODE_LIMITS.profileLock) log("decode limits", W.__MAJED_DECODE_LIMITS);
        var resume = isFinite(S.resumeAt) && S.resumeAt > 1 ? S.resumeAt : null;
        log("load", name, source.url);
        return player.load(source.url, resume, mime);
      }).then(function () {
        if (id !== S.loadId || S.player !== player) return null;
        onLoaded(player);
        return null;
      }, function (error) {
        if (id !== S.loadId) return null;
        if (error && error.code === 7000) return null;
        throw normalizeEngineError(error, name, api);
      });
    });
  }

  function bindEngine(player, api) {
    player.addEventListener("error", function (event) {
      if (S.player !== player) return;
      var error = event.detail || event;
      var severity = error && error.severity;
      if (severity !== undefined && severity !== 2) {
        log("recoverable engine error", error.code);
        return;
      }
      handleFatal(normalizeEngineError(error, S.engine, api), "engine");
    });
    player.addEventListener("buffering", function (event) {
      if (S.player !== player) return;
      var buffering = event.buffering !== undefined ? event.buffering : !!(event.detail && event.detail.buffering);
      setBuffering(buffering);
    });
    each(["trackschanged", "variantchanged", "adaptation", "textchanged", "audiotrackchanged", "abrstatuschanged"], function (type) {
      player.addEventListener(type, scheduleTracksUpdate);
    });
  }

  function onLoaded(player) {
    S.loaded = true;
    S.resumeAt = NaN;
    S.live = !!(player.isLive && player.isLive());
    setClass(ui.root, "is-live", S.live);
    if (S.live) whenMediaReady(function () { if (S.player === player) positionAtLive(true); });
    S.lastTime = -1;
    S.lastProgressAt = now();
    S.stallStage = 0;
    hideDialog();
    if (!S.everPlayed) setLoading(true, "جاري تشغيل البث", "");
    else setLoading(false);
    updateTracks();
    updateCapabilityButtons();
    updateProgress();
    startTimers();
    autoplay();
  }

  function whenMediaReady(fn) {
    if (video.readyState >= 2) { fn(); return; }
    var done = false;
    var handler = function () {
      if (done) return;
      done = true;
      video.removeEventListener("loadeddata", handler);
      video.removeEventListener("canplay", handler);
      fn();
    };
    video.addEventListener("loadeddata", handler);
    video.addEventListener("canplay", handler);
  }
  function liveEdge(range) {
    /* في Shaka نهاية النطاق = الحافة الحقيقية ناقص التأخير المضبوط (SHAKA_PD) */
    var edge = range.end + (S.engine === "shaka" ? SHAKA_PD : 0);
    try {
      var manifest = S.player.getManifest && S.player.getManifest();
      var timeline = manifest && manifest.presentationTimeline;
      var end = timeline && timeline.getSegmentAvailabilityEnd ? timeline.getSegmentAvailabilityEnd() : NaN;
      if (isFinite(end) && end >= edge && end - edge < 120) edge = end;
    } catch (_) {}
    return edge;
  }

  /* التأخير عن البث المباشر = نفس ما يحدده رابط البث (EXT-X-START / HOLD-BACK / 3 مقاطع).
     الحد الأدنى minLiveDelaySeconds اختياري (0 = بدون). لا نقف أبدًا عند بداية النافذة (حيث تُحذف المقاطع). */
  function positionAtLive(initial) {
    var player = S.player;
    if (!player || !player.seekRange) return;
    var range = player.seekRange();
    if (!range || !isFinite(range.end) || range.end <= 0) return;
    if (initial && CFG.startAtLiveEdge) {
      try { if (player.goToLive) player.goToLive(); else setTime(range.end); } catch (_) {}
      return;
    }
    var edge = liveEdge(range);
    var windowLen = Math.max(0, range.end - range.start);
    var safety = Math.min(windowLen * 0.45, 12);
    var latency;
    if (initial) {
      var adapterOffset = Number(W.__MAJED_SRC_OFFSET) || 0; // hls.js: يقرأه محمّل القوائم من نفس الرابط
      var fromSource = S.srcLiveOffset > 0 ? S.srcLiveOffset : adapterOffset > 0 ? adapterOffset : edge - video.currentTime;
      if (!isFinite(fromSource) || fromSource < 0.5) fromSource = fallbackLiveDelay();
      latency = Math.max(fromSource, minLiveDelay(), safeBuffer());
      S.liveDelay = latency;
    } else {
      latency = S.latencyTarget || liveTargetLatency();
    }
    var target = Math.max(range.start + safety, edge - latency);
    if (target > edge) target = edge;
    if (initial) { S.liveDelay = Math.max(0.5, edge - target); W.__MAJED_LIVE_DELAY = S.liveDelay; log("live delay", S.liveDelay); }
    if (isFinite(target) && Math.abs(video.currentTime - target) > 0.75) {
      log("position live", { latency: latency, target: target, range: range });
      try { setTime(target); } catch (_) {}
    }
  }

  function liveLocked() { return S.live && CFG.lockLiveSeek !== false; }
  function liveTargetLatency() { return S.liveDelay > 0 ? S.liveDelay : fallbackLiveDelay(); }
  /* 2026-11-23: كان 15 ث (البث يطلع متأخر ~20 ث). مصدر SMARTER ثابت (قياس: 1080p بدون توقف)، فـ 8 ث تكفي؛
     والمشغل يلحق لوحده (1.05x / قفزة) إذا تأخر بسبب تعليق. */
  var LIVE_SAFE_BUFFER = 8;
  var LIVE_FINE_TARGET = 8.75;
  /* 2026-11-26: الروابط الخارجية (مثل servers8) لها بفر المصدر نفسه: 3 مقاطع من طول مقاطعها على الأقل
     (أو تأخير المصدر إن كان أكبر)، بدون قص للمخزون ولا تسريع للحاق بالحافة. روابط SMARTER تبقى على 8 ث. */
  function isExternalUrl(url) {
    var h = hostOf(url);
    return !!h && !/(^|\.)(majedfiles|majedjs)\.site$/.test(h);
  }
  function isExternal() { return !!(S.source && S.source.external); }
  function segDuration() {
    try {
      var m = S.player && S.player.getManifest && S.player.getManifest();
      var t = m && m.presentationTimeline;
      var d = t && t.getMaxSegmentDuration ? t.getMaxSegmentDuration() : NaN;
      if (isFinite(d) && d > 0.5 && d < 30) return d;
    } catch (_) {}
    return 6;
  }
  function safeBuffer() { return isExternal() ? Math.max(3 * segDuration(), 12) : LIVE_SAFE_BUFFER; }
  function fineTarget() { return isExternal() ? safeBuffer() + 0.75 : LIVE_FINE_TARGET; }
  function setTime(t) {
    S.internalSeekAt = now();
    try { video.currentTime = t; } catch (_) {}
  }

  /* أقرب نقطة آمنة للمباشر: نتقدم فقط داخل الجزء المحمّل ونترك 15 ثانية كاملة أمام التشغيل. */
  function safeBufferedLivePoint(leaveAhead) {
    var leave = Math.max(safeBuffer(), Number(leaveAhead) || safeBuffer());
    try {
      var b = video.buffered;
      for (var i = 0; i < b.length; i += 1) {
        if (b.start(i) <= video.currentTime + 0.15 && b.end(i) >= video.currentTime) {
          var bufferedTarget = b.end(i) - leave;
          if (bufferedTarget > video.currentTime + 0.35) return bufferedTarget;
        }
      }
    } catch (_) {}
    try {
      var r = S.player && S.player.seekRange ? S.player.seekRange() : null;
      if (r && isFinite(r.start) && isFinite(r.end) && r.end - leave > r.start) return r.end - leave;
    } catch (_) {}
    return NaN;
  }
  /* في البث المباشر المقفل: يمنع الترجيع/التقديم (حتى من مشغل iPhone الأصلي) ويبقي البث كما يأتي من الرابط. */
  function onSeekingGuard() {
    if (!liveLocked() || !S.loaded || !S.everPlayed) return;
    if (now() - S.internalSeekAt < 1500) return;
    var good = S.lastGoodTime;
    if (!isFinite(good) || good <= 0) return;
    if (video.currentTime < good - 3) {
      log("blocked user seek", video.currentTime, "->", good);
      setTime(good);
      snackbar("البث المباشر يعمل كما هو دون تقديم أو ترجيع");
    }
  }

  function goLive() {
    var player = S.player;
    if (!player || !S.live) return;
    S.latencyTarget = 0;
    try {
      var safePoint = safeBufferedLivePoint(safeBuffer());
      if (isFinite(safePoint)) setTime(safePoint);
      else positionAtLive(false);
    } catch (_) {}
    if (video.paused) userPlay();
    updateProgress();
  }

  /* زر «مباشر»: يقدّم البث إلى 9 ثوانٍ خلف الحافة بطلب المشاهد نفسه. أقرب من الوضع الآمن (15 ث)،
     فالمخزون أقل وقد يحصل تقطيع مع الاتصال الضعيف؛ نخبره بذلك عند الضغط. */
  var LIVE_FAST_TARGET = 9;
  function goFastLive() {
    if (!S.player || !S.live) return;
    S.latencyTarget = LIVE_FAST_TARGET;
    S.latEma = 0;
    try { positionAtLive(false); } catch (_) {}
    if (video.paused) userPlay();
    updateProgress();
    snackbar("تم التقديم إلى المباشر (تأخير 9 ثوانٍ) — قد يحصل تقطيع حسب سرعة اتصالك");
  }

  function autoplay() {
    if (S.userPaused && S.everPlayed) {
      updatePlayState();
      return;
    }
    var preferSound = ENV.tv || CFG.muted === false || S.userUnmuted;
    var savedMuted = storageGet("majed-player-muted");
    if (savedMuted === "1") preferSound = false;
    function muted() {
      video.muted = true;
      video.defaultMuted = true;
      video.setAttribute("muted", "");
      return safePlay(video).then(function () {
        S.autoMuted = !S.userMutedExplicit;
        S.autoplayBlocked = false;
        updateUnmuteChip();
      });
    }
    var attempt;
    if (preferSound && CFG.autoplay !== false) {
      video.muted = false;
      video.removeAttribute("muted");
      attempt = safePlay(video).then(function () { S.autoMuted = false; S.autoplayBlocked = false; updateUnmuteChip(); })["catch"](function () { return muted(); });
    } else if (CFG.autoplay !== false) {
      attempt = muted();
    } else {
      attempt = Promise.reject(makeError("autoplay_disabled"));
    }
    attempt["catch"](function () {
      S.autoplayBlocked = true;
      setLoading(false);
      setBuffering(false);
      updatePlayState();
      showControls();
    });
  }

  function userPlay() {
    S.userPaused = false;
    S.autoplayBlocked = false;
    if (!S.player || !S.loaded) {
      if (!S.recoverTimer && !hasClass(ui.root, "is-loading")) start("user-play");
      return;
    }
    if (S.live) {
      var range = S.player.seekRange();
      if (liveLocked() && edgeLatency() > liveTargetLatency() + 10) {
        /* بعد الإيقاف المؤقت نعود لنفس نقطة البث المباشر */
        S.latencyTarget = liveTargetLatency();
        positionAtLive(false);
      } else if (range && video.currentTime < range.start + 1) positionAtLive(false);
    }
    safePlay(video)["catch"](function () {
      video.muted = true;
      safePlay(video)["catch"](function () { snackbar("اضغط على زر التشغيل مرة أخرى"); });
    });
  }
  function togglePlay() {
    if (video.paused || video.ended) userPlay();
    else {
      S.userPaused = true;
      video.pause();
    }
  }

  /* ================================================================ */
  /* Error handling & recovery                                        */
  /* ================================================================ */
  function normalizeEngineError(error, engine, api) {
    if (!error) error = {};
    if (error instanceof Error && error.code && typeof error.code === "string") return error;
    var cat = api && api.util && api.util.Error && api.util.Error.Category || {};
    var category = error.category;
    var kind = "unknown";
    if (category === cat.NETWORK) kind = "network";
    else if (category === cat.MANIFEST) kind = "manifest";
    else if (category === cat.MEDIA) kind = "media";
    else if (category === cat.DRM) kind = "drm";
    else if (category === cat.STREAMING) kind = "streaming";
    var code = error.code;
    var httpStatus = error.httpStatus || 0;
    if (!httpStatus && error.data && error.data.length > 1 && typeof error.data[1] === "number") httpStatus = error.data[1];
    var e = makeError("engine_" + kind, error.message || "", {
      engine: engine,
      kind: kind,
      engineCode: code,
      httpStatus: httpStatus,
      raw: error
    });
    if (code === 4032 || code === 4040 || code === 3016 || code === 4045 || /bufferAddCodecError|manifestIncompatibleCodecs/i.test(String(code))) e.engineSpecific = true;
    if (kind === "drm") e.permanent = true;
    return e;
  }

  function describeError(error) {
    var e = error || {};
    var status = e.status || e.httpStatus || 0;
    var info = { title: "انقطع البث", message: "حدث خطأ أثناء التشغيل. نعيد الاتصال تلقائيًا.", permanent: !!e.permanent, icon: "error" };
    if (e.code === "browser_unsupported") {
      info.title = "الجهاز لا يدعم هذا البث";
      info.message = "متصفح هذا الجهاز لا يدعم تشغيل البث المباشر. جرّب متصفحًا أحدث أو جهازًا آخر.";
      info.permanent = true;
    } else if (e.code === "channel_not_found" || status === 404 && /^http_|channel/.test(String(e.code))) {
      info.title = "القناة غير متاحة حاليًا";
      info.message = "القناة متوقفة أو غير مفعّلة. سنحاول مجددًا تلقائيًا.";
      info.permanent = true;
    } else if (e.code === "player_authorization_required" || e.code === "invalid_player_authorization" || e.code === "expired_or_mismatched_player_authorization" || e.code === "token_failed") {
      info.title = "انتهت جلسة المشاهدة";
      info.message = "جاري تجديد تصريح المشغل…";
    } else if (e.code === "timeout" || e.code === "network" || (/^http_/.test(String(e.code)) && !status)) {
      info.title = "تعذر الاتصال بالخادم";
      info.message = "تحقق من اتصال الإنترنت. سنحاول مجددًا تلقائيًا.";
    } else if (e.code === "script_load_failed") {
      info.title = "تعذر تحميل المشغل";
      info.message = e.message || "تأكد من رفع ملفات المشغل كاملة.";
    } else if (e.kind === "drm") {
      info.title = "تعذر فتح المحتوى المحمي";
      info.message = "فشل الحصول على ترخيص DRM. قد لا يدعم هذا الجهاز نظام الحماية المستخدم.";
    } else if (e.kind === "network" || e.kind === "manifest") {
      if (status === 401 || status === 403) {
        info.title = "رابط البث مرفوض";
        info.message = "خادم البث رفض الطلب (" + status + "). قد يكون الرابط منتهي الصلاحية أو مقيدًا بنطاق آخر.";
      } else if (status === 404 || status === 410) {
        info.title = "البث متوقف حاليًا";
        info.message = "لم يُعثر على ملف البث (" + status + "). ربما توقفت القناة مؤقتًا.";
      } else if (S.source && S.source.upgradedFromHttp) {
        info.title = "رابط البث غير آمن";
        info.message = "رابط القناة يستخدم HTTP بينما الصفحة HTTPS، والمتصفح يمنع ذلك. استخدم رابط HTTPS للقناة.";
      } else {
        info.title = "تعذر الوصول لخادم البث";
        info.message = "الاتصال بخادم البث ضعيف أو مقطوع، أو أن الخادم لا يسمح بالوصول (CORS).";
      }
    } else if (e.kind === "media") {
      info.title = "مشكلة في فك ترميز البث";
      info.message = "نحاول التشغيل بجودة أو محرك يناسب هذا الجهاز.";
    } else if (e.code === "STALL") {
      info.title = "توقف البث";
      info.message = "توقفت الصورة، نعيد تحميل البث.";
    } else if (e.code === "decrypt_failed" || e.code === "bad_envelope" || e.code === "invalid_stream") {
      info.title = "بيانات القناة غير صالحة";
      info.message = e.message || "تعذر قراءة بيانات القناة.";
    }
    var parts = [];
    if (e.code) parts.push("code=" + e.code);
    if (e.engine) parts.push("engine=" + e.engine);
    if (e.engineCode !== undefined) parts.push("engineCode=" + e.engineCode);
    if (status) parts.push("http=" + status);
    if (e.message) parts.push("message=" + e.message);
    parts.push("ua=" + UA);
    parts.push("v=" + VERSION);
    info.detail = parts.join("\n");
    return info;
  }

  function isNetworkError(error) {
    var e = error || {};
    return e.kind === "network" || e.kind === "manifest" || e.code === "timeout" || e.code === "network" || /^http_/.test(String(e.code || ""));
  }

  function handleFatal(error, where) {
    if (S.destroyed) return;
    log("fatal", where, error);
    /* النسخة المكيّفة (SDR / بدون H.265) لم تعمل قبل أول تشغيل: نرجع لرابط السيرفر الأصلي مرة واحدة. */
    if (!S.everPlayed && !S.fallbackUsed && S.source && S.source.fallbackUrl) {
      S.fallbackUsed = true;
      log("adapted source failed, using original");
      destroyPlayer();
      start("fallback");
      return;
    }
    S.lastError = { error: error, at: now() };
    if (S.player) {
      var activeAtError = activeVideoTrack();
      S.failHeight = activeAtError && activeAtError.height || video.videoHeight || 0;
    }

    /*
     * أخطاء الشبكة أثناء التشغيل غالبًا مؤقتة (خصوصًا على شبكات Wi-Fi في التلفاز):
     * ننتظر قليلًا ثم نحاول إعادة التدفق بدون هدم المشغل، ولا نعيد التحميل الكامل
     * إلا إذا لم تتحرك الصورة.
     */
    if (where === "engine" && S.player && S.loaded && S.everPlayed && (error.kind === "network" || error.kind === "streaming" || error.kind === "manifest")) {
      if (S.netErrorTimer) return;
      var player = S.player;
      var at = now();
      showBanner("ضعف في الاتصال، جاري استعادة البث…");
      S.netErrorTimer = setTimeout(function () {
        S.netErrorTimer = null;
        if (S.player !== player) return;
        if (S.lastProgressAt > at + 1000 && !video.paused) {
          log("engine recovered by itself");
          hideBanner();
          return;
        }
        var retried = false;
        if (player.retryStreaming && now() - S.softRetryAt > 20000) {
          S.softRetryAt = now();
          try { retried = player.retryStreaming(); } catch (_) {}
        }
        if (!retried) { hardRecover(error); return; }
        log("soft retryStreaming");
        var softAt = now();
        S.netErrorTimer = setTimeout(function () {
          S.netErrorTimer = null;
          if (S.player !== player) return;
          if (S.lastProgressAt > softAt + 1000) { hideBanner(); return; }
          hardRecover(error);
        }, 8000);
      }, 4000);
      return;
    }
    hardRecover(error);
  }

  function hardRecover(error) {
    if (S.destroyed) return;
    var info = describeError(error);
    S.lastError = { error: error, info: info, at: now() };
    S.loadId += 1;
    clearTimeout(S.stableTimer);
    if (!S.live && isFinite(video.currentTime) && video.currentTime > 1) S.resumeAt = video.currentTime;
    var stepDown = isDecodeError(error) && lowerDecodeCap();
    if (!stepDown) S.attempts += 1;

    if (stepDown) {
      S.engineFailures = 0;
      log("retry same engine with lower quality");
    } else if (S.order.length > 1 && (error.engineSpecific || error.kind === "media" || S.engineFailures >= (isNetworkError(error) ? 3 : 1))) {
      S.engineIndex = (S.engineIndex + 1) % S.order.length;
      S.engineFailures = 0;
      log("switching engine to", S.order[S.engineIndex]);
    } else {
      S.engineFailures += 1;
    }

    var delay = stepDown ? 300 : BACKOFF[Math.max(0, Math.min(S.attempts - 1, BACKOFF.length - 1))];
    if (info.permanent) delay = Math.max(delay, S.attempts > 3 ? 60000 : 20000);
    if (error.code === "browser_unsupported") delay = 0;

    destroyPlayer();
    setBuffering(false);

    if (W.navigator.onLine === false) {
      S.waitingOnline = true;
      showDialog({ title: "لا يوجد اتصال بالإنترنت", message: "سنعاود تشغيل البث تلقائيًا فور عودة الاتصال.", icon: "wifiOff", code: info.detail, retryAt: now() + 1 });
      return;
    }

    var quiet = S.everPlayed && S.attempts <= 3 && !info.permanent;
    if (quiet) {
      setLoading(false);
      setBuffering(true);
      showBanner("انقطع البث، جاري إعادة الاتصال… (" + S.attempts + ")");
    } else if (!S.everPlayed && S.attempts <= 2 && !info.permanent) {
      setLoading(true, "جاري إعادة الاتصال", "المحاولة " + (S.attempts + 1));
    } else {
      showDialog({ title: info.title, message: info.message, icon: info.icon, code: info.detail, retryAt: delay ? now() + delay : 0, retry: true });
    }
    if (!delay) return;
    S.recoverAt = now() + delay;
    S.recoverTimer = setTimeout(function () {
      S.recoverTimer = null;
      start("recover");
    }, delay);
  }

  function manualRetry() {
    if (S.loaded && !S.live && isFinite(video.currentTime) && video.currentTime > 1) S.resumeAt = video.currentTime;
    S.attempts = 0;
    S.engineFailures = 0;
    S.waitingOnline = false;
    S.userPaused = false;
    hideDialog();
    hideBanner();
    clearTimeout(S.recoverTimer);
    S.recoverTimer = null;
    start("manual");
  }

  function markStable() {
    clearTimeout(S.stableTimer);
    S.stableTimer = setTimeout(function () {
      if (S.attempts) log("playback stable, reset attempts");
      S.attempts = 0;
      S.engineFailures = 0;
    }, 20000);
  }

  /* ================================================================ */
  /* Watchdog (stalls on TVs)                                         */
  /* ================================================================ */
  function nudge() {
    var t = video.currentTime;
    var b = video.buffered;
    try {
      for (var i = 0; i < b.length; i += 1) {
        var startAt = b.start(i);
        if (startAt > t + 0.01 && startAt - t < 8) {
          setTime(startAt + 0.1);
          log("nudge over gap", t, "->", startAt);
          return;
        }
      }
      setTime(t + 0.15);
    } catch (_) {}
    log("nudge +0.15");
  }
  function watchdog() {
    if (!S.player || !S.loaded || S.destroyed) return;
    var t = now();
    if (video.paused || video.ended || D.hidden || video.readyState === 0 && !S.everPlayed && t - S.lastProgressAt < 30000) {
      S.lastProgressAt = t;
      S.lastTime = video.currentTime;
      S.stallStage = 0;
      return;
    }
    var ct = video.currentTime;
    if (Math.abs(ct - S.lastTime) > 0.04) {
      S.lastTime = ct;
      S.lastProgressAt = t;
      if (S.stallStage) log("recovered from stall");
      S.stallStage = 0;
      if (!hasClass(ui.banner, "is-hidden") && !S.recoverTimer) hideBanner();
      return;
    }
    var stuck = t - S.lastProgressAt;
    var limit = S.everPlayed ? 26000 : 40000;
    if (stuck > 6000 && S.stallStage < 1) {
      S.stallStage = 1;
      nudge();
    } else if (stuck > 13000 && S.stallStage < 2) {
      S.stallStage = 2;
      if (S.live) positionAtLive(false); else nudge();
      if (S.everPlayed) showBanner("البث بطيء، نحاول استعادته…");
    } else if (stuck > limit && S.stallStage < 3) {
      S.stallStage = 3;
      handleFatal(makeError("STALL", "", { kind: "stall" }), "watchdog");
      return;
    }
    if (S.live && S.player.seekRange) {
      var range = S.player.seekRange();
      if (range && isFinite(range.start) && ct < range.start - 0.5 && range.end > range.start) {
        log("fell behind live window");
        positionAtLive(false);
      }
    }
  }

  /* بعد أي توقف يزيد التأخير عن البث؛ نعود لتأخير المصدر بتسريع خفيف غير ملحوظ (1.05×)
     ما دام المخزون كافيًا. لا يعمل على شاشات التلفاز ولا عند فتح البث بدون قفل.
     إذا تأخرنا كثيرًا (+10 ث، مثل الرجوع للتطبيق من الخلفية) نقفز مباشرة لنقطة البث على كل الأجهزة. */
  function liveCatchUp() {
    var want = 1;
    if (S.live && S.loaded && S.everPlayed && !video.paused && liveLocked() && !video.seeking &&
        edgeLatency() > liveTargetLatency() + (isExternal() ? 30 : 10) && now() - (S.lastResyncAt || 0) > 8000) {
      S.lastResyncAt = now();
      S.latEma = 0;
      log("far behind live, resync", edgeLatency());
      positionAtLive(false);
      return;
    }
    if (S.live && S.loaded && S.everPlayed && !video.paused && !ENV.tv && liveLocked() && !isExternal()) {
      var lat = edgeLatency();
      var target = S.latencyTarget > 0 ? S.latencyTarget : LIVE_FINE_TARGET;
      var ahead = 0, bufferedEnd = 0;
      try {
        var b = video.buffered;
        for (var i = 0; i < b.length; i += 1) if (b.start(i) <= video.currentTime + 0.1 && b.end(i) >= video.currentTime) {
          bufferedEnd = b.end(i);
          ahead = bufferedEnd - video.currentTime;
        }
      } catch (_) {}
      /* متوسط متحرك: حافة hls.js تقفز بطول المقطع عند كل تحديث للقائمة. */
      S.latEma = S.latEma > 0 && Math.abs(S.latEma - lat) < 8 ? S.latEma * 0.85 + lat * 0.15 : lat;
      lat = S.latEma;

      /* في وضع «مباشر» نتقدم داخل البيانات المحمّلة فقط بعد تجاوز 18 ثانية،
         ولا نتجاوز نقطة تترك 15.75 ث أمام التشغيل. هذا يعمل أيضًا مع HLS الأصلي في iPhone. */
      if (S.latencyTarget === 0 && bufferedEnd > 0 && ahead > LIVE_FINE_TARGET + 2.25 && lat > LIVE_FINE_TARGET + 1 &&
          now() - (S.lastFineResyncAt || 0) > 10000) {
        var jump = Math.min(ahead - LIVE_FINE_TARGET, lat - LIVE_FINE_TARGET);
        if (jump > 1.25) {
          S.lastFineResyncAt = now();
          S.latEma = 0;
          S.catchingUp = 0;
          try { video.playbackRate = 1; } catch (_) {}
          log("trim live buffer", { ahead: ahead, latency: lat, jump: jump });
          setTime(Math.min(bufferedEnd - LIVE_FINE_TARGET, video.currentTime + jump));
          return;
        }
      }

      var minAhead = S.latencyTarget > 0 ? Math.min(5, target * 0.6) : LIVE_SAFE_BUFFER + 1.25;
      var keepAhead = S.latencyTarget > 0 ? Math.min(3, target * 0.4) : LIVE_SAFE_BUFFER + 0.35;
      /* لا نبطئ البث المباشر عن 1× مطلقًا؛ 0.95× كان يراكم التأخير مع مرور الوقت.
         نستخدم تسريعًا خفيفًا فقط عند الابتعاد خلف الحافة، ثم نعود مباشرة إلى 1×. */
      if (S.engine !== "native") {
        if (S.catchingUp > 0) want = lat > target + 0.3 && ahead > keepAhead ? 1.05 : 1;
        else if (lat > target + (S.latencyTarget > 0 ? 4 : 0.75) && ahead > minAhead) want = 1.05;
      }
    }
    S.catchingUp = want > 1 ? 1 : 0;
    if (video.playbackRate !== want && (want !== 1 || video.playbackRate > 0.9 && video.playbackRate < 1.1)) {
      try { video.playbackRate = want; } catch (_) {}
    }
  }

  function startTimers() {
    stopTimers();
    S.watchdogTimer = setInterval(watchdog, 1000);
    S.statsTimer = setInterval(function () {
      liveCatchUp();
      updateProgress();
      if (S.sheetPage === "info") renderInfoValues();
    }, 1000);
  }
  function stopTimers() {
    clearInterval(S.watchdogTimer);
    clearInterval(S.statsTimer);
    S.watchdogTimer = null;
    S.statsTimer = null;
  }

  /* ================================================================ */
  /* Tracks & capabilities                                            */
  /* ================================================================ */
  var tracksTimer = null;
  /* الصوت الأساسي: عربي (preferredAudioLanguage في الإعدادات). يُطبق مرة عند فتح البث، واختيار المستخدم يُحترم. */
  function langMatches(value, want) {
    var v = String(value || "").toLowerCase(), w = String(want || "").toLowerCase().split(/[-_]/)[0];
    if (!v || !w) return false;
    var base = v.split(/[-_ ]/)[0];
    var alias = { ar: "ara", ara: "ar", en: "eng", eng: "en", fr: "fra", fra: "fr" };
    return base === w || alias[base] === w || (w === "ar" || w === "ara") && /arab|عرب/.test(v);
  }
  function applyPreferredAudio() {
    if (!S.player || S.audioPrefApplied || S.userAudioChosen) return;
    var want = String(CFG.preferredAudioLanguage || "ar");
    if (!want || want === "none") { S.audioPrefApplied = true; return; }
    var tracks = getAudioTracks();
    if (tracks.length < 2) return;
    S.audioPrefApplied = true;
    var active = null, match = null;
    each(tracks, function (t) {
      if (t.active) active = t;
      if (!match && (langMatches(t.language, want) || langMatches(t.label, want))) match = t;
    });
    if (match && !(active && (langMatches(active.language, want) || langMatches(active.label, want)))) {
      try { S.player.selectAudioTrack(match, 0); } catch (_) {}
      log("preferred audio", want);
    }
  }
  function scheduleTracksUpdate() {
    clearTimeout(tracksTimer);
    tracksTimer = setTimeout(updateTracks, 60);
  }
  function uniqueBy(list, keyFn) {
    var seen = {}, out = [];
    each(list, function (item) {
      var key = keyFn(item);
      if (seen[key]) return;
      seen[key] = true;
      out.push(item);
    });
    return out;
  }
  function getVideoTracks() {
    var player = S.player;
    if (!player || !player.getVideoTracks) {
      if (player && player.getVariantTracks) {
        return uniqueBy(player.getVariantTracks().filter(function (t) { return t.height; }), function (t) { return t.height + "-" + (t.frameRate || 0); });
      }
      return [];
    }
    var tracks = [];
    try { tracks = player.getVideoTracks() || []; } catch (_) {}
    tracks = tracks.filter(function (t) { return t && t.height; });
    tracks = uniqueBy(tracks, function (t) { return t.height + "-" + Math.round(t.frameRate || 0); });
    tracks.sort(function (a, b) { return (b.height || 0) - (a.height || 0) || (b.frameRate || 0) - (a.frameRate || 0); });
    return tracks;
  }
  function activeVideoTrack() {
    var player = S.player;
    if (!player) return null;
    var list = [];
    try { list = player.getVideoTracks ? player.getVideoTracks() : []; } catch (_) {}
    for (var i = 0; i < list.length; i += 1) if (list[i].active) return list[i];
    return null;
  }
  function getAudioTracks() {
    var player = S.player;
    if (!player || !player.getAudioTracks) return [];
    var list = [];
    try { list = player.getAudioTracks() || []; } catch (_) {}
    return uniqueBy(list, function (t) { return [t.language, t.label, t.channelsCount, t.spatialAudio].join("|"); });
  }
  function getTextTracks() {
    var player = S.player;
    if (!player || !player.getTextTracks) return [];
    var list = [];
    try { list = player.getTextTracks() || []; } catch (_) {}
    return uniqueBy(list, function (t) { return [t.language, t.label, t.kind, t.forced, (t.roles || []).join(",")].join("|"); });
  }
  function captionsOn() {
    var tracks = getTextTracks();
    var active = false;
    each(tracks, function (t) { if (t.active) active = true; });
    if (!active) return false;
    try { if (S.player.isTextTrackVisible) return !!S.player.isTextTrackVisible(); } catch (_) {}
    return true;
  }
  function abrEnabled() {
    try { return S.player.getConfiguration().abr.enabled !== false; } catch (_) { return true; }
  }
  function languageName(lang, label, index) {
    var l = String(lang || label || "").toLowerCase();
    var base = l.replace("_", "-").split("-")[0];
    if (base === "ar" || base === "ara" || l === "arabic") return "العربية";
    if (base === "en" || base === "eng" || l === "english") return "الإنجليزية";
    if (base === "fr" || base === "fra" || base === "fre" || l === "french") return "الفرنسية";
    if (base === "es" || base === "spa") return "الإسبانية";
    if (base === "tr" || base === "tur") return "التركية";
    if (l === "mis" || l === "und" && /stadium|ambient/i.test(label || "")) return "صوت الملعب";
    return label || lang || "مسار " + (index + 1);
  }
  function qualityLabel(height) {
    if (!height) return "";
    if (height >= 2160) return "4K";
    if (height >= 1440) return "2K";
    if (height >= 720) return "HD";
    return "";
  }
  function updateTracks() {
    if (!S.player) return;
    applyPreferredAudio();
    var active = activeVideoTrack();
    var height = active && active.height || video.videoHeight || 0;
    var label = qualityLabel(height);
    ui.badge.textContent = label;
    show(ui.badge, !!label && S.loaded);
    var texts = getTextTracks();
    show(ui.captions, CFG.showCaptions !== false && texts.length > 0);
    ui.captions.setAttribute("aria-pressed", captionsOn() ? "true" : "false");
    if (S.sheetPage && S.sheetPage !== "info") renderSheet(S.sheetPage, true);
  }
  function updateCapabilityButtons() {
    var pipOk = CFG.showPictureInPicture !== false && !ENV.tv && ((D.pictureInPictureEnabled && typeof video.requestPictureInPicture === "function") || (typeof video.webkitSupportsPresentationMode === "function" && video.webkitSupportsPresentationMode("picture-in-picture")));
    show(ui.pip, !!pipOk);
    show(ui.airplay, airplaySupported() && (ENV.apple || S.airplayAvailable));
    show(ui.cast, CFG.showCast !== false && !ENV.tv && !!video.remote && typeof video.remote.prompt === "function" && S.engine !== "shaka" && !ENV.hasMSE);
    show(ui.fullscreen, !!(HOST.supported || ui.root.requestFullscreen || ui.root.webkitRequestFullscreen || ui.root.mozRequestFullScreen || ui.root.msRequestFullscreen || video.webkitEnterFullscreen));
  }

  function selectQuality(track) {
    var player = S.player;
    if (!player) return;
    if (track === "auto") {
      player.configure({ abr: { enabled: true } });
      snackbar("تم تفعيل الجودة التلقائية");
    } else {
      player.configure({ abr: { enabled: false } });
      try {
        if (player.selectVideoTrack) player.selectVideoTrack(track, true, 2);
        else if (player.selectVariantTrack) player.selectVariantTrack(track, true, 2);
      } catch (_) {}
      snackbar("الجودة " + track.height + "p");
    }
    scheduleTracksUpdate();
  }
  function toggleCaptions() {
    var player = S.player;
    if (!player) return;
    var texts = getTextTracks();
    if (captionsOn()) {
      try { player.selectTextTrack(null); } catch (_) {}
      if (player.setTextTrackVisibility) player.setTextTrackVisibility(false);
      snackbar("تم إيقاف الترجمة");
    } else if (texts.length) {
      var pick = texts[0];
      each(texts, function (t) { if (/^ar/i.test(t.language || "")) pick = t; });
      try { player.selectTextTrack(pick); } catch (_) {}
      if (player.setTextTrackVisibility) player.setTextTrackVisibility(true);
      snackbar("الترجمة: " + languageName(pick.language, pick.label, 0));
    }
    scheduleTracksUpdate();
  }

  /* ================================================================ */
  /* Progress / time                                                  */
  /* ================================================================ */
  function seekWindow() {
    var player = S.player;
    if (player && player.seekRange) {
      var r = null;
      try { r = player.seekRange(); } catch (_) {}
      if (r && isFinite(r.end) && r.end > r.start) return { start: r.start, end: r.end, duration: r.end - r.start };
    }
    var d = isFinite(video.duration) ? video.duration : 0;
    return { start: 0, end: d, duration: d };
  }
  function liveLatency() {
    if (!S.player || !S.live) return 0;
    var w = seekWindow();
    return Math.max(0, w.end - video.currentTime);
  }
  function edgeLatency() {
    if (!S.player || !S.live) return 0;
    var w = seekWindow();
    return Math.max(0, liveEdge(w) - video.currentTime);
  }
  function canSeek() {
    if (liveLocked()) return false;
    var w = seekWindow();
    return S.loaded && (!S.live ? w.duration > 0 : w.duration >= 60);
  }
  var scrubbing = false;
  function updateProgress() {
    var w = seekWindow();
    var seekable = canSeek();
    setClass(ui.root, "no-seek", !seekable);
    show(ui.back, seekable);
    show(ui.forward, seekable);
    var pct = w.duration ? clamp((video.currentTime - w.start) / w.duration * 100, 0, 100) : 0;
    if (scrubbing) pct = Number(ui.seek.value) / 10;
    else ui.seek.value = String(Math.round(pct * 10));
    ui.progressPlayed.style.width = pct + "%";
    ui.progressThumb.style.left = pct + "%";
    var buffered = 0;
    try {
      var b = video.buffered;
      for (var i = 0; i < b.length; i += 1) {
        if (b.start(i) <= video.currentTime + 0.5 && b.end(i) >= video.currentTime) buffered = (b.end(i) - w.start) / (w.duration || 1) * 100;
      }
    } catch (_) {}
    ui.progressBuffer.style.width = clamp(buffered, 0, 100) + "%";
    if (S.live) {
      var lat = liveLatency();
      var edgeGoal = S.latencyTarget > 0 ? S.latencyTarget : fineTarget();
      var atEdge = lat < edgeGoal + 1.25 || !seekable;
      show(ui.live, true);
      setClass(ui.live, "is-at-edge", atEdge);
      ui.live.setAttribute("aria-label", atEdge ? "بث مباشر" : "الانتقال إلى البث المباشر");
      ui.time.textContent = atEdge || !seekable ? "" : "−" + formatTime(lat);
      show(ui.time, !atEdge && seekable);
    } else {
      show(ui.live, false);
      show(ui.time, true);
      ui.time.textContent = formatTime(video.currentTime) + " / " + formatTime(w.duration);
    }
    if (scrubbing || hasClass(ui.progress, "is-focus")) updateTip(pct);
  }
  function updateTip(pct) {
    var w = seekWindow();
    var t = w.start + (pct / 100) * w.duration;
    ui.progressTip.style.left = pct + "%";
    ui.progressTip.textContent = S.live ? (w.end - t < 3 ? "مباشر" : "−" + formatTime(w.end - t)) : formatTime(t - w.start);
  }
  function seekToPercent(pct) {
    var w = seekWindow();
    if (!w.duration) return;
    var target = w.start + clamp(pct, 0, 100) / 100 * w.duration;
    try { setTime(target); } catch (_) {}
    if (S.live) S.latencyTarget = Math.max(0, w.end - target);
  }
  function seekBy(seconds) {
    if (!S.player || !canSeek()) return false;
    var w = seekWindow();
    var target = clamp(video.currentTime + seconds, w.start + (S.live ? 1 : 0), w.end - (S.live ? 0 : 0.25));
    try { setTime(target); } catch (_) {}
    if (S.live) S.latencyTarget = Math.max(0, w.end - target);
    updateProgress();
    return true;
  }

  /* ================================================================ */
  /* Play / volume UI                                                 */
  /* ================================================================ */
  function updatePlayState() {
    var paused = video.paused;
    setIcon(ui.play.querySelector(".mp-ico"), paused ? "play" : "pause");
    ui.play.setAttribute("aria-label", paused ? "تشغيل" : "إيقاف مؤقت");
    var showFab = paused && S.loaded && !dialogVisible() && !hasClass(ui.root, "is-loading") && (S.userPaused || S.autoplayBlocked);
    show(ui.bigPlay, showFab);
    setClass(ui.root, "show-fab", showFab);
    if (showFab && !S.everPlayed) setPosterStatus("اضغط للمشاهدة");
    if (paused) setBuffering(false);
  }
  function updateVolumeUI() {
    var muted = video.muted || video.volume === 0;
    var level = muted ? 0 : video.volume;
    setIcon(ui.mute.querySelector(".mp-ico"), muted ? "volumeOff" : level < 0.5 ? "volumeDown" : "volumeUp");
    ui.mute.setAttribute("aria-label", muted ? "تشغيل الصوت" : "كتم الصوت");
    ui.volume.value = String(level);
    ui.volumeLevel.style.width = Math.round(level * 100) + "%";
    updateUnmuteChip();
  }
  function updateUnmuteChip() {
    show(ui.unmute, !!(S.autoMuted && video.muted && !video.paused && S.everPlayed));
  }
  function toggleMute() {
    S.autoMuted = false;
    S.userMutedExplicit = true;
    if (video.muted || video.volume === 0) {
      video.muted = false;
      video.removeAttribute("muted");
      if (video.volume === 0) video.volume = 0.6;
      S.userUnmuted = true;
    } else {
      video.muted = true;
    }
    storageSet("majed-player-muted", video.muted ? "1" : "0");
    updateVolumeUI();
  }
  function unmute() {
    S.autoMuted = false;
    S.userUnmuted = true;
    video.muted = false;
    video.removeAttribute("muted");
    if (video.volume === 0) video.volume = 0.7;
    storageSet("majed-player-muted", "0");
    updateVolumeUI();
    if (video.paused) userPlay();
  }
  function changeVolume(delta) {
    var v = clamp((video.muted ? 0 : video.volume) + delta, 0, 1);
    video.volume = v;
    video.muted = v === 0;
    S.autoMuted = false;
    if (!video.muted) S.userUnmuted = true;
    storageSet("majed-player-volume", String(v));
    updateVolumeUI();
    snackbar("الصوت " + Math.round(v * 100) + "%", 1200);
  }

  /* ================================================================ */
  /* Fit / fullscreen / pip / cast                                    */
  /* ================================================================ */
  function applyFit(fit, announce) {
    S.fit = FITS.indexOf(fit) >= 0 ? fit : "contain";
    each(FITS, function (f) { setClass(ui.root, "fit-" + f, f === S.fit); });
    storageSet("majed-player-fit", S.fit);
    if (announce) snackbar(FIT_LABELS[S.fit]);
  }
  function cycleFit() {
    applyFit(FITS[(FITS.indexOf(S.fit) + 1) % FITS.length], true);
  }
  /* جسر ملء الشاشة مع الصفحة المضيفة (قالب بلوجر):
     إذا كان المشغل داخل iframe لا يسمح بملء الشاشة (بدون allowfullscreen، أو متصفح تلفاز/بلايستيشن
     بلا Fullscreen API) نطلب من الصفحة المضيفة تكبير إطار المشغل نفسه. */
  var FRAMED = (function () { try { return W.self !== W.top; } catch (_) { return true; } })();
  var HOST = { supported: false, active: false };
  function hostPost(type) {
    if (!FRAMED || !W.parent || !W.parent.postMessage) return;
    try { W.parent.postMessage({ source: "majed-player", type: type }, "*"); } catch (_) {}
  }
  function onHostMessage(e) {
    if (!FRAMED || e.source !== W.parent) return;
    var data = e.data;
    if (!data || typeof data !== "object" || data.source !== "mk-host") return;
    if (data.type === "fs-support") {
      HOST.supported = true;
      updateCapabilityButtons();
    } else if (data.type === "fs-state") {
      HOST.supported = true;
      HOST.active = !!data.active;
      onFullscreenChange();
    }
  }
  function nativeFullscreenAllowed() {
    var el = ui.root;
    var req = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen;
    if (!req) return false;
    var enabled = D.fullscreenEnabled;
    if (enabled === undefined) enabled = D.webkitFullscreenEnabled;
    if (enabled === undefined) enabled = D.mozFullScreenEnabled;
    if (enabled === undefined) enabled = D.msFullscreenEnabled;
    return enabled !== false;
  }
  function fullscreenElement() {
    return D.fullscreenElement || D.webkitFullscreenElement || D.mozFullScreenElement || D.msFullscreenElement || (video.webkitDisplayingFullscreen ? video : null);
  }
  function toggleFullscreen() {
    var el = ui.root;
    try {
      if (HOST.active) { hostPost("fs-exit"); return; }
      if (fullscreenElement()) {
        var exit = D.exitFullscreen || D.webkitExitFullscreen || D.mozCancelFullScreen || D.msExitFullscreen;
        if (exit) exit.call(D);
        else if (video.webkitExitFullscreen) video.webkitExitFullscreen();
        return;
      }
      var req = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen;
      var result;
      var fallback = function () {
        if (ENV.ios && video.webkitEnterFullscreen) { try { video.webkitEnterFullscreen(); return; } catch (_) {} }
        if (HOST.supported) { hostPost("fs-enter"); return; }
        if (video.webkitEnterFullscreen) { try { video.webkitEnterFullscreen(); return; } catch (_) {} }
        snackbar("ملء الشاشة غير متاح على هذا الجهاز");
      };
      if (req && nativeFullscreenAllowed()) {
        try { result = req.call(el, { navigationUI: "hide" }); } catch (_) {
          try { result = req.call(el); } catch (__) { fallback(); return; }
        }
      } else {
        fallback();
        return;
      }
      var lock = function () {
        if (CFG.lockLandscapeOnFullscreen && W.screen && screen.orientation && screen.orientation.lock && ENV.mobile) {
          try { screen.orientation.lock("landscape")["catch"](noop); } catch (_) {}
        }
      };
      if (result && result.then) {
        result.then(lock, fallback);
        /* majed-vip: بعض المتصفحات (شاشات / متصفحات مدمجة) تتجاهل الطلب بدون خطأ */
        setTimeout(function () { if (!fullscreenElement() && !HOST.active) fallback(); }, 700);
      }
      else {
        /* المتصفحات القديمة (webkit) لا تعيد Promise ولا ترمي خطأ عند الرفض */
        setTimeout(function () { if (!fullscreenElement() && !HOST.active) fallback(); }, 350);
        lock();
      }
    } catch (_) {
      snackbar("تعذر فتح ملء الشاشة");
    }
  }
  function onFullscreenChange() {
    var fs = !!fullscreenElement() || HOST.active;
    setClass(ui.root, "is-fullscreen", fs);
    setIcon(ui.fullscreen.querySelector(".mp-ico"), fs ? "fullscreenExit" : "fullscreen");
    ui.fullscreen.setAttribute("aria-label", fs ? "إنهاء ملء الشاشة" : "ملء الشاشة");
  }
  function togglePip() {
    try {
      if (D.pictureInPictureElement) { D.exitPictureInPicture(); return; }
      if (video.requestPictureInPicture) {
        var p = video.requestPictureInPicture();
        if (p && p["catch"]) p["catch"](function () { snackbar("الصورة داخل صورة غير متاحة الآن"); });
        return;
      }
      if (video.webkitSetPresentationMode) {
        video.webkitSetPresentationMode(video.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture");
      }
    } catch (_) {
      snackbar("الصورة داخل صورة غير متاحة الآن");
    }
  }
  function airplaySupported() {
    return CFG.showAirPlay !== false && !!W.WebKitPlaybackTargetAvailabilityEvent && typeof video.webkitShowPlaybackTargetPicker === "function";
  }
  function onWirelessChange() {
    var wireless = !!video.webkitCurrentPlaybackTargetIsWireless;
    setClass(ui.root, "is-airplay", wireless);
    show($("airplayScreen"), wireless);
    ui.airplay.setAttribute("aria-pressed", wireless ? "true" : "false");
    if (wireless) snackbar("يتم العرض على الشاشة عبر AirPlay");
  }
  function showAirplay() {
    if (typeof video.webkitShowPlaybackTargetPicker === "function") video.webkitShowPlaybackTargetPicker();
  }
  function showCast() {
    try {
      var p = video.remote.prompt();
      if (p && p["catch"]) p["catch"](function () { snackbar("لم يتم اختيار شاشة"); });
    } catch (_) { snackbar("الإرسال غير متاح"); }
  }

  /* ================================================================ */
  /* Controls visibility                                              */
  /* ================================================================ */
  function controlsVisible() { return hasClass(ui.root, "is-ui"); }
  function showControls(keepFocus) {
    setClass(ui.root, "is-ui", true);
    setClass(ui.root, "mp-hide-cursor", false);
    scheduleHide();
    if (keepFocus && isKeyboardMode() && !ui.controls.contains(D.activeElement)) focusEl(ui.play);
  }
  function hideControls(force) {
    if (!force && (video.paused || S.sheetPage || dialogVisible() || scrubbing)) return;
    clearTimeout(S.hideTimer);
    setClass(ui.root, "is-ui", false);
    setClass(ui.root, "mp-hide-cursor", !ENV.touch);
    if (ui.controls.contains(D.activeElement) || ui.root.querySelector(".mp-top").contains(D.activeElement)) {
      try { D.activeElement.blur(); } catch (_) {}
      try { ui.root.focus(); } catch (_) {}
    }
    setClass(ui.volumeWrap, "is-active", false);
  }
  function scheduleHide() {
    clearTimeout(S.hideTimer);
    S.hideTimer = setTimeout(function () { hideControls(false); }, ENV.tv ? 5000 : 3200);
  }

  /* ================================================================ */
  /* Settings sheet                                                   */
  /* ================================================================ */
  function item(opts) {
    var b = D.createElement("button");
    b.type = "button";
    b.className = "mp-item" + (opts.selected ? " is-selected" : "");
    b.setAttribute("role", opts.radio ? "menuitemradio" : "menuitem");
    if (opts.radio) b.setAttribute("aria-checked", opts.selected ? "true" : "false");
    var html = "";
    if (opts.icon) html += '<span class="mp-item-lead">' + icon(opts.icon) + "</span>";
    else if (opts.radio) html += '<span class="mp-item-lead"><span class="mp-radio"></span></span>';
    html += '<span class="mp-item-text"><strong></strong>' + (opts.sub ? "<small></small>" : "") + "</span>";
    if (opts.value !== undefined || opts.chevron) html += '<span class="mp-item-trail"><span class="mp-item-value"></span>' + (opts.chevron ? icon("chevron", "mp-chev") : "") + "</span>";
    b.innerHTML = html;
    var strong = b.querySelector("strong");
    strong.textContent = opts.label;
    if (opts.tag) {
      var tag = D.createElement("span");
      tag.className = "mp-tag";
      tag.textContent = opts.tag;
      strong.appendChild(tag);
    }
    if (opts.sub) b.querySelector("small").textContent = opts.sub;
    if (opts.value !== undefined) b.querySelector(".mp-item-value").textContent = opts.value;
    b.addEventListener("click", function (event) {
      event.stopPropagation();
      opts.onClick();
    });
    return b;
  }
  function clearNode(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  function currentQualityText() {
    if (!S.player) return "—";
    var active = activeVideoTrack();
    var h = active && active.height || video.videoHeight;
    if (abrEnabled()) return "تلقائي" + (h ? " (" + h + "p)" : "");
    return h ? h + "p" : "—";
  }
  function renderSheet(page, keepFocus) {
    var body = ui.sheetBody;
    var focusedIndex = -1;
    if (keepFocus) {
      var items = body.querySelectorAll(".mp-item");
      for (var fi = 0; fi < items.length; fi += 1) if (items[fi] === D.activeElement) focusedIndex = fi;
    }
    clearNode(body);
    S.sheetPage = page;
    show(ui.sheetBack, page !== "main");
    var titles = { main: "الإعدادات", quality: "جودة العرض", audio: "المسار الصوتي", captions: "الترجمة", latency: "تأخير البث", fit: "حجم الصورة", info: "معلومات البث", tv: "العرض على الشاشة" };
    ui.sheetTitle.textContent = titles[page] || "الإعدادات";

    if (page === "main") {
      body.appendChild(item({ icon: "hd", label: "الجودة", value: currentQualityText(), chevron: true, onClick: function () { openSheet("quality"); } }));
      var audios = getAudioTracks();
      if (CFG.showAudioTracks !== false && audios.length > 1) {
        var activeAudio = "—";
        each(audios, function (t, i) { if (t.active) activeAudio = languageName(t.language, t.label, i); });
        body.appendChild(item({ icon: "audio", label: "الصوت", value: activeAudio, chevron: true, onClick: function () { openSheet("audio"); } }));
      }
      var texts = getTextTracks();
      if (CFG.showCaptions !== false && texts.length) {
        var activeText = "إيقاف";
        if (captionsOn()) each(texts, function (t, i) { if (t.active) activeText = languageName(t.language, t.label, i); });
        body.appendChild(item({ icon: "cc", label: "الترجمة", value: activeText, chevron: true, onClick: function () { openSheet("captions"); } }));
      }
      if (S.live && !liveLocked() && CFG.showLatency !== false && seekWindow().duration > 30) {
        body.appendChild(item({ icon: "speed", label: "تأخير البث", value: S.latencyTarget ? S.latencyTarget + " ث" : "مباشر", chevron: true, onClick: function () { openSheet("latency"); } }));
      }
      body.appendChild(item({ icon: "aspect", label: "حجم الصورة", value: FIT_LABELS[S.fit], chevron: true, onClick: function () { openSheet("fit"); } }));
      if (!ENV.tv) body.appendChild(item({ icon: "tv", label: "العرض على الشاشة", value: ENV.apple ? "AirPlay" : "", chevron: true, onClick: function () { openSheet("tv"); } }));
      if (CFG.showStats !== false) body.appendChild(item({ icon: "info", label: "معلومات البث", chevron: true, onClick: function () { openSheet("info"); } }));
      body.appendChild(item({ icon: "refresh", label: "إعادة تحميل البث", sub: "استخدمه إذا تجمدت الصورة", onClick: function () { closeSheet(); manualRetry(); } }));
    } else if (page === "quality") {
      var auto = abrEnabled();
      var active = activeVideoTrack();
      body.appendChild(item({ radio: true, selected: auto, label: "تلقائي", sub: "موصى به · حسب سرعة الاتصال" + (auto && active && active.height ? " · " + active.height + "p" : ""), onClick: function () { selectQuality("auto"); closeSheet(); } }));
      each(getVideoTracks(), function (t) {
        var sub = [];
        if (t.bandwidth) sub.push(mbps(t.bandwidth));
        if (t.hdr) sub.push(String(t.hdr).toUpperCase());
        body.appendChild(item({ radio: true, selected: !auto && !!t.active, label: t.height + "p", tag: qualityLabel(t.height), sub: sub.join(" · "), onClick: function () { selectQuality(t); closeSheet(); } }));
      });
    } else if (page === "audio") {
      each(getAudioTracks(), function (t, i) {
        var name = languageName(t.language, t.label, i);
        var sub = [];
        if (t.label && t.label !== name) sub.push(t.label);
        if (t.channelsCount) sub.push(t.channelsCount + "ch");
        if (t.spatialAudio) sub.push("Spatial");
        body.appendChild(item({ radio: true, selected: !!t.active, label: name, sub: sub.join(" · ") || "صوت", onClick: function () {
          S.userAudioChosen = true;
          try { S.player.selectAudioTrack(t, 2); } catch (_) {}
          snackbar("الصوت: " + name);
          closeSheet();
          scheduleTracksUpdate();
        } }));
      });
    } else if (page === "captions") {
      var list = getTextTracks();
      var anyActive = captionsOn();
      body.appendChild(item({ radio: true, selected: !anyActive, label: "إيقاف", sub: "بدون ترجمة", onClick: function () {
        try { S.player.selectTextTrack(null); } catch (_) {}
        if (S.player.setTextTrackVisibility) S.player.setTextTrackVisibility(false);
        snackbar("تم إيقاف الترجمة");
        closeSheet();
        scheduleTracksUpdate();
      } }));
      each(list, function (t, i) {
        var name = languageName(t.language, t.label, i);
        body.appendChild(item({ radio: true, selected: anyActive && !!t.active, label: name, sub: [t.label && t.label !== name ? t.label : "", t.forced ? "إجبارية" : ""].join(" ").replace(/^\s+|\s+$/g, "") || "ترجمة", onClick: function () {
          S.player.selectTextTrack(t);
          if (S.player.setTextTrackVisibility) S.player.setTextTrackVisibility(true);
          snackbar("الترجمة: " + name);
          closeSheet();
          scheduleTracksUpdate();
        } }));
      });
    } else if (page === "latency") {
      each([[LIVE_FAST_TARGET, "مباشر سريع", "تأخير 9 ثوانٍ — قد يحصل تقطيع"], [0, "مباشر آمن", "مخزون 15 ثانية"], [15, "متوازن", "تأخير 15 ثانية"], [25, "ثابت", "تأخير 25 ثانية للاتصال الضعيف"]], function (opt) {
        body.appendChild(item({ radio: true, selected: S.latencyTarget === opt[0], label: opt[1], sub: opt[2], onClick: function () {
          if (opt[0] === 0) goLive();
          else if (opt[0] === LIVE_FAST_TARGET) { goFastLive(); closeSheet(); return; }
          else {
            S.latencyTarget = opt[0];
            positionAtLive(false);
          }
          snackbar(opt[0] ? "تأخير البث " + opt[0] + " ثانية" : "أقل تأخير مباشر");
          closeSheet();
        } }));
      });
    } else if (page === "fit") {
      each(FITS, function (f) {
        body.appendChild(item({ radio: true, selected: S.fit === f, label: FIT_LABELS[f], sub: f === "contain" ? "عرض الصورة كاملة" : f === "cover" ? "ملء الشاشة مع قص الأطراف" : "تمديد الصورة لتملأ الشاشة", onClick: function () { applyFit(f, true); closeSheet(); } }));
      });
    } else if (page === "tv") {
      if (airplaySupported()) {
        body.appendChild(item({ icon: "airplay", label: "AirPlay", sub: "اختر Apple TV أو تلفازًا يدعم AirPlay — يُرسل الصوت والصورة", onClick: function () { closeSheet(); showAirplay(); } }));
      }
      if (video.remote && typeof video.remote.prompt === "function" && S.engine === "native") {
        body.appendChild(item({ icon: "cast", label: "إرسال إلى جهاز", sub: "Chromecast والشاشات المتوافقة", onClick: function () { closeSheet(); showCast(); } }));
      }
      var guide = D.createElement("div");
      guide.className = "mp-guide";
      guide.innerHTML = '<div class="mp-guide-row"><span class="mp-guide-ico">' + icon("phone") + '</span><span><strong>iPhone و iPad</strong><small>افتح مركز التحكم ← انعكاس الشاشة ← اختر التلفاز. أو اضغط زر AirPlay في المشغل.</small></span></div>' +
        '<div class="mp-guide-row"><span class="mp-guide-ico">' + icon("cast") + '</span><span><strong>Android</strong><small>اسحب الإشعارات ← بث الشاشة / Smart View ← اختر التلفاز.</small></span></div>';
      body.appendChild(guide);
    } else if (page === "info") {
      var dl = D.createElement("dl");
      dl.className = "mp-stats";
      dl.id = "statsList";
      each([["health", "حالة الاتصال"], ["res", "الدقة"], ["buffer", "المخزون المتاح"], ["latency", "التأخير عن البث"], ["bitrate", "استهلاك البث"], ["bandwidth", "سرعة اتصالك"], ["data", "البيانات المستهلكة"]], function (row) {
        var div = D.createElement("div");
        var dt = D.createElement("dt");
        var dd = D.createElement("dd");
        dt.textContent = row[1];
        dd.id = "stat-" + row[0];
        dd.textContent = "—";
        div.appendChild(dt);
        div.appendChild(dd);
        dl.appendChild(div);
      });
      body.appendChild(dl);
      renderInfoValues();
    }
    var buttons = body.querySelectorAll(".mp-item");
    if (isKeyboardMode()) {
      var target = focusedIndex >= 0 && buttons[focusedIndex] ? buttons[focusedIndex] : null;
      if (!target) {
        for (var bi = 0; bi < buttons.length; bi += 1) if (hasClass(buttons[bi], "is-selected")) { target = buttons[bi]; break; }
      }
      focusEl(target || buttons[0] || ui.sheetClose);
    }
  }
  function renderInfoValues() {
    var set = function (key, value) { var el = $("stat-" + key); if (el) el.textContent = value; };
    var player = S.player;
    var stats = {};
    try { stats = player && player.getStats ? player.getStats() : {}; } catch (_) {}
    var w = stats.width || video.videoWidth, h = stats.height || video.videoHeight;
    set("res", w && h ? h + "p" + (qualityLabel(h) ? " " + qualityLabel(h) : "") : "—");
    set("bitrate", stats.streamBandwidth ? mbps(stats.streamBandwidth) : "تلقائي");
    set("bandwidth", stats.estimatedBandwidth ? mbps(stats.estimatedBandwidth) : "—");
    var ahead = 0;
    try {
      for (var i = 0; i < video.buffered.length; i += 1) {
        if (video.buffered.start(i) <= video.currentTime + 0.05 && video.currentTime <= video.buffered.end(i)) ahead = video.buffered.end(i) - video.currentTime;
      }
    } catch (_) {}
    set("buffer", ahead.toFixed(1) + " ث");
    set("latency", S.live ? (function (l) { return isFinite(l) && l > 0 ? l.toFixed(1) + " ث" : "—"; })(edgeLatency()) : "—");
    var bytes = Number(stats.bytesDownloaded) || 0;
    set("data", bytes > 0 ? (bytes >= 1e9 ? "‎" + (bytes / 1e9).toFixed(2) + " GB" : "‎" + Math.round(bytes / 1e6) + " MB") : "—");
    var ratio = stats.streamBandwidth && stats.estimatedBandwidth ? stats.estimatedBandwidth / stats.streamBandwidth : 0;
    var health = video.paused ? "متوقف" : (ratio ? (ratio >= 2 && ahead >= 6 ? "ممتازة" : ratio >= 1.2 && ahead >= 3 ? "جيدة" : "ضعيفة") : (ahead >= 6 ? "ممتازة" : ahead >= 2 ? "جيدة" : "ضعيفة"));
    var el = $("stat-health");
    if (el) {
      el.textContent = health;
      el.className = "mp-health mp-health-" + (health === "ممتازة" ? "good" : health === "جيدة" ? "ok" : health === "ضعيفة" ? "bad" : "idle");
    }
  }
  function mbps(bps) {
    var v = Number(bps) / 1e6;
    // ‎ يمنع انعكاس الرقم والوحدة داخل الواجهة العربية
    return "‎" + (v >= 10 ? Math.round(v) : v.toFixed(1)) + " Mbps";
  }
  function openSheet(page) {
    if (!S.sheetPage) S.menuReturnFocus = D.activeElement;
    show(ui.sheet, true);
    ui.settings.setAttribute("aria-expanded", "true");
    renderSheet(page || "main");
    clearTimeout(S.hideTimer);
    setClass(ui.root, "is-ui", true);
  }
  function closeSheet() {
    if (!S.sheetPage) return;
    S.sheetPage = "";
    show(ui.sheet, false);
    ui.settings.setAttribute("aria-expanded", "false");
    clearNode(ui.sheetBody);
    if (isKeyboardMode()) focusEl(ui.settings);
    scheduleHide();
  }
  function sheetBack() {
    if (S.sheetPage && S.sheetPage !== "main") renderSheet("main");
    else closeSheet();
  }

  /* ================================================================ */
  /* Keyboard / TV remote / D-pad spatial navigation                  */
  /* ================================================================ */
  function isKeyboardMode() { return hasClass(ui.root, "kbd"); }
  function setKeyboardMode(on) { setClass(ui.root, "kbd", on); }
  function focusEl(el) {
    if (!el) return;
    try { el.focus(); } catch (_) {}
    syncFocusClasses();
  }
  var focusedEl = null;
  function syncFocusClasses() {
    var active = D.activeElement;
    if (focusedEl && focusedEl !== active) setClass(focusedEl, "mp-focus", false);
    focusedEl = active && active !== D.body && ui.root.contains(active) ? active : null;
    if (focusedEl) setClass(focusedEl, "mp-focus", true);
    setClass(ui.progress, "is-focus", D.activeElement === ui.seek);
    setClass(closest(ui.volume, ".mp-volume-slider"), "is-focus", D.activeElement === ui.volume);
    if (D.activeElement === ui.seek) updateTip(Number(ui.seek.value) / 10);
  }
  function isVisible(el) {
    if (!el || el.disabled) return false;
    if (closest(el, ".is-hidden")) return false;
    if (W.getComputedStyle && getComputedStyle(el).visibility === "hidden") return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function focusScope() {
    if (dialogVisible()) return ui.dialog;
    if (S.sheetPage) return ui.sheet;
    return ui.controls;
  }
  function focusables(scope) {
    var out = [];
    each(scope.querySelectorAll("button, input[type=range]"), function (el) { if (isVisible(el)) out.push(el); });
    if (scope === ui.controls && isVisible(ui.unmute)) out.push(ui.unmute);
    return out;
  }
  function moveFocus(dir) {
    var scope = focusScope();
    var list = focusables(scope);
    if (!list.length) return false;
    var current = D.activeElement;
    if (list.indexOf(current) < 0) {
      var preferred = scope === ui.controls ? ui.play : scope === ui.dialog ? ui.retry : null;
      if (!preferred || list.indexOf(preferred) < 0) {
        preferred = list[0];
        each(list, function (el) { if (hasClass(el, "is-selected")) preferred = el; });
      }
      focusEl(preferred);
      return true;
    }
    var r0 = current.getBoundingClientRect();
    var cx = r0.left + r0.width / 2, cy = r0.top + r0.height / 2;
    var best = null, bestScore = Infinity;
    each(list, function (el) {
      if (el === current) return;
      var r = el.getBoundingClientRect();
      var x = r.left + r.width / 2, y = r.top + r.height / 2;
      var dx = x - cx, dy = y - cy;
      var primary, ortho;
      if (dir === "left") { if (r.right > r0.left + 2 && dx > -2) return; primary = -dx; ortho = Math.abs(dy); }
      else if (dir === "right") { if (r.left < r0.right - 2 && dx < 2) return; primary = dx; ortho = Math.abs(dy); }
      else if (dir === "up") { if (r.bottom > r0.top + 2 && dy > -2) return; primary = -dy; ortho = Math.abs(dx); }
      else { if (r.top < r0.bottom - 2 && dy < 2) return; primary = dy; ortho = Math.abs(dx); }
      if (primary <= 0) return;
      var score = primary + ortho * (dir === "left" || dir === "right" ? 4 : 0.6);
      if (score < bestScore) { bestScore = score; best = el; }
    });
    if (!best && scope === ui.sheet && (dir === "up" || dir === "down")) {
      var idx = list.indexOf(current);
      best = list[(idx + (dir === "down" ? 1 : -1) + list.length) % list.length];
    }
    if (best) {
      focusEl(best);
      if (scope === ui.sheet && best.scrollIntoView) {
        try { best.scrollIntoView({ block: "nearest" }); } catch (_) { best.scrollIntoView(false); }
      }
      return true;
    }
    return false;
  }

  function keyOf(e) {
    var k = e.key || "";
    var c = e.keyCode || e.which || 0;
    if (k === "ArrowLeft" || k === "Left" || c === 37) return "left";
    if (k === "ArrowRight" || k === "Right" || c === 39) return "right";
    if (k === "ArrowUp" || k === "Up" || c === 38) return "up";
    if (k === "ArrowDown" || k === "Down" || c === 40) return "down";
    if (k === "Enter" || c === 13 || c === 29443 || c === 65376) return "enter";
    if (k === " " || k === "Spacebar" || c === 32) return "space";
    if (k === "Escape" || k === "Esc" || k === "GoBack" || k === "BrowserBack" || k === "XF86Back" || c === 27 || c === 10009 || c === 461 || c === 166 || c === 196 || c === 8 && !closest(e.target, "input")) return "back";
    if (k === "MediaPlayPause" || c === 179 || c === 10252 || c === 463) return "playpause";
    if (k === "MediaPlay" || k === "Play" || c === 415 || c === 250) return "play";
    if (k === "MediaPause" || k === "Pause" || c === 19) return "pause";
    if (k === "MediaStop" || c === 413 || c === 178) return "stop";
    if (k === "MediaFastForward" || k === "FastFwd" || c === 417 || c === 228) return "ff";
    if (k === "MediaRewind" || k === "Rewind" || c === 412 || c === 227) return "rw";
    if (k === "ChannelUp" || c === 427 || c === 33) return "chup";
    if (k === "ChannelDown" || c === 428 || c === 34) return "chdown";
    if (e.ctrlKey || e.metaKey || e.altKey) return "";
    var lower = k.length === 1 ? k.toLowerCase() : "";
    if (!lower && c >= 65 && c <= 90) lower = String.fromCharCode(c).toLowerCase();
    if (lower === "k") return "space";
    if ("mfvcjl".indexOf(lower) >= 0 && lower) return lower;
    if (lower === "i") return "info";
    return "";
  }

  function volEdit(on) {
    S.volEdit = !!on;
    setClass(closest(ui.volume, ".mp-volume-slider"), "is-editing", S.volEdit);
    setClass(ui.volumeWrap, "is-active", S.volEdit || D.activeElement === ui.volume || D.activeElement === ui.mute);
    if (S.volEdit) snackbar("غيّر الصوت بالأسهم، واضغط OK للرجوع للأزرار");
  }
  function onKeyDown(e) {
    var k = keyOf(e);
    if (!k) return;
    var target = e.target;
    var arrows = k === "left" || k === "right" || k === "up" || k === "down";
    if (arrows || k === "enter") setKeyboardMode(true);

    if (k === "back") {
      if (S.volEdit) { e.preventDefault(); volEdit(false); return; }
      if (S.sheetPage) { e.preventDefault(); sheetBack(); return; }
      if (dialogVisible()) return;
      if (controlsVisible() && !video.paused && (ENV.tv || isKeyboardMode())) { e.preventDefault(); hideControls(true); return; }
      if ((fullscreenElement() || HOST.active) && k === "back" && e.keyCode !== 8) { e.preventDefault(); toggleFullscreen(); return; }
      /* على التلفاز: زر الرجوع يعيد التركيز لأزرار الصفحة المضيفة (السيرفرات) بدل أن يعلق داخل الإطار */
      if (FRAMED && HOST.supported && ENV.tv && e.keyCode !== 8) { e.preventDefault(); hostPost("back"); }
      return;
    }
    /* majed-vip: وضع تعديل الصوت يسبق كل شيء (حتى لو اختفت الأزرار) */
    if (S.volEdit && target === ui.volume) {
      if (arrows) { e.preventDefault(); changeVolume(k === "right" || k === "up" ? 0.05 : -0.05); showControls(true); return; }
      if (k === "enter" || k === "space") { e.preventDefault(); volEdit(false); showControls(true); return; }
    }
    if (k === "playpause") { e.preventDefault(); togglePlay(); showControls(); return; }
    if (k === "play") { e.preventDefault(); userPlay(); showControls(); return; }
    if (k === "pause" || k === "stop") { e.preventDefault(); S.userPaused = true; video.pause(); showControls(); return; }
    if (k === "ff") { e.preventDefault(); if (seekBy(30)) flashRipple(1); showControls(); return; }
    if (k === "rw") { e.preventDefault(); if (seekBy(-30)) flashRipple(-1); showControls(); return; }
    if (k === "chup" || k === "chdown") return;

    if (dialogVisible()) {
      if (arrows) { e.preventDefault(); moveFocus(k); }
      else if (k === "enter" || k === "space") {
        if (target && target.tagName === "BUTTON") { e.preventDefault(); target.click(); }
        else { e.preventDefault(); manualRetry(); }
      }
      return;
    }

    if (S.sheetPage) {
      if (arrows) {
        e.preventDefault();
        if (k === "right" && !moveFocus("right")) sheetBack();
        else if (k === "left") moveFocus("left");
        else moveFocus(k);
      } else if ((k === "enter" || k === "space") && target && target.tagName === "BUTTON") {
        e.preventDefault();
        target.click();
      }
      return;
    }

    if (!controlsVisible()) {
      if (k === "enter" || k === "up" || k === "down") {
        e.preventDefault();
        showControls(true);
        return;
      }
      if (k === "left" || k === "right") {
        e.preventDefault();
        var moved = seekBy(k === "right" ? 10 : -10);
        if (moved) flashRipple(k === "right" ? 1 : -1);
        showControls(!moved);
        return;
      }
    } else if (arrows || k === "enter") {
      scheduleHide();
    }

    if (target === ui.seek && (k === "left" || k === "right")) {
      e.preventDefault();
      seekBy(k === "right" ? 10 : -10);
      updateTip(Number(ui.seek.value) / 10);
      return;
    }
    /* majed-vip: الأسهم تنقل بين الأزرار؛ الصوت يتغير فقط بعد الضغط على OK فوق شريط الصوت */
    if (target === ui.volume) {
      if (S.volEdit) {
        if (arrows) { e.preventDefault(); changeVolume(k === "right" || k === "up" ? 0.05 : -0.05); return; }
        if (k === "enter" || k === "space") { e.preventDefault(); volEdit(false); return; }
      } else if (k === "enter" || k === "space") { e.preventDefault(); volEdit(true); return; }
    }
    if (arrows) {
      e.preventDefault();
      if (!moveFocus(k) && k === "down" && !ui.controls.contains(D.activeElement)) focusEl(ui.play);
      return;
    }
    if (k === "enter") {
      if (target && (target.tagName === "BUTTON" || target === ui.seek)) {
        e.preventDefault();
        if (target === ui.seek) togglePlay(); else target.click();
      } else {
        e.preventDefault();
        showControls(true);
      }
      return;
    }
    if (target && target.tagName === "INPUT" && target.type !== "range") return;
    if (k === "space") {
      if (target && target.tagName === "BUTTON" && isKeyboardMode()) return;
      e.preventDefault();
      togglePlay();
      showControls();
    } else if (k === "m") { toggleMute(); showControls(); }
    else if (k === "f") toggleFullscreen();
    else if (k === "v") cycleFit();
    else if (k === "c") toggleCaptions();
    else if (k === "j") { if (seekBy(-10)) flashRipple(-1); }
    else if (k === "l") { if (seekBy(10)) flashRipple(1); }
    else if (k === "info") { if (S.sheetPage === "info") closeSheet(); else openSheet("info"); }
  }

  /* ================================================================ */
  /* Pointer / touch                                                  */
  /* ================================================================ */
  var rippleTimers = {};
  function flashRipple(direction) {
    var el = direction > 0 ? ui.rippleFwd : ui.rippleBack;
    setClass(el, "is-active", true);
    clearTimeout(rippleTimers[direction]);
    rippleTimers[direction] = setTimeout(function () { setClass(el, "is-active", false); }, 450);
  }
  function isInteractive(target) {
    return !!closest(target, "button, input, .mp-sheet, .mp-dialog-card, .mp-controls, .mp-top");
  }
  function onStageClick(e) {
    if (isInteractive(e.target)) return;
    if (S.sheetPage) { closeSheet(); return; }
    if (dialogVisible()) return;
    var t = now();
    var rect = ui.root.getBoundingClientRect();
    var x = (e.clientX || 0) - rect.left;
    var side = x < rect.width * 0.35 ? -1 : x > rect.width * 0.65 ? 1 : 0;
    if (ENV.touch || recentTouch()) {
      var wasVisible = typeof S.uiAtTouch === "boolean" ? S.uiAtTouch : controlsVisible();
      S.uiAtTouch = null;
      if (t - S.lastTap < 320 && side && canSeek()) {
        clearTimeout(S.tapTimer);
        seekBy(side * 10);
        flashRipple(side);
        S.lastTap = t;
        showControls();
        return;
      }
      S.lastTap = t;
      clearTimeout(S.tapTimer);
      S.tapTimer = setTimeout(function () {
        if (wasVisible) hideControls(true); else showControls();
      }, side && canSeek() ? 260 : 0);
      return;
    }
    if (t - S.lastTap < 300) {
      clearTimeout(S.tapTimer);
      S.lastTap = 0;
      toggleFullscreen();
      return;
    }
    S.lastTap = t;
    clearTimeout(S.tapTimer);
    S.tapTimer = setTimeout(function () {
      if (S.autoMuted && video.muted) { unmute(); return; }
      togglePlay();
      showControls();
    }, 220);
  }
  var lastMoveAt = 0;
  /* اللمس على الجوال يرسل بعده mousemove/click وهميين؛ كان mousemove يُظهر الأزرار ثم click يخفيها فورًا.
     نسجّل وقت اللمس وحالة الأزرار لحظة اللمس ونتجاهل أحداث الماوس الوهمية. */
  function recentTouch() { return now() - (S.lastTouchAt || 0) < 900; }
  function onTouchStart(e) {
    if (isInteractive(e.target)) { S.lastTouchAt = now(); S.uiAtTouch = null; return; }
    S.lastTouchAt = now();
    S.uiAtTouch = controlsVisible();
    if (isKeyboardMode()) setKeyboardMode(false);
  }
  function onPointerMove() {
    var t = now();
    if (recentTouch()) return;
    if (t - lastMoveAt < 120) return;
    lastMoveAt = t;
    if (isKeyboardMode()) setKeyboardMode(false);
    showControls();
  }

  function bindSeekBar() {
    var input = ui.seek;
    var startScrub = function () {
      scrubbing = true;
      setClass(ui.progress, "is-active", true);
      clearTimeout(S.hideTimer);
    };
    var endScrub = function () {
      if (!scrubbing) return;
      scrubbing = false;
      setClass(ui.progress, "is-active", false);
      seekToPercent(Number(input.value) / 10);
      scheduleHide();
    };
    input.addEventListener("input", function () {
      if (!scrubbing) startScrub();
      var pct = Number(input.value) / 10;
      ui.progressPlayed.style.width = pct + "%";
      ui.progressThumb.style.left = pct + "%";
      updateTip(pct);
      if (isKeyboardMode()) { scrubbing = false; seekToPercent(pct); }
    });
    input.addEventListener("change", endScrub);
    each(["mousedown", "touchstart"], function (type) { input.addEventListener(type, startScrub); });
    each(["mouseup", "touchend", "touchcancel"], function (type) { input.addEventListener(type, endScrub); });
    ui.progress.addEventListener("mousemove", function (e) {
      if (scrubbing) return;
      var rect = ui.progress.getBoundingClientRect();
      var pct = clamp((e.clientX - rect.left) / (rect.width || 1) * 100, 0, 100);
      updateTip(pct);
    });
  }

  /* ================================================================ */
  /* Media session / wake lock / network                              */
  /* ================================================================ */
  function setupMediaSession() {
    var ms = navigator.mediaSession;
    if (!ms) return;
    try {
      if (W.MediaMetadata) {
        ms.metadata = new MediaMetadata({ title: S.channelName || (CFG.event && CFG.event.title) || "البث المباشر", artist: (CFG.brand && CFG.brand.name) || "ماجد سبورت" });
      }
      ms.setActionHandler("play", function () { userPlay(); });
      ms.setActionHandler("pause", function () { S.userPaused = true; video.pause(); });
    } catch (_) {}
  }
  function requestWakeLock() {
    if (!navigator.wakeLock || D.visibilityState !== "visible" || S.wakeLock) return;
    try {
      navigator.wakeLock.request("screen").then(function (lock) {
        S.wakeLock = lock;
        if (lock && lock.addEventListener) lock.addEventListener("release", function () { S.wakeLock = null; });
      })["catch"](noop);
    } catch (_) {}
  }
  function releaseWakeLock() {
    if (S.wakeLock) {
      try { S.wakeLock.release(); } catch (_) {}
      S.wakeLock = null;
    }
  }
  function onOnline() {
    show(ui.offline, false);
    if (S.waitingOnline || S.recoverTimer || dialogVisible()) {
      S.waitingOnline = false;
      snackbar("عاد الاتصال، جاري تشغيل البث");
      manualRetry();
    }
  }
  function onOffline() {
    show(ui.offline, true);
    snackbar("انقطع الاتصال بالإنترنت", 3500);
  }
  function onVisibility() {
    if (D.visibilityState === "visible") {
      if (!video.paused) requestWakeLock();
      if (S.live && S.player && S.loaded && !video.paused && liveLatency() > Math.max(90, S.latencyTarget + 60)) positionAtLive(false);
      if (!S.player && !S.recoverTimer && !dialogVisible() && S.everPlayed) start("visible");
    }
  }

  /* ================================================================ */
  /* Wire up                                                          */
  /* ================================================================ */
  function on(el, type, fn) { if (el) el.addEventListener(type, fn); }
  function bindUi() {
    on(ui.play, "click", function () { togglePlay(); showControls(); });
    on(ui.bigPlay, "click", function (e) { e.stopPropagation(); userPlay(); });
    on(ui.unmute, "click", function (e) { e.stopPropagation(); unmute(); });
    on(ui.mute, "click", function () { toggleMute(); showControls(); });
    on(ui.volume, "input", function () {
      video.volume = Number(ui.volume.value);
      video.muted = video.volume === 0;
      S.autoMuted = false;
      if (!video.muted) S.userUnmuted = true;
      storageSet("majed-player-volume", String(video.volume));
      storageSet("majed-player-muted", video.muted ? "1" : "0");
      updateVolumeUI();
    });
    on(ui.mute, "focus", function () { setClass(ui.volumeWrap, "is-active", true); });
    on(ui.volume, "blur", function () { if (S.volEdit) volEdit(false); });
    on(ui.volume, "keydown", function (e) { var k = e.key || ""; if (!S.volEdit && /Arrow|Left|Right|Up|Down/.test(k)) e.preventDefault(); }, true);
    on(ui.back, "click", function () { if (seekBy(-10)) flashRipple(-1); showControls(); });
    on(ui.forward, "click", function () { if (seekBy(10)) flashRipple(1); showControls(); });
    on(ui.live, "click", function () { if (S.latencyTarget !== LIVE_FAST_TARGET || !hasClass(ui.live, "is-at-edge")) goFastLive(); });
    on(ui.captions, "click", toggleCaptions);
    on(ui.pip, "click", togglePip);
    on(ui.airplay, "click", showAirplay);
    on(ui.cast, "click", showCast);
    on(ui.settings, "click", function (e) {
      e.stopPropagation();
      if (S.sheetPage) closeSheet(); else openSheet("main");
    });
    on(ui.fullscreen, "click", toggleFullscreen);
    on(ui.sheetBack, "click", function (e) { e.stopPropagation(); sheetBack(); });
    on(ui.sheetClose, "click", function (e) { e.stopPropagation(); closeSheet(); });
    on(ui.sheet, "click", function (e) { e.stopPropagation(); });
    on(ui.retry, "click", function (e) { e.stopPropagation(); manualRetry(); });
    on(ui.dialogDetails, "click", function (e) {
      e.stopPropagation();
      var hidden = hasClass(ui.dialogCode, "is-hidden");
      show(ui.dialogCode, hidden);
      ui.dialogDetails.textContent = hidden ? "إخفاء التفاصيل" : "التفاصيل";
    });
    bindSeekBar();

    on(ui.root, "click", onStageClick);
    on(ui.root, "mousemove", onPointerMove);
    on(ui.root, "touchstart", onTouchStart);
    on(ui.root, "mouseleave", function () { if (!video.paused && !recentTouch()) hideControls(false); });
    on(D, "keydown", onKeyDown);
    on(D, "focusin", function () {
      syncFocusClasses();
      if (ui.controls.contains(D.activeElement)) {
        if (!controlsVisible()) showControls();
        else scheduleHide();
      }
    });
    on(D, "focusout", function () { setTimeout(syncFocusClasses, 0); });

    each(["fullscreenchange", "webkitfullscreenchange", "mozfullscreenchange", "MSFullscreenChange"], function (type) { on(D, type, onFullscreenChange); });
    on(video, "webkitbeginfullscreen", onFullscreenChange);
    on(video, "webkitendfullscreen", onFullscreenChange);
    on(W, "message", onHostMessage);
    on(W, "online", onOnline);
    on(W, "offline", onOffline);
    on(D, "visibilitychange", onVisibility);
    on(W, "pagehide", function () { S.destroyed = true; releaseWakeLock(); destroyPlayer(); });
    on(W, "pageshow", function (e) { if (e.persisted) { S.destroyed = false; manualRetry(); } });

    on(video, "play", function () { updatePlayState(); requestWakeLock(); scheduleHide(); });
    on(video, "playing", function () {
      if (!S.everPlayed) {
        S.everPlayed = true;
        setClass(ui.root, "has-played", true);
        startNotice();
      }
      setLoading(false);
      setBuffering(false);
      hideDialog();
      if (!S.recoverTimer) hideBanner();
      updatePlayState();
      updateUnmuteChip();
      updateTracks();
      markStable();
    });
    on(video, "pause", function () {
      if (S.suppressPause) return;
      updatePlayState();
      releaseWakeLock();
      if (S.loaded) showControls();
      updateUnmuteChip();
    });
    on(video, "waiting", function () { if (!video.paused) setBuffering(true); });
    on(video, "canplay", function () { if (!video.paused) setBuffering(false); });
    on(video, "timeupdate", function () {
      if (!video.seeking) S.lastGoodTime = video.currentTime;
      if (controlsVisible()) updateProgress();
    });
    on(video, "seeking", onSeekingGuard);
    if (W.WebKitPlaybackTargetAvailabilityEvent) {
      on(video, "webkitplaybacktargetavailabilitychanged", function (e) {
        S.airplayAvailable = e.availability === "available";
        updateCapabilityButtons();
      });
    }
    on(video, "webkitcurrentplaybacktargetiswirelesschanged", onWirelessChange);
    on(video, "durationchange", updateProgress);
    on(video, "volumechange", updateVolumeUI);
    on(video, "resize", scheduleTracksUpdate);
    on(video, "loadedmetadata", scheduleTracksUpdate);
  }

  /* ================================================================ */
  /* Embed lock (المواقع المسموح لها)                                  */
  /* ================================================================ */
  function hostAllowed(host, list) {
    host = String(host || "").toLowerCase().replace(/^\.+|\.+$/g, "");
    if (!host) return false;
    for (var i = 0; i < list.length; i += 1) {
      var base = String(list[i] || "").toLowerCase().replace(/^\*\./, "");
      if (base && (host === base || host.slice(-base.length - 1) === "." + base)) return true;
    }
    return false;
  }
  function embedCheck() {
    var server = meta("majed-player-blocked");
    if (server) return server;
    var e = CFG.embed || {};
    if (!e.enabled) return "";
    var framed = false;
    try { framed = W.top !== W.self; } catch (_) { framed = true; }
    if (!framed) return e.allowDirect === false ? "direct" : "";
    var own = String(W.location.hostname || "").toLowerCase();
    var parent = "";
    var ancestors = W.location.ancestorOrigins;
    if (ancestors && ancestors.length) parent = hostOf(ancestors[0]);
    else if (D.referrer) parent = hostOf(D.referrer);
    if (!parent || parent === own) return "";
    return hostAllowed(parent, e.domains || []) ? "" : "domain";
  }
  function showBlocked(reason) {
    log("blocked", reason);
    setClass(ui.root, "is-blocked", true);
    setClass(ui.root, "is-loading", false);
    show($("blockedScreen"), true);
    var e = CFG.embed || {};
    if (e.blockedTitle) $("blockedTitle").textContent = e.blockedTitle;
    if (e.blockedMessage) $("blockedMessage").textContent = e.blockedMessage;
    var link = $("blockedLink");
    if (e.officialUrl && isHttpUrl(e.officialUrl)) {
      link.href = e.officialUrl;
      show(link, true);
    }
    try { video.removeAttribute("src"); video.load(); } catch (_) {}
  }

  function boot() {
    hydrateIcons(D);
    var blockReason = embedCheck();
    if (blockReason) {
      applyBrand();
      showBlocked(blockReason);
      return;
    }
    if (ENV.tv) {
      setClass(ui.root, "mp-tv", true);
      setKeyboardMode(true);
    }
    applyBrand();
    var savedFit = storageGet("majed-player-fit");
    applyFit(FITS.indexOf(savedFit) >= 0 ? savedFit : (FITS.indexOf(CFG.defaultVideoFit) >= 0 ? CFG.defaultVideoFit : "contain"), false);
    var savedVolume = Number(storageGet("majed-player-volume"));
    video.volume = isFinite(savedVolume) && savedVolume > 0 && savedVolume <= 1 ? savedVolume : 0.85;
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");
    video.autoplay = CFG.autoplay !== false;
    video.muted = true;
    try { video.disableRemotePlayback = false; } catch (_) {}
    bindUi();
    updatePlayState();
    updateVolumeUI();
    onFullscreenChange();
    hostPost("ready");
    show(ui.offline, navigator.onLine === false);
    setupMediaSession();
    setClass(ui.root, "is-ui", true);
    preloadEngine();
    start("boot");
    W.MajedPlayer = {
      version: VERSION,
      env: ENV,
      state: S,
      reload: manualRetry,
      get player() { return S.player; }
    };
  }

  try {
    if (!W.Promise || !W.XMLHttpRequest) throw new Error("Promise/XMLHttpRequest unavailable");
    boot();
  } catch (error) {
    try {
      showDialog({ title: "تعذر تشغيل المشغل", message: "حدث خطأ غير متوقع أثناء تحميل المشغل.", code: String(error && (error.stack || error.message) || error), retry: true });
    } catch (_) {}
  }
})();
