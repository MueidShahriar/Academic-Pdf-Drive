(() => {
  "use strict";

  const config = window.APP_CONFIG || {};
  const API_KEY = String(config.GOOGLE_API_KEY || "").trim();
  const ROOT_FOLDER_ID =
    config.ROOT_FOLDER_ID || "1a9IHrGTqGl4M7s4h52KSnGfhD2rAwR6Q";
  const SITE_TITLE = "CSE Resource Hub";
  const ROOT_FOLDER_NAME = config.ROOT_FOLDER_NAME || SITE_TITLE;
  const API_BASE = "https://www.googleapis.com/drive/v3/files";
  const PAGE_SIZE = 1000;
  const setupRequired =
    !API_KEY || API_KEY.includes("PASTE_YOUR_GOOGLE_DRIVE_API_KEY_HERE");
  const rootCrumb = { id: ROOT_FOLDER_ID, name: "All resources" };
  const dateFormatter = new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const $ = (selector) => document.querySelector(selector);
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
    if (mime === "application/pdf" || name.endsWith(".pdf")) return "pdf";
    if (mime.startsWith("image/")) return "image";
    if (mime.startsWith("video/")) return "video";
    if (mime.startsWith("audio/")) return "audio";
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

  function driveFolderUrl(folderId) {
    return `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}?usp=share_link`;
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

  async function fetchFolder(folderId, signal) {
    let allFiles = [];
    let pageToken = "";
    do {
      const params = new URLSearchParams({
        q: `'${folderId}' in parents and trashed = false`,
        pageSize: String(PAGE_SIZE),
        orderBy: "folder,name",
        fields:
          "nextPageToken,files(id,name,mimeType,size,modifiedTime,thumbnailLink,webViewLink,webContentLink,exportLinks)",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
        key: API_KEY,
      });
      if (pageToken) params.set("pageToken", pageToken);
      const response = await fetch(`${API_BASE}?${params.toString()}`, {
        signal,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const reason = payload?.error?.errors?.[0]?.reason || "";
        const apiMessage =
          payload?.error?.message ||
          "Google Drive could not return the file list.";
        if (response.status === 403 || reason === "accessNotConfigured") {
          throw new Error(
            `${apiMessage} Check that Google Drive API is enabled and your API key allows this website.`,
          );
        }
        if (response.status === 404)
          throw new Error(
            "The folder could not be found. Check the folder ID and make sure it is shared with anyone who has the link.",
          );
        throw new Error(apiMessage);
      }
      allFiles = allFiles.concat(payload.files || []);
      pageToken = payload.nextPageToken || "";
    } while (pageToken);
    return allFiles;
  }

  async function loadFolder(folderId) {
    if (setupRequired) return showDriveError(folderId);

    state.request?.abort();
    const request = new AbortController();
    state.request = request;
    state.loading = true;
    state.loadError = false;
    state.files = [];
    renderBreadcrumbs();
    updateStats();
    setStatus("Connecting to Drive", "loading");
    showLoading();
    try {
      const files = await fetchFolder(folderId, request.signal);
      if (request.signal.aborted) return;
      state.files = files;
      state.loading = false;
      els.grid.setAttribute("aria-busy", "false");
      setStatus("Connected to Drive");
      updateStats();
      renderResources();
      const current = state.breadcrumbs.at(-1);
      const folderName =
        current.id === ROOT_FOLDER_ID ? ROOT_FOLDER_NAME : current.name;
      document.title =
        folderName === SITE_TITLE
          ? SITE_TITLE
          : `${folderName} · ${SITE_TITLE}`;
    } catch (error) {
      if (request.signal.aborted) return;
      console.warn("Could not load Google Drive resources:", error.message);
      showDriveError(folderId);
    } finally {
      if (state.request === request) state.request = null;
    }
  }

  function showDriveError(folderId) {
    state.loading = false;
    state.loadError = true;
    els.grid.setAttribute("aria-busy", "false");
    setStatus("Drive unavailable", "error");
    els.itemCount.textContent = "Files not loaded";
    updateStats();
    showMessage(
      "Resources aren’t available here right now",
      "You can still open the shared folder directly in Google Drive.",
      {
        icon: "cloud-off",
        externalUrl: driveFolderUrl(folderId),
        action: setupRequired
          ? null
          : { label: "Try again", run: () => loadFolder(folderId) },
      },
    );
  }

  function updateStats() {
    if (state.loading || state.loadError) {
      els.folderCount.textContent =
        els.fileCount.textContent =
        els.storageCount.textContent =
          "—";
      return;
    }
    const folders = state.files.filter(
      (file) => getKind(file) === "folder",
    ).length;
    const files = state.files.length - folders;
    const totalBytes = state.files.reduce(
      (sum, file) => sum + (Number(file.size) || 0),
      0,
    );
    els.folderCount.textContent = String(folders);
    els.fileCount.textContent = String(files);
    els.storageCount.textContent = state.files.some((file) => file.size != null)
      ? formatBytes(totalBytes)
      : "—";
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
          loadFolder(crumb.id);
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

  function createFileCard(file) {
    const kind = getKind(file);
    const isFolder = kind === "folder";
    const name = file.name || "Untitled file";
    const card = document.createElement("article");
    card.className = `resource-card kind-${kind}`;

    const visual = document.createElement("div");
    visual.className = "card-visual";
    visual.setAttribute("aria-hidden", "true");

    const mark = document.createElement("span");
    mark.className = "file-type-mark";
    mark.textContent = badgeText(file);
    const icon = document.createElement("span");
    icon.className = "visual-icon";
    icon.innerHTML = svgIcon(kind);
    visual.append(icon, mark);

    if (
      state.view === "grid" &&
      file.thumbnailLink &&
      ["image", "pdf", "document", "sheet", "slide"].includes(kind)
    ) {
      const img = document.createElement("img");
      img.alt = "";
      img.loading = "lazy";
      img.addEventListener("error", () => img.remove(), { once: true });
      img.src = file.thumbnailLink;
      visual.append(img);
    }

    const body = document.createElement("div");
    body.className = "card-body";
    const title = document.createElement("h3");
    title.className = "file-title";
    title.textContent = name;
    title.title = name;
    const meta = document.createElement("div");
    meta.className = "file-meta";
    meta.textContent = [typeLabel(file), formatBytes(file.size)]
      .filter(Boolean)
      .join(" · ");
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
    openButton.innerHTML = isFolder
      ? `Open folder ${svgIcon("right")}`
      : "Preview";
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

    if (!isFolder) {
      const download = document.createElement("a");
      download.className = "card-action download-card-action";
      download.href = getDownloadUrl(file);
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

  function renderResources() {
    if (state.loading || state.loadError) return;

    const files = getVisibleFiles();
    els.itemCount.textContent = `${files.length} ${files.length === 1 ? "item" : "items"}`;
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
    files.forEach((file) => fragment.append(createFileCard(file)));
    els.grid.replaceChildren(fragment);
  }

  function resetSelection() {
    state.filter = "all";
    state.search = "";
    els.search.value = "";
    updateActiveFilters();
  }

  function enterFolder(folder) {
    state.breadcrumbs.push({ id: folder.id, name: folder.name || "Folder" });
    resetSelection();
    loadFolder(folder.id);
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

  function openPreview(file, trigger) {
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
    $("#previewOpenDrive").href =
      file.webViewLink ||
      `https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view`;
    $("#previewDownload").href = getDownloadUrl(file);
    els.frame.src = getPreviewUrl(file);
    state.previewTrigger = trigger;
    els.modal.showModal();
    document.body.classList.add("modal-open");
  }

  function resetPreview() {
    if (els.modal.open) return;
    els.frame.src = "about:blank";
    document.body.classList.remove("modal-open");
    state.previewTrigger?.focus({ preventScroll: true });
    state.previewTrigger = null;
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
        loadFolder(ROOT_FOLDER_ID);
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
    document.addEventListener("keydown", (event) => {
      const hasModifier = event.ctrlKey || event.metaKey || event.altKey;
      const isEditing = event.target.closest?.(
        "input, textarea, select, [contenteditable]",
      );
      if (event.key === "/" && !hasModifier && !isEditing && !els.modal.open) {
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
    $("#openDriveLink").href = driveFolderUrl(ROOT_FOLDER_ID);
    bindEvents();
    loadFolder(ROOT_FOLDER_ID);
  }

  init();
})();
