import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import {
  hashFileAtPath,
  isSkippablePathEntry,
} from "@/modules/imports/folder-import/sheet-selection";
import {
  isSupportedDataFile,
} from "@/modules/imports/local-file-ingest";

export type DiscoveredFile = {
  absolutePath: string;
  relativePath: string;
  sha256: string;
};

export type DiscoverFilesResult = {
  files: DiscoveredFile[];
  shaDuplicates: Array<{
    skippedPath: string;
    keptPath: string;
    sha256: string;
  }>;
  skipped: Array<{ path: string; reason: string }>;
};

export async function discoverDataFiles(
  rootFolder: string,
): Promise<DiscoverFilesResult> {
  const resolvedRoot = path.resolve(rootFolder);
  const candidates: string[] = [];

  async function walk(dir: string): Promise<void> {
    let entries: string[];
    try {
      entries = await readdir(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      if (isSkippablePathEntry(name)) continue;
      const full = path.join(dir, name);
      let st;
      try {
        st = await stat(full);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        await walk(full);
        continue;
      }
      if (!st.isFile()) continue;
      if (!isSupportedDataFile(name)) continue;
      candidates.push(full);
    }
  }

  await walk(resolvedRoot);
  candidates.sort((a, b) => a.localeCompare(b));

  const bySha = new Map<string, DiscoveredFile>();
  const shaDuplicates: DiscoverFilesResult["shaDuplicates"] = [];
  const skipped: DiscoverFilesResult["skipped"] = [];
  const files: DiscoveredFile[] = [];

  for (const absolutePath of candidates) {
  const relativePath = path.relative(resolvedRoot, absolutePath).split(path.sep).join("/");
    let sha256: string;
    try {
      sha256 = await hashFileAtPath(absolutePath);
    } catch (error) {
      skipped.push({
        path: relativePath,
        reason:
          error instanceof Error ? error.message : "Could not hash file",
      });
      continue;
    }

    const prior = bySha.get(sha256);
    if (prior) {
      shaDuplicates.push({
        skippedPath: relativePath,
        keptPath: prior.relativePath,
        sha256,
      });
      continue;
    }

    const entry: DiscoveredFile = { absolutePath, relativePath, sha256 };
    bySha.set(sha256, entry);
    files.push(entry);
  }

  return { files, shaDuplicates, skipped };
}