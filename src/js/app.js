/* Hifz — Quran memorization with the Sabaq · Sabqi · Manzil method.
   Plain JavaScript, no build step, no AI. All progress lives in the
   browser (localStorage) and can be exported as a backup file. */
import { QURAN_SHA256, RECITERS, COLLECTIONS, Quran } from "./collections.js";
import {
  TILAWA_MODEL_ID,
  TILAWA_APPROX_MB,
  isMicSupported,
  isTilawaReady,
  prepareMicInGesture,
  ensureTilawa,
  keysToTanzilRanges,
  buildTilawaWordMap,
  mapTilawaRef,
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
  play: '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z" fill="currentColor" stroke="none"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M7 4h3v16H7zM14 4h3v16h-3z" fill="currentColor" stroke="none"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/></svg>',
  repeat: '<svg viewBox="0 0 24 24"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 01-3 3H3"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12l5 5L20 7"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  q: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 015 0c0 1.7-2.5 2-2.5 4M12 17h.01"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  shield: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
  text: '<svg viewBox="0 0 24 24"><path d="M4 7V5h16v2M9 19h6M12 5v14"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  arrow: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3M8 21h8"/></svg>',
};

/* ---------------------------------------------------------------- state */
const LS_KEY = "hifz.v1";
const DEFAULTS = {
  settings: {
    chunk: 5, numbering: "ahmadi", order: "juzamma", startSurah: 1,
    reciter: "Husary_Muallim_128kbps", speed: 1, listenReps: 3, readReps: 5,
    sabqiCount: 7, manzilPages: 5, strict: true, qsize: 30, theme: "auto", font: "Amiri Quran",
  },
  mem: {},        // key -> { st: "sabqi"|"manzil"|"known", since, mis, rev, last }
  lessons: [],    // { id, s, keys, created, accepted, step }
  log: {},        // date -> { n, sabaq, sabqi:{pass,mis}, manzil:{keys,pass,mis} }
  manzilAfter: null,
  lastRead: null,
  onboarded: false,
};
let S = load();
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY));
    if (raw && typeof raw === "object") return { ...DEFAULTS, ...raw, settings: { ...DEFAULTS.settings, ...(raw.settings || {}) } };
  } catch (e) { /* ignore */ }
  return JSON.parse(JSON.stringify(DEFAULTS));
}
function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) { toast("Could not save progress on this device"); } }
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
  const s = Quran.surah(l.s), a = getUnit(l.keys[0]).n, b = getUnit(l.keys[l.keys.length - 1]).n;
  return (short ? "" : s.tr + " ") + l.s + ":" + (a === b ? a : a + "–" + b);
}
function createLesson(s, keys) {
  const old = pending();
  if (old) S.lessons = S.lessons.filter(l => l !== old);
  const l = { id: Date.now().toString(36), s, keys, created: today(), accepted: null, step: 0 };
  S.lessons.push(l); save();
  return l;
}
function accepted() { return S.lessons.filter(l => l.accepted).sort((a, b) => (a.accepted + a.id).localeCompare(b.accepted + b.id)); }
function sabqiLessons() { const acc = accepted(); return acc.slice(Math.max(0, acc.length - set().sabqiCount)); }
function graduate() {
  const keep = new Set(sabqiLessons().map(l => l.id));
  accepted().forEach(l => { if (!keep.has(l.id)) l.keys.forEach(k => { if (S.mem[k] && S.mem[k].st === "sabqi") S.mem[k].st = "manzil"; }); });
}
function manzilPool() { return memKeys().filter(k => S.mem[k].st === "manzil" || S.mem[k].st === "known").sort(byMushaf); }
function manzilToday() {
  const lg = dayLog();
  if (lg.manzil && lg.manzil.keys) return lg.manzil.keys;
  const pool = manzilPool();
  if (!pool.length) return [];
  let i = 0;
  if (S.manzilAfter) { i = pool.findIndex(k => sortKey(k) > sortKey(S.manzilAfter)); if (i < 0) i = 0; }
  const pages = new Set(), out = [];
  for (let c = 0; c < pool.length; c++) {
    const k = pool[(i + c) % pool.length], [s, a] = k.split(":").map(Number), p = Quran.pageOf(s, a);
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
function memorizedVerseCount() { return memKeys().filter(k => !k.endsWith(":0")).length; }
function markMistakes(perKey) {
  const d = today();
  Object.entries(perKey).forEach(([k, m]) => {
    const r = S.mem[k]; if (!r) return;
    r.rev = (r.rev || 0) + 1; r.last = d;
    r.mis = m > 0 ? (r.mis || 0) + m : Math.max(0, (r.mis || 0) - 0.5);
  });
}

/* ------------------------------------------------------------- audio */
const Player = (() => {
  const audio = new Audio(); audio.preload = "auto";
  let q = [], i = 0, rep = 0, reps = 1, loop = false, title = "", active = false;
  function highlight() {
    $$(".verse.playing").forEach(e => e.classList.remove("playing"));
    if (!active || !q[i]) return;
    const el = $(`.verse[data-key="${q[i].key}"]`);
    if (el) { el.classList.add("playing"); const r = el.getBoundingClientRect(); if (r.top < 70 || r.bottom > innerHeight - 170) el.scrollIntoView({ behavior: "smooth", block: "center" }); }
  }
  function loadCur() {
    const it = q[i];
    audio.src = Quran.audioUrl(set().reciter, it.s, it.a);
    audio.playbackRate = audio.defaultPlaybackRate = +set().speed || 1;
    audio.play().catch(() => {});
    highlight(); bar();
  }
  audio.addEventListener("ended", () => {
    rep++;
    if (rep < reps) { audio.currentTime = 0; audio.play(); bar(); return; }
    rep = 0; i++;
    if (i >= q.length) { if (loop) i = 0; else return stop(); }
    loadCur();
  });
  audio.addEventListener("error", () => { if (active) { toast("Audio unavailable — check your connection"); stop(); } });
  audio.addEventListener("play", bar); audio.addEventListener("pause", bar);
  function play(keys, opts = {}) {
    q = keys.map(k => { const [s, a] = k.split(":").map(Number); return { key: k, s, a }; });
    i = opts.start || 0; rep = 0; reps = opts.reps || 1; loop = !!opts.loop; title = opts.title || ""; active = true;
    loadCur();
  }
  function stop() { active = false; audio.pause(); highlight(); bar(); }
  function toggle() { if (audio.paused) audio.play(); else audio.pause(); }
  function bar() {
    const el = $("#player");
    if (!active) { el.hidden = true; return; }
    const it = q[i], u = getUnit(it.key);
    el.hidden = false;
    el.innerHTML = `<div class="t"><b>${esc(title || Quran.surah(it.s).tr)}</b>${u.bism ? "Bismillah" : "Verse " + u.n}${reps > 1 ? ` · repeat ${rep + 1}/${reps}` : ""}${loop ? " · looping" : ""}</div>
      <button class="icon-btn" data-p="toggle" aria-label="Play/pause">${audio.paused ? ICON.play : ICON.pause}</button>
      <button class="icon-btn" data-p="stop" aria-label="Stop">${ICON.stop}</button>`;
  }
  $("#player").addEventListener("click", e => { const b = e.target.closest("[data-p]"); if (!b) return; b.dataset.p === "toggle" ? toggle() : stop(); });
  return { play, stop, toggle, highlight, get active() { return active; } };
})();

/* ------------------------------------------------------------- UI shell */
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2600);
}
function sheet(html, onClick) {
  const sh = $("#sheet"), bd = $("#sheetBackdrop");
  sh.innerHTML = html; sh.hidden = false; bd.hidden = false;
  sh.onclick = e => onClick && onClick(e);
  sh.scrollTop = 0;
}
function closeSheet() { $("#sheet").hidden = true; $("#sheetBackdrop").hidden = true; $("#sheet").onclick = null; }
$("#sheetBackdrop").addEventListener("click", () => { if (S.onboarded) closeSheet(); });

function applyTheme() {
  const r = document.documentElement;
  if (set().theme === "auto") r.removeAttribute("data-theme"); else r.setAttribute("data-theme", set().theme);
  r.style.setProperty("--qsize", set().qsize + "px");
  r.style.setProperty("--quran-font", `"${set().font}", "Amiri Quran", serif`);
}

function setTop(title, opts = {}) {
  $("#topTitle").textContent = title;
  $("#backBtn").hidden = !opts.back;
  $("#backBtn").onclick = () => { Player.stop(); location.hash = opts.back; };
  $("#topRight").innerHTML = opts.right || "";
  document.body.classList.toggle("immersive", !!opts.immersive);
  $$(".tabbar a").forEach(a => a.classList.toggle("active", a.dataset.tab === opts.tab));
}
addEventListener("scroll", () => $(".topbar").classList.toggle("scrolled", scrollY > 4), { passive: true });

