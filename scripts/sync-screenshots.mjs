#!/usr/bin/env node
// Downloads the first screenshots of each app from its store listing into
// screenshots/<slug>/ (App Store iPhone screenshots first, Google Play for
// Android-only apps). Apps whose folder already has images are skipped, so
// you can replace or reorder any app's screenshots by hand.
//
//   npm run sync-screenshots              fill in missing screenshots
//   npm run sync-screenshots -- --refresh replace every app's screenshots
//
// sync-apps runs this automatically after adding apps.

import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS_DIR = path.join(ROOT, "screenshots");
const PER_APP = 2;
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

export async function syncScreenshots({ refresh = false, log = console.log } = {}) {
  const apps = JSON.parse(await readFile(path.join(ROOT, "src/_data/apps.json"), "utf8"));
  const summary = { added: [], kept: [], missing: [] };
  for (const app of apps) {
    const dir = path.join(SHOTS_DIR, app.slug);
    const existing = (await readdir(dir).catch(() => [])).filter((f) => IMAGE.test(f));
    if (existing.length && !refresh) { summary.kept.push(app.name); continue; }
    let urls = await appleShots(app.ios).catch(() => []);
    let source = "App Store";
    if (!urls.length) { urls = await playShots(app.android).catch(() => []); source = "Google Play"; }
    const files = [];
    for (const url of urls) {
      if (files.length >= PER_APP) break;
      const bytes = await get(url, "bytes").catch(() => null);
      if (!bytes || !extFor(bytes)) continue;
      // Store a web-sized copy (the build makes smaller versions from it).
      files.push({ bytes: await sharp(bytes).resize({ width: 860, withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer(), ext: "jpg" });
    }
    if (!files.length) { summary.missing.push(app.name); continue; }
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    for (const [i, f] of files.entries()) await writeFile(path.join(dir, `${i + 1}.${f.ext}`), f.bytes);
    summary.added.push(`${app.name} (${files.length} from ${source})`);
  }
  if (summary.added.length) log(`\nScreenshots downloaded:\n${summary.added.map((s) => `  • ${s}`).join("\n")}`);
  if (summary.missing.length) log(`\nNo screenshots found (add images to screenshots/<slug>/ by hand):\n${summary.missing.map((s) => `  • ${s}`).join("\n")}`);
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const s = await syncScreenshots({ refresh: process.argv.includes("--refresh") });
  if (!s.added.length && !s.missing.length) console.log("Every app already has screenshots.");
}
