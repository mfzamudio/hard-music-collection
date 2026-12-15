import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Disc3,
  DollarSign,
  ExternalLink,
  FileText,
  ImageIcon,
  ListMusic,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { useCurrency } from '../../currency';
import type { CollectionItem, CollectionItemDraft, TrackItem } from '../../types/collection';
import { bulkPutItems, markPendingSync } from '../../db/repository';
import { formatMoney, normalizeCurrencyCode } from '../../services/currency';
import { buildDiscogsSearchUrl } from '../../services/discogsLink';
import {
  fetchDiscogsReferencePrice,
  isDiscogsConfigured,
} from '../../services/discogsPricing';
import { fetchAlbumTracklist, formatTrackDuration } from '../../services/coverArt';
import {
  analyzeTracklistWithGemini,
  compressImageToBase64,
  getGeminiApiKey,
  isGeminiCapacityError,
  type EncodedImage,
} from '../../services/geminiVision';
import { formatTrackGroupLabel } from '../../services/lyrics';
import { ItemForm, createEmptyFormValues } from './ItemForm';
import { CoverPickerModal, type CoverSelectionPayload } from './CoverPickerModal';
import { LyricsModal } from './LyricsModal';

interface ItemDetailModalProps {
  item: CollectionItem;
  isOnline: boolean;
  onClose: () => void;
  onUpdate: (id: string, draft: CollectionItemDraft) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onTracklistCached?: () => void;
}

