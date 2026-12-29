#!/usr/bin/env node
// Syncs src/_data/apps.json with the Brainservice developer pages on the
// App Store and Google Play.
//
//   npm run sync-apps            update apps.json (and download new icons)
//   npm run sync-apps -- --dry   show what would change without writing
//
// What it does:
//   • Adds apps that are on either store but not on the site (newest first),
//     with name, description, category and icon taken from the store.
//   • Fills in a missing App Store / Google Play link when an existing app
//     launches on the other store, and refreshes store URLs.
//   • Detects renamed apps (e.g. "Blacklist!" → "Buzz Words") and updates
//     the name, slug and icon.
//   • Never deletes apps, and never overwrites hand-written descriptions,
//     categories or icons of existing apps. Apps that disappear from a store
//     are only reported.

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { syncScreenshots } from "./sync-screenshots.mjs";

const APPLE_DEVELOPER_ID = "1876578822"; // apps.apple.com/developer/brainservice-incorporated/id1876578822
const APPLE_COUNTRIES = ["us", "ca"];
const PLAY_DEVELOPER = "Brainservice Apps"; // play.google.com/store/apps/developer?id=Brainservice+Apps

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APPS_FILE = path.join(ROOT, "src/_data/apps.json");
const LOGOS_DIR = path.join(ROOT, "logos");
const DRY = process.argv.includes("--dry") || process.argv.includes("--dry-run");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function get(url, as = "text") {
  const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return as === "json" ? res.json() : as === "bytes" ? Buffer.from(await res.arrayBuffer()) : res.text();
}

const words = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
const slugify = (s) => words(s.split(/[:\-–—!]/)[0]).join("-") || words(s).join("-");
const compact = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

function similarity(a, b) {
  const A = new Set(words(a)), B = new Set(words(b));
  const inter = [...A].filter((w) => B.has(w)).length;
  return inter / (new Set([...A, ...B]).size || 1);
}

// Strict: one title's words contain the other's, or they mostly overlap.
// Used to pair an app across stores. "Price Cruncher" ≈ "Price Cruncher - Price Compare",
// but "Gridlocked: Basketball Trivia" ≠ "Gridlocked: Hockey Trivia".
function sameApp(a, b) {
  const A = words(a), B = new Set(words(b));
  const contained = A.every((w) => B.has(w)) || [...B].every((w) => A.includes(w));
  return contained || similarity(a, b) > 0.6;
}

// Loose: same first word or half the words shared. If a store title fails even
// this against the site name, the app has been renamed.
function stillResembles(a, b) {
  const wa = words(a), wb = words(b);
  return (wa[0] && wa[0] === wb[0]) || similarity(a, b) >= 0.5;
}

const appleIdOf = (url) => (url || "").match(/\/id(\d+)/)?.[1] || "";
const playIdOf = (url) => (url || "").match(/[?&]id=([\w.]+)/)?.[1] || "";

function sentence(text, max = 180) {
  const t = (text || "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  const first = t.match(/^.+?[.!?](\s|$)/)?.[0].trim() || t;
  const s = first.length > max ? first.slice(0, max).replace(/\s+\S*$/, "") + "…" : first;
  return /[.!?…]$/.test(s) ? s : s + ".";
}

function categoryFor(appleGenre = "", playCategory = "") {
  const g = `${appleGenre} ${playCategory}`.toUpperCase();
  if (/GAME/.test(g)) return "games";
  if (/EDUCATION|HEALTH|FITNESS|PARENTING|LIFESTYLE|KIDS|MEDICAL|FAMILY/.test(g)) return "family";
  if (/FINANCE|BUSINESS|PRODUCTIVITY|SHOPPING|UTILIT|TOOLS|REFERENCE/.test(g)) return "money";
  return "games";
}

function extFor(bytes) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "jpg";
  if (bytes.slice(8, 12).toString() === "WEBP") return "webp";
  return "png";
}

// ---------------------------------------------------------------------------
// Store readers
// ---------------------------------------------------------------------------

async function readAppleApps() {
  const byId = new Map();
  for (const country of APPLE_COUNTRIES) {
    const data = await get(
      `https://itunes.apple.com/lookup?id=${APPLE_DEVELOPER_ID}&entity=software&limit=200&country=${country}`,
      "json"
    );
    for (const r of data.results || []) {
      if (r.wrapperType !== "software" || byId.has(String(r.trackId))) continue;
      byId.set(String(r.trackId), {
        id: String(r.trackId),
        name: r.trackName,
        // Short link without the name or country, so it survives renames.
        url: `https://apps.apple.com/app/id${r.trackId}`,
        icon: (r.artworkUrl512 || "").replace(/\/[^/]+\.(jpg|png)$/, "/512x512bb.png"),
        genre: r.primaryGenreName || "",
        tv: (r.supportedDevices || []).some((d) => /AppleTV/i.test(d)) || (r.appletvScreenshotUrls || []).length > 0,
        description: r.description || "",
        released: r.releaseDate || "",
      });
    }
  }
  return [...byId.values()];
}

// Google TV: TV screenshots are landscape 16:9 (1280x720 and up), which
// phone and tablet screenshots aren't. The listing page
// doesn't label screenshots by device, so each one's real size is read from
// the first bytes of the full-size image.
function imageSize(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.slice(0, 4).toString() === "RIFF" && b.slice(12, 16).toString() === "VP8X")
    return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length; ) {
      const marker = b[i + 1], len = b.readUInt16BE(i + 2);
      if (marker === 0xc0 || marker === 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
      i += 2 + len;
    }
  }
  return null;
}

async function hasTvScreenshots(page) {
  const urls = new Map();
  for (const m of page.matchAll(/<img[^>]*alt="Screenshot (\d+) of \d+"[^>]*>/g)) {
    const src = m[0].match(/src="(https:\/\/play-lh\.googleusercontent\.com\/[^"=]+)/)?.[1];
    if (src && !urls.has(+m[1])) urls.set(+m[1], src);
  }
  // TV screenshots usually come last, so check from the end.
  for (const n of [...urls.keys()].sort((a, b) => b - a)) {
    const res = await fetch(`${urls.get(n)}=s0`, { headers: { "User-Agent": UA, Accept: "image/png", Range: "bytes=0-65535" } }).catch(() => null);
    if (!res?.ok) continue;
    const size = imageSize(Buffer.from(await res.arrayBuffer()));
    if (size && size[0] >= 1280 && size[0] * 9 === size[1] * 16) return true;
  }
  return false;
}

// Some apps aren't offered in every country (Buzz Words isn't in the US),
// so the developer page and each listing are read from each of these.
const PLAY_COUNTRIES = ["US", "CA"];

async function readPlayApps() {
  const ids = new Set();
  for (const gl of PLAY_COUNTRIES) {
    const html = await get(
      `https://play.google.com/store/apps/developer?id=${encodeURIComponent(PLAY_DEVELOPER).replace(/%20/g, "+")}&hl=en&gl=${gl}`
    );
    for (const m of html.matchAll(/\/store\/apps\/details\?id=([\w.]+)/g)) ids.add(m[1]);
  }
  const apps = [];
  for (const id of ids) {
    let page = null;
    for (const gl of PLAY_COUNTRIES) {
      page = await get(`https://play.google.com/store/apps/details?id=${id}&hl=en&gl=${gl}`).catch(() => null);
      if (page) break;
    }
    if (!page) continue;
    let info = null;
    for (const m of page.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
      try {
        const j = JSON.parse(m[1]);
        if (j["@type"] === "SoftwareApplication") info = j;
      } catch {}
    }
    // The developer page can also show other developers' apps; keep ours only.
    if (!info || info.author?.name !== PLAY_DEVELOPER) continue;
    apps.push({
      id,
      name: info.name,
      url: `https://play.google.com/store/apps/details?id=${id}`,
      icon: info.image ? `${info.image}=s512` : "",
      genre: info.applicationCategory || "",
      description: info.description || "",
      tv: await hasTvScreenshots(page),
    });
  }
  return apps;
}

// ---------------------------------------------------------------------------
// Merge
// ---------------------------------------------------------------------------

async function downloadIcon(url, slug) {
  if (!url) return "";
  const bytes = await get(url, "bytes");
  const file = `${slug}.${extFor(bytes)}`;
  if (!DRY) await writeFile(path.join(LOGOS_DIR, file), bytes);
  return file;
}

const apps = JSON.parse(await readFile(APPS_FILE, "utf8"));
const log = { added: [], linked: [], renamed: [], maybeRenamed: [], urls: [], missing: [], names: [], tv: [] };

console.log("Reading App Store…");
const apple = await readAppleApps();
console.log(`  ${apple.length} apps`);
console.log("Reading Google Play…");
const play = await readPlayApps();
console.log(`  ${play.length} apps`);

if (!apple.length || !play.length) {
  console.error("\nOne of the stores returned no apps, which usually means the page format changed. Nothing was written.");
  process.exit(1);
}

const matchedApple = new Set(), matchedPlay = new Set();
const storeNames = new Map(); // app -> { apple, play }

// 1. Match existing apps by store ID.
for (const app of apps) {
  const a = apple.find((x) => x.id === appleIdOf(app.ios));
  const p = play.find((x) => x.id === playIdOf(app.android));
  if (app.ios && !a) log.missing.push(`${app.name}: not found on the App Store`);
  if (app.android && !p) log.missing.push(`${app.name}: not found on Google Play`);
  if (a) { matchedApple.add(a.id); if (a.url !== app.ios) { log.urls.push(`${app.name}: App Store URL updated`); app.ios = a.url; } }
  if (p) { matchedPlay.add(p.id); if (p.url !== app.android) { log.urls.push(`${app.name}: Google Play URL updated`); app.android = p.url; } }
  storeNames.set(app, { apple: a, play: p });
}

// 2. Attach store apps to existing apps that don't list that store yet.
function attach(storeApp, platform) {
  const key = platform === "ios" ? "ios" : "android";
  const tail = compact(storeApp.id.replace(/^ca\.brainservice\./, ""));
  const candidate = apps.find((app) => {
    if (app[key]) return false;
    const slugWords = app.slug.split("-");
    const slugVariants = [compact(app.slug), compact([...slugWords].reverse().join("")), compact((app.logo || "").replace(/\.\w+$/, ""))];
    return (platform === "android" && slugVariants.includes(tail)) || sameApp(app.name, storeApp.name);
  });
  if (!candidate) return false;
  candidate[key] = storeApp.url;
  storeNames.get(candidate)[platform === "ios" ? "apple" : "play"] = storeApp;
  log.linked.push(`${candidate.name}: added ${platform === "ios" ? "App Store" : "Google Play"} link`);
  return true;
}
for (const a of apple) if (!matchedApple.has(a.id) && attach(a, "ios")) matchedApple.add(a.id);
for (const p of play) if (!matchedPlay.has(p.id) && attach(p, "android")) matchedPlay.add(p.id);

// 3. Detect renames. Only the App Store title is trusted for this: Google Play
// titles are often keyword titles ("Basketball Trivia Grid Puzzle" for
// Gridlocked), so a different Play title is reported, never applied.
for (const app of apps) {
  const { apple: a, play: p } = storeNames.get(app) || {};
  if (a && !stillResembles(app.name, a.name)) {
    const old = app.name;
    app.name = a.name;
    app.slug = slugify(app.name);
    app.logo = await downloadIcon(a.icon, app.slug);
    log.renamed.push(`${old} → ${app.name} (new icon downloaded; check the description still fits)`);
  } else if (!a && p && !stillResembles(app.name, p.name)) {
    log.maybeRenamed.push(`${app.name}  (Google Play title: ${p.name})`);
  } else if ((a && a.name !== app.name) || (p && p.name !== app.name)) {
    log.names.push(`${app.name}  (store: ${[...new Set([a?.name, p?.name].filter(Boolean))].join(" / ")})`);
  }
}

// 3b. TV badges: add "google" / "apple" when the store shows TV support.
// Badges set by hand in apps.json are never removed.
function addTv(app, a, p) {
  const tv = new Set(app.tv || []);
  const before = tv.size;
  if (p?.tv) tv.add("google");
  if (a?.tv) tv.add("apple");
  if (tv.size === before) return;
  app.tv = [...tv].sort();
  return true;
}
for (const app of apps) {
  const { apple: a, play: p } = storeNames.get(app) || {};
  const had = new Set(app.tv || []);
  if (addTv(app, a, p)) log.tv.push(`${app.name}: ${app.tv.filter((t) => !had.has(t)).map((t) => (t === "google" ? "Google TV" : "Apple TV")).join(", ")}`);
}

// 4. Anything left is a new app. Pair iOS and Android versions by name.
const newApps = [];
const leftoverPlay = play.filter((p) => !matchedPlay.has(p.id));
for (const a of apple.filter((x) => !matchedApple.has(x.id)).sort((x, y) => y.released.localeCompare(x.released))) {
  const pi = leftoverPlay.findIndex((p) => sameApp(a.name, p.name));
  const p = pi >= 0 ? leftoverPlay.splice(pi, 1)[0] : null;
  newApps.push({ a, p });
}
for (const p of leftoverPlay) newApps.push({ a: null, p });

const added = [];
for (const { a, p } of newApps) {
  const name = p?.name || a.name;
  let slug = slugify(name);
  while (apps.some((x) => x.slug === slug) || added.some((x) => x.slug === slug)) slug += "-app";
  const entry = {
    slug,
    name,
    category: categoryFor(a?.genre, p?.genre),
    logo: await downloadIcon(a?.icon || p?.icon, slug),
    description: sentence(p?.description || a?.description),
    ios: a?.url || "",
    android: p?.url || "",
  };
  if (addTv(entry, a, p)) log.tv.push(`${name}: ${entry.tv.map((t) => (t === "google" ? "Google TV" : "Apple TV")).join(", ")}`);
  added.push(entry);
  log.added.push(`${name} [${entry.category}] ${[a && "App Store", p && "Google Play"].filter(Boolean).join(" + ")}`);
}
apps.unshift(...added);

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

const section = (title, items) => items.length && console.log(`\n${title}\n${items.map((i) => `  • ${i}`).join("\n")}`);
section("New apps added:", log.added);
section("Store links added:", log.linked);
section("Renamed:", log.renamed);
section("TV badges added (from TV-sized store screenshots):", log.tv);
section("Store URLs refreshed:", log.urls);
section("Not found (left on the site; remove by hand if retired):", log.missing);
section("Google Play title looks different (kept the site name, check by hand):", log.maybeRenamed);
section("Site name differs from store title (kept the site name):", log.names);

const changed = log.added.length + log.linked.length + log.renamed.length + log.urls.length + log.tv.length;
if (!changed) console.log("\napps.json is already up to date.");
else if (DRY) console.log("\nDry run: nothing written.");
else {
  await writeFile(APPS_FILE, JSON.stringify(apps, null, 2) + "\n");
  console.log(`\nUpdated src/_data/apps.json${log.added.length || log.renamed.length ? " and downloaded icons to logos/" : ""}.`);
}
// New apps (and any app without screenshots) get their first store screenshots.
if (!DRY) await syncScreenshots();
