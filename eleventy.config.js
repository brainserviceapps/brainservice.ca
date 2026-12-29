import Image from "@11ty/eleventy-img";

export default function (eleventyConfig) {
  // ---------------------------------------------------------------------------
  // Static files copied straight to the output folder
  // ---------------------------------------------------------------------------
  eleventyConfig.addPassthroughCopy("src/css");
  eleventyConfig.addPassthroughCopy("src/js");
  eleventyConfig.addPassthroughCopy({ "src/static": "/" }); // CNAME, app-ads.txt, favicon
  eleventyConfig.addPassthroughCopy("logos"); // original uploads stay at /logos/*.png
  eleventyConfig.addPassthroughCopy({
    "node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2":
      "fonts/bricolage-grotesque.woff2",
  });

  eleventyConfig.addWatchTarget("logos/");
  eleventyConfig.addWatchTarget("screenshots/");

  // Safety net: these files must exist at the site root (brainservice.ca/<file>).
  // AdMob requires app-ads.txt, GitHub Pages needs CNAME, and the app store
  // listings and apps link to the legal pages. If any is missing or wrong,
  // fail the build so the deploy workflow stops and the live site is untouched.
  eleventyConfig.on("eleventy.after", async ({ dir, runMode }) => {
    if (runMode !== "build") return;
    const { readFile } = await import("node:fs/promises");
    const languages = JSON.parse(await readFile("./src/_data/languages.json", "utf8"));
    const hasHeading = (text) => /<h1[\s>]/.test(text);
    const required = {
      "app-ads.txt": (text) => /pub-\d+/.test(text),
      CNAME: (text) => text.trim() === "brainservice.ca",
      "delete-account-request.html": hasHeading,
      "tv-privacy-policy.html": hasHeading,
    };
    for (const { code } of languages) {
      const suffix = code === "en" ? "" : `-${code}`;
      required[`privacy-policy${suffix}.html`] = hasHeading;
      required[`terms-of-service${suffix}.html`] = hasHeading;
    }
    const problems = [];
    for (const [file, isValid] of Object.entries(required)) {
      const text = await readFile(`${dir.output}/${file}`, "utf8").catch(() => null);
      if (text === null || !isValid(text)) problems.push(file);
    }
    if (problems.length) {
      throw new Error(`Required root files missing or invalid: ${problems.join(", ")}`);
    }
    console.log(`[11ty] Verified ${Object.keys(required).length} required root files (app-ads.txt, CNAME, legal pages).`);
  });

  // ---------------------------------------------------------------------------
  // Filters
  // ---------------------------------------------------------------------------

  // Renders a <picture> for an app icon from the metadata built in _data/appIcons.js.
  eleventyConfig.addFilter("iconPicture", function (meta, alt, sizes, className = "") {
    if (!meta) return "";
    return Image.generateHTML(meta, {
      alt,
      sizes,
      class: className,
      loading: "lazy",
      decoding: "async",
    });
  });

  // Adds an id to every <h2> in a legal document and returns the table of contents.
  // Used by layouts/legal.njk so each translation gets section links automatically.
  eleventyConfig.addFilter("withToc", function (html) {
    const toc = [];
    let n = 0;
    const out = String(html).replace(/<h2>([\s\S]*?)<\/h2>/g, (_, inner) => {
      n += 1;
      const id = `section-${n}`;
      toc.push({ id, text: inner.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() });
      return `<h2 id="${id}">${inner}</h2>`;
    });
    return { html: out, toc };
  });

  // Finds the page in a collection for a given document + language.
  eleventyConfig.addFilter("legalPage", function (pages, doc, lang) {
    return (pages || []).find((p) => p.data.doc === doc && p.data.lang === lang);
  });

  // Filters the app list to one category, keeping the order from apps.json.
  eleventyConfig.addFilter("inCategory", function (apps, category) {
    return apps.filter((a) => a.category === category);
  });

  // Returns the first item in a list whose `key` equals `value`.
  eleventyConfig.addFilter("findBy", function (list, key, value) {
    return (list || []).find((item) => item[key] === value);
  });

  eleventyConfig.addFilter("isoDate", (d) => new Date(d).toISOString().slice(0, 10));

  return {
    dir: {
      input: "src",
      output: "_site",
      includes: "_includes",
      data: "_data",
    },
    templateFormats: ["njk", "html"],
    // Legal pages are plain .html files. Don't run them through a template
    // engine, so translated text can never be misread as template syntax.
    htmlTemplateEngine: false,
  };
}
