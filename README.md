# CSE Resource Hub

**A public study library for B.Sc. in CSE · Fall 2022 · 16th Batch.**

Browse lecture notes, slides, books, diagrams and recordings in the same folder structure used in Google Drive. The site reads Drive directly, so routine uploads do not require a code change or redeployment.

[Open the website](https://academic-pdf-drive.vercel.app/) · [Browse the shared Drive folder](https://drive.google.com/drive/folders/1a9IHrGTqGl4M7s4h52KSnGfhD2rAwR6Q)

| 1st Year | 2nd Year | 3rd Year | Last Year |
| --- | --- | --- | --- |
| ![Programming notebook](assets/folders/year-1.webp) | ![Data structures and circuits](assets/folders/year-2.webp) | ![Network diagram](assets/folders/year-3.webp) | ![Project drawings](assets/folders/year-4.webp) |

## Using the library

| Need | How it works |
| --- | --- |
| Find a resource | Open a folder, then search by filename, filter by type, or switch between grid and list views. |
| Preview a file | PDFs open in the Drive viewer; images open as images; supported videos and audio use browser playback controls. If native playback fails, the viewer falls back to Drive. |
| See how much is available | The overview counts all visible files and folders under the shared root. Folder cards show their nested file count and size. Size totals use the bytes reported by Drive, not estimated ZIP sizes. |
| Download a folder | Select **Download folder**, wait for the ZIP, then select **Save ZIP**. The archive preserves nested folders, including empty ones. |
| See a recent upload | Keep the page open: it checks the active folder about once a minute while visible. Use the refresh button for an immediate check of that folder. |
| See page activity | The **Page visits** panel shows views for the current folder, views across the website, today's views, and recently active tabs from Firebase Realtime Database. |

Temporary in-memory archives are limited to **128 MB** to protect phone memory. Larger folders can stream directly to a ZIP on disk in browsers with a save-file picker, such as desktop Chrome and Edge. On browsers without a save-file picker, or when Drive won’t export a file, choose **Open in Google Drive** and select **Download** there. Google Docs, Sheets, Slides and Drawings are exported as PDF, XLSX, PPTX and PNG when available. A Drive shortcut is archived as a link, not a copy of its target. The site does not silently omit files from a failed ZIP.

## Run locally

No framework, installation or build step is required. Serve the project over HTTP:

```sh
python3 -m http.server 5500
```

Open [127.0.0.1:5500](http://127.0.0.1:5500/). Use the same local hostname and port you allow on the API key.

### Connect Google Drive

1. Set the root Drive folder’s **General access** to **Anyone with the link → Viewer**. Check that intended subfolders and files are accessible without signing in.
2. Enable **Google Drive API** in [Google Cloud Console](https://console.cloud.google.com/apis/library/drive.googleapis.com), then create a **browser API key** under [Credentials](https://console.cloud.google.com/apis/credentials).
3. Under **Application restrictions → Websites**, allow the site origins listed below. Under **API restrictions**, allow only **Google Drive API**.
4. Set `GOOGLE_API_KEY`, `ROOT_FOLDER_ID` and `ROOT_FOLDER_NAME` in [config.js](config.js). If your folder link includes a `resourcekey`, also set `ROOT_FOLDER_RESOURCE_KEY`.

| Environment | Allowed website referrers |
| --- | --- |
| Local | `http://127.0.0.1:5500` and `http://127.0.0.1:5500/*` |
| Vercel production | `https://academic-pdf-drive.vercel.app` and `https://academic-pdf-drive.vercel.app/*` |

The browser API key is visible to visitors. Keep its restrictions enabled and do not put OAuth client secrets, private keys or restricted files in this static project. [Google Cloud API key documentation](https://docs.cloud.google.com/docs/authentication/api-keys#adding_restrictions)

## Deploy on Vercel

Import the repository with the **Other** framework preset, no build command, and the repository root as the output directory. Vercel serves the files directly. If you use another custom or preview domain, allow that exact origin on the Google key before expecting Drive to load on it.

| Symptom | What to check |
| --- | --- |
| Works locally, but Vercel shows **Drive unavailable** | Open the Network tab and check the request to `www.googleapis.com/drive/v3/files`. For a `403`, verify that the deployed origin is allowed on the same API key served by Vercel and that Drive API is enabled. |
| A public folder or file doesn’t show up | Verify that the item is under the configured root and can be opened in a private window without signing in. Use the refresh button after changing Drive sharing. |
| A video has no preview or a ZIP fails | Drive may still be processing the file, the browser may not support its codec, or the owner may have disabled downloads. Try **Open in Drive**. |

### Enable live Page Visits

Page Visits uses **Firebase Realtime Database** in `all-academic-pdf`. Its database URL is set in [firebase-config.js](firebase-config.js). Enable **Anonymous** in Firebase Console → **Authentication → Sign-in method**, then publish [database.rules.json](database.rules.json) to the default Realtime Database. The rules allow read-only public totals, limited counter increments, and per-visitor presence writes. If deploying against a database with other apps' data, merge the `resourceHubVisits` rules rather than replacing unrelated rules.

For a new setup, sign in to the Firebase CLI and run `firebase deploy --only database --project all-academic-pdf`. The browser SDK is already bundled for static hosting. If you change the SDK dependency or its exports, rebuild it with `npm ci` followed by `npm run build:firebase`.

The counter treats each opened folder as a page, uses Bangladesh time for **Today**, and estimates online tabs from activity in the last two minutes. It does not need Google Analytics or Vercel environment variables. If Firebase is unavailable, the Drive library still works independently.

## Project layout

```text
index.html         Library interface and dialogs
styles.css         Responsive purple-and-white theme
app.js             Browsing, filters, previews and refresh
drive-library.js   Drive API, pagination and recursive totals
folder-download.js Client-side folder ZIP creation
page-visits.js     Page views and online presence updates
firebase-config.js Firebase web app and database endpoint
database.rules.json Anonymous counter and presence rules
config.js          Browser key and shared root settings
assets/            WebP covers and the bundled ZIP64 writer
```

## Developer

**Md. Mueid Shahriar** · CSE-16th

[<img src="assets/contact/whatsapp.svg" width="17" height="17" alt="" /> WhatsApp · 01712460423](https://wa.me/mueid?s=t) · [<img src="assets/contact/linkedin.svg" width="17" height="17" alt="" /> LinkedIn](https://www.linkedin.com/in/mueid16/) · [<img src="assets/contact/github.svg" width="17" height="17" alt="" /> GitHub](https://github.com/MueidShahriar)

ZIP support uses [zip.js 2.25.1](https://github.com/gildas-lormeau/zip.js) ([BSD-3-Clause license](assets/vendor/zip.LICENSE)).
