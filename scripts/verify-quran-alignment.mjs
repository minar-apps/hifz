import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const EXPECTED_RAW_SHA = "8e4440eafa57f8b31dc160e2e3fdf22eefef846d32820fb58e353bbe2de62e96";
const EXPECTED_CANON_SHA = "9cf746b2c7501b4497d5db95589b99feab1e641a04bf1856c55a74cba39ecbf3";
const MARK_RE = /^[ۖ-ۭ۞۩]+$/;

const quranPath = path.resolve("public/data/quran.json");
const rawBytes = fs.readFileSync(quranPath);
const rawSha = crypto.createHash("sha256").update(rawBytes).digest("hex");

if (rawSha !== EXPECTED_RAW_SHA) {
  console.error(`RAW SHA mismatch: got ${rawSha}, expected ${EXPECTED_RAW_SHA}`);
  process.exit(1);
}

const data = JSON.parse(rawBytes.toString("utf-8"));
let canon = "";
let totalAyahs = 0;
for (const s of data.surahs) {
  for (let i = 0; i < s.ayahs.length; i++) {
    canon += `${s.n}|${i + 1}|${s.ayahs[i]}\n`;
    totalAyahs++;
  }
}
const canonSha = crypto.createHash("sha256").update(canon, "utf-8").digest("hex");
if (canonSha !== EXPECTED_CANON_SHA || data.surahs.length !== 114 || totalAyahs !== 6236) {
  console.error(`CANON mismatch: sha=${canonSha}, surahs=${data.surahs.length}, ayahs=${totalAyahs}`);
  process.exit(1);
}

console.log(`PASS raw SHA-256:   ${rawSha}`);
console.log(`PASS canon SHA-256: ${canonSha}`);
console.log(`PASS counts:        ${data.surahs.length} surahs, ${totalAyahs} verses`);

// Optional: compare against /tmp/ref-v3.json if downloaded
const refPath = process.env.TILAWA_REF_PATH || "/tmp/ref-v3.json";
if (fs.existsSync(refPath)) {
  const ref = JSON.parse(fs.readFileSync(refPath, "utf-8"));
  const tilawaCounts = new Map();
  if (Array.isArray(ref.ayahs)) {
    for (const entry of ref.ayahs) {
      const k = `${entry.s}:${entry.a}`;
      tilawaCounts.set(k, Array.isArray(entry.w) ? entry.w.length : 0);
    }
  }

  if (tilawaCounts.size === 0) {
    console.log(`INFO ref-v3.json present at ${refPath}, top keys: ${Object.keys(ref).join(", ")} (inspect structure for word-count comparison)`);
  } else {
    let matched = 0;
    const mismatches = [];
    for (const s of data.surahs) {
      const hasBism = s.n !== 1 && s.n !== 9;
      for (let i = 0; i < s.ayahs.length; i++) {
        const a = i + 1;
        const text = s.ayahs[i];
        let appCount = 0;
        if (hasBism && a === 1) {
          // ref-v3.json strips the 4-word Bismillah prefix from ayah 1 on surahs != 1 && != 9
          const toks = text.split(" ").filter(Boolean);
          appCount = toks.slice(4).filter(t => !MARK_RE.test(t)).length;
        } else {
          appCount = text.split(" ").filter(Boolean).filter(t => !MARK_RE.test(t)).length;
        }
        const k = `${s.n}:${a}`;
        const tCount = tilawaCounts.get(k);
        if (tCount === appCount) {
          matched++;
        } else {
          mismatches.push({ k, appCount, tilawaCount: tCount });
        }
      }
    }
    console.log(`REF-V3 word-count check: ${matched}/6236 matched, ${mismatches.length} mismatched`);
    if (mismatches.length > 0) {
      console.log("Sample mismatches:", mismatches.slice(0, 10));
    }
  }
} else {
  console.log(`INFO ${refPath} not present; skipped live ref-v3.json comparison.`);
}