export function ItemDetailModal({
  item,
  isOnline,
  onClose,
  onUpdate,
  onDelete,
  onTracklistCached,
}: ItemDetailModalProps) {
  const { lang, t } = useI18n();
  const { currency: preferredCurrency } = useCurrency();
  const [isEditing, setIsEditing] = useState(false);
  const [showCoverPicker, setShowCoverPicker] = useState(false);
  const [selectedLyricsTrack, setSelectedLyricsTrack] = useState<{
    track: TrackItem;
    sideHeader?: string;
  } | null>(null);
  const [tracks, setTracks] = useState<TrackItem[]>(item.tracklist ?? []);
  const [coverUrl, setCoverUrl] = useState<string | undefined>(item.coverImageUrl);
  const [valuationState, setValuationState] = useState({
    estimatedValue: item.estimatedValue,
    priceSource: item.priceSource,
    priceCurrency: item.priceCurrency ?? 'USD',
    priceFetchedAt: item.priceFetchedAt,
    discogsReleaseId: item.discogsReleaseId,
    discogsUrl: item.discogsUrl,
    discogsLowestPrice: item.discogsLowestPrice,
    discogsNumForSale: item.discogsNumForSale,
    discogsHave: item.discogsHave,
    discogsWant: item.discogsWant,
  });
  const [refreshingPrice, setRefreshingPrice] = useState(false);
  const [priceRefreshError, setPriceRefreshError] = useState<string | null>(null);
  const [loadingTracks, setLoadingTracks] = useState(false);
  const [scanningTracksAi, setScanningTracksAi] = useState(false);
  const [trackAiError, setTrackAiError] = useState<string | null>(null);
  const [failedTrackPhoto, setFailedTrackPhoto] = useState<{
    file: File;
    previewUrl: string;
    encoded?: EncodedImage;
    mode: 'replace' | 'append';
  } | null>(null);
  const [trackFetchAttempted, setTrackFetchAttempted] = useState(
    Boolean(item.tracklist && item.tracklist.length > 0),
  );
  const trackPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const trackScanModeRef = useRef<'replace' | 'append'>('replace');

  useEffect(() => {
    return () => {
      if (failedTrackPhoto?.previewUrl) {
        URL.revokeObjectURL(failedTrackPhoto.previewUrl);
      }
    };
  }, [failedTrackPhoto?.previewUrl]);

  const triggerTrackPhotoScan = (mode: 'replace' | 'append') => {
    setTrackAiError(null);
    if (!getGeminiApiKey()) {
      setTrackAiError(t('detail.scanTracksNoKey'));
      return;
    }
    trackScanModeRef.current = mode;
    trackPhotoInputRef.current?.click();
  };

  const runTrackPhotoAnalysis = async (photo: {
    file: File;
    previewUrl: string;
    encoded?: EncodedImage;
    mode: 'replace' | 'append';
  }) => {
    setTrackAiError(null);
    setScanningTracksAi(true);
    try {
      let encoded = photo.encoded;
      if (!encoded) {
        encoded = await compressImageToBase64(photo.file, 1400);
        setFailedTrackPhoto((prev) =>
          prev && prev.previewUrl === photo.previewUrl ? { ...prev, encoded } : prev,
        );
      }
      const extracted = await analyzeTracklistWithGemini(encoded, {
        artist: item.artist,
        title: item.title,
      });

      let mergedTracks: TrackItem[];
      if (photo.mode === 'append' && tracks.length > 0) {
        const maxDisc = Math.max(...tracks.map((tr) => tr.discNumber ?? 1));
        const nextDisc = maxDisc + 1;
        const shifted = extracted.map((tr, idx) => ({
          ...tr,
          discNumber: nextDisc,
          sideLabel: tr.sideLabel || (item.format === 'vinyl' ? undefined : undefined),
          trackNumber: idx + 1,
        }));
        mergedTracks = [...tracks, ...shifted];
      } else {
        mergedTracks = extracted;
      }

      setTracks(mergedTracks);
      setFailedTrackPhoto(null);
      const now = new Date().toISOString();
      await bulkPutItems([
        {
          ...item,
          coverImageUrl: coverUrl,
          tracklist: mergedTracks,
          updatedAt: now,
        },
      ]);
      markPendingSync(true);
      onTracklistCached?.();
    } catch (err) {
      setTrackAiError(err instanceof Error ? err.message : 'Tracklist scan failed.');
    } finally {
      setScanningTracksAi(false);
      setTrackFetchAttempted(true);
    }
  };

  const handleTrackPhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const previewUrl = URL.createObjectURL(file);
    const photo = { file, previewUrl, mode: trackScanModeRef.current };
    setFailedTrackPhoto(photo);
    if (trackPhotoInputRef.current) trackPhotoInputRef.current.value = '';
    await runTrackPhotoAnalysis(photo);
  };

  const handleCoverSelected = async (selection: CoverSelectionPayload) => {
    setCoverUrl(selection.coverImageUrl);
    const nextTracks = selection.tracklist && selection.tracklist.length > 0 ? selection.tracklist : tracks;
    if (selection.tracklist && selection.tracklist.length > 0) {
      setTracks(selection.tracklist);
    }
    const now = new Date().toISOString();
    await bulkPutItems([
      {
        ...item,
        coverImageUrl: selection.coverImageUrl,
        tracklist: nextTracks.length > 0 ? nextTracks : undefined,
        genre: item.genre || selection.primaryGenre || undefined,
        updatedAt: now,
      },
    ]);
    markPendingSync(true);
    onTracklistCached?.();
  };

  const handleCoverRemoved = async () => {
    setCoverUrl(undefined);
    const now = new Date().toISOString();
    await bulkPutItems([
      {
        ...item,
        coverImageUrl: undefined,
        updatedAt: now,
      },
    ]);
    markPendingSync(true);
    onTracklistCached?.();
  };

  const discogsUrl =
    valuationState.discogsUrl ||
    buildDiscogsSearchUrl({
      artist: item.artist,
      title: item.title,
      catalogNumber: item.catalogNumber,
      barcode: item.barcode,
    });

  const handleRefreshDiscogsPrice = async () => {
    if (!isOnline || !isDiscogsConfigured() || refreshingPrice) return;
    setRefreshingPrice(true);
    setPriceRefreshError(null);
    try {
      const result = await fetchDiscogsReferencePrice(
        {
          artist: item.artist,
          title: item.title,
          barcode: item.barcode,
          catalogNumber: item.catalogNumber,
          format: item.format,
          releaseYear: item.releaseYear,
          mediaCondition: item.mediaCondition,
          targetCurrency: preferredCurrency,
        },
        valuationState.discogsReleaseId,
      );

      if (!result) {
        setPriceRefreshError(t('form.priceNotFound'));
        return;
      }

      const nextVal = {
        estimatedValue: result.estimatedValue ?? valuationState.estimatedValue,
        priceSource: result.priceSource ?? valuationState.priceSource,
        priceCurrency: result.priceCurrency,
        priceFetchedAt: result.priceFetchedAt,
        discogsReleaseId: result.discogsReleaseId,
        discogsUrl: result.discogsUrl || valuationState.discogsUrl,
        discogsLowestPrice: result.discogsLowestPrice,
        discogsNumForSale: result.discogsNumForSale,
        discogsHave: result.discogsHave ?? valuationState.discogsHave,
        discogsWant: result.discogsWant ?? valuationState.discogsWant,
      };
      setValuationState(nextVal);

      if (result.estimatedValue === undefined) {
        setPriceRefreshError(t('form.priceNoMarketData'));
      } else if (result.suggestionsAuthRequired) {
        setPriceRefreshError(t('form.priceSellerSettingsHint'));
      }

      const now = new Date().toISOString();
      await bulkPutItems([
        {
          ...item,
          coverImageUrl: coverUrl,
          tracklist: tracks.length > 0 ? tracks : item.tracklist,
          ...nextVal,
          updatedAt: now,
        },
      ]);
      markPendingSync(true);
      onTracklistCached?.();
    } catch (err) {
      setPriceRefreshError(err instanceof Error ? err.message : t('form.priceLookupError'));
    } finally {
      setRefreshingPrice(false);
    }
  };

  const loadTracklistFromWeb = async (force = false) => {
    if (!isOnline || loadingTracks) return;
    if (!force && tracks.length > 0) return;

    setLoadingTracks(true);
    try {
      const result = await fetchAlbumTracklist(item.artist, item.title, item.releaseYear);
      if (result && result.tracklist.length > 0) {
        setTracks(result.tracklist);
        const nextCover = coverUrl || result.coverImageUrl;
        if (nextCover) setCoverUrl(nextCover);

        // Cache tracklist (and missing cover/genre) locally in IndexedDB for instant offline access
        const now = new Date().toISOString();
        await bulkPutItems([
          {
            ...item,
            tracklist: result.tracklist,
            coverImageUrl: nextCover,
            genre: item.genre || result.primaryGenre || undefined,
            updatedAt: now,
          },
        ]);
        markPendingSync(true);
        onTracklistCached?.();
      }
    } finally {
      setLoadingTracks(false);
      setTrackFetchAttempted(true);
    }
  };

  // Auto-fetch & cache tracklist when opening an existing record that lacks one
  useEffect(() => {
    if (isOnline && (!item.tracklist || item.tracklist.length === 0)) {
      void loadTracklistFromWeb(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  const handleDelete = async () => {
    if (!window.confirm(t('detail.confirmDelete'))) return;
    await onDelete(item.id);
    onClose();
  };

  const uniqueDiscs = Array.from(new Set(tracks.map((tr) => tr.discNumber ?? 1))).sort((a, b) => a - b);
  const hasExplicitSideLabels = tracks.some((tr) => Boolean(tr.sideLabel));
  const showGroupHeaders = uniqueDiscs.length > 1 || (item.format === 'vinyl' && hasExplicitSideLabels);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-sm">
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl">
        {/* Header */}
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold uppercase text-amber-300">
                <Disc3 className="h-3.5 w-3.5" />
                {item.format === 'vinyl' ? t('collection.vinyl') : t('collection.cd')}
              </span>
              {item.subFormat && (
                <span className="rounded-full bg-zinc-800 px-2.5 py-0.5 text-xs text-zinc-300">
                  {item.subFormat}
                </span>
              )}
              {item.isTreasure && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-xs font-semibold text-amber-200">
                  <Sparkles className="h-3 w-3" />
                  {t('collection.treasureBadge')}
                </span>
              )}
            </div>
            <h2 className="mt-2 text-lg font-bold text-zinc-100 leading-snug">{item.title}</h2>
            <p className="text-sm font-medium text-zinc-400">{item.artist}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('detail.close')}
            className="rounded-full bg-zinc-900 p-2 text-zinc-400 hover:text-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {isEditing ? (
          <ItemForm
            initialValues={createEmptyFormValues({
              artist: item.artist,
              title: item.title,
              format: item.format,
              subFormat: item.subFormat ?? '',
              releaseYear: item.releaseYear ? String(item.releaseYear) : '',
              label: item.label ?? '',
              catalogNumber: item.catalogNumber ?? '',
              barcode: item.barcode ?? '',
              genre: item.genre ?? '',
              coverImageUrl: coverUrl ?? '',
              tracklist: tracks.length > 0 ? tracks : item.tracklist,
              mediaCondition: item.mediaCondition ?? '',
              sleeveCondition: item.sleeveCondition ?? '',
              purchasePrice: item.purchasePrice !== undefined ? String(item.purchasePrice) : '',
              currency: normalizeCurrencyCode(item.currency, preferredCurrency),
              estimatedValue:
                valuationState.estimatedValue !== undefined
                  ? String(valuationState.estimatedValue)
                  : '',
              priceSource: valuationState.priceSource,
              priceCurrency: valuationState.priceCurrency,
              priceFetchedAt: valuationState.priceFetchedAt,
              discogsReleaseId: valuationState.discogsReleaseId,
              discogsUrl: valuationState.discogsUrl,
              discogsLowestPrice: valuationState.discogsLowestPrice,
              discogsNumForSale: valuationState.discogsNumForSale,
              discogsHave: valuationState.discogsHave,
              discogsWant: valuationState.discogsWant,
              storeName: item.storeName ?? '',
              isTreasure: Boolean(item.isTreasure),
              notes: item.notes ?? '',
              source: item.source,
            })}
            submitLabel={t('form.saveUpdate')}
            secondaryActionLabel={t('form.cancel')}
            onSecondaryAction={() => setIsEditing(false)}
            expandDetailsByDefault
            onSubmit={async (draft) => {
              await onUpdate(item.id, draft);
              setIsEditing(false);
              onClose();
            }}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col items-center gap-2">
              {coverUrl ? (
                <img
                  src={coverUrl}
                  alt={`${item.artist} - ${item.title}`}
                  className="h-44 w-44 rounded-2xl border border-zinc-800 object-cover shadow-lg"
                />
              ) : (
                <div className="flex h-36 w-36 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-amber-400">
                  <Disc3 className="h-14 w-14" />
                </div>
              )}
              <button
                type="button"
                onClick={() => setShowCoverPicker(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700/90 bg-zinc-900 px-3 py-1 text-xs font-semibold text-zinc-200 transition hover:border-amber-500/60 hover:text-amber-300"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                {t('detail.changeCover')}
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-2.5 rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-3.5 text-xs">
              {item.releaseYear && (
                <div>
                  <dt className="text-zinc-500">{t('form.releaseYear')}</dt>
                  <dd className="font-semibold text-zinc-200">{item.releaseYear}</dd>
                </div>
              )}
              {item.genre && (
                <div>
                  <dt className="text-zinc-500">{t('form.genre')}</dt>
                  <dd className="font-semibold text-zinc-200">{item.genre}</dd>
                </div>
              )}
              {item.label && (
                <div>
                  <dt className="text-zinc-500">{t('form.label')}</dt>
                  <dd className="font-semibold text-zinc-200">{item.label}</dd>
                </div>
              )}
              {item.catalogNumber && (
                <div>
                  <dt className="text-zinc-500">{t('form.catalogNumber')}</dt>
                  <dd className="font-mono font-semibold text-zinc-200">{item.catalogNumber}</dd>
                </div>
              )}
              {item.barcode && (
                <div>
                  <dt className="text-zinc-500">{t('form.barcode')}</dt>
                  <dd className="font-mono font-semibold text-zinc-200">{item.barcode}</dd>
                </div>
              )}
              {item.mediaCondition && (
                <div>
                  <dt className="text-zinc-500">{t('detail.media')}</dt>
                  <dd className="font-semibold text-amber-300">{item.mediaCondition}</dd>
                </div>
              )}
              {item.sleeveCondition && (
                <div>
                  <dt className="text-zinc-500">{t('detail.sleeve')}</dt>
                  <dd className="font-semibold text-amber-300">{item.sleeveCondition}</dd>
                </div>
              )}
              {item.purchasePrice !== undefined && (
                <div>
                  <dt className="text-zinc-500">{t('detail.paid')}</dt>
                  <dd className="font-semibold text-emerald-300">
                    {formatMoney(item.purchasePrice, item.currency || 'USD')}{' '}
                    <span className="text-[10px] font-normal text-zinc-400">
                      {item.currency || 'USD'}
                    </span>
                  </dd>
                </div>
              )}
              {valuationState.estimatedValue !== undefined && (
                <div>
                  <dt className="text-zinc-500">{t('detail.estValue')}</dt>
                  <dd className="font-semibold text-sky-300">
                    {formatMoney(valuationState.estimatedValue, valuationState.priceCurrency)}{' '}
                    <span className="text-[10px] font-normal text-zinc-400">
                      {valuationState.priceCurrency}
                    </span>
                  </dd>
                </div>
              )}
              {(valuationState.discogsLowestPrice !== undefined ||
                valuationState.discogsHave !== undefined ||
                valuationState.discogsWant !== undefined ||
                (isOnline && isDiscogsConfigured())) && (
                <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/20 bg-sky-500/5 px-2.5 py-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-300">
                    <DollarSign className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                    {valuationState.priceSource && (
                      <span className="rounded-full border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300">
                        {valuationState.priceSource === 'discogs_median'
                          ? t('form.priceSourceMedian')
                          : valuationState.priceSource === 'discogs_suggested'
                            ? t('form.priceSourceSuggested')
                            : valuationState.priceSource === 'discogs_lowest'
                              ? t('form.priceSourceLowest')
                              : t('form.priceSourceManual')}
                      </span>
                    )}
                    {valuationState.discogsLowestPrice !== undefined ? (
                      <span>
                        {t('form.priceLowestShort')}:{' '}
                        <strong className="text-sky-300">
                          {formatMoney(
                            valuationState.discogsLowestPrice,
                            valuationState.priceCurrency,
                          )}
                        </strong>
                      </span>
                    ) : (
                      <span className="text-zinc-400">{t('form.referencePriceTitle')}</span>
                    )}
                    {valuationState.discogsNumForSale !== undefined && (
                      <span className="text-zinc-400">
                        · {valuationState.discogsNumForSale} {t('form.priceForSale')}
                      </span>
                    )}
                    {(valuationState.discogsHave !== undefined ||
                      valuationState.discogsWant !== undefined) && (
                      <span className="font-mono text-[10px] text-zinc-400">
                        · {valuationState.discogsHave ?? 0}/{valuationState.discogsWant ?? 0} H/W
                      </span>
                    )}
                  </div>
                  {isOnline && isDiscogsConfigured() && (
                    <button
                      type="button"
                      disabled={refreshingPrice}
                      onClick={() => void handleRefreshDiscogsPrice()}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[11px] font-semibold text-sky-300 transition hover:bg-sky-500/25 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${refreshingPrice ? 'animate-spin' : ''}`} />
                      {t('form.priceRefresh')}
                    </button>
                  )}
                  {priceRefreshError && (
                    <p className="w-full text-[11px] text-amber-300">{priceRefreshError}</p>
                  )}
                </div>
              )}
              {item.storeName && (
                <div className="col-span-2">
                  <dt className="text-zinc-500">{t('detail.store')}</dt>
                  <dd className="font-semibold text-zinc-200">{item.storeName}</dd>
                </div>
              )}
              {(item.artistCountry || (item.globalTags && item.globalTags.length > 0)) && (
                <div className="col-span-2">
                  <dt className="text-zinc-500">MusicBrainz</dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-1.5">
                    {item.artistCountry && (
                      <span className="rounded bg-violet-500/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-violet-300">
                        {item.artistCountry}
                      </span>
                    )}
                    {item.globalTags?.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300"
                      >
                        {tag}
                      </span>
                    ))}
                  </dd>
                </div>
              )}
              <div className="col-span-2">
                <dt className="text-zinc-500">{t('detail.addedOn')}</dt>
                <dd className="text-zinc-300">{new Date(item.createdAt).toLocaleDateString()}</dd>
              </div>
            </dl>

            {/* Tracklist Section */}
            <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ListMusic className="h-4 w-4 text-amber-400" />
                  <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-200">
                    {t('detail.tracklist')}
                  </h3>
                  {tracks.length > 0 && (
                    <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-400">
                      {tracks.length} {t('detail.tracks')}
                    </span>
                  )}
                </div>

                {isOnline && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      ref={trackPhotoInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleTrackPhotoSelected}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={loadingTracks || scanningTracksAi}
                      onClick={() => triggerTrackPhotoScan('replace')}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                    >
                      <Camera className="h-3 w-3" />
                      {t('detail.scanTracksAi')}
                    </button>
                    {tracks.length > 0 && (
                      <button
                        type="button"
                        disabled={loadingTracks || scanningTracksAi}
                        onClick={() => triggerTrackPhotoScan('append')}
                        className="inline-flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-500/10 px-2 py-1 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/20 disabled:opacity-50"
                      >
                        <Plus className="h-3 w-3" />
                        {t('detail.appendSideAi')}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={loadingTracks || scanningTracksAi}
                      onClick={() => void loadTracklistFromWeb(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-950 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${loadingTracks ? 'animate-spin' : ''}`} />
                      {t('detail.loadTracks')}
                    </button>
                  </div>
                )}
              </div>

              {trackAiError && (
                <div className="space-y-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200">
                  <div className="flex items-start gap-2.5">
                    {failedTrackPhoto && (
                      <img
                        src={failedTrackPhoto.previewUrl}
                        alt="Captured tracklist"
                        className="h-12 w-12 shrink-0 rounded-lg border border-zinc-700/80 object-cover"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      {isGeminiCapacityError(trackAiError) && (
                        <p className="font-semibold text-amber-200">{t('scan.aiCapacityHint')}</p>
                      )}
                      <div className="flex items-start gap-1.5">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                        <span>{trackAiError}</span>
                      </div>
                    </div>
                  </div>
                  {failedTrackPhoto && !scanningTracksAi && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void runTrackPhotoAnalysis(failedTrackPhoto)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.98]"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                        {t('scan.aiRetrySamePhoto')}
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerTrackPhotoScan(failedTrackPhoto.mode)}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        {t('scan.aiRetakePhoto')}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {loadingTracks || scanningTracksAi ? (
                <div className="flex items-center gap-2 py-3 text-xs text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                  <span>{scanningTracksAi ? t('detail.scanningTracksAi') : t('detail.loadingTracks')}</span>
                </div>
              ) : tracks.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-[11px] text-zinc-500">{t('detail.tapForLyrics')}</p>
                  <div className="max-h-60 overflow-y-auto pr-1 space-y-2.5">
                    {uniqueDiscs.map((disc) => {
                      const discTracks = tracks.filter((tr) => (tr.discNumber ?? 1) === disc);
                      const explicitLabel = discTracks.find((tr) => tr.sideLabel)?.sideLabel;
                      const groupHeader = showGroupHeaders
                        ? formatTrackGroupLabel(disc, {
                            format: item.format,
                            totalGroups: uniqueDiscs.length,
                            subFormat: item.subFormat,
                            explicitLabel,
                            lang,
                          })
                        : undefined;

                      return (
                        <div key={disc} className="space-y-1">
                          {groupHeader && (
                            <p className="pt-1 text-[11px] font-bold uppercase tracking-wider text-amber-400/90">
                              {groupHeader}
                            </p>
                          )}
                          <ol className="divide-y divide-zinc-800/70">
                            {discTracks.map((tr) => (
                              <li key={`${disc}-${tr.trackNumber}-${tr.title}`}>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedLyricsTrack({
                                      track: tr,
                                      sideHeader: groupHeader,
                                    })
                                  }
                                  className="group flex w-full items-center justify-between gap-2 rounded-lg px-1 py-1.5 text-left text-xs transition hover:bg-zinc-800/60 active:scale-[0.99]"
                                >
                                  <div className="flex items-baseline gap-2.5 min-w-0">
                                    <span className="w-5 shrink-0 text-right font-mono text-[11px] text-zinc-500">
                                      {tr.trackNumber.toString().padStart(2, '0')}
                                    </span>
                                    <span className="truncate text-zinc-200 group-hover:text-amber-200">
                                      {tr.title}
                                    </span>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-2">
                                    {tr.durationMs && (
                                      <span className="font-mono text-[11px] text-zinc-500">
                                        {formatTrackDuration(tr.durationMs)}
                                      </span>
                                    )}
                                    <FileText className="h-3.5 w-3.5 text-zinc-600 group-hover:text-amber-400" />
                                  </div>
                                </button>
                              </li>
                            ))}
                          </ol>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="py-1 text-xs text-zinc-500">
                  {trackFetchAttempted || !isOnline ? t('detail.noTracklist') : t('detail.loadingTracks')}
                </p>
              )}
            </section>

            {item.notes && (
              <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-3.5 text-xs">
                <p className="mb-1 text-zinc-500">{t('form.notes')}</p>
                <p className="whitespace-pre-wrap text-zinc-200">{item.notes}</p>
              </div>
            )}

            <a
              href={discogsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 py-2.5 text-sm font-semibold text-sky-300 transition hover:bg-sky-500/25"
            >
              <ExternalLink className="h-4 w-4" />
              {t('form.searchDiscogs')}
            </a>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 py-2.5 text-sm font-semibold text-zinc-100 hover:bg-zinc-800"
              >
                <Pencil className="h-4 w-4" />
                {t('detail.edit')}
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 py-2.5 text-sm font-semibold text-rose-300 hover:bg-rose-500/20"
              >
                <Trash2 className="h-4 w-4" />
                {t('detail.delete')}
              </button>
            </div>
          </div>
        )}
      </div>

      {showCoverPicker && (
        <CoverPickerModal
          initialArtist={item.artist}
          initialTitle={item.title}
          currentCoverUrl={coverUrl}
          isOnline={isOnline}
          onSelect={handleCoverSelected}
          onRemove={handleCoverRemoved}
          onClose={() => setShowCoverPicker(false)}
        />
      )}

      {selectedLyricsTrack && (
        <LyricsModal
          artist={item.artist}
          albumTitle={item.title}
          trackTitle={selectedLyricsTrack.track.title}
          sideHeader={selectedLyricsTrack.sideHeader}
          trackNumber={selectedLyricsTrack.track.trackNumber}
          isOnline={isOnline}
          onClose={() => setSelectedLyricsTrack(null)}
        />
      )}
    </div>
  );
}
