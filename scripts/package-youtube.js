#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [a.replace(/^--/, ''), true];
  })
);

const slug = args.slug;
if (!slug) {
  console.error('Usage: node scripts/package-youtube.js --slug=<slug>');
  process.exit(1);
}

// YouTube READY gate (2026-10-28): the upload bundle is built only from a pack that passed lint-titles.js --pack —
// never "TODO" titles, a scaffold description, cut-off chapter labels or a rolling raw VTT (Margery Kempe, TFS).
// The film is never affected. --allow-unready="<the operator's reason>" packages anyway and says so on every line.
const { lintPack } = require('./lib/title-lint');
const pack = lintPack(slug, ROOT);
const allowUnready = typeof args['allow-unready'] === 'string' && args['allow-unready'].trim();
if (pack.status !== 'READY') {
  console.error(`\n❌ YouTube NOT READY — ${slug} (${pack.errors.length} problem(s)):`);
  for (const e of pack.errors) console.error(`   ✗ ${e}`);
  if (!allowUnready) {
    console.error(`\n   Fix the pack, then: node scripts/lint-titles.js --slug=${slug} --pack`);
    console.error(`   (only the operator may package it anyway: --allow-unready="<reason>")`);
    process.exit(3);
  }
  console.warn(`\n⚠ packaging an UNREADY pack on the operator's reason: "${allowUnready}"`);
}

// Upload pace (operator policy 2026-11-23: ≤ 1 per day, ≤ 7 per week — scripts/lib/upload-pace.js). A second bundle on
// a day that already has an upload is refused; --operator-approved="<reason>" packages anyway and is printed.
const UP = require('./lib/upload-pace');
const pace = UP.check({ root: ROOT, slug });
const paceOverride = typeof args['operator-approved'] === 'string' && args['operator-approved'].trim();
if (!pace.ok) {
  console.error(`\n❌ upload pace — ${pace.reasons.join('; ')}`);
  if (!paceOverride) {
    console.error(`   package it on the next free day (node scripts/upload-pace.js --check), or the operator: --operator-approved="<reason>"`);
    process.exit(4);
  }
  console.warn(`\n⚠ packaging over the upload-pace policy on the operator's reason: "${paceOverride}"`);
} else console.log(`✓ upload pace: ${pace.day.length} upload(s) today, ${pace.week.length} in the trailing 7 days (≤ ${pace.policy.maxPerDay} / day, ≤ ${pace.policy.maxPerWeek} / week)`);

const outDir = path.join(ROOT, 'out', slug);
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

console.log(`\n📦 PACKAGING YOUTUBE BUNDLE: ${slug} -> out/${slug}/\n`);

// 1. Video
const srcMp4 = path.join(ROOT, 'out', `${slug}.mp4`);
const dstMp4 = path.join(outDir, `${slug}.mp4`);
const dstVideoMp4 = path.join(outDir, 'video.mp4');

if (fs.existsSync(srcMp4)) {
  try {
    if (!fs.existsSync(dstMp4)) fs.linkSync(srcMp4, dstMp4);
  } catch {
    fs.copyFileSync(srcMp4, dstMp4);
  }
  try {
    if (!fs.existsSync(dstVideoMp4)) fs.linkSync(srcMp4, dstVideoMp4);
  } catch {
    fs.copyFileSync(srcMp4, dstVideoMp4);
  }
  console.log(`  ✅ Video: ${path.relative(ROOT, dstMp4)}`);
} else {
  console.warn(`  ⚠️ MP4 not found at ${srcMp4}`);
}

// 2. Thumbnail
const srcThumb = path.join(ROOT, 'out', `thumbnail-${slug}.png`);
const dstThumbPng = path.join(outDir, 'thumbnail.png');
const dstThumbNamedPng = path.join(outDir, `thumbnail-${slug}.png`);
const dstThumbJpg = path.join(outDir, 'thumbnail.jpg');

if (fs.existsSync(srcThumb)) {
  fs.copyFileSync(srcThumb, dstThumbPng);
  fs.copyFileSync(srcThumb, dstThumbNamedPng);
  spawnSync('ffmpeg', ['-y', '-i', srcThumb, '-q:v', '2', dstThumbJpg], { stdio: 'ignore' });
  console.log(`  ✅ Thumbnail: thumbnail.png & thumbnail.jpg`);
} else {
  console.warn(`  ⚠️ Thumbnail not found at ${srcThumb}`);
}

// 3. Captions — the clean VTT is the ONE caption file (uploaded to YouTube "with timing"). No SRT, no second
// copy, and never the raw word-timed VTT under the clean name: make-book writes public/captions/<slug>.clean.vtt.
const srcVtt = path.join(ROOT, 'public', 'captions', `${slug}.clean.vtt`);

const vttCheck = fs.existsSync(srcVtt) ? require('./lib/vtt-validate').validateUploadVttFile(srcVtt) : null;
if (vttCheck && !vttCheck.ok) {
  // never hand over a caption file YouTube rejects / shows twice, even on --allow-unready
  console.error(`  ❌ ${slug}.clean.vtt is not an upload file — NOT packaged:\n     ${vttCheck.errors.join('\n     ')}`);
  console.error(`     fix: node scripts/clean-vtt.js public/captions/${slug}.vtt public/captions/${slug}.clean.vtt`);
} else if (vttCheck) {
  fs.copyFileSync(srcVtt, path.join(outDir, `${slug}.clean.vtt`));
  console.log(`  ✅ Captions: ${slug}.clean.vtt (the only caption file — upload this one)`);
} else {
  console.warn(`  ⚠️ public/captions/${slug}.clean.vtt not found — no caption file packaged (the raw word-timed VTT is not an upload file; make-book writes the clean one)`);
}

// 4. Metadata docs
const metaPath = path.join(ROOT, 'books', slug, 'youtube-meta.json');
const guidePath = path.join(ROOT, 'books', slug, 'youtube.md');

if (fs.existsSync(metaPath)) {
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  fs.copyFileSync(metaPath, path.join(outDir, 'youtube-meta.json'));

  const primaryTitle = (meta.titles && meta.titles[0]) || meta.title || slug;
  fs.writeFileSync(path.join(outDir, 'title.txt'), primaryTitle.trim() + '\n', 'utf8');
  fs.writeFileSync(path.join(outDir, 'description.txt'), (meta.description || '').trim() + '\n', 'utf8');
  fs.writeFileSync(path.join(outDir, 'tags.txt'), (meta.tags || []).join(', ') + '\n', 'utf8');

  if (meta.chapters && meta.chapters.length) {
    const chText = meta.chapters.map((c) => {
      const m = Math.floor(c.t / 60);
      const s = String(c.t % 60).padStart(2, '0');
      return `${m}:${s} ${c.label}`;
    }).join('\n');
    fs.writeFileSync(path.join(outDir, 'chapters.txt'), chText + '\n', 'utf8');
  }
  console.log(`  ✅ YouTube Metadata: title.txt, description.txt, tags.txt, chapters.txt, youtube-meta.json`);
}

if (fs.existsSync(guidePath)) {
  fs.copyFileSync(guidePath, path.join(outDir, 'youtube.md'));
  console.log(`  ✅ Guide: youtube.md`);
}

// Phase 6D (2026-12-02): this film's YPP dossier (what it made for itself) rides with the upload — read-only, never a block
try {
  const D = require('./export-ypp-dossier');
  const rec = D.record(slug);
  if (!rec.missing) {
    fs.writeFileSync(path.join(outDir, 'ypp-dossier.md'), D.md([rec], D.channel([rec])), 'utf8');
    fs.writeFileSync(path.join(outDir, 'ypp-dossier.json'), JSON.stringify(rec, null, 2) + '\n', 'utf8');
    console.log(`  ✅ YPP dossier: ypp-dossier.md / .json`);
  }
} catch (e) {
  console.warn(`  ⚠ YPP dossier not written (${String(e.message || e).slice(0, 120)}) — node scripts/export-ypp-dossier.js --slugs=${slug}`);
}

console.log(`\n🎉 BUNDLE READY IN: ${path.relative(ROOT, outDir)}/`);
console.log(`   on upload: tick "Altered content: Yes" (synthetic narration), then record it: node scripts/upload-pace.js --record --slug=${slug}\n`);
fs.readdirSync(outDir).forEach((f) => {
  const stat = fs.statSync(path.join(outDir, f));
  const sz = stat.size > 1e6 ? `${(stat.size / 1e6).toFixed(1)} MB` : `${(stat.size / 1e3).toFixed(1)} KB`;
  console.log(`   📄 ${f.padEnd(35)} ${sz}`);
});
