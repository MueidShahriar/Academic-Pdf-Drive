# CSE Resource Hub

A responsive public resource library connected to the Google Drive folder supplied for **B.Sc in CSE_Fall-22 [16th Batch]**.

## Features

- Lists files and subfolders directly from the public Google Drive folder.
- Browse folders with breadcrumb navigation.
- Preview supported files in an in-page Google Drive preview window.
- Download files (Google Docs as PDF, Sheets as XLSX, Slides as PPTX).
- Search within the currently open folder.
- Filter by folders, PDFs, documents, images and videos.
- Sort by name, last modified date or file type.
- Responsive grid and list layouts for desktop and mobile.
- Works as a static website on localhost and Vercel.

## 1. Check Google Drive sharing

Open the root folder in Google Drive → **Share** → **General access** → choose **Anyone with the link** → **Viewer**. Make sure the files and subfolders you want to publish can be viewed by anyone with the link.

## 2. Create a Google Drive API key

The Google Drive API has already been enabled in the Google Cloud project used during setup. For this public, read-only website, you need an **API key**, not an OAuth client ID or client secret.

1. Open Google Cloud Console: https://console.cloud.google.com/apis/credentials
2. Select the project where Google Drive API is enabled.
3. Choose **Create credentials → API key**.
4. Copy the API key.
5. Open `config.js` and replace `PASTE_YOUR_GOOGLE_DRIVE_API_KEY_HERE` with your key.

Example:

```js
window.APP_CONFIG = {
  GOOGLE_API_KEY: "YOUR_API_KEY",
  ROOT_FOLDER_ID: "1a9IHrGTqGl4M7s4h52KSnGfhD2rAwR6Q",
  ROOT_FOLDER_NAME: "B.Sc in CSE_Fall-22 [16th Batch]"
};
```

### Restrict the API key

In Google Cloud Console → **APIs & Services → Credentials** → select your API key:

- Under **Application restrictions**, choose **Websites (HTTP referrers)**.
- Add your local development URL, for example `http://localhost:5500/*` and `http://127.0.0.1:5500/*`.
- Add your deployed Vercel URL, for example `https://your-project.vercel.app/*`.
- Under **API restrictions**, choose **Restrict key** and select **Google Drive API**.

The API key is used in browser requests, so it is visible to website visitors. Referrer and API restrictions are important. This site only reads publicly shared Drive content; it does not expose private Drive files or provide upload/edit access.

## 3. Run on localhost

You can use VS Code Live Server, or run this command from the project folder:

```bash
python -m http.server 5500
```

Then open:

```text
http://localhost:5500
```

If the API key is restricted by HTTP referrer, make sure the local URL above is included in the allowed referrers.

## 4. Deploy to Vercel

This is a static site; no build step is needed.

1. Push the project folder to a GitHub repository.
2. In Vercel, choose **Add New → Project** and import that repository.
3. Leave the framework preset as **Other** (or static site), with no build command.
4. Set the output directory to `.` if Vercel asks for one.
5. Deploy.
6. Add the final `https://your-project.vercel.app/*` URL to the API key's allowed HTTP referrers in Google Cloud Console.

You can also deploy the folder with the Vercel CLI from the project directory:

```bash
npx vercel
```

## Notes and limitations

- The root folder ID is already configured in `config.js`.
- The website lists the current folder and lets visitors open its subfolders. Search applies to the currently open folder.
- Preview availability depends on the file format supported by Google Drive. If Drive cannot preview a particular format, visitors can open it in Google Drive or download it.
- Large files may show Google's download confirmation page before the download starts.
- Anyone who can access the website can access the publicly shared resources. Do not put private or sensitive files in this public folder.
# Academic-Pdf-Drive
