<p align="center">
  <img src="assets/app-icon-192.png" width="80" height="80" alt="" />
</p>

<h1 align="center">CSE Resource Hub</h1>

<p align="center"><strong>B.Sc. in CSE · Fall 2022 · 16th Batch</strong></p>

<p align="center">
  <a href="https://academic-pdf-drive.vercel.app/"><strong>Open the library</strong></a>
  · <a href="https://drive.google.com/drive/folders/1a9IHrGTqGl4M7s4h52KSnGfhD2rAwR6Q">Browse the shared Drive</a>
</p>

A public study library for lecture notes, slides, books, diagrams, and recordings. It reads the shared Google Drive folder directly, so new uploads don’t require a code change or redeployment.

| 1st Year | 2nd Year | 3rd Year | Last Year |
| --- | --- | --- | --- |
| ![Programming notebook](assets/folders/year-1.webp) | ![Data structures and circuits](assets/folders/year-2.webp) | ![Network diagram](assets/folders/year-3.webp) | ![Project drawings](assets/folders/year-4.webp) |

## Using the library

| To… | Do this |
| --- | --- |
| **Find a file** | Browse the original folder structure or filter by **PDFs**, **Documents**, **Images**, or **Videos** to include files from subfolders. Search by filename, sort, or switch between grid and list views. |
| **Find the source folder** | Select the folder path shown on a filtered file card to open its original location. |
| **Preview a resource** | Open a file to preview it. Images, compatible video, and audio use the browser’s viewer; PDFs and unsupported media use the Google Drive viewer. |
| **Check library size** | The overview and folder summaries include nested files. Sizes reflect the bytes reported by Drive, not estimated ZIP sizes. |
| **See new uploads** | Use **Refresh** for an immediate check. While the page is visible, folder listings also refresh periodically. |
| **Install on your phone** | Select **Install app** below **Page visits**. The browser opens its install prompt or shows steps for Android Chrome and iPhone/iPad Safari. |

### Downloads

Select **Download folder**, then **Save ZIP**. The ZIP preserves the folder structure, including empty folders. Google Docs, Sheets, Slides, and Drawings are exported as PDF, XLSX, PPTX, and PNG where available. Drive shortcuts are saved as links, and failed archives don’t silently skip files.

In-memory ZIPs are limited to **128 MiB**. Larger folders can stream directly to disk in browsers with a save-file picker, such as desktop Chrome and Edge. If that option isn’t available or Drive blocks an export, use **Open in Google Drive → Download**.

### Offline and return visits

After the offline page has been saved on a connected visit, a failed navigation shows a branded offline page with **Try again**. Google Drive browsing, previews, and downloads still need an internet connection. Recent library totals and the main folder listing can appear immediately on return visits while Drive is checked in the background.

## Local setup

No framework or build step is required. From the repository root, run:

```sh
python3 -m http.server 5500
```

Open [127.0.0.1:5500](http://127.0.0.1:5500/) and use that same hostname and port in the API key’s website restrictions.

### Connect Google Drive

1. Set the shared root folder to **Anyone with the link → Viewer**. Check that the intended files and subfolders open without signing in.
2. Enable the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) and create a browser API key under [Credentials](https://console.cloud.google.com/apis/credentials).
3. Set **Application restrictions → Websites** to the origins you use and **API restrictions → Google Drive API**.
4. Set `GOOGLE_API_KEY`, `ROOT_FOLDER_ID`, and `ROOT_FOLDER_NAME` in [config.js](config.js). If your Drive link includes a resource key, set `ROOT_FOLDER_RESOURCE_KEY` too.

| Environment | Website referrers |
| --- | --- |
| Local | `http://127.0.0.1:5500` and `http://127.0.0.1:5500/*` |
| Vercel | `https://academic-pdf-drive.vercel.app` and `https://academic-pdf-drive.vercel.app/*` |

The browser API key is public by design. Keep its [website and API restrictions](https://docs.cloud.google.com/docs/authentication/api-keys#adding_restrictions) enabled. Don’t commit OAuth client secrets, private keys, or private files.

### Optional: enable live Page Visits

The **Page visits** panel uses Firebase Realtime Database. It counts each folder as a page, uses Bangladesh time for **Today**, and shows tabs active in the last two minutes. Drive browsing still works if Firebase is unavailable.

1. Point [firebase-config.js](firebase-config.js) at your Firebase web app and Realtime Database. The existing configuration uses `all-academic-pdf`.
2. Enable **Authentication → Sign-in method → Anonymous**.
3. Publish [database.rules.json](database.rules.json). If the database is shared with another app, merge the `resourceHubVisits` rules before deploying.

To publish only the database rules for the existing project, run `firebase deploy --only database --project all-academic-pdf`. The browser SDK bundle is included; only rebuild it after changing the SDK dependency or exports, with `npm ci` followed by `npm run build:firebase`.

## Deploy on Vercel

Import the repository using the **Other** framework preset, leave the build command unset, and serve the repository root. Add every custom or preview domain you use to your Drive API key’s allowed referrers.

| If you see… | Check… |
| --- | --- |
| **Drive unavailable** or HTTP 403 | Confirm the exact site origin is allowed on the key in [config.js](config.js) and the Drive API is enabled. |
| A missing file or folder | Check that it’s under the configured root and can be opened without signing in. Refresh after changing sharing permissions. |
| A failed media preview or ZIP | Drive may still be processing the file or may not allow the download. Try opening it directly in Drive. |

## Project files

| File | Purpose |
| --- | --- |
| [index.html](index.html) · [styles.css](styles.css) | Responsive library interface, dialogs, and theme |
| [app.js](app.js) · [drive-library.js](drive-library.js) | Drive browsing, nested filters, previews, and totals |
| [folder-download.js](folder-download.js) | Client-side folder ZIP creation |
| [install-app.js](install-app.js) · [manifest.webmanifest](manifest.webmanifest) | Home-screen installation |
| [offline.html](offline.html) · [sw.js](sw.js) | Offline navigation fallback |
| [page-visits.js](page-visits.js) · [database.rules.json](database.rules.json) | Firebase page views and presence |
| [assets/](assets/) | Cover images, app icons, and bundled libraries |

## Developer

**Md. Mueid Shahriar** · CSE-16th

[WhatsApp · 01712460423](https://wa.me/mueid?s=t) · [LinkedIn](https://www.linkedin.com/in/mueid16/) · [GitHub](https://github.com/MueidShahriar)

ZIP support uses [zip.js 2.25.1](https://github.com/gildas-lormeau/zip.js) under the [BSD-3-Clause license](assets/vendor/zip.LICENSE).
