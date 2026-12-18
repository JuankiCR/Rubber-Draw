import type { ExcalidrawElementLike } from '@rubber-draw/domain';

export interface LocalDraft {
  diagramId: string;
  revision: number;
  elements: ExcalidrawElementLike[];
  appState: Record<string, unknown>;
  dirty: boolean;
  savedAt: string;
}

const DB_NAME = 'rubber-draw-offline';
const STORE_NAME = 'drafts';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'diagramId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getLocalDraft(diagramId: string): Promise<LocalDraft | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(diagramId);
      req.onsuccess = () => resolve((req.result as LocalDraft | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLocalDraft(draft: LocalDraft): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(draft);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function markDraftSynced(diagramId: string, revision: number): Promise<void> {
  const existing = await getLocalDraft(diagramId);
  if (!existing) return;
  await saveLocalDraft({
    ...existing,
    revision,
    dirty: false,
    savedAt: new Date().toISOString(),
  });
}

export async function deleteLocalDraft(diagramId: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(diagramId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
