/* Adapter wrapping @tilawa/core/web for real-time on-device Hifz & free recitation checking.
   - Tier: "auto" (default), "lite" (~35 MB total: ~23.7 MiB model + ~8.1 MiB ref-v3.json + ~2.2 MiB V5 verifier),
     or "full" (~79 MB total: ~65 MiB model + ~8.1 MiB ref-v3.json + ~2.2 MiB V5 verifier).
   - V5 pronunciation/Tajweed word verifier loads automatically when `wordVerifier` is omitted.
   - Telemetry: strictly OFF (telemetry: false).
   - Audio never leaves the device; no backend, no API keys, $0 spend. */

import { createTilawa, prepareMicrophone } from "@tilawa/core/web";

export const TILAWA_MODEL_ID = "tilawa-v3-lite-c16-l256-int8@1";
export const TILAWA_APPROX_MB = 35; // lite model + ref-v3.json + V5 verifier
export const DEFAULT_MIN_CONFIDENCE = 0.6;
export const STRICT_MIN_CONFIDENCE = 0.45;

const VALID_TIERS = new Set(["full", "lite", "auto"]);

function normalizeTier(tier) {
  return VALID_TIERS.has(tier) ? tier : "auto";
}

/**
 * Estimated total download size (MB) for the given tier, including ref-v3.json and V5 verifier.
 */
export function getApproxMB(tier = "auto") {
  const t = normalizeTier(tier);
  if (t === "full") return 79;
  if (t === "lite") return 35;
  if (typeof navigator !== "undefined") {
    const ua = navigator.userAgent || "";
    const lowMem = typeof navigator.deviceMemory === "number" && navigator.deviceMemory < 4;
    const isAppleTouchMac = /Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1;
    const isMobile = /iPhone|iPad|iPod|Android/i.test(ua) || isAppleTouchMac || !!navigator.userAgentData?.mobile;
    if (lowMem || isMobile) return 35;
  }
  return 79;
}

let cachedInstance = null;
let cachedInfo = null;
let cachedTier = null;
let requestedTier = null;
let inflightPromise = null;
let lastProgress = null;
let sharedController = null;
let loadGen = 0;
const progressListeners = new Set();

function makeAbortError(signal) {
  if (signal && signal.reason instanceof Error) return signal.reason;
  if (typeof DOMException === "function") return new DOMException("The operation was aborted", "AbortError");
  return Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
}

function broadcastProgress(p) {
  lastProgress = p;
  for (const fn of progressListeners) {
    try { fn(p); } catch { /* ignore listener errors */ }
  }
}

export function isMicSupported() {
  return !!(
    typeof window !== "undefined" &&
    window.isSecureContext &&
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === "function" &&
    typeof AudioContext !== "undefined"
  );
}

export function isTilawaReady() {
  return !!cachedInstance;
}

export function isTilawaLoading() {
  return !!inflightPromise;
}

export function getTilawaInfo() {
  return cachedInfo;
}

export function getTilawaTier() {
  return cachedTier || requestedTier || "auto";
}

export function getTilawaLastProgress() {
  return lastProgress;
}

/**
 * Call synchronously inside a click/tap handler (required by iOS Safari).
 * Returns a PreparedMicrophone handle that can be passed to startMicSession().
 */
export function prepareMicInGesture() {
  if (!isMicSupported()) {
    throw new Error("Microphone access requires HTTPS on a supported browser.");
  }
  return prepareMicrophone();
}

/**
 * Explicitly cancels the shared in-flight model download (if any).
 */
export function cancelTilawaLoad() {
  if (sharedController) {
    try { sharedController.abort(); } catch { /* ignore */ }
  }
}

/**
 * Aborts any in-flight load, safely disposes the cached engine, and clears all cached state.
 */
export async function resetTilawa() {
  loadGen += 1;
  const oldController = sharedController;
  const oldInstance = cachedInstance;

  cachedInstance = null;
  cachedInfo = null;
  cachedTier = null;
  requestedTier = null;
  inflightPromise = null;
  sharedController = null;
  lastProgress = null;
  progressListeners.clear();

  if (oldController) {
    try { oldController.abort(); } catch { /* ignore */ }
  }
  if (oldInstance && typeof oldInstance.dispose === "function") {
    try {
      await oldInstance.dispose();
    } catch {
      /* ignore dispose errors */
    }
  }
}

