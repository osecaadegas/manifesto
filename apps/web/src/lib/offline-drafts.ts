/**
 * Offline draft storage.
 *
 * Drafts of task submissions and evidence are kept in IndexedDB so that field
 * work does not depend on connectivity. Two rules govern this module:
 *
 *   1. A draft is NEVER presented as submitted. It stays a draft until the
 *      server confirms the write.
 *   2. Nothing that a decision depends on lives only here. Drafts are an
 *      input convenience, not a system of record.
 */

const DB_NAME = 'manifesto-drafts';
const STORE = 'drafts';
const VERSION = 1;

export interface Draft {
  id: string;
  kind: 'task_submission' | 'evidence' | 'dispute';
  organisationId: string;
  entityId: string;
  payload: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('by_entity', 'entityId');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function notifyChanged(): void {
  window.dispatchEvent(new CustomEvent('manifesto:drafts-changed'));
}

export async function saveDraft(
  draft: Omit<Draft, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
): Promise<Draft> {
  const db = await openDb();
  const now = new Date().toISOString();
  const record: Draft = {
    id: draft.id ?? `${draft.kind}:${draft.entityId}`,
    kind: draft.kind,
    organisationId: draft.organisationId,
    entityId: draft.entityId,
    payload: draft.payload,
    createdAt: now,
    updatedAt: now,
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  db.close();
  notifyChanged();
  return record;
}

export async function getDraft(kind: Draft['kind'], entityId: string): Promise<Draft | null> {
  const db = await openDb();
  const record = await new Promise<Draft | null>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(`${kind}:${entityId}`);
    request.onsuccess = () => resolve((request.result as Draft) ?? null);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return record;
}

export async function deleteDraft(kind: Draft['kind'], entityId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(`${kind}:${entityId}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  notifyChanged();
}

export async function listDrafts(): Promise<Draft[]> {
  const db = await openDb();
  const records = await new Promise<Draft[]>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).getAll();
    request.onsuccess = () => resolve((request.result as Draft[]) ?? []);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return records;
}

export async function countPendingDrafts(): Promise<number> {
  try {
    const drafts = await listDrafts();
    return drafts.length;
  } catch {
    return 0;
  }
}
