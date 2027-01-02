import { createReadStream } from "node:fs";
import { readFirstBytesFromPath } from "./file-io";
import {
  assertExtensionMatchesMagic,
  detectFileKindFromBuffer,
} from "./file-magic";

/**
 * Malware scan hook — extend with ClamAV / Defender integration when configured.
 */
export async function scanUploadedFile(path: string): Promise<void> {
  void path;
  if (process.env.IMPORT_MALWARE_SCAN_URL) {
    // Reserved for external scanner integration
  }
}

export async function validateAssembledFile(
  path: string,
  originalName: string,
): Promise<ReturnType<typeof detectFileKindFromBuffer>> {
  const head = await readFirstBytesFromPath(path, 16);
  const kind = detectFileKindFromBuffer(head, originalName);
  assertExtensionMatchesMagic(originalName, kind);
  await scanUploadedFile(path);
  return kind;
}

export async function hashFileSha256(path: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(path);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}