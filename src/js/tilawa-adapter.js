/* Adapter wrapping @tilawa/core/web for real-time on-device Hifz checking.
   - Default tier: "lite" (tilawa-v3-lite-c16-l256-int8@1, ~24.9 MB) + ref-v3.json (~8.5 MB)
   - Telemetry: strictly OFF (telemetry: false)
   - V5 pronunciation/Tajweed word verifier: ON (pronunciation: true), like tilawa.dev
   - Audio never leaves the device; no backend, no API keys, $0 spend. */

import { createTilawa, prepareMicrophone } from "@tilawa/core/web";

export const TILAWA_MODEL_ID = "tilawa-v3-lite-c16-l256-int8@1";
export const TILAWA_APPROX_MB = 33; // ~24.9 MB lite model + ~8.5 MB ref-v3.json

let cachedInstance = null;
let cachedInfo = null;
let inflightPromise = null;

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

export function getTilawaInfo() {
  return cachedInfo;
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
 * Lazily initializes and caches the Tilawa lite engine in memory.
 * Downloaded model & ref-v3.json bytes are cached in the browser Cache API
 * separately from the app's `hifz-v2` service worker cache.
 */
export async function ensureTilawa({ onProgress, signal } = {}) {
  if (cachedInstance) return cachedInstance;
  if (inflightPromise) return inflightPromise;

  inflightPromise = createTilawa({
    tier: "lite",
    telemetry: false,
    wordVerifier: true, // V5 pronunciation/Tajweed verifier, like tilawa.dev
    onProgress,
    signal,
  })
    .then(instance => {
      cachedInstance = instance;
      cachedInfo = instance.model || null;
      inflightPromise = null;
      return instance;
    })
    .catch(err => {
      inflightPromise = null;
      throw err;
    });

  return inflightPromise;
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
 *
 * Handles:
 *  - Ahmadi vs standard numbering (app keys are always internal `s:0` / `s:1` / `s:a`)
 *  - 4-word Bismillah split (`splitFirst(s)` puts words 1..4 of ayah 1 into `s:0`
 *    and words 5+ into `s:1` for surahs other than 1 and 9)
 *  - Pause marks (`w.mark === true`), which are excluded from word numbering.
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

export function describeMicError(err) {
  if (!err) return "Could not start microphone check.";
  if (err.name === "AbortError") return "Download cancelled.";
  const code = err.code || err.name || "";
  if (code === "denied" || code === "NotAllowedError" || /not allowed by the user agent|permission denied/i.test(err.message || "")) {
    return "Microphone is blocked in this browser. Open this page in Safari (iPhone) or Chrome, tap Start listening, and allow microphone access when asked. In-app browsers (Muse, WhatsApp) cannot use the microphone.";
  }
  if (code === "unavailable" || code === "NotFoundError") {
    return "No microphone was found on this device. Use Self check or Ustad listens instead.";
  }
  if (code === "insecure-context") {
    return "Microphone check requires HTTPS. Open the deployed GitHub Pages link or use Self check.";
  }
  if (!navigator.onLine) {
    return "You are offline and the voice model is not downloaded yet. Connect once (~33 MB) to enable Mic check.";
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
  onEvent,
  onLevel,
  onError,
}) {
  const session = tilawa.startMemorization(passage, {
    confirm: { after: "next-word" }, pronunciation: true, minConfidence: 0.35,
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
