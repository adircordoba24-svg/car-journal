/* Car Journal: language layer (Hebrew, English, Spanish).
   The app is written in Hebrew. For English and Spanish this file:
   - picks the language (the user's choice in localStorage "cj-lang", else the browser's language, else Hebrew),
   - sets <html lang dir> (English and Spanish read left to right),
   - loads that language's dictionary (i18n/en.js or i18n/es.js, made by build.py from src/i18n/*.json),
   - translates every Hebrew text and label on the page as it appears (a MutationObserver), so the app code stays unchanged.
   Dictionary keys are the Hebrew texts with numbers and inserted values written as {}; values can use {} (in order) or {1} {2}.
   Anything inside [data-noi18n] (and what the user types) is left as is. */
(function () {
  "use strict";
  var SUP = ["he", "en", "es"], LOCALE = { he: "he-IL", en: "en-GB", es: "es-ES" };
  var stored = null;
  try { stored = localStorage.getItem("cj-lang"); } catch (e) {}
  function detect() {
    var ls = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || "he"]).map(function (x) { return String(x).slice(0, 2).toLowerCase(); });
    // Hebrew anywhere in the list wins: many people in Israel run their phone in English
    if (ls.indexOf("he") >= 0 || ls.indexOf("iw") >= 0) return "he";
    return SUP.indexOf(ls[0]) >= 0 ? ls[0] : "he";
  }
  var L = SUP.indexOf(stored) >= 0 ? stored : detect();
  var de = document.documentElement;
  de.lang = L; de.dir = L === "he" ? "rtl" : "ltr";
  window.cjLang = L;
  window.cjLocale = LOCALE[L];
  window.cjSetLang = function (l) {
    if (SUP.indexOf(l) < 0) return;
    try { localStorage.setItem("cj-lang", l); } catch (e) {}
    location.reload();
  };
  window.cjLangNames = { he: "עברית", en: "English", es: "Español" };
  // a language picker anyone can drop in: <select data-cj-lang>
  window.cjLangSelect = function (id) {
    return '<select id="' + (id || "cjLang") + '" data-noi18n data-cj-lang aria-label="שפה · Language · Idioma">' +
      SUP.map(function (l) { return '<option value="' + l + '"' + (l === L ? " selected" : "") + ' lang="' + l + '">' + window.cjLangNames[l] + "</option>"; }).join("") + "</select>";
  };
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t && t.matches && t.matches("select[data-cj-lang]") && t.value !== L) window.cjSetLang(t.value);
  });

  var HEB = /[\u0590-\u05FF]/;
  window.cjT = function (s) { return s; };
  if (L === "he") return;

  // dictionaries call this
  var D = {}, TPL = [], BUCKET = {};
  var WORD = /[\u0590-\u05FF][\u0590-\u05FF׳״'"־]+/g;
  function norm(s) { return s.replace(/\s+/g, " ").trim(); }
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function addKey(nk, v) {
    if (nk.indexOf("{}") < 0) { if (D[nk] == null) D[nk] = v; return; }
    var lits = nk.split("{}");
    // spaces next to an inserted value are optional (an icon or a button often stands there)
    var re = new RegExp("^" + lits.map(function (l, i) {
      var e = esc(l);
      if (i > 0) e = e.replace(/^ /, " ?");
      if (i < lits.length - 1) e = e.replace(/ $/, " ?");
      return e;
    }).join("([\\s\\S]*?)") + "$");
    var size = nk.replace(/\{\}/g, "").replace(/[^\u0590-\u05FF]/g, "").length;
    // a letter or two glued to a value ("מ{}", "ה{}") would eat the start of ordinary words
    if (size < 4 && /[\u0590-\u05FF]\{\}|\{\}[\u0590-\u05FF]/.test(nk)) return;
    if (size < 2) return;
    var longest = lits.slice().sort(function (a, b) { return b.length - a.length; })[0];
    var w = (longest.match(WORD) || [])[0] || "";
    var t = { re: re, v: v, size: size };
    TPL.push(t);
    (BUCKET[w] = BUCKET[w] || []).push(t);
  }
  window.cjI18nDict = function (lang, dict) {
    if (lang !== L) return;
    Object.keys(dict).forEach(function (k) {
      var v = dict[k]; if (!v) return;
      var nk = norm(k);
      addKey(nk, v);
      // the same text without a leading or trailing "·" (joined lists)
      var bare = nk.replace(/^· /, "").replace(/ ·$/, "");
      if (bare !== nk && /[\u0590-\u05FF]/.test(bare)) addKey(bare, v.replace(/^ ?· /, "").replace(/ ·$/, ""));
    });
    Object.keys(BUCKET).forEach(function (w) { BUCKET[w].sort(function (a, b) { return b.size - a.size; }); });
  };
  function fill(v, groups) {
    var i = 0;
    return v.replace(/\{(\d*)\}/g, function (_, d) { var g = d ? groups[+d - 1] : groups[i++]; return g == null ? "" : g; });
  }
  // Each way of translating gives a result and a quality: 3 = exact text, 2 = template, 1 = pieced together, 0 = not translated.
  // A template with inserted Hebrew values is only as good as the worst of its values.
  function groupQ(g) {
    if (!HEB.test(g)) return { r: g, q: 3 };
    var x = trQ(g);
    if (x.q < 2 && /^ה[\u0590-\u05FF]/.test(g)) { var y = trQ(g.slice(1)); if (y.q > x.q) return y; }
    return x;
  }
  function byTemplate(s) {
    var words = s.match(WORD) || [], seen = {}, cands = [];
    words.concat([""]).forEach(function (w) { if (seen[w] || !BUCKET[w]) return; seen[w] = 1; cands = cands.concat(BUCKET[w]); });
    cands.sort(function (a, b) { return b.size - a.size; });
    var best = null;
    for (var i = 0; i < cands.length; i++) {
      var m = cands[i].re.exec(s);
      if (!m) continue;
      // a value never holds a whole joined list ("A · B"): that is a job for byParts
      if (cands[i].size < 10 && m.slice(1).some(function (g) { return / · | — |\n| או /.test(g); })) continue;
      var gs = m.slice(1).map(groupQ), q = Math.min.apply(null, [3].concat(gs.map(function (g) { return g.q; })));
      var out = fill(cands[i].v, gs.map(function (g) { return g.r; }));
      if (HEB.test(out)) q = Math.min(q, 1);
      var cand = { r: out, q: Math.min(q, 2) === 2 ? 2 : (q >= 1 ? 1 : 0.5) };
      if (!best || cand.q > best.q) best = cand;
      if (best.q === 2) break;
    }
    return best;
  }
  // a number glued to a known text: "6 פריטים פתוחים"
  function byNumber(s) {
    var m = /^([-+]?[\d,.]+%?|₪[\d,.]+)\s+(.+)$/.exec(s) || null;
    if (m && D[m[2]] != null) return m[1] + " " + D[m[2]];
    m = /^(.+?)\s+([-+]?[\d,.]+%?)$/.exec(s);
    if (m && D[m[1]] != null) return D[m[1]] + " " + m[2];
    return null;
  }
  // a joined text: translate the parts one by one ("A · B", "A: B", "A או B")
  var SEP = /( · | — | – |: |\. |, | \| | או |\n)/;
  function byParts(s) {
    var parts = s.split(SEP);
    if (parts.length < 2) return null;
    var changed = false, q = 2;
    var out = parts.map(function (p, i) {
      if (i % 2) return p === " או " ? (D["או"] != null ? " " + D["או"] + " " : p) : p;
      if (!HEB.test(p)) return p;
      var c = norm(p), x = trQ(c);
      q = Math.min(q, x.q);
      if (x.q === 0) return p;
      changed = true; return p.replace(c, x.r);
    }).join("");
    return changed ? { r: out, q: q === 0 ? 0.5 : q } : null;
  }
  // every word is known (names of makes and models, "יונדאי i20")
  function byWords(s) {
    var ok = true, out = s.replace(/[\u0590-\u05FF][\u0590-\u05FF׳״'"־.]*/g, function (w) { var c = w.replace(/[.,]$/, ""); if (D[c] == null) { ok = false; return w; } return D[c] + w.slice(c.length); });
    return ok ? out : null;
  }
  var Q = L === "es" ? ["«", "»"] : ["“", "”"];
  function oneQ(core) {
    if (D[core] != null) return { r: D[core], q: 3 };
    var qm = /^[״"“«]([\s\S]+)[״"”»]$/.exec(core);
    if (qm) { var inner = trQ(qm[1]); if (inner.q) return { r: Q[0] + inner.r + Q[1], q: inner.q }; }
    var t = byTemplate(core);
    if (t && t.q === 2) return t;
    var p = byParts(core);
    if (p && (!t || p.q > t.q)) t = p;
    if (t && t.q >= 1) return t;
    var n = byNumber(core); if (n != null) return { r: n, q: 1 };
    var w = byWords(core); if (w != null) return { r: w, q: 1 };
    return t || { r: core, q: 0 };
  }
  var MISS = window.__i18nMiss = new Set();
  var depth = 0, qcache = new Map();
  function trQ(s) {
    // a dot that joins this text to the next element ("title · <plate>") stays outside the lookup
    var m = /^(\s*(?:·\s+)?)([\s\S]*?)((?:\s+·)?\s*)$/.exec(s), core = norm(m[2]);
    if (!HEB.test(core)) return { r: s, q: 3 };
    var hit = qcache.get(core);
    if (!hit) {
      if (depth > 6) return { r: s, q: 0 };
      depth++;
      try { hit = oneQ(core); } finally { depth--; }
      if (qcache.size > 5000) qcache.clear();
      qcache.set(core, hit);
      if (hit.q === 0) MISS.add(core);
    }
    return { r: m[1] + hit.r + m[3], q: hit.q };
  }
  function tr(s) {
    if (!s || !HEB.test(s)) return s;
    return trQ(s).r;
  }
  window.cjT = tr;

  var ATTRS = ["placeholder", "aria-label", "title", "alt", "aria-description", "data-tip"];
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1 };
  function noi(el) { return el.closest && el.closest("[data-noi18n],[contenteditable=true]"); }
  function skip(el) { return !el || SKIP[el.nodeName] || noi(el); }
  function text(n) {
    var v = n.nodeValue, p = n.parentNode;
    if (!v || !HEB.test(v) || skip(p)) return;
    // a short form for tight places: <span data-t="nav">טיפולים</span> looks up "nav|טיפולים" first
    var ctx = p.getAttribute && p.getAttribute("data-t"), alt = ctx && D[ctx + "|" + norm(v)];
    var r = alt != null ? alt : tr(v); if (r !== v) n.nodeValue = r;
  }
  function attrs(el) {
    if (!el || el.nodeName === "SCRIPT" || el.nodeName === "STYLE" || noi(el)) return;
    for (var i = 0; i < ATTRS.length; i++) {
      var a = el.getAttribute(ATTRS[i]);
      if (a && HEB.test(a)) { var r = tr(a); if (r !== a) el.setAttribute(ATTRS[i], r); }
    }
    if (el.nodeName === "INPUT" && (el.type === "button" || el.type === "submit") && HEB.test(el.value)) el.value = tr(el.value);
  }
  function walk(root) {
    if (root.nodeType === 3) return text(root);
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) { attrs(root); if (skip(root)) return; }
    var it = document.createTreeWalker(root, 5 /* elements and text */, null), n;
    while ((n = it.nextNode())) { if (n.nodeType === 3) text(n); else attrs(n); }
    // TEXTAREA content is what the user types, but its placeholder and label are ours
    if (root.querySelectorAll) { var tas = root.querySelectorAll("textarea"); for (var i = 0; i < tas.length; i++) attrs(tas[i]); }
  }
  window.cjTranslate = walk;
  var obs = new MutationObserver(function (recs) {
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r.type === "characterData") text(r.target);
      else if (r.type === "attributes") attrs(r.target);
      else for (var j = 0; j < r.addedNodes.length; j++) walk(r.addedNodes[j]);
    }
  });
  obs.observe(de, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  document.addEventListener("DOMContentLoaded", function () { walk(document.documentElement); if (HEB.test(document.title)) document.title = tr(document.title); });
  // native dialogs
  ["alert", "confirm", "prompt"].forEach(function (f) {
    var o = window[f]; if (!o) return;
    window[f] = function (msg, def) { return o.call(window, tr(String(msg == null ? "" : msg)), def); };
  });
  var V = window.CJ_I18N_V || {};
  document.write('<script src="' + (window.CJ_I18N_BASE || "") + "i18n/" + L + ".js" + (V[L] ? "?v=" + V[L] : "") + '"><\/script>');
})();