/* render verse text. cls(word, i) returns extra classes; html(word) returns override text */
function wordsOf(keys) {
  const out = [];
  keys.forEach(k => {
    const u = getUnit(k);
    Quran.tokens(u.text).forEach(t => out.push({ key: k, t: t.t, mark: t.mark, i: out.length }));
  });
  return out;
}
function renderVerses(keys, words, opts = {}) {
  const byKey = {};
  words.forEach(w => (byKey[w.key] = byKey[w.key] || []).push(w));
  let html = "", lastS = null;
  keys.forEach(k => {
    const u = getUnit(k);
    if (opts.headers && u.s !== lastS) html += `<div class="page-mark">${esc(Quran.surah(u.s).tr)} · ${u.s}</div>`;
    lastS = u.s;
    const ws = (byKey[k] || []).map(w => {
      if (w.mark) return `<span class="mark">${w.t}</span>`;
      const c = opts.cls ? opts.cls(w) : "";
      const txt = opts.text ? opts.text(w) : w.t;
      return `<span class="w ${c}" data-w="${w.i}">${txt}</span>`;
    }).join(" ");
    html += `<span class="verse ${opts.block ? "verse-block" : ""} ${opts.sel === k ? "selected" : ""}" data-key="${k}">${ws} <span class="aya-no">${u.bism && num() !== "ahmadi" ? "﷽" : AR(u.n)}</span></span> `;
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

/* ------------------------------------------------------------- router */
const view = () => $("#view");
let cleanup = null;
function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  const parts = (location.hash.replace(/^#\/?/, "") || ("surah/" + (S.lastRead || 1))).split("/");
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
    default: location.hash = "#/surah/" + (S.lastRead || 1);
  }
}
addEventListener("hashchange", route);

function renderBroken() {
  setTop("Text check failed");
  view().innerHTML = `<div class="card"><div class="notice-bad">The Quran text on this device did not pass the integrity check, so it will not be shown.</div>
  <p class="muted small">The app compares every letter against a fingerprint of the verified Tanzil text. Please reload, or reinstall the app if this keeps happening.</p>
  <button class="btn primary block" onclick="location.reload()">Reload</button></div>`;
}

/* ------------------------------------------------------------- TODAY */
function hijri() {
  try { return new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { day: "numeric", month: "long", year: "numeric" }).format(new Date()); }
  catch (e) { return ""; }
}
function renderToday() {
  setTop("Teacher", { tab: "today", right: `<a class="icon-btn" href="#/settings" aria-label="Settings"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 010-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 014 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 010 4h-.1a1.7 1.7 0 00-1.5 1z"/></svg></a>` });
  graduate();
  const p = pending(), nx = p ? null : nextChunk(), lock = sabaqLock();
  const sq = sabqiLessons(), mz = manzilToday();
  const tasks = [sabaqToday(), sq.length ? sabqiDone() : null, mz.length ? manzilDone() : null].filter(x => x !== null);
  const doneN = tasks.filter(Boolean).length;
  const now = new Date();

  // Sabaq card
  let sabaq;
  const L = p || (nx && { s: nx.s, keys: nx.keys });
  if (!L) sabaq = `<div class="card lesson done"><div class="num">1</div><h3>Sabaq</h3><div class="sub">Alhamdulillah — the entire Quran is marked as memorized.</div></div>`;
  else {
    const label = lessonLabel(L), u0 = getUnit(L.keys[0]);
    const status = lock === "done" ? `<span class="pill ok">${ICON.check} Accepted today</span>`
      : lock === "sabqi" ? `<span class="pill warn">Locked · recite Sabqi first</span>`
      : p ? `<span class="pill gold">In progress · step ${(p.step || 0) + 1} of 7</span>` : `<span class="pill brand">New · ${L.keys.length} verses</span>`;
    sabaq = `<div class="card lesson ${lock === "done" ? "done" : ""} ${lock === "sabqi" ? "locked" : ""}">
      <div class="num">${lock === "done" ? "✓" : "1"}</div>
      <div class="row between"><h3>Sabaq <span class="muted small">· new lesson</span></h3>${status}</div>
      <div class="sub">${esc(label)} · ${esc(Quran.surah(L.s).en)}</div>
      <div class="ar-preview">${esc(u0.text)}</div>
      <div class="actions">
        ${lock === "done" ? (set().strict ? `<span class="muted small">Your Ustad gives one new sabaq a day. Come back tomorrow, in shā’ Allāh.</span>` : "")
        : lock === "sabqi" ? `<button class="btn" data-act="go" data-href="#/test/sabqi">Recite Sabqi first</button>`
        : `<button class="btn primary" data-act="start-sabaq">${p ? "Continue sabaq" : "Begin sabaq"} ${ICON.arrow}</button>
           <button class="btn ghost" data-act="listen-next">${ICON.play} Listen</button>`}
      </div></div>`;
  }

  // Sabqi card
  const sqLog = dayLog().sabqi;
  const sabqi = `<div class="card lesson ${sabqiDone() ? "done" : ""}">
    <div class="num">${sabqiDone() ? "✓" : "2"}</div>
    <div class="row between"><h3>Sabqi <span class="muted small">· last ${set().sabqiCount} lessons</span></h3>
      ${sq.length ? (sabqiDone() ? `<span class="pill ok">Passed · ${sqLog.mis} mistakes</span>` : sqLog ? `<span class="pill bad">Not accepted · ${sqLog.mis} mistakes</span>` : `<span class="pill">${sq.reduce((n, l) => n + l.keys.length, 0)} verses</span>`) : ""}</div>
    ${sq.length ? `<div class="chips">${sq.map(l => `<span class="pill ${l.accepted === today() ? "gold" : ""}">${esc(lessonLabel(l))}</span>`).join("")}</div>
      <div class="actions"><button class="btn ${sabqiDone() ? "" : "primary"}" data-act="go" data-href="#/test/sabqi">${sabqiDone() ? "Recite again" : "Recite Sabqi"} ${ICON.arrow}</button></div>`
    : `<div class="sub">Your accepted lessons from the last ${set().sabqiCount} days will appear here for daily revision.</div>`}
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
    <div class="row between"><h3>Manzil <span class="muted small">· older revision</span></h3>
      ${mz.length ? (manzilDone() ? `<span class="pill ok">Passed</span>` : mLog && mLog.mis != null ? `<span class="pill bad">${mLog.mis} mistakes · repeat</span>` : `<span class="pill">${mz.length} verses · ≈${set().manzilPages} pages</span>`) : ""}</div>
    ${mz.length ? `<div class="sub">${esc(mzLabel)}</div>
      <div class="actions"><button class="btn ${manzilDone() ? "" : "primary"}" data-act="go" data-href="#/test/manzil">${manzilDone() ? "Recite again" : "Recite Manzil"} ${ICON.arrow}</button></div>`
    : `<div class="sub">Lessons move here after they leave Sabqi. Already know some surahs? <a href="#/quran">Mark them as memorized</a> to start your Manzil now.</div>`}
  </div>`;

  // Ustad note
  let note;
  if (!memKeys().length && !p) note = `Bismillah! Today we begin with <b>${esc(L ? lessonLabel(L) : "")}</b>. Listen first, then repeat after the Qari until the words sit on your tongue.`;
  else if (lock === "sabqi") note = sqLog ? `Your Sabqi had <b>${sqLog.mis}</b> mistakes. Revise it and recite again — a new sabaq is built on a firm sabqi.` : `First recite your <b>Sabqi</b> to me. When it is firm, I will give you today's new sabaq.`;
  else if (lock === "done" && !manzilDone() && mz.length) note = `Sabaq accepted, mā shā’ Allāh. Finish your <b>Manzil</b> so the old does not slip away while you add the new.`;
  else if (doneN === tasks.length && tasks.length) note = `Mā shā’ Allāh — all of today's lessons are complete. Read today's sabaq once more before you sleep.`;
  else if (p) note = `Continue your sabaq. Do not hurry to recite it to me — repeat until you can say it without looking.`;
  else note = `Recite your Sabqi and Manzil, then take your new sabaq.`;

  view().innerHTML = `
    <p class="muted small" style="margin:4px 2px 12px">Your Hifz method, only when you want it: Sabaq · Sabqi · Manzil. The Mushaf and mic are your home.</p>
    <div class="ustad-note"><div class="av">U</div><div>${note}</div></div>
    <div class="h-sec">Today · ${doneN}/${tasks.length} done · ${streak()} day streak</div>
    ${sabaq}${sabqi}${manzil}
    ${weakKeys().length ? `<div class="h-sec">Strengthen</div>
      <a class="card tight row" href="#/test/practice/weak" style="text-decoration:none"><div class="grow"><b>Weak verses</b><div class="muted small">${weakKeys().length} verses where you made mistakes recently</div></div>${ICON.arrow}</a>` : ""}
    ${S.lastRead ? `<div class="h-sec">Continue reading</div>
      <a class="card tight row" href="#/surah/${S.lastRead}" style="text-decoration:none"><div class="grow"><b>${esc(Quran.surah(S.lastRead).tr)}</b><div class="muted small">Surah ${S.lastRead} · ${esc(Quran.surah(S.lastRead).en)}</div></div><span style="font-family:var(--quran-font);font-size:22px">${esc(Quran.surah(S.lastRead).ar)}</span></a>` : ""}
  `;
  view().onclick = e => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const act = b.dataset.act;
    if (act === "go") location.hash = b.dataset.href;
    if (act === "start-sabaq") { const l = pending() || createLesson(nx.s, nx.keys); location.hash = "#/learn/" + l.id; }
    if (act === "listen-next") Player.play(L.keys, { reps: 1, title: "Sabaq · " + lessonLabel(L) });
  };
}
function weakKeys() { return memKeys().filter(k => (S.mem[k].mis || 0) >= 1).sort((a, b) => S.mem[b].mis - S.mem[a].mis).slice(0, 30).sort(byMushaf); }

/* ------------------------------------------------------------- QURAN list */
function surahPct(s) {
  const us = Quran.units(s, "standard"); return us.filter(u => isMem(u.key)).length / us.length;
}
function renderSurahList() {
  setTop("The Holy Quran", { tab: "quran" });
  const q = renderSurahList.q || "";
  view().innerHTML = `
    <div class="search">${ICON.search}<input class="input" id="sq" placeholder="Search surah name or number" value="${esc(q)}" autocomplete="off"></div>
    <div class="slist" id="slist"></div>`;
  const draw = () => {
    const t = $("#sq").value.trim().toLowerCase(); renderSurahList.q = t;
    const norm = x => x.toLowerCase().replace(/[^a-z0-9]/g, "");
    const list = Quran.surahs.filter(s => !t || String(s.n) === t || norm(s.tr).includes(norm(t)) || s.en.toLowerCase().includes(t) || s.ar.includes(t));
    $("#slist").innerHTML = list.map(s => {
      const p = surahPct(s.n);
      return `<a class="sitem" href="#/surah/${s.n}"><div class="snum">${s.n}</div>
      <div class="grow"><div class="name">${esc(s.tr)}</div><div class="sub">${esc(s.en)} · ${Quran.verseCount(s.n, num())} verses · ${s.type === "Meccan" ? "Makki" : "Madani"}</div>
      ${p > 0 ? `<div class="mini-bar"><i style="width:${Math.round(p * 100)}%"></i></div>` : ""}</div>
      <div class="ar">${esc(s.ar.replace(/^سُورَةُ\s*/, ""))}</div></a>`;
    }).join("") || `<div class="empty">No surah found</div>`;
  };
  $("#sq").addEventListener("input", draw); draw();
}

/* ------------------------------------------------------------- SURAH reader */
function renderSurah(s) {
  if (!(s >= 1 && s <= 114)) { location.hash = "#/quran"; return; }
  S.lastRead = s; save();
  const S_ = Quran.surah(s);
  setTop(S_.tr, { back: "#/quran", tab: "quran", immersive: true, right: `<button class="icon-btn" data-top="play" aria-label="Play surah">${ICON.play}</button><button class="icon-btn" data-top="menu" aria-label="Options">${ICON.more}</button>` });
  const us = Quran.units(s, num());
  const keys = us.map(u => u.key);
  const words = wordsOf(keys), real = words.filter(w => !w.mark);
  const posOf = new Map(real.map((w, i) => [w.i, i]));
  const wordMap = buildTilawaWordMap(words, posOf, Quran.hasBism);
  const ranges = keysToTanzilRanges(keys, Quran.hasBism);
  const M = { phase: "idle", state: "acquiring", err: "", note: "", heard: "", readingFrom: "", cur: -1, marks: {}, flags: {}, lastFlag: null, hide: false, active: null, abort: null, prepared: null, audioCtx: null, progress: 0 };

  function buzz() {
    try { if (navigator.vibrate) navigator.vibrate([120, 60, 120]); } catch { /* ignore */ }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!M.audioCtx) M.audioCtx = new AC();
      const ctx = M.audioCtx;
      if (ctx.state === "suspended") ctx.resume();
      const t0 = ctx.currentTime;
      [0, 0.22].forEach(off => {
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = "square"; osc.frequency.value = 160;
        gain.gain.setValueAtTime(0.0001, t0 + off);
        gain.gain.exponentialRampToValueAtTime(0.18, t0 + off + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.18);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0 + off); osc.stop(t0 + off + 0.2);
      });
    } catch { /* ignore */ }
  }

  function draw() {
    let html = "", lastPage = null;
    const byKey = {};
    words.forEach(w => (byKey[w.key] = byKey[w.key] || []).push(w));
    us.forEach(u => {
      const pg = Quran.pageOf(u.s, u.a);
      if (pg !== lastPage && lastPage !== null) html += `<span class="page-mark">PAGE ${pg} · JUZ ${Quran.juzOf(u.s, u.a)}</span>`;
      lastPage = pg;
      const ws = (byKey[u.key] || []).map(w => {
        if (w.mark) return `<span class="mark">${w.t}</span>`;
        const pos = posOf.get(w.i);
        let c = "";
        if (M.marks[w.i]) c = M.marks[w.i] + (M.flags[w.i] ? " shake" : "");
        else if (M.phase === "listening" && pos < M.cur) c = "good";
        else if (M.phase === "listening" && pos === M.cur) c = "cursor";
        return `<span class="w ${c}" data-w="${w.i}">${w.t}</span>`;
      }).join(" ");
      if (u.bism) html += `<div class="bism verse" data-key="${u.key}">${ws} <span class="aya-no">${AR(u.n)}</span></div>`;
      else html += `<span class="verse" data-key="${u.key}">${ws} <span class="aya-no">${AR(u.n)}</span></span> `;
    });
    const pct = surahPct(s);
    const showBismHeader = num() !== "ahmadi" && Quran.hasBism(s);
    const status = M.phase === "loading" ? `Preparing voice checker… ${Math.round(M.progress * 100)}% (one-time ~${TILAWA_APPROX_MB} MB download)`
      : M.phase === "listening" ? (M.state === "locked" ? "Following your recitation" : M.state === "lost" ? "Position lost — keep reciting" : "Listening… recite aloud")
      : M.phase === "error" ? M.err
      : "Tap the microphone and recite. Mistakes buzz and turn red.";
    view().innerHTML = `
      <div class="surah-banner"><div class="ar">${esc(S_.ar)}</div>
        <div class="meta">${esc(S_.en)} · ${S_.type === "Meccan" ? "Makki" : "Madani"} · ${Quran.verseCount(s, num())} verses · Juz ${Quran.juzOf(s, 1)} · Page ${Quran.pageOf(s, 1)}</div>
        ${pct > 0 ? `<div style="margin-top:8px"><span class="pill ok">${Math.round(pct * 100)}% memorized</span></div>` : ""}</div>
      <div class="mic-panel card" style="margin-bottom:12px">
        <div class="mic-flag" style="font-size:14px"><b>${esc(status)}</b></div>
        ${M.phase === "listening" && M.readingFrom ? `<div class="mic-flag" style="font-size:15px">You are reading from <b>${esc(M.readingFrom)}</b></div>` : ""}
        ${M.heard ? `<div class="mic-flag">Heard: <b style="font-family:var(--quran-font);font-size:18px">${esc(M.heard)}</b></div>` : ""}
        ${M.lastFlag ? `<div class="mic-flag-big">✕ ${esc(M.lastFlag.label)}${M.lastFlag.word ? ` — <span class="flag-word">${esc(M.lastFlag.word)}</span>` : ""} <span class="muted small">(${esc(M.lastFlag.key)})</span><br><span class="small">Marked red below. Repeat it correctly to clear.</span></div>` : M.note ? `<div class="mic-flag">${esc(M.note)}</div>` : ""}
      </div>
      ${showBismHeader ? `<div class="bism">${esc(Quran.splitFirst(s).bism)}</div>` : ""}
      <div class="mushaf ${M.hide ? "hide-words" : ""}" style="padding-bottom:130px">${html}</div>
      <div class="dock mic-dock">
        <button class="mic-side ${M.hide ? "on" : ""}" data-mic="hide">${ICON.eye}<span>${M.hide ? "Show" : "Hide"}</span></button>
        <button class="mic-big ${M.phase === "listening" || M.phase === "loading" ? "listening" : ""}" data-mic="toggle" aria-label="${M.phase === "listening" ? "Stop listening" : "Start listening"}">${M.phase === "listening" || M.phase === "loading" ? ICON.stop : ICON.mic}</button>
        <button class="mic-side" data-mic="display">${ICON.text}<span>Display</span></button>
      </div>`;
    const cur = $(".w.cursor, .w.mis"); if (cur && M.phase === "listening") { const rc = cur.getBoundingClientRect(); if (rc.bottom > innerHeight - 170 || rc.top < 70) cur.scrollIntoView({ block: "center", behavior: "smooth" }); }
  }

  function onEvent(ev) {
    if (!ev) return;
    if (ev.type === "position") {
      M.state = ev.state || "acquiring";
      const obs = ev.observed && ev.observed[0];
      const ref = (obs && obs.word) || ev.expected;
      if (ref) {
        const hit = mapTilawaRef(ref, wordMap);
        if (hit && typeof hit.realPos === "number") {
          M.cur = hit.realPos;
          if (obs) M.heard = words[hit.wordIndex] ? words[hit.wordIndex].t : M.heard;
          const u = getUnit(hit.key);
          M.readingFrom = `${S_.tr}, verse ${u ? u.n : ref.ayah}`;
        }
      }
      draw();
      return;
    }
    if (ev.type !== "checker") return;
    const cls = ev.errorClass || "";
    const loc = ev.location && typeof ev.location.surah === "number" ? ev.location : null;
    const hit = loc ? mapTilawaRef(loc, wordMap) : null;
    const targetIdx = hit ? hit.wordIndex : (real[Math.max(0, M.cur)] ? real[Math.max(0, M.cur)].i : null);
    const label = cls === "wrong_word" ? "Wrong word" : cls === "omitted_word" ? "Omitted word" : cls === "added_word" ? "Added word" : cls === "skipped_passage" ? "Skipped passage" : "Flagged";
    if (ev.state === "resolved") {
      if (targetIdx != null) { delete M.flags[targetIdx]; delete M.marks[targetIdx]; }
      M.lastFlag = null; M.note = "Self-correction detected — flag cleared."; draw(); return;
    }
    if (ev.state === "uncertain") { M.note = "That word was unclear — it stays flagged. Repeat it clearly."; draw(); return; }
    if (ev.state === "confirmed" || ev.state === "suspected") {
      if (targetIdx != null) {
        M.marks[targetIdx] = cls !== "added_word" ? "mis" : (M.marks[targetIdx] || "stuck"); // strict: suspected flags red at once
        M.flags[targetIdx] = { code: cls, suspected: ev.state === "suspected" };
        const fw = words[targetIdx];
        M.lastFlag = { label: (ev.state === "suspected" ? "Possible " + label.toLowerCase() : label), word: fw ? fw.t : "", key: fw ? fw.key : "" };
        buzz();
      }
      draw();
    }
  }

  async function stopMic() {
    if (M.abort) { try { M.abort.abort(); } catch { /* ignore */ } M.abort = null; }
    if (M.prepared) { try { M.prepared.release(); } catch { /* ignore */ } M.prepared = null; }
    if (M.active) {
      const m = M.active; M.active = null;
      const finalEvents = await m.stop();
      if (Array.isArray(finalEvents)) finalEvents.forEach(onEvent);
    }
    if (M.phase === "listening" || M.phase === "loading") M.phase = "idle";
  }

  function startMic() {
    if (M.phase === "listening") { stopMic().then(draw); return; }
    M.err = ""; M.note = "";
    if (!isMicSupported()) { M.phase = "error"; M.err = "Microphone needs HTTPS in Safari or Chrome. In-app browsers cannot use it."; draw(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !M.audioCtx) M.audioCtx = new AC();
      if (M.audioCtx && M.audioCtx.state === "suspended") M.audioCtx.resume();
    } catch { /* ignore */ }
    let prepared;
    try { prepared = prepareMicInGesture(); M.prepared = prepared; }
    catch (err) { M.phase = "error"; M.err = describeMicError(err); draw(); return; }
    const ctrl = new AbortController(); M.abort = ctrl;
    M.phase = "loading"; M.progress = 0; draw();
    ensureTilawa({ signal: ctrl.signal, onProgress: p => { M.progress = p.fraction || 0; if (M.phase === "loading") draw(); } })
      .then(tilawa => {
        if (ctrl.signal.aborted) return null;
        M.prepared = null;
        return startMicSession({ tilawa, passage: ranges[0], prepared, onEvent, onLevel: () => {}, onError: err => { M.phase = "error"; M.err = describeMicError(err); draw(); } });
      })
      .then(active => {
        if (!active) return;
        M.active = active; M.abort = null; M.phase = "listening"; M.state = "acquiring"; draw();
      })
      .catch(err => {
        if (M.prepared) { try { M.prepared.release(); } catch { /* ignore */ } M.prepared = null; }
        M.abort = null;
        if (ctrl.signal.aborted) { M.phase = "idle"; draw(); return; }
        M.phase = "error"; M.err = describeMicError(err); draw();
      });
  }

  draw();
  // Preload the voice engine in the background so the mic starts instantly.
  if (!isTilawaReady()) {
    M.phase = "loading"; M.progress = 0; draw();
    ensureTilawa({ onProgress: p => { M.progress = p.fraction || 0; if (M.phase === "loading") draw(); } })
      .then(() => { if (M.phase === "loading") { M.phase = "idle"; M.note = "Voice checker ready — tap the mic and recite."; draw(); } })
      .catch(() => { if (M.phase === "loading") { M.phase = "idle"; draw(); } });
  }
  view().onclick = e => {
    const b = e.target.closest("[data-mic]");
    if (b) {
      if (b.dataset.mic === "toggle") startMic();
      else if (b.dataset.mic === "hide") { M.hide = !M.hide; draw(); }
      else if (b.dataset.mic === "display") surahMenu(s, keys);
      return;
    }
    const v = e.target.closest(".verse"); if (!v) return;
    verseSheet(v.dataset.key, keys);
  };
  $("#topRight").onclick = e => {
    const b = e.target.closest("[data-top]"); if (!b) return;
    if (b.dataset.top === "play") { if (Player.active) Player.stop(); else Player.play(keys, { title: S_.tr }); }
    else surahMenu(s, keys);
  };
  cleanup = () => { $("#topRight").onclick = null; stopMic(); };
}
function verseSheet(key, keys) {
  const u = getUnit(key), s = u.s;
  $$(".verse.selected").forEach(e => e.classList.remove("selected"));
  const el = $(`.verse[data-key="${key}"]`); el && el.classList.add("selected");
  sheet(`<h2>${esc(Quran.surah(s).tr)} · ${u.bism ? "Bismillah" : "verse " + u.n}</h2>
    <p class="muted small">Page ${Quran.pageOf(s, u.a)} · Juz ${Quran.juzOf(s, u.a)} ${isMem(key) ? " · <span style='color:var(--ok)'>memorized</span>" : ""}</p>
    <div class="mushaf" style="font-size:calc(var(--qsize)*.85);text-align:right;text-align-last:right;margin:6px 0 14px">${esc(u.text)}</div>
    <div class="choice">
      <button data-a="play"><b>${"▶"} Play from here</b><small>Recite to the end of the surah</small></button>
      <button data-a="loop"><b>↻ Repeat this verse</b><small>Loop until you stop it — good for first listening</small></button>
      <button data-a="learn"><b>Memorize from here</b><small>Make the next ${set().chunk} verses your sabaq${pending() ? " (replaces your current unfinished sabaq)" : ""}</small></button>
    </div>`, e => {
    const b = e.target.closest("[data-a]"); if (!b) return;
    const i = keys.indexOf(key);
    closeSheet();
    if (b.dataset.a === "play") Player.play(keys, { start: i, title: Quran.surah(s).tr });
    if (b.dataset.a === "loop") Player.play([key], { loop: true, title: Quran.surah(s).tr });
    if (b.dataset.a === "learn") {
      const us = Quran.units(s, num()); const ix = us.findIndex(x => x.key === key);
      const ks = chunkFrom(us.map(x => ({ ...x, key: x.key })), ix);
      if (!ks.length) { toast("These verses are already memorized"); return; }
      const l = createLesson(s, ks); location.hash = "#/learn/" + l.id;
    }
  });
}
function surahMenu(s, keys) {
  const all = Quran.units(s, "ahmadi").map(u => u.key);
  const allMem = all.every(isMem);
  sheet(`<h2>${esc(Quran.surah(s).tr)}</h2><p class="muted small">Surah ${s}</p>
    <div class="choice">
      <button data-a="test"><b>Test myself on this surah</b><small>The text is hidden — reveal word by word as you recite</small></button>
      <button data-a="${allMem ? "unmark" : "mark"}"><b>${allMem ? "Remove from memorized" : "I already know this surah"}</b><small>${allMem ? "Clears its progress" : "Adds it to your Manzil revision cycle"}</small></button>
    </div>
    <div class="field" style="margin-top:16px"><span>Text size</span><input type="range" min="22" max="48" value="${set().qsize}" id="qsz" style="width:100%"></div>`, e => {
    const b = e.target.closest("[data-a]"); if (!b) return;
    if (b.dataset.a === "test") { closeSheet(); location.hash = "#/test/practice/surah-" + s; }
    if (b.dataset.a === "mark") { all.forEach(k => { if (!S.mem[k]) S.mem[k] = { st: "known", since: today(), mis: 0 }; }); save(); closeSheet(); toast("Added to Manzil"); route(); }
    if (b.dataset.a === "unmark") { all.forEach(k => delete S.mem[k]); S.lessons.forEach(l => { if (l.s === s) l.keys = l.keys.filter(k => !all.includes(k)); }); S.lessons = S.lessons.filter(l => l.keys.length); save(); closeSheet(); route(); }
  });
  $("#qsz").addEventListener("input", e => { set().qsize = +e.target.value; applyTheme(); save(); });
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
  if (l.accepted) { toast("This sabaq is already accepted"); }
  const r = set();
  const st = renderLearn.st && renderLearn.st.id === id ? renderLearn.st : (renderLearn.st = { id, step: l.step || 0, sub: 0, count: 0, peeks: new Set(), cur: 0, marks: {}, peekN: 0 });
  const words = wordsOf(l.keys);
  // previous verses for "connect"
  const us = Quran.units(l.s, num()), first = us.findIndex(u => u.key === l.keys[0]);
  const prevKeys = us.slice(Math.max(0, first - 5), first).map(u => u.key);
  setTop("Sabaq · " + lessonLabel(l), { back: "#/today", immersive: true });

  const step = STEPS[st.step];
  const go = n => { Player.stop(); st.step = n; st.sub = 0; st.count = 0; st.cur = 0; st.marks = {}; st.peeks = new Set(); l.step = Math.max(l.step || 0, n); save(); draw(); window.scrollTo(0, 0); };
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
      body = renderVerses(l.keys, words, { block: true, sel: whole ? null : l.keys[st.sub] });
      extra = `<div class="counter-row"><div class="grow"><b>${whole ? "Whole sabaq together" : "Verse " + getUnit(l.keys[st.sub]).n}</b><div class="muted small">${st.count} of ${target}</div></div><div class="dots">${range(1, target).map(i => `<i class="${i <= st.count ? "on" : ""}"></i>`).join("")}</div></div>`;
      dock = `<button class="btn icon" data-a="play-one" aria-label="Play">${ICON.play}</button><button class="btn primary" data-a="count">${ICON.check} I recited it</button>`;
    }
    if (step.id === "fade") {
      const lvl = st.sub; // 0,1,2
      const perVerse = {};
      body = renderVerses(l.keys, words, { block: true, tap: true, cls: w => {
        const j = (perVerse[w.key] = (perVerse[w.key] ?? -1) + 1);
        const hide = lvl === 0 ? j % 3 === 1 : lvl === 1 ? j % 3 !== 0 : j > 0;
        return hide ? (st.peeks.has(w.i) ? "peek" : "hid") : "";
      } });
      extra = `<div class="counter-row"><div class="grow"><b>Round ${lvl + 1} of 3</b><div class="muted small">${["About a third", "About two thirds", "All but the first word"][lvl]} hidden · ${st.peeks.size} peeks</div></div><div class="dots">${[0, 1, 2].map(i => `<i class="${i < lvl ? "on" : ""}"></i>`).join("")}</div></div>`;
      dock = `<button class="btn primary" data-a="fade-next">${ICON.check} Recited round ${lvl + 1}</button>`;
    }
    if (step.id === "hints") {
      body = renderVerses(l.keys, words, { block: true, tap: true, cls: w => st.peeks.has(w.i) ? "peek" : "fl", text: w => st.peeks.has(w.i) ? w.t : firstLetter(w.t) });
      extra = `<div class="counter-row"><div class="grow"><b>${st.count} of 2 recitations</b><div class="muted small">Tap a word to see it in full (${st.peeks.size} peeks)</div></div></div>`;
      dock = `<button class="btn primary" data-a="hints-next">${ICON.check} I recited it</button>`;
    }
    if (step.id === "recall") {
      const done = st.cur >= realWords.length;
      const mis = Object.values(st.marks).filter(x => x === "mis").length;
      body = renderVerses(l.keys, words, { block: true, cls: w => {
        if (st.marks[w.i]) return st.marks[w.i];
        const pos = realWords.indexOf(w);
        return pos < st.cur ? "good" : pos === st.cur ? "hid cursor" : "hid";
      } });
      extra = `<div class="counter-row"><div class="grow"><b>${done ? (mis ? `${mis} mistake${mis > 1 ? "s" : ""} — repeat once more` : "Perfect recall, mā shā’ Allāh") : `Word ${st.cur + 1} of ${realWords.length}`}</b><div class="muted small">${done ? "" : "Say the next word, then reveal it. <span class='kbd'>Space</span> correct · <span class='kbd'>X</span> wrong"}</div></div>${mis ? `<span class="pill bad">${mis} wrong</span>` : ""}</div>`;
      dock = done ? `<button class="btn" data-a="recall-again">Again</button><button class="btn primary" data-a="next">Next ${ICON.arrow}</button>`
        : `<button class="btn bad" data-a="wrong">${ICON.x} Wrong</button><button class="btn ok" data-a="right">${ICON.check} Correct</button>`;
    }
    if (step.id === "connect") {
      if (!prevKeys.length) {
        body = `<div class="card"><b>This sabaq starts the surah.</b><p class="muted">There is nothing before it to connect — move on to reciting to your Ustad.</p></div>`;
        dock = `<button class="btn primary" data-a="next">Next ${ICON.arrow}</button>`;
      } else {
        const all = [...prevKeys, ...l.keys], ws = wordsOf(all);
        body = renderVerses(all, ws, { block: true, tap: true, cls: w => st.peeks.has(w.i) ? "peek" : "fl", text: w => st.peeks.has(w.i) ? w.t : firstLetter(w.t) });
        extra = `<div class="counter-row"><div class="grow"><b>${st.count} of 3</b><div class="muted small">Previous ${prevKeys.length} verses + this sabaq</div></div><div class="dots">${[1, 2, 3].map(i => `<i class="${i <= st.count ? "on" : ""}"></i>`).join("")}</div></div>`;
        dock = `<button class="btn icon" data-a="play-all" aria-label="Play">${ICON.play}</button><button class="btn primary" data-a="connect-count">${ICON.check} Recited together</button>`;
      }
    }
    if (step.id === "ustad") {
      body = `<div class="card stack"><div class="row"><div class="ustad-note" style="margin:0;flex:1"><div class="av">U</div><div>When you are ready, recite your sabaq to me from memory. You can check yourself, or hand the phone to a parent or teacher to listen and mark mistakes.</div></div></div>
        <div class="muted small">${l.keys.length} verses · ${realWords.length} words</div></div>`;
      dock = `<button class="btn primary" data-a="ustad">Recite to Ustad ${ICON.arrow}</button>`;
    }
    view().innerHTML = `
      <div class="steps">${STEPS.map((s, i) => `<button class="step ${i === st.step ? "on" : ""} ${i < (l.step || 0) && i !== st.step ? "done" : ""}" data-step="${i}"><i>${i < (l.step || 0) && i !== st.step ? "✓" : i + 1}</i>${s.t}</button>`).join("")}</div>
      <div class="step-head"><h2>${step.t}</h2><p>${step.d(r)}</p></div>
      <div class="card">${body}${extra}</div>
      <div class="dock">${dock}</div>`;
    const on = $(".step.on"); on && on.scrollIntoView({ inline: "center", block: "nearest" });
    const cur = $(".w.cursor"); if (cur) { const rc = cur.getBoundingClientRect(); if (rc.bottom > innerHeight - 110 || rc.top < 70) cur.scrollIntoView({ block: "center", behavior: "smooth" }); }
  }
  function act(a) {
    const realWords = words.filter(w => !w.mark);
    if (a === "next") return go(Math.min(STEPS.length - 1, st.step + 1));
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
    if (w && (STEPS[st.step].id === "fade" || STEPS[st.step].id === "hints" || STEPS[st.step].id === "connect")) { st.peeks.add(+w.dataset.w); draw(); }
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
    else if (arg && arg.startsWith("surah-")) { const s = +arg.slice(6); keys = Quran.units(s, num()).map(u => u.key); title = Quran.surah(s).tr; }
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
  const T = {
    mode: renderTest.mode || "self",
    cur: 0,
    marks: {},
    done: false,
    // Mic check state (Tilawa v3 lite, on-device, telemetry OFF, V5 OUT)
    micPhase: "idle", // "idle" | "loading" | "listening" | "error"
    micState: "acquiring", // "acquiring" | "locked" | "ambiguous" | "lost"
    micErr: "",
    micProgress: { stage: "", fraction: 0, fromCache: false },
    micLevel: 0,
    micNote: "",
    micAdded: 0,
    micFlags: {}, // wordIndex -> { code, source: "tilawa" }
    micLastFlag: null, // { label, word, key } shown big so the mistake is unmissable
    micHeard: "", // last word the engine heard, so following is visible
    audioCtx: null,
    rangeIdx: 0,
    activeMic: null,
    abortCtrl: null,
    preparedMic: null,
  };
  setTop(spec.title, { back: spec.back, immersive: true });

  const score = () => {
    const v = Object.values(T.marks);
    const mis = v.filter(x => x === "mis").length, stuck = v.filter(x => x === "stuck").length;
    return { mis, stuck, total: mis + stuck * 0.5 };
  };

  async function stopMic() {
    if (T.abortCtrl) {
      try { T.abortCtrl.abort(); } catch { /* ignore */ }
      T.abortCtrl = null;
    }
    if (T.preparedMic) {
      try { T.preparedMic.release(); } catch { /* ignore */ }
      T.preparedMic = null;
    }
    if (T.activeMic) {
      const m = T.activeMic;
      T.activeMic = null;
      const finalEvents = await m.stop();
      // Ending the session decides every open mistake — apply those final flags.
      if (Array.isArray(finalEvents)) finalEvents.forEach(ev => handleTilawaEvent(ev));
    }
    if (T.micPhase === "listening" || T.micPhase === "loading") {
      T.micPhase = "idle";
      T.micLevel = 0;
    }
  }

  async function finish() {
    if (T.done) return;
    await stopMic(); // final checker decisions land before scoring
    T.done = true;
    const sc = score(), pass = spec.limit == null ? true : sc.total <= spec.limit;
    const perKey = {}; spec.keys.forEach(k => (perKey[k] = 0));
    Object.entries(T.marks).forEach(([i, m]) => { perKey[words[i].key] += m === "mis" ? 1 : 0.5; });
    const lg = dayLog(); lg.n++;
    if (spec.kind === "sabaq") {
      if (pass) {
        const l = spec.lesson; l.accepted = today(); l.step = STEPS.length;
        const ks = [...l.keys];
        if (ks.some(k => k.endsWith(":1")) && Quran.hasBism(l.s)) ks.push(l.s + ":0"); // Bismillah comes with verse 1
        ks.forEach(k => { S.mem[k] = S.mem[k] || { st: "sabqi", since: today(), mis: 0 }; if (S.mem[k].st !== "known") S.mem[k].st = "sabqi"; });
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
    if (spec.limit == null) msg = sc.total ? `You made ${sc.total} mistake${sc.total === 1 ? "" : "s"}. Those verses are now in your <b>weak verses</b> list.` : "Not a single mistake, mā shā’ Allāh.";
    else if (spec.kind === "sabaq") msg = pass ? "Your sabaq is accepted, mā shā’ Allāh. It joins your Sabqi for the next " + set().sabqiCount + " lessons." : `Not yet — ${sc.total} mistake${sc.total === 1 ? "" : "s"}. Go back, strengthen the weak words, and recite to me again.`;
    else if (spec.kind === "sabqi") msg = pass ? "Sabqi accepted. Your new sabaq is unlocked." : `Your sabqi is not firm yet (${sc.total} mistakes, I accept up to ${spec.limit}). Revise the marked verses and recite again.`;
    else msg = pass ? "Manzil accepted. Tomorrow we continue from where you stopped." : `Too many mistakes in your manzil (${sc.total}). Read the marked verses from the mushaf several times, then recite again.`;
    view().innerHTML = `
      <div class="result-big"><div class="ring ${pass ? "ok" : "bad"}">${pass ? "✓" : sc.total}</div>
        <h2>${spec.limit == null ? "Practice complete" : pass ? "Accepted" : "Repeat"}</h2>
        <p class="muted small">${sc.mis} wrong · ${sc.stuck} stuck${T.micAdded ? ` · ${T.micAdded} added` : ""}${spec.limit != null ? ` · limit ${spec.limit}` : ""}</p></div>
      <div class="ustad-note"><div class="av">U</div><div>${msg}</div></div>
      ${bad.length ? `<div class="h-sec">Verses to strengthen</div><div class="card">${renderVerses(bad, words.filter(w => bad.includes(w.key)), { block: true, headers: true, cls: w => T.marks[w.i] || "" })}</div>` : ""}
      <div class="dock">
        ${!pass && spec.kind === "sabaq" ? `<button class="btn" data-a="back-learn">Back to sabaq</button>` : `<button class="btn" data-a="again">Recite again</button>`}
        <button class="btn primary" data-a="home">${spec.kind === "practice" && arg && arg.startsWith("surah-") ? "Back to surah" : "Today"}</button>
      </div>`;
    window.scrollTo(0, 0);
  }

  function buzzWrong() {
    try { if (navigator.vibrate) navigator.vibrate([120, 60, 120]); } catch { /* ignore */ }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!T.audioCtx) T.audioCtx = new AC();
      const ctx = T.audioCtx;
      if (ctx.state === "suspended") ctx.resume();
      const t0 = ctx.currentTime;
      [0, 0.22].forEach(off => {
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = "square";
        osc.frequency.value = 160;
        gain.gain.setValueAtTime(0.0001, t0 + off);
        gain.gain.exponentialRampToValueAtTime(0.18, t0 + off + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.18);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0 + off);
        osc.stop(t0 + off + 0.2);
      });
    } catch { /* ignore */ }
  }

  function handleTilawaEvent(ev) {
    if (!ev || T.done || T.mode !== "mic") return;
    if (ev.type === "position") {
      T.micState = ev.state || "acquiring";
      const obs = ev.observed && ev.observed[0];
      if (obs && obs.word) {
        const hit = mapTilawaRef(obs.word, wordMap);
        if (hit && typeof hit.realPos === "number") {
          T.cur = hit.realPos;
          T.micHeard = words[hit.wordIndex] ? words[hit.wordIndex].t : "";
        }
      }
      if (ev.expected) {
        const hit = mapTilawaRef(ev.expected, wordMap);
        if (hit && typeof hit.realPos === "number" && !obs) T.cur = hit.realPos;
      }
      draw();
      return;
    }
    if (ev.type === "checker") {
      const cls = ev.errorClass || "";
      // location is a WordRef {surah, ayah, word} directly (tilawa event schema v1)
      const loc = ev.location && typeof ev.location.surah === "number" ? ev.location
        : ev.location && (ev.location.expected || ev.location.at || ev.location.start);
      const hit = loc ? mapTilawaRef(loc, wordMap) : null;
      const targetIdx = hit ? hit.wordIndex : (real[T.cur] ? real[T.cur].i : null);

      if (ev.state === "resolved") {
        // Self-correction cleared the mistake
        if (targetIdx != null && T.micFlags[targetIdx]) {
          delete T.micFlags[targetIdx];
          if (T.marks[targetIdx]) delete T.marks[targetIdx];
          T.micLastFlag = null;
          T.micNote = "Self-correction detected — flag cleared.";
          draw();
        }
        return;
      }

      if (ev.state === "uncertain") {
        T.micNote = "That word was unclear — it stays flagged. Repeat it clearly.";
        draw();
        return;
      }
      if (ev.state === "confirmed" || ev.state === "suspected") {
        const label =
          cls === "wrong_word" ? "Wrong word"
            : cls === "omitted_word" ? "Omitted word"
              : cls === "added_word" ? "Added word"
                : cls === "skipped_passage" ? "Skipped passage"
                  : "Flagged";
        if (ev.state === "confirmed") {
          if (cls === "added_word") {
            T.micAdded++;
            if (targetIdx != null) {
              T.marks[targetIdx] = T.marks[targetIdx] || "stuck";
              T.micFlags[targetIdx] = { code: cls, source: "tilawa" };
            }
          } else if (targetIdx != null) {
            T.marks[targetIdx] = "mis";
            T.micFlags[targetIdx] = { code: cls, source: "tilawa" };
          }
          const fw = targetIdx != null ? words[targetIdx] : null;
          T.micLastFlag = { label, word: fw ? fw.t : "", key: fw ? fw.key : "" };
          T.micNote = `${label} flagged.`;
          buzzWrong();
        } else {
          // Suspected: flag immediately (amber) + beep, so a mistake is never silent.
          // Lite sometimes never confirms (ends uncertain), so waiting = no flag at all.
          if (targetIdx != null && !T.micFlags[targetIdx]) {
            T.marks[targetIdx] = "mis"; // strict
            T.micFlags[targetIdx] = { code: cls, source: "tilawa", suspected: true };
            const fw = words[targetIdx];
            T.micLastFlag = { label: "Possible " + label.toLowerCase(), word: fw ? fw.t : "", key: fw ? fw.key : "" };
            buzzWrong();
          }
          T.micNote = `Possible ${label.toLowerCase()} — repeat the word correctly to clear it.`;
        }
        draw();
      }
    }
  }

  function startMicFromGesture() {
    if (T.micPhase === "loading" || T.micPhase === "listening") return;
    T.micErr = "";
    T.micNote = "";

    if (!isMicSupported()) {
      T.micPhase = "error";
      T.micErr = "Microphone access requires HTTPS on a supported browser. Use Self check or Ustad listens instead.";
      draw();
      return;
    }

    // Unlock the buzzer sound inside the tap (required by iOS Safari).
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !T.audioCtx) T.audioCtx = new AC();
      if (T.audioCtx && T.audioCtx.state === "suspended") T.audioCtx.resume();
    } catch { /* ignore */ }
    // Call synchronously inside the user's click/tap handler (required by iOS Safari).
    let prepared = null;
    try {
      prepared = prepareMicInGesture();
      T.preparedMic = prepared;
    } catch (err) {
      T.micPhase = "error";
      T.micErr = describeMicError(err);
      draw();
      return;
    }

    const ctrl = new AbortController();
    T.abortCtrl = ctrl;
    T.micPhase = "loading";
    T.micProgress = { stage: isTilawaReady() ? "warmup" : "model", fraction: 0, fromCache: isTilawaReady() };
    draw();

    const passage = ranges[T.rangeIdx] || ranges[0];
    ensureTilawa({
      signal: ctrl.signal,
      onProgress: p => {
        if (T.done || T.mode !== "mic") return;
        T.micProgress = p;
        const bar = $(".mic-progress > i");
        const lbl = $("#micProgLabel");
        if (bar) bar.style.width = Math.round((p.fraction || 0) * 100) + "%";
        if (lbl) {
          const pct = Math.round((p.fraction || 0) * 100);
          lbl.textContent = `${formatProgressStage(p.stage)}${p.fromCache ? " (cached)" : ""} · ${pct}%`;
        }
      },
    })
      .then(tilawa => {
        if (T.done || T.mode !== "mic" || ctrl.signal.aborted) {
          try { prepared.release(); } catch { /* ignore */ }
          T.preparedMic = null;
          return null;
        }
        T.preparedMic = null;
        return startMicSession({
          tilawa,
          passage,
          prepared,
          onEvent: handleTilawaEvent,
          onLevel: db => {
            // Map roughly -60..0 dBFS to 0..100%
            const pct = Math.max(0, Math.min(100, Math.round(((db + 60) / 60) * 100)));
            T.micLevel = pct;
            const fill = $(".mic-meter > i");
            if (fill) fill.style.width = pct + "%";
          },
          onError: err => {
            if (T.done) return;
            T.micPhase = "error";
            T.micErr = describeMicError(err);
            draw();
          },
        });
      })
      .then(active => {
        if (!active) return;
        if (T.done || T.mode !== "mic") {
          active.stop();
          return;
        }
        T.activeMic = active;
        T.abortCtrl = null;
        T.micPhase = "listening";
        T.micState = "acquiring";
        draw();
      })
      .catch(err => {
        if (T.preparedMic) {
          try { T.preparedMic.release(); } catch { /* ignore */ }
          T.preparedMic = null;
        }
        T.abortCtrl = null;
        if (T.done || T.mode !== "mic") return;
        T.micPhase = "error";
        T.micErr = describeMicError(err);
        draw();
      });
  }

  function stateLabel(st) {
    if (st === "locked") return "Following recitation";
    if (st === "ambiguous") return "Ambiguous — pause & repeat clearly";
    if (st === "lost") return "Position lost — continue reciting";
    return "Listening…";
  }

  function rangeLabel(r) {
    const s = Quran.surah(r.surah);
    const shift = num() === "ahmadi" && Quran.hasBism(r.surah);
    const a = r.fromAyah === 1 && shift ? 1 : shift ? r.fromAyah + 1 : r.fromAyah;
    const b = shift ? r.toAyah + 1 : r.toAyah;
    return `${s.n}. ${s.tr} (${a}–${b})`;
  }

  function micPanelHtml() {
    const multi = ranges.length > 1;
    const rangePicker = multi
      ? `<div class="mic-select"><label class="muted small" for="micRange">Passage:</label><select class="input" id="micRange">${ranges.map((r, i) => `<option value="${i}" ${i === T.rangeIdx ? "selected" : ""}>${esc(rangeLabel(r))}</option>`).join("")}</select></div>`
      : "";

    if (T.micPhase === "loading") {
      const pct = Math.round((T.micProgress.fraction || 0) * 100);
      return `<div class="mic-panel card">
        <div class="mic-row">
          <span class="mic-status acquiring"><i class="dot"></i><span id="micProgLabel">${esc(formatProgressStage(T.micProgress.stage))} · ${pct}%</span></span>
          <button class="btn" data-a="mic-cancel">Cancel</button>
        </div>
        <div class="mic-progress"><i style="width:${pct}%"></i></div>
        <p class="muted small" style="margin:0">One-time download (~${TILAWA_APPROX_MB} MB total, cached on this device). Audio never leaves your browser.</p>
      </div>`;
    }

    if (T.micPhase === "listening") {
      return `<div class="mic-panel card">
        <div class="mic-row">
          <span class="mic-status ${esc(T.micState)}"><i class="dot"></i>${esc(stateLabel(T.micState))}</span>
          <div class="mic-meter" aria-label="Microphone level"><i style="width:${T.micLevel}%"></i></div>
        </div>
        ${T.micLastFlag ? `<div class="mic-flag-big">✕ ${esc(T.micLastFlag.label)}${T.micLastFlag.word ? ` — <span class="flag-word">${esc(T.micLastFlag.word)}</span>` : ""}${T.micLastFlag.key ? ` <span class="muted small">(${esc(T.micLastFlag.key)})</span>` : ""}<br><span class="small">The word is marked red below. Repeat it correctly to clear the flag.</span></div>` : T.micNote ? `<div class="mic-flag">${esc(T.micNote)}</div>` : ""}
        ${T.micHeard ? `<div class="mic-flag">Heard: <b style="font-family:var(--quran-font);font-size:18px">${esc(T.micHeard)}</b></div>` : `<div class="mic-flag">Recite aloud — the word it hears will show here. If nothing shows, it is not hearing you.</div>`}
        ${T.micAdded ? `<div class="mic-flag">Added words detected: <b>${T.micAdded}</b></div>` : ""}
        <div class="mic-note">Hafs recitation only. Fast <i>hadr</i> and children’s voices are not supported; self-corrections clear provisional flags automatically.</div>
      </div>`;
    }

    if (T.micPhase === "error") {
      return `<div class="mic-panel">
        <div class="mic-err">${esc(T.micErr)}</div>
        ${rangePicker}
        <div class="mic-row">
          <button class="btn primary" data-a="mic-start">${ICON.mic} Retry Mic check</button>
          <button class="btn" data-mode="self">Switch to Self check</button>
        </div>
      </div>`;
    }

    // Idle
    const cachedHint = isTilawaReady()
      ? "Voice engine is ready in memory."
      : `First use downloads ~${TILAWA_APPROX_MB} MB once (${esc(TILAWA_MODEL_ID)} + alignment data) and caches it offline on this device.`;
    return `<div class="mic-panel">
      ${rangePicker}
      <div class="mic-note"><b>On-device Mic check (beta):</b> ${cachedHint} Hafs only; fast <i>hadr</i> and children’s voices are not supported. Audio never leaves your device (telemetry off).${multi ? " Select one surah range above to check at a time." : ""}</div>
    </div>`;
  }

  function draw() {
    const sc = score();
    const self = T.mode === "self";
    const ustad = T.mode === "ustad";
    const mic = T.mode === "mic";
    const body = renderVerses(spec.keys, words, { block: true, headers: true, tap: ustad, cls: w => {
      if (T.marks[w.i]) return T.marks[w.i] + (mic && T.micFlags[w.i] ? " shake" : "");
      if (ustad) return "";
      const pos = posOf.get(w.i);
      if (mic) {
        if (T.micPhase !== "listening") return "";
        return pos < T.cur ? "good" : pos === T.cur ? "cursor" : "";
      }
      return pos < T.cur ? "good" : pos === T.cur ? "hid cursor" : "hid";
    } });
    view().innerHTML = `
      <div class="row between" style="margin:6px 0 12px;flex-wrap:wrap;gap:8px">
        <div class="seg">
          <button class="${self ? "on" : ""}" data-mode="self">Self check</button>
          <button class="${ustad ? "on" : ""}" data-mode="ustad">Ustad listens</button>
          <button class="${mic ? "on" : ""}" data-mode="mic">Mic check</button>
        </div>
        <div class="scorebar"><span class="pill bad">${sc.mis} wrong</span><span class="pill warn">${sc.stuck} stuck</span></div>
      </div>
      ${self
        ? `<p class="muted small" style="margin:0 2px 10px">Recite each word, then reveal it. <span class="kbd">Space</span> correct · <span class="kbd">S</span> stuck · <span class="kbd">X</span> wrong</p>`
        : ustad
          ? `<p class="muted small" style="margin:0 2px 10px">For a parent or teacher: the text is visible to you. Tap a word once for <b style="color:var(--bad)">wrong</b>, twice for <b style="color:var(--warn)">stuck</b> (atkan), three times to clear.</p>`
          : micPanelHtml()}
      <div class="card">${body}</div>
      <div class="dock">${self
        ? `<button class="btn bad" data-a="wrong">${ICON.x} Wrong</button><button class="btn" data-a="stuck">${ICON.q} Stuck</button><button class="btn ok" data-a="right">${ICON.check} Correct</button>`
        : mic
          ? T.micPhase === "listening"
            ? `<button class="btn" data-a="mic-stop">${ICON.stop} Pause mic</button><button class="btn primary" data-a="finish">Finish recitation</button>`
            : T.micPhase === "loading"
              ? `<button class="btn" data-a="mic-cancel">Cancel download</button><button class="btn" data-a="finish">Finish</button>`
              : `<button class="btn primary" data-a="mic-start">${ICON.mic} Start listening</button><button class="btn" data-a="finish">Finish</button>`
          : `<button class="btn primary" data-a="finish">Finish recitation</button>`}</div>`;
    const cur = $(".w.cursor"); if (cur) { const rc = cur.getBoundingClientRect(); if (rc.bottom > innerHeight - 110 || rc.top < 70) cur.scrollIntoView({ block: "center", behavior: "smooth" }); }
  }

  function act(a) {
    if (a === "right" || a === "wrong" || a === "stuck") {
      if (a !== "right") T.marks[real[T.cur].i] = a === "wrong" ? "mis" : "stuck";
      T.cur++;
      if (T.cur >= real.length) return finish();
      return draw();
    }
    if (a === "mic-start") return startMicFromGesture();
    if (a === "mic-stop" || a === "mic-cancel") { stopMic().then(() => draw()); return; }
    if (a === "finish") return finish();
    if (a === "again") { stopMic(); renderTest(kind, arg); return; }
    if (a === "back-learn") { stopMic(); location.hash = spec.back; return; }
    if (a === "home") { stopMic(); location.hash = spec.kind === "practice" && arg && arg.startsWith("surah-") ? spec.back : "#/today"; }
  }

  view().onchange = e => {
    if (e.target.id === "micRange") {
      T.rangeIdx = +e.target.value || 0;
    }
  };
  view().onclick = e => {
    const m = e.target.closest("[data-mode]");
    if (m && !T.done) {
      stopMic();
      T.mode = renderTest.mode = m.dataset.mode;
      T.cur = 0;
      T.marks = {};
      T.micFlags = {};
      T.micAdded = 0;
      T.micNote = "";
      T.micErr = "";
      return draw();
    }
    const b = e.target.closest("[data-a]"); if (b) return act(b.dataset.a);
    const w = e.target.closest(".w");
    if (w && T.mode === "ustad" && !T.done) {
      const i = +w.dataset.w, c = T.marks[i];
      if (!c) T.marks[i] = "mis"; else if (c === "mis") T.marks[i] = "stuck"; else delete T.marks[i];
      draw();
    }
  };
  const key = e => {
    if (T.done || T.mode !== "self") return;
    if (e.key === " " || e.key === "Enter" || e.key === "ArrowLeft") { e.preventDefault(); act("right"); }
    else if (e.key.toLowerCase() === "x") act("wrong");
    else if (e.key.toLowerCase() === "s") act("stuck");
  };
  addEventListener("keydown", key);
  cleanup = () => { removeEventListener("keydown", key); stopMic(); };
  draw();
}

