/* Adapter wrapping @tilawa/core/web for real-time on-device Hifz checking.
   - Default tier: "lite" (tilawa-v3-lite-c16-l256-int8@1, ~24.9 MB) + ref-v3.json (~8.5 MB)
     + V5 pronunciation/Tajweed word verifier (~2.2 MB, loaded automatically when wordVerifier is omitted).
   - Telemetry: strictly OFF (telemetry: false).
   - Audio never leaves the device; no backend, no API keys, $0 spend. */

import { createTilawa, prepareMicrophone } from "@tilawa/core/web";

export const TILAWA_MODEL_ID = "tilawa-v3-lite-c16-l256-int8@1";
export const TILAWA_APPROX_MB = 35; // ~24.9 MB lite model + ~8.5 MB ref-v3.json + ~2.2 MB V5 verifier

let cachedInstance = null;
let cachedInfo = null;
let inflightPromise = null;
let lastProgress = null;
let sharedController = null;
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
 * Lazily initializes and caches the Tilawa lite engine + V5 word verifier in memory.
 * Note: `@tilawa/core/web` only loads the V5 verifier when `wordVerifier` is `undefined`.
 * Concurrent callers share one download, receive live progress updates, and aborting
 * a single caller's `signal` only unsubscribes that caller without killing the shared preload.
 */
export function ensureTilawa({ onProgress, signal } = {}) {
  if (cachedInstance) {
    if (typeof onProgress === "function") {
      try { onProgress({ stage: "warmup", loaded: 1, total: 1, fraction: 1, fromCache: true }); } catch { /* ignore */ }
    }
    return Promise.resolve(cachedInstance);
  }

  if (signal && signal.aborted) {
    return Promise.reject(makeAbortError(signal));
  }

  if (!inflightPromise) {
    sharedController = new AbortController();
    lastProgress = { stage: "model", loaded: 0, total: 1, fraction: 0, fromCache: false };
    inflightPromise = createTilawa({
      tier: "lite",
      telemetry: false,
      // Intentionally omit `wordVerifier` so @tilawa/core/web loads the V5 verifier automatically.
      // Per-session pronunciation checking is toggled via `pronunciation` in startMicSession().
      onProgress: broadcastProgress,
      signal: sharedController.signal,
    })
      .then(instance => {
        cachedInstance = instance;
        cachedInfo = instance.model || null;
        return instance;
      })
      .finally(() => {
        inflightPromise = null;
        sharedController = null;
        progressListeners.clear();
      });
  }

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

    inflightPromise.then(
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
  wrong_word: { label: "Wrong word", category: "memorization" },
  omitted_word: { label: "Missed word", category: "memorization" },
  added_word: { label: "Extra word", category: "memorization" },
  skipped_passage: { label: "Skipped verse", category: "memorization" },
  // V5 Pronunciation / Tajweed errors
  short_vowel: { label: "Short vowel (harakah)", category: "pronunciation" },
  long_vowel: { label: "Long vowel", category: "pronunciation" },
  vowel_length: { label: "Vowel length", category: "pronunciation" },
  consonant_h_ha: { label: "Letter hāʾ / ḥāʾ (ه / ح)", category: "pronunciation" },
  consonant_ain_hamza: { label: "Letter ʿayn / hamzah (ع / ء)", category: "pronunciation" },
  consonant_sad_sin: { label: "Letter ṣād / sīn (ص / س)", category: "pronunciation" },
  consonant_dad_dal: { label: "Letter ḍād / dāl (ض / د)", category: "pronunciation" },
  consonant_ta_ta: { label: "Letter ṭāʾ / tāʾ (ط / ت)", category: "pronunciation" },
  consonant_qaf_kaf: { label: "Letter qāf / kāf (ق / ك)", category: "pronunciation" },
  consonant_dhal_zay: { label: "Letter dhāl / zāy (ذ / ز)", category: "pronunciation" },
  consonant_tha_sin: { label: "Letter thāʾ / sīn (ث / س)", category: "pronunciation" },
  consonant_zha_dhal: { label: "Letter ẓāʾ / dhāl (ظ / ذ)", category: "pronunciation" },
  consonant_kha_ha: { label: "Letter khāʾ / ḥāʾ (خ / ح)", category: "pronunciation" },
  consonant_shin_sin: { label: "Letter shīn / sīn (ش / س)", category: "pronunciation" },
  consonant_other: { label: "Consonant swap", category: "pronunciation" },
  missing_shadda: { label: "Missing shaddah (ّ)", category: "pronunciation" },
  madd_natural: { label: "Madd length", category: "pronunciation" },
  tafkheem: { label: "Heavy / light letter (tafkheem)", category: "pronunciation" },
  ghunna: { label: "Ghunnah (nasalization)", category: "pronunciation" },
  qalqalah: { label: "Qalqalah (echo)", category: "pronunciation" },
};

/**
 * Formats any Tilawa memorization or V5 pronunciation CheckerEvent for display.
 */
export function formatTilawaError(ev) {
  const cls = (ev && ev.errorClass) || "";
  const meta = ERROR_META[cls] || { label: cls ? cls.replace(/_/g, " ") : "Flagged", category: "memorization" };
  let detail = "";
  if (cls === "madd_natural" && ev && ev.madd) {
    const m = ev.madd;
    const held = typeof m.held === "number" ? Math.round(m.held * 10) / 10 : null;
    const exp = m.expected;
    const dir = m.direction === "short" ? "too short" : m.direction === "long" ? "too long" : "off";
    if (held != null && exp && typeof exp.min === "number" && typeof exp.max === "number") {
      const rangeStr = exp.min === exp.max ? `${exp.min}` : `${exp.min}–${exp.max}`;
      detail = `Madd ${dir} (held ~${held}, expected ${rangeStr})`;
    } else {
      detail = `Madd ${dir}`;
    }
  } else if (ev && ev.expected && ev.observed && meta.category === "pronunciation") {
    detail = `Expected ${ev.expected}`;
  }
  return {
    label: meta.label,
    category: meta.category,
    detail,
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
    return `You are offline and the voice model is not downloaded yet. Connect once (~${TILAWA_APPROX_MB} MB) to enable Mic check.`;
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
  passage,
  prepared,
  pronunciation = true,
  onEvent,
  onLevel,
  onError,
}) {
  const session = tilawa.startMemorization(passage, {
    confirm: { after: "next-word" },
    pronunciation: !!pronunciation,
    minConfidence: 0.35,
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
