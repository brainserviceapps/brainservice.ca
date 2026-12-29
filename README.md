# brainservice.ca

The Brainservice Incorporated website, built with [Eleventy](https://www.11ty.dev/).

## Local development

```
npm install
npm start
```

Open the URL it prints (usually http://localhost:8080). Pages reload as you edit files in `src/`.

`npm run build` writes the finished site to `_site/`. You don't need to run it before deploying, because GitHub builds the site itself.

## Where things live

| What | File |
| --- | --- |
| Company name, email, tagline | `src/_data/site.json` |
| App list (names, descriptions, store links, category) | `src/_data/apps.json` |
| App categories | `src/_data/categories.json` |
| App icons (full-size uploads; resized automatically at build) | `logos/` |
| App screenshots, shown on the Apps page in filename order | `screenshots/<app-slug>/` |
| Top navigation | `src/_data/nav.json` |
| Home, Apps, Contact, Account deletion pages | `src/index.njk`, `src/apps.njk`, `src/contact.njk`, `src/delete-account-request.njk` |
| Privacy Policy, one file per language | `src/privacy-policy/<code>.html` |
| Terms of Service, one file per language | `src/terms-of-service/<code>.html` |
| Language names for the language menu | `src/_data/languages.json` |
| Shared header, footer, page layouts | `src/_includes/` |
| Styles / scripts | `src/css/style.css`, `src/js/site.js` |
| CNAME, app-ads.txt, favicon (copied as-is) | `src/static/` |

`src/static/app-ads.txt` is published at https://brainservice.ca/app-ads.txt and is required by AdMob. If it is missing or invalid, the build fails, so a deploy can't remove it.

The published URLs are unchanged from the old site, for example `/privacy-policy-fr.html` and `/terms-of-service-zh_TW.html`. The app stores and the apps link to these.

## Updating the app list from the stores

```
npm run sync-apps -- --dry   # preview
npm run sync-apps            # apply
```

This reads the Brainservice developer pages on the App Store and Google Play, then updates `src/_data/apps.json`:

- adds new apps, newest first, and downloads their icons into `logos/`
- adds a store link when an existing app launches on the other store
- picks up renames when the App Store title changes
- keeps hand-written names, descriptions and categories, and only reports where they differ from the store

- keeps each app's first three store screenshots up to date: new apps get them, and when you change a listing's screenshots the new ones are downloaded (`npm run sync-screenshots` does just this step). If you replace an app's screenshots by hand, the sync leaves that folder alone; delete its `.source.json` to hand it back
- adds a **Google TV** badge when the Play listing has 16:9 TV screenshots, and an **Apple TV** badge when the App Store lists Apple TV support. To badge an app by hand, add `"tv": ["google"]` (or `"apple"`) to it in `apps.json`; the sync never removes a badge.

New apps get their category and description from the store. Review both before deploying.

## Editing a legal page

Edit the text in `src/privacy-policy/<code>.html` or `src/terms-of-service/<code>.html`. The `title` and `updated` lines at the top fill the page heading. The table of contents is built from the `<h2>` headings.

To add a language, add `<code>.html` to both folders and an entry to `src/_data/languages.json`.

## Deploying

Pushing to `main` runs `.github/workflows/deploy.yml`, which builds the site and publishes it to GitHub Pages.

One-time setup: in the repo's **Settings → Pages**, set **Source** to **GitHub Actions**.
