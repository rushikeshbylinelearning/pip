import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join, normalize, posix } from "node:path";
import { pipeline } from "node:stream/promises";
import { ZIP_MAX_COMPRESSION_RATIO, ZIP_MAX_ENTRIES, ZIP_MAX_UNCOMPRESSED_BYTES } from "./batch-limits";
import { extnameLower } from "./files";
import yauzl from "yauzl";

const SUPPORTED_IN_ZIP = new Set([".csv", ".xlsx", ".xls"]);

export type ZipExtractedMember = {
  relativePath: string;
  outPath: string;
  uncompressedSize: number;
};

export class ZipSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZipSecurityError";
  }
}

export function isSafeZipEntryName(name: string): boolean {
  return safeEntryName(name) !== null;
}

function safeEntryName(name: string): string | null {
  const cleaned = name.replace(/\\/g, "/");
  const n = posix.normalize(cleaned);
  if (n.startsWith("../") || n.startsWith("/") || n.includes("\0")) {
    return null;
  }
  return n;
}

export async function extractZipSafely(
  zipPath: string,
  destDir: string,
): Promise<ZipExtractedMember[]> {
  await mkdir(destDir, { recursive: true });

  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true }, (err, zipfile) => {
      if (err || !zipfile) {
        reject(err ?? new Error("Could not open zip"));
        return;
      }

      const members: ZipExtractedMember[] = [];
      let entryCount = 0;
      let totalUncompressed = 0;

      zipfile.on("entry", (entry) => {
        entryCount++;
        if (entryCount > ZIP_MAX_ENTRIES) {
          zipfile.close();
          reject(
            new ZipSecurityError(
              `ZIP has more than ${ZIP_MAX_ENTRIES} entries`,
            ),
          );
          return;
        }

        const safeName = safeEntryName(entry.fileName);
        if (!safeName || entry.fileName.endsWith("/")) {
          zipfile.readEntry();
          return;
        }

        const ext = extnameLower(safeName);
        if (!SUPPORTED_IN_ZIP.has(ext)) {
          zipfile.readEntry();
          return;
        }

        const uncompressed = entry.uncompressedSize;
        if (uncompressed <= 0) {
          zipfile.readEntry();
          return;
        }

        totalUncompressed += uncompressed;
        if (totalUncompressed > ZIP_MAX_UNCOMPRESSED_BYTES) {
          zipfile.close();
          reject(new ZipSecurityError("ZIP uncompressed size exceeds limit"));
          return;
        }

        if (
          entry.compressedSize > 0 &&
          uncompressed / entry.compressedSize > ZIP_MAX_COMPRESSION_RATIO
        ) {
          zipfile.close();
          reject(new ZipSecurityError("ZIP compression ratio exceeds limit"));
          return;
        }

        zipfile.openReadStream(entry, async (streamErr, readStream) => {
          if (streamErr || !readStream) {
            reject(streamErr ?? new Error("Could not read zip entry"));
            return;
          }

          const baseName = safeName.split("/").pop() ?? safeName;
          const outPath = join(destDir, `${members.length}_${baseName}`);
          const resolved = normalize(outPath);
          if (!resolved.startsWith(normalize(destDir))) {
            zipfile.close();
            reject(new ZipSecurityError("Path traversal in zip entry"));
            return;
          }

          try {
            await pipeline(readStream, createWriteStream(outPath));
            members.push({
              relativePath: safeName,
              outPath,
              uncompressedSize: uncompressed,
            });
            zipfile.readEntry();
          } catch (pipeErr) {
            zipfile.close();
            reject(pipeErr);
          }
        });
      });

      zipfile.on("end", () => resolve(members));
      zipfile.on("error", reject);
      zipfile.readEntry();
    });
  });
}

export async function cleanupExtractDir(dir: string) {
  await rm(dir, { recursive: true, force: true });
}