/* =====================================================================
   Content collections.
   Every memorizable text (Quran, hadith books, poetry) is a "collection"
   made of sections (surahs / books / poems) and units (verses / hadith /
   couplets). The memorization engine only works with units, so adding a
   new book later means adding data + a small adapter here.
   ===================================================================== */

/* SHA-256 of the canonical Tanzil text ("surah|ayah|text\n" for all 6236
   verses), computed when the data file was built and verified against
   quran.com. The app recomputes it on every load and refuses to show the
   text if a single character differs. */
export const QURAN_SHA256 = "9cf746b2c7501b4497d5db95589b99feab1e641a04bf1856c55a74cba39ecbf3";

export const RECITERS = [
  { id: "Husary_Muallim_128kbps", name: "Mahmoud Khalil Al-Husary", note: "Muʿallim (teaching) — slow, ideal for hifz" },
  { id: "Husary_128kbps", name: "Mahmoud Khalil Al-Husary", note: "Murattal" },
  { id: "Minshawy_Murattal_128kbps", name: "Mohamed Siddiq Al-Minshawi", note: "Murattal" },
  { id: "Abdul_Basit_Murattal_192kbps", name: "Abdul Basit Abdus Samad", note: "Murattal" },
  { id: "Alafasy_128kbps", name: "Mishary Rashid Alafasy", note: "Murattal" },
  { id: "Abdurrahmaan_As-Sudais_192kbps", name: "Abdur-Rahman As-Sudais", note: "Murattal" },
];

export const COLLECTIONS = [
  { id: "quran", title: "The Holy Quran", script: "ar", display: "القرآن الكريم", sub: "114 Surahs · 6,236 verses (+ Bismillahs)", status: "ready" },
  { id: "bukhari", title: "Sahih al-Bukhari", script: "ar", display: "صحيح البخاري", sub: "Hadith — chapter by chapter", status: "soon" },
  { id: "muslim", title: "Sahih Muslim", script: "ar", display: "صحيح مسلم", sub: "Hadith", status: "soon" },
  { id: "qaseedah", title: "Al-Qaseedah", script: "ar", display: "القصيدة", sub: "Arabic Qaseedah of the Promised Messiah (as)", status: "soon" },
  { id: "durr-e-sameen", title: "Durr-e-Sameen", script: "ur", display: "درِّ ثمین", sub: "Urdu poetry of the Promised Messiah (as)", status: "soon" },
  { id: "duas", title: "Masnoon Duas", script: "ar", display: "أدعية", sub: "Prayers from the Quran & Sunnah", status: "soon" },
];

export const Quran = (() => {
  let data = null;
  let verified = false;
  const pageIndex = new Map(); // "s:a" -> page (standard numbering)
  const juzIndex = new Map();

  async function sha256Hex(str) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
  }

  async function load() {
    const res = await fetch("data/quran.json", { cache: "no-cache" });
    if (!res.ok) throw new Error("Could not load Quran text (" + res.status + ")");
    data = await res.json();
    // integrity check — recompute the hash over the exact text
    let canon = "";
    data.surahs.forEach(s => s.ayahs.forEach((t, i) => { canon += s.n + "|" + (i + 1) + "|" + t + "\n"; }));
    const h = await sha256Hex(canon);
    let count = 0; data.surahs.forEach(s => count += s.ayahs.length);
    verified = h === QURAN_SHA256 && data.surahs.length === 114 && count === 6236;
    buildIndexes();
    return verified;
  }

  function buildIndexes() {
    const walk = (refs, map) => {
      let r = 0;
      for (const s of data.surahs) for (let a = 1; a <= s.ayahs.length; a++) {
        while (r + 1 < refs.length && (refs[r + 1][0] < s.n || (refs[r + 1][0] === s.n && refs[r + 1][1] <= a))) r++;
        map.set(s.n + ":" + a, r + 1);
      }
    };
    walk(data.pages, pageIndex);
    walk(data.juz, juzIndex);
  }

  const hasBism = s => s !== 1 && s !== 9;
  const surah = n => data.surahs[n - 1];

  /* Split the Bismillah from verse 1 (Tanzil stores it as the first four
     words of verse 1 for surahs other than 1 and 9). The text itself is
     never altered — only divided at a word boundary. */
  function splitFirst(s) {
    const t = surah(s).ayahs[0];
    if (!hasBism(s)) return { bism: null, rest: t };
    const w = t.split(" ");
    return { bism: w.slice(0, 4).join(" "), rest: w.slice(4).join(" ") };
  }

  function bismText() { return data.surahs[0].ayahs[0]; }

  /* units of a surah. numbering: "ahmadi" (Bismillah = verse 1) or "standard". */
  function units(s, numbering) {
    const S = surah(s), out = [];
    const shift = numbering === "ahmadi" && hasBism(s);
    const first = splitFirst(s);
    if (shift) out.push({ key: s + ":0", s, a: 0, n: 1, text: first.bism, bism: true });
    S.ayahs.forEach((t, i) => {
      const a = i + 1;
      out.push({ key: s + ":" + a, s, a, n: shift ? a + 1 : a, text: a === 1 ? first.rest : t, bism: false });
    });
    return out;
  }

  function unit(key, numbering) {
    const [s, a] = key.split(":").map(Number);
    const us = units(s, numbering);
    return us.find(u => u.a === a) || null;
  }

  function verseCount(s, numbering) { return surah(s).ayahs.length + (numbering === "ahmadi" && hasBism(s) ? 1 : 0); }

  function pageOf(s, a) { return pageIndex.get(s + ":" + Math.max(1, a)) || 1; }
  function juzOf(s, a) { return juzIndex.get(s + ":" + Math.max(1, a)) || 1; }

  function audioUrl(reciter, s, a) {
    const p = n => String(n).padStart(3, "0");
    if (a === 0) return `https://everyayah.com/data/${reciter}/001001.mp3`; // Bismillah
    return `https://everyayah.com/data/${reciter}/${p(s)}${p(a)}.mp3`;
  }

  /* Tokenize into words; Quranic pause marks (ۖ ۗ ۚ ۛ ۘ ۙ ۜ ۩ ۞) are kept as
     non-hideable marks so they are never "tested" as words. */
  const MARK_RE = /^[ۖ-ۭ۞۩]+$/;
  function tokens(text) {
    return text.split(" ").filter(Boolean).map(t => ({ t, mark: MARK_RE.test(t) }));
  }

  const arabicDigits = n => String(n).replace(/\d/g, d => "٠١٢٣٤٥٦٧٨٩"[d]);

  return {
    load, units, unit, verseCount, surah, splitFirst, bismText, hasBism, pageOf, juzOf, audioUrl, tokens, arabicDigits,
    get surahs() { return data.surahs; },
    get data() { return data; },
    get verified() { return verified; },
  };
})();