/**
 * Lazily initializes and caches the Tilawa engine + V5 word verifier in memory.
 * Note: `@tilawa/core/web` only loads the V5 verifier when `wordVerifier` is `undefined`.
 * Concurrent callers for the same tier share one download and receive live progress updates.
 * Requesting a different tier resets the cached engine or aborts the superseded download.
 * Aborting a single caller's `signal` only unsubscribes that caller without killing the shared preload.
 */
export function ensureTilawa({ tier = "auto", onProgress, signal } = {}) {
  const targetTier = normalizeTier(tier);

  if (cachedInstance && cachedTier === targetTier) {
    if (typeof onProgress === "function") {
      try { onProgress({ stage: "warmup", loaded: 1, total: 1, fraction: 1, fromCache: true }); } catch { /* ignore */ }
    }
    return Promise.resolve(cachedInstance);
  }

  if (signal && signal.aborted) {
    return Promise.reject(makeAbortError(signal));
  }

  if (cachedInstance && cachedTier !== targetTier) {
    return resetTilawa().then(() => ensureTilawa({ tier: targetTier, onProgress, signal }));
  }

  if (inflightPromise && requestedTier !== targetTier) {
    const oldController = sharedController;
    loadGen += 1;
    inflightPromise = null;
    sharedController = null;
    requestedTier = null;
    lastProgress = null;
    progressListeners.clear();
    if (oldController) {
      try { oldController.abort(); } catch { /* ignore */ }
    }
  }

  if (!inflightPromise) {
    const gen = ++loadGen;
    const controller = new AbortController();
    sharedController = controller;
    requestedTier = targetTier;
    lastProgress = { stage: "model", loaded: 0, total: 1, fraction: 0, fromCache: false };

    const handleProgress = (p) => {
      if (gen !== loadGen) return;
      broadcastProgress(p);
    };

    inflightPromise = createTilawa({
      tier: targetTier,
      // Omit `providers` so @tilawa/core/web uses its default ["wasm"] (WebGPU JSEP Slice bug #39).
      telemetry: false,
      // Intentionally omit `wordVerifier` so @tilawa/core/web loads the V5 verifier automatically.
      // Per-session pronunciation checking is toggled via `pronunciation` in startMicSession().
      onProgress: handleProgress,
      signal: controller.signal,
    })
      .then(async (instance) => {
        if (gen !== loadGen) {
          if (instance && typeof instance.dispose === "function") {
            try { await instance.dispose(); } catch { /* ignore */ }
          }
          throw makeAbortError(controller.signal);
        }
        cachedInstance = instance;
        cachedInfo = instance.model || null;
        cachedTier = targetTier;
        return instance;
      })
      .finally(() => {
        if (gen === loadGen) {
          inflightPromise = null;
          sharedController = null;
          requestedTier = null;
          progressListeners.clear();
        }
      });
  }

  const currentPromise = inflightPromise;
  return new Promise((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      if (typeof onProgress === "function") progressListeners.delete(onProgress);
      if (signal) signal.removeEventListener("abort", onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(makeAbortError(signal));
    };

    if (typeof onProgress === "function") {
      progressListeners.add(onProgress);
      if (lastProgress) {
        try { onProgress(lastProgress); } catch { /* ignore */ }
      }
    }

    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }

    currentPromise.then(
      instance => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(instance);
      },
      err => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      }
    );
  });
}

/**
 * Groups app internal keys ("s:a") into contiguous Tanzil ranges per surah.
 * Note: internal key "s:0" (Bismillah split from Tanzil ayah 1 on s !== 1 && s !== 9)
 * maps to Tanzil ayah 1.
 */
export function keysToTanzilRanges(keys, hasBism) {
  const bySurah = new Map();
  for (const k of keys) {
    const [s, a] = k.split(":").map(Number);
    const tanzilAyah = a === 0 && hasBism(s) ? 1 : a;
    if (!bySurah.has(s)) bySurah.set(s, new Set());
    bySurah.get(s).add(tanzilAyah);
  }
  const ranges = [];
  for (const [surah, setAyahs] of bySurah.entries()) {
    const sorted = [...setAyahs].sort((x, y) => x - y);
    let from = sorted[0], prev = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] === prev + 1) {
        prev = sorted[i];
      } else {
        ranges.push({ surah, fromAyah: from, toAyah: prev });
        from = prev = sorted[i];
      }
    }
    ranges.push({ surah, fromAyah: from, toAyah: prev });
  }
  return ranges;
}

