import { newUuid } from '../utils/security';

export interface OutboxMetadata {
  operationId: string;
  type: 'REGISTER_PATIENT' | 'CREATE_INVOICE';
  createdAt: string;
}

export interface DecryptedOutboxItem extends OutboxMetadata {
  payload: unknown;
}

interface StoredEncryptedRecord extends OutboxMetadata {
  iv: Uint8Array;
  ciphertext: ArrayBuffer;
}

const DB_NAME = 'sunrise_hmis_offline_db';
const STORE_NAME = 'outbox_enc_v2';

// Non-extractable AES-GCM key generated per browser session and held strictly in memory.
// After sign-out or page reload, previously encrypted IndexedDB entries cannot be read.
let sessionKeyPromise: Promise<CryptoKey> | null = null;

async function getSessionKey(): Promise<CryptoKey> {
  if (!sessionKeyPromise) {
    sessionKeyPromise = crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false, // non-extractable
      ['encrypt', 'decrypt']
    );
  }
  return sessionKeyPromise;
}

export function rotateOutboxSessionKey(): void {
  sessionKeyPromise = null;
}

export async function encryptOutboxPayload(
  payload: unknown
): Promise<{ iv: Uint8Array; ciphertext: ArrayBuffer }> {
  const key = await getSessionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return { iv, ciphertext };
}

export async function decryptOutboxPayload(
  iv: Uint8Array,
  ciphertext: ArrayBuffer
): Promise<unknown> {
  const key = await getSessionKey();
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) },
    key,
    ciphertext
  );
  const text = new TextDecoder().decode(plainBuf);
  return JSON.parse(text);
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      if (req.result.objectStoreNames.contains('outbox')) {
        req.result.deleteObjectStore('outbox');
      }
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME, { keyPath: 'operationId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineOperation(
  type: OutboxMetadata['type'],
  payload: unknown
): Promise<OutboxMetadata> {
  const { iv, ciphertext } = await encryptOutboxPayload(payload);
  const record: StoredEncryptedRecord = {
    operationId: newUuid(),
    type,
    createdAt: new Date().toISOString(),
    iv,
    ciphertext,
  };
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return {
    operationId: record.operationId,
    type: record.type,
    createdAt: record.createdAt,
  };
}

export async function listOfflineMetadata(): Promise<OutboxMetadata[]> {
  try {
    const db = await openDb();
    const raw = await new Promise<StoredEncryptedRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result as StoredEncryptedRecord[]);
      req.onerror = () => reject(req.error);
    });
    return raw.map(({ operationId, type, createdAt }) => ({ operationId, type, createdAt }));
  } catch {
    return [];
  }
}

export async function listOfflineOperations(): Promise<DecryptedOutboxItem[]> {
  try {
    const db = await openDb();
    const raw = await new Promise<StoredEncryptedRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result as StoredEncryptedRecord[]);
      req.onerror = () => reject(req.error);
    });
    const decrypted: DecryptedOutboxItem[] = [];
    for (const rec of raw) {
      try {
        const payload = await decryptOutboxPayload(rec.iv, rec.ciphertext);
        decrypted.push({
          operationId: rec.operationId,
          type: rec.type,
          createdAt: rec.createdAt,
          payload,
        });
      } catch {
        // Record encrypted by a prior session key is permanently unreadable — purge it
        await removeOfflineOperation(rec.operationId);
      }
    }
    return decrypted;
  } catch {
    return [];
  }
}

export async function removeOfflineOperation(operationId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(operationId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearOfflineOutbox(): Promise<void> {
  rotateOutboxSessionKey();
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore when IndexedDB is unavailable (e.g., SSR/tests)
  }
}
