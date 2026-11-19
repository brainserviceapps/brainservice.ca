// Shared settings for every translation in this folder.
// Each file is named after its language code (fr.html, zh_TW.html, …) and is
// published at /terms-of-service-<code>.html, or /terms-of-service.html for English, matching the
// URLs the app store listings and apps already link to.
export default {
  layout: "layouts/legal.njk",
  doc: "terms",
  tags: ["legal"],
  eleventyComputed: {
    lang: (data) => data.page.fileSlug,
    permalink: (data) =>
      data.page.fileSlug === "en" ? "/terms-of-service.html" : `/terms-of-service-${data.page.fileSlug}.html`,
  },
};
