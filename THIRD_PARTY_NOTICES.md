# Third-Party Notices

This project incorporates or relies on the following open-source software,
models, and public data sources.

## 1. Qur'an Text — Tanzil Uthmani v1.1
- **Source:** https://tanzil.net
- **License:** Creative Commons Attribution 3.0 Unported (CC BY 3.0)
- **Copyright:** (C) 2007-2026 Tanzil Project
- **Notes:** The canonical Tanzil Uthmani v1.1 text in `public/data/quran.json`
  is unmodified and verified on every launch against its built-in SHA-256
  fingerprint (`9cf746b2c7501b4497d5db95589b99feab1e641a04bf1856c55a74cba39ecbf3`).

## 2. On-Device Recitation Engine — Tilawa (`@tilawa/core`)
- **Repository:** https://github.com/yazinsai/tilawa
- **Site:** https://tilawa.dev
- **Package:** `@tilawa/core` v2.5.1 (MIT License)
- **Runtime:** `onnxruntime-web` v1.30.0 (MIT License)
- **Default model:** `tilawa-v3-lite-c16-l256-int8@1` (~24.9 MB, MIT License)
- **Reference data:** `ref-v3.json` (~8.5 MB, MIT License, derived from Tanzil
  Uthmani via `quran-transcript` 0.6.4)
- **Telemetry:** Disabled (`telemetry: false`)
- **Pronunciation/Tajweed verifier (v5):** Excluded from v1 (`wordVerifier: false`)
- **Training data credits (from Tilawa `NOTICE.md`):**
  - `tarteel-ai/tlog` (CC-BY-4.0)
  - `Salama1429/tarteel-ai-everyayah-Quran`
  - `azizbekphd/ikhlas_recitations`
  - `obadx/muaalem-annotated-v3`
  - `obadx/qdat`
  - `sobolev210/quran-recitation-errors` (MIT)
  - `fawazahmed0/quran-audio` (CC0-1.0)
  - `rabah2026/Quran-Ayah-Corpus`
  - `zaibihassan/Quranic-Recitation-Data` (Apache-2.0)
  - Tanzil Quran text (CC BY 3.0)

## 3. Audio Recitations — EveryAyah
- **Source:** https://everyayah.com
- **Usage:** Streamed online on demand for listening/repeat practice only. No
  audio files are bundled in this repository.

## 4. Web Fonts — Google Fonts
- Amiri Quran, Scheherazade New, Noto Nastaliq Urdu, Inter (loaded via
  `fonts.googleapis.com` under SIL OFL 1.1).
