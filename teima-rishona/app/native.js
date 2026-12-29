/* טעימה ראשונה – store-app layer (iPhone and Android).
   1. Restores saved data from the phone's permanent storage, then starts the app.
   2. Saves every change there too (iOS may clear web storage, not this).
   3. One-time purchase of the full version through Apple, with restore. */
(function () {
  'use strict';
  var C = window.Capacitor;
  var NATIVE = !!(C && C.isNativePlatform && C.isNativePlatform());
  // web version (Android, added to the home screen): same free limits, no Apple purchase
  var WEB = !NATIVE && !!window.TR_WEB;
  var GATED = NATIVE || WEB;
  // the store app on Android: purchase through Google Play
  var ANDROID = NATIVE && C.getPlatform && C.getPlatform() === 'android';
  var STORE = ANDROID ? 'Google Play' : 'Apple';
  var STORE_ACCOUNT = ANDROID ? 'חשבון Google' : 'Apple ID';
  var SUPPORT = 'https://mayy19999-wq.github.io/teimot-tinokot/teima-rishona/support.html';
  // web: full version by Bit payment, approved by the admin (Supabase, same project as פיהוק)
  var SB_URL = 'https://vlchziwzxoaltnbbhxro.supabase.co';
  var SB_KEY = 'sb_publishable_bLO-BApExp5HAQ8kcZdu4g_EgU7-BQr';
  var WEB_PRICE = '50 ₪';
  var BIT_PHONE = '053-828-6846';
  function webId() {
    var id = null;
    try { id = localStorage.getItem('trDev'); } catch (e) {}
    if (!id) {
      id = ((window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).replace(/-/g, '').slice(0, 24);
      try { localStorage.setItem('trDev', id); } catch (e) {}
    }
    return id;
  }
  function sbRpc(fn, body) {
    return fetch(SB_URL + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { if (!r.ok) throw new Error('rpc ' + r.status); return r.json(); });
  }
  // for functions that return nothing (an empty body is not JSON)
  function sbRpc0(fn, body) {
    return fetch(SB_URL + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { if (!r.ok) throw new Error('rpc ' + r.status); });
  }
  function webCheck() {
    if (!WEB) return;
    sbRpc('teima_status', { d: webId() }).then(function (st) {
      TR.claim = st || null;
      if (st === 'approved' && !TR.full) {
        TR.full = true;
        try { localStorage.setItem('tr-full', '1'); } catch (e) {}
        closePaywall(); rerender(); toast('הגרסה המלאה נפתחה. תודה!');
      }
    }).catch(function () {});
  }
  var PRODUCT = ANDROID ? 'teima_rishona_full' : 'Teima_rishona_full';
  var FULL_KEY = 'tr-full';
  var FREE_RECIPES = ['oatbanana', 'sptahini', 'zuccomelet', 'babysoup', 'avobanana', 'semopear', 'bakedapple'];
  var LOCKED_ACTS = ['report', 'copy', 'kid-add', 'cadd', 'meal-save', 'fam-create', 'plan-open'];
  // free version: logging up to 8 different foods. Whoever used the app before 1.0.7 keeps 15 (May, Dec 28 2026).
  var FREE_NEW = 8, FREE_OLD = 15, LIMIT_KEY = 'tr-limit';
  // sure = the saved data was really read. If not, 15 for now and nothing is stored, so an existing user never drops to 8 by mistake.
  function setLimit(sure) {
    var v = null; try { v = +localStorage.getItem(LIMIT_KEY) || null; } catch (e) { sure = false; }
    if (v === FREE_NEW || v === FREE_OLD) { TR.limit = v; return; }
    TR.limit = FREE_OLD;
    if (!sure) return;
    var old = false;
    // the web page creates trDev / trPingDay before this runs, so there only a saved journal counts
    try { old = (NATIVE ? ['first-taste-v1', 'trDev', 'trPingDay', 'trStep'] : ['first-taste-v1']).some(function (k) { return localStorage.getItem(k) != null; }); } catch (e) { return; }
    TR.limit = old ? FREE_OLD : FREE_NEW;
    try { localStorage.setItem(LIMIT_KEY, String(TR.limit)); } catch (e) {}
    if (Prefs) Prefs.set({ key: LIMIT_KEY, value: String(TR.limit) }).catch(noop);
  }
  var LOG_ACTS = ['log', 'multi-save'];
  var TERMS = 'https://mayy19999-wq.github.io/teimot-tinokot/teima-rishona/terms.html';
  var PRIVACY = 'https://mayy19999-wq.github.io/teimot-tinokot/teima-rishona/privacy.html';

  function plugin(name) {
    if (!NATIVE) return null;
    try { return C.registerPlugin ? C.registerPlugin(name) : (C.Plugins && C.Plugins[name]) || null; } catch (e) { return null; }
  }
  var Prefs = plugin('Preferences');
  var IAP = plugin('NativePurchases');
  var REVIEW = plugin('InAppReview');
  var LN = plugin('LocalNotifications');

  // Allergen reminders (full version, or a phone in a shared family journal): local notifications only, nothing leaves the phone.
  // 7001: an allergen started today -> tomorrow 9:30 "continue, day 2 of 3". 7002: an introduced allergen not given for a week -> "give it this week".
  function joined() { try { var f = JSON.parse(localStorage.getItem('tr-fam')); return !!(f && f.code); } catch (e) { return false; } }
  function noop() {}
  function at(days, h, m) { var d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d; }
  var remT = 0;
  function remindSoon() { clearTimeout(remT); remT = setTimeout(scheduleReminders, 1500); }
  function scheduleReminders() {
    if (!LN) return;
    var on = TR.full || joined();
    try { if (localStorage.getItem('tr-remind') === '0') on = false; } catch (e) {}
    var d = null; try { d = app().alDue ? app().alDue() : null; } catch (e) {}
    var list = [];
    if (on && d) {
      var who = d.name ? ' של ' + d.name : '';
      if (d.cont.length) {
        var c = d.cont[0];
        list.push({ id: 7001, title: 'טעימה ראשונה', body: 'היום ממשיכים עם ' + c.n + who + ': יום ' + (c.c + 1) + ' מתוך 3.', schedule: { at: at(1, 9, 30), allowWhileIdle: true } });
      }
      if (d.keep.length) {
        var maxAgo = Math.max.apply(null, d.keep.map(function (k) { return k.ago; }));
        var inDays = 7 - maxAgo; if (inDays < 1) inDays = 2;
        var names = d.keep.filter(function (k) { return k.ago + inDays >= 7; }).map(function (k) { return k.n; });
        list.push({ id: 7002, title: 'טעימה ראשונה', body: 'כדאי לתת השבוע' + who + ': ' + names.join(', ') + '. אלרגן שהוכנס ממשיכים לתת באופן קבוע.', schedule: { at: at(inDays, 10, 0), allowWhileIdle: true } });
      }
    }
    list = list.concat(nudges(list));
    LN.cancel({ notifications: [{ id: 7001 }, { id: 7002 }, { id: 7010 }, { id: 7011 }, { id: 7012 }] }).catch(noop).then(function () {
      if (!list.length) return;
      return LN.checkPermissions().then(function (p) {
        if (p && p.display === 'granted') return true;
        if (p && p.display === 'denied') return false;
        return LN.requestPermissions().then(function (r) { return !!(r && r.display === 'granted'); });
      }).then(function (ok) { if (ok) return LN.schedule({ notifications: list }); });
    }).catch(noop);
  }

  // Come-back reminders, only for whoever tapped "yes" (tr-nudge = 1). Local notifications, nothing leaves the phone.
  // 7010: the day after the very first tasting day, later on after 3 quiet days. 7011: after 10 quiet days, and then no more.
  // 7012: a baby who is still too young - once, a week before 6 months.
  function nudges(already) {
    var on = false; try { on = localStorage.getItem('tr-nudge') === '1'; } catch (e) {}
    if (!on) return [];
    var n = null; try { n = app().nudge ? app().nudge() : null; } catch (e) {}
    if (!n) return [];
    var now = Date.now(), out = [], who = n.name ? ' ' + n.name : '';
    var add = function (id, when, body) { if (when.getTime() > now) out.push({ id: id, title: 'טעימה ראשונה', body: body, schedule: { at: when, allowWhileIdle: true } }); };
    if (n.start) { var s = new Date(n.start); s.setDate(s.getDate() - 7); add(7012, s, 'עוד שבוע' + who + ' בגיל 6 חודשים. זה הזמן להציץ בהדרכה ולהתכונן לטעימה הראשונה.'); return out; }
    if (!n.last) return out;
    var day = function (k) { var d = new Date(n.last + 'T10:15:00'); d.setDate(d.getDate() + k); return d; };
    var first = day(n.days <= 1 ? 1 : 3);
    if (first.getTime() <= now) first = at(1, 10, 15); // the last tasting was a while ago
    // never two on the same day as an allergen reminder
    var clash = already.some(function (x) { return x.schedule.at.toDateString() === first.toDateString(); });
    if (!clash) add(7010, first, n.days <= 1 ? 'מה טועמים היום? אפשר לרשום גם אם זו רק כפית אחת.' : 'טעמתם משהו חדש בימים האחרונים? אפשר לרשום גם טעימות קודמות.');
    add(7011, day(10), 'היומן' + (n.name ? ' של ' + n.name : '') + ' מחכה. אפשר להמשיך בדיוק מאיפה שעצרתם.');
    return out;
  }

  // Ask for an App Store rating with Apple's own prompt (iOS decides whether to show it,
  // at most 3 times a year). We ask once after 10 logged tastings and once after 50.
  var REVIEW_KEY = 'tr-review-asked';
  var REVIEW_AT = [10, 50];
  function maybeAskReview(json) {
    if (!REVIEW) return;
    var d; try { d = JSON.parse(json); } catch (e) { return; }
    if (!d || d.sample || !d.logs) return;
    var n = d.logs.length, asked = 0;
    try { asked = +localStorage.getItem(REVIEW_KEY) || 0; } catch (e) {}
    var due = 0;
    REVIEW_AT.forEach(function (t) { if (n >= t && asked < t) due = t; });
    if (!due) return;
    try { localStorage.setItem(REVIEW_KEY, String(due)); } catch (e) {}
    if (Prefs) Prefs.set({ key: REVIEW_KEY, value: String(due) }).catch(function () {});
    setTimeout(function () { try { REVIEW.requestReview().catch(function () {}); } catch (e) {} }, 1500);
  }

  var started = false;
  function start(sure) {
    if (started) return;
    started = true;
    if (GATED) setLimit(sure === true);
    var src = document.getElementById('tr-main');
    var s = document.createElement('script');
    s.textContent = src ? src.textContent : '';
    document.body.appendChild(s);
    if (GATED) stepSoon();
    if (WEB) {
      try { TR.full = localStorage.getItem('tr-full') === '1'; } catch (e) {}
      webCheck();
      document.addEventListener('visibilitychange', function () { if (!document.hidden && !TR.full) webCheck(); });
    }
    if (NATIVE) {
      nativePing();
      document.addEventListener('visibilitychange', function () { if (!document.hidden) nativePing(); });
      checkPurchase();
      loadPrice();
      remindSoon();
      document.addEventListener('visibilitychange', function () { if (document.hidden) scheduleReminders(); });
      try { var SB = plugin('StatusBar'); SB && SB.setStyle && SB.setStyle({ style: 'DEFAULT' }); } catch (e) {}
    }
  }
  // anonymous daily count (iPhone): once a day, a random id of this phone only - no name, no baby data.
  // The id is kept in the phone's permanent storage too, so a cleared web storage doesn't count the phone twice.
  function nativePing() {
    var t = new Date(), day = t.getFullYear() + '-' + (t.getMonth() + 1) + '-' + t.getDate();
    try { if (localStorage.getItem('trPingDay') === day) return; } catch (e) {}
    var send = function (id) {
      sbRpc('teima_ping', { d: id, p: ANDROID ? 'android' : 'ios' }).then(function () { try { localStorage.setItem('trPingDay', day); } catch (e) {} }).catch(function () {});
    };
    if (!Prefs) { send(webId()); return; }
    Prefs.get({ key: 'trDev' }).then(function (r) {
      var id = r && r.value;
      if (id) { try { localStorage.setItem('trDev', id); } catch (e) {} }
      else { id = webId(); Prefs.set({ key: 'trDev', value: id }).catch(function () {}); }
      send(id);
    }).catch(function () { send(webId()); });
  }
  // anonymous first steps: profile filled? baby under the starting age? first tasting logged? Only yes/no, sent when one changes.
  // No name, no birth date or age, no foods.
  var stepT = 0;
  function stepSoon() { clearTimeout(stepT); stepT = setTimeout(sendStep, 2500); }
  function sendStep() {
    var s = null; try { s = app().steps ? app().steps() : null; } catch (e) {}
    if (!s) return;
    var key = (s.pr ? 'p' : '-') + (s.lo ? 'l' : '-');
    try { if (localStorage.getItem('trStep') === key) return; } catch (e) {}
    sbRpc0('teima_step', { d: webId(), p: NATIVE ? (ANDROID ? 'android' : 'ios') : (/Android/i.test(navigator.userAgent) ? 'android' : 'web'), pr: s.pr, yo: s.yo, lo: s.lo })
      .then(function () { try { localStorage.setItem('trStep', key); } catch (e) {} if (Prefs) Prefs.set({ key: 'trStep', value: key }).catch(noop); }).catch(noop);
  }
  // anonymous count of the payment screen: seen / tapped "buy", and what opened it. Each sent once per phone. No name, no foods.
  function countPay(tap) {
    var open = !!document.getElementById('tr-paywall');
    var w = tap && !open ? 'card' : (TR.why || 'card');
    var k = 'trPay-' + w + (tap ? '-b' : '');
    try { if (localStorage.getItem(k)) return; } catch (e) {}
    sbRpc0('teima_pay', { d: webId(), p: NATIVE ? (ANDROID ? 'android' : 'ios') : (/Android/i.test(navigator.userAgent) ? 'android' : 'web'), w: w, b: !!tap, l: TR.limit })
      .then(function () { try { localStorage.setItem(k, '1'); } catch (e) {} }).catch(noop);
  }
  function app() { return window.__tr || {}; }
  function rerender() { try { app().render && app().render(); } catch (e) {} }
  function toast(m) { try { app().toast ? app().toast(m) : 0; } catch (e) {} }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  var TR = window.TR = {
    native: NATIVE,
    web: WEB,
    gated: GATED,
    full: false,
    limit: FREE_OLD,
    price: '69.90 ₪',
    busy: false,
    persist: function (key, value) {
      if (Prefs) Prefs.set({ key: key, value: value }).catch(function () {});
      maybeAskReview(value);
      if (key === 'first-taste-v1') { remindSoon(); stepSoon(); }
    },
    remind: function () { scheduleReminders(); },
    canRemind: !!LN,
    // asks the phone for permission once, then schedules. cb(true) only when notifications are really allowed
    nudge: function (cb) {
      if (!LN) { cb(false); return; }
      LN.checkPermissions().then(function (p) { return p && p.display === 'granted' ? p : LN.requestPermissions(); })
        .then(function (r) { var ok = !!(r && r.display === 'granted'); cb(ok); if (ok) scheduleReminders(); })
        .catch(function () { cb(false); });
    },
    blocked: function (t) {
      if (!GATED || TR.full || !t || !t.dataset) return false;
      // a phone that joined a shared family journal gets the full version of the family that shared it
      try { var fam = JSON.parse(localStorage.getItem('tr-fam')); if (fam && fam.code) return false; } catch (e) {}
      var d = t.dataset;
      TR.why = '';
      if (d.act && LOG_ACTS.indexOf(d.act) >= 0) {
        var n = app().newFoods ? app().newFoods(d.act) : null;
        if (!n) return false;
        if (n.add > 0 && n.tried + n.add > TR.limit) { TR.why = 'foods'; return true; }
        return false;
      }
      if (d.act && LOCKED_ACTS.indexOf(d.act) >= 0) { TR.why = 'feature'; return true; }
      if (d.recipe && FREE_RECIPES.indexOf(d.recipe) < 0) { TR.why = 'recipe'; return true; }
      return false;
    },
    priceCard: function (nFoods, nRecipes) {
      if (TR.full) {
        return "<section class='card plan'><div class='sec-title'><h3>הגרסה המלאה</h3><span class='tag done'>פתוחה</span></div>" +
          "<p style='margin:0'>תודה! כל האפשרויות באפליקציה פתוחות לך.</p></section>";
      }
      if (WEB) {
        return "<section class='card plan'><div class='sec-title'><h3>הגרסה המלאה</h3><span class='tag done'>" + WEB_PRICE + " · תשלום חד-פעמי</span></div>" +
          "<ul class='clean'><li><b>בחינם:</b> כל " + nFoods + " המאכלים, איך להגיש בכל גיל, ההדרכה, " + FREE_RECIPES.length + " מתכונים, אהובים ורישום של עד " + TR.limit + " מאכלים.</li>" +
          "<li><b>בגרסה המלאה:</b> רישום בלי הגבלה, כל " + nRecipes + " המתכונים, תפריט שבועי, ארוחות שמורות, סיכום לרופא, יותר מילד אחד ושיתוף עם המשפחה.</li>" +
          "<li>תשלום אחד בביט, בלי מנוי.</li></ul>" +
          (TR.claim === 'pending' ? "<p class='note' style='margin:0'>הבקשה שלך התקבלה. אחרי אישור התשלום הגרסה המלאה תיפתח כאן אוטומטית.</p>" :
          "<button class='btn' type='button' data-tr='paywall'>לפתיחת הגרסה המלאה</button>") + "</section>";
      }
      return "<section class='card plan'><div class='sec-title'><h3>הגרסה המלאה</h3><span class='tag done'>" + esc(TR.price) + " · תשלום חד-פעמי</span></div>" +
        "<ul class='clean'><li><b>בחינם:</b> כל " + nFoods + " המאכלים, איך להגיש בכל גיל, ההדרכה, " + FREE_RECIPES.length + " מתכונים, אהובים ורשימת רוצים לנסות, ורישום של עד " + TR.limit + " מאכלים.</li>" +
        "<li><b>בגרסה המלאה:</b> רישום בלי הגבלה, מעקב אלרגנים ותזכורות, כל " + nRecipes + " המתכונים, תפריט שבועי, ארוחות שמורות, סיכום לרופא, יותר מילד אחד ושיתוף עם המשפחה.</li>" +
        "<li>בלי מנוי ובלי חיובים חוזרים.</li></ul>" +
        "<button class='btn' type='button' data-act='buy'>לפתיחת הגרסה המלאה</button>" +
        "<button class='btn ghost' type='button' data-act='restore'>שחזור רכישה</button>" +
        "<p class='note' style='margin:0'>התשלום דרך " + STORE + ". אפשר לשחזר את הרכישה בכל מכשיר עם אותו " + STORE_ACCOUNT + ".</p></section>";
    },
    paywall: function () {
      closePaywall();
      countPay(false);
      var w = document.createElement('div');
      w.id = 'tr-paywall';
      w.innerHTML =
        "<div class='scrim' data-tr-close style='z-index:40'></div>" +
        "<div class='sheet' style='z-index:41' role='dialog' aria-modal='true' aria-labelledby='tr-pw-t'><div class='in'><div class='grab'></div>" +
        "<div class='sheet-head'><h2 id='tr-pw-t'>הגרסה המלאה</h2><button class='x' type='button' data-tr-close aria-label='סגירה'>×</button></div>" +
        "<p style='margin:0'>" + (TR.why === 'offer' ? "פותחים פעם אחת, והיא שלכם לתמיד. כל מה שרשמתם עד עכשיו נשאר." : WEB ? (TR.why === 'foods' ? "בגרסה החינמית אפשר לרשום עד " + TR.limit + " מאכלים שונים." : "האפשרות הזאת שייכת לגרסה המלאה.") : TR.why === 'foods' ? "בגרסה החינמית אפשר לרשום עד " + TR.limit + " מאכלים שונים. כדי להמשיך לרשום, פותחים את הגרסה המלאה פעם אחת, והיא שלכם לתמיד." : "האפשרות הזאת שייכת לגרסה המלאה. פותחים אותה פעם אחת, והיא שלכם לתמיד.") + "</p>" +
        "<ul class='clean'><li>רישום טעימות בלי הגבלה</li><li>רישום כמה מאכלים יחד, ושמירת ארוחות קבועות</li><li>מעקב אלרגנים ותזכורות</li><li>כל המתכונים</li><li>סיכום היומן לרופא</li><li>תפריט שבועי ורשימת קניות</li><li>יומן משותף עם בן/בת הזוג, הסבים או המטפלת</li><li>יותר מילד אחד, ומאכלים משלכם</li></ul>" +
        (WEB ? webPay() + "<p class='note' style='margin:0'>" :
        "<button class='btn' type='button' data-tr='buy'>לפתיחה ב-" + esc(TR.price) + "</button>" +
        "<button class='btn ghost' type='button' data-tr='restore'>כבר קניתי – שחזור רכישה</button>" +
        "<p class='note' style='margin:0'>תשלום חד-פעמי דרך " + STORE + ", בלי מנוי ובלי חיובים חוזרים. ") +
        "<a class='link' href='" + TERMS + "' target='_blank' rel='noopener'>תנאי שימוש</a> · " +
        "<a class='link' href='" + PRIVACY + "' target='_blank' rel='noopener'>מדיניות פרטיות</a></p>" +
        "</div></div>";
      document.body.appendChild(w);
      document.body.classList.add('lock');
      var x = w.querySelector('.x'); x && x.focus();
    },
    buy: function () {
      if (!IAP || TR.busy) return;
      countPay(true);
      TR.busy = true; setBusy(true);
      IAP.purchaseProduct({ productIdentifier: PRODUCT, productType: 'inapp', quantity: 1 })
        .then(function (tx) {
          if (tx && tx.productIdentifier && tx.productIdentifier !== PRODUCT) throw new Error('wrong product');
          unlock(true);
          reportPurchase(tx);
          closePaywall();
          toast('הגרסה המלאה נפתחה. תודה!');
        })
        .catch(function (e) {
          var m = String((e && (e.message || e.code)) || e || '');
          if (/cancel/i.test(m)) return;
          if (/pending|deferred/i.test(m)) { toast('הרכישה ממתינה לאישור'); return; }
          toast('הרכישה לא הושלמה. נסו שוב בעוד רגע.');
        })
        .then(function () { TR.busy = false; setBusy(false); });
    },
    restore: function () {
      if (!IAP || TR.busy) return;
      TR.busy = true; setBusy(true);
      IAP.restorePurchases()
        .catch(function () {})
        .then(function () { return checkPurchase(); })
        .then(function (ok) {
          if (ok) { closePaywall(); toast('הרכישה שוחזרה'); }
          else toast('לא נמצאה רכישה ב' + (ANDROID ? 'חשבון Google הזה' : '-Apple ID הזה'));
        })
        .catch(function () { toast('לא הצלחנו לבדוק מול ' + STORE + '. נסו שוב בעוד רגע.'); })
        .then(function () { TR.busy = false; setBusy(false); });
    }
  };

  function setBusy(on) {
    document.querySelectorAll('[data-tr="buy"],[data-tr="restore"],[data-act="buy"],[data-act="restore"]').forEach(function (b) {
      b.disabled = on; b.style.opacity = on ? '.6' : '';
    });
  }
  function closePaywall() {
    var w = document.getElementById('tr-paywall');
    if (w) w.remove();
    var layer = document.getElementById('layer');
    if (!layer || !layer.firstChild) document.body.classList.remove('lock');
  }
  // count store purchases on the admin page: sends only the store's purchase id (no name, no email), once per purchase per phone
  function reportPurchase(p) {
    if (!p || !p.transactionId || p.productIdentifier && p.productIdentifier !== PRODUCT) return;
    var t = String(p.transactionId), r = !!p.revocationDate, k = 'trRep-' + t.slice(-24) + (r ? '-r' : '');
    try { if (localStorage.getItem(k)) return; } catch (e) {}
    sbRpc('teima_purchase', { t: t, p: ANDROID ? 'android' : 'ios', e: p.environment || null, o: p.ownershipType || null,
      d: webId(), pd: p.purchaseDate || null, r: r })
      .then(function () { try { localStorage.setItem(k, '1'); } catch (e) {} }).catch(function () {});
  }
  function unlock(on) {
    if (TR.full === on) return;
    TR.full = on;
    TR.persist(FULL_KEY, on ? '1' : '0');
    rerender();
  }
  function checkPurchase() {
    if (!IAP) return Promise.resolve(false);
    return IAP.getPurchases({ productType: 'inapp', onlyCurrentEntitlements: true })
      .then(function (r) {
        var mine = ((r && r.purchases) || []).filter(function (p) { return p.productIdentifier === PRODUCT; });
        mine.forEach(reportPurchase);
        var ok = mine.some(function (p) { return !p.revocationDate; });
        if (ok) unlock(true);
        return ok;
      })
      .catch(function () { return TR.full; });
  }
  function loadPrice() {
    if (!IAP) return;
    IAP.getProducts({ productIdentifiers: [PRODUCT], productType: 'inapp' })
      .then(function (r) {
        var p = r && r.products && r.products[0];
        if (p && p.priceString) { TR.price = p.priceString; rerender(); }
      })
      .catch(function () {});
  }
  if (IAP && IAP.addListener) {
    try {
      IAP.addListener('transactionUpdated', function (tx) {
        if (tx && tx.productIdentifier === PRODUCT && !tx.revocationDate) unlock(true);
        else if (tx && tx.productIdentifier === PRODUCT && tx.revocationDate) unlock(false);
        if (tx && tx.productIdentifier === PRODUCT) reportPurchase(tx);
      });
    } catch (e) {}
  }

  function webPay() {
    if (TR.claim === 'pending') {
      return "<div class='box tip'><b>הבקשה התקבלה.</b> אחרי שנאשר את התשלום, הגרסה המלאה תיפתח כאן אוטומטית. אפשר לסגור ולהמשיך להשתמש באפליקציה.</div>" +
        "<button class='btn ghost' type='button' data-tr-close>סגירה</button>";
    }
    return "<p style='margin:0'><b>" + WEB_PRICE + ", תשלום חד-פעמי בביט.</b></p>" +
      "<ol class='clean'><li>משלמים " + WEB_PRICE + " בביט למספר <b dir='ltr' style='unicode-bidi:isolate'>" + BIT_PHONE + "</b> " +
      "<button class='btn ghost' type='button' data-tr='copy' style='padding:2px 6px;display:inline'>העתקת המספר</button></li>" +
      "<li>כותבים כאן את השם שמופיע בתשלום בביט, ולוחצים \"שילמתי\".</li>" +
      "<li>אחרי אישור התשלום, הגרסה המלאה נפתחת בטלפון הזה.</li></ol>" +
      (TR.claim === 'rejected' ? "<p class='note' style='margin:0;color:var(--danger,#A8322A)'>לא מצאנו תשלום שמתאים לבקשה הקודמת. אפשר לבדוק את השם ולשלוח שוב.</p>" : "") +
      "<label class='when' for='tr-payer'>השם בתשלום בביט<input id='tr-payer' maxlength='60' autocomplete='name' placeholder='למשל: נועה כהן'></label>" +
      "<button class='btn' type='button' data-tr='claim'>שילמתי</button>";
  }
  function webClaim() {
    var inp = document.getElementById('tr-payer'), payer = inp ? inp.value.trim() : '';
    if (payer.length < 2) { toast('כתבו את השם שמופיע בתשלום'); if (inp) inp.focus(); return; }
    if (TR.busy) return; TR.busy = true;
    sbRpc('teima_claim', { d: webId(), payer: payer })
      .then(function (st) { TR.claim = st || 'pending'; if (st === 'approved') { webCheck(); return; } TR.paywall(); rerender(); toast('הבקשה נשלחה'); })
      .catch(function () { toast('אין חיבור כרגע. נסו שוב בעוד רגע.'); })
      .then(function () { TR.busy = false; });
  }

  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('[data-tr],[data-tr-close]');
    if (!el) return;
    if (el.hasAttribute('data-tr-close')) { closePaywall(); return; }
    if (el.getAttribute('data-tr') === 'buy') TR.buy();
    if (el.getAttribute('data-tr') === 'restore') TR.restore();
    if (el.getAttribute('data-tr') === 'paywall') { TR.why = ''; TR.paywall(); }
    if (el.getAttribute('data-tr') === 'claim') webClaim();
    if (el.getAttribute('data-tr') === 'copy') {
      var n = BIT_PHONE.replace(/-/g, '');
      try { navigator.clipboard.writeText(n).then(function () { toast('המספר הועתק'); }, function () { toast(n); }); } catch (x) { toast(n); }
    }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePaywall(); });
  // Android back button: closes the open sheet first, otherwise sends the app to the background
  var APPP = ANDROID ? plugin('App') : null;
  if (APPP && APPP.addListener) {
    try {
      APPP.addListener('backButton', function () {
        if (document.getElementById('tr-paywall')) { closePaywall(); return; }
        var layer = document.getElementById('layer');
        if (layer && layer.firstChild && app().closeSheet) { app().closeSheet(); return; }
        if (APPP.minimizeApp) APPP.minimizeApp();
      });
    } catch (e) {}
  }

  // restore saved data, then start
  if (!Prefs) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { start(true); }); else start(true);
    return;
  }
  var fallback = setTimeout(function () { start(false); }, 2500);
  var restored = false;
  Prefs.keys()
    .then(function (r) {
      var keys = (r && r.keys) || [];
      return Promise.all(keys.map(function (k) {
        return Prefs.get({ key: k }).then(function (v) {
          if (v == null || v.value == null) return;
          if (k === FULL_KEY) { TR.full = v.value === '1'; return; }
          try { localStorage.setItem(k, v.value); } catch (e) {}
        });
      }));
    })
    .then(function () { restored = true; })
    .catch(function () {})
    .then(function () {
      clearTimeout(fallback);
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { start(restored); }); else start(restored);
    });
})();