/**
 * Builds a fast lookup map from Tilawa's Tanzil WordRef ("surah:ayah:word", 1-based)
 * to this app's real word index (position in `real` = words without pause marks)
 * and raw `words[i].i` index.
 */
export function buildTilawaWordMap(words, posOf, hasBism) {
  const map = new Map();
  const realCountByKey = new Map();

  for (const w of words) {
    if (w.mark) continue;
    const [s, a] = w.key.split(":").map(Number);
    // Verified against tilawa.dev/v3/reference/ref-v3.json (6,236/6,236 ayahs, 0 mismatches):
    // ref-v3.json already strips the 4-word Bismillah prefix from ayah 1 on surahs != 1 && != 9.
    // So internal key "s:0" (Bismillah) has no Tilawa WordRef, and "s:1" maps 1-to-1 (1-based).
    if (a === 0 && hasBism(s)) continue;
    const idxInKey = realCountByKey.get(w.key) || 0;
    realCountByKey.set(w.key, idxInKey + 1);
    const refKey = `${s}:${a}:${idxInKey + 1}`;
    map.set(refKey, { wordIndex: w.i, realPos: posOf.get(w.i), key: w.key });
  }
  return map;
}

export function mapTilawaRef(wordRef, wordMap) {
  if (!wordRef || typeof wordRef.surah !== "number") return null;
  return wordMap.get(`${wordRef.surah}:${wordRef.ayah}:${wordRef.word}`) || null;
}

/**
 * Expands a Tilawa PositionCandidate span ({ start, end }) to local `realPos` bounds
 * so callers highlight only words actually recited (important when starting mid-surah).
 */
export function expandTilawaSpan(span, wordMap) {
  if (!span || !span.start || !span.end) return null;
  const startHit = mapTilawaRef(span.start, wordMap);
  const endHit = mapTilawaRef(span.end, wordMap);
  if (!startHit || !endHit) return null;
  if (typeof startHit.realPos !== "number" || typeof endHit.realPos !== "number") return null;
  const startPos = Math.min(startHit.realPos, endHit.realPos);
  const endPos = Math.max(startHit.realPos, endHit.realPos);
  return { startPos, endPos };
}

