const API_BASE = "https://www.googleapis.com/drive/v3/files";
const BATCH_URL = "https://www.googleapis.com/batch/drive/v3";
const FILE_FIELDS = "id,name,mimeType,size,modifiedTime,thumbnailLink,webViewLink,webContentLink,resourceKey,exportLinks,capabilities(canDownload,canListChildren),shortcutDetails(targetId,targetResourceKey)";
const STATS_FIELDS = "id,mimeType,size,resourceKey,capabilities(canListChildren)";
const CACHE_MS = 60_000;
const STATS_CACHE_MS = 5 * CACHE_MS;
const SCAN_BATCH_SIZE = 20;
const STATS_BATCH_SIZE = 30;
const PARALLEL_BATCHES = 3;
const DIRECT_CONCURRENCY = 8;
const FOLDER_MIME = "application/vnd.google-apps.folder";
const COUNT_FORMAT = new Intl.NumberFormat();

export const BROWSER_ZIP_BYTES = 128 * 1024 * 1024;

export const workspaceExports = {
  "application/vnd.google-apps.document": { mime: "application/pdf", extension: ".pdf" },
  "application/vnd.google-apps.spreadsheet": { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", extension: ".xlsx" },
  "application/vnd.google-apps.presentation": { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", extension: ".pptx" },
  "application/vnd.google-apps.drawing": { mime: "image/png", extension: ".png" },
};

export function isFolder(file) {
  return file.mimeType === FOLDER_MIME;
}

export function formatCount(value) {
  return COUNT_FORMAT.format(value);
}

export function createDriveLibrary(apiKey) {
  const cache = new Map();
  const statsCache = new Map();
  let batchingAvailable = true;
  let listingSequence = 0;

  function fileUrl(file, params = {}, endpoint = "") {
    const query = new URLSearchParams({ ...params, key: apiKey });
    return `${API_BASE}/${encodeURIComponent(file.id)}${endpoint}?${query}`;
  }

  function listParams(folder, pageToken, statsOnly) {
    const escapedId = folder.id.replace(/['\\]/g, "\\$&");
    const params = new URLSearchParams({
      q: `'${escapedId}' in parents and trashed = false`,
      pageSize: "1000",
      fields: `nextPageToken,incompleteSearch,files(${statsOnly ? STATS_FIELDS : FILE_FIELDS})`,
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
      key: apiKey,
    });
    if (!statsOnly) params.set("orderBy", "folder,name");
    if (pageToken) params.set("pageToken", pageToken);
    return params;
  }

  function listingError(payload, status) {
    const error = new Error(payload?.error?.message || "Google Drive returned an incomplete list.");
    error.status = status;
    error.reason = payload?.error?.details?.find((item) => item.reason)?.reason || payload?.error?.errors?.[0]?.reason;
    return error;
  }

  function storeListing(id, files, statsOnly, sequence) {
    const listing = { files, sequence, updatedAt: Date.now() };
    // A slow background scan must not overwrite a more recent folder refresh.
    if ((statsCache.get(id)?.sequence ?? 0) < sequence) statsCache.set(id, listing);
    if (!statsOnly && (cache.get(id)?.sequence ?? 0) < sequence) cache.set(id, listing);
    return statsOnly ? statsCache.get(id).files : files;
  }

  async function listFolder(folder, { signal, fresh = false } = {}) {
    signal?.throwIfAborted();
    const files = fresh ? null : cachedFolder(folder, CACHE_MS);
    return files ?? fetchListing(folder, signal, false);
  }

  function cachedFolder(folder, maxAge = STATS_CACHE_MS) {
    const cached = cache.get(folder.id);
    return cached && Date.now() - cached.updatedAt < maxAge ? cached.files : null;
  }

  async function fetchListing(folder, signal, statsOnly) {
    signal?.throwIfAborted();
    const sequence = ++listingSequence;
    const files = [];
    const headers = folder.resourceKey
      ? { "X-Goog-Drive-Resource-Keys": `${folder.id}/${folder.resourceKey}` }
      : {};
    let pageToken;
    do {
      const response = await fetch(`${API_BASE}?${listParams(folder, pageToken, statsOnly)}`, { signal, headers, cache: "no-store" });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || payload.incompleteSearch) throw listingError(payload, response.status);
      files.push(...(payload.files || []));
      pageToken = payload.nextPageToken;
    } while (pageToken);

    signal?.throwIfAborted();
    return storeListing(folder.id, files, statsOnly, sequence);
  }

  async function fetchBatch(folders, signal, statsOnly) {
    const boundary = `cse_${Math.random().toString(36).slice(2)}`;
    // The outer request is a multipart container; every inner request is a read-only GET.
    const parts = folders.map((folder) => {
      const resourceHeader = folder.resourceKey ? `X-Goog-Drive-Resource-Keys: ${folder.id}/${folder.resourceKey}\r\n` : "";
      return `--${boundary}\r\nContent-Type: application/http\r\n\r\nGET /drive/v3/files?${listParams(folder, undefined, statsOnly)}\r\n${resourceHeader}\r\n`;
    });
    const params = new URLSearchParams({ key: apiKey });
    const response = await fetch(`${BATCH_URL}?${params}`, {
      method: "POST",
      signal,
      headers: { "Content-Type": `multipart/mixed; boundary=${boundary}` },
      body: parts.join("") + `--${boundary}--\r\n`,
    });
    const responseBoundary = response.headers.get("content-type")?.match(/boundary="?([^";\s]+)/i)?.[1];
    if (!response.ok || !responseBoundary) throw new Error("Drive batch requests are unavailable.");

    const payloads = (await response.text()).trim().split(`--${responseBoundary}`).slice(1, -1).map((part) => {
      const responseStart = part.indexOf("HTTP/");
      if (responseStart < 0) throw new Error("Drive returned an invalid batch response.");
      const httpResponse = part.slice(responseStart);
      const headerBreak = httpResponse.match(/\r?\n\r?\n/);
      const status = Number(httpResponse.match(/^HTTP\/\d(?:\.\d)?\s+(\d+)/)?.[1]);
      if (!headerBreak || !status) throw new Error("Drive returned an invalid batch response.");
      const body = httpResponse.slice(headerBreak.index + headerBreak[0].length).trim();
      return { status, payload: JSON.parse(body) };
    });
    if (payloads.length !== folders.length) throw new Error("Drive returned a partial batch response.");
    return payloads;
  }

  async function readScanBatch(folders, signal, statsOnly) {
    if (batchingAvailable && folders.length > 1) {
      const sequence = ++listingSequence;
      try {
        const pages = await fetchBatch(folders, signal, statsOnly);
        signal?.throwIfAborted();
        return Promise.allSettled(pages.map(async ({ status, payload }, index) => {
          const folder = folders[index];
          if (status < 200 || status >= 300 || payload.incompleteSearch) throw listingError(payload, status);
          if (payload.nextPageToken) return fetchListing(folder, signal, statsOnly);
          return storeListing(folder.id, payload.files || [], statsOnly, sequence);
        }));
      } catch (error) {
        signal?.throwIfAborted();
        batchingAvailable = false;
      }
    }

    const limit = DIRECT_CONCURRENCY;
    const results = [];
    for (let offset = 0; offset < folders.length; offset += limit) {
      signal?.throwIfAborted();
      const page = await Promise.allSettled(folders.slice(offset, offset + limit)
        .map((folder) => fetchListing(folder, signal, statsOnly)));
      results.push(...page);
    }
    return results;
  }

  async function walkFolder(root, { signal, allowPartial = false, onProgress, statsOnly = allowPartial, useCache = allowPartial } = {}) {
    const tree = new Map();
    const seen = new Set([root.id]);
    const queue = [root];
    const listingCache = statsOnly ? statsCache : cache;
    const batchSize = statsOnly ? STATS_BATCH_SIZE : SCAN_BATCH_SIZE;
    const foldersPerWave = batchSize * PARALLEL_BATCHES;

    async function scanBatch(batch) {
      signal?.throwIfAborted();
      const listings = new Map();
      const pending = [];
      for (const folder of batch) {
        const cached = useCache && listingCache.get(folder.id);
        if (folder.capabilities?.canListChildren === false) {
          if (!allowPartial) throw new Error(`Drive does not allow reading “${folder.name}”.`);
          listings.set(folder.id, null);
        } else if (cached && Date.now() - cached.updatedAt < STATS_CACHE_MS) {
          listings.set(folder.id, cached.files);
        } else {
          pending.push(folder);
        }
      }
      const results = await readScanBatch(pending, signal, statsOnly);
      signal?.throwIfAborted();
      results.forEach((result, index) => {
        if (result.status === "rejected" && !allowPartial) throw result.reason;
        listings.set(pending[index].id, result.status === "fulfilled" ? result.value : null);
      });
      for (const folder of batch) {
        const files = listings.get(folder.id);
        tree.set(folder.id, files);
        for (const child of files || []) {
          if (isFolder(child) && !seen.has(child.id)) {
            seen.add(child.id);
            queue.push(child);
          }
        }
      }
      onProgress?.(tree);
    }

    for (let offset = 0; offset < queue.length;) {
      const end = Math.min(offset + foldersPerWave, queue.length);
      const wave = [];
      while (offset < end) {
        const next = Math.min(offset + batchSize, end);
        wave.push(scanBatch(queue.slice(offset, next)));
        offset = next;
      }
      await Promise.all(wave);
    }
    return tree;
  }

  function mediaUrl(file) {
    return fileUrl(file, { alt: "media", supportsAllDrives: "true" });
  }

  async function downloadFile(file, signal) {
    const exportFormat = workspaceExports[file.mimeType];
    const url = exportFormat ? fileUrl(file, { mimeType: exportFormat.mime }, "/export") : mediaUrl(file);
    const headers = file.resourceKey
      ? { "X-Goog-Drive-Resource-Keys": `${file.id}/${file.resourceKey}` }
      : {};
    const response = await fetch(url, { headers, signal });
    if (!response.ok || !response.body) {
      throw new Error(`Drive could not download “${file.name}”.`);
    }
    return response.body;
  }

  return { cachedFolder, listFolder, walkFolder, mediaUrl, downloadFile };
}

export function summarizeTree(tree) {
  const totals = new Map();
  for (const [id, children] of [...tree].reverse()) {
    const stats = { folders: 0, files: 0, bytes: 0, unknown: 0, incomplete: !children };
    for (const child of children || []) {
      if (isFolder(child)) {
        const nested = totals.get(child.id);
        stats.folders += 1 + (nested?.folders || 0);
        stats.files += nested?.files || 0;
        stats.bytes += nested?.bytes || 0;
        stats.unknown += nested?.unknown || 0;
        stats.incomplete ||= !nested || nested.incomplete;
      } else {
        stats.files++;
        if (child.size == null || child.size === "" || !Number.isFinite(Number(child.size))) stats.unknown++;
        else stats.bytes += Number(child.size);
      }
    }
    totals.set(id, stats);
  }
  return totals;
}

export function safeDownloadName(name) {
  const segment = String(name || "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().replace(/[. ]+$/, "");
  const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment);
  return reserved ? `_${segment}` : segment || "Untitled";
}
