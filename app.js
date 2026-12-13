import { BROWSER_ZIP_BYTES, createDriveLibrary, formatCount, safeDownloadName, summarizeTree, workspaceExports } from "./drive-library.js";
import { createVisitTracker } from "./page-visits.js";

(() => {
  "use strict";

  const config = window.APP_CONFIG || {};
  const API_KEY = String(config.GOOGLE_API_KEY || "").trim();
  const ROOT_FOLDER_ID =
    config.ROOT_FOLDER_ID || "1a9IHrGTqGl4M7s4h52KSnGfhD2rAwR6Q";
  const SITE_TITLE = "CSE Resource Hub";
  const ROOT_FOLDER_NAME = config.ROOT_FOLDER_NAME || SITE_TITLE;
  // Assign each photo to one Drive folder; all other covers use folder-specific artwork.
  const FOLDER_PHOTOS = new Map([
    ["1q_Lzfv6i6cFvAGC7z8LMb-X-6NbLVSJT", "year-1"],
    ["1x4mA2HabZy_FcSqBaC80AoFf_nB19BJf", "year-2"],
    ["1NQEA1ss6COOvH13yNWoyqW2SFKqD2bva", "year-3"],
    ["11jUcvS_zfh57lQJ2IM9woPN_ejJCWNq8", "year-4"],
    ["1rIt77DAbGkq7A9ZGwBYeNe25MHM-PfmS", "class-materials"], // Class Test Questions
    ["1r7ROrKF30MqQtP_cV_f1vSl10qJKdJIR", "lab-work"], // Embedded Systems Sessional
  ]);
  const FOLDER_ART = ["rings", "grid", "bands", "rays"];
  const drive = createDriveLibrary(API_KEY);
  const REFRESH_MS = 60_000;
  const SUMMARY_MS = 5 * REFRESH_MS;
  const SUMMARY_CACHE_MS = 30 * REFRESH_MS;
  const SUMMARY_CACHE_KEY = `cse-library-totals-v1:${ROOT_FOLDER_ID}`;
  const setupRequired =
    !API_KEY || API_KEY.includes("PASTE_YOUR_GOOGLE_DRIVE_API_KEY_HERE");
  const rootCrumb = { id: ROOT_FOLDER_ID, name: "All resources", resourceKey: config.ROOT_FOLDER_RESOURCE_KEY };
  const dateFormatter = new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const $ = (selector) => document.querySelector(selector);
  const visitPanel = $("#pageVisits");
  const visits = visitPanel ? createVisitTracker(visitPanel) : null;
  const els = {
    grid: $("#resourceGrid"),
    search: $("#searchInput"),
    sort: $("#sortSelect"),
    breadcrumbs: $("#breadcrumbs"),
    itemCount: $("#itemCount"),
    folderCount: $("#folderCount"),
    fileCount: $("#fileCount"),
    storageCount: $("#storageCount"),
    library: $("#resources"),
    status: $("#connectionStatus"),
    statusText: $("#statusText"),
    modal: $("#previewModal"),
    frame: $("#previewFrame"),
    previewBody: $("#previewBody"),
    previewSource: $("#previewSource"),
    refresh: $("#refreshResources"),
    downloadCurrent: $("#downloadCurrent"),
    statsNote: $("#statsNote"),
    archive: $("#folderDownloadModal"),
    archiveProgress: $("#folderDownloadProgress"),
    archiveStatus: $("#folderDownloadStatus"),
    archiveSave: $("#saveFolderZip"),
    archiveDisk: $("#saveFolderToDisk"),
  };

  const state = {
    files: [],
    breadcrumbs: [rootCrumb],
    filter: "all",
    sort: "name",
    view: "grid",
    search: "",
    loading: false,
    loadError: false,
    request: null,
    previewTrigger: null,
    snapshot: "",
    totals: readSavedTotals(),
    progressTotals: null,
    summarizing: false,
    lastSummary: 0,
    lastSync: 0,
    archiveRequest: null,
    archiveFolder: null,
    archiveUrl: null,
  };

  const iconPaths = {
    sheet: '<path d="M5 3.5h14v17H5zM5 9h14M10 9v11.5M15 9v11.5M5 14.5h14"/>',
    slide:
      '<rect x="3.5" y="4" width="17" height="13" rx="1.5"/><path d="M12 17v3M8 20h8M8 8h8M8 11h5"/>',
    audio:
      '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    archive: '<path d="M4 5h16v4H4zM5 9h14v11H5zM10 12h4"/>',
    code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>',
  };

  function svgIcon(type) {
    const symbol = [
      "folder",
      "image",
      "video",
      "search",
      "right",
      "download",
      "external",
      "cloud-off",
      "play",
    ].includes(type)
      ? type
      : "file";
    const content = iconPaths[type] || `<use href="#icon-${symbol}"/>`;
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${content}</svg>`;
  }

  function getKind(file) {
    const mime = file.mimeType || "";
    const name = (file.name || "").toLowerCase();
    if (mime === "application/vnd.google-apps.folder") return "folder";
    if (mime.startsWith("image/")) return "image";
    if (mime.startsWith("video/")) return "video";
    if (mime.startsWith("audio/")) return "audio";
    if (mime === "application/pdf" || name.endsWith(".pdf")) return "pdf";
    if (/\.(png|jpe?g|gif|webp|bmp|tiff?|avif|heic|svg)$/.test(name)) return "image";
    if (/\.(mp4|webm|mov|mkv|avi|m4v|mpe?g)$/.test(name)) return "video";
    if (/\.(mp3|wav|ogg|m4a|flac)$/.test(name)) return "audio";
    if (mime.includes("spreadsheet") || /\.(xls|xlsx|csv|ods)$/.test(name))
      return "sheet";
    if (mime.includes("presentation") || /\.(ppt|pptx|odp)$/.test(name))
      return "slide";
    if (mime.includes("document") || /\.(doc|docx|rtf|txt|odt)$/.test(name))
      return "document";
    if (/\.(zip|rar|7z|tar|gz)$/.test(name)) return "archive";
    if (/\.(js|html|css|json|py|java|cpp|c|sql|xml)$/.test(name)) return "code";
    return "file";
  }

  function categoryFor(file) {
    const kind = getKind(file);
    if (kind === "folder") return "folder";
    if (kind === "pdf") return "pdf";
    if (kind === "image") return "image";
    if (kind === "video") return "video";
    if (kind === "document" || kind === "sheet" || kind === "slide")
      return "document";
    return "other";
  }

  function typeLabel(file) {
    const kind = getKind(file);
    const labels = {
      folder: "Folder",
      pdf: "PDF document",
      image: "Image",
      video: "Video",
      audio: "Audio",
      sheet: "Spreadsheet",
      slide: "Presentation",
      document: "Document",
      archive: "Archive",
      code: "Code file",
      file: "File",
    };
    return labels[kind] || "File";
  }

  function badgeText(file) {
    const kind = getKind(file);
    const ext = (file.name || "").split(".").pop();
    if (kind === "folder") return "FOLDER";
    if (kind === "pdf") return "PDF";
    if (kind === "image") return "IMG";
    if (kind === "video") return "VIDEO";
    if (kind === "sheet") return "SHEET";
    if (kind === "slide") return "SLIDES";
    if (kind === "document") return "DOC";
    if (kind === "audio") return "AUDIO";
    return ext && ext !== file.name ? ext.slice(0, 5).toUpperCase() : "FILE";
  }

  function formatBytes(bytes) {
    const value = Number(bytes);
    if (bytes == null || bytes === "" || !Number.isFinite(value) || value < 0)
      return "";
    if (value === 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const index = Math.min(
      Math.max(0, Math.floor(Math.log(value) / Math.log(1024))),
      units.length - 1,
    );
    const amount = value / Math.pow(1024, index);
    return `${amount.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
  }

  function formatDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return dateFormatter.format(date);
  }

  function driveFolderUrl(folder) {
    return withResourceKey(`https://drive.google.com/drive/folders/${encodeURIComponent(folder.id)}?usp=share_link`, folder);
  }

  function withResourceKey(url, file) {
    if (!file.resourceKey) return url;
    const destination = new URL(url);
    destination.searchParams.set("resourcekey", file.resourceKey);
    return destination.href;
  }

  function setStatus(text, mode = "connected") {
    els.status.classList.remove("is-error", "is-loading");
    if (mode === "error") els.status.classList.add("is-error");
    if (mode === "loading") els.status.classList.add("is-loading");
    els.statusText.textContent = text;
  }

  function showLoading() {
    els.grid.setAttribute("aria-busy", "true");
    els.grid.innerHTML =
      '<div class="loading-state"><span class="loader" aria-hidden="true"></span><strong>Loading resources</strong><span>Getting files from Google Drive…</span></div>';
    els.itemCount.textContent = "Loading…";
  }

  function showMessage(
    title,
    message,
    { action, externalUrl, icon = "folder" } = {},
  ) {
    const wrap = document.createElement("div");
    wrap.className = externalUrl ? "empty-state error-state" : "empty-state";
    const symbol = document.createElement("div");
    symbol.className = "empty-symbol";
    symbol.innerHTML = svgIcon(icon);
    const heading = document.createElement("h3");
    heading.textContent = title;
    const copy = document.createElement("p");
    copy.textContent = message;
    wrap.append(symbol, heading, copy);
    if (action || externalUrl) {
      const actions = document.createElement("div");
      actions.className = "state-actions";
      if (action) {
        const button = document.createElement("button");
        button.className = "primary-button";
        button.type = "button";
        button.textContent = action.label;
        button.addEventListener("click", action.run);
        actions.append(button);
      }
      if (externalUrl) {
        const link = document.createElement("a");
        link.className = action ? "secondary-button" : "primary-button";
        link.href = externalUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.innerHTML = `Open in Google Drive ${svgIcon("external")}`;
        actions.append(link);
      }
      wrap.append(actions);
    }
    els.grid.replaceChildren(wrap);
  }

  async function loadFolder(folder, { background = false, fresh = false } = {}) {
    visits?.setPage(folder.id === ROOT_FOLDER_ID ? "library" : folder.id);
    if (setupRequired) return showDriveError(folder);

    state.request?.abort();
    const request = new AbortController();
    state.request = request;
    state.lastSync = Date.now();
    els.refresh.classList.add("is-refreshing");
    if (!background) {
      state.loading = true;
      state.loadError = false;
      state.files = [];
      state.snapshot = "";
      renderBreadcrumbs();
      els.downloadCurrent.disabled = true;
      setStatus("Connecting to Drive", "loading");
      showLoading();
    }

    try {
      const files = await drive.listFolder(folder, { signal: request.signal, fresh });
      if (request.signal.aborted) return;
      const snapshot = JSON.stringify(files.map(({ id, name, mimeType, size, modifiedTime }) =>
        [id, name, mimeType, size, modifiedTime],
      ));
      const changed = snapshot !== state.snapshot;
      state.files = files;
      state.snapshot = snapshot;
      state.loading = false;
      state.loadError = false;
      els.grid.setAttribute("aria-busy", "false");
      els.downloadCurrent.disabled = false;
      setStatus("Connected to Drive");

      if (changed || !background) renderResources(!background);
      const folderName = folder.id === ROOT_FOLDER_ID ? ROOT_FOLDER_NAME : folder.name;
      document.title = folderName === SITE_TITLE ? SITE_TITLE : `${folderName} · ${SITE_TITLE}`;
      refreshTotals(changed);
    } catch (error) {
      if (request.signal.aborted) return;
      console.warn("Google Drive could not list resources:", error.status || "", error.reason || "");
      if (background && state.snapshot) {
        setStatus("Showing last synced files", "error");
      } else {
        showDriveError(folder, error);
      }
    } finally {
      if (state.request === request) {
        state.request = null;
        els.refresh.classList.remove("is-refreshing");
      }
    }
  }

  function showDriveError(folder, error) {
    state.loading = false;
    state.loadError = true;
    els.grid.setAttribute("aria-busy", "false");
    els.downloadCurrent.disabled = true;
    els.refresh.disabled = setupRequired;
    setStatus("Drive unavailable", "error");
    els.itemCount.textContent = "Files not loaded";
    if (!state.summarizing && folder.id === ROOT_FOLDER_ID) {
      $("#libraryStats").setAttribute("aria-busy", "false");
      els.statsNote.textContent = state.totals.size
        ? "Showing the last calculated totals."
        : "Library totals are unavailable until Drive connects.";
    }
    const message = error?.status === 403
      ? "Google Drive denied access from this website. You can still open the shared folder directly."
      : "You can still open the shared folder directly in Google Drive.";
    showMessage("Resources aren’t available here right now", message, {
      icon: "cloud-off",
      externalUrl: driveFolderUrl(folder),
      action: setupRequired ? null : { label: "Try again", run: () => loadFolder(folder, { fresh: true }) },
    });
  }

  function readSavedTotals() {
    try {
      const snapshot = JSON.parse(localStorage.getItem(SUMMARY_CACHE_KEY));
      const age = Date.now() - snapshot?.savedAt;
      if (age >= 0 && age < SUMMARY_CACHE_MS) {
        const totals = new Map(snapshot.totals);
        if (totals.has(ROOT_FOLDER_ID)) return totals;
      }
    } catch {
      // Older or unavailable browser storage does not prevent a fresh count.
    }
    return new Map();
  }

  function saveTotals(totals) {
    try {
      localStorage.setItem(SUMMARY_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), totals: [...totals] }));
    } catch {
      // Counting still works when the browser cannot save the snapshot.
    }
  }

  async function refreshTotals(force = false) {
    if (state.summarizing || (!force && Date.now() - state.lastSummary < SUMMARY_MS)) return;
    state.summarizing = true;
    $("#libraryStats").setAttribute("aria-busy", "true");
    if (!state.totals.size) els.statsNote.textContent = "Counting files in all subfolders…";
    try {
      await drive.walkFolder(rootCrumb, {
        allowPartial: true,
        onProgress: (partialTree) => {
          if (!partialTree.get(ROOT_FOLDER_ID)) return;
          state.progressTotals = summarizeTree(partialTree);
          if (!state.totals.size) displayTotals(state.progressTotals.get(ROOT_FOLDER_ID), true);
          els.grid.querySelectorAll("[data-folder-summary]").forEach(populateFolderSummary);
        },
      });
      const latest = state.progressTotals;
      if (latest) state.totals = latest;
      const total = state.totals.get(ROOT_FOLDER_ID);
      if (total) {
        displayTotals(total);
        if (latest && !total.incomplete) saveTotals(latest);

        const notes = [total.incomplete ? "Some folders couldn’t be counted." : "Totals include all subfolders."];
        if (total.unknown) notes.push(`${formatCount(total.unknown)} ${total.unknown === 1 ? "file has" : "files have"} no size reported by Drive.`);
        if (!latest) notes[0] = "Showing the last calculated totals.";
        els.statsNote.textContent = notes.join(" ");
      } else {
        els.statsNote.textContent = "Library totals couldn’t be loaded.";
      }
    } catch {
      els.statsNote.textContent = state.totals.size ? "Showing the last calculated totals." : "Library totals couldn’t be loaded.";
    } finally {
      $("#libraryStats").setAttribute("aria-busy", "false");
      state.progressTotals = null;
      state.summarizing = false;
      state.lastSummary = Date.now();
      els.grid.querySelectorAll("[data-folder-summary]").forEach(populateFolderSummary);
    }
  }

  function displayTotals(total, counting = false) {
    const suffix = counting || total.incomplete ? "+" : "";
    els.folderCount.textContent = formatCount(total.folders) + suffix;
    els.fileCount.textContent = formatCount(total.files) + suffix;
    els.storageCount.textContent = (total.files && total.unknown === total.files) || (counting && !total.bytes) ? "—" : formatBytes(total.bytes);
  }

  function populateFolderSummary(summary) {
    const id = summary.dataset.folderSummary;
    const progress = state.progressTotals?.get(id);
    const stats = progress && !progress.incomplete ? progress : state.totals.get(id);
    if (!stats) {
      summary.textContent = state.summarizing ? "Counting files…" : "Study folder";
      return;
    }
    if (stats.incomplete && !stats.files && !stats.folders) {
      summary.textContent = "Folder totals unavailable";
      return;
    }
    const count = `${formatCount(stats.files)}${stats.incomplete ? "+" : ""} ${stats.files === 1 ? "file" : "files"}`;
    const size = stats.files && stats.unknown === stats.files ? "" : formatBytes(stats.bytes);
    summary.textContent = size ? `${count} · ${size}${stats.unknown || stats.incomplete ? " known" : ""}` : count;
  }

  function renderBreadcrumbs() {
    els.breadcrumbs.replaceChildren();
    state.breadcrumbs.forEach((crumb, index) => {
      if (index > 0) {
        const slash = document.createElement("span");
        slash.className = "crumb-divider";
        slash.textContent = "/";
        slash.setAttribute("aria-hidden", "true");
        els.breadcrumbs.append(slash);
      }
      if (index === state.breadcrumbs.length - 1) {
        const current = document.createElement("span");
        current.className = "crumb-current";
        current.textContent = crumb.name;
        current.setAttribute("aria-current", "location");
        els.breadcrumbs.append(current);
      } else {
        const button = document.createElement("button");
        button.className = "crumb-link";
        button.type = "button";
        button.textContent = crumb.name;
        button.addEventListener("click", () => {
          state.breadcrumbs = state.breadcrumbs.slice(0, index + 1);
          loadFolder(crumb);
          els.library.focus({ preventScroll: true });
        });
        els.breadcrumbs.append(button);
      }
    });
  }

  function getVisibleFiles() {
    const query = state.search.trim().toLowerCase();
    const files = state.files.filter((file) => {
      const category = categoryFor(file);
      const matchesFilter = state.filter === "all" || category === state.filter;
      const matchesSearch =
        !query || (file.name || "").toLowerCase().includes(query);
      return matchesFilter && matchesSearch;
    });
    files.sort((a, b) => {
      const aFolder = getKind(a) === "folder" ? 0 : 1;
      const bFolder = getKind(b) === "folder" ? 0 : 1;
      if (aFolder !== bFolder) return aFolder - bFolder;
      if (state.sort === "modified")
        return new Date(b.modifiedTime || 0) - new Date(a.modifiedTime || 0);
      if (state.sort === "type")
        return (
          typeLabel(a).localeCompare(typeLabel(b)) ||
          a.name.localeCompare(b.name)
        );
      return (a.name || "").localeCompare(b.name || "", undefined, {
        numeric: true,
        sensitivity: "base",
      });
    });
    return files;
  }

  function styleFolderCover(card, visual, id, position) {
    const seed = [...id].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619), 2166136261) >>> 0;
    card.style.setProperty("--folder-hue", (264 + position * 137.508) % 360);
    visual.dataset.folderArt = FOLDER_ART[seed % FOLDER_ART.length];
    visual.style.setProperty("--cover-angle", `${20 + (seed >>> 2) % 145}deg`);
    visual.style.setProperty("--cover-x", `${32 + (seed >>> 10) % 48}%`);
    visual.style.setProperty("--cover-y", `${20 + (seed >>> 18) % 61}%`);
    visual.style.setProperty("--cover-step", `${18 + (seed >>> 25) % 24}px`);
  }

  function addThumbnail(visual, file, kind) {
    if (state.view !== "grid") return;
    const photo = FOLDER_PHOTOS.get(file.id);
    const alternate = kind === "image" ? drive.mediaUrl(file) : "";
    const source = kind === "folder" ? (photo && `assets/folders/${photo}.webp`) : (file.thumbnailLink || alternate);
    if (!source) return;

    const img = document.createElement("img");
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    img.addEventListener("load", () => visual.classList.add("has-thumbnail"));
    img.addEventListener("error", () => {
      visual.classList.remove("has-thumbnail");
      if (alternate && img.src !== alternate) img.src = alternate;
      else img.remove();
    });
    img.src = source;
    visual.append(img);
  }

  function createFileCard(file, folderPosition) {
    const kind = getKind(file);
    const isFolder = kind === "folder";
    const name = file.name || "Untitled file";
    const card = document.createElement("article");
    card.className = `resource-card kind-${kind}`;

    const visual = document.createElement("div");
    visual.className = "card-visual";
    visual.setAttribute("aria-hidden", "true");
    if (isFolder) styleFolderCover(card, visual, file.id, folderPosition);

    const mark = document.createElement("span");
    mark.className = "file-type-mark";
    mark.textContent = badgeText(file);
    const icon = document.createElement("span");
    icon.className = "visual-icon";
    icon.innerHTML = svgIcon(kind);
    visual.append(icon, mark);
    addThumbnail(visual, file, kind);
    if (kind === "video") {
      const play = document.createElement("span");
      play.className = "video-play-mark";
      play.innerHTML = svgIcon("play");
      visual.append(play);
    }

    const body = document.createElement("div");
    body.className = "card-body";
    const title = document.createElement("h3");
    title.className = "file-title";
    title.textContent = name;
    title.title = name;
    const meta = document.createElement("div");
    meta.className = "file-meta";
    if (isFolder) {
      meta.dataset.folderSummary = file.id;
      populateFolderSummary(meta);
    } else {
      meta.textContent = [typeLabel(file), formatBytes(file.size)].filter(Boolean).join(" · ");
    }
    body.append(title, meta);

    const date = formatDate(file.modifiedTime);
    if (date) {
      const modified = document.createElement("div");
      modified.className = "file-modified";
      modified.textContent = `Modified ${date}`;
      body.append(modified);
    }

    const actions = document.createElement("div");
    actions.className = "card-actions";
    const openButton = document.createElement("button");
    openButton.className = "card-action";
    openButton.type = "button";
    const previewLabel = { pdf: "Open PDF", image: "View image", video: "Play video", audio: "Play audio" };
    if (isFolder) openButton.innerHTML = `Open folder ${svgIcon("right")}`;
    else openButton.textContent = previewLabel[kind] || "Preview";
    openButton.setAttribute(
      "aria-label",
      isFolder ? `Open folder: ${name}` : `Preview: ${name}`,
    );

    const open = () =>
      isFolder ? enterFolder(file) : openPreview(file, openButton);
    openButton.addEventListener("click", open);
    card.addEventListener("click", (event) => {
      if (!event.target.closest("button, a")) open();
    });
    actions.append(openButton);

    if (isFolder) {
      const download = document.createElement("button");
      download.type = "button";
      download.className = "card-action download-card-action";
      download.setAttribute("aria-label", `Download folder: ${name}`);
      download.title = "Download folder as ZIP";
      download.innerHTML = svgIcon("download");
      download.addEventListener("click", () => openFolderDownload(file));
      actions.append(download);
    } else if (file.capabilities?.canDownload !== false) {
      const download = document.createElement("a");
      download.className = "card-action download-card-action";
      download.href = withResourceKey(getDownloadUrl(file), file);
      download.target = "_blank";
      download.rel = "noopener noreferrer";
      download.setAttribute("aria-label", `Download: ${name}`);
      download.title = "Download";
      download.innerHTML = svgIcon("download");
      actions.append(download);
    }

    card.append(visual, body, actions);
    return card;
  }

  function renderResources(animate = false) {
    if (state.loading || state.loadError) return;

    const files = getVisibleFiles();
    els.itemCount.textContent = `${formatCount(files.length)} ${files.length === 1 ? "item" : "items"}`;
    if (!files.length) {
      if (!state.files.length) {
        showMessage(
          "This folder is empty",
          "There are no resources in this folder yet.",
        );
        return;
      }
      const isSearch = Boolean(state.search.trim());
      const isFiltered = state.filter !== "all";
      showMessage(
        "No matching resources",
        "Try another search or clear the current selection.",
        {
          icon: "search",
          action: {
            label:
              isSearch && isFiltered
                ? "Clear search and filter"
                : isSearch
                  ? "Clear search"
                  : "Clear filter",
            run: () => {
              resetSelection();
              renderResources();
              els.search.focus();
            },
          },
        },
      );
      return;
    }
    const fragment = document.createDocumentFragment();
    // Use the unfiltered Drive order so searching or sorting doesn't recolor folders.
    const folderPositions = new Map(state.files
      .filter((file) => getKind(file) === "folder")
      .map((file, index) => [file.id, index]));
    files.forEach((file, index) => {
      const card = createFileCard(file, folderPositions.get(file.id));
      if (animate && index < 8) {
        card.classList.add("card-enter");
        card.style.setProperty("--card-delay", `${index * 32}ms`);
      }
      fragment.append(card);
    });
    els.grid.replaceChildren(fragment);
  }

  function resetSelection() {
    state.filter = "all";
    state.search = "";
    els.search.value = "";
    updateActiveFilters();
  }

  function enterFolder(folder) {
    const crumb = { id: folder.id, name: folder.name || "Folder", resourceKey: folder.resourceKey };
    state.breadcrumbs.push(crumb);
    resetSelection();
    loadFolder(crumb, { fresh: true });
    els.library.scrollIntoView();
    els.library.focus({ preventScroll: true });
  }

  function setPressed(button, active) {
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }

  function updateActiveFilters() {
    document.querySelectorAll("[data-filter]").forEach((button) => {
      setPressed(button, button.dataset.filter === state.filter);
    });
    setPressed($("#homeNav"), state.filter === "all");
    const row = $(".filter-row");
    const active = row.querySelector(".active");
    if (active && row.clientWidth) {
      const left = active.offsetLeft - 3;
      const right = left + active.offsetWidth + 6;
      if (left < row.scrollLeft) row.scrollLeft = left;
      else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth;
    }
  }

  function getPreviewUrl(file) {
    const id = encodeURIComponent(file.id);
    switch (file.mimeType) {
      case "application/vnd.google-apps.document":
        return `https://docs.google.com/document/d/${id}/preview`;
      case "application/vnd.google-apps.spreadsheet":
        return `https://docs.google.com/spreadsheets/d/${id}/preview`;
      case "application/vnd.google-apps.presentation":
        return `https://docs.google.com/presentation/d/${id}/preview`;
      default:
        return `https://drive.google.com/file/d/${id}/preview`;
    }
  }

  function getDownloadUrl(file) {
    const id = encodeURIComponent(file.id);
    const mime = file.mimeType || "";
    const exportLink = file.exportLinks?.[workspaceExports[mime]?.mime];
    if (exportLink) return exportLink;
    if (mime === "application/vnd.google-apps.document")
      return `https://docs.google.com/document/d/${id}/export?format=pdf`;
    if (mime === "application/vnd.google-apps.spreadsheet")
      return `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`;
    if (mime === "application/vnd.google-apps.presentation")
      return `https://docs.google.com/presentation/d/${id}/export?format=pptx`;
    if (
      mime === "application/vnd.google-apps.drawing" ||
      mime === "application/vnd.google-apps.form"
    )
      return file.webViewLink || `https://drive.google.com/file/d/${id}/view`;
    return (
      file.webContentLink ||
      `https://drive.google.com/uc?export=download&id=${id}`
    );
  }

  function showDrivePreview(file) {
    els.previewSource.textContent = "Google Drive preview";
    els.frame.title = `${typeLabel(file)} preview`;
    els.frame.src = withResourceKey(getPreviewUrl(file), file);
    els.frame.hidden = false;
  }

  function showMediaPreview(file, kind) {
    const element = document.createElement(kind === "image" ? "img" : kind);
    element.className = `preview-media preview-${kind}`;
    if (kind === "image") {
      element.alt = file.name || "Image preview";
    } else {
      element.controls = true;
      element.preload = "metadata";
      element.setAttribute("aria-label", file.name || `${kind} player`);
      if (kind === "video") {
        element.playsInline = true;
        if (file.thumbnailLink) element.poster = file.thumbnailLink;
      }
    }
    element.addEventListener("error", () => {
      if (!element.isConnected) return;
      element.remove();
      showDrivePreview(file);
    }, { once: true });
    element.src = drive.mediaUrl(file);
    els.previewSource.textContent = kind === "image" ? "Original image from Drive" : "Media from Google Drive";
    els.previewBody.append(element);
  }

  function openPreview(file, trigger) {
    const kind = getKind(file);
    const date = formatDate(file.modifiedTime);
    $("#previewTitle").textContent = file.name || "File preview";
    $("#previewMeta").textContent = [
      typeLabel(file),
      formatBytes(file.size),
      date && `Modified ${date}`,
    ]
      .filter(Boolean)
      .join(" · ");
    $("#previewFileIcon").textContent = badgeText(file);
    $("#previewFileIcon").className = `preview-file-icon kind-${kind}`;
    $("#previewOpenDrive").href = withResourceKey(
      file.webViewLink ||
      `https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view`, file);
    $("#previewDownload").href = withResourceKey(getDownloadUrl(file), file);
    $("#previewDownload").hidden = file.capabilities?.canDownload === false;
    if (["image", "video", "audio"].includes(kind) && file.capabilities?.canDownload !== false) showMediaPreview(file, kind);
    else showDrivePreview(file);
    state.previewTrigger = trigger;
    els.modal.showModal();
    document.body.classList.add("modal-open");
  }

  function resetPreview() {
    if (els.modal.open) return;
    els.frame.hidden = true;
    els.frame.removeAttribute("src");
    const media = els.previewBody.querySelector(".preview-media");
    if (media) {
      media.remove();
      media.removeAttribute("src");
      if (media instanceof HTMLMediaElement) media.load();
    }
    document.body.classList.remove("modal-open");
    state.previewTrigger?.focus({ preventScroll: true });
    state.previewTrigger = null;
  }

  function openFolderDownload(folder) {
    if (els.archive.open) return;
    const name = folder.id === ROOT_FOLDER_ID ? ROOT_FOLDER_NAME : folder.name || "Folder";
    state.archiveFolder = { ...folder, name };
    $("#folderDownloadName").textContent = name;
    $("#folderDownloadDrive").href = driveFolderUrl(folder);
    els.archiveSave.hidden = true;
    els.archiveDisk.hidden = true;
    els.archiveProgress.hidden = true;
    els.archive.showModal();
    document.body.classList.add("modal-open");

    const estimate = state.totals.get(folder.id)?.bytes;
    if (estimate >= BROWSER_ZIP_BYTES) {
      const canSaveToDisk = typeof window.showSaveFilePicker === "function";
      els.archiveDisk.hidden = !canSaveToDisk;
      const nextStep = canSaveToDisk
        ? "Save the ZIP directly to your device without holding it in memory."
        : "Open this folder in Google Drive and choose Download there.";
      els.archiveStatus.textContent = `Folder size: ${formatBytes(estimate)}. ${nextStep}`;
    } else {
      prepareFolderArchive();
    }
  }

  async function saveArchiveToDisk() {
    const folder = state.archiveFolder;
    if (!folder || state.archiveRequest || els.archiveDisk.disabled) return;
    els.archiveDisk.disabled = true;
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: `${safeDownloadName(folder.name)}.zip`,
        types: [{ description: "ZIP archive", accept: { "application/zip": [".zip"] } }],
      });
      if (state.archiveFolder !== folder) return;
      const writable = await handle.createWritable();
      if (state.archiveFolder !== folder) await writable.abort();
      else await prepareFolderArchive(writable);
    } catch (error) {
      if (error.name !== "AbortError" && state.archiveFolder === folder) {
        els.archiveStatus.textContent = "Couldn’t save to that location. Try another location or download the folder in Drive.";
      }
    } finally {
      els.archiveDisk.disabled = false;
    }
  }

  async function prepareFolderArchive(writable) {
    const folder = state.archiveFolder;
    const request = new AbortController();
    state.archiveRequest = request;
    els.archiveDisk.hidden = true;
    els.archiveProgress.hidden = false;
    els.archiveProgress.removeAttribute("value");
    els.archiveStatus.textContent = "Finding all files and subfolders…";
    try {
      const { createFolderZip } = await import("./folder-download.js");
      const { blob, filename, bytes } = await createFolderZip(folder, drive, {
        signal: request.signal,
        writable,
        onProgress: (done, total, fileName) => {
          if (request.signal.aborted) return;
          els.archiveProgress.max = total || 1;
          els.archiveProgress.value = done;
          els.archiveStatus.textContent = fileName ? `Preparing ${done + 1} of ${total}: ${fileName}` : "Finishing the ZIP archive…";
        },
      });
      if (request.signal.aborted) return;
      if (blob) {
        state.archiveUrl = URL.createObjectURL(blob);
        els.archiveSave.href = state.archiveUrl;
        els.archiveSave.download = filename;
        els.archiveSave.hidden = false;
      }
      els.archiveStatus.textContent = `${writable ? "ZIP saved" : "Your ZIP is ready"} · ${formatBytes(bytes)}.`;
    } catch (error) {
      if (writable) await writable.abort().catch(() => {});
      if (request.signal.aborted) return;
      const offerDisk = error instanceof RangeError && typeof window.showSaveFilePicker === "function" && !writable;
      els.archiveDisk.hidden = !offerDisk;
      els.archiveStatus.textContent = offerDisk
        ? "This folder is too large for an in-memory ZIP. Save it directly to your device instead."
        : `${error.message} You can download the folder in Google Drive instead.`;
    } finally {
      if (state.archiveRequest === request) {
        state.archiveRequest = null;
        els.archiveProgress.hidden = true;
      }
    }
  }

  function closeFolderDownload() {
    if (els.archive.open) return;
    state.archiveRequest?.abort();
    state.archiveRequest = null;
    state.archiveFolder = null;
    const url = state.archiveUrl;
    if (url) window.setTimeout(() => URL.revokeObjectURL(url), 3000);
    state.archiveUrl = null;
    els.archiveSave.removeAttribute("href");
    document.body.classList.remove("modal-open");
  }

  function syncCurrentFolder() {
    loadFolder(state.breadcrumbs.at(-1), { background: !state.loadError && !state.loading, fresh: true });
  }

  function refreshIfStale() {
    if (!document.hidden && !setupRequired && !state.request && Date.now() - state.lastSync >= REFRESH_MS) syncCurrentFolder();
  }

  function bindEvents() {
    els.search.addEventListener("input", () => {
      state.search = els.search.value;
      renderResources();
    });
    els.sort.addEventListener("change", () => {
      state.sort = els.sort.value;
      renderResources();
    });
    document.querySelectorAll("[data-filter]").forEach((button) =>
      button.addEventListener("click", () => {
        state.filter = button.dataset.filter;
        updateActiveFilters();
        renderResources();
        if (button.classList.contains("nav-item")) els.library.scrollIntoView();
      }),
    );
    $("#homeNav").addEventListener("click", () => {
      const isRoot = state.breadcrumbs.length === 1;
      resetSelection();
      if (isRoot) {
        renderResources();
      } else {
        state.breadcrumbs = [rootCrumb];
        loadFolder(rootCrumb);
      }
      els.library.scrollIntoView();
    });
    $("#gridViewBtn").addEventListener("click", () => setView("grid"));
    $("#listViewBtn").addEventListener("click", () => setView("list"));
    $("#closePreview").addEventListener("click", () => els.modal.close());
    els.modal.addEventListener("close", resetPreview);
    els.modal.addEventListener("click", (event) => {
      if (event.target === els.modal) els.modal.close();
    });
    els.refresh.addEventListener("click", syncCurrentFolder);
    els.downloadCurrent.addEventListener("click", () => openFolderDownload(state.breadcrumbs.at(-1)));
    $("#closeFolderDownload").addEventListener("click", () => els.archive.close());
    els.archiveDisk.addEventListener("click", saveArchiveToDisk);
    els.archive.addEventListener("close", closeFolderDownload);
    els.archive.addEventListener("click", (event) => {
      if (event.target === els.archive) els.archive.close();
    });
    window.setInterval(refreshIfStale, REFRESH_MS / 4);
    document.addEventListener("visibilitychange", refreshIfStale);
    document.addEventListener("keydown", (event) => {
      const hasModifier = event.ctrlKey || event.metaKey || event.altKey;
      const isEditing = event.target.closest?.(
        "input, textarea, select, [contenteditable]",
      );
      if (event.key === "/" && !hasModifier && !isEditing && !els.modal.open && !els.archive.open) {
        event.preventDefault();
        els.search.focus();
      }
    });
  }

  function setView(view) {
    state.view = view;
    setPressed($("#gridViewBtn"), view === "grid");
    setPressed($("#listViewBtn"), view === "list");
    els.grid.classList.toggle("list-view", view === "list");
    renderResources();
  }

  function init() {
    $("#yearNow").textContent = String(new Date().getFullYear());
    $("#openDriveLink").href = driveFolderUrl(rootCrumb);
    const saved = state.totals.get(ROOT_FOLDER_ID);
    if (saved) {
      displayTotals(saved);
      els.statsNote.textContent = "Showing the last calculated totals while checking Drive…";
    }
    bindEvents();
    loadFolder(rootCrumb);
  }

  init();
})();
