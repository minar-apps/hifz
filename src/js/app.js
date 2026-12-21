/* Hifz — Quran memorization with the Sabaq · Sabqi · Manzil method
   and optional on-device Tilawa v3 + V5 recitation checking.
   All progress lives locally in localStorage and can be backed up as JSON. */
import { QURAN_SHA256, RECITERS, COLLECTIONS, Quran } from "./collections.js";
import {
  TILAWA_MODEL_ID,
  TILAWA_APPROX_MB,
  STRICT_MIN_CONFIDENCE,
  getApproxMB,
  isMicSupported,
  isTilawaReady,
  getTilawaInfo,
  getTilawaTier,
  resetTilawa,
  prepareMicInGesture,
  ensureTilawa,
  keysToTanzilRanges,
  buildTilawaWordMap,
  mapTilawaRef,
  expandTilawaSpan,
  formatTilawaError,
  describeMicError,
  formatProgressStage,
  startMicSession,
} from "./tilawa-adapter.js";

/* ---------------------------------------------------------------- utils */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const range = (a, b) => { const o = []; if (a <= b) for (let i = a; i <= b; i++) o.push(i); else for (let i = a; i >= b; i--) o.push(i); return o; };
const pad = n => String(n).padStart(2, "0");
const dstr = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const today = () => dstr(new Date());
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return dstr(d); };
const sortKey = k => { const [s, a] = k.split(":").map(Number); return s * 1000 + a; };
const byMushaf = (a, b) => sortKey(a) - sortKey(b);
const AR = n => Quran.arabicDigits(n);

const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M7.5 4.8l12 7.2-12 7.2z" fill="currentColor" stroke="none"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><rect x="6.5" y="4.5" width="3.8" height="15" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.7" y="4.5" width="3.8" height="15" rx="1.2" fill="currentColor" stroke="none"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" stroke="none"/></svg>',
  repeat: '<svg viewBox="0 0 24 24"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 01-3 3H3"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5.5" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="18.5" r="1.6" fill="currentColor" stroke="none"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>',
  q: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 015 0c0 1.7-2.5 2-2.5 4M12 17h.01"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  shield: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
  text: '<svg viewBox="0 0 24 24"><path d="M4 7V5h16v2M9 19h6M12 5v14"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24"><path d="M17.9 17.9A10.1 10.1 0 0112 19c-6.5 0-10-7-10-7a18.5 18.5 0 015.1-5.9M9.9 5.2A9.1 9.1 0 0112 5c6.5 0 10 7 10 7a18.5 18.5 0 01-2.2 3.2M14.1 14.1a3 3 0 01-4.2-4.2M3 3l18 18"/></svg>',
  arrow: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  arrowLeft: '<svg viewBox="0 0 24 24"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
  chevDown: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3M8.5 21h7"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 010-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 014 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 010 4h-.1a1.7 1.7 0 00-1.5 1z"/></svg>',
};

/* ----------------------------------------------------- shared audio cue */
let sharedAudioCtx = null;

function unlockAudioCue() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AC();
    if (sharedAudioCtx.state === "suspended") sharedAudioCtx.resume().catch(() => {});
  } catch { /* ignore */ }
}

function playMistakeCue() {
  if (!set().soundCue) return;
  try { if (navigator.vibrate) navigator.vibrate([90, 50, 90]); } catch { /* ignore */ }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AC();
    const ctx = sharedAudioCtx;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const t0 = ctx.currentTime;
    const notes = [
      { off: 0, freq: 310, dur: 0.14 },
      { off: 0.16, freq: 245, dur: 0.19 },
    ];
    notes.forEach(({ off, freq, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t0 + off);
      gain.gain.setValueAtTime(0.0001, t0 + off);
      gain.gain.exponentialRampToValueAtTime(0.16, t0 + off + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + off + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + off);
      osc.stop(t0 + off + dur + 0.02);
    });
  } catch { /* ignore */ }
}

function playPronunciationCue() {
  if (!set().soundCue || set().pronSoundCue === false) return;
  try { if (navigator.vibrate) navigator.vibrate([25]); } catch { /* ignore */ }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AC();
    const ctx = sharedAudioCtx;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const t0 = ctx.currentTime;
    const notes = [
      { off: 0, freq: 587, dur: 0.065 },
      { off: 0.075, freq: 784, dur: 0.085 },
    ];
    notes.forEach(({ off, freq, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t0 + off);
      gain.gain.setValueAtTime(0.0001, t0 + off);
      gain.gain.exponentialRampToValueAtTime(0.06, t0 + off + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + off + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + off);
      osc.stop(t0 + off + dur + 0.015);
    });
  } catch { /* ignore */ }
}

/* ---------------------------------------------------------------- state */
const LS_KEY = "hifz.v1";
const DEFAULTS = {
  settings: {
    chunk: 5,
    numbering: "ahmadi",
    order: "juzamma",
    startSurah: 1,
    reciter: "Husary_Muallim_128kbps",
    speed: 1,
    listenReps: 3,
    readReps: 5,
    sabqiCount: 7,
    manzilPages: 5,
    strict: true,
    qsize: 30,
    theme: "dark",
    font: "Amiri Quran",
    pronunciation: true,
    voiceTier: "auto",
    freeFollow: true,
    instantFlags: true,
    strictChecking: false,
    soundCue: true,
    pronSoundCue: true,
  },
  mem: {},        // key -> { st: "sabqi"|"manzil"|"known", since, mis, rev, last }
  weak: {},       // key -> { mis, last } for practice verses not yet in S.mem
  lessons: [],    // { id, s, keys, created, accepted, step }
  log: {},        // date -> { n, sabaq, sabqi:{pass,mis}, manzil:{keys,pass,mis} }
  manzilAfter: null,
  lastRead: null,
  onboarded: false,
  uiThemeV2: true,
};

let S = load();
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY));
    if (raw && typeof raw === "object") {
      const settings = { ...DEFAULTS.settings, ...(raw.settings || {}) };
      const needsThemeMig = !raw.uiThemeV2;
      if (needsThemeMig && (!raw.settings || !raw.settings.theme || raw.settings.theme === "auto")) {
        settings.theme = "dark";
      }
      const next = {
        ...DEFAULTS,
        ...raw,
        settings,
        uiThemeV2: true,
        mem: raw.mem && typeof raw.mem === "object" ? raw.mem : {},
        weak: raw.weak && typeof raw.weak === "object" ? raw.weak : {},
        lessons: Array.isArray(raw.lessons) ? raw.lessons : [],
        log: raw.log && typeof raw.log === "object" ? raw.log : {},
      };
      if (needsThemeMig) {
        try { localStorage.setItem(LS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      }
      return next;
    }
  } catch { /* ignore */ }
  return JSON.parse(JSON.stringify(DEFAULTS));
}
function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(S)); }
  catch { toast("Could not save progress on this device"); }
}
const set = () => S.settings;
const num = () => S.settings.numbering;
const dayLog = (d = today()) => (S.log[d] = S.log[d] || { n: 0 });
const bump = (n = 1) => { dayLog().n += n; };

/* ------------------------------------------------------------- domain */
function getUnit(key) {
  const [s, a] = key.split(":").map(Number);
  const f = Quran.splitFirst(s);
  const text = a === 0 ? f.bism : a === 1 ? f.rest : Quran.surah(s).ayahs[a - 1];
  const n = num() === "ahmadi" && Quran.hasBism(s) ? a + 1 : a;
  return { key, s, a, n, text, bism: a === 0 };
}

function displayVerseRef(key, includeSurah = true) {
  const u = getUnit(key);
  const name = Quran.surah(u.s).tr;
  if (u.bism && num() !== "ahmadi") {
    return includeSurah ? `${name} · Bismillah` : "Bismillah";
  }
  return includeSurah ? `${name} ${u.s}:${u.n}` : `verse ${u.n}`;
}

const isMem = k => !!S.mem[k];
const memKeys = () => Object.keys(S.mem);

function studyOrder() {
  const o = set().order;
  if (o === "juzamma") return [1, ...range(114, 78), ...range(77, 67), ...range(2, 66)];
  if (o === "custom") { const a = +set().startSurah || 1; return [...range(a, 114), ...(a > 1 ? range(1, a - 1) : [])]; }
  return range(1, 114);
}

function chunkFrom(us, i) {
  const size = +set().chunk, out = [];
  let j = i;
  while (j < us.length && out.length < size && !isMem(us[j].key)) out.push(us[j++]);
  // don't leave a single orphan verse at the end of a surah
  if (j === us.length - 1 && !isMem(us[j].key) && size >= 3) out.push(us[j]);
  return out.map(u => u.key);
}

function nextChunk() {
  for (const s of studyOrder()) {
    const us = Quran.units(s, num());
    const i = us.findIndex(u => !isMem(u.key));
    if (i >= 0) return { s, keys: chunkFrom(us, i) };
  }
  return null;
}

const pending = () => S.lessons.find(l => !l.accepted);
const lessonById = id => S.lessons.find(l => l.id === id);

function lessonLabel(l, short) {
  const keys = num() === "standard" ? l.keys.filter(k => !k.endsWith(":0")) : l.keys;
  const src = keys.length ? keys : l.keys;
  const s = Quran.surah(l.s);
  const a = getUnit(src[0]).n;
  const b = getUnit(src[src.length - 1]).n;
  return (short ? "" : s.tr + " ") + l.s + ":" + (a === b ? a : a + "–" + b);
}

function createLesson(s, keys) {
  const old = pending();
  if (old) S.lessons = S.lessons.filter(l => l !== old);
  const l = { id: Date.now().toString(36), s, keys, created: today(), accepted: null, step: 0 };
  S.lessons.push(l); save();
  return l;
}

function accepted() {
  return S.lessons.filter(l => l.accepted).sort((a, b) => (a.accepted + a.id).localeCompare(b.accepted + b.id));
}

function sabqiLessons() {
  const acc = accepted();
  return acc.slice(Math.max(0, acc.length - set().sabqiCount));
}

function graduate() {
  const keep = new Set(sabqiLessons().map(l => l.id));
  accepted().forEach(l => {
    if (!keep.has(l.id)) {
      l.keys.forEach(k => { if (S.mem[k] && S.mem[k].st === "sabqi") S.mem[k].st = "manzil"; });
    }
  });
}

function manzilPool() {
  return memKeys()
    .filter(k => (S.mem[k].st === "manzil" || S.mem[k].st === "known") && (num() === "ahmadi" || !k.endsWith(":0")))
    .sort(byMushaf);
}

function manzilToday() {
  const lg = dayLog();
  if (lg.manzil && Array.isArray(lg.manzil.keys) && lg.manzil.keys.length) {
    const filtered = num() === "standard" ? lg.manzil.keys.filter(k => !k.endsWith(":0")) : lg.manzil.keys;
    if (filtered.length) return filtered;
  }
  const pool = manzilPool();
  if (!pool.length) return [];
  let i = 0;
  if (S.manzilAfter) {
    i = pool.findIndex(k => sortKey(k) > sortKey(S.manzilAfter));
    if (i < 0) i = 0;
  }
  const pages = new Set(), out = [];
  for (let c = 0; c < pool.length; c++) {
    const k = pool[(i + c) % pool.length];
    const [s, a] = k.split(":").map(Number);
    const p = Quran.pageOf(s, a);
    if (!pages.has(p) && pages.size >= set().manzilPages) break;
    pages.add(p); out.push(k);
  }
  return out;
}

const sabqiDone = () => !!(dayLog().sabqi && dayLog().sabqi.pass);
const manzilDone = () => !!(dayLog().manzil && dayLog().manzil.pass);
const sabaqToday = () => S.lessons.some(l => l.accepted === today());

function sabaqLock() {
  if (!set().strict) return null;
  if (sabaqToday()) return "done";
  if (sabqiLessons().length && !sabqiDone()) return "sabqi";
  return null;
}

function streak() {
  let n = 0, i = (S.log[today()] && S.log[today()].n) ? 0 : 1;
  while (S.log[daysAgo(i)] && S.log[daysAgo(i)].n > 0) { n++; i++; }
  return n;
}

function memorizedVerseCount() {
  return memKeys().filter(k => !k.endsWith(":0")).length;
}

function markMistakes(perKey) {
  const d = today();
  if (!S.weak || typeof S.weak !== "object") S.weak = {};
  Object.entries(perKey).forEach(([k, m]) => {
    const r = S.mem[k];
    if (r) {
      r.rev = (r.rev || 0) + 1;
      r.last = d;
      r.mis = m > 0 ? (r.mis || 0) + m : Math.max(0, (r.mis || 0) - 0.5);
      if (S.weak[k]) delete S.weak[k];
    } else if (m > 0) {
      const w = S.weak[k] || { mis: 0, last: d };
      w.mis = (w.mis || 0) + m;
      w.last = d;
      S.weak[k] = w;
    } else if (S.weak[k]) {
      S.weak[k].mis = Math.max(0, (S.weak[k].mis || 0) - 0.5);
      S.weak[k].last = d;
      if (S.weak[k].mis <= 0) delete S.weak[k];
    }
  });
}

function weakScore(k) {
  return (S.mem[k] && S.mem[k].mis) || (S.weak && S.weak[k] && S.weak[k].mis) || 0;
}

function weakKeys() {
  const keys = new Set();
  memKeys().forEach(k => { if ((S.mem[k].mis || 0) > 0) keys.add(k); });
  Object.keys(S.weak || {}).forEach(k => { if ((S.weak[k].mis || 0) > 0) keys.add(k); });
  return [...keys]
    .filter(k => num() === "ahmadi" || !k.endsWith(":0"))
    .sort((a, b) => weakScore(b) - weakScore(a))
    .slice(0, 30)
    .sort(byMushaf);
}

