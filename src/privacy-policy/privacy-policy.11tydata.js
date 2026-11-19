// Shared settings for every translation in this folder.
// Each file is named after its language code (fr.html, zh_TW.html, …) and is
// published at /privacy-policy-<code>.html, or /privacy-policy.html for English, matching the
// URLs the app store listings and apps already link to.
export default {
  layout: "layouts/legal.njk",
  doc: "privacy",
  tags: ["legal"],
  eleventyComputed: {
    lang: (data) => data.page.fileSlug,
    permalink: (data) =>
      data.page.fileSlug === "en" ? "/privacy-policy.html" : `/privacy-policy-${data.page.fileSlug}.html`,
  },
};
