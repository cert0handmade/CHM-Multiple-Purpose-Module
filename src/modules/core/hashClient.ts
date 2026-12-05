import { sha256 } from '@noble/hashes/sha2.js';
import { MPM_RESOURCE_BUDGET } from './resourceBudget';

const FALLBACK_CHUNK_BYTES = 2 * 1024 * 1024;

export interface StreamHashOptions {
  maxBytes?: number;
  signal?: AbortSignal;
  onProgress?: (processedBytes: number, totalBytes: number) => void;
  /** Optional concurrency override; defaults to the global bounded hash queue. */
  bypassQueue?: boolean;
}

export interface StreamHashResult {
  sha256Hex: string;
  byteLength: number;
}

export interface HashQueueStatus {
  active: number;
  queued: number;
  concurrency: number;
}

interface QueuedTask<T> {
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
  signal?: AbortSignal;
  onAbort?: () => void;
}

/**
 * Bounded concurrency queue for SHA-256 hashing so selecting many files never
 * spawns uncontrolled Web Workers or saturates memory/CPU.
 */
export class BoundedHashQueue {
  private concurrency: number;
  private active = 0;
  private queue: Array<QueuedTask<unknown>> = [];
  private listeners = new Set<(status: HashQueueStatus) => void>();

  constructor(concurrency = 2) {
    this.concurrency = Math.max(1, Math.min(4, Math.floor(concurrency)));
  }

  setConcurrency(next: number): void {
    this.concurrency = Math.max(1, Math.min(4, Math.floor(next)));
    this.drain();
    this.emit();
  }

  getStatus(): HashQueueStatus {
    return {
      active: this.active,
      queued: this.queue.length,
      concurrency: this.concurrency,
    };
  }

  subscribe(listener: (status: HashQueueStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  enqueue<T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('Hashing aborted', 'AbortError'));
    }

    return new Promise<T>((resolve, reject) => {
      const task: QueuedTask<unknown> = {
        run,
        resolve: resolve as (value: unknown) => void,
        reject,
        signal,
      };

      if (signal) {
        const onAbort = () => {
          const idx = this.queue.indexOf(task);
          if (idx !== -1) {
            this.queue.splice(idx, 1);
            this.emit();
            reject(new DOMException('Hashing aborted', 'AbortError'));
          }
        };
        task.onAbort = onAbort;
        signal.addEventListener('abort', onAbort, { once: true });
      }

      this.queue.push(task);
      this.emit();
      this.drain();
    });
  }

  private drain(): void {
    while (this.active < this.concurrency && this.queue.length > 0) {
      const task = this.queue.shift()!;
      if (task.signal && task.onAbort) {
        task.signal.removeEventListener('abort', task.onAbort);
      }
      if (task.signal?.aborted) {
        task.reject(new DOMException('Hashing aborted', 'AbortError'));
        continue;
      }
      this.active++;
      this.emit();
      task
        .run()
        .then(task.resolve, task.reject)
        .finally(() => {
          this.active = Math.max(0, this.active - 1);
          this.emit();
          this.drain();
        });
    }
  }

  private emit(): void {
    const snapshot = this.getStatus();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

export const globalHashQueue = new BoundedHashQueue(2);

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/.test(clean)) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function sha256BytesSync(data: Uint8Array): Uint8Array {
  return sha256(data);
}

export function sha256HexSync(data: Uint8Array): string {
  return bytesToHex(sha256(data));
}

/**
 * Computes incremental streaming SHA-256 in 2 MiB chunks through a bounded concurrency queue.
 * Uses a dedicated Web Worker in browsers; falls back to chunked async hashing in jsdom/Node tests.
 */
export async function computeStreamingSha256(
  file: Blob,
  options: StreamHashOptions = {},
): Promise<StreamHashResult> {
  const maxBytes = options.maxBytes ?? MPM_RESOURCE_BUDGET.hashMaxFileBytes;
  if (file.size > maxBytes) {
    throw new Error(`File size (${file.size} B) exceeds maximum hash budget (${maxBytes} B).`);
  }

  const execute = async (): Promise<StreamHashResult> => {
    if (typeof Worker !== 'undefined') {
      try {
        return await computeInWorker(file, maxBytes, options.signal, options.onProgress);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        // Fallback gracefully if Worker cannot be constructed (e.g., jsdom or restricted test env)
      }
    }
    return computeChunkedFallback(file, options.signal, options.onProgress);
  };

  if (options.bypassQueue) {
    return execute();
  }
  return globalHashQueue.enqueue(execute, options.signal);
}

function computeInWorker(
  file: Blob,
  maxBytes: number,
  signal?: AbortSignal,
  onProgress?: (processedBytes: number, totalBytes: number) => void,
): Promise<StreamHashResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../../workers/sha256.worker.ts', import.meta.url), {
      type: 'module',
    });
    const id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
      worker.terminate();
    };

    const onAbort = () => {
      worker.postMessage({ type: 'abort', id });
      cleanup();
      reject(new DOMException('Hashing aborted', 'AbortError'));
    };

    if (signal?.aborted) {
      cleanup();
      reject(new DOMException('Hashing aborted', 'AbortError'));
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    worker.onmessage = (e: MessageEvent) => {
      const msg = e.data;
      if (msg.id !== id) return;
      if (msg.type === 'progress') {
        onProgress?.(msg.processedBytes, msg.totalBytes);
      } else if (msg.type === 'done') {
        cleanup();
        resolve({ sha256Hex: msg.sha256Hex, byteLength: msg.byteLength });
      } else if (msg.type === 'aborted') {
        cleanup();
        reject(new DOMException('Hashing aborted', 'AbortError'));
      } else if (msg.type === 'error') {
        cleanup();
        reject(new Error(msg.error));
      }
    };

    worker.onerror = (err) => {
      cleanup();
      reject(new Error(err.message || 'SHA-256 Worker error'));
    };

    worker.postMessage({ type: 'hash', id, file, maxBytes });
  });
}

async function computeChunkedFallback(
  file: Blob,
  signal?: AbortSignal,
  onProgress?: (processedBytes: number, totalBytes: number) => void,
): Promise<StreamHashResult> {
  const hasher = sha256.create();
  const total = file.size;
  let offset = 0;

  while (offset < total) {
    if (signal?.aborted) {
      throw new DOMException('Hashing aborted', 'AbortError');
    }
    const end = Math.min(total, offset + FALLBACK_CHUNK_BYTES);
    const buf = await file.slice(offset, end).arrayBuffer();
    hasher.update(new Uint8Array(buf));
    offset = end;
    onProgress?.(offset, total);
    await new Promise((r) => setTimeout(r, 0));
  }

  return { sha256Hex: bytesToHex(hasher.digest()), byteLength: total };
}
