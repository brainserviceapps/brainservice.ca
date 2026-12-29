#!/usr/bin/env node
// Keeps screenshots/<slug>/ in step with each app's store listing: the first
// three App Store iPhone screenshots, or Google Play's for Android-only apps.
// New apps get screenshots, and when a listing's screenshots change the new
// ones are downloaded. A folder you edit by hand is never overwritten.
//
//   npm run sync-screenshots              add new / update changed screenshots
//   npm run sync-screenshots -- --refresh re-download every app, hand edits too
//
// sync-apps runs this every time.

import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS_DIR = path.join(ROOT, "screenshots");
const PER_APP = 3;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const IMAGE = /\.(png|jpe?g|webp)$/i;

async function get(url, as = "text") {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: as === "bytes" ? "image/png,image/jpeg;q=0.9" : "*/*" } });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return as === "json" ? res.json() : as === "bytes" ? Buffer.from(await res.arrayBuffer()) : res.text();
}

function extFor(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return "png";
  if (b[0] === 0xff && b[1] === 0xd8) return "jpg";
  if (b.slice(8, 12).toString() === "WEBP") return "webp";
  return null;
}

async function appleShots(iosUrl) {
  const id = (iosUrl || "").match(/\/id(\d+)/)?.[1];
  if (!id) return [];
  for (const country of ["us", "ca"]) {
    const r = (await get(`https://itunes.apple.com/lookup?id=${id}&country=${country}`, "json")).results?.[0];
    const urls = r?.screenshotUrls?.length ? r.screenshotUrls : r?.ipadScreenshotUrls || [];
    // Ask Apple's image server for a large PNG instead of the 320px thumbnail.
    if (urls.length) return urls.map((u) => u.replace(/\/[^/]+$/, "/1290x0w.png"));
  }
  return [];
}

async function playShots(androidUrl) {
  const id = (androidUrl || "").match(/[?&]id=([\w.]+)/)?.[1];
  if (!id) return [];
  for (const gl of ["US", "CA"]) {
    const html = await get(`https://play.google.com/store/apps/details?id=${id}&hl=en&gl=${gl}`).catch(() => null);
    if (!html) continue;
    const found = [];
    for (const m of html.matchAll(/<img[^>]*>/g)) {
      const tag = m[0];
      const n = tag.match(/alt="Screenshot (\d+) of \d+"/)?.[1];
      const src = tag.match(/src="(https:\/\/play-lh\.googleusercontent\.com\/[^"=]+)/)?.[1];
      if (n && src && !found.some((f) => f.n === +n)) found.push({ n: +n, url: `${src}=w1290-rw`.replace(/-rw$/, "") });
    }
    if (found.length) return found.sort((a, b) => a.n - b.n).map((f) => f.url);
  }
  return [];
}

// Each folder the sync fills gets a .source.json recording which store images
// it came from and a fingerprint of each file it saved. On the next sync:
//   - the store's first screenshots changed  -> download the new ones
//   - a file no longer matches its fingerprint -> you edited the folder by hand,
//     so it is left alone from then on (delete .source.json to hand it back)
const sha = (b) => createHash("sha256").update(b).digest("hex");

async function folderState(dir) {
  const images = (await readdir(dir).catch(() => [])).filter((f) => IMAGE.test(f)).sort();
  const record = JSON.parse(await readFile(path.join(dir, ".source.json"), "utf8").catch(() => "null"));
  if (!images.length) return { images, record, handMade: false };
  if (!record) return { images, record, handMade: true };
  const saved = Object.keys(record.files || {}).sort();
  if (saved.join() !== images.join()) return { images, record, handMade: true };
  for (const f of images) {
    if (sha(await readFile(path.join(dir, f))) !== record.files[f]) return { images, record, handMade: true };
  }
  return { images, record, handMade: false };
}

export async function syncScreenshots({ refresh = false, log = console.log } = {}) {
  const apps = JSON.parse(await readFile(path.join(ROOT, "src/_data/apps.json"), "utf8"));
  const summary = { added: [], updated: [], handMade: [], missing: [] };
  for (const app of apps) {
    const dir = path.join(SHOTS_DIR, app.slug);
    const state = await folderState(dir);
    if (state.handMade && !refresh) { summary.handMade.push(app.name); continue; }
    let urls = await appleShots(app.ios).catch(() => []);
    let source = "App Store";
    if (!urls.length) { urls = await playShots(app.android).catch(() => []); source = "Google Play"; }
    if (!urls.length) { if (!state.images.length) summary.missing.push(app.name); continue; }
    const wanted = urls.slice(0, PER_APP);
    // Same store images as last time: nothing to do.
    if (!refresh && state.record && JSON.stringify(state.record.urls) === JSON.stringify(wanted)) continue;
    const files = [];
    for (const url of wanted) {
      const bytes = await get(url, "bytes").catch(() => null);
      if (!bytes || !extFor(bytes)) continue;
      // Store a web-sized copy (the build makes smaller versions from it).
      files.push(await sharp(bytes).resize({ width: 860, withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer());
    }
    if (!files.length) { if (!state.images.length) summary.missing.push(app.name); continue; }
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    const record = { source, urls: wanted, files: {} };
    for (const [i, bytes] of files.entries()) {
      const name = `${i + 1}.jpg`;
      await writeFile(path.join(dir, name), bytes);
      record.files[name] = sha(bytes);
    }
    await writeFile(path.join(dir, ".source.json"), JSON.stringify(record, null, 2) + "\n");
    (state.images.length ? summary.updated : summary.added).push(`${app.name} (${files.length} from ${source})`);
  }
  const list = (title, items) => items.length && log(`\n${title}\n${items.map((s) => `  • ${s}`).join("\n")}`);
  list("Screenshots added:", summary.added);
  list("Screenshots updated (the store listing changed):", summary.updated);
  list("Screenshots kept (edited by hand; delete .source.json in the folder to let the sync manage them again):", summary.handMade);
  list("No screenshots found (add images to screenshots/<slug>/ by hand):", summary.missing);
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const s = await syncScreenshots({ refresh: process.argv.includes("--refresh") });
  if (!s.added.length && !s.updated.length && !s.missing.length) console.log("\nScreenshots are up to date.");
}
