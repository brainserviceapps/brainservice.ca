// Turns each logo in /logos into small, fast-loading icon files (WebP + PNG)
// at build time. Upload full-size artwork to /logos and reference it from
// apps.json; nothing else needs resizing by hand.
import Image from "@11ty/eleventy-img";
import { readFile } from "node:fs/promises";

export default async function () {
  const apps = JSON.parse(await readFile(new URL("./apps.json", import.meta.url), "utf8"));
  const icons = {};
  for (const app of apps) {
    if (!app.logo) continue;
    icons[app.slug] = await Image(`./logos/${app.logo}`, {
      widths: [96, 192, 288],
      formats: ["webp", "png"],
      outputDir: "./_site/img/apps/",
      urlPath: "/img/apps/",
      filenameFormat: (id, src, width, format) => `${app.slug}-${width}.${format}`,
    });
  }
  return icons;
}
