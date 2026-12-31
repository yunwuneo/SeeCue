const DATABASE_NAME = "seecue_public_web_v1";
export const SNAPSHOTS = "sqlite_snapshots";
export const SAFETY_BACKUPS = "sqlite_safety_backups";
export const MEDIA_BLOBS = "media_blobs";

export class BrowserStorageError extends Error {
  constructor(message: string, readonly statusCode = 503) {
    super(message);
    this.name = "BrowserStorageError";
  }
}

export function browserStorageError(error: unknown): Error {
  if (error instanceof DOMException && error.name === "QuotaExceededError") {
    return new BrowserStorageError("浏览器存储空间不足。请导出备份后释放空间，再重试。", 507);
  }
  return error instanceof Error ? error : new BrowserStorageError("浏览器存储暂不可用，请检查站点存储权限。");
}

export function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(browserStorageError(request.error));
  });
}

export async function openBrowserDatabase(): Promise<IDBDatabase> {
  const request = indexedDB.open(DATABASE_NAME, 1);
  request.onupgradeneeded = () => {
    for (const store of [SNAPSHOTS, SAFETY_BACKUPS, MEDIA_BLOBS]) {
      if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store);
    }
  };
  const db = await requestResult(request);
  db.onversionchange = () => db.close();
  return db;
}

export async function useObjectStore<T>(
  db: IDBDatabase,
  name: string,
  mode: IDBTransactionMode,
  use: (store: IDBObjectStore) => Promise<T>
): Promise<T> {
  const transaction = db.transaction(name, mode, mode === "readwrite" ? { durability: "strict" } : undefined);
  const finished = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(browserStorageError(transaction.error));
  });
  try {
    const [result] = await Promise.all([use(transaction.objectStore(name)), finished]);
    return result;
  } catch (error) {
    try {
      transaction.abort();
    } catch {
      // Already complete or aborted.
    }
    await finished.catch(() => {});
    throw browserStorageError(error);
  }
}
