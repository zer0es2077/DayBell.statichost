import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, Image as ImageIcon, Loader2, Trash2, X } from 'lucide-react';
import type { AppLanguage } from '../types';
import { tr } from '../utils/i18n';
import {
  deleteWhiteboardPhoto,
  getWhiteboardPhotosByIds,
  saveWhiteboardPhoto,
  type StoredWhiteboardPhoto,
} from '../utils/photoVault';

interface LoadedPhoto {
  record: StoredWhiteboardPhoto;
  url: string;
}

interface WhiteboardPhotoStripProps {
  lang: AppLanguage;
  photoIds: string[];
  onChangePhotoIds: (nextIds: string[]) => void;
  compact?: boolean;
}

export function WhiteboardPhotoStrip({
  lang,
  photoIds,
  onChangePhotoIds,
  compact = false,
}: WhiteboardPhotoStripProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [loaded, setLoaded] = useState<LoadedPhoto[]>([]);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<LoadedPhoto | null>(null);

  const idsKey = photoIds.join(',');

  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];

    if (photoIds.length === 0) {
      setLoaded([]);
      return;
    }

    void getWhiteboardPhotosByIds(photoIds)
      .then((records) => {
        if (cancelled) return;
        const byId = new Map(records.map((r) => [r.id, r]));
        const ordered: LoadedPhoto[] = [];
        for (const id of photoIds) {
          const rec = byId.get(id);
          if (!rec) continue;
          const url = URL.createObjectURL(rec.blob);
          createdUrls.push(url);
          ordered.push({ record: rec, url });
        }
        setLoaded(ordered);
      })
      .catch(() => {
        if (!cancelled) setLoaded([]);
      });

    return () => {
      cancelled = true;
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    setErrorMsg(null);
    try {
      const addedIds: string[] = [];
      for (const file of Array.from(files).slice(0, 4)) {
        if (!file.type.startsWith('image/')) continue;
        const saved = await saveWhiteboardPhoto(file, file.name.replace(/\.[^.]+$/, ''));
        addedIds.push(saved.id);
      }
      if (addedIds.length > 0) {
        onChangePhotoIds([...photoIds, ...addedIds]);
      }
    } catch {
      setErrorMsg(
        tr(lang, 'Nie udało się zapisać zdjęcia offline.', 'Could not save photo offline.'),
      );
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDelete = async (id: string) => {
    onChangePhotoIds(photoIds.filter((pid) => pid !== id));
    if (lightbox?.record.id === id) setLightbox(null);
    try {
      await deleteWhiteboardPhoto(id);
    } catch {
      // ignore IndexedDB delete failure
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200">
          <ImageIcon className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          <span>
            {tr(lang, 'Zdjęcia tablicy / kart pracy (offline)', 'Board & Worksheet Photos (Offline)')}
          </span>
          {loaded.length > 0 && (
            <span className="font-mono text-[11px] text-slate-400 dark:text-zinc-500 tabular-nums">
              ({loaded.length})
            </span>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => void handleFileChange(e)}
          className="hidden"
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-blue-500 text-xs font-semibold text-slate-700 dark:text-zinc-200 transition-colors disabled:opacity-50"
        >
          {uploading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
          ) : (
            <Camera className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
          )}
          <span>{tr(lang, 'Dodaj zdjęcie', 'Attach Photo')}</span>
        </button>
      </div>

      {errorMsg && (
        <p className="text-xs text-rose-600 dark:text-rose-400">{errorMsg}</p>
      )}

      {loaded.length > 0 && (
        <div className={`grid gap-2 ${compact ? 'grid-cols-3 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-4'}`}>
          {loaded.map((item) => (
            <div
              key={item.record.id}
              className="group relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-950"
            >
              <button
                type="button"
                onClick={() => setLightbox(item)}
                className="w-full h-full block focus:outline-none"
                aria-label={tr(lang, 'Powiększ zdjęcie', 'View full photo')}
              >
                <img
                  src={item.url}
                  alt={item.record.caption || tr(lang, 'Zdjęcie tablicy', 'Whiteboard photo')}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(item.record.id)}
                aria-label={tr(lang, 'Usuń zdjęcie', 'Delete photo')}
                className="absolute top-1.5 right-1.5 h-7 w-7 rounded-lg bg-slate-950/75 text-white inline-flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity hover:bg-rose-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Fullscreen Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-[60] bg-black/90 flex flex-col items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-4xl flex items-center justify-between gap-3 pb-3 text-white">
            <div className="min-w-0 text-xs font-mono tabular-nums text-slate-300 truncate">
              {lightbox.record.caption || tr(lang, 'Zdjęcie tablicy', 'Board Photo')} ·{' '}
              {Math.max(1, Math.round(lightbox.record.sizeBytes / 1024))} KB
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleDelete(lightbox.record.id)}
                className="min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {tr(lang, 'Usuń', 'Delete')}
              </button>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                aria-label={tr(lang, 'Zamknij podgląd', 'Close preview')}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <img
            src={lightbox.url}
            alt={lightbox.record.caption || tr(lang, 'Zdjęcie tablicy', 'Whiteboard photo')}
            referrerPolicy="no-referrer"
            className="max-h-[80vh] max-w-full rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