/* ------------------------------------------------------------- PROGRESS */
function renderProgress() {
  setTop("Progress", { tab: "progress" });
  const mv = memorizedVerseCount(), pct = (mv / 6236 * 100);
  const juzTot = Array(31).fill(0), juzMem = Array(31).fill(0);
  Quran.surahs.forEach(s => s.ayahs.forEach((_, i) => { const j = Quran.juzOf(s.n, i + 1); juzTot[j]++; if (isMem(s.n + ":" + (i + 1))) juzMem[j]++; }));
  const acc = accepted().length;
  const days = 7 * 16, start = 6 - new Date().getDay();
  let heat = "";
  for (let i = days - 1 + start; i >= start; i--) {
    const d = daysAgo(i - start), n = (S.log[d] && S.log[d].n) || 0;
    heat += `<i class="${n >= 4 ? "l3" : n >= 2 ? "l2" : n >= 1 ? "l1" : ""}" title="${d}: ${n}"></i>`;
  }
  const wk = weakKeys();
  view().innerHTML = `
    <div class="stat-grid" style="margin-top:6px">
      <div class="stat"><b>${mv}</b><span>verses memorized</span></div>
      <div class="stat"><b>${pct < 1 && pct > 0 ? pct.toFixed(2) : pct.toFixed(1)}%</b><span>of the Holy Quran</span></div>
      <div class="stat"><b>${acc}</b><span>sabaqs accepted</span></div>
      <div class="stat"><b>${streak()}</b><span>day streak</span></div>
    </div>
    <div class="h-sec">By Juz</div>
    <div class="card"><div class="juz-grid">${range(1, 30).map(j => `<div class="juz" title="Juz ${j}: ${juzMem[j]}/${juzTot[j]}"><i style="height:${juzMem[j] / juzTot[j] * 100}%"></i><span>${j}</span></div>`).join("")}</div></div>
    <div class="h-sec">By Surah</div>
    <div class="card"><div class="surah-grid">${Quran.surahs.map(s => { const p = surahPct(s.n); return `<a class="sg ${p >= 1 ? "p3" : p >= .5 ? "p2" : p > 0 ? "p1" : ""}" href="#/surah/${s.n}" title="${esc(s.tr)} ${Math.round(p * 100)}%">${s.n}</a>`; }).join("")}</div>
      <div class="legend"><span><i style="background:var(--bg-2)"></i>Not started</span><span><i style="background:color-mix(in srgb, var(--ok) 22%, var(--bg-2))"></i>Started</span><span><i style="background:color-mix(in srgb, var(--ok) 50%, var(--bg-2))"></i>Half</span><span><i style="background:var(--ok)"></i>Complete</span></div></div>
    <div class="h-sec">Activity · last 16 weeks</div>
    <div class="card"><div class="heat">${heat}</div></div>
    <div class="h-sec">Weak verses</div>
    ${wk.length ? `<div class="card"><p class="muted small" style="margin-top:0">Verses where you made mistakes. Each clean recitation lowers the count.</p>
      <div class="chips">${wk.map(k => { const u = getUnit(k); return `<a class="pill bad" href="#/surah/${u.s}" style="text-decoration:none">${esc(Quran.surah(u.s).tr)} ${u.s}:${u.n}</a>`; }).join("")}</div>
      <a class="btn primary block" style="margin-top:14px" href="#/test/practice/weak">Practise weak verses</a></div>`
      : `<div class="card empty">No weak verses — keep reciting with care.</div>`}
    <div class="h-sec">Lesson history</div>
    ${acc ? `<div class="list">${accepted().slice().reverse().slice(0, 30).map(l => `<div class="li"><div class="grow">${esc(lessonLabel(l))}<small>Accepted ${l.accepted}</small></div><span class="pill ${sabqiLessons().includes(l) ? "gold" : "brand"}">${sabqiLessons().includes(l) ? "Sabqi" : "Manzil"}</span></div>`).join("")}</div>` : `<div class="card empty">Your accepted sabaqs will be listed here.</div>`}
  `;
}