const ERROR_META = {
  // Memorization errors
  wrong_word: {
    label: "Wrong word",
    category: "memorization",
    tip: "Pause, look at the exact word on the page, and repeat the ayah from a few words before it.",
  },
  omitted_word: {
    label: "Missed word",
    category: "memorization",
    tip: "Slow down through this phrase and re-recite it, making sure to include the skipped word.",
  },
  added_word: {
    label: "Extra word",
    category: "memorization",
    tip: "Check the ending of the previous word and re-recite without adding an extra word here.",
  },
  skipped_passage: {
    label: "Skipped verse",
    category: "memorization",
    tip: "Anchor the opening words of this ayah to the ending of the previous ayah before continuing.",
  },
  // V5 Pronunciation / Tajweed errors
  short_vowel: {
    label: "Short vowel (harakah)",
    category: "pronunciation",
    tip: "Check the fatha, kasra, or damma on this word and pronounce the short vowel cleanly without swapping it.",
  },
  long_vowel: {
    label: "Long vowel",
    category: "pronunciation",
    tip: "Match the long vowel sound (alif, yāʾ, or wāw) to the printed spelling without shifting its quality.",
  },
  vowel_length: {
    label: "Vowel length",
    category: "pronunciation",
    tip: "Keep short vowels crisp (1 count) and hold natural long vowels evenly for 2 counts.",
  },
  consonant_h_ha: {
    label: "Letter hāʾ / ḥāʾ (ه / ح)",
    category: "pronunciation",
    tip: "Produce ه softly from the deepest part of the throat and ح clearly with breathy friction from the middle throat.",
  },
  consonant_ain_hamza: {
    label: "Letter ʿayn / hamzah (ع / ء)",
    category: "pronunciation",
    tip: "Stop cleanly at the deepest throat for ء, and squeeze the middle throat smoothly for ع.",
  },
  consonant_sad_sin: {
    label: "Letter ṣād / sīn (ص / س)",
    category: "pronunciation",
    tip: "Raise the back of your tongue to make ص heavy and full, while keeping س light and crisp.",
  },
  consonant_dad_dal: {
    label: "Letter ḍād / dāl (ض / د)",
    category: "pronunciation",
    tip: "Press the side edge of the tongue against the upper molars for a heavy ض rather than tapping the front like د.",
  },
  consonant_ta_ta: {
    label: "Letter ṭāʾ / tāʾ (ط / ت)",
    category: "pronunciation",
    tip: "Lift the back of the tongue to give ط a heavy, emphatic sound instead of a light ت.",
  },
  consonant_qaf_kaf: {
    label: "Letter qāf / kāf (ق / ك)",
    category: "pronunciation",
    tip: "Articulate ق deeper at the soft palate with a full sound, not forward on the hard palate like ك.",
  },
  consonant_dhal_zay: {
    label: "Letter dhāl / zāy (ذ / ز)",
    category: "pronunciation",
    tip: "Place the tongue tip gently against the edge of the upper front teeth for ذ instead of buzzing behind them like ز.",
  },
  consonant_tha_sin: {
    label: "Letter thāʾ / sīn (ث / س)",
    category: "pronunciation",
    tip: "Rest the tongue tip lightly on the edge of the upper front teeth for ث rather than whistling behind them like س.",
  },
  consonant_zha_dhal: {
    label: "Letter ẓāʾ / dhāl (ظ / ذ)",
    category: "pronunciation",
    tip: "Keep the tongue tip at the upper front teeth and raise the back of the tongue so ظ sounds heavy instead of light ذ.",
  },
  consonant_kha_ha: {
    label: "Letter khāʾ / ḥāʾ (خ / ح)",
    category: "pronunciation",
    tip: "Produce خ higher at the top of the throat with light rasping, while ح comes smooth and lower from the middle throat.",
  },
  consonant_shin_sin: {
    label: "Letter shīn / sīn (ش / س)",
    category: "pronunciation",
    tip: "Release ش from the middle of the tongue with spread airflow instead of a narrow whistle like س.",
  },
  consonant_other: {
    label: "Consonant swap",
    category: "pronunciation",
    tip: "Check each consonant's articulation point and pronounce this letter distinctly from nearby sounds.",
  },
  missing_shadda: {
    label: "Missing shaddah (ّ)",
    category: "pronunciation",
    tip: "Press and hold the doubled letter briefly before releasing its vowel so the shaddah is clearly heard.",
  },
  madd_natural: {
    label: "Madd length",
    category: "pronunciation",
    tip: "Hold the elongation evenly in counts matching your natural recitation pace.",
  },
  tafkheem: {
    label: "Heavy / light letter (tafkheem)",
    category: "pronunciation",
    tip: "Raise the back of the tongue for heavy (tafkheem) letters and relax it flat for light (tarqeeq) ones.",
  },
  ghunna: {
    label: "Ghunnah (nasalization)",
    category: "pronunciation",
    tip: "Let the nasal resonance of ن or م ring gently in the nasal passage for about 2 counts where required.",
  },
  qalqalah: {
    label: "Qalqalah (echo)",
    category: "pronunciation",
    tip: "Give the quiescent letter (ق ط ب ج د) a quick, clean bounce without turning it into a full vowel.",
  },
};

/**
 * Formats any Tilawa memorization or V5 pronunciation CheckerEvent for display.
 */
