/* إعدادات مشغّل ماجد سبورت. لا تضع مفاتيح DRM السرية في المتصفح.
 * ملاحظة: الألوان والشكل والاسم والحماية تُدار الآن من لوحة التحكم (admin) وتتغلب على القيم هنا. */
window.PLAYER_CONFIG = {
  brand: {
    name: "ماجد سبورت",
    mark: "MS",
    accent: "#42efad",
    watermark: "MAJED SPORT",
    watermarkSubtitle: "",
    watermarkOpacity: 0.78,
    /* إظهار العلامة المائية فوق الفيديو */
    showWatermark: false
  },

  event: {
    title: "البث المباشر — ماجد سبورت",
    posterTitle: "MAJED SPORT",
    posterSubtitle: "بث مباشر بجودة متكيفة"
  },

  /*
   * الموصى به: endpoint يعيد بيانات القناة حسب ID:
   * {
   *   "url": "https://cdn.example.com/live/channel.mpd",
   *   "format": "dash",
   *   "expiresAt": "2026-08-14T08:00:00+03:00",
   *   "drm": { "widevine": { "licenseUrl": "https://license.example.com/wv" } }
   * }
   */
  streamEndpoint: "./api/stream.php",

  /* تجديد تصريح المشغل تلقائيًا عند انتهائه (الشاشات التي تبقى مفتوحة لساعات). */
  tokenEndpoint: "./api/token.php",

  /* رابط HLS مباشر احتياطي عند فتح المشغل بدون channel ID. */
  streamUrl: "",

  /* auto أو hls أو dash. صيغة DASH تستخدم ملف MPD. */
  streamFormat: "auto",

  /*
   * DRM يحتاج HTTPS ورابط ترخيص صالحًا من مالك المحتوى.
   * يمكن أن ترجع نقطة streamEndpoint هذه القيم لكل قناة بدل تثبيتها هنا.
   */
  drm: {
    enabled: false,
    widevine: {
      licenseUrl: "",
      headers: {}
    },
    playready: {
      licenseUrl: "",
      headers: {}
    },
    fairplay: {
      licenseUrl: "",
      certificateUrl: "",
      headers: {},
      /* default أو ezdrm أو verimatrix أو conax أو expressplay أو mux أو gumlet */
      provider: "default",
      /* default أو hostname أو pathname أو raw */
      contentIdMode: "default"
    },
    advanced: {
      widevineVideoRobustness: [],
      widevineAudioRobustness: [],
      playreadyVideoRobustness: []
    }
  },

  /* الاختبار عبر ?src=ENCODED_URL و?format=hls|dash. عطّله في الإنتاج إن لم تحتجه. */
  allowQuerySource: false,

  /* التشغيل التلقائي على iPhone وAndroid يتطلب بدء الفيديو بدون صوت. */
  autoplay: true,
  muted: true,
  defaultVideoFit: "contain",
  startAtLiveEdge: false,
  showStats: true,
  showAudioTracks: true,
  showCaptions: true,
  showLatency: false,
  showAirPlay: true,
  showCast: true,
  showPictureInPicture: true,
  lockLandscapeOnFullscreen: true,
  tokenRefreshSecondsBeforeExpiry: 90,

  /* التأخير عن البث المباشر: 0 = نفس ما يحدده رابط البث نفسه (EXT-X-START أو HOLD-BACK أو 3 مقاطع حسب معيار HLS).
     ضع رقمًا (مثل 10) فقط إذا أردت حدًا أدنى أكبر من المصدر لاتصالات ضعيفة جدًا. */
  minLiveDelaySeconds: 0,

  /* الصوت الأساسي عند وجود أكثر من صوت (ar = عربي). اختيار المشاهد من القائمة يُحترم. */
  preferredAudioLanguage: "ar",

  /* iPhone: false = نفس محرك الكمبيوتر (جودات وصوت عربي صحيح). true = مشغل Safari المدمج (AirPlay كامل). */
  appleNativeHls: false,

  /* أقصى جودة على متصفح PlayStation (لا يفك 1080p60 بشكل موثوق). 0 = بدون حد. */
  playstationMaxHeight: 720
};
