import React, { useEffect, useRef, useState } from 'react';
import { Camera, Link2, Loader2, Search, Trash2, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { TrackItem } from '../../types/collection';
import {
  compressCustomCoverFile,
  fetchTracklistByCollectionId,
  searchCoverCandidates,
  type CoverCandidate,
} from '../../services/coverArt';

export interface CoverSelectionPayload {
  coverImageUrl: string;
  tracklist?: TrackItem[];
  primaryGenre?: string;
}

interface CoverPickerModalProps {
  initialArtist: string;
  initialTitle: string;
  currentCoverUrl?: string;
  isOnline: boolean;
  onSelect: (selection: CoverSelectionPayload) => Promise<void> | void;
  onRemove?: () => Promise<void> | void;
  onClose: () => void;
}

type PickerTab = 'search' | 'url' | 'photo';

export function CoverPickerModal({
  initialArtist,
  initialTitle,
  currentCoverUrl,
  isOnline,
  onSelect,
  onRemove,
  onClose,
}: CoverPickerModalProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<PickerTab>(isOnline ? 'search' : 'photo');
  const [query, setQuery] = useState(() =>
    [initialArtist, initialTitle]
      .filter((s) => s && s.trim().toLowerCase() !== 'various')
      .join(' ')
      .trim(),
  );
  const [candidates, setCandidates] = useState<CoverCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState(
    currentCoverUrl && currentCoverUrl.startsWith('http') ? currentCoverUrl : '',
  );
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoKb, setPhotoKb] = useState<number | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const runSearch = async (term: string) => {
    if (!isOnline || !term.trim()) return;
    setSearching(true);
    try {
      const results = await searchCoverCandidates(term, 12);
      setCandidates(results);
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (isOnline && query.trim()) {
      void runSearch(query);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePickCandidate = async (cand: CoverCandidate) => {
    setSelectingId(cand.id);
    try {
      if (cand.source === 'wikipedia') {
        await onSelect({
          coverImageUrl: cand.coverImageUrl,
          tracklist: cand.tracklist && cand.tracklist.length > 0 ? cand.tracklist : undefined,
          primaryGenre: cand.primaryGenre,
        });
        onClose();
        return;
      }

      const details = cand.collectionId
        ? await fetchTracklistByCollectionId(cand.collectionId)
        : null;
      await onSelect({
        coverImageUrl: details?.coverImageUrl || cand.coverImageUrl,
        tracklist: details?.tracklist && details.tracklist.length > 0 ? details.tracklist : undefined,
        primaryGenre: details?.primaryGenre || cand.primaryGenre,
      });
      onClose();
    } finally {
      setSelectingId(null);
    }
  };

  const handleApplyUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = urlInput.trim();
    if (!cleaned) return;
    await onSelect({ coverImageUrl: cleaned });
    onClose();
  };

  const handlePhotoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressCustomCoverFile(file, 300);
      setPhotoPreview(compressed);
      setPhotoKb(Math.round((compressed.length * 3) / 4 / 1024));
    } finally {
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleApplyPhoto = async () => {
    if (!photoPreview) return;
    await onSelect({ coverImageUrl: photoPreview });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4 backdrop-blur-sm">
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-bold text-zinc-100">{t('coverPicker.title')}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('detail.close')}
            className="rounded-full bg-zinc-900 p-2 text-zinc-400 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-1">
          <button
            type="button"
            onClick={() => setTab('search')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
              tab === 'search' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            {t('coverPicker.tabSearch')}
          </button>
          <button
            type="button"
            onClick={() => setTab('url')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
              tab === 'url' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            {t('coverPicker.tabUrl')}
          </button>
          <button
            type="button"
            onClick={() => setTab('photo')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
              tab === 'photo' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Camera className="h-3.5 w-3.5" />
            {t('coverPicker.tabPhoto')}
          </button>
        </div>

        {/* Tab 1: Search iTunes Candidates */}
        {tab === 'search' && (
          <div className="space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runSearch(query);
              }}
              className="flex gap-2"
            >
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('coverPicker.searchPlaceholder')}
                className="flex-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={searching || !isOnline}
                className="rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
              >
                {t('coverPicker.searchBtn')}
              </button>
            </form>

            {searching ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                <span>{t('coverPicker.searching')}</span>
              </div>
            ) : candidates.length === 0 ? (
              <p className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 text-center text-xs text-zinc-400">
                {t('coverPicker.noMatches')}
              </p>
            ) : (
              <>
                <p className="text-[11px] text-zinc-400">{t('coverPicker.selectHint')}</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[50dvh] overflow-y-auto pr-1">
                  {candidates.map((cand) => {
                    const busy = selectingId === cand.id;
                    return (
                      <button
                        key={cand.id}
                        type="button"
                        disabled={selectingId !== null}
                        onClick={() => void handlePickCandidate(cand)}
                        className="group relative flex flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/70 text-left transition hover:border-amber-500/70 active:scale-[0.98] disabled:opacity-60"
                      >
                        <div className="relative aspect-square w-full bg-zinc-800">
                          <img
                            src={cand.coverImageUrl}
                            alt={cand.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                          <span
                            className={`absolute left-1.5 top-1.5 rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide backdrop-blur-sm ${
                              cand.source === 'wikipedia'
                                ? 'bg-emerald-500/85 text-zinc-950'
                                : 'cover-badge-overlay bg-zinc-950/75 text-zinc-200'
                            }`}
                          >
                            {cand.source === 'wikipedia' ? 'Wikipedia' : 'iTunes'}
                          </span>
                          {busy && (
                            <div className="absolute inset-0 flex items-center justify-center bg-black/60">
                              <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
                            </div>
                          )}
                        </div>
                        <div className="p-2">
                          <p className="line-clamp-2 text-[11px] font-bold text-zinc-100 leading-tight">
                            {cand.title}
                          </p>
                          <p className="mt-0.5 truncate text-[10px] text-zinc-400">
                            {cand.artist} {cand.releaseYear ? `· ${cand.releaseYear}` : ''}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* Tab 2: Direct Image URL */}
        {tab === 'url' && (
          <form onSubmit={handleApplyUrl} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-300">{t('coverPicker.urlLabel')}</label>
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={t('coverPicker.urlPlaceholder')}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2.5 text-xs font-mono text-zinc-100 placeholder-zinc-600 focus:border-amber-500 focus:outline-none"
              />
            </div>

            {urlInput.trim().startsWith('http') && (
              <div className="flex justify-center">
                <img
                  src={urlInput.trim()}
                  alt="Cover preview"
                  className="h-40 w-40 rounded-2xl border border-zinc-800 object-cover bg-zinc-900"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={!urlInput.trim()}
              className="w-full rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
            >
              {t('coverPicker.applyUrl')}
            </button>
          </form>
        )}

        {/* Tab 3: Own Physical Photo */}
        {tab === 'photo' && (
          <div className="space-y-3 text-center">
            <p className="text-xs text-zinc-400">{t('coverPicker.photoDesc')}</p>

            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handlePhotoFile}
              className="hidden"
            />

            {photoPreview && (
              <div className="space-y-1.5">
                <img
                  src={photoPreview}
                  alt="Compressed cover preview"
                  className="mx-auto h-40 w-40 rounded-2xl border border-zinc-800 object-cover"
                />
                {photoKb !== null && (
                  <p className="font-mono text-[11px] text-zinc-400">300×300 JPEG · ~{photoKb} KB</p>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 py-2.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
              >
                <Camera className="h-4 w-4" />
                {t('coverPicker.photoBtn')}
              </button>

              {photoPreview && (
                <button
                  type="button"
                  onClick={() => void handleApplyPhoto()}
                  className="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400"
                >
                  {t('coverPicker.applyPhoto')}
                </button>
              )}
            </div>
          </div>
        )}

        {currentCoverUrl && onRemove && (
          <div className="border-t border-zinc-800 pt-3">
            <button
              type="button"
              onClick={async () => {
                await onRemove();
                onClose();
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t('coverPicker.removeCover')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