export function formatTilawaError(ev) {
  const cls = (ev && ev.errorClass) || "";
  const meta = ERROR_META[cls] || {
    label: cls ? cls.replace(/_/g, " ") : "Flagged",
    category: "memorization",
    tip: "Re-read this word carefully and compare it against the printed text.",
  };
  let detail = "";
  let tip = meta.tip;
  if (cls === "madd_natural" && ev && ev.madd) {
    const m = ev.madd;
    const held = typeof m.held === "number" ? Math.round(m.held * 10) / 10 : null;
    const exp = m.expected;
    const dir = m.direction === "short" ? "too short" : m.direction === "long" ? "too long" : "off";
    if (held != null && exp && typeof exp.min === "number" && typeof exp.max === "number") {
      const rangeStr = exp.min === exp.max ? `${exp.min}` : `${exp.min}–${exp.max}`;
      detail = `Madd ${dir} (held ~${held}, expected ${rangeStr})`;
      tip = m.direction === "short"
        ? `Stretch this madd longer to reach ${rangeStr} counts at your current pace.`
        : m.direction === "long"
          ? `Shorten this madd so it stays within ${rangeStr} counts at your current pace.`
          : `Hold this madd evenly for ${rangeStr} counts at your current pace.`;
    } else {
      detail = `Madd ${dir}`;
      if (m.direction === "short") {
        tip = "Stretch this madd slightly longer to match its required count.";
      } else if (m.direction === "long") {
        tip = "Ease off this madd slightly sooner so it does not exceed its required count.";
      }
    }
  } else if (ev) {
    const expected = typeof ev.expected === "string" ? ev.expected.trim() : "";
    const observed = typeof ev.observed === "string" ? ev.observed.trim() : "";
    if (expected && observed) {
      detail = `Expected ${expected} · heard ${observed}`;
    } else if (expected && meta.category === "pronunciation") {
      detail = `Expected ${expected}`;
    } else if (observed) {
      detail = `Heard ${observed}`;
    }
  }
  return {
    label: meta.label,
    category: meta.category,
    detail,
    tip,
  };
}

export function describeMicError(err) {
  if (!err) return "Could not start microphone check.";
  if (err.name === "AbortError") return "Download cancelled.";
  const code = err.reason || err.code || err.name || "";
  if (
    code === "denied" ||
    code === "NotAllowedError" ||
    /not allowed by the user agent|permission denied/i.test(err.message || "")
  ) {
    return "Microphone is blocked in this browser. Open this page in Safari (iPhone) or Chrome, tap the microphone button, and allow access when asked. In-app browsers cannot use the microphone.";
  }
  if (code === "unavailable" || code === "NotFoundError") {
    return "No microphone was found on this device. Connect a mic or use Self check / Ustad listens instead.";
  }
  if (code === "insecure-context") {
    return "Microphone check requires HTTPS. Open the live GitHub Pages link or use Self check.";
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const mb = getApproxMB(getTilawaTier());
    return `You are offline and the voice model is not downloaded yet. Connect once (~${mb} MB) to enable Mic check.`;
  }
  return err.message || "Could not start microphone check.";
}

export function formatProgressStage(stage) {
  switch (stage) {
    case "model": return "Downloading voice model";
    case "reference": return "Downloading Quran alignment data";
    case "runtime": return "Loading WASM runtime";
    case "warmup": return "Preparing engine on device";
    default: return "Preparing voice checker";
  }
}

export async function startMicSession({
  tilawa,
  mode = "memorization",
  passage = null,
  prepared,
  pronunciation = true,
  minConfidence,
  onEvent,
  onLevel,
  onError,
}) {
  const confPolicy = typeof minConfidence === "number" && Number.isFinite(minConfidence)
    ? { minConfidence }
    : {};
  const session = mode === "free" || !passage
    ? tilawa.startFreeRecitation({ pronunciation: !!pronunciation, ...confPolicy })
    : tilawa.startMemorization(passage, {
        confirm: { after: "next-word" },
        pronunciation: !!pronunciation,
        ...confPolicy,
      });
  const unsub = session.subscribe(event => {
    if (onEvent) onEvent(event);
  });

  let mic = null;
  try {
    mic = await tilawa.listen(session, {
      prepared,
      onLevel,
      onError,
    });
  } catch (err) {
    unsub();
    try { session.dispose(); } catch { /* ignore */ }
    throw err;
  }

  let stopped = false;
  return {
    session,
    async stop() {
      if (stopped) return [];
      stopped = true;
      let finalEvents = [];
      try {
        finalEvents = await mic.stop();
      } catch {
        // ignore stop errors when navigating away
      }
      unsub();
      try { session.dispose(); } catch { /* ignore */ }
      return finalEvents;
    },
  };
}
