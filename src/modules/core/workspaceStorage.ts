import { parseAndVerifyManifest } from '../manifest/manifest';
import type { ChmMpmManifestV1 } from '../manifest/manifest';

const DB_NAME = 'chm-mpm-workspace-v1';
const DB_VERSION = 1;
const STORE_NAME = 'drafts';
const DRAFT_KEY = 'current';

function openWorkspaceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open workspace IndexedDB'));
  });
}

export async function saveWorkspaceDraft(manifest: ChmMpmManifestV1): Promise<void> {
  const db = await openWorkspaceDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(manifest, DRAFT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save workspace draft'));
    });
  } finally {
    db.close();
  }
}

export async function loadWorkspaceDraft(): Promise<ChmMpmManifestV1 | null> {
  const db = await openWorkspaceDb();
  try {
    const raw = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(DRAFT_KEY);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error ?? new Error('Failed to load workspace draft'));
    });
    if (!raw || typeof raw !== 'object') return null;
    const validated = await parseAndVerifyManifest(JSON.stringify(raw));
    if (!validated.manifest) {
      return null;
    }
    return validated.manifest;
  } finally {
    db.close();
  }
}

export async function clearWorkspaceStorage(): Promise<void> {
  if (typeof indexedDB !== 'undefined') {
    const db = await openWorkspaceDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to clear workspace'));
      });
    } finally {
      db.close();
    }
  }
}

export function getMpmPreference(key: string, fallback: string): string {
  try {
    return localStorage.getItem(`chm_mpm_${key}`) ?? fallback;
  } catch {
    return fallback;
  }
}

export function setMpmPreference(key: string, value: string): void {
  try {
    localStorage.setItem(`chm_mpm_${key}`, value);
  } catch {
    // ignore storage quota / private mode errors
  }
}
