import type { PendingMutation } from './types';

const DB_NAME = 'qiya-duty';
const DB_VERSION = 1;
const STORE = 'pending-mutations';

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'clientMutationId' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

export async function loadPending(): Promise<PendingMutation[]> {
  const db = await openQueueDb();
  try {
    const tx = db.transaction(STORE, 'readonly');
    return await requestToPromise(tx.objectStore(STORE).getAll() as IDBRequest<PendingMutation[]>);
  } finally { db.close(); }
}

export async function putPending(item: PendingMutation): Promise<void> {
  const db = await openQueueDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    await requestToPromise(tx.objectStore(STORE).put(item));
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error ?? new Error('IndexedDB commit failed')); tx.onabort = () => reject(tx.error ?? new Error('IndexedDB commit aborted')); });
  } finally { db.close(); }
}

export async function deletePending(clientMutationId: string): Promise<void> {
  const db = await openQueueDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    await requestToPromise(tx.objectStore(STORE).delete(clientMutationId));
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error ?? new Error('IndexedDB commit failed')); tx.onabort = () => reject(tx.error ?? new Error('IndexedDB commit aborted')); });
  } finally { db.close(); }
}