/* ------------------------------------------------------------- MORE */
function renderMore() {
  setTop("More", { tab: "more" });
  view().innerHTML = `
    <div class="h-sec">Library</div>
    <div class="lib">${COLLECTIONS.map(c => `<a class="lib-item ${c.status === "soon" ? "soon" : ""}" href="${c.status === "ready" ? "#/quran" : "#/library"}">
      ${c.status === "soon" ? `<span class="pill">Coming soon</span>` : `<span class="pill ok">Ready</span>`}
      <div class="${c.script === "ur" ? "ur" : "ar"}" style="text-align:right;margin-top:20px">${esc(c.display)}</div>
      <b>${esc(c.title)}</b><div class="sub">${esc(c.sub)}</div></a>`).join("")}</div>
    <div class="h-sec">App</div>
    <div class="list">
      <a class="li" href="#/settings"><div class="grow">Settings<small>Lesson size, numbering, reciter, Ustad rules</small></div>${ICON.arrow}</a>
      <button class="li" data-a="method"><div class="grow">The Sabaq · Sabqi · Manzil method<small>How your daily lessons work</small></div>${ICON.arrow}</button>
      <a class="li" href="#/about"><div class="grow">Text source & verification<small><span class="verified">${ICON.shield} Verified Tanzil Uthmani text</span></small></div>${ICON.arrow}</a>
      <button class="li" data-a="export"><div class="grow">Back up progress<small>Download a file you can restore later</small></div></button>
      <label class="li" style="cursor:pointer"><div class="grow">Restore from backup<small>Load a previously saved file</small></div><input type="file" accept="application/json" id="importFile" hidden></label>
    </div>`;
  view().onclick = e => {
    const b = e.target.closest("[data-a]"); if (!b) return;
    if (b.dataset.a === "export") exportData();
    if (b.dataset.a === "method") methodSheet();
  };
  $("#importFile").addEventListener("change", importData);
}
function methodSheet() {
  sheet(`<h2>How your Ustad teaches</h2>
  <p class="muted small">The traditional method used in hifz schools across the Muslim world, made into daily lessons.</p>
  <div class="stack">
    <div><b>1 · Sabaq — the new lesson</b><p class="muted small" style="margin:4px 0 0">A small portion (${set().chunk} verses by default). You listen, repeat, fade the words away, recall them, and connect them to the verses before. Then you recite it to your Ustad. In strict mode it must be word-perfect to be accepted, and you get one new sabaq a day.</p></div>
    <div><b>2 · Sabqi — the last ${set().sabqiCount} lessons</b><p class="muted small" style="margin:4px 0 0">Every day you recite your last ${set().sabqiCount} accepted sabaqs together. In strict mode, today's new sabaq stays locked until your Sabqi is accepted — a new lesson is built on a firm foundation.</p></div>
    <div><b>3 · Manzil — everything older</b><p class="muted small" style="margin:4px 0 0">Once a lesson leaves Sabqi it joins your Manzil, which cycles through everything you have memorized, about ${set().manzilPages} pages a day, so nothing is forgotten.</p></div>
    <div><b>Mistakes</b><p class="muted small" style="margin:4px 0 0">A <b>wrong</b> word (ghalṭī) counts as one mistake. Getting <b>stuck</b> (aṭkan) counts as half. Verses with mistakes go into your weak-verse list until you recite them cleanly.</p></div>
  </div>
  <button class="btn primary block" style="margin-top:16px" data-a="close">Got it</button>`, e => { if (e.target.closest("[data-a]")) closeSheet(); });
}
function exportData() {
  const blob = new Blob([JSON.stringify({ app: "hifz", version: 1, exported: new Date().toISOString(), state: S }, null, 1)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `hifz-backup-${today()}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function importData(e) {
  const f = e.target.files[0]; if (!f) return;
  f.text().then(t => {
    const j = JSON.parse(t);
    if (!j || j.app !== "hifz" || !j.state) throw new Error();
    if (!confirm("Replace your current progress with this backup?")) return;
    S = { ...DEFAULTS, ...j.state, settings: { ...DEFAULTS.settings, ...j.state.settings } }; save(); applyTheme(); toast("Progress restored"); location.hash = "#/today";
  }).catch(() => toast("That file is not a Hifz backup"));
}
function renderLibrary() {
  setTop("Library", { back: "#/more" });
  view().innerHTML = `<div class="card stack"><h2>More books are coming</h2>
    <p class="muted">The app is built so that new collections plug into the same Sabaq · Sabqi · Manzil engine. Planned:</p>
    <div class="list">${COLLECTIONS.filter(c => c.status === "soon").map(c => `<div class="li"><div class="grow">${esc(c.title)}<small>${esc(c.sub)}</small></div><span class="${c.script === "ur" ? "ur" : ""}" style="font-family:${c.script === "ur" ? "'Noto Nastaliq Urdu'" : "var(--quran-font)"};font-size:18px;direction:rtl">${esc(c.display)}</span></div>`).join("")}</div>
    <p class="muted small">Each will be added only from a verified source text, with the same integrity check the Quran uses.</p></div>`;
}
function renderAbout() {
  setTop("Text & verification", { back: "#/more" });
  const d = Quran.data;
  view().innerHTML = `
    <div class="card stack">
      <span class="verified">${ICON.shield} Integrity check passed on this device</span>
      <p>The Quran text is the <b>Tanzil Uthmani text (version 1.1)</b>, a carefully produced and continuously monitored text used by many Quran apps.</p>
      <p class="muted small">How it was checked when this app was built:</p>
      <ul class="muted small" style="margin:0;padding-left:18px">
        <li>All 114 surahs and 6,236 verses present, with the correct verse count in every surah.</li>
        <li>Every verse compared letter by letter with the separately typeset text from quran.com. All 6,236 verses matched in their letters (rasm). The two texts differ only in how some vowel and pause marks are written.</li>
        <li>A SHA-256 fingerprint of the complete text is built into the app. Every time it opens, the app recomputes that fingerprint and refuses to show the text if a single character differs.</li>
      </ul>
      <div class="muted small" style="word-break:break-all">Fingerprint: <code>${QURAN_SHA256}</code></div>
      <p class="muted small">Verse numbering: ${num() === "ahmadi" ? "Bismillah is counted as verse 1 of each surah (except Surah 9), as in the Holy Quran editions published by the Ahmadiyya Muslim Community." : "Standard (Bismillah not counted as a verse)."} You can change this in Settings. Only the numbering changes, never the text.</p>
      <p class="muted small">Audio recitations are streamed from everyayah.com.</p>
    </div>
    <div class="h-sec">On-device Mic check (Tilawa)</div>
    <div class="card stack">
      <p class="small">Optional real-time recitation checking uses <b>@tilawa/core v2.5.1</b> (MIT License) with the <code>${TILAWA_MODEL_ID}</code> model (~24.9 MB) and <code>ref-v3.json</code> (~8.5 MB), cached locally in your browser. Telemetry is turned off (<code>telemetry: false</code>) and audio never leaves your device.</p>
      <p class="muted small">Hafs <i>rewaya</i> only. Fast <i>hadr</i> and children’s voices are not supported. The v5 pronunciation/Tajweed verifier is not included in v1. Full credits and dataset attributions are in <code>THIRD_PARTY_NOTICES.md</code>.</p>
    </div>
    <div class="h-sec">Tanzil licence</div>
    <div class="card"><pre style="white-space:pre-wrap;font-size:11.5px;margin:0;color:var(--ink-2)">${esc(d.license)}</pre>
    <p class="small"><a href="https://tanzil.net" target="_blank" rel="noopener">tanzil.net</a></p></div>`;
}

/* ------------------------------------------------------------- SETTINGS */
function settingsForm(onboarding) {
  const r = set();
  const opt = (name, val, label, sub) => `<button data-set="${name}" data-val="${val}" class="${String(r[name]) === String(val) ? "on" : ""}"><b>${label}</b>${sub ? `<small>${sub}</small>` : ""}</button>`;
  return `
    <div class="field"><span>Verses per sabaq</span><div class="choice cols">${[3, 5, 7, 10].map(n => opt("chunk", n, n, n === 3 ? "gentle" : n === 5 ? "classic" : "")).join("")}</div></div>
    <div class="field"><span>Verse numbering</span><div class="choice">
      ${opt("numbering", "ahmadi", "Bismillah is verse 1", "As in the Holy Quran published by the Ahmadiyya Muslim Community")}
      ${opt("numbering", "standard", "Standard numbering", "Bismillah shown as a heading, not counted")}</div></div>
    <div class="field"><span>Where to begin</span><div class="choice">
      ${opt("order", "juzamma", "Juz ʿAmma first", "Al-Fātiḥa, then An-Nās upwards, Juz 29, then Al-Baqarah onwards")}
      ${opt("order", "forward", "From the beginning", "Al-Fātiḥa → Al-Baqarah → … → An-Nās")}
      ${opt("order", "custom", "Choose a surah", "Start anywhere, then continue in order")}</div>
      ${r.order === "custom" ? `<select class="input" id="startSurah" style="margin-top:8px">${Quran.surahs.map(s => `<option value="${s.n}" ${+r.startSurah === s.n ? "selected" : ""}>${s.n}. ${esc(s.tr)}</option>`).join("")}</select>` : ""}</div>
    <div class="field"><span>Reciter</span><select class="input" id="reciter">${RECITERS.map(x => `<option value="${x.id}" ${r.reciter === x.id ? "selected" : ""}>${esc(x.name)} — ${esc(x.note)}</option>`).join("")}</select></div>
    <div class="field"><span>Ustad mode</span><div class="choice">
      ${opt("strict", true, "Strict (recommended)", "Word-perfect sabaq · one new sabaq a day · Sabqi first")}
      ${opt("strict", false, "Gentle", "1 mistake allowed · learn as many lessons as you like")}</div></div>
    ${onboarding ? "" : `
    <div class="field"><span>Daily Manzil</span><div class="choice cols">${[2, 5, 10, 20].map(n => opt("manzilPages", n, n + " pages", n === 20 ? "1 juz" : n === 10 ? "½ juz" : n === 5 ? "¼ juz" : "")).join("")}</div></div>
    <div class="field"><span>Sabqi length</span><div class="choice cols">${[5, 7, 10].map(n => opt("sabqiCount", n, n + " lessons", n === 7 ? "traditional" : "")).join("")}</div></div>
    <div class="field"><span>Listening repeats per verse</span><div class="choice cols">${[1, 3, 5, 7].map(n => opt("listenReps", n, n + "×")).join("")}</div></div>
    <div class="field"><span>Reading repeats per verse</span><div class="choice cols">${[3, 5, 10, 20].map(n => opt("readReps", n, n + "×")).join("")}</div></div>
    <div class="field"><span>Audio speed</span><div class="choice cols">${[0.75, 1, 1.25].map(n => opt("speed", n, n + "×")).join("")}</div></div>
    <div class="field"><span>Quran font</span><div class="choice cols">${opt("font", "Amiri Quran", "Amiri Quran")}${opt("font", "Scheherazade New", "Scheherazade")}</div></div>
    <div class="field"><span>Text size</span><input type="range" min="22" max="48" value="${r.qsize}" id="qsz" style="width:100%">
      <div class="mushaf" style="text-align:center;text-align-last:center">${esc(Quran.surah(1).ayahs[1])}</div></div>
    <div class="field"><span>Appearance</span><div class="choice cols">${opt("theme", "auto", "Auto")}${opt("theme", "light", "Light")}${opt("theme", "dark", "Dark")}</div></div>`}`;
}
function bindSettings(root, redraw) {
  root.addEventListener("click", e => {
    const b = e.target.closest("[data-set]"); if (!b) return;
    let v = b.dataset.val; if (v === "true") v = true; else if (v === "false") v = false; else if (!isNaN(+v)) v = +v;
    set()[b.dataset.set] = v; save(); applyTheme(); redraw();
  });
  root.addEventListener("change", e => {
    if (e.target.id === "reciter") { set().reciter = e.target.value; save(); }
    if (e.target.id === "startSurah") { set().startSurah = +e.target.value; save(); }
  });
  root.addEventListener("input", e => { if (e.target.id === "qsz") { set().qsize = +e.target.value; applyTheme(); save(); } });
}
function renderSettings() {
  setTop("Settings", { back: "#/today" });
  const draw = () => {
    view().innerHTML = `<div class="card">${settingsForm(false)}</div>
      <div class="h-sec">Data</div>
      <div class="list"><button class="li" data-reset style="color:var(--bad)"><div class="grow">Reset all progress<small>Cannot be undone — back up first</small></div></button></div>`;
  };
  draw();
  bindSettings(view(), draw);
  view().onclick = e => {
    if (e.target.closest("[data-reset]") && confirm("Delete all memorization progress on this device? This cannot be undone.")) {
      const st = S.settings; S = JSON.parse(JSON.stringify(DEFAULTS)); S.settings = st; S.onboarded = true; save(); toast("Progress cleared"); location.hash = "#/today";
    }
  };
}
function onboarding() {
  const draw = () => {
    sheet(`<div style="text-align:center;margin-bottom:8px">
      <div style="font-family:var(--quran-font);font-size:30px;color:var(--brand);direction:rtl;line-height:2">${esc(Quran.bismText())}</div>
      <h2>Welcome to Hifz</h2>
      <p class="muted small">Memorize the Holy Quran the way it has always been taught: a new <b>Sabaq</b> each day, the last 7 lessons as <b>Sabqi</b>, and everything older as <b>Manzil</b>.</p>
      <span class="verified">${ICON.shield} Verified Tanzil text · checked on every launch</span></div>
      ${settingsForm(true)}
      <button class="btn primary block" style="margin-top:18px" data-go>Begin, bismillah</button>
      <p class="muted small" style="text-align:center">You can change all of this later in Settings.</p>`, () => {});
    const sh = $("#sheet");
    sh.querySelector("[data-go]").onclick = () => { S.onboarded = true; save(); closeSheet(); route(); };
  };
  draw();
  const sh = $("#sheet");
  bindSettings(sh, () => { const y = sh.scrollTop; draw(); sh.scrollTop = y; });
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
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
}
