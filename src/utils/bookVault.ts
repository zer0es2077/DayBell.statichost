// Offline IndexedDB vault for digital textbooks (PDFs) and multi-page book scans.
// Stored 100% locally on the student's laptop/tablet: $0 hosting cost, instant offline access in school.

const DB_NAME = 'daybell_books_v1';
const DB_VERSION = 1;
const BOOKS_STORE = 'books';
const PAGES_STORE = 'pages';
const PDFS_STORE = 'pdfs';

export type DigitalBookCategory =
  | 'textbook'
  | 'workbook'
  | 'scans'
  | 'handout'
  | 'reader';

export type DigitalBookFormat = 'pdf' | 'scan-pack';

export interface BookBookmark {
  id: string;
  page: number; // 1-based page number
  label: string;
  createdAt: string;
}

export interface DigitalBookRecord {
  id: string;
  title: string;
  subject: string;
  category: DigitalBookCategory;
  format: DigitalBookFormat;
  authorOrPublisher: string;
  pageCount: number;
  lastPage: number; // 1-based
  totalBytes: number;
  fileName?: string;
  coverBlob?: Blob;
  coverMimeType?: string;
  bookmarks: BookBookmark[];
  pinned: boolean;
  replacesPaperBook: boolean;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt?: string;
}

export interface StoredScanPage {
  id: string;
  bookId: string;
  order: number; // 0-based
  label: string; // e.g. "str. 42" or original filename stem
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  rotation: 0 | 90 | 180 | 270;
  createdAt: string;
}

interface StoredPdfRecord {
  bookId: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  fileName: string;
  updatedAt: string;
}

export interface BookVaultStorageStats {
  bookCount: number;
  totalBytes: number;
  quotaBytes: number | null;
  usageBytes: number | null;
}

function openBookDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BOOKS_STORE)) {
        db.createObjectStore(BOOKS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(PAGES_STORE)) {
        const pageStore = db.createObjectStore(PAGES_STORE, { keyPath: 'id' });
        pageStore.createIndex('by_book', 'bookId', { unique: false });
      }
      if (!db.objectStoreNames.contains(PDFS_STORE)) {
        db.createObjectStore(PDFS_STORE, { keyPath: 'bookId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open digital book vault.'));
  });
}

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;

export function isSupportedImageFile(file: File): boolean {
  if (file.type && file.type.toLowerCase().startsWith('image/')) return true;
  return IMAGE_EXT_RE.test(file.name || '');
}

export function isSupportedPdfFile(file: File): boolean {
  if (file.type && file.type.toLowerCase() === 'application/pdf') return true;
  return (file.name || '').toLowerCase().endsWith('.pdf');
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  const mb = bytes / (1024 * 1024);
  if (mb < 100) return `${mb.toFixed(1)} MB`;
  return `${Math.round(mb)} MB`;
}

function stripFileExtension(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

/**
 * Compresses a scanned textbook page while keeping small text, equations, and diagrams crisp.
 */
async function processScanImage(
  source: Blob,
  sourceName = 'scan',
  maxDimension = 2200,
  quality = 0.86,
): Promise<{ blob: Blob; mimeType: string; width: number; height: number }> {
  const objectUrl = URL.createObjectURL(source);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Could not decode image: ${sourceName}`));
      el.src = objectUrl;
    });

    const naturalW = img.naturalWidth || 1200;
    const naturalH = img.naturalHeight || 1600;
    const scale = Math.min(1, maxDimension / Math.max(naturalW, naturalH));
    const width = Math.max(1, Math.round(naturalW * scale));
    const height = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { blob: source, mimeType: source.type || 'image/jpeg', width, height };
    }
    ctx.drawImage(img, 0, 0, width, height);

    const webp = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', quality),
    );
    if (webp && webp.size > 0) {
      return { blob: webp, mimeType: webp.type || 'image/webp', width, height };
    }
    const jpeg = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality),
    );
    return {
      blob: jpeg || source,
      mimeType: jpeg?.type || source.type || 'image/jpeg',
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function generateCoverThumbnail(
  source: Blob,
  sourceName = 'cover',
): Promise<{ blob: Blob; mimeType: string } | null> {
  try {
    const res = await processScanImage(source, sourceName, 440, 0.78);
    return { blob: res.blob, mimeType: res.mimeType };
  } catch {
    return null;
  }
}

export async function listDigitalBooks(): Promise<DigitalBookRecord[]> {
  const db = await openBookDb();
  try {
    return await new Promise<DigitalBookRecord[]>((resolve, reject) => {
      const tx = db.transaction(BOOKS_STORE, 'readonly');
      const req = tx.objectStore(BOOKS_STORE).getAll();
      req.onsuccess = () => {
        const list = (req.result as DigitalBookRecord[]) || [];
        list.sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          const aTime = a.lastOpenedAt || a.updatedAt;
          const bTime = b.lastOpenedAt || b.updatedAt;
          return bTime.localeCompare(aTime);
        });
        resolve(list);
      };
      req.onerror = () => reject(req.error || new Error('Failed to load books.'));
    });
  } finally {
    db.close();
  }
}

export async function createPdfBook(params: {
  file: File;
  title: string;
  subject: string;
  category: DigitalBookCategory;
  authorOrPublisher?: string;
  replacesPaperBook?: boolean;
  pageCountHint?: number;
}): Promise<DigitalBookRecord> {
  const nowIso = new Date().toISOString();
  const id = `book-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const cleanTitle = params.title.trim() || stripFileExtension(params.file.name) || 'PDF';

  const book: DigitalBookRecord = {
    id,
    title: cleanTitle,
    subject: params.subject.trim() || 'Inne',
    category: params.category,
    format: 'pdf',
    authorOrPublisher: (params.authorOrPublisher || '').trim(),
    pageCount: Math.max(0, params.pageCountHint || 0),
    lastPage: 1,
    totalBytes: params.file.size,
    fileName: params.file.name,
    bookmarks: [],
    pinned: false,
    replacesPaperBook: params.replacesPaperBook ?? true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const pdfRecord: StoredPdfRecord = {
    bookId: id,
    blob: params.file,
    mimeType: params.file.type || 'application/pdf',
    sizeBytes: params.file.size,
    fileName: params.file.name,
    updatedAt: nowIso,
  };

  const db = await openBookDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([BOOKS_STORE, PDFS_STORE], 'readwrite');
      tx.objectStore(BOOKS_STORE).put(book);
      tx.objectStore(PDFS_STORE).put(pdfRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Could not save PDF book.'));
      tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted.'));
    });
    return book;
  } finally {
    db.close();
  }
}

export async function createScanPackBook(params: {
  files: File[];
  title: string;
  subject: string;
  category: DigitalBookCategory;
  authorOrPublisher?: string;
  replacesPaperBook?: boolean;
}): Promise<DigitalBookRecord> {
  if (params.files.length === 0) {
    throw new Error('Select at least one scan image.');
  }

  const nowIso = new Date().toISOString();
  const id = `book-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  // Sort uploaded files naturally (e.g. page_2 before page_10)
  const orderedFiles = [...params.files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
  );

  const pages: StoredScanPage[] = [];
  let totalBytes = 0;

  for (let i = 0; i < orderedFiles.length; i++) {
    const file = orderedFiles[i];
    const processed = await processScanImage(file, file.name);
    totalBytes += processed.blob.size;
    pages.push({
      id: `page-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      bookId: id,
      order: i,
      label: stripFileExtension(file.name) || `${i + 1}`,
      blob: processed.blob,
      mimeType: processed.mimeType,
      width: processed.width,
      height: processed.height,
      sizeBytes: processed.blob.size,
      rotation: 0,
      createdAt: nowIso,
    });
  }

  const cover = await generateCoverThumbnail(orderedFiles[0], orderedFiles[0].name);

  const book: DigitalBookRecord = {
    id,
    title: params.title.trim() || stripFileExtension(orderedFiles[0].name) || 'Skany',
    subject: params.subject.trim() || 'Inne',
    category: params.category,
    format: 'scan-pack',
    authorOrPublisher: (params.authorOrPublisher || '').trim(),
    pageCount: pages.length,
    lastPage: 1,
    totalBytes,
    coverBlob: cover?.blob,
    coverMimeType: cover?.mimeType,
    bookmarks: [],
    pinned: false,
    replacesPaperBook: params.replacesPaperBook ?? true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const db = await openBookDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([BOOKS_STORE, PAGES_STORE], 'readwrite');
      tx.objectStore(BOOKS_STORE).put(book);
      const pStore = tx.objectStore(PAGES_STORE);
      pages.forEach((p) => pStore.put(p));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Could not save scanned pages.'));
      tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted.'));
    });
    return book;
  } finally {
    db.close();
  }
}

