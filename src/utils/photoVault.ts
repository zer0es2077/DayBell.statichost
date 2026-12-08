// Offline IndexedDB media vault for compressed whiteboard & worksheet photos.
// Keeps localStorage fast and free of quota crashes with zero server hosting cost.

const DB_NAME = 'daybell_media_v1';
const STORE_NAME = 'photos';
const DB_VERSION = 1;

export interface StoredWhiteboardPhoto {
  id: string;
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  caption: string;
  createdAt: string;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open photo vault.'));
  });
}

/**
 * Compresses an uploaded/captured image on an offscreen canvas (max 1280px longest edge)
 * to keep offline storage tiny (~80–160 KB per classroom board photo).
 */
export async function compressImageFile(
  file: File,
  maxDimension = 1280,
  quality = 0.78,
): Promise<{ blob: Blob; mimeType: string; width: number; height: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode selected image.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 600) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { blob: file, mimeType: file.type || 'image/jpeg', width, height };
    }
    ctx.drawImage(img, 0, 0, width, height);

    const preferredType = 'image/webp';
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), preferredType, quality),
    );
    if (blob && blob.size > 0) {
      return { blob, mimeType: blob.type || preferredType, width, height };
    }
    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality),
    );
    return {
      blob: jpegBlob || file,
      mimeType: jpegBlob?.type || file.type || 'image/jpeg',
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function saveWhiteboardPhoto(
  file: File,
  caption = '',
): Promise<StoredWhiteboardPhoto> {
  const compressed = await compressImageFile(file);
  const record: StoredWhiteboardPhoto = {
    id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    blob: compressed.blob,
    mimeType: compressed.mimeType,
    width: compressed.width,
    height: compressed.height,
    sizeBytes: compressed.blob.size,
    caption: caption.trim().slice(0, 120),
    createdAt: new Date().toISOString(),
  };

  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not save photo.'));
  });
  db.close();
  return record;
}

export async function getWhiteboardPhotosByIds(
  ids: string[],
): Promise<StoredWhiteboardPhoto[]> {
  if (!ids.length) return [];
  const db = await openVaultDb();
  try {
    return await new Promise<StoredWhiteboardPhoto[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const out: StoredWhiteboardPhoto[] = [];
      let remaining = ids.length;
      ids.forEach((id) => {
        const req = store.get(id);
        req.onsuccess = () => {
          if (req.result) out.push(req.result as StoredWhiteboardPhoto);
          remaining -= 1;
          if (remaining === 0) resolve(out);
        };
        req.onerror = () => {
          remaining -= 1;
          if (remaining === 0) resolve(out);
        };
      });
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function deleteWhiteboardPhoto(id: string): Promise<void> {
  const db = await openVaultDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
