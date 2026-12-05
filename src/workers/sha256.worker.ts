/// <reference lib="webworker" />
import { sha256 } from '@noble/hashes/sha2.js';

const CHUNK_BYTES = 2 * 1024 * 1024; // 2 MiB chunks

interface HashRequest {
  type: 'hash';
  id: string;
  file: Blob;
  maxBytes: number;
}

interface AbortRequest {
  type: 'abort';
  id: string;
}

type WorkerInMessage = HashRequest | AbortRequest;

const abortedIds = new Set<string>();

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

self.onmessage = async (event: MessageEvent<WorkerInMessage>) => {
  const msg = event.data;
  if (msg.type === 'abort') {
    abortedIds.add(msg.id);
    return;
  }

  const { id, file, maxBytes } = msg;
  abortedIds.delete(id);

  try {
    if (file.size > maxBytes) {
      self.postMessage({
        type: 'error',
        id,
        error: `File size (${file.size} bytes) exceeds configured hash limit (${maxBytes} bytes).`,
      });
      return;
    }

    const hasher = sha256.create();
    const total = file.size;
    let offset = 0;
    let lastReport = 0;

    while (offset < total) {
      if (abortedIds.has(id)) {
        abortedIds.delete(id);
        self.postMessage({ type: 'aborted', id });
        return;
      }
      const end = Math.min(total, offset + CHUNK_BYTES);
      const sliceBuf = await file.slice(offset, end).arrayBuffer();
      hasher.update(new Uint8Array(sliceBuf));
      offset = end;

      const now = performance.now();
      if (now - lastReport >= 100 || offset === total) {
        lastReport = now;
        self.postMessage({
          type: 'progress',
          id,
          processedBytes: offset,
          totalBytes: total,
        });
      }
    }

    const digest = hasher.digest();
    self.postMessage({
      type: 'done',
      id,
      sha256Hex: bytesToHex(digest),
      byteLength: total,
    });
  } catch (err) {
    self.postMessage({
      type: 'error',
      id,
      error: err instanceof Error ? err.message : 'Streaming SHA-256 failed.',
    });
  }
};