export async function getBookPages(bookId: string): Promise<StoredScanPage[]> {
  const db = await openBookDb();
  try {
    return await new Promise<StoredScanPage[]>((resolve, reject) => {
      const tx = db.transaction(PAGES_STORE, 'readonly');
      const idx = tx.objectStore(PAGES_STORE).index('by_book');
      const req = idx.getAll(IDBKeyRange.only(bookId));
      req.onsuccess = () => {
        const list = ((req.result as StoredScanPage[]) || []).sort(
          (a, b) => a.order - b.order,
        );
        resolve(list);
      };
      req.onerror = () => reject(req.error || new Error('Failed to load pages.'));
    });
  } finally {
    db.close();
  }
}

export async function getBookPdfBlob(bookId: string): Promise<StoredPdfRecord | null> {
  const db = await openBookDb();
  try {
    return await new Promise<StoredPdfRecord | null>((resolve, reject) => {
      const tx = db.transaction(PDFS_STORE, 'readonly');
      const req = tx.objectStore(PDFS_STORE).get(bookId);
      req.onsuccess = () => resolve((req.result as StoredPdfRecord) || null);
      req.onerror = () => reject(req.error || new Error('Failed to load PDF file.'));
    });
  } finally {
    db.close();
  }
}

export async function appendPagesToScanBook(
  bookId: string,
  files: File[],
): Promise<{ book: DigitalBookRecord; pages: StoredScanPage[] }> {
  if (files.length === 0) {
    throw new Error('No image files selected.');
  }

  const orderedFiles = [...files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
  );
  const existingPages = await getBookPages(bookId);
  const nowIso = new Date().toISOString();

  const newPages: StoredScanPage[] = [];
  for (let i = 0; i < orderedFiles.length; i++) {
    const file = orderedFiles[i];
    const processed = await processScanImage(file, file.name);
    newPages.push({
      id: `page-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      bookId,
      order: existingPages.length + i,
      label: stripFileExtension(file.name) || `${existingPages.length + i + 1}`,
      blob: processed.blob,
      mimeType: processed.mimeType,
      width: processed.width,
      height: processed.height,
      sizeBytes: processed.blob.size,
      rotation: 0,
      createdAt: nowIso,
    });
  }

  const allPages = [...existingPages, ...newPages];
  const totalBytes = allPages.reduce((sum, p) => sum + p.sizeBytes, 0);
  const cover =
    existingPages.length === 0
      ? await generateCoverThumbnail(orderedFiles[0], orderedFiles[0].name)
      : null;

  const db = await openBookDb();
  try {
    const updatedBook = await new Promise<DigitalBookRecord>((resolve, reject) => {
      const tx = db.transaction([BOOKS_STORE, PAGES_STORE], 'readwrite');
      const bStore = tx.objectStore(BOOKS_STORE);
      const pStore = tx.objectStore(PAGES_STORE);
      const getReq = bStore.get(bookId);
      getReq.onsuccess = () => {
        const existing = getReq.result as DigitalBookRecord | undefined;
        if (!existing) {
          reject(new Error('Book not found.'));
          return;
        }
        const nextBook: DigitalBookRecord = {
          ...existing,
          pageCount: allPages.length,
          totalBytes,
          coverBlob: existing.coverBlob || cover?.blob,
          coverMimeType: existing.coverMimeType || cover?.mimeType,
          updatedAt: nowIso,
        };
        bStore.put(nextBook);
        newPages.forEach((p) => pStore.put(p));
        tx.oncomplete = () => resolve(nextBook);
      };
      tx.onerror = () => reject(tx.error || new Error('Could not append pages.'));
      tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted.'));
    });

    return { book: updatedBook, pages: allPages };
  } finally {
    db.close();
  }
}

export async function updateDigitalBook(
  bookId: string,
  patch: Partial<
    Pick<
      DigitalBookRecord,
      | 'title'
      | 'subject'
      | 'category'
      | 'authorOrPublisher'
      | 'lastPage'
      | 'pageCount'
      | 'bookmarks'
      | 'pinned'
      | 'replacesPaperBook'
      | 'lastOpenedAt'
    >
  >,
): Promise<DigitalBookRecord> {
  const db = await openBookDb();
  try {
    return await new Promise<DigitalBookRecord>((resolve, reject) => {
      const tx = db.transaction(BOOKS_STORE, 'readwrite');
      const store = tx.objectStore(BOOKS_STORE);
      const req = store.get(bookId);
      req.onsuccess = () => {
        const existing = req.result as DigitalBookRecord | undefined;
        if (!existing) {
          reject(new Error('Book not found.'));
          return;
        }
        const next: DigitalBookRecord = {
          ...existing,
          ...patch,
          updatedAt: new Date().toISOString(),
        };
        store.put(next);
        tx.oncomplete = () => resolve(next);
      };
      tx.onerror = () => reject(tx.error || new Error('Failed to update book.'));
      tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted.'));
    });
  } finally {
    db.close();
  }
}

export async function updateScanPage(
  pageId: string,
  patch: Partial<Pick<StoredScanPage, 'label' | 'rotation'>>,
): Promise<StoredScanPage> {
  const db = await openBookDb();
  try {
    return await new Promise<StoredScanPage>((resolve, reject) => {
      const tx = db.transaction(PAGES_STORE, 'readwrite');
      const store = tx.objectStore(PAGES_STORE);
      const req = store.get(pageId);
      req.onsuccess = () => {
        const existing = req.result as StoredScanPage | undefined;
        if (!existing) {
          reject(new Error('Page not found.'));
          return;
        }
        const next: StoredScanPage = { ...existing, ...patch };
        store.put(next);
        tx.oncomplete = () => resolve(next);
      };
      tx.onerror = () => reject(tx.error || new Error('Failed to update scan page.'));
      tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted.'));
    });
  } finally {
    db.close();
  }
}

export async function reorderScanPages(
  bookId: string,
  orderedPageIds: string[],
): Promise<{ book: DigitalBookRecord | null; pages: StoredScanPage[] }> {
  const pages = await getBookPages(bookId);
  const previousFirstId = pages[0]?.id;
  const byId = new Map(pages.map((p) => [p.id, p]));
  const reordered: StoredScanPage[] = [];
  orderedPageIds.forEach((pid, idx) => {
    const found = byId.get(pid);
    if (found) {
      reordered.push({ ...found, order: idx });
      byId.delete(pid);
    }
  });
  // Append any stragglers safely
  for (const leftover of byId.values()) {
    reordered.push({ ...leftover, order: reordered.length });
  }

  const firstChanged = reordered[0]?.id !== previousFirstId;
  const nextCover =
    firstChanged && reordered[0]
      ? await generateCoverThumbnail(reordered[0].blob, reordered[0].label)
      : null;

  const db = await openBookDb();
  try {
    const updatedBook = await new Promise<DigitalBookRecord | null>((resolve, reject) => {
      const tx = db.transaction([BOOKS_STORE, PAGES_STORE], 'readwrite');
      const bStore = tx.objectStore(BOOKS_STORE);
      const pStore = tx.objectStore(PAGES_STORE);
      reordered.forEach((p) => pStore.put(p));

      if (!firstChanged) {
        tx.oncomplete = () => resolve(null);
      } else {
        const req = bStore.get(bookId);
        req.onsuccess = () => {
          const existing = req.result as DigitalBookRecord | undefined;
          if (!existing) {
            tx.oncomplete = () => resolve(null);
            return;
          }
          const nextBook: DigitalBookRecord = {
            ...existing,
            coverBlob: nextCover?.blob ?? existing.coverBlob,
            coverMimeType: nextCover?.mimeType ?? existing.coverMimeType,
            updatedAt: new Date().toISOString(),
          };
          bStore.put(nextBook);
          tx.oncomplete = () => resolve(nextBook);
        };
      }
      tx.onerror = () => reject(tx.error || new Error('Failed to reorder pages.'));
      tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted.'));
    });
    return { book: updatedBook, pages: reordered };
  } finally {
    db.close();
  }
}

export async function deleteScanPage(
  bookId: string,
  pageId: string,
): Promise<{ book: DigitalBookRecord; pages: StoredScanPage[] }> {
  const pages = await getBookPages(bookId);
  const deletedWasFirst = pages[0]?.id === pageId;
  const remaining = pages
    .filter((p) => p.id !== pageId)
    .map((p, idx) => ({ ...p, order: idx }));
  const totalBytes = remaining.reduce((sum, p) => sum + p.sizeBytes, 0);

  const refreshedCover =
    deletedWasFirst && remaining[0]
      ? await generateCoverThumbnail(remaining[0].blob, remaining[0].label)
      : null;

  const db = await openBookDb();
  try {
    const updatedBook = await new Promise<DigitalBookRecord>((resolve, reject) => {
      const tx = db.transaction([BOOKS_STORE, PAGES_STORE], 'readwrite');
      const bStore = tx.objectStore(BOOKS_STORE);
      const pStore = tx.objectStore(PAGES_STORE);
      pStore.delete(pageId);
      remaining.forEach((p) => pStore.put(p));

      const req = bStore.get(bookId);
      req.onsuccess = () => {
        const existing = req.result as DigitalBookRecord | undefined;
        if (!existing) {
          reject(new Error('Book not found.'));
          return;
        }
        const nextBook: DigitalBookRecord = {
          ...existing,
          pageCount: remaining.length,
          lastPage: Math.max(1, Math.min(existing.lastPage, remaining.length || 1)),
          totalBytes,
          coverBlob:
            remaining.length === 0
              ? undefined
              : deletedWasFirst
                ? refreshedCover?.blob ?? existing.coverBlob
                : existing.coverBlob,
          coverMimeType:
            remaining.length === 0
              ? undefined
              : deletedWasFirst
                ? refreshedCover?.mimeType ?? existing.coverMimeType
                : existing.coverMimeType,
          updatedAt: new Date().toISOString(),
        };
        bStore.put(nextBook);
        tx.oncomplete = () => resolve(nextBook);
      };
      tx.onerror = () => reject(tx.error || new Error('Failed to delete page.'));
      tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted.'));
    });

    return { book: updatedBook, pages: remaining };
  } finally {
    db.close();
  }
}

export async function deleteDigitalBook(bookId: string): Promise<void> {
  const pages = await getBookPages(bookId);
  const db = await openBookDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([BOOKS_STORE, PAGES_STORE, PDFS_STORE], 'readwrite');
      tx.objectStore(BOOKS_STORE).delete(bookId);
      tx.objectStore(PDFS_STORE).delete(bookId);
      const pStore = tx.objectStore(PAGES_STORE);
      pages.forEach((p) => pStore.delete(p.id));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to delete book.'));
      tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted.'));
    });
  } finally {
    db.close();
  }
}

export async function getBookVaultStats(
  books?: DigitalBookRecord[],
): Promise<BookVaultStorageStats> {
  const list = books ?? (await listDigitalBooks());
  const totalBytes = list.reduce((sum, b) => sum + (b.totalBytes || 0), 0);
  let quotaBytes: number | null = null;
  let usageBytes: number | null = null;
  try {
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      const est = await navigator.storage.estimate();
      quotaBytes = typeof est.quota === 'number' ? est.quota : null;
      usageBytes = typeof est.usage === 'number' ? est.usage : null;
    }
  } catch {
    // Ignore unsupported storage estimate
  }
  return {
    bookCount: list.length,
    totalBytes,
    quotaBytes,
    usageBytes,
  };
}
