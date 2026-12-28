const SUPPORTED_EXT = new Set([".csv", ".xlsx", ".xls", ".zip"]);

function hasSupportedExt(name: string): boolean {
  const i = name.lastIndexOf(".");
  if (i === -1) return false;
  return SUPPORTED_EXT.has(name.slice(i).toLowerCase());
}

export type CollectedDrop = {
  files: File[];
  skipped: { name: string; reason: string }[];
};

async function readEntryFile(entry: FileSystemFileEntry): Promise<File | null> {
  return new Promise((resolve) => {
    entry.file((f) => resolve(f), () => resolve(null));
  });
}

async function walkDirectoryEntry(
  entry: FileSystemDirectoryEntry,
  prefix: string,
): Promise<CollectedDrop> {
  const out: CollectedDrop = { files: [], skipped: [] };
  const reader = entry.createReader();

  const readBatch = (): Promise<FileSystemEntry[]> =>
    new Promise((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });

  let entries = await readBatch();
  while (entries.length) {
    for (const child of entries) {
      if (child.isFile) {
        const file = await readEntryFile(child as FileSystemFileEntry);
        if (!file) continue;
        const path = prefix ? `${prefix}/${file.name}` : file.name;
        if (hasSupportedExt(file.name)) {
          out.files.push(file);
        } else {
          out.skipped.push({ name: path, reason: "unsupported type" });
        }
      } else if (child.isDirectory) {
        const nested = await walkDirectoryEntry(
          child as FileSystemDirectoryEntry,
          prefix ? `${prefix}/${child.name}` : child.name,
        );
        out.files.push(...nested.files);
        out.skipped.push(...nested.skipped);
      }
    }
    entries = await readBatch();
  }
  return out;
}

export async function collectFilesFromDataTransfer(
  dt: DataTransfer,
): Promise<CollectedDrop> {
  const files: File[] = [];
  const skipped: CollectedDrop["skipped"] = [];
  const items = [...dt.items];

  for (const item of items) {
    const entry = item.webkitGetAsEntry?.() ?? null;
    if (entry) {
      if (entry.isDirectory) {
        const nested = await walkDirectoryEntry(
          entry as FileSystemDirectoryEntry,
          entry.name,
        );
        files.push(...nested.files);
        skipped.push(...nested.skipped);
        continue;
      }
      if (entry.isFile) {
        const file = await readEntryFile(entry as FileSystemFileEntry);
        if (file) {
          if (hasSupportedExt(file.name)) files.push(file);
          else skipped.push({ name: file.name, reason: "unsupported type" });
        }
        continue;
      }
    }
    const f = item.getAsFile();
    if (f) {
      if (hasSupportedExt(f.name)) files.push(f);
      else skipped.push({ name: f.name, reason: "unsupported type" });
    }
  }

  if (!files.length && dt.files?.length) {
    for (const f of Array.from(dt.files)) {
      if (hasSupportedExt(f.name)) files.push(f);
      else skipped.push({ name: f.name, reason: "unsupported type" });
    }
  }

  return { files, skipped };
}

export function summarizeSkipped(skipped: CollectedDrop["skipped"]): string | null {
  if (!skipped.length) return null;
  const byExt = new Map<string, number>();
  for (const s of skipped) {
    const ext = s.name.includes(".")
      ? s.name.slice(s.name.lastIndexOf(".")).toLowerCase()
      : "(no ext)";
    byExt.set(ext, (byExt.get(ext) ?? 0) + 1);
  }
  const parts = [...byExt.entries()].map(([ext, n]) => `${n} ${ext}`);
  return `Skipped ${skipped.length} file(s): ${parts.join(", ")}`;
}