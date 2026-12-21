# Hifz — Quran Memorization PWA (`minar-apps/hifz`)

Memorize the Holy Quran with the traditional **Sabaq · Sabqi · Manzil** method.
Built with verified **Tanzil Uthmani v1.1** text, zero backend, zero paid APIs,
and optional on-device **Mic check** powered by [`@tilawa/core`](https://tilawa.dev) **`2.5.1`**
(v3 streaming tracker + **V5 pronunciation/tajweed verifier** active by default, `tier: "auto"`, `telemetry: false`).

- **Live URL:** `https://minar-apps.github.io/hifz/`
- **Legacy origin:** `https://roaring-druid-3ea033.netlify.app/#/today` (leave untouched until GitHub Pages is verified)

## Local Development

```bash
npm install
npm run dev
```

Requires Node 20+ (CI uses Node 22).

## Production Build & Verification

```bash
npm ci
npm run build
node scripts/verify-quran-alignment.mjs
```

The build outputs static files to `dist/` with Vite `base: '/hifz/'`. Single-threaded
WASM runs on GitHub Pages without COOP/COEP headers.

## Moving Progress From Netlify

Progress is stored locally in `localStorage` under `hifz.v1`. Moving from
`roaring-druid-3ea033.netlify.app` to `minar-apps.github.io` changes browser origin,
so local progress does **not** transfer automatically:

1. On the old Netlify app, open **More → Export backup** and save the JSON file.
2. On the new GitHub Pages app, open **More → Restore backup** and select that file.

## Mic Check Architecture & Settings

- **Models & download sizes (cached once in browser Cache API from `tilawa.dev`):**
  - `Auto` (default): picks **Lite** on phones, tablets, or devices reporting `< 4 GB` RAM, and **Full** on desktops.
  - `Full`: `tilawa-v3-full-c16-l256-int8@1` (~68 MB model; ~79 MB total including `ref-v3.json` + V5 verifier) — sharper on phone microphones.
  - `Lite`: `tilawa-v3-lite-c16-l256-int8@1` (~25 MB model; ~35 MB total including `ref-v3.json` + V5 verifier) — fastest download & inference.
  - **V5 word verifier (~2.2 MB):** loads automatically whenever `wordVerifier` is omitted; **Pronunciation & Tajweed (V5)** is enabled by default and can be toggled in Settings or on the Home bento card.
- **Borderline hints (`uncertain` events):** Low-confidence flags are surfaced as soft amber dotted-underline hints (*"Check word — low confidence"*) instead of being silently dropped, while confirmed mistakes stay distinct in red. Tap any flagged word to see expected vs. heard phonemes (`ev.observed`) when available.
- **Strict checking toggle:** Lowers Tilawa's `minConfidence` threshold from the calibrated default (`0.60`) to `0.45` so slight slips are more likely to be surfaced instead of dropped.
- **Audio cues:** Confirmed memorization mistakes play a gentle double-tap tone; confirmed pronunciation/vowel flags play a softer, distinct high chime (toggleable via **Pronunciation cue**).
- **Privacy:** Audio stays 100% on-device. `telemetry: false` is set explicitly.
- **Cache isolation:** The app service worker (`hifz-v5`) only manages `hifz-*` caches and never intercepts `tilawa.dev` or deletes Tilawa's model cache.
- **Known limits:** Hafs *rewaya* only; fast *hadr* and children's voices are not supported; automated feedback is a practice aid and does not replace a qualified teacher.

## Deployment Checklist (GitHub Pages)

1. Push `main` to `minar-apps/hifz`.
2. In **Settings → Pages**, confirm **Source** is **GitHub Actions**.
3. Wait for the `Deploy to GitHub Pages` workflow to turn green, then verify `https://minar-apps.github.io/hifz/`.
4. Test on a real phone mic (iOS Safari / Android Chrome) on a short passage (e.g., Al-Fatihah or Surah Al-Ikhlas):
   - Toggle **Strict checking** ON/OFF with deliberate slight vowel slips (e.g., *al-ḥamda* instead of *al-ḥamdu*).
   - Confirm low-confidence borderline words appear with soft amber dotted underlines without turning red or incrementing confirmed mistake counts.
   - Tap flagged words to verify expected vs. heard phonemes display cleanly.
   - Test **Full (~68 MB, sharper on phones)** vs **Lite (~25 MB, fastest)** on your phone.

## License

MIT License — see `LICENSE` and `THIRD_PARTY_NOTICES.md`.