/* ------------------------------------------------------------- audio */
const Player = (() => {
  const audio = new Audio();
  audio.preload = "auto";
  let q = [], i = 0, rep = 0, reps = 1, loop = false, title = "", active = false;
  const listeners = new Set();

  function notify() {
    document.body.classList.toggle("has-player", active);
    for (const fn of listeners) {
      try { fn({ active, paused: audio.paused, key: q[i] ? q[i].key : null }); } catch { /* ignore */ }
    }
  }

  function highlight() {
    $$(".verse.playing").forEach(e => e.classList.remove("playing"));
    if (!active || !q[i]) return;
    const el = $(`.verse[data-key="${q[i].key}"]`);
    if (el) {
      el.classList.add("playing");
      const r = el.getBoundingClientRect();
      if (r.top < 80 || r.bottom > innerHeight - 210) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }

  function loadCur() {
    const it = q[i];
    if (!it) return stop();
    audio.src = Quran.audioUrl(set().reciter, it.s, it.a);
    audio.playbackRate = audio.defaultPlaybackRate = +set().speed || 1;
    audio.play().catch(() => {});
    highlight(); bar(); notify();
  }

  audio.addEventListener("ended", () => {
    if (!active) return;
    rep++;
    if (rep < reps) {
      audio.currentTime = 0;
      audio.play().catch(() => {});
      bar(); notify();
      return;
    }
    rep = 0; i++;
    if (i >= q.length) {
      if (loop) i = 0;
      else return stop();
    }
    loadCur();
  });

  audio.addEventListener("error", () => {
    if (active) { toast("Audio unavailable — check your connection"); stop(); }
  });
  audio.addEventListener("play", () => { bar(); notify(); });
  audio.addEventListener("pause", () => { if (active) { bar(); notify(); } });

  function play(keys, opts = {}) {
    if (!keys || !keys.length) return;
    q = keys.map(k => { const [s, a] = k.split(":").map(Number); return { key: k, s, a }; });
    i = Math.max(0, Math.min(opts.start || 0, q.length - 1));
    rep = 0; reps = opts.reps || 1; loop = !!opts.loop; title = opts.title || ""; active = true;
    loadCur();
  }
  function stop() {
    active = false;
    try { audio.pause(); } catch { /* ignore */ }
    highlight(); bar(); notify();
  }
  function toggle() {
    if (!active) return;
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  }
  function bar() {
    const el = $("#player");
    if (!el) return;
    if (!active || !q[i]) { el.hidden = true; el.innerHTML = ""; return; }
    const it = q[i], u = getUnit(it.key);
    el.hidden = false;
    el.innerHTML = `<div class="t"><b>${esc(title || Quran.surah(it.s).tr)}</b><span>${u.bism ? "Bismillah" : "Verse " + u.n}${reps > 1 ? ` · repeat ${rep + 1}/${reps}` : ""}${loop ? " · looping" : ""}</span></div>
      <button class="icon-btn" data-p="toggle" aria-label="${audio.paused ? "Play" : "Pause"}">${audio.paused ? ICON.play : ICON.pause}</button>
      <button class="icon-btn" data-p="stop" aria-label="Stop">${ICON.stop}</button>`;
  }
  $("#player").addEventListener("click", e => {
    const b = e.target.closest("[data-p]"); if (!b) return;
    b.dataset.p === "toggle" ? toggle() : stop();
  });

  function onState(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  return { play, stop, toggle, highlight, onState, get active() { return active; }, get paused() { return audio.paused; } };
})();

/* ------------------------------------------------------------- UI shell */
function toast(msg) {
  const t = $("#toast");
  if (!t) return;
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 2600);
}

let sheetCtrl = null;
let sheetLocked = false;
let sheetOnClose = null;

function sheet(html, onClick, opts = {}) {
  closeSheet({ silent: true });
  const sh = $("#sheet"), bd = $("#sheetBackdrop");
  sheetCtrl = new AbortController();
  sheetLocked = !!opts.locked;
  sheetOnClose = opts.onClose || null;
  const header = opts.title
    ? `<div class="sheet-head"><h2 class="sheet-title">${esc(opts.title)}</h2>${opts.subtitle ? `<p class="muted small sheet-sub">${esc(opts.subtitle)}</p>` : ""}${sheetLocked ? "" : `<button class="sheet-close" data-sheet-close aria-label="Close">${ICON.x}</button>`}</div>`
    : (sheetLocked ? "" : `<button class="sheet-close floating" data-sheet-close aria-label="Close">${ICON.x}</button>`);
  sh.innerHTML = `<div class="sheet-grab" aria-hidden="true"></div>${header}<div class="sheet-body">${html}</div>`;
  sh.hidden = false;
  bd.hidden = false;
  document.body.classList.add("sheet-open");
  sh.onclick = e => {
    if (!sheetLocked && e.target.closest("[data-sheet-close]")) { closeSheet(); return; }
    if (onClick) onClick(e);
  };
  sh.scrollTop = 0;
  return { el: sh, signal: sheetCtrl.signal };
}

function closeSheet(opts = {}) {
  if (sheetCtrl) {
    try { sheetCtrl.abort(); } catch { /* ignore */ }
    sheetCtrl = null;
  }
  const sh = $("#sheet"), bd = $("#sheetBackdrop");
  if (sh) { sh.hidden = true; sh.onclick = null; }
  if (bd) bd.hidden = true;
  document.body.classList.remove("sheet-open");
  $$(".verse.selected").forEach(e => e.classList.remove("selected"));
  const cb = sheetOnClose;
  sheetOnClose = null;
  sheetLocked = false;
  if (!opts.silent && cb) cb();
}

$("#sheetBackdrop").addEventListener("click", () => { if (!sheetLocked) closeSheet(); });
addEventListener("keydown", e => {
  if (e.key === "Escape" && !sheetLocked && !$("#sheet").hidden) closeSheet();
});

function applyTheme() {
  const r = document.documentElement;
  if (set().theme === "auto") r.removeAttribute("data-theme");
  else r.setAttribute("data-theme", set().theme);
  r.style.setProperty("--qsize", set().qsize + "px");
  r.style.setProperty("--quran-font", `"${set().font}", "Amiri Quran", serif`);
}

function setTop(title, opts = {}) {
  const titleEl = $("#topTitle");
  if (opts.titleHtml) titleEl.innerHTML = opts.titleHtml;
  else titleEl.textContent = title;
  $("#backBtn").hidden = !opts.back;
  $("#backBtn").onclick = opts.back ? () => { Player.stop(); location.hash = opts.back; } : null;
  $("#topRight").innerHTML = opts.right || "";
  document.body.classList.toggle("immersive", !!opts.immersive);
  $$(".tabbar a").forEach(a => a.classList.toggle("active", a.dataset.tab === opts.tab));
}
addEventListener("scroll", () => {
  const tb = $(".topbar");
  if (tb) tb.classList.toggle("scrolled", scrollY > 4);
}, { passive: true });

/* render verse text. Wraps last word + ayah medallion in .v-tail so circles never orphan. */
function wordsOf(keys) {
  const out = [];
  keys.forEach(k => {
    const u = getUnit(k);
    Quran.tokens(u.text).forEach(t => out.push({ key: k, t: t.t, mark: t.mark, i: out.length }));
  });
  return out;
}

function renderVerseInner(ws, ayaHtml, opts = {}) {
  if (!ws || !ws.length) return ayaHtml;
  const parts = ws.map(w => {
    if (w.mark) return `<span class="mark">${w.t}</span>`;
    const c = opts.cls ? opts.cls(w) : "";
    const txt = opts.text ? opts.text(w) : w.t;
    return `<span class="w${c ? " " + c : ""}" data-w="${w.i}">${txt}</span>`;
  });
  const last = parts.pop();
  return `${parts.length ? parts.join(" ") + " " : ""}<span class="v-tail">${last}&nbsp;${ayaHtml}</span>`;
}

function renderVerses(keys, words, opts = {}) {
  const byKey = {};
  words.forEach(w => (byKey[w.key] = byKey[w.key] || []).push(w));
  let html = "", lastS = null;
  keys.forEach(k => {
    const u = getUnit(k);
    if (opts.headers && u.s !== lastS) html += `<div class="page-mark">${esc(Quran.surah(u.s).tr)} · ${u.s}</div>`;
    lastS = u.s;
    const ayaHtml = `<span class="aya-no">${u.bism && num() !== "ahmadi" ? "﷽" : AR(u.n)}</span>`;
    const inner = renderVerseInner(byKey[k] || [], ayaHtml, opts);
    html += `<span class="verse ${opts.block ? "verse-block" : ""} ${opts.sel === k ? "selected" : ""}" data-key="${k}">${inner}</span> `;
  });
  return `<div class="mushaf ${opts.tap ? "tap" : ""}">${html}</div>`;
}

const NONJOIN = new Set([..."اأإآٱدذرزوؤءةى"]);
/* First-letter hint. Words starting with the article (ٱل / ال) show the
   letter after it as well, otherwise every hint would be the same alif. */
function firstLetter(t) {
  const ch = [...t];
  const need = /^[ٱاأإ]\p{M}*ل/u.test(t) && ch.length > 3 ? 3 : 1;
  let out = "", j = 0, base = 0, last = "";
  while (j < ch.length && base < need) {
    last = ch[j]; out += ch[j++]; base++;
    while (j < ch.length && /\p{M}/u.test(ch[j])) out += ch[j++];
  }
  return (j >= ch.length || NONJOIN.has(last)) ? out : out + "‍ـ";
}

function triggerWordShake(el) {
  if (!el) return;
  el.classList.remove("shake");
  // force reflow so repeated trigger works
  void el.offsetWidth;
  el.classList.add("shake");
  const clear = () => el.classList.remove("shake");
  el.addEventListener("animationend", clear, { once: true });
  setTimeout(clear, 950);
}

/* ------------------------------------------------------------- router */
const view = () => $("#view");
let cleanup = null;
let pendingAutoMic = null;

function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  closeSheet({ silent: true });
  const v = view();
  v.onclick = null;
  v.onchange = null;
  v.oninput = null;
  $("#topRight").onclick = null;
  $("#topTitle").onclick = null;
  document.body.classList.remove("mic-active", "has-mic-float");

  const parts = (location.hash.replace(/^#\/?/, "") || "today").split("/");
  const [r, a, b] = parts;
  window.scrollTo(0, 0);
  if (!Quran.verified) return renderBroken();
  switch (r) {
    case "today": return renderToday();
    case "mushaf": return renderSurah(S.lastRead || 1);
    case "quran": return renderSurahList();
    case "surah": return renderSurah(+a);
    case "learn": return renderLearn(a);
    case "test": return renderTest(a, b);
    case "progress": return renderProgress();
    case "more": return renderMore();
    case "settings": return renderSettings();
    case "library": return renderLibrary();
    case "about": return renderAbout();
    default: location.hash = "#/today";
  }
}
addEventListener("hashchange", route);

function renderBroken() {
  setTop("Text check failed");
  view().innerHTML = `<div class="card"><div class="notice-bad">The Quran text on this device did not pass the integrity check, so it will not be shown.</div>
  <p class="muted small">The app compares every letter against a fingerprint of the verified Tanzil text. Please reload, or reinstall the app if this keeps happening.</p>
  <button class="btn primary block" onclick="location.reload()">Reload</button></div>`;
}

/* ------------------------------------------------------- QUICK PICKER */
function openSurahPicker(currentSurah) {
  let tab = "surahs";
  const body = `
    <div class="search picker-search">
      ${ICON.search}
      <input class="input" id="pickerQ" placeholder="Search surah name, Arabic, or number" autocomplete="off">
      <button class="search-clr" id="pickerClr" aria-label="Clear search" hidden>${ICON.x}</button>
    </div>
    <div class="seg seg-full" id="pickerTabs" style="margin-bottom:12px">
      <button data-ptab="surahs" class="on">Surahs (114)</button>
      <button data-ptab="juz">By Juz (30)</button>
    </div>
    <div id="pickerList"></div>
    <a class="btn ghost block" style="margin-top:12px" href="#/quran" data-sheet-close>Browse full index & memorized filter ${ICON.arrow}</a>`;

  const sh = sheet(body, e => {
    const tBtn = e.target.closest("[data-ptab]");
    if (tBtn) {
      tab = tBtn.dataset.ptab;
      $$("#pickerTabs button", sh.el).forEach(b => b.classList.toggle("on", b.dataset.ptab === tab));
      renderList();
      return;
    }
    const link = e.target.closest("a[href]");
    if (link) closeSheet();
  }, { title: "Jump to Surah or Juz" });

  const qInput = $("#pickerQ", sh.el);
  const clrBtn = $("#pickerClr", sh.el);
  const listEl = $("#pickerList", sh.el);

  function renderList() {
    if (tab === "juz") {
      listEl.innerHTML = `<div class="juz-picker">${range(1, 30).map(j => {
        const ref = Quran.data.juz[j - 1];
        const sObj = Quran.surah(ref[0]);
        return `<a class="juz-card" href="#/surah/${ref[0]}"><b>Juz ${j}</b><span>${esc(sObj.tr)}</span></a>`;
      }).join("")}</div>`;
      return;
    }
    const t = qInput.value.trim().toLowerCase();
    clrBtn.hidden = !t;
    const norm = x => x.toLowerCase().replace(/[^a-z0-9]/g, "");
    const list = Quran.surahs.filter(s =>
      !t || String(s.n) === t || norm(s.tr).includes(norm(t)) || s.en.toLowerCase().includes(t) || s.ar.includes(t)
    );
    listEl.innerHTML = `<div class="slist compact">${list.map(s => `
      <a class="sitem ${s.n === currentSurah ? "current" : ""}" href="#/surah/${s.n}">
        <div class="snum">${s.n}</div>
        <div class="grow"><div class="name">${esc(s.tr)}</div><div class="sub">${esc(s.en)} · ${Quran.verseCount(s.n, num())} v · J${Quran.juzOf(s.n, 1)}</div></div>
        <div class="ar">${esc(s.ar.replace(/^سُورَةُ\s*/, ""))}</div>
      </a>`).join("") || `<div class="empty">No surah found</div>`}</div>`;
  }

  qInput.addEventListener("input", () => {
    if (tab !== "surahs") {
      tab = "surahs";
      $$("#pickerTabs button", sh.el).forEach(b => b.classList.toggle("on", b.dataset.ptab === tab));
    }
    renderList();
  }, { signal: sh.signal });

  clrBtn.addEventListener("click", () => {
    qInput.value = "";
    renderList();
    qInput.focus();
  }, { signal: sh.signal });

  renderList();
}

/* ----------------------------------------------------- DISPLAY SHEET */
function openDisplaySheet(onChange) {
  const draw = () => {
    const r = set();
    const opt = (name, val, label, sub) =>
      `<button data-set="${name}" data-val="${val}" class="${String(r[name]) === String(val) ? "on" : ""}"><b>${label}</b>${sub ? `<small>${sub}</small>` : ""}</button>`;
    const body = `
      <div class="field">
        <div class="row between" style="margin-bottom:6px"><span class="field-lbl">Text size</span><span class="pill brand tnum" id="qszVal">${r.qsize}px</span></div>
        <input type="range" class="slider" min="22" max="48" value="${r.qsize}" id="qsz">
        <div class="mushaf sample-preview">${esc(Quran.surah(1).ayahs[1])}</div>
      </div>
      <div class="field"><span>Quran font</span><div class="choice cols-2">${opt("font", "Amiri Quran", "Amiri Quran")}${opt("font", "Scheherazade New", "Scheherazade")}</div></div>
      <div class="field"><span>Appearance</span><div class="choice cols-3">${opt("theme", "auto", "Auto")}${opt("theme", "light", "Light")}${opt("theme", "dark", "Dark")}</div></div>
      <div class="field"><span>Voice checker</span>
        <div class="choice cols-3" style="margin-bottom:10px">
          ${opt("voiceTier", "auto", "Auto", "Best for device")}
          ${opt("voiceTier", "full", "Full", "~68 MB, sharper on phones")}
          ${opt("voiceTier", "lite", "Lite", "~25 MB, fastest")}
        </div>
        <div class="toggle-list">
          <label class="toggle-row"><div class="grow"><b>Follow anywhere on Mushaf</b><small>Auto-jump to any surah or verse you recite</small></div><span class="switch"><input type="checkbox" data-toggle="freeFollow" ${r.freeFollow !== false ? "checked" : ""}><span></span></span></label>
          <label class="toggle-row"><div class="grow"><b>Pronunciation & Tajweed (V5)</b><small>Check harakat, letters, madd, ghunnah & qalqalah</small></div><span class="switch"><input type="checkbox" data-toggle="pronunciation" ${r.pronunciation ? "checked" : ""}><span></span></span></label>
          <label class="toggle-row"><div class="grow"><b>Strict checking</b><small>Lower confidence bar (0.45 vs 0.60) to catch slight slips</small></div><span class="switch"><input type="checkbox" data-toggle="strictChecking" ${r.strictChecking ? "checked" : ""}><span></span></span></label>
          <label class="toggle-row"><div class="grow"><b>Instant amber highlights</b><small>Show provisional flags before word confirmation</small></div><span class="switch"><input type="checkbox" data-toggle="instantFlags" ${r.instantFlags ? "checked" : ""}><span></span></span></label>
          <label class="toggle-row"><div class="grow"><b>Audio alert cue</b><small>Gentle double-tap tone on confirmed mistakes</small></div><span class="switch"><input type="checkbox" data-toggle="soundCue" ${r.soundCue ? "checked" : ""}><span></span></span></label>
          <label class="toggle-row"><div class="grow"><b>Pronunciation cue</b><small>Subtle chime on vowel & tajweed flags</small></div><span class="switch"><input type="checkbox" data-toggle="pronSoundCue" ${r.pronSoundCue !== false ? "checked" : ""}><span></span></span></label>
        </div>
      </div>
      <div class="field"><span>Verse numbering</span><div class="choice cols-2">${opt("numbering", "ahmadi", "Ahmadi", "Bismillah = v1")}${opt("numbering", "standard", "Standard", "Heading only")}</div></div>`;
    const bodyEl = $(".sheet-body", $("#sheet"));
    if (bodyEl) bodyEl.innerHTML = body;
  };

  const sh = sheet(`<div class="sheet-body-inner"></div>`, null, { title: "Display & Voice" });
  draw();

  sh.el.addEventListener("click", e => {
    const b = e.target.closest("[data-set]");
    if (!b) return;
    const key = b.dataset.set;
    let v = b.dataset.val;
    if (v === "true") v = true;
    else if (v === "false") v = false;
    else if (!isNaN(+v)) v = +v;
    const numberingChanged = key === "numbering" && set().numbering !== v;
    const tierChanged = key === "voiceTier" && set().voiceTier !== v;
    set()[key] = v; save(); applyTheme();
    if (tierChanged) {
      resetTilawa();
      toast(`Voice model set to ${v} (~${getApproxMB(v)} MB)`);
    }
    if (numberingChanged) { closeSheet(); route(); return; }
    draw();
    if (onChange) onChange(key);
  }, { signal: sh.signal });

  sh.el.addEventListener("change", e => {
    const t = e.target.closest("[data-toggle]");
    if (!t) return;
    set()[t.dataset.toggle] = !!t.checked;
    save();
    if (onChange) onChange(t.dataset.toggle);
  }, { signal: sh.signal });

  sh.el.addEventListener("input", e => {
    if (e.target.id === "qsz") {
      const val = +e.target.value;
      set().qsize = val; applyTheme(); save();
      const lbl = $("#qszVal", sh.el);
      if (lbl) lbl.textContent = val + "px";
    }
  }, { signal: sh.signal });
}

/* ------------------------------------------------------------- TODAY */
function hijri() {
  try { return new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { day: "numeric", month: "long", year: "numeric" }).format(new Date()); }
  catch { return ""; }
}
function gregDate() {
  try { return new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long" }).format(new Date()); }
  catch { return today(); }
}

function renderToday() {
  setTop("Hifz", {
    tab: "today",
    right: `<a class="icon-btn" href="#/settings" aria-label="Settings">${ICON.gear}</a>`,
  });
  graduate();
  const p = pending(), nx = p ? null : nextChunk(), lock = sabaqLock();
  const sq = sabqiLessons(), mz = manzilToday();
  const tasks = [sabaqToday(), sq.length ? sabqiDone() : null, mz.length ? manzilDone() : null].filter(x => x !== null);
  const doneN = tasks.filter(Boolean).length;
  const mv = memorizedVerseCount();

  // Live bento stats
  const now = new Date();
  const shortDate = now.getDate() + " " + now.toLocaleDateString("en", { month: "short" });
  const weekday = now.toLocaleDateString("en", { weekday: "long" });
  const hDate = hijri();
  const subTime = weekday + (hDate ? " · " + hDate : "");
  const L = p || (nx && { s: nx.s, keys: nx.keys });
  const curS = S.lastRead || (L ? L.s : 1);
  const curJuz = Quran.juzOf(curS, 1);
  const stk = streak();
  const pct = Math.min(100, mv / 6236 * 100);
  const pctDisplay = pct >= 10 ? String(Math.round(pct)) : pct > 0 ? pct.toFixed(1) : "0";
  const capVisualPct = mv === 0 ? 10 : Math.max(12, Math.min(100, pct));

  const ratio = tasks.length ? doneN / tasks.length : 0;
  const dialR = 68;
  const dialCirc = 2 * Math.PI * dialR;
  const dashOffset = dialCirc * (1 - ratio);
  const angleRad = (ratio * 360 - 90) * Math.PI / 180;
  const dotX = 80 + dialR * Math.cos(angleRad);
  const dotY = 80 + dialR * Math.sin(angleRad);
  const dialTicks = Array.from({ length: 24 }, (_, idx) => {
    const a = (idx * 15 - 90) * Math.PI / 180;
    const x1 = 80 + 75 * Math.cos(a);
    const y1 = 80 + 75 * Math.sin(a);
    const r2 = idx % 6 === 0 ? 79 : 77.5;
    const x2 = 80 + r2 * Math.cos(a);
    const y2 = 80 + r2 * Math.sin(a);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="dial-tick${idx % 6 === 0 ? " is-major" : ""}"/>`;
  }).join("");

  const stkR = 26;
  const stkCirc = 2 * Math.PI * stkR;
  const stkFrac = stk > 0 ? Math.max(0.18, Math.min(1, stk / 30)) : 0.06;
  const stkOffset = stkCirc * (1 - stkFrac);

  const recObj = RECITERS.find(r => r.id === set().reciter);
  const reciterShort = recObj ? recObj.name.split(" ").pop().replace(/^Al-|^As-/, "") : "Husary";

  let lessonShortLabel = "Complete", tagCls = "ok", tagText = "Done", openAct = "go", openHref = "#/quran";
  if (L) {
    lessonShortLabel = lessonLabel(L);
    if (lock === "done") {
      tagCls = "ok"; tagText = "Accepted"; openAct = "go"; openHref = "#/surah/" + L.s;
    } else if (lock === "sabqi") {
      tagCls = "warn"; tagText = "Sabqi"; openAct = "go"; openHref = "#/test/sabqi";
    } else if (p) {
      tagCls = "gold"; tagText = `Step ${Math.min((p.step || 0) + 1, STEPS.length)}/${STEPS.length}`; openAct = "start-sabaq"; openHref = "#/learn/" + p.id;
    } else {
      tagCls = "brand"; tagText = "Sabaq"; openAct = "start-sabaq"; openHref = "";
    }
  }

  // Sabaq card
  let sabaq;
  if (!L) {
    sabaq = `<div class="card lesson done"><div class="num">✓</div><div class="lesson-head"><h3>Sabaq</h3><span class="pill ok">Complete</span></div><div class="sub">Alhamdulillah — the entire Quran is marked as memorized.</div></div>`;
  } else {
    const label = lessonLabel(L), u0 = getUnit(L.keys[0]);
    const status = lock === "done" ? `<span class="pill ok">${ICON.check} Accepted today</span>`
      : lock === "sabqi" ? `<span class="pill warn">Recite Sabqi first</span>`
      : p ? `<span class="pill gold">Step ${Math.min((p.step || 0) + 1, STEPS.length)} of ${STEPS.length}</span>`
      : `<span class="pill brand">New · ${L.keys.length} verses</span>`;
    sabaq = `<div class="card lesson ${lock === "done" ? "done" : ""} ${lock === "sabqi" ? "locked" : ""}">
      <div class="num">${lock === "done" ? "✓" : "1"}</div>
      <div class="lesson-head"><h3>Sabaq <span class="muted small">· new lesson</span></h3>${status}</div>
      <div class="sub">${esc(label)} · ${esc(Quran.surah(L.s).en)}</div>
      <div class="ar-preview">${esc(u0.text)}</div>
      <div class="actions">
        ${lock === "done" ? (set().strict ? `<span class="muted small">Your Ustad gives one new sabaq a day. Come back tomorrow, in shāʾ Allāh.</span>` : "")
        : lock === "sabqi" ? `<button class="btn" data-act="go" data-href="#/test/sabqi">Recite Sabqi first</button>`
        : `<button class="btn primary" data-act="start-sabaq">${p ? "Continue sabaq" : "Begin sabaq"} ${ICON.arrow}</button>
           <button class="btn ghost" data-act="listen-next">${ICON.play} Listen</button>`}
      </div></div>`;
  }

  // Sabqi card
  const sqLog = dayLog().sabqi;
  const sabqi = `<div class="card lesson ${sabqiDone() ? "done" : ""}">
    <div class="num">${sabqiDone() ? "✓" : "2"}</div>
    <div class="lesson-head"><h3>Sabqi <span class="muted small">· last ${set().sabqiCount} lessons</span></h3>
      ${sq.length ? (sabqiDone() ? `<span class="pill ok">Passed · ${sqLog.mis} mis</span>` : sqLog ? `<span class="pill bad">Repeat · ${sqLog.mis} mis</span>` : `<span class="pill">${sq.reduce((n, l) => n + l.keys.length, 0)} verses</span>`) : ""}</div>
    ${sq.length ? `<div class="chips">${sq.map(l => `<span class="pill ${l.accepted === today() ? "gold" : ""}">${esc(lessonLabel(l))}</span>`).join("")}</div>
      <div class="actions"><button class="btn ${sabqiDone() ? "" : "primary"}" data-act="go" data-href="#/test/sabqi">${sabqiDone() ? "Recite again" : "Recite Sabqi"} ${ICON.arrow}</button></div>`
    : `<div class="sub">Your accepted lessons from the last ${set().sabqiCount} days appear here for daily revision.</div>`}
  </div>`;

  // Manzil card
  const mLog = dayLog().manzil;
  let mzLabel = "";
  if (mz.length) {
    const a = getUnit(mz[0]), b = getUnit(mz[mz.length - 1]);
    mzLabel = `${Quran.surah(a.s).tr} ${a.s}:${a.n} → ${Quran.surah(b.s).tr} ${b.s}:${b.n}`;
  }
  const manzil = `<div class="card lesson ${manzilDone() ? "done" : ""}">
    <div class="num">${manzilDone() ? "✓" : "3"}</div>
    <div class="lesson-head"><h3>Manzil <span class="muted small">· older revision</span></h3>
      ${mz.length ? (manzilDone() ? `<span class="pill ok">Passed</span>` : mLog && mLog.mis != null ? `<span class="pill bad">${mLog.mis} mis · repeat</span>` : `<span class="pill">${mz.length} verses · ≈${set().manzilPages}p</span>`) : ""}</div>
    ${mz.length ? `<div class="sub">${esc(mzLabel)}</div>
      <div class="actions"><button class="btn ${manzilDone() ? "" : "primary"}" data-act="go" data-href="#/test/manzil">${manzilDone() ? "Recite again" : "Recite Manzil"} ${ICON.arrow}</button></div>`
    : `<div class="sub">Lessons move here after Sabqi. Already know some surahs? <a href="#/quran" class="inline-link">Mark them as memorized</a> to start Manzil now.</div>`}
  </div>`;

  // Ustad note
  let note;
  if (!memKeys().length && !p) note = `Bismillah! Begin with <b>${esc(L ? lessonLabel(L) : "")}</b>. Listen first, then repeat after the Qari until the words sit on your tongue.`;
  else if (lock === "sabqi") note = sqLog ? `Your Sabqi had <b>${sqLog.mis}</b> mistakes. Revise it and recite again — a new sabaq is built on a firm sabqi.` : `First recite your <b>Sabqi</b> to me. When it is firm, I will unlock today’s new sabaq.`;
  else if (lock === "done" && !manzilDone() && mz.length) note = `Sabaq accepted, mā shāʾ Allāh. Finish your <b>Manzil</b> so older verses stay bright.`;
  else if (doneN === tasks.length && tasks.length) note = `Mā shāʾ Allāh — all of today’s lessons are complete. Read today’s sabaq once more before you sleep.`;
  else if (p) note = `Continue your sabaq. Do not hurry — repeat until you can recite without looking.`;
  else note = `Recite your Sabqi and Manzil, then take your new sabaq.`;

  const wk = weakKeys();
  const isAudioPlaying = Player.active && !Player.paused;

  view().innerHTML = `
    <div class="bento-home">
      <section class="bento-main">
        <div class="bento-top-row">
          <div class="bento-date-block">
            <div class="bento-date-big">${esc(shortDate)}</div>
            <div class="bento-sub-time">${esc(subTime)}</div>
          </div>
          <div class="bento-badges">
            <a class="bento-badge" href="#/surah/${curS}" title="Juz ${curJuz}">J${curJuz}</a>
            <a class="bento-badge is-accent" href="#/progress" title="${stk} day streak">${stk}</a>
          </div>
        </div>
        <div class="bento-block">
          <div class="bento-block-meta">
            <small>Current lesson</small>
            <div class="bento-block-row"><b>${esc(lessonShortLabel)}</b><span class="bento-tag ${tagCls}">${esc(tagText)}</span></div>
          </div>
          <div class="bento-block-btns">
            <button class="tactile-circle" data-act="listen-next" aria-label="Listen to lesson">${ICON.play}</button>
            <button class="tactile-circle is-coral" data-act="${openAct}" data-href="${openHref}" aria-label="Open lesson">${ICON.arrow}</button>
          </div>
        </div>
        <div class="bento-split">
          <div class="bento-dial-wrap">
            <div class="bento-dial">
              <svg class="bento-dial-svg" viewBox="0 0 160 160" aria-hidden="true">
                <g class="dial-ticks">${dialTicks}</g>
                <circle class="dial-track" cx="80" cy="80" r="${dialR}" fill="none"/>
                <circle class="dial-progress" cx="80" cy="80" r="${dialR}" fill="none" stroke-dasharray="${dialCirc.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}" transform="rotate(-90 80 80)"/>
                <circle class="dial-dot" cx="${dotX.toFixed(2)}" cy="${dotY.toFixed(2)}" r="5.5"/>
              </svg>
              <div class="bento-dial-center">
                <div class="bento-dial-val">${doneN}/${tasks.length || 1}</div>
                <div class="bento-dial-sub">today's plan</div>
              </div>
            </div>
          </div>
          <div class="bento-media">
            <div class="bento-blob-card"><span class="blob-dot"><i></i></span><div class="bento-blob"></div></div>
            <div class="bento-media-lbl">${esc(Quran.surah(curS).tr)} · ${esc(reciterShort)}</div>
            <div class="bento-twin">
              <button data-act="open-mushaf" aria-label="Open Mushaf">${ICON.arrowLeft}</button>
              <button class="is-playing-target${isAudioPlaying ? " is-active" : ""}" data-act="toggle-audio" aria-label="${isAudioPlaying ? "Pause recitation" : "Play recitation"}">${isAudioPlaying ? ICON.pause : ICON.play}</button>
            </div>
          </div>
        </div>
      </section>

      <div class="bento-action-bar">
        <button class="bento-action-pill" data-act="live-mic"><span class="spark">✦</span><span>Start reciting</span></button>
        <button class="bento-action-plus" data-act="open-picker" aria-label="Pick Surah or Juz">+</button>
      </div>

      <div class="bento-trio">
        <a class="bento-capsule-card" href="#/progress">
          <div class="cap-val">${pctDisplay}%</div>
          <div class="cap-sub">memorized</div>
          <div class="bento-capsule-track"><div class="bento-capsule-fill" style="--fill-pct:${capVisualPct}%"></div></div>
        </a>
        <button class="bento-orb-card" data-act="live-mic">
          <div><div class="orb-title">Recite Live</div><div class="orb-sub">Tilawa V5</div></div>
          <div class="bento-orb"><span class="bento-orb-core"></span></div>
          <div><div class="orb-title">Tap to begin</div><div class="orb-sub">anywhere</div></div>
        </button>
        <div class="bento-stack">
          <div class="bento-toggle-card">
            <div class="tog-title">Tajweed V5</div>
            <div class="tog-sub" id="bentoTajState">${set().pronunciation ? "Active" : "Off"}</div>
            <label class="switch xl"><input type="checkbox" data-bento-toggle="pronunciation" ${set().pronunciation ? "checked" : ""}><span></span></label>
          </div>
          <a class="bento-streak-card" href="#/progress">
            <div class="bento-streak-ring">
              <svg viewBox="0 0 64 64" aria-hidden="true">
                <circle class="streak-track" cx="32" cy="32" r="${stkR}" fill="none"/>
                <circle class="streak-progress" cx="32" cy="32" r="${stkR}" fill="none" stroke-dasharray="${stkCirc.toFixed(2)}" stroke-dashoffset="${stkOffset.toFixed(2)}" transform="rotate(-90 32 32)"/>
              </svg>
              <b>${stk}</b>
            </div>
            <div class="tog-sub">day streak</div>
          </a>
        </div>
      </div>
    </div>
    <div class="ustad-note"><div class="av">U</div><div>${note}</div></div>
    <div class="h-sec">Daily Sabaq · Sabqi · Manzil</div>
    ${sabaq}${sabqi}${manzil}
    ${wk.length ? `<div class="h-sec">Strengthen</div>
      <a class="card tight row link-card" href="#/test/practice/weak"><div class="grow"><b>Weak verses</b><div class="muted small">${wk.length} verse${wk.length === 1 ? "" : "s"} needing review</div></div><span class="pill bad tnum">${wk.length}</span>${ICON.arrow}</a>` : ""}
    ${S.lastRead ? `<div class="h-sec">Continue reading</div>
      <a class="card tight row link-card" href="#/surah/${S.lastRead}"><div class="grow"><b>${esc(Quran.surah(S.lastRead).tr)}</b><div class="muted small">Surah ${S.lastRead} · ${esc(Quran.surah(S.lastRead).en)}</div></div><span class="ar-mini">${esc(Quran.surah(S.lastRead).ar.replace(/^سُورَةُ\s*/, ""))}</span></a>` : ""}
  `;

  const unsubPlayer = Player.onState(st => {
    const btn = $(".bento-twin .is-playing-target");
    if (!btn) return;
    const playing = st.active && !st.paused;
    btn.innerHTML = playing ? ICON.pause : ICON.play;
    btn.setAttribute("aria-label", playing ? "Pause recitation" : "Play recitation");
    btn.classList.toggle("is-active", playing);
  });

  view().onclick = e => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const act = b.dataset.act;
    if (act === "go" && b.dataset.href) location.hash = b.dataset.href;
    else if (act === "start-sabaq") { const l = pending() || createLesson(nx.s, nx.keys); location.hash = "#/learn/" + l.id; }
    else if (act === "listen-next") {
      if (L) Player.play(L.keys, { reps: 1, title: "Sabaq · " + lessonLabel(L) });
      else Player.play(Quran.units(curS, num()).map(u => u.key), { reps: 1, title: Quran.surah(curS).tr });
    } else if (act === "toggle-audio") {
      if (Player.active) Player.toggle();
      else Player.play(Quran.units(curS, num()).map(u => u.key), { title: Quran.surah(curS).tr });
    } else if (act === "open-picker") {
      openSurahPicker(curS);
    } else if (act === "open-mushaf") {
      location.hash = "#/surah/" + curS;
    } else if (act === "live-mic") {
      unlockAudioCue();
      if (isMicSupported()) {
        try {
          pendingAutoMic = { prepared: prepareMicInGesture() };
        } catch {
          pendingAutoMic = null;
        }
      } else {
        pendingAutoMic = null;
      }
      location.hash = "#/surah/" + (S.lastRead || 1);
    }
  };

  view().onchange = e => {
    const tg = e.target.closest('[data-bento-toggle="pronunciation"]');
    if (!tg) return;
    set().pronunciation = !!tg.checked;
    save();
    const lbl = $("#bentoTajState");
    if (lbl) lbl.textContent = tg.checked ? "Active" : "Off";
    toast(tg.checked ? "Tajweed V5 active" : "Tajweed V5 off");
  };

  cleanup = () => {
    unsubPlayer();
  };
}

/* ------------------------------------------------------------- QURAN list */
function surahPct(s) {
  const us = Quran.units(s, "standard");
  return us.filter(u => isMem(u.key)).length / us.length;
}

function renderSurahList() {
  setTop("The Holy Quran", { tab: "quran", back: "#/mushaf" });
  const q = renderSurahList.q || "";
  let filter = renderSurahList.filter || "all";

  view().innerHTML = `
    <div class="search">
      ${ICON.search}
      <input class="input" id="sq" placeholder="Search surah name, Arabic, or number" value="${esc(q)}" autocomplete="off">
      <button class="search-clr" id="sqClr" aria-label="Clear search" ${q ? "" : "hidden"}>${ICON.x}</button>
    </div>
    <div class="seg seg-full" id="qTabs" style="margin-bottom:12px">
      <button data-f="all" class="${filter === "all" ? "on" : ""}">Surahs (114)</button>
      <button data-f="juz" class="${filter === "juz" ? "on" : ""}">By Juz (30)</button>
      <button data-f="mem" class="${filter === "mem" ? "on" : ""}">Memorized</button>
    </div>
    <div id="slistWrap"></div>`;

  const sq = $("#sq"), sqClr = $("#sqClr"), wrap = $("#slistWrap");

  const draw = () => {
    const t = sq.value.trim().toLowerCase();
    renderSurahList.q = t;
    renderSurahList.filter = filter;
    sqClr.hidden = !t;
    $$("#qTabs button").forEach(b => b.classList.toggle("on", b.dataset.f === filter));

    if (filter === "juz" && !t) {
      wrap.innerHTML = `<div class="juz-picker wide">${range(1, 30).map(j => {
        const ref = Quran.data.juz[j - 1];
        const sObj = Quran.surah(ref[0]);
        return `<a class="juz-card" href="#/surah/${ref[0]}"><b>Juz ${j}</b><span>${esc(sObj.tr)} · ${ref[0]}:${ref[1]}</span></a>`;
      }).join("")}</div>`;
      return;
    }

    const norm = x => x.toLowerCase().replace(/[^a-z0-9]/g, "");
    let list = Quran.surahs.filter(s =>
      !t || String(s.n) === t || norm(s.tr).includes(norm(t)) || s.en.toLowerCase().includes(t) || s.ar.includes(t)
    );
    if (filter === "mem") list = list.filter(s => surahPct(s.n) > 0);

    if (!list.length) {
      wrap.innerHTML = `<div class="card empty">${filter === "mem" && !t ? "No memorized surahs yet. Open any surah and mark it from Options, or start a Sabaq in Teacher." : "No surah matches your search."}</div>`;
      return;
    }

    wrap.innerHTML = `<div class="slist">${list.map(s => {
      const p = surahPct(s.n);
      return `<a class="sitem" href="#/surah/${s.n}">
        <div class="snum">${s.n}</div>
        <div class="grow">
          <div class="name">${esc(s.tr)}</div>
          <div class="sub">${esc(s.en)} · ${Quran.verseCount(s.n, num())} verses · ${s.type === "Meccan" ? "Makki" : "Madani"}</div>
          ${p > 0 ? `<div class="mini-bar"><i style="width:${Math.round(p * 100)}%"></i></div>` : ""}
        </div>
        <div class="ar">${esc(s.ar.replace(/^سُورَةُ\s*/, ""))}</div>
      </a>`;
    }).join("")}</div>`;
  };

  sq.addEventListener("input", () => {
    if (filter === "juz" && sq.value.trim()) filter = "all";
    draw();
  });
  sqClr.addEventListener("click", () => {
    sq.value = "";
    draw();
    sq.focus();
  });
  $("#qTabs").addEventListener("click", e => {
    const b = e.target.closest("[data-f]"); if (!b) return;
    filter = b.dataset.f;
    draw();
  });
  draw();
}

/* ------------------------------------------------------------- SURAH reader */
function renderSurah(s) {
  if (!(s >= 1 && s <= 114)) {
    if (pendingAutoMic) { try { pendingAutoMic.prepared?.release(); } catch { /* ignore */ } pendingAutoMic = null; }
    location.hash = "#/quran";
    return;
  }
  let curSurah = s;
  let S_ = Quran.surah(curSurah);
  let us = [];
  let keys = [];
  let words = [];
  let real = [];
  let posOf = new Map();
  let wordMap = new Map();
  let ranges = [];
  let bismWordIndices = [];

  S.lastRead = curSurah; save();

  let disposed = false;
  let jumpBannerTimer = null;
  let swapTimer = null;
  const peekTimers = new Map();
  const wordEls = new Map();

  const M = {
    engine: isTilawaReady() ? "ready" : "idle", // "ready" | "preloading" | "idle" | "error"
    phase: "idle", // "idle" | "starting" | "listening" | "error"
    state: "acquiring",
    progress: 0,
    progressStage: "",
    err: "",
    note: "",
    heard: "",
    readingFrom: "",
    level: 0,
    freeMode: set().freeFollow !== false,
    cursorIdx: -1,
    hide: false,
    peeks: new Set(),
    recitedSet: new Set(),
    activeEvents: new Map(), // ev.id -> event info
    buzzedIds: new Set(),
    lastFlag: null,
    active: null,
    abort: null,
    prepared: null,
  };

  function syncTopPlayIcon(st) {
    const btn = $('[data-top="play"]');
    if (!btn) return;
    const isPlaying = st ? st.active : Player.active;
    btn.innerHTML = isPlaying ? ICON.stop : ICON.play;
    btn.setAttribute("aria-label", isPlaying ? "Stop audio" : "Play surah");
    btn.classList.toggle("is-active", isPlaying);
  }

  function updateTopBarForSurah() {
    setTop(S_.tr, {
      tab: "quran",
      immersive: false,
      titleHtml: `<button class="surah-pill" data-open-picker aria-label="Switch Surah or Juz"><span class="sp-num">${curSurah}</span><span class="sp-name">${esc(S_.tr)}</span><span class="sp-chev">${ICON.chevDown}</span></button>`,
      right: `<button class="icon-btn" data-top="play" aria-label="${Player.active ? "Stop audio" : "Play surah"}">${Player.active ? ICON.stop : ICON.play}</button><button class="icon-btn" data-top="menu" aria-label="Surah options">${ICON.more}</button>`,
    });
    document.body.classList.add("has-mic-float");
  }

  function buildSurahModel(targetS) {
    curSurah = targetS;
    S_ = Quran.surah(curSurah);
    us = Quran.units(curSurah, num());
    keys = us.map(u => u.key);
    words = wordsOf(keys);
    real = words.filter(w => !w.mark);
    posOf = new Map(real.map((w, i) => [w.i, i]));
    wordMap = buildTilawaWordMap(words, posOf, Quran.hasBism);
    ranges = keysToTanzilRanges(keys, Quran.hasBism);
    bismWordIndices = words.filter(w => !w.mark && w.key === curSurah + ":0").map(w => w.i);
  }

  function buildSurahBannerHtml() {
    const pct = surahPct(curSurah);
    return `<div class="ar">${esc(S_.ar)}</div>
      <div class="meta">${esc(S_.en)} · ${S_.type === "Meccan" ? "Makki" : "Madani"} · ${Quran.verseCount(curSurah, num())} verses · Juz ${Quran.juzOf(curSurah, 1)} · p. ${Quran.pageOf(curSurah, 1)}</div>
      ${pct > 0 ? `<div style="margin-top:8px"><span class="pill ok">${Math.round(pct * 100)}% memorized</span></div>` : ""}`;
  }

  function buildMushafInnerHtml() {
    const byKey = {};
    words.forEach(w => (byKey[w.key] = byKey[w.key] || []).push(w));
    let html = "", lastPage = null;
    us.forEach(u => {
      const pg = Quran.pageOf(u.s, u.a);
      if (pg !== lastPage && lastPage !== null) {
        html += `<span class="page-mark">Page ${pg} · Juz ${Quran.juzOf(u.s, u.a)}</span>`;
      }
      lastPage = pg;
      const ayaHtml = `<span class="aya-no">${AR(u.n)}</span>`;
      const inner = renderVerseInner(byKey[u.key] || [], ayaHtml);
      if (u.bism) html += `<div class="bism verse" data-key="${u.key}">${inner}</div>`;
      else html += `<span class="verse" data-key="${u.key}">${inner}</span> `;
    });
    return html;
  }

  function buildSurahNavHtml() {
    const prevS = curSurah > 1 ? Quran.surah(curSurah - 1) : null;
    const nextS = curSurah < 114 ? Quran.surah(curSurah + 1) : null;
    return `${prevS ? `<a class="btn ghost sm" href="#/surah/${prevS.n}">${ICON.arrowLeft} <span>${esc(prevS.tr)}</span></a>` : `<span></span>`}
      ${nextS ? `<a class="btn ghost sm" href="#/surah/${nextS.n}"><span>${esc(nextS.tr)}</span> ${ICON.arrow}</a>` : `<span></span>`}`;
  }

  buildSurahModel(curSurah);
  updateTopBarForSurah();
  const unsubPlayer = Player.onState(syncTopPlayIcon);
  const showBismHeader = () => num() !== "ahmadi" && Quran.hasBism(curSurah);

  view().innerHTML = `
    <div class="mic-jump-banner" id="micJumpBanner" hidden></div>

    <div class="surah-banner" id="surahBanner">${buildSurahBannerHtml()}</div>

    <div class="mic-load-strip" id="micLoadStrip" hidden>
      <div class="row between" style="gap:8px;margin-bottom:4px">
        <span class="small muted" id="micLoadText">Preparing on-device voice checker…</span>
        <span class="small tnum muted" id="micLoadPct">0%</span>
      </div>
      <div class="mic-progress"><i id="micLoadBar"></i></div>
    </div>

    <div class="mic-strip" id="micStrip" hidden></div>

    <article class="card mushaf-card" id="mushafCard">
      <div class="bism header-bism" id="headerBism" ${showBismHeader() ? "" : "hidden"}>${showBismHeader() ? esc(Quran.splitFirst(curSurah).bism) : ""}</div>
      <div class="mushaf" id="mushafBody">${buildMushafInnerHtml()}</div>
    </article>

    <div class="surah-nav" id="surahNav">${buildSurahNavHtml()}</div>

    <div class="mic-float" id="micFloat">
      <button class="mic-side" data-mic="hide" id="micHideBtn" aria-label="Hide words">${ICON.eye}<span>Hide</span></button>
      <button class="mic-big" data-mic="toggle" id="micBigBtn" aria-label="Start listening" style="--mic-level:0">${ICON.mic}</button>
      <button class="mic-side" data-mic="display" aria-label="Display settings">${ICON.text}<span>Display</span></button>
    </div>`;

  const jumpBanner = $("#micJumpBanner");
  const surahBanner = $("#surahBanner");
  const mushafCard = $("#mushafCard");
  const headerBism = $("#headerBism");
  const mushafEl = $("#mushafBody");
  const surahNav = $("#surahNav");
  const loadStrip = $("#micLoadStrip");
  const loadText = $("#micLoadText");
  const loadPct = $("#micLoadPct");
  const loadBar = $("#micLoadBar");
  const micStrip = $("#micStrip");
  const micHideBtn = $("#micHideBtn");
  const micBigBtn = $("#micBigBtn");

  function indexWordElements() {
    wordEls.clear();
    $$(".w", mushafEl).forEach(el => wordEls.set(+el.dataset.w, el));
  }
  indexWordElements();

  function showJumpBanner(text) {
    if (!jumpBanner) return;
    jumpBanner.textContent = text;
    jumpBanner.hidden = false;
    jumpBanner.classList.remove("show");
    void jumpBanner.offsetWidth;
    jumpBanner.classList.add("show");
    clearTimeout(jumpBannerTimer);
    jumpBannerTimer = setTimeout(() => {
      if (disposed || !jumpBanner) return;
      jumpBanner.hidden = true;
      jumpBanner.classList.remove("show");
    }, 3200);
  }

  function loadSurahDOM(newS, { fromAutoJump = false, focusRef = null } = {}) {
    if (!(newS >= 1 && newS <= 114)) return;
    peekTimers.forEach(t => clearTimeout(t));
    peekTimers.clear();
    M.peeks.clear();
    M.recitedSet.clear();
    M.activeEvents.clear();
    M.buzzedIds.clear();
    M.cursorIdx = -1;
    M.lastFlag = null;
    M.note = "";

    buildSurahModel(newS);
    S.lastRead = curSurah;
    save();
    try { history.replaceState(null, "", "#/surah/" + curSurah); } catch { /* ignore */ }
    updateTopBarForSurah();

    if (surahBanner) surahBanner.innerHTML = buildSurahBannerHtml();
    if (headerBism) {
      const sh = showBismHeader();
      headerBism.hidden = !sh;
      headerBism.textContent = sh ? Quran.splitFirst(curSurah).bism : "";
    }
    if (mushafEl) {
      mushafEl.innerHTML = buildMushafInnerHtml();
      mushafEl.classList.toggle("hide-words", M.hide);
    }
    if (surahNav) surahNav.innerHTML = buildSurahNavHtml();
    indexWordElements();

    if (mushafCard) {
      mushafCard.classList.remove("swapping");
      void mushafCard.offsetWidth;
      mushafCard.classList.add("swapping");
      clearTimeout(swapTimer);
      swapTimer = setTimeout(() => { mushafCard && mushafCard.classList.remove("swapping"); }, 450);
    }

    if (fromAutoJump) {
      const refNum = focusRef
        ? displayVerseRef(`${curSurah}:${focusRef.ayah}`, false)
        : `${curSurah}:1`;
      showJumpBanner(`Switched to ${S_.tr} · ${refNum}`);
    }
    syncStatus();
  }

  function wordMarkFor(idx) {
    let best = "";
    for (const ev of M.activeEvents.values()) {
      if (ev.wordIndex !== idx) continue;
      if (ev.state === "confirmed") {
        if (ev.category === "pronunciation") {
          if (best !== "mis" && best !== "stuck") best = "tajweed";
        } else if (ev.errorClass === "added_word") {
          if (best !== "mis") best = "stuck";
        } else {
          return "mis";
        }
      } else if (ev.state === "suspected" && (best === "" || best === "uncertain")) {
        best = "provisional";
      } else if (ev.state === "uncertain" && best === "") {
        best = "uncertain";
      }
    }
    return best;
  }

  function syncWord(idx, shake = false) {
    const el = wordEls.get(idx);
    if (!el) return;
    const mark = wordMarkFor(idx);
    let cls = "w";
    if (mark) cls += " " + mark;
    else if (M.hide && M.peeks.has(idx)) cls += " peek";
    else if (M.phase === "listening" && idx === M.cursorIdx) cls += " cursor";
    else if (M.recitedSet.has(idx)) cls += " good";
    el.className = cls;
    if (shake) triggerWordShake(el);
  }

  function syncAllWords() {
    mushafEl.classList.toggle("hide-words", M.hide);
    for (const idx of wordEls.keys()) syncWord(idx);
  }

  function syncLoadBar() {
    const show = M.engine === "preloading" && M.phase !== "listening";
    loadStrip.hidden = !show;
    if (!show) return;
    const p = Math.round((M.progress || 0) * 100);
    const approxMb = getApproxMB(set().voiceTier || "auto");
    loadText.textContent = `${formatProgressStage(M.progressStage)} (one-time ~${approxMb} MB)`;
    loadPct.textContent = `${p}%`;
    loadBar.style.width = `${p}%`;
  }

  function updateLevelVisuals(lvl) {
    if (micBigBtn) micBigBtn.style.setProperty("--mic-level", lvl.toFixed(3));
    const eq = $("#micEq");
    if (eq) {
      const scales = [0.55, 0.85, 1.0, 0.8, 0.5];
      const bars = eq.children;
      for (let i = 0; i < bars.length; i++) {
        const h = Math.round(4 + lvl * 14 * scales[i % scales.length]);
        bars[i].style.height = h + "px";
      }
    }
  }

  function syncDock() {
    micHideBtn.classList.toggle("on", M.hide);
    micHideBtn.innerHTML = `${M.hide ? ICON.eyeOff : ICON.eye}<span>${M.hide ? "Show" : "Hide"}</span>`;
    micHideBtn.setAttribute("aria-label", M.hide ? "Show words" : "Hide words");

    const isListening = M.phase === "listening";
    const isStarting = M.phase === "starting";
    micBigBtn.classList.toggle("listening", isListening);
    micBigBtn.classList.toggle("starting", isStarting);
    micBigBtn.innerHTML = isListening ? ICON.stop : isStarting ? `<span class="mic-spin"></span>` : ICON.mic;
    micBigBtn.setAttribute("aria-label", isListening ? "Stop listening" : isStarting ? "Cancel starting microphone" : "Start listening");
    if (!isListening) updateLevelVisuals(0);
    document.body.classList.toggle("mic-active", isListening);
  }

  function syncStatus() {
    const hasMistakes = M.activeEvents.size > 0;
    const showStrip = M.phase === "starting" || M.phase === "listening" || M.phase === "error" || !!M.lastFlag || !!M.note || hasMistakes;
    micStrip.hidden = !showStrip;
    if (!showStrip) { micStrip.innerHTML = ""; return; }

    if (M.phase === "error") {
      micStrip.innerHTML = `<div class="mic-err">${esc(M.err)}</div>`;
      return;
    }

    const stClass = M.phase === "listening" ? M.state : "acquiring";
    const stText = M.phase === "starting"
      ? (M.engine === "preloading" ? `Starting once engine downloads (${Math.round(M.progress * 100)}%)…` : "Opening microphone…")
      : M.phase === "listening"
        ? (M.state === "locked" ? (M.readingFrom || "Following recitation") : M.state === "ambiguous" ? "Paused — repeat clearly" : M.state === "lost" ? "Position lost — keep reciting" : M.freeMode ? "Listening anywhere in Quran…" : "Listening… recite aloud")
        : "Voice checker";

    const confirmedCount = [...M.activeEvents.values()].filter(e => e.state === "confirmed").length;
    const provCount = [...M.activeEvents.values()].filter(e => e.state === "suspected").length;
    const uncertainCount = [...M.activeEvents.values()].filter(e => e.state === "uncertain").length;

    let alertHtml = "";
    if (M.lastFlag) {
      const f = M.lastFlag;
      const isUncertain = f.state === "uncertain";
      const isProv = f.state === "suspected";
      const isTaj = f.category === "pronunciation";
      const boxCls = isUncertain ? "mic-flag-uncertain" : (isProv || isTaj ? "mic-flag-prov" : "mic-flag-big");
      const titleTxt = isUncertain
        ? esc(f.label)
        : isProv
          ? "Possible " + esc(f.label.toLowerCase())
          : (isTaj ? "Tajweed · " : "✕ ") + esc(f.label);
      alertHtml = `<div class="${boxCls}">
        <div class="row between" style="gap:8px;align-items:flex-start">
          <div>
            <b>${titleTxt}</b>
            ${isUncertain ? ` <span class="pill warn">Low conf.</span>` : isTaj ? ` <span class="pill ${isProv ? "warn" : "gold"}">V5</span>` : ""}
            ${f.detail ? `<div class="small" style="margin-top:2px;opacity:.92">${esc(f.detail)}</div>` : ""}
            ${f.tip ? `<div class="small muted" style="margin-top:3px">${esc(f.tip)}</div>` : ""}
          </div>
          ${f.displayRef ? `<span class="small muted" style="white-space:nowrap">${esc(f.displayRef)}</span>` : ""}
        </div>
        ${f.word ? `<div class="flag-word-row"><span class="flag-word">${esc(f.word)}</span></div>` : ""}
      </div>`;
    } else if (M.note) {
      alertHtml = `<div class="mic-note-inline">${esc(M.note)}</div>`;
    }

    const modeBtn = `<button class="mic-mode-btn ${M.freeMode ? "on" : ""}" data-mic="mode" title="Switch between following anywhere in the Quran or locking to this surah">${M.freeMode ? "Follow anywhere" : "Lock surah"}</button>`;

    micStrip.innerHTML = `
      <div class="mic-status-bar">
        <span class="mic-status ${esc(stClass)}"><i class="dot"></i><span>${esc(stText)}</span></span>
        <div class="row" style="gap:8px;flex-wrap:wrap;justify-content:flex-end">
          ${modeBtn}
          ${M.phase === "listening" ? `<span class="mic-eq" id="micEq" aria-label="Voice activity"><i></i><i></i><i></i><i></i><i></i></span>` : ""}
          ${confirmedCount ? `<span class="pill bad tnum">${confirmedCount}</span>` : ""}
          ${provCount ? `<span class="pill warn tnum">${provCount}?</span>` : ""}
          ${uncertainCount ? `<span class="pill warn tnum" title="Borderline hints — low confidence">${uncertainCount}~</span>` : ""}
          ${hasMistakes || M.recitedSet.size ? `<button class="btn ghost xs" data-mic="clear">Clear</button>` : ""}
        </div>
      </div>
      ${M.phase === "listening" && M.heard ? `<div class="mic-heard">Heard: <span class="ar-heard">${esc(M.heard)}</span></div>` : ""}
      ${alertHtml}`;
    if (M.phase === "listening") updateLevelVisuals(M.level);
  }

  function openWordFlagSheet(wordIndex) {
    const items = [...M.activeEvents.values()].filter(e => e.wordIndex === wordIndex);
    if (!items.length) return false;
    const fw = words[wordIndex];
    const verseKey = fw ? fw.key : null;
    const listHtml = items.map(it => {
      const isUncertain = it.state === "uncertain";
      const isPron = it.category === "pronunciation";
      const isProv = it.state === "suspected";
      const cls = isUncertain ? "uncertain" : (isPron || isProv ? "warn" : "bad");
      const badgeTxt = isUncertain ? "Low conf." : isPron ? "Tajweed" : isProv ? "Check" : "Mistake";
      return `<div class="flag-sheet-item ${cls}">
        <div class="row between" style="gap:8px">
          <b>${esc(it.label)}</b>
          <span class="pill ${isUncertain || isPron || isProv ? "warn" : "bad"}">${badgeTxt}</span>
        </div>
        ${it.detail ? `<div class="small" style="margin-top:4px">${esc(it.detail)}</div>` : ""}
        ${it.tip ? `<div class="flag-tip small muted" style="margin-top:4px">${esc(it.tip)}</div>` : ""}
      </div>`;
    }).join("");
    sheet(`
      ${fw ? `<div class="flag-sheet-word">${esc(fw.t)}</div>` : ""}
      <div class="stack">${listHtml}</div>
      ${verseKey ? `<button class="btn primary block" style="margin-top:16px" data-flag-act="listen">${ICON.play} Listen to this verse</button>` : ""}`,
      e => {
        if (e.target.closest('[data-flag-act="listen"]') && verseKey) {
          closeSheet();
          Player.play([verseKey], { title: `${S_.tr} · ${displayVerseRef(verseKey, false)}` });
        }
      },
      {
        title: "Word feedback",
        subtitle: verseKey ? `${S_.tr} · ${displayVerseRef(verseKey, false)}` : S_.tr,
      }
    );
    return true;
  }

  function clearSessionMarks() {
    M.activeEvents.clear();
    M.buzzedIds.clear();
    M.recitedSet.clear();
    M.cursorIdx = -1;
    M.lastFlag = null;
    M.note = "";
    M.heard = "";
    M.readingFrom = "";
    syncAllWords();
    syncStatus();
  }

  function peekWord(idx) {
    if (peekTimers.has(idx)) {
      clearTimeout(peekTimers.get(idx));
      peekTimers.delete(idx);
    }
    if (M.peeks.has(idx)) {
      M.peeks.delete(idx);
      syncWord(idx);
      return;
    }
    M.peeks.add(idx);
    syncWord(idx);
    peekTimers.set(idx, setTimeout(() => {
      peekTimers.delete(idx);
      if (disposed) return;
      M.peeks.delete(idx);
      syncWord(idx);
    }, 3500));
  }

  function onEvent(ev) {
    if (disposed || !ev) return;

    if (ev.type === "position") {
      M.state = ev.state || "acquiring";
      const obs = ev.observed && ev.observed[0];

      // Auto-jump to another surah seamlessly when reciting in Follow anywhere mode
      if (M.freeMode && ev.state === "locked" && obs && obs.word &&
          typeof obs.word.surah === "number" && obs.word.surah >= 1 && obs.word.surah <= 114 &&
          obs.word.surah !== curSurah) {
        loadSurahDOM(obs.word.surah, { fromAutoJump: true, focusRef: obs.word });
      }

      if (Array.isArray(ev.withdrawn)) {
        ev.withdrawn.forEach(ref => {
          if (ref && typeof ref.surah === "number" && ref.surah !== curSurah) return;
          const hit = mapTilawaRef(ref, wordMap);
          if (hit && M.recitedSet.delete(hit.wordIndex)) syncWord(hit.wordIndex);
        });
      }

      if (obs) {
        if (obs.prefix === "basmala" && bismWordIndices.length && (!obs.word || obs.word.surah === curSurah)) {
          bismWordIndices.forEach(idx => {
            if (!M.recitedSet.has(idx)) { M.recitedSet.add(idx); syncWord(idx); }
          });
        }
        const spanBounds = expandTilawaSpan(obs.span, wordMap);
        if (spanBounds) {
          for (let p = spanBounds.startPos; p <= spanBounds.endPos; p++) {
            const wObj = real[p];
            if (wObj && !M.recitedSet.has(wObj.i)) {
              M.recitedSet.add(wObj.i);
              syncWord(wObj.i);
            }
          }
        }
        if (obs.word && obs.word.surah === curSurah) {
          const oHit = mapTilawaRef(obs.word, wordMap);
          if (oHit && words[oHit.wordIndex]) {
            M.heard = words[oHit.wordIndex].t;
            M.readingFrom = `${S_.tr} · ${displayVerseRef(oHit.key, false)}`;
          }
        }
      }

      const prevCur = M.cursorIdx;
      const curRef = ev.expected || (obs && obs.word ? obs.word : null);
      const curHit = curRef && curRef.surah === curSurah ? mapTilawaRef(curRef, wordMap) : null;
      if (curHit) {
        M.cursorIdx = curHit.wordIndex;
        if (!M.readingFrom) M.readingFrom = `${S_.tr} · ${displayVerseRef(curHit.key, false)}`;
      }
      if (prevCur !== M.cursorIdx) {
        if (prevCur >= 0) syncWord(prevCur);
        if (M.cursorIdx >= 0) {
          syncWord(M.cursorIdx);
          const el = wordEls.get(M.cursorIdx);
          if (el && M.phase === "listening") {
            const rc = el.getBoundingClientRect();
            if (rc.bottom > innerHeight - 210 || rc.top < 110) {
              el.scrollIntoView({ block: "center", behavior: "smooth" });
            }
          }
        }
      }
      syncStatus();
      return;
    }

    if (ev.type !== "checker") return;
    const loc = ev.location && typeof ev.location.surah === "number" ? ev.location : null;
    if (loc && loc.surah !== curSurah) return; // ignore stale checker events from another surah
    const hit = loc ? mapTilawaRef(loc, wordMap) : null;
    const targetIdx = hit ? hit.wordIndex : (M.cursorIdx >= 0 ? M.cursorIdx : null);
    const id = ev.id || `${ev.errorClass}:${targetIdx}`;

    if (ev.state === "resolved") {
      const prev = M.activeEvents.get(id);
      M.activeEvents.delete(id);
      if (prev && prev.wordIndex != null) syncWord(prev.wordIndex);
      if (M.lastFlag && M.lastFlag.id === id) M.lastFlag = null;
      M.note = "Self-correction detected — flag cleared.";
      syncStatus();
      return;
    }

    const fmt = formatTilawaError(ev);
    const fw = targetIdx != null ? words[targetIdx] : null;
    const entry = {
      id,
      wordIndex: targetIdx,
      errorClass: ev.errorClass || "",
      state: ev.state,
      label: fmt.label,
      category: fmt.category,
      detail: fmt.detail,
      tip: fmt.tip || "",
      word: fw ? fw.t : "",
      displayRef: fw ? displayVerseRef(fw.key, false) : "",
    };

    if (ev.state === "confirmed") {
      M.activeEvents.set(id, entry);
      M.lastFlag = entry;
      M.note = "";
      if (targetIdx != null) syncWord(targetIdx, !M.buzzedIds.has(id) && entry.category !== "pronunciation");
      if (!M.buzzedIds.has(id)) {
        M.buzzedIds.add(id);
        if (entry.category === "pronunciation") playPronunciationCue();
        else playMistakeCue();
      }
      syncStatus();
      return;
    }

    if (ev.state === "uncertain") {
      const hintEntry = {
        ...entry,
        label: "Check word — low confidence",
        detail: [fmt.label, fmt.detail].filter(Boolean).join(" · "),
      };
      M.activeEvents.set(id, hintEntry);
      if (!M.lastFlag || M.lastFlag.state === "uncertain") {
        M.lastFlag = hintEntry;
      }
      if (targetIdx != null) syncWord(targetIdx);
      syncStatus();
      return;
    }

    if (ev.state === "suspected" && (ev.due === true || set().instantFlags)) {
      M.activeEvents.set(id, entry);
      if (!M.lastFlag || M.lastFlag.state !== "confirmed") {
        M.lastFlag = entry;
      }
      if (targetIdx != null) syncWord(targetIdx);
      syncStatus();
    }
  }

  async function stopMic() {
    if (M.abort) { try { M.abort.abort(); } catch { /* ignore */ } M.abort = null; }
    if (M.prepared) { try { M.prepared.release(); } catch { /* ignore */ } M.prepared = null; }
    if (M.active) {
      const m = M.active; M.active = null;
      const finalEvents = await m.stop();
      if (!disposed && Array.isArray(finalEvents)) finalEvents.forEach(onEvent);
    }
    if (M.phase === "listening" || M.phase === "starting") {
      M.phase = "idle";
      M.level = 0;
    }
    updateLevelVisuals(0);
  }

  function startMic(fromVerseAyah, prePrepared) {
    if (M.phase === "listening" || M.phase === "starting") {
      if (prePrepared) { try { prePrepared.release(); } catch { /* ignore */ } }
      stopMic().then(() => { if (!disposed) { syncDock(); syncStatus(); } });
      return;
    }
    M.err = "";
    M.note = "";
    if (!isMicSupported()) {
      if (prePrepared) { try { prePrepared.release(); } catch { /* ignore */ } }
      M.phase = "error";
      M.err = "Microphone needs HTTPS in Safari or Chrome. In-app browsers cannot use it.";
      syncDock(); syncStatus();
      return;
    }
    unlockAudioCue();
    let prepared;
    if (prePrepared) {
      prepared = prePrepared;
      M.prepared = prepared;
    } else {
      try {
        prepared = prepareMicInGesture();
        M.prepared = prepared;
      } catch (err) {
        M.phase = "error";
        M.err = describeMicError(err);
        syncDock(); syncStatus();
        return;
      }
    }

    // Explicit verse lock uses memorization mode on this surah; otherwise follow preference
    const useFreeMode = typeof fromVerseAyah !== "number" && M.freeMode;
    if (typeof fromVerseAyah === "number") M.freeMode = false;

    // Clear previous session marks for a clean take
    M.activeEvents.clear();
    M.buzzedIds.clear();
    M.recitedSet.clear();
    M.cursorIdx = -1;
    M.lastFlag = null;
    M.heard = "";
    M.readingFrom = "";
    syncAllWords();

    const ctrl = new AbortController();
    M.abort = ctrl;
    M.phase = "starting";
    syncDock(); syncStatus();

    const baseRange = ranges[0];
    const passage = typeof fromVerseAyah === "number" && fromVerseAyah > baseRange.fromAyah && fromVerseAyah <= baseRange.toAyah
      ? { surah: baseRange.surah, fromAyah: fromVerseAyah, toAyah: baseRange.toAyah }
      : baseRange;

    ensureTilawa({
      tier: set().voiceTier || "auto",
      signal: ctrl.signal,
      onProgress: p => {
        if (disposed) return;
        M.progress = p.fraction || 0;
        M.progressStage = p.stage || "";
        syncLoadBar();
        if (M.phase === "starting") syncStatus();
      },
    })
      .then(tilawa => {
        if (disposed || ctrl.signal.aborted) {
          try { prepared.release(); } catch { /* ignore */ }
          if (M.prepared === prepared) M.prepared = null;
          return null;
        }
        M.engine = "ready";
        M.prepared = null;
        syncLoadBar();
        return startMicSession({
          tilawa,
          mode: useFreeMode ? "free" : "memorization",
          passage: useFreeMode ? null : passage,
          prepared,
          pronunciation: !!set().pronunciation,
          minConfidence: set().strictChecking ? STRICT_MIN_CONFIDENCE : undefined,
          onEvent,
          onLevel: db => {
            if (disposed) return;
            const lvl = Math.max(0, Math.min(1, (db + 55) / 50));
            M.level = lvl;
            updateLevelVisuals(lvl);
          },
          onError: err => {
            if (disposed) return;
            M.phase = "error";
            M.err = describeMicError(err);
            syncDock(); syncStatus();
          },
        });
      })
      .then(active => {
        if (!active) return;
        if (disposed || ctrl.signal.aborted) { active.stop(); return; }
        M.active = active;
        M.abort = null;
        M.phase = "listening";
        M.state = "acquiring";
        syncDock(); syncStatus();
      })
      .catch(err => {
        if (M.prepared) { try { M.prepared.release(); } catch { /* ignore */ } M.prepared = null; }
        M.abort = null;
        if (disposed || ctrl.signal.aborted) {
          M.phase = "idle";
          syncDock(); syncStatus();
          return;
        }
        M.phase = "error";
        M.err = describeMicError(err);
        syncDock(); syncStatus();
      });
  }

  // Non-blocking background preload (never hijacks mic button state)
  if (!isTilawaReady() || getTilawaTier() !== (set().voiceTier || "auto")) {
    M.engine = "preloading";
    syncLoadBar();
    ensureTilawa({
      tier: set().voiceTier || "auto",
      onProgress: p => {
        if (disposed) return;
        M.progress = p.fraction || 0;
        M.progressStage = p.stage || "";
        syncLoadBar();
      },
    })
      .then(() => {
        if (disposed) return;
        M.engine = "ready";
        syncLoadBar();
      })
      .catch(() => {
        if (disposed) return;
        M.engine = "idle";
        syncLoadBar();
      });
  }

  $("#topTitle").onclick = e => {
    if (e.target.closest("[data-open-picker]")) openSurahPicker(curSurah);
  };
  $("#topRight").onclick = e => {
    const b = e.target.closest("[data-top]"); if (!b) return;
    if (b.dataset.top === "play") {
      if (Player.active) Player.stop();
      else Player.play(keys, { title: S_.tr });
    } else {
      surahMenu(curSurah, keys);
    }
  };

  view().onclick = e => {
    const mb = e.target.closest("[data-mic]");
    if (mb) {
      const a = mb.dataset.mic;
      if (a === "toggle") startMic();
      else if (a === "hide") {
        M.hide = !M.hide;
        M.peeks.clear();
        syncAllWords();
        syncDock();
      } else if (a === "display") {
        openDisplaySheet(changedKey => {
          if (changedKey === "freeFollow") {
            M.freeMode = set().freeFollow !== false;
            syncStatus();
          } else if (changedKey === "voiceTier") {
            M.engine = "preloading";
            syncLoadBar();
          }
        });
      } else if (a === "mode") {
        M.freeMode = !M.freeMode;
        set().freeFollow = M.freeMode;
        save();
        if (M.phase === "listening") {
          stopMic().then(() => { if (!disposed) startMic(); });
        } else {
          syncStatus();
        }
        toast(M.freeMode ? "Following anywhere in Quran" : `Locked to ${S_.tr}`);
      } else if (a === "clear") {
        clearSessionMarks();
      }
      return;
    }

    // Tapping a flagged word opens its detailed mistake / Tajweed popover sheet
    const flaggedEl = e.target.closest(".w.mis, .w.tajweed, .w.provisional, .w.uncertain, .w.stuck");
    if (flaggedEl) {
      const idx = +flaggedEl.dataset.w;
      if (openWordFlagSheet(idx)) return;
    }

    // In Hide mode, tapping a word peeks ONLY that single word
    if (M.hide) {
      const wEl = e.target.closest(".w");
      if (wEl) { peekWord(+wEl.dataset.w); return; }
      const ayaEl = e.target.closest(".aya-no");
      if (ayaEl) {
        const v = ayaEl.closest(".verse");
        if (v) verseSheet(v.dataset.key, keys, { onMicFrom: a => startMic(a) });
      }
      return;
    }

    if (M.phase === "listening") return;
    const v = e.target.closest(".verse");
    if (v) verseSheet(v.dataset.key, keys, { onMicFrom: a => startMic(a) });
  };

  cleanup = () => {
    disposed = true;
    clearTimeout(jumpBannerTimer);
    clearTimeout(swapTimer);
    peekTimers.forEach(t => clearTimeout(t));
    peekTimers.clear();
    unsubPlayer();
    stopMic();
    document.body.classList.remove("mic-active", "has-mic-float");
  };

  if (pendingAutoMic) {
    const handoff = pendingAutoMic;
    pendingAutoMic = null;
    M.freeMode = true;
    startMic(undefined, handoff.prepared);
  }
}

function verseSheet(key, keys, opts = {}) {
  const u = getUnit(key), s = u.s;
  $$(".verse.selected").forEach(e => e.classList.remove("selected"));
  const el = $(`.verse[data-key="${key}"]`);
  if (el) el.classList.add("selected");
  const tanzilAyah = Math.max(1, u.a);
  sheet(`
    <div class="mushaf sheet-verse">${esc(u.text)}</div>
    <div class="choice">
      <button data-a="play"><b>Play from here</b><small>Listen to the end of ${esc(Quran.surah(s).tr)}</small></button>
      <button data-a="loop"><b>Repeat this verse</b><small>Loop continuously for memorization</small></button>
      ${opts.onMicFrom ? `<button data-a="mic-from"><b>Recite with Mic from here</b><small>Start real-time checking from ${esc(displayVerseRef(key, false))}</small></button>` : ""}
      <button data-a="learn"><b>Memorize from here</b><small>Make the next ${set().chunk} verses your sabaq${pending() ? " (replaces current sabaq)" : ""}</small></button>
    </div>`, e => {
    const b = e.target.closest("[data-a]"); if (!b) return;
    const i = keys.indexOf(key);
    closeSheet();
    if (b.dataset.a === "play") Player.play(keys, { start: Math.max(0, i), title: Quran.surah(s).tr });
    if (b.dataset.a === "loop") Player.play([key], { loop: true, title: Quran.surah(s).tr });
    if (b.dataset.a === "mic-from" && opts.onMicFrom) opts.onMicFrom(tanzilAyah);
    if (b.dataset.a === "learn") {
      const us = Quran.units(s, num());
      const ix = us.findIndex(x => x.key === key);
      const ks = chunkFrom(us, ix);
      if (!ks.length) { toast("These verses are already memorized"); return; }
      const l = createLesson(s, ks);
      location.hash = "#/learn/" + l.id;
    }
  }, {
    title: displayVerseRef(key, true),
    subtitle: `Page ${Quran.pageOf(s, u.a)} · Juz ${Quran.juzOf(s, u.a)}${isMem(key) ? " · Memorized" : ""}`,
  });
}

function surahMenu(s) {
  const stdKeys = Quran.units(s, "standard").map(u => u.key);
  const allKeys = Quran.units(s, "ahmadi").map(u => u.key);
  const allMem = stdKeys.every(isMem);
  sheet(`
    <div class="choice">
      <button data-a="test"><b>Test myself on this surah</b><small>Self check, Ustad listens, or hidden Mic check</small></button>
      <button data-a="display"><b>Display & Voice settings</b><small>Text size, font, theme, Tajweed V5 toggle</small></button>
      <button data-a="${allMem ? "unmark" : "mark"}"><b>${allMem ? "Remove from memorized" : "I already know this surah"}</b><small>${allMem ? "Clears its memorized status" : "Adds it to your Manzil revision cycle"}</small></button>
      <button data-a="browse"><b>Browse all Surahs & Juz</b><small>Open the full Quran index</small></button>
    </div>`, e => {
    const b = e.target.closest("[data-a]"); if (!b) return;
    if (b.dataset.a === "test") { closeSheet(); location.hash = "#/test/practice/surah-" + s; }
    if (b.dataset.a === "display") { openDisplaySheet(); }
    if (b.dataset.a === "browse") { closeSheet(); location.hash = "#/quran"; }
    if (b.dataset.a === "mark") {
      stdKeys.forEach(k => { if (!S.mem[k]) S.mem[k] = { st: "known", since: today(), mis: 0 }; if (S.weak && S.weak[k]) delete S.weak[k]; });
      if (Quran.hasBism(s) && !S.mem[s + ":0"]) S.mem[s + ":0"] = { st: "known", since: today(), mis: 0 };
      save(); closeSheet(); toast("Added to Manzil"); route();
    }
    if (b.dataset.a === "unmark") {
      allKeys.forEach(k => { delete S.mem[k]; if (S.weak) delete S.weak[k]; });
      S.lessons.forEach(l => { if (l.s === s) l.keys = l.keys.filter(k => !allKeys.includes(k)); });
      S.lessons = S.lessons.filter(l => l.keys.length);
      save(); closeSheet(); route();
    }
  }, { title: Quran.surah(s).tr, subtitle: `Surah ${s} · ${Quran.surah(s).en}` });
}

/* ------------------------------------------------------------- LEARN (sabaq) */
const STEPS = [
  { id: "listen", t: "Listen", d: r => `Listen to each verse ${r.listenReps}× while your eyes follow every word. Notice the stops and the madd.` },
  { id: "read", t: "Read & repeat", d: r => `Recite each verse aloud while looking, ${r.readReps} times. Then the whole sabaq together, 3 times.` },
  { id: "fade", t: "Fade", d: () => `Words disappear in three rounds. Recite the whole sabaq each round — tap a blank only if you are truly stuck.` },
  { id: "hints", t: "First letters", d: () => `Only the first letter of each word remains. Recite the whole sabaq from it.` },
  { id: "recall", t: "Recall", d: () => `Everything is hidden. Recite, and reveal each word to check yourself. Be honest — mark a word wrong if you hesitated or erred.` },
  { id: "connect", t: "Connect", d: () => `Join this sabaq to the verses before it so they flow without a pause — 3 times.` },
  { id: "ustad", t: "Recite to Ustad", d: r => `Recite the whole sabaq once, without looking. ${r.strict ? "Your Ustad accepts it only with no mistakes." : "Up to 1 mistake is accepted."}` },
];

function renderLearn(id) {
  const l = lessonById(id);
  if (!l) { location.hash = "#/today"; return; }
  const r = set();
  const initialStep = Math.min(Math.max(0, l.step || 0), STEPS.length - 1);
  const st = renderLearn.st && renderLearn.st.id === id
    ? { ...renderLearn.st, step: Math.min(Math.max(0, renderLearn.st.step || 0), STEPS.length - 1) }
    : { id, step: initialStep, sub: 0, count: 0, peeks: new Set(), cur: 0, marks: {} };
  renderLearn.st = st;

  const words = wordsOf(l.keys);
  const us = Quran.units(l.s, num()), first = us.findIndex(u => u.key === l.keys[0]);
  const prevKeys = us.slice(Math.max(0, first - 5), first).map(u => u.key);
  setTop("Sabaq · " + lessonLabel(l), { back: "#/today", immersive: true });

  const go = n => {
    Player.stop();
    const clamped = Math.min(Math.max(0, n), STEPS.length - 1);
    st.step = clamped; st.sub = 0; st.count = 0; st.cur = 0; st.marks = {}; st.peeks = new Set();
    if (!l.accepted) l.step = Math.max(l.step || 0, clamped);
    save(); draw(); window.scrollTo(0, 0);
  };

  function draw() {
    const step = STEPS[st.step];
    let body = "", dock = "", extra = "";
    const realWords = words.filter(w => !w.mark);

    if (step.id === "listen") {
      body = renderVerses(l.keys, words, { block: true });
      dock = `<button class="btn" data-a="play">${ICON.play} Play ×${r.listenReps}</button><button class="btn primary" data-a="next">Next ${ICON.arrow}</button>`;
    }
    if (step.id === "read") {
      const whole = st.sub >= l.keys.length;
      const target = whole ? 3 : r.readReps;
      const curUnit = whole ? null : getUnit(l.keys[st.sub]);
      const curLbl = whole ? "Whole sabaq together" : (curUnit.bism && num() !== "ahmadi" ? "Bismillah" : "Verse " + curUnit.n);
      extra = `<div class="counter-row top"><div class="grow"><b>${curLbl}</b><div class="muted small">${st.count} of ${target}</div></div><div class="dots">${range(1, target).map(i => `<i class="${i <= st.count ? "on" : ""}"></i>`).join("")}</div></div>`;
      body = renderVerses(l.keys, words, { block: true, sel: whole ? null : l.keys[st.sub] });
      dock = `<button class="btn icon" data-a="play-one" aria-label="Play">${ICON.play}</button><button class="btn primary" data-a="count">${ICON.check} I recited it</button>`;
    }
    if (step.id === "fade") {
      const lvl = st.sub;
      const perVerse = {};
      extra = `<div class="counter-row top"><div class="grow"><b>Round ${lvl + 1} of 3</b><div class="muted small">${["About a third", "About two thirds", "All but the first word"][lvl]} hidden · ${st.peeks.size} peek${st.peeks.size === 1 ? "" : "s"}</div></div><div class="dots">${[0, 1, 2].map(i => `<i class="${i < lvl ? "on" : ""}"></i>`).join("")}</div></div>`;
      body = renderVerses(l.keys, words, { block: true, tap: true, cls: w => {
        const j = (perVerse[w.key] = (perVerse[w.key] ?? -1) + 1);
        const hide = lvl === 0 ? j % 3 === 1 : lvl === 1 ? j % 3 !== 0 : j > 0;
        return hide ? (st.peeks.has(w.i) ? "peek" : "hid") : "";
      } });
      dock = `<button class="btn primary" data-a="fade-next">${ICON.check} Recited round ${lvl + 1}</button>`;
    }
    if (step.id === "hints") {
      extra = `<div class="counter-row top"><div class="grow"><b>${st.count} of 2 recitations</b><div class="muted small">Tap a word to reveal it (${st.peeks.size} peek${st.peeks.size === 1 ? "" : "s"})</div></div><div class="dots">${[1, 2].map(i => `<i class="${i <= st.count ? "on" : ""}"></i>`).join("")}</div></div>`;
      body = renderVerses(l.keys, words, { block: true, tap: true, cls: w => st.peeks.has(w.i) ? "peek" : "fl", text: w => st.peeks.has(w.i) ? w.t : firstLetter(w.t) });
      dock = `<button class="btn primary" data-a="hints-next">${ICON.check} I recited it</button>`;
    }
    if (step.id === "recall") {
      const done = st.cur >= realWords.length;
      const mis = Object.values(st.marks).filter(x => x === "mis").length;
      extra = `<div class="counter-row top"><div class="grow"><b>${done ? (mis ? `${mis} mistake${mis > 1 ? "s" : ""} — repeat once more` : "Perfect recall, mā shāʾ Allāh") : `Word ${st.cur + 1} of ${realWords.length}`}</b><div class="muted small">${done ? "" : "Say the word, then check. <span class='kbd'>Space</span> correct · <span class='kbd'>X</span> wrong"}</div></div>${mis ? `<span class="pill bad tnum">${mis} wrong</span>` : ""}</div>`;
      body = renderVerses(l.keys, words, { block: true, cls: w => {
        if (st.marks[w.i]) return st.marks[w.i];
        const pos = realWords.indexOf(w);
        return pos < st.cur ? "good" : pos === st.cur ? "hid cursor" : "hid";
      } });
      dock = done ? `<button class="btn" data-a="recall-again">Again</button><button class="btn primary" data-a="next">Next ${ICON.arrow}</button>`
        : `<button class="btn bad" data-a="wrong">${ICON.x} Wrong</button><button class="btn ok" data-a="right">${ICON.check} Correct</button>`;
    }
    if (step.id === "connect") {
      if (!prevKeys.length) {
        body = `<div class="empty"><b>This sabaq starts the surah.</b><p class="muted small">There are no preceding verses to connect — continue to reciting to your Ustad.</p></div>`;
        dock = `<button class="btn primary" data-a="next">Next ${ICON.arrow}</button>`;
      } else {
        const all = [...prevKeys, ...l.keys], ws = wordsOf(all);
        extra = `<div class="counter-row top"><div class="grow"><b>${st.count} of 3 recitations</b><div class="muted small">Previous ${prevKeys.length} verses + this sabaq</div></div><div class="dots">${[1, 2, 3].map(i => `<i class="${i <= st.count ? "on" : ""}"></i>`).join("")}</div></div>`;
        body = renderVerses(all, ws, { block: true, tap: true, cls: w => st.peeks.has(w.i) ? "peek" : "fl", text: w => st.peeks.has(w.i) ? w.t : firstLetter(w.t) });
        dock = `<button class="btn icon" data-a="play-all" aria-label="Play">${ICON.play}</button><button class="btn primary" data-a="connect-count">${ICON.check} Recited together</button>`;
      }
    }
    if (step.id === "ustad") {
      body = `<div class="stack"><div class="ustad-note" style="margin:0"><div class="av">U</div><div>When you are ready, recite your sabaq from memory. Choose <b>Self check</b>, <b>Ustad listens</b>, or on-device <b>Mic check</b>.</div></div>
        <div class="muted small">${l.keys.length} verses · ${realWords.length} words</div></div>`;
      dock = `<button class="btn primary" data-a="ustad">Recite to Ustad ${ICON.arrow}</button>`;
    }

    const doneStepCount = l.accepted ? STEPS.length : (l.step || 0);
    view().innerHTML = `
      ${l.accepted ? `<div style="margin:4px 0 8px"><span class="pill ok">${ICON.check} Accepted on ${esc(l.accepted)} · Revision mode</span></div>` : ""}
      <div class="steps-wrap"><div class="steps">${STEPS.map((sp, i) => `<button class="step ${i === st.step ? "on" : ""} ${i < doneStepCount && i !== st.step ? "done" : ""}" data-step="${i}"><i>${i < doneStepCount && i !== st.step ? "✓" : i + 1}</i>${sp.t}</button>`).join("")}</div></div>
      <div class="step-head"><h2>${step.t}</h2><p>${step.d(r)}</p></div>
      <div class="card mushaf-card">${extra}${body}</div>
      <div class="dock">${dock}</div>`;
    const on = $(".step.on"); if (on) on.scrollIntoView({ inline: "center", block: "nearest" });
    const cur = $(".w.cursor");
    if (cur) {
      const rc = cur.getBoundingClientRect();
      if (rc.bottom > innerHeight - 130 || rc.top < 80) cur.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }

  function act(a) {
    const realWords = words.filter(w => !w.mark);
    if (a === "next") return go(st.step + 1);
    if (a === "play") return Player.play(l.keys, { reps: r.listenReps, title: "Listening · " + lessonLabel(l) });
    if (a === "play-one") { const whole = st.sub >= l.keys.length; return Player.play(whole ? l.keys : [l.keys[st.sub]], { title: lessonLabel(l) }); }
    if (a === "play-all") return Player.play([...prevKeys, ...l.keys], { title: "Connect · " + lessonLabel(l) });
    if (a === "count") {
      const whole = st.sub >= l.keys.length, target = whole ? 3 : r.readReps;
      st.count++;
      if (st.count >= target) { st.count = 0; st.sub++; if (st.sub > l.keys.length) { bump(); save(); return go(st.step + 1); } }
      return draw();
    }
    if (a === "fade-next") { st.sub++; st.peeks = new Set(); if (st.sub >= 3) { bump(); save(); return go(st.step + 1); } return draw(); }
    if (a === "hints-next") { st.count++; st.peeks = new Set(); if (st.count >= 2) return go(st.step + 1); return draw(); }
    if (a === "right" || a === "wrong") { if (a === "wrong") st.marks[realWords[st.cur].i] = "mis"; st.cur++; return draw(); }
    if (a === "recall-again") { st.cur = 0; st.marks = {}; return draw(); }
    if (a === "connect-count") { st.count++; st.peeks = new Set(); if (st.count >= 3) return go(st.step + 1); return draw(); }
    if (a === "ustad") { Player.stop(); location.hash = "#/test/sabaq/" + l.id; }
  }

  view().onclick = e => {
    const st_ = e.target.closest("[data-step]"); if (st_) return go(+st_.dataset.step);
    const b = e.target.closest("[data-a]"); if (b) return act(b.dataset.a);
    const w = e.target.closest(".w.hid, .w.fl");
    if (w && (STEPS[st.step].id === "fade" || STEPS[st.step].id === "hints" || STEPS[st.step].id === "connect")) {
      st.peeks.add(+w.dataset.w); draw();
    }
  };

  const key = e => {
    if (STEPS[st.step].id !== "recall" || st.cur >= words.filter(w => !w.mark).length) return;
    if (e.key === " " || e.key === "Enter" || e.key === "ArrowLeft") { e.preventDefault(); act("right"); }
    if (e.key.toLowerCase() === "x") act("wrong");
  };
  addEventListener("keydown", key);
  cleanup = () => removeEventListener("keydown", key);
  draw();
}

/* ------------------------------------------------------------- TEST (sabaq / sabqi / manzil / practice) */
function testSpec(kind, arg) {
  const r = set();
  if (kind === "sabaq") {
    const l = lessonById(arg); if (!l) return null;
    return { title: "Sabaq · " + lessonLabel(l), keys: l.keys, limit: r.strict ? 0 : 1, kind, lesson: l, back: "#/learn/" + l.id };
  }
  if (kind === "sabqi") {
    const ls = sabqiLessons(); if (!ls.length) return null;
    const keys = ls.flatMap(l => l.keys);
    return { title: "Sabqi · " + ls.length + " lessons", keys, limit: r.strict ? 2 : 4, kind, back: "#/today" };
  }
  if (kind === "manzil") {
    const keys = manzilToday(); if (!keys.length) return null;
    return { title: "Manzil · " + r.manzilPages + " pages", keys, limit: Math.max(2, r.manzilPages) * (r.strict ? 1 : 2), kind, back: "#/today" };
  }
  if (kind === "practice") {
    let keys = [], title = "Practice";
    if (arg === "weak") { keys = weakKeys(); title = "Weak verses"; }
    else if (arg && arg.startsWith("surah-")) {
      const s = +arg.slice(6);
      if (!Number.isInteger(s) || s < 1 || s > 114) return null;
      keys = Quran.units(s, num()).map(u => u.key);
      title = Quran.surah(s).tr;
    }
    if (!keys.length) return null;
    return { title, keys, limit: null, kind, back: arg && arg.startsWith("surah-") ? "#/surah/" + arg.slice(6) : "#/today" };
  }
  return null;
}

function renderTest(kind, arg) {
  const spec = testSpec(kind, arg);
  if (!spec) { toast("Nothing to recite here yet"); location.hash = "#/today"; return; }
  const words = wordsOf(spec.keys), real = words.filter(w => !w.mark);
  const posOf = new Map(real.map((w, i) => [w.i, i]));
  const ranges = keysToTanzilRanges(spec.keys, Quran.hasBism);
  const wordMap = buildTilawaWordMap(words, posOf, Quran.hasBism);
  const bismWordIndices = words.filter(w => !w.mark && w.key.endsWith(":0")).map(w => w.i);

  let disposed = false;
  const wordEls = new Map();
  const peekTimers = new Map();

  const T = {
    mode: renderTest.mode || "self",
    cur: 0,
    marks: {}, // wordIndex -> "mis" | "stuck"
    done: false,
    hide: true, // Hide text by default in Mic check for authentic testing
    peeks: new Set(),
    // Mic state
    micPhase: "idle",
    micState: "acquiring",
    micErr: "",
    micProgress: { stage: "", fraction: 0, fromCache: false },
    micLevel: 0,
    micNote: "",
    micAdded: 0,
    cursorIdx: -1,
    recitedSet: new Set(),
    activeEvents: new Map(), // ev.id -> event info
    buzzedIds: new Set(),
    micLastFlag: null,
    micHeard: "",
    rangeIdx: 0,
    activeMic: null,
    abortCtrl: null,
    preparedMic: null,
  };

  setTop(spec.title, { back: spec.back, immersive: true });

  const score = () => {
    const v = Object.values(T.marks);
    const mis = v.filter(x => x === "mis").length;
    const stuck = v.filter(x => x === "stuck").length;
    return { mis, stuck, total: mis + stuck * 0.5 };
  };

  function recomputeMarksFromEvents() {
    if (T.mode !== "mic") return;
    T.marks = {};
    let added = 0;
    for (const ev of T.activeEvents.values()) {
      if (ev.state !== "confirmed") continue;
      if (ev.errorClass === "added_word") {
        added++;
        if (ev.wordIndex != null && !T.marks[ev.wordIndex]) T.marks[ev.wordIndex] = "stuck";
      } else if (ev.wordIndex != null) {
        T.marks[ev.wordIndex] = "mis";
      }
    }
    T.micAdded = added;
  }

  function micWordClass(idx) {
    let confirmed = null, suspected = false, uncertain = false;
    for (const ev of T.activeEvents.values()) {
      if (ev.wordIndex !== idx) continue;
      if (ev.state === "confirmed") { confirmed = ev.errorClass !== "added_word" ? "mis" : "stuck"; break; }
      if (ev.state === "suspected") suspected = true;
      else if (ev.state === "uncertain") uncertain = true;
    }
    if (confirmed) return confirmed;
    if (suspected) return "provisional";
    if (uncertain) return "uncertain";
    if (T.hide && T.peeks.has(idx)) return "peek";
    if (T.micPhase === "listening" && idx === T.cursorIdx) return T.hide ? "hid cursor" : "cursor";
    if (T.recitedSet.has(idx)) return "good";
    return T.hide ? "hid" : "";
  }

  function syncScore() {
    const bar = $("#testScoreBar");
    if (!bar) return;
    const sc = score();
    bar.innerHTML = `<span class="pill bad tnum">${sc.mis} wrong</span><span class="pill warn tnum">${sc.stuck} stuck</span>`;
  }

  function syncWord(idx, shake = false) {
    const el = wordEls.get(idx);
    if (!el) return;
    let c = "";
    if (T.mode === "ustad") c = T.marks[idx] || "";
    else if (T.mode === "mic") c = micWordClass(idx);
    else {
      if (T.marks[idx]) c = T.marks[idx];
      else {
        const p = posOf.get(idx);
        c = p < T.cur ? "good" : p === T.cur ? "hid cursor" : "hid";
      }
    }
    el.className = "w" + (c ? " " + c : "");
    if (shake) triggerWordShake(el);
  }

  function peekWord(idx) {
    if (peekTimers.has(idx)) { clearTimeout(peekTimers.get(idx)); peekTimers.delete(idx); }
    if (T.peeks.has(idx)) { T.peeks.delete(idx); syncWord(idx); return; }
    T.peeks.add(idx); syncWord(idx);
    peekTimers.set(idx, setTimeout(() => {
      peekTimers.delete(idx);
      if (disposed) return;
      T.peeks.delete(idx); syncWord(idx);
    }, 3500));
  }

  async function stopMic() {
    if (T.abortCtrl) { try { T.abortCtrl.abort(); } catch { /* ignore */ } T.abortCtrl = null; }
    if (T.preparedMic) { try { T.preparedMic.release(); } catch { /* ignore */ } T.preparedMic = null; }
    if (T.activeMic) {
      const m = T.activeMic; T.activeMic = null;
      const finalEvents = await m.stop();
      if (!disposed && Array.isArray(finalEvents)) finalEvents.forEach(ev => handleTilawaEvent(ev));
    }
    if (T.micPhase === "listening" || T.micPhase === "starting") {
      T.micPhase = "idle";
      T.micLevel = 0;
    }
  }

  async function finish() {
    if (T.done) return;
    await stopMic();
    if (disposed) return;
    T.done = true;
    if (T.mode === "mic") recomputeMarksFromEvents();
    const sc = score(), pass = spec.limit == null ? true : sc.total <= spec.limit;
    const perKey = {}; spec.keys.forEach(k => (perKey[k] = 0));
    Object.entries(T.marks).forEach(([i, m]) => {
      if (words[i]) perKey[words[i].key] += m === "mis" ? 1 : 0.5;
    });
    const lg = dayLog(); lg.n++;
    if (spec.kind === "sabaq") {
      if (pass) {
        const l = spec.lesson; l.accepted = today(); l.step = STEPS.length;
        const ks = [...l.keys];
        if (ks.some(k => k.endsWith(":1")) && Quran.hasBism(l.s)) ks.push(l.s + ":0");
        ks.forEach(k => {
          S.mem[k] = S.mem[k] || { st: "sabqi", since: today(), mis: 0 };
          if (S.mem[k].st !== "known") S.mem[k].st = "sabqi";
          if (S.weak && S.weak[k]) delete S.weak[k];
        });
        lg.sabaq = "accepted"; graduate();
        renderLearn.st = null;
      } else lg.sabaq = "repeat";
    } else if (spec.kind === "sabqi") {
      lg.sabqi = { pass: pass || (lg.sabqi && lg.sabqi.pass) || false, mis: sc.total };
    } else if (spec.kind === "manzil") {
      lg.manzil = { keys: spec.keys, pass: pass || (lg.manzil && lg.manzil.pass) || false, mis: sc.total };
      if (pass) S.manzilAfter = spec.keys[spec.keys.length - 1];
    }
    markMistakes(perKey);
    save();
    drawResult(sc, pass, perKey);
  }

  function drawResult(sc, pass, perKey) {
    const bad = spec.keys.filter(k => perKey[k] > 0);
    let msg;
    if (spec.limit == null) msg = sc.total ? `You made ${sc.total} mistake${sc.total === 1 ? "" : "s"}. Those verses are now saved in your <b>weak verses</b> list.` : "Not a single mistake, mā shāʾ Allāh.";
    else if (spec.kind === "sabaq") msg = pass ? "Your sabaq is accepted, mā shāʾ Allāh. It joins your Sabqi for the next " + set().sabqiCount + " lessons." : `Not yet — ${sc.total} mistake${sc.total === 1 ? "" : "s"}. Go back, strengthen the weak words, and recite again.`;
    else if (spec.kind === "sabqi") msg = pass ? "Sabqi accepted. Your new sabaq is unlocked." : `Your sabqi is not firm yet (${sc.total} mistakes, limit ${spec.limit}). Revise the marked verses and recite again.`;
    else msg = pass ? "Manzil accepted. Tomorrow we continue from where you stopped." : `Too many mistakes in your manzil (${sc.total}). Read the marked verses from the mushaf several times, then recite again.`;
    view().innerHTML = `
      <div class="result-big">
        <div class="ring ${pass ? "ok" : "bad"}">${pass ? "✓" : sc.total}</div>
        <h2>${spec.limit == null ? "Practice complete" : pass ? "Accepted" : "Repeat"}</h2>
        <p class="muted small tnum">${sc.mis} wrong · ${sc.stuck} stuck${T.micAdded ? ` · ${T.micAdded} added` : ""}${spec.limit != null ? ` · limit ${spec.limit}` : ""}</p>
      </div>
      <div class="ustad-note"><div class="av">U</div><div>${msg}</div></div>
      ${bad.length ? `<div class="h-sec">Verses to strengthen</div><div class="card mushaf-card">${renderVerses(bad, words.filter(w => bad.includes(w.key)), { block: true, headers: true, cls: w => T.marks[w.i] || "" })}</div>` : ""}
      <div class="dock">
        ${!pass && spec.kind === "sabaq" ? `<button class="btn" data-a="back-learn">Back to sabaq</button>` : `<button class="btn" data-a="again">Recite again</button>`}
        <button class="btn primary" data-a="home">${spec.kind === "practice" && arg && arg.startsWith("surah-") ? "Back to surah" : "Home"}</button>
      </div>`;
    window.scrollTo(0, 0);
  }

  function handleTilawaEvent(ev) {
    if (disposed || !ev || T.done || T.mode !== "mic") return;
    if (ev.type === "position") {
      T.micState = ev.state || "acquiring";
      if (Array.isArray(ev.withdrawn)) {
        ev.withdrawn.forEach(ref => {
          const hit = mapTilawaRef(ref, wordMap);
          if (hit && T.recitedSet.delete(hit.wordIndex)) syncWord(hit.wordIndex);
        });
      }
      const obs = ev.observed && ev.observed[0];
      if (obs) {
        if (obs.prefix === "basmala" && bismWordIndices.length) {
          bismWordIndices.forEach(idx => {
            if (!T.recitedSet.has(idx)) { T.recitedSet.add(idx); syncWord(idx); }
          });
        }
        const spanBounds = expandTilawaSpan(obs.span, wordMap);
        if (spanBounds) {
          for (let p = spanBounds.startPos; p <= spanBounds.endPos; p++) {
            const wObj = real[p];
            if (wObj && !T.recitedSet.has(wObj.i)) {
              T.recitedSet.add(wObj.i);
              syncWord(wObj.i);
            }
          }
        }
        if (obs.word) {
          const oHit = mapTilawaRef(obs.word, wordMap);
          if (oHit && words[oHit.wordIndex]) {
            T.micHeard = words[oHit.wordIndex].t;
            T.cur = oHit.realPos;
          }
        }
      }
      const prevCur = T.cursorIdx;
      const curHit = ev.expected
        ? mapTilawaRef(ev.expected, wordMap)
        : (obs && obs.word ? mapTilawaRef(obs.word, wordMap) : null);
      if (curHit) {
        T.cursorIdx = curHit.wordIndex;
        if (!obs) T.cur = curHit.realPos;
      }
      if (prevCur !== T.cursorIdx) {
        if (prevCur >= 0) syncWord(prevCur);
        if (T.cursorIdx >= 0) {
          syncWord(T.cursorIdx);
          const el = wordEls.get(T.cursorIdx);
          if (el) {
            const rc = el.getBoundingClientRect();
            if (rc.bottom > innerHeight - 130 || rc.top < 80) el.scrollIntoView({ block: "center", behavior: "smooth" });
          }
        }
      }
      syncMicPanel();
      return;
    }

    if (ev.type !== "checker") return;
    const loc = ev.location && typeof ev.location.surah === "number"
      ? ev.location
      : ev.location && (ev.location.expected || ev.location.at || ev.location.start);
    const hit = loc ? mapTilawaRef(loc, wordMap) : null;
    const targetIdx = hit ? hit.wordIndex : (real[T.cur] ? real[T.cur].i : null);
    const id = ev.id || `${ev.errorClass}:${targetIdx}`;

    if (ev.state === "resolved") {
      const prev = T.activeEvents.get(id);
      T.activeEvents.delete(id);
      recomputeMarksFromEvents();
      if (prev && prev.wordIndex != null) syncWord(prev.wordIndex);
      if (T.micLastFlag && T.micLastFlag.id === id) T.micLastFlag = null;
      T.micNote = "Self-correction detected — flag cleared.";
      syncScore();
      syncMicPanel();
      return;
    }

    const fmt = formatTilawaError(ev);
    const fw = targetIdx != null ? words[targetIdx] : null;
    const entry = {
      id,
      wordIndex: targetIdx,
      errorClass: ev.errorClass || "",
      state: ev.state,
      label: fmt.label,
      category: fmt.category,
      detail: fmt.detail,
      word: fw ? fw.t : "",
      displayRef: fw ? displayVerseRef(fw.key, false) : "",
    };

    if (ev.state === "confirmed") {
      T.activeEvents.set(id, entry);
      recomputeMarksFromEvents();
      T.micLastFlag = entry;
      T.micNote = "";
      if (targetIdx != null) syncWord(targetIdx, !T.buzzedIds.has(id));
      if (!T.buzzedIds.has(id)) {
        T.buzzedIds.add(id);
        if (entry.category === "pronunciation") playPronunciationCue();
        else playMistakeCue();
      }
      syncScore();
      syncMicPanel();
      return;
    }

    if (ev.state === "uncertain") {
      const hintEntry = {
        ...entry,
        label: "Check word — low confidence",
        detail: [fmt.label, fmt.detail].filter(Boolean).join(" · "),
      };
      T.activeEvents.set(id, hintEntry);
      if (!T.micLastFlag || T.micLastFlag.state === "uncertain") {
        T.micLastFlag = hintEntry;
      }
      if (targetIdx != null) syncWord(targetIdx);
      syncMicPanel();
      return;
    }

    if (ev.state === "suspected" && (ev.due === true || set().instantFlags)) {
      T.activeEvents.set(id, entry);
      if (!T.micLastFlag || T.micLastFlag.state !== "confirmed") T.micLastFlag = entry;
      if (targetIdx != null) syncWord(targetIdx);
      syncMicPanel();
    }
  }

  function startMicFromGesture() {
    if (T.micPhase === "starting" || T.micPhase === "listening") return;
    T.micErr = "";
    T.micNote = "";
    if (!isMicSupported()) {
      T.micPhase = "error";
      T.micErr = "Microphone access requires HTTPS on a supported browser. Use Self check or Ustad listens instead.";
      syncMicPanel(); syncDock();
      return;
    }
    unlockAudioCue();
    let prepared = null;
    try {
      prepared = prepareMicInGesture();
      T.preparedMic = prepared;
    } catch (err) {
      T.micPhase = "error";
      T.micErr = describeMicError(err);
      syncMicPanel(); syncDock();
      return;
    }

    T.activeEvents.clear();
    T.buzzedIds.clear();
    T.recitedSet.clear();
    T.marks = {};
    T.micAdded = 0;
    T.micLastFlag = null;
    T.micHeard = "";
    T.cursorIdx = -1;
    wordEls.forEach((_, idx) => syncWord(idx));
    syncScore();

    const ctrl = new AbortController();
    T.abortCtrl = ctrl;
    T.micPhase = "starting";
    T.micProgress = { stage: isTilawaReady() ? "warmup" : "model", fraction: 0, fromCache: isTilawaReady() };
    syncMicPanel(); syncDock();

    const passage = ranges[T.rangeIdx] || ranges[0];
    ensureTilawa({
      tier: set().voiceTier || "auto",
      signal: ctrl.signal,
      onProgress: p => {
        if (disposed || T.done || T.mode !== "mic") return;
        T.micProgress = p;
        const bar = $(".mic-progress > i");
        const lbl = $("#micProgLabel");
        if (bar) bar.style.width = Math.round((p.fraction || 0) * 100) + "%";
        if (lbl) lbl.textContent = `${formatProgressStage(p.stage)}${p.fromCache ? " (cached)" : ""} · ${Math.round((p.fraction || 0) * 100)}%`;
      },
    })
      .then(tilawa => {
        if (disposed || T.done || T.mode !== "mic" || ctrl.signal.aborted) {
          try { prepared.release(); } catch { /* ignore */ }
          if (T.preparedMic === prepared) T.preparedMic = null;
          return null;
        }
        T.preparedMic = null;
        return startMicSession({
          tilawa,
          passage,
          prepared,
          pronunciation: !!set().pronunciation,
          minConfidence: set().strictChecking ? STRICT_MIN_CONFIDENCE : undefined,
          onEvent: handleTilawaEvent,
          onLevel: db => {
            if (disposed) return;
            const pct = Math.max(0, Math.min(100, Math.round(((db + 60) / 60) * 100)));
            T.micLevel = pct;
            const fill = $(".mic-meter > i");
            if (fill) fill.style.width = pct + "%";
          },
          onError: err => {
            if (disposed || T.done) return;
            T.micPhase = "error";
            T.micErr = describeMicError(err);
            syncMicPanel(); syncDock();
          },
        });
      })
      .then(active => {
        if (!active) return;
        if (disposed || T.done || T.mode !== "mic" || ctrl.signal.aborted) { active.stop(); return; }
        T.activeMic = active;
        T.abortCtrl = null;
        T.micPhase = "listening";
        T.micState = "acquiring";
        syncMicPanel(); syncDock();
      })
      .catch(err => {
        if (T.preparedMic) { try { T.preparedMic.release(); } catch { /* ignore */ } T.preparedMic = null; }
        T.abortCtrl = null;
        if (disposed || T.done || T.mode !== "mic" || ctrl.signal.aborted) {
          T.micPhase = "idle";
          syncMicPanel(); syncDock();
          return;
        }
        T.micPhase = "error";
        T.micErr = describeMicError(err);
        syncMicPanel(); syncDock();
      });
  }

  function stateLabel(st) {
    if (st === "locked") return "Following recitation";
    if (st === "ambiguous") return "Paused — repeat clearly";
    if (st === "lost") return "Position lost — keep reciting";
    return "Listening… recite aloud";
  }

  function rangeLabel(r) {
    const s = Quran.surah(r.surah);
    const shift = num() === "ahmadi" && Quran.hasBism(r.surah);
    const a = r.fromAyah === 1 && shift ? 1 : shift ? r.fromAyah + 1 : r.fromAyah;
    const b = shift ? r.toAyah + 1 : r.toAyah;
    return `${s.n}. ${s.tr} (${a}–${b})`;
  }

  function syncMicPanel() {
    const slot = $("#micPanelSlot");
    if (!slot || T.mode !== "mic") return;
    const multi = ranges.length > 1;
    const rangePicker = multi
      ? `<div class="mic-select"><label class="muted small" for="micRange">Passage:</label><select class="input" id="micRange">${ranges.map((r, i) => `<option value="${i}" ${i === T.rangeIdx ? "selected" : ""}>${esc(rangeLabel(r))}</option>`).join("")}</select></div>`
      : "";
    const hideToggle = `<button class="btn ghost sm" data-a="mic-hide">${T.hide ? ICON.eye + " Show text" : ICON.eyeOff + " Hide text"}</button>`;

    if (T.micPhase === "starting") {
      const pct = Math.round((T.micProgress.fraction || 0) * 100);
      slot.innerHTML = `<div class="mic-panel card">
        <div class="mic-row">
          <span class="mic-status acquiring"><i class="dot"></i><span id="micProgLabel">${esc(formatProgressStage(T.micProgress.stage))} · ${pct}%</span></span>
          ${hideToggle}
        </div>
        <div class="mic-progress"><i style="width:${pct}%"></i></div>
        <p class="muted small" style="margin:0">One-time ~${TILAWA_APPROX_MB} MB download, cached on device. Audio never leaves your browser.</p>
      </div>`;
      return;
    }

    if (T.micPhase === "listening") {
      let flagHtml = "";
      if (T.micLastFlag) {
        const f = T.micLastFlag;
        const isProv = f.state === "suspected";
        flagHtml = `<div class="${isProv ? "mic-flag-prov" : "mic-flag-big"}">
          <div class="row between" style="gap:8px;align-items:flex-start">
            <div><b>${isProv ? "Possible " + esc(f.label.toLowerCase()) : "✕ " + esc(f.label)}</b>${f.category === "pronunciation" ? ` <span class="pill ${isProv ? "warn" : "bad"}">Tajweed</span>` : ""}${f.detail ? `<div class="small">${esc(f.detail)}</div>` : ""}</div>
            ${f.displayRef ? `<span class="small muted">${esc(f.displayRef)}</span>` : ""}
          </div>
          ${f.word ? `<div class="flag-word-row"><span class="flag-word">${esc(f.word)}</span></div>` : ""}
        </div>`;
      } else if (T.micNote) {
        flagHtml = `<div class="mic-note-inline">${esc(T.micNote)}</div>`;
      }
      slot.innerHTML = `<div class="mic-panel card">
        <div class="mic-row">
          <span class="mic-status ${esc(T.micState)}"><i class="dot"></i>${esc(stateLabel(T.micState))}</span>
          <div class="row" style="gap:8px">
            <div class="mic-meter" aria-label="Microphone level"><i style="width:${T.micLevel}%"></i></div>
            ${hideToggle}
          </div>
        </div>
        ${flagHtml}
        ${T.micHeard ? `<div class="mic-heard">Heard: <span class="ar-heard">${esc(T.micHeard)}</span></div>` : `<div class="muted small">Recite aloud — each recognized word appears here.</div>`}
      </div>`;
      return;
    }

    if (T.micPhase === "error") {
      slot.innerHTML = `<div class="mic-panel">
        <div class="mic-err">${esc(T.micErr)}</div>
        ${rangePicker}
        <div class="mic-row">
          <button class="btn primary" data-a="mic-start">${ICON.mic} Retry Mic check</button>
          <button class="btn" data-mode="self">Use Self check</button>
        </div>
      </div>`;
      return;
    }

    slot.innerHTML = `<div class="mic-panel card tight">
      ${rangePicker}
      <div class="mic-row">
        <div class="muted small" style="flex:1;min-width:180px"><b>On-device Mic check:</b> ${isTilawaReady() ? "Ready in memory." : `First use caches ~${TILAWA_APPROX_MB} MB offline.`}${set().pronunciation ? " V5 Tajweed check ON." : ""} Hafs only; audio stays on your device.</div>
        ${hideToggle}
      </div>
    </div>`;
  }

  function syncDock() {
    const dock = $("#testDock");
    if (!dock) return;
    if (T.mode === "self") {
      dock.innerHTML = `<button class="btn bad" data-a="wrong">${ICON.x} Wrong</button><button class="btn" data-a="stuck">${ICON.q} Stuck</button><button class="btn ok" data-a="right">${ICON.check} Correct</button>`;
    } else if (T.mode === "mic") {
      if (T.micPhase === "listening") dock.innerHTML = `<button class="btn" data-a="mic-stop">${ICON.stop} Pause mic</button><button class="btn primary" data-a="finish">Finish recitation</button>`;
      else if (T.micPhase === "starting") dock.innerHTML = `<button class="btn" data-a="mic-cancel">Cancel</button><button class="btn" data-a="finish">Finish</button>`;
      else dock.innerHTML = `<button class="btn primary" data-a="mic-start">${ICON.mic} Start listening</button><button class="btn" data-a="finish">Finish</button>`;
    } else {
      dock.innerHTML = `<button class="btn primary" data-a="finish">Finish recitation</button>`;
    }
  }

  function draw() {
    const self = T.mode === "self";
    const ustad = T.mode === "ustad";
    const mic = T.mode === "mic";
    const body = renderVerses(spec.keys, words, {
      block: true,
      headers: true,
      tap: ustad || (mic && T.hide),
      cls: w => {
        if (ustad) return T.marks[w.i] || "";
        if (mic) return micWordClass(w.i);
        if (T.marks[w.i]) return T.marks[w.i];
        const pos = posOf.get(w.i);
        return pos < T.cur ? "good" : pos === T.cur ? "hid cursor" : "hid";
      },
    });
    view().innerHTML = `
      <div class="test-toolbar">
        <div class="seg">
          <button class="${self ? "on" : ""}" data-mode="self">Self check</button>
          <button class="${ustad ? "on" : ""}" data-mode="ustad">Ustad listens</button>
          <button class="${mic ? "on" : ""}" data-mode="mic">Mic check</button>
        </div>
        <div class="scorebar" id="testScoreBar"></div>
      </div>
      ${self
        ? `<p class="muted small" style="margin:0 2px 10px">Recite each word, then reveal it. <span class="kbd">Space</span> correct · <span class="kbd">S</span> stuck · <span class="kbd">X</span> wrong</p>`
        : ustad
          ? `<p class="muted small" style="margin:0 2px 10px">Tap a word once for <b style="color:var(--bad)">wrong</b>, twice for <b style="color:var(--warn)">stuck</b>, three times to clear.</p>`
          : `<div id="micPanelSlot"></div>`}
      <div class="card mushaf-card">${body}</div>
      <div class="dock" id="testDock"></div>`;

    wordEls.clear();
    $$(".w", view()).forEach(el => wordEls.set(+el.dataset.w, el));
    syncScore();
    if (mic) syncMicPanel();
    syncDock();
    const cur = $(".w.cursor");
    if (cur) {
      const rc = cur.getBoundingClientRect();
      if (rc.bottom > innerHeight - 130 || rc.top < 80) cur.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }

  function act(a) {
    if (a === "right" || a === "wrong" || a === "stuck") {
      const prevIdx = real[T.cur].i;
      if (a !== "right") T.marks[prevIdx] = a === "wrong" ? "mis" : "stuck";
      T.cur++;
      if (T.cur >= real.length) return finish();
      // In-place update for snappy Self check
      syncWord(prevIdx);
      const nextIdx = real[T.cur].i;
      syncWord(nextIdx);
      syncScore();
      const el = wordEls.get(nextIdx);
      if (el) {
        const rc = el.getBoundingClientRect();
        if (rc.bottom > innerHeight - 130 || rc.top < 80) el.scrollIntoView({ block: "center", behavior: "smooth" });
      }
      return;
    }
    if (a === "mic-start") return startMicFromGesture();
    if (a === "mic-stop" || a === "mic-cancel") { stopMic().then(() => { if (!disposed) { syncMicPanel(); syncDock(); } }); return; }
    if (a === "mic-hide") {
      T.hide = !T.hide;
      T.peeks.clear();
      wordEls.forEach((_, idx) => syncWord(idx));
      syncMicPanel();
      return;
    }
    if (a === "finish") return finish();
    if (a === "again") { stopMic(); renderTest(kind, arg); return; }
    if (a === "back-learn") { stopMic(); location.hash = spec.back; return; }
    if (a === "home") { stopMic(); location.hash = spec.kind === "practice" && arg && arg.startsWith("surah-") ? spec.back : "#/today"; }
  }

  view().onchange = e => {
    if (e.target.id === "micRange") T.rangeIdx = +e.target.value || 0;
  };
  view().onclick = e => {
    const m = e.target.closest("[data-mode]");
    if (m && !T.done) {
      stopMic();
      T.mode = renderTest.mode = m.dataset.mode;
      T.cur = 0;
      T.marks = {};
      T.peeks.clear();
      T.activeEvents.clear();
      T.buzzedIds.clear();
      T.recitedSet.clear();
      T.cursorIdx = -1;
      T.micAdded = 0;
      T.micNote = "";
      T.micErr = "";
      T.micLastFlag = null;
      return draw();
    }
    const b = e.target.closest("[data-a]"); if (b) return act(b.dataset.a);
    const w = e.target.closest(".w");
    if (!w || T.done) return;
    const i = +w.dataset.w;
    if (T.mode === "ustad") {
      const c = T.marks[i];
      if (!c) T.marks[i] = "mis";
      else if (c === "mis") T.marks[i] = "stuck";
      else delete T.marks[i];
      syncWord(i);
      syncScore();
    } else if (T.mode === "mic" && T.hide) {
      peekWord(i);
    }
  };

  const key = e => {
    if (T.done || T.mode !== "self") return;
    if (e.key === " " || e.key === "Enter" || e.key === "ArrowLeft") { e.preventDefault(); act("right"); }
    else if (e.key.toLowerCase() === "x") act("wrong");
    else if (e.key.toLowerCase() === "s") act("stuck");
  };
  addEventListener("keydown", key);
  cleanup = () => {
    disposed = true;
    peekTimers.forEach(t => clearTimeout(t));
    peekTimers.clear();
    removeEventListener("keydown", key);
    stopMic();
  };
  draw();
}

/* ------------------------------------------------------------- PROGRESS */
function renderProgress() {
  setTop("Progress", { tab: "progress" });
  const mv = memorizedVerseCount(), pct = (mv / 6236 * 100);
  const juzTot = Array(31).fill(0), juzMem = Array(31).fill(0);
  Quran.surahs.forEach(s => s.ayahs.forEach((_, i) => {
    const j = Quran.juzOf(s.n, i + 1);
    juzTot[j]++;
    if (isMem(s.n + ":" + (i + 1))) juzMem[j]++;
  }));
  const acc = accepted().length;
  const days = 7 * 16, start = 6 - new Date().getDay();
  let heat = "";
  for (let i = days - 1 + start; i >= start; i--) {
    const d = daysAgo(i - start), n = (S.log[d] && S.log[d].n) || 0;
    heat += `<i class="${n >= 4 ? "l3" : n >= 2 ? "l2" : n >= 1 ? "l1" : ""}" title="${d}: ${n}"></i>`;
  }
  const wk = weakKeys();
  const sabqiSet = new Set(sabqiLessons().map(l => l.id));

  view().innerHTML = `
    <div class="stat-grid" style="margin-top:6px">
      <div class="stat"><b class="tnum">${mv}</b><span>verses memorized</span></div>
      <div class="stat"><b class="tnum">${pct < 1 && pct > 0 ? pct.toFixed(2) : pct.toFixed(1)}%</b><span>of the Holy Quran</span></div>
      <div class="stat"><b class="tnum">${acc}</b><span>sabaqs accepted</span></div>
      <div class="stat"><b class="tnum">${streak()}</b><span>day streak</span></div>
    </div>
    <div class="h-sec">By Juz</div>
    <div class="card"><div class="juz-grid">${range(1, 30).map(j => {
      const firstSurah = Quran.data.juz[j - 1][0];
      return `<a class="juz" href="#/surah/${firstSurah}" title="Juz ${j}: ${juzMem[j]}/${juzTot[j]} verses memorized"><i style="height:${juzTot[j] ? (juzMem[j] / juzTot[j] * 100) : 0}%"></i><span>${j}</span></a>`;
    }).join("")}</div></div>
    <div class="h-sec">By Surah</div>
    <div class="card"><div class="surah-grid">${Quran.surahs.map(s => {
      const p = surahPct(s.n);
      return `<a class="sg ${p >= 1 ? "p3" : p >= .5 ? "p2" : p > 0 ? "p1" : ""}" href="#/surah/${s.n}" title="${esc(s.tr)} ${Math.round(p * 100)}%">${s.n}</a>`;
    }).join("")}</div>
      <div class="legend"><span><i style="background:var(--bg-2)"></i>Not started</span><span><i style="background:color-mix(in srgb, var(--ok) 25%, var(--bg-2))"></i>Started</span><span><i style="background:color-mix(in srgb, var(--ok) 55%, var(--bg-2))"></i>Half</span><span><i style="background:var(--ok)"></i>Complete</span></div></div>
    <div class="h-sec">Activity · last 16 weeks</div>
    <div class="card"><div class="heat">${heat}</div></div>
    <div class="h-sec">Weak verses</div>
    ${wk.length ? `<div class="card"><p class="muted small" style="margin-top:0">Verses where you made mistakes or hesitated. Each clean recitation lowers the count.</p>
      <div class="chips">${wk.map(k => {
        const u = getUnit(k), m = weakScore(k);
        return `<a class="pill bad" href="#/surah/${u.s}" style="text-decoration:none">${esc(Quran.surah(u.s).tr)} ${u.s}:${u.n} <span class="tnum" style="opacity:.75">(${m})</span></a>`;
      }).join("")}</div>
      <a class="btn primary block" style="margin-top:14px" href="#/test/practice/weak">Practise weak verses</a></div>`
      : `<div class="card empty">No weak verses — keep reciting with care.</div>`}
    <div class="h-sec">Lesson history</div>
    ${acc ? `<div class="list">${accepted().slice().reverse().slice(0, 30).map(l => `<div class="li"><div class="grow">${esc(lessonLabel(l))}<small>Accepted ${l.accepted}</small></div><span class="pill ${sabqiSet.has(l.id) ? "gold" : "brand"}">${sabqiSet.has(l.id) ? "Sabqi" : "Manzil"}</span></div>`).join("")}</div>` : `<div class="card empty">Your accepted sabaqs will be listed here.</div>`}
  `;
}

/* ------------------------------------------------------------- MORE */
function renderMore() {
  setTop("More", { tab: "more" });
  view().innerHTML = `
    <div class="h-sec">Library</div>
    <div class="lib">${COLLECTIONS.map(c => `<a class="lib-item ${c.status === "soon" ? "soon" : ""}" href="${c.status === "ready" ? "#/quran" : "#/library"}">
      ${c.status === "soon" ? `<span class="pill">Coming soon</span>` : `<span class="pill ok">Ready</span>`}
      <div class="${c.script === "ur" ? "ur" : "ar"}" style="text-align:right;margin-top:22px">${esc(c.display)}</div>
      <b>${esc(c.title)}</b><div class="sub">${esc(c.sub)}</div></a>`).join("")}</div>
    <div class="h-sec">App</div>
    <div class="list">
      <a class="li" href="#/settings"><div class="grow">Settings<small>Lesson size, numbering, reciter, voice & Ustad rules</small></div>${ICON.arrow}</a>
      <button class="li" data-a="method"><div class="grow">The Sabaq · Sabqi · Manzil method<small>How your daily lessons work</small></div>${ICON.arrow}</button>
      <a class="li" href="#/about"><div class="grow">Text source & verification<small><span class="verified">${ICON.shield} Verified Tanzil Uthmani text</span></small></div>${ICON.arrow}</a>
      <button class="li" data-a="export"><div class="grow">Back up progress<small>Download a JSON file you can restore later</small></div></button>
      <label class="li" style="cursor:pointer"><div class="grow">Restore from backup<small>Load a previously saved JSON file</small></div><input type="file" accept="application/json" id="importFile" hidden></label>
    </div>`;
  view().onclick = e => {
    const b = e.target.closest("[data-a]"); if (!b) return;
    if (b.dataset.a === "export") exportData();
    if (b.dataset.a === "method") methodSheet();
  };
  $("#importFile").addEventListener("change", importData);
}

function methodSheet() {
  sheet(`
  <p class="muted small" style="margin-top:0">The traditional method used in hifz schools across the Muslim world, made into daily lessons.</p>
  <div class="stack">
    <div><b>1 · Sabaq — the new lesson</b><p class="muted small" style="margin:4px 0 0">A small portion (${set().chunk} verses by default). You listen, repeat, fade the words away, recall them, and connect them to the verses before. Then you recite it to your Ustad.</p></div>
    <div><b>2 · Sabqi — the last ${set().sabqiCount} lessons</b><p class="muted small" style="margin:4px 0 0">Every day you recite your last ${set().sabqiCount} accepted sabaqs together. In strict mode, today’s new sabaq stays locked until your Sabqi is accepted.</p></div>
    <div><b>3 · Manzil — everything older</b><p class="muted small" style="margin:4px 0 0">Once a lesson leaves Sabqi it joins your Manzil, cycling through everything memorized at about ${set().manzilPages} pages a day.</p></div>
    <div><b>Mistakes</b><p class="muted small" style="margin:4px 0 0">A <b>wrong</b> word counts as 1 mistake. Getting <b>stuck</b> counts as 0.5. Verses with mistakes stay in your weak-verse list until you recite them cleanly.</p></div>
  </div>
  <button class="btn primary block" style="margin-top:16px" data-sheet-close>Got it</button>`, null, { title: "How your Ustad teaches" });
}

function exportData() {
  const blob = new Blob([JSON.stringify({ app: "hifz", version: 1, exported: new Date().toISOString(), state: S }, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `hifz-backup-${today()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function importData(e) {
  const input = e.target;
  const f = input.files && input.files[0];
  if (!f) return;
  f.text().then(t => {
    const j = JSON.parse(t);
    if (!j || j.app !== "hifz" || !j.state || typeof j.state !== "object") throw new Error("Invalid backup");
    if (!confirm("Replace your current progress with this backup?")) return;
    const st = j.state;
    S = {
      ...DEFAULTS,
      ...st,
      settings: { ...DEFAULTS.settings, ...(st.settings && typeof st.settings === "object" ? st.settings : {}) },
      mem: st.mem && typeof st.mem === "object" ? st.mem : {},
      weak: st.weak && typeof st.weak === "object" ? st.weak : {},
      lessons: Array.isArray(st.lessons) ? st.lessons : [],
      log: st.log && typeof st.log === "object" ? st.log : {},
    };
    save(); applyTheme(); toast("Progress restored"); location.hash = "#/today";
  }).catch(() => toast("That file is not a valid Hifz backup"))
    .finally(() => { input.value = ""; });
}

function renderLibrary() {
  setTop("Library", { back: "#/more" });
  view().innerHTML = `<div class="card stack"><h2>More books are coming</h2>
    <p class="muted">The app is built so that new collections plug into the same Sabaq · Sabqi · Manzil engine. Planned:</p>
    <div class="list">${COLLECTIONS.filter(c => c.status === "soon").map(c => `<div class="li"><div class="grow">${esc(c.title)}<small>${esc(c.sub)}</small></div><span class="${c.script === "ur" ? "ur" : "ar"}" style="font-family:${c.script === "ur" ? "'Noto Nastaliq Urdu'" : "var(--quran-font)"};font-size:${c.script === "ur" ? "18px" : "20px"};direction:rtl">${esc(c.display)}</span></div>`).join("")}</div>
    <p class="muted small">Each will be added only from a verified source text, with the same SHA-256 integrity check the Quran uses.</p></div>`;
}

function renderAbout() {
  setTop("Text & verification", { back: "#/more" });
  const d = Quran.data;
  view().innerHTML = `
    <div class="card stack">
      <span class="verified">${ICON.shield} Integrity check passed on this device</span>
      <p>The Quran text is the <b>Tanzil Uthmani text (version 1.1)</b>, a carefully produced and continuously monitored text used worldwide.</p>
      <ul class="muted small" style="margin:0;padding-left:18px">
        <li>All 114 surahs and 6,236 verses present, with the exact verse count in every surah.</li>
        <li>Every verse compared letter by letter with quran.com. All 6,236 verses matched in rasm.</li>
        <li>A SHA-256 fingerprint is recomputed on every launch; the text will not display if a single character differs.</li>
      </ul>
      <div class="muted small" style="word-break:break-all">Fingerprint: <code>${QURAN_SHA256}</code></div>
      <p class="muted small">Verse numbering: ${num() === "ahmadi" ? "Bismillah is counted as verse 1 of each surah (except Surah 9), matching editions published by the Ahmadiyya Muslim Community." : "Standard (Bismillah shown as a heading, not counted as a verse)."} Only numbering changes, never the text.</p>
      <p class="muted small">Audio recitations stream on demand from everyayah.com.</p>
    </div>
    <div class="h-sec">On-device Mic check (Tilawa)</div>
    <div class="card stack">
      ${(() => {
        const info = getTilawaInfo();
        const activeTier = getTilawaTier();
        const approx = getApproxMB(activeTier);
        if (info) {
          return `<p class="small">Loaded: <code>${esc(info.id || TILAWA_MODEL_ID)}</code> (${esc(info.tier || activeTier)} tier, <code>${esc(info.backend || "wasm")}</code>)${info.wordVerifier ? ` + V5 verifier <code>${esc(info.wordVerifier.id || "word-microscope")}</code>` : ""}.</p>`;
        }
        return `<p class="small">Real-time recitation checking uses <b>@tilawa/core v2.5.1</b> (MIT License). Current model setting: <b>${esc(activeTier)}</b> (~${approx} MB incl. <code>ref-v3.json</code> and the V5 pronunciation & Tajweed verifier), cached separately from the app shell (<code>hifz-v4</code>).</p>`;
      })()}
      <p class="muted small">Follow anywhere mode listens across all 6,236 verses and jumps your Mushaf automatically. Telemetry is strictly off (<code>telemetry: false</code>). Audio never leaves your device. Hafs <i>rewaya</i> only; fast <i>hadr</i> and children’s voices are not supported. Full credits are in <code>THIRD_PARTY_NOTICES.md</code>.</p>
    </div>
    <div class="h-sec">Tanzil licence</div>
    <div class="card"><pre style="white-space:pre-wrap;font-size:11.5px;margin:0;color:var(--ink-2)">${esc(d.license)}</pre>
    <p class="small"><a class="inline-link" href="https://tanzil.net" target="_blank" rel="noopener">tanzil.net</a></p></div>`;
}

/* ------------------------------------------------------------- SETTINGS */
function settingsForm(onboarding) {
  const r = set();
  const opt = (name, val, label, sub) =>
    `<button data-set="${name}" data-val="${val}" class="${String(r[name]) === String(val) ? "on" : ""}"><b>${label}</b>${sub ? `<small>${sub}</small>` : ""}</button>`;
  return `
    <div class="field"><span>Verses per sabaq</span><div class="choice cols-4">${[3, 5, 7, 10].map(n => opt("chunk", n, n, n === 3 ? "gentle" : n === 5 ? "classic" : "")).join("")}</div></div>
    <div class="field"><span>Verse numbering</span><div class="choice">
      ${opt("numbering", "ahmadi", "Bismillah is verse 1", "As in the Holy Quran published by the Ahmadiyya Muslim Community")}
      ${opt("numbering", "standard", "Standard numbering", "Bismillah shown as a heading, not counted")}</div></div>
    <div class="field"><span>Where to begin</span><div class="choice">
      ${opt("order", "juzamma", "Juz ʿAmma first", "Al-Fātiḥah first, then An-Nās upwards, Juz 29, then Al-Baqarah onwards")}
      ${opt("order", "forward", "From the beginning", "Al-Fātiḥah → Al-Baqarah → … → An-Nās")}
      ${opt("order", "custom", "Choose a surah", "Start anywhere, then continue in order")}</div>
      ${r.order === "custom" ? `<select class="input" id="startSurah" style="margin-top:8px">${Quran.surahs.map(s => `<option value="${s.n}" ${+r.startSurah === s.n ? "selected" : ""}>${s.n}. ${esc(s.tr)}</option>`).join("")}</select>` : ""}</div>
    <div class="field"><span>Reciter</span><select class="input" id="reciter">${RECITERS.map(x => `<option value="${x.id}" ${r.reciter === x.id ? "selected" : ""}>${esc(x.name)} — ${esc(x.note)}</option>`).join("")}</select></div>
    <div class="field"><span>Ustad mode</span><div class="choice">
      ${opt("strict", true, "Strict (recommended)", "Word-perfect sabaq · one new sabaq a day · Sabqi first")}
      ${opt("strict", false, "Gentle", "1 mistake allowed · learn as many lessons as you like")}</div></div>
    ${onboarding ? "" : `
    <div class="field"><span>Voice checker</span>
      <div class="choice cols-3" style="margin-bottom:10px">
        ${opt("voiceTier", "auto", "Auto", "Best for device")}
        ${opt("voiceTier", "full", "Full", "~68 MB, sharper on phones")}
        ${opt("voiceTier", "lite", "Lite", "~25 MB, fastest")}
      </div>
      <div class="toggle-list">
        <label class="toggle-row"><div class="grow"><b>Follow anywhere on Mushaf</b><small>Auto-jump to any surah or verse you recite</small></div><span class="switch"><input type="checkbox" data-toggle="freeFollow" ${r.freeFollow !== false ? "checked" : ""}><span></span></span></label>
        <label class="toggle-row"><div class="grow"><b>Pronunciation & Tajweed (V5)</b><small>Check harakat, letters, madd, ghunnah & qalqalah</small></div><span class="switch"><input type="checkbox" data-toggle="pronunciation" ${r.pronunciation ? "checked" : ""}><span></span></span></label>
        <label class="toggle-row"><div class="grow"><b>Strict checking</b><small>Lower confidence bar (0.45 vs 0.60) to catch slight slips</small></div><span class="switch"><input type="checkbox" data-toggle="strictChecking" ${r.strictChecking ? "checked" : ""}><span></span></span></label>
        <label class="toggle-row"><div class="grow"><b>Instant amber highlights</b><small>Show provisional flags before word confirmation</small></div><span class="switch"><input type="checkbox" data-toggle="instantFlags" ${r.instantFlags ? "checked" : ""}><span></span></span></label>
        <label class="toggle-row"><div class="grow"><b>Audio alert cue</b><small>Gentle double-tap tone on confirmed mistakes</small></div><span class="switch"><input type="checkbox" data-toggle="soundCue" ${r.soundCue ? "checked" : ""}><span></span></span></label>
        <label class="toggle-row"><div class="grow"><b>Pronunciation cue</b><small>Subtle chime on vowel & tajweed flags</small></div><span class="switch"><input type="checkbox" data-toggle="pronSoundCue" ${r.pronSoundCue !== false ? "checked" : ""}><span></span></span></label>
      </div>
    </div>
    <div class="field"><span>Daily Manzil</span><div class="choice cols-4">${[2, 5, 10, 20].map(n => opt("manzilPages", n, n + "p", n === 20 ? "1 juz" : n === 10 ? "½ juz" : n === 5 ? "¼ juz" : "")).join("")}</div></div>
    <div class="field"><span>Sabqi length</span><div class="choice cols-3">${[5, 7, 10].map(n => opt("sabqiCount", n, n + " lessons", n === 7 ? "traditional" : "")).join("")}</div></div>
    <div class="field"><span>Listening repeats per verse</span><div class="choice cols-4">${[1, 3, 5, 7].map(n => opt("listenReps", n, n + "×")).join("")}</div></div>
    <div class="field"><span>Reading repeats per verse</span><div class="choice cols-4">${[3, 5, 10, 20].map(n => opt("readReps", n, n + "×")).join("")}</div></div>
    <div class="field"><span>Audio speed</span><div class="choice cols-3">${[0.75, 1, 1.25].map(n => opt("speed", n, n + "×")).join("")}</div></div>
    <div class="field"><span>Quran font</span><div class="choice cols-2">${opt("font", "Amiri Quran", "Amiri Quran")}${opt("font", "Scheherazade New", "Scheherazade")}</div></div>
    <div class="field">
      <div class="row between" style="margin-bottom:6px"><span class="field-lbl">Text size</span><span class="pill brand tnum" id="qszVal">${r.qsize}px</span></div>
      <input type="range" class="slider" min="22" max="48" value="${r.qsize}" id="qsz">
      <div class="mushaf sample-preview">${esc(Quran.surah(1).ayahs[1])}</div>
    </div>
    <div class="field"><span>Appearance</span><div class="choice cols-3">${opt("theme", "auto", "Auto")}${opt("theme", "light", "Light")}${opt("theme", "dark", "Dark")}</div></div>`}`;
}

function bindSettings(root, redraw, signal) {
  const opts = signal ? { signal } : undefined;
  root.addEventListener("click", e => {
    const b = e.target.closest("[data-set]"); if (!b) return;
    let v = b.dataset.val;
    if (v === "true") v = true;
    else if (v === "false") v = false;
    else if (!isNaN(+v)) v = +v;
    const key = b.dataset.set;
    const tierChanged = key === "voiceTier" && set().voiceTier !== v;
    set()[key] = v; save(); applyTheme();
    if (tierChanged) {
      resetTilawa();
      toast(`Voice model set to ${v} (~${getApproxMB(v)} MB)`);
    }
    redraw();
  }, opts);
  root.addEventListener("change", e => {
    if (e.target.id === "reciter") { set().reciter = e.target.value; save(); }
    if (e.target.id === "startSurah") { set().startSurah = +e.target.value; save(); }
    const t = e.target.closest("[data-toggle]");
    if (t) { set()[t.dataset.toggle] = !!t.checked; save(); }
  }, opts);
  root.addEventListener("input", e => {
    if (e.target.id === "qsz") {
      const val = +e.target.value;
      set().qsize = val; applyTheme(); save();
      const lbl = $("#qszVal", root);
      if (lbl) lbl.textContent = val + "px";
    }
  }, opts);
}

function renderSettings() {
  setTop("Settings", { back: "#/today" });
  const ctrl = new AbortController();
  const draw = () => {
    view().innerHTML = `<div class="card">${settingsForm(false)}</div>
      <div class="h-sec">Data</div>
      <div class="list"><button class="li" data-reset style="color:var(--bad)"><div class="grow">Reset all progress<small>Cannot be undone — back up first</small></div></button></div>`;
  };
  draw();
  bindSettings(view(), draw, ctrl.signal);
  view().onclick = e => {
    if (e.target.closest("[data-reset]") && confirm("Delete all memorization progress on this device? This cannot be undone.")) {
      const st = S.settings;
      S = JSON.parse(JSON.stringify(DEFAULTS));
      S.settings = st; S.onboarded = true;
      save(); toast("Progress cleared"); location.hash = "#/today";
    }
  };
  cleanup = () => ctrl.abort();
}

function onboarding() {
  const draw = bodyEl => {
    bodyEl.innerHTML = `<div class="welcome-head">
      <div class="welcome-bism">${esc(Quran.bismText())}</div>
      <h2>Welcome to Hifz</h2>
      <p class="muted small">Memorize the Holy Quran with the traditional method: a daily <b>Sabaq</b>, the last 7 lessons as <b>Sabqi</b>, and older revision as <b>Manzil</b>.</p>
      <span class="verified">${ICON.shield} Verified Tanzil text · checked on every launch</span>
    </div>
    ${settingsForm(true)}
    <button class="btn primary block" style="margin-top:20px" data-go>Begin, bismillah</button>
    <p class="muted small" style="text-align:center;margin:10px 0 0">You can change all of these later in Settings.</p>`;
    bodyEl.querySelector("[data-go]").onclick = () => { S.onboarded = true; save(); closeSheet(); route(); };
  };
  const sh = sheet(`<div id="onboardInner"></div>`, null, { locked: true });
  const inner = $("#onboardInner", sh.el);
  draw(inner);
  bindSettings(sh.el, () => { const y = sh.el.scrollTop; draw(inner); sh.el.scrollTop = y; }, sh.signal);
}

/* ------------------------------------------------------------- boot */
export async function bootApp() {
  applyTheme();
  try {
    await Quran.load();
  } catch (e) {
    view().innerHTML = `<div class="card" style="margin-top:20px"><div class="notice-bad">Could not load the Quran text.</div><p class="muted small">${esc(e.message)}</p><button class="btn primary" onclick="location.reload()">Try again</button></div>`;
    return;
  }
  route();
  if (!S.onboarded && Quran.verified) onboarding();
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}
