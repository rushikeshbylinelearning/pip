export const CLIENT_CHUNK_SIZE = 5 * 1024 * 1024;
const MAX_PARALLEL = 3;
const MAX_RETRIES = 5;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type UploadProgress = {
  loaded: number;
  total: number;
  speedBps: number;
  etaSec: number | null;
};

export async function uploadFileResumable(input: {
  importId: string;
  file: File;
  fileId: string;
  totalChunks: number;
  initialReceived: number[];
  paused: () => boolean;
  onProgress: (progress: UploadProgress) => void;
}) {
  const { file, importId, fileId, totalChunks, initialReceived, paused, onProgress } =
    input;

  const received = new Set(initialReceived);
  const missing: number[] = [];
  for (let i = 0; i < totalChunks; i++) {
    if (!received.has(i)) missing.push(i);
  }

  let loadedBytes = 0;
  for (const idx of received) {
    const start = idx * CLIENT_CHUNK_SIZE;
    const end = Math.min(file.size, start + CLIENT_CHUNK_SIZE);
    loadedBytes += end - start;
  }

  const startedAt = Date.now();

  const report = () => {
    const elapsed = (Date.now() - startedAt) / 1000;
    const speed = elapsed > 0 ? loadedBytes / elapsed : 0;
    const remaining = file.size - loadedBytes;
    onProgress({
      loaded: loadedBytes,
      total: file.size,
      speedBps: speed,
      etaSec: speed > 0 ? remaining / speed : null,
    });
  };

  report();

  let cursor = 0;

  async function uploadOne(chunkIndex: number) {
    const start = chunkIndex * CLIENT_CHUNK_SIZE;
    const end = Math.min(file.size, start + CLIENT_CHUNK_SIZE);
    const blob = file.slice(start, end);

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      const res = await fetch(
        `/api/imports/${importId}/files/${fileId}/chunks/${chunkIndex}`,
        {
          method: "PUT",
          body: blob,
        },
      );
      if (res.ok) {
        loadedBytes += end - start;
        report();
        return;
      }
      await sleep(500 * 2 ** attempt);
    }
    throw new Error(`Chunk ${chunkIndex} failed after retries`);
  }

  async function worker() {
    while (cursor < missing.length) {
      if (paused()) {
        await sleep(300);
        continue;
      }
      const index = missing[cursor];
      cursor++;
      await uploadOne(index);
    }
  }

  const workers = Array.from({ length: MAX_PARALLEL }, () => worker());
  await Promise.all(workers);

  const completeRes = await fetch(
    `/api/imports/${importId}/files/${fileId}/complete`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ allowDuplicate: true }),
    },
  );

  if (!completeRes.ok) {
    const body = (await completeRes.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(body.error ?? "Failed to finalize upload");
  }

  return completeRes.json();
}