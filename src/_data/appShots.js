// Screenshots for the Apps page, from screenshots/<slug>/ (filled by
// `npm run sync-screenshots`, or by hand: images are shown in name order).
// Each is resized at build time into small WebP/JPEG files.
import Image from "@11ty/eleventy-img";
import { readdir, readFile } from "node:fs/promises";

export default async function () {
  const apps = JSON.parse(await readFile(new URL("./apps.json", import.meta.url), "utf8"));
  const shots = {};
  for (const app of apps) {
    const dir = `./screenshots/${app.slug}`;
    const files = (await readdir(dir).catch(() => []))
      .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
      .sort();
    shots[app.slug] = [];
    for (const [i, file] of files.entries()) {
      const meta = await Image(`${dir}/${file}`, {
        widths: [180, 360, 860],
        formats: ["webp", "jpeg"],
        outputDir: "./_site/img/shots/",
        urlPath: "/img/shots/",
        filenameFormat: (id, src, width, format) => `${app.slug}-${i + 1}-${width}.${format}`,
      });
      const large = meta.webp[meta.webp.length - 1];
      shots[app.slug].push({ meta, full: large.url, width: large.width, height: large.height });
    }
  }
  return shots;
}
