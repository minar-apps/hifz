# Hifz — Quran Memorization PWA (`minar-apps/hifz`)

Memorize the Holy Quran with the traditional **Sabaq · Sabqi · Manzil** method.
Built with verified **Tanzil Uthmani v1.1** text, zero backend, zero paid APIs,
and optional on-device **Mic check** powered by [`@tilawa/core`](https://tilawa.dev) v3 `lite`
(`telemetry: false`, V5 pronunciation verifier excluded for v1).

- **Live URL (after enabling Pages):** `https://minar-apps.github.io/hifz/`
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

## Mic Check Notes & Limits

- **First use:** Downloads ~33 MB once (`tilawa-v3-lite-c16-l256-int8@1` ~24.9 MB + `ref-v3.json` ~8.5 MB) from `tilawa.dev` into the browser Cache API.
- **Privacy:** Audio stays 100% on-device. `telemetry: false` is set explicitly.
- **Cache isolation:** The app service worker (`hifz-v2`) only manages `hifz-*` caches and never intercepts `tilawa.dev` or deletes Tilawa's model cache.
- **Known limits:** Hafs *rewaya* only; fast *hadr* and children's voices are not supported; physical-device testing on iOS Safari and Android Chrome is recommended after deployment.

## Deployment Checklist (GitHub Pages)

1. Create repository `minar-apps/hifz` on GitHub.
2. Push this `main` branch (`git push -u origin main`).
3. In **Settings → Pages**, set **Source** to **GitHub Actions**.
4. In **Settings → Actions → General**, confirm workflow permissions allow read/write for Pages deployments (default `permissions` block is included in `.github/workflows/deploy.yml`).
5. Wait for the `Deploy to GitHub Pages` workflow to turn green, then verify `https://minar-apps.github.io/hifz/`.
6. Test desktop + mobile (Safari/Chrome) Mic check on a single-surah passage (e.g., Al-Fatihah or Surah Al-Ikhlas).

## License

MIT License — see `LICENSE` and `THIRD_PARTY_NOTICES.md`.
