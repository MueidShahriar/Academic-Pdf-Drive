import { BROWSER_ZIP_BYTES, isFolder, safeDownloadName, workspaceExports } from "./drive-library.js";

const SHORTCUT = "application/vnd.google-apps.shortcut";

function buildEntries(root, tree) {
  const entries = [];
  const seen = new Set();
  function addDirectory(folder, path) {
    if (seen.has(folder.id)) throw new Error("This folder structure could not be archived.");
    seen.add(folder.id);
    entries.push({ path });
    const usedNames = new Set();
    for (const child of tree.get(folder.id)) {
      const isDirectory = isFolder(child);
      const exportType = workspaceExports[child.mimeType];
      const extension = child.mimeType === SHORTCUT ? ".url" : exportType?.extension;
      let base = safeDownloadName(child.name);
      if (extension && !base.toLowerCase().endsWith(extension)) base += extension;

      let name = base;
      const dot = isDirectory ? -1 : base.lastIndexOf(".");
      for (let index = 2; usedNames.has(name.toLowerCase()); index++) {
        name = dot > 0 ? `${base.slice(0, dot)} (${index})${base.slice(dot)}` : `${base} (${index})`;
      }
      usedNames.add(name.toLowerCase());
      if (isDirectory) addDirectory(child, `${path}${name}/`);
      else entries.push({ path: path + name, file: child });
    }
  }
  addDirectory(root, `${safeDownloadName(root.name)}/`);
  return entries;
}

export function zipFilename(name) {
  return `${safeDownloadName(name)}.zip`;
}

export async function createFolderZip(root, library, { signal, onProgress, writable }) {
  const [tree, { ZipWriter }] = await Promise.all([
    library.walkFolder(root, { signal }),
    import("./assets/vendor/zip-writer.mjs"),
  ]);
  const entries = buildEntries(root, tree);
  const files = entries.filter((entry) => entry.file);
  const estimatedBytes = files.reduce((total, { file }) =>
    total + (workspaceExports[file.mimeType] ? 0 : Number(file.size) || 0), 0);
  const limitError = () => new RangeError("This folder is too large for an in-memory ZIP.");
  if (!writable && estimatedBytes >= BROWSER_ZIP_BYTES) throw limitError();

  const parts = [];
  let bytes = 0;
  const output = new WritableStream({
    write(chunk) {
      bytes += chunk.byteLength;
      if (writable) return writable.write(chunk);
      if (bytes > BROWSER_ZIP_BYTES) throw limitError();
      parts.push(chunk);
    },
  });
  const archive = new ZipWriter(output, { level: 0, zip64: Boolean(writable), useWebWorkers: false });
  let completed = 0;
  for (const { path, file } of entries) {
    signal.throwIfAborted();
    if (!file) {
      await archive.add(path, undefined, { directory: true, signal });
      continue;
    }

    onProgress(completed, files.length, file.name);
    let input;
    if (file.mimeType === SHORTCUT) {
      const targetId = file.shortcutDetails?.targetId || file.id;
      const key = file.shortcutDetails?.targetResourceKey;
      const url = `https://drive.google.com/open?id=${encodeURIComponent(targetId)}${key ? "&resourcekey=" + encodeURIComponent(key) : ""}`;
      input = new Blob([`[InternetShortcut]\r\nURL=${url}\r\n`]).stream();
    } else {
      if (file.capabilities?.canDownload === false) throw new Error(`Drive does not allow downloading “${file.name}”.`);
      input = await library.downloadFile(file, signal);
    }
    await archive.add(path, input, { signal });
    completed++;
  }
  onProgress(completed, files.length);
  await archive.close();
  signal.throwIfAborted();
  if (writable) {
    await writable.close();
    return { bytes };
  }
  return { blob: new Blob(parts, { type: "application/zip" }), bytes, filename: zipFilename(root.name) };
}
