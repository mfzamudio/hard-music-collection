import { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Layers,
  Loader2,
  RotateCcw,
  ScanBarcode,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { useCurrency } from '../currency';
import type { CollectionItem, CollectionItemDraft } from '../types/collection';
import { findDuplicates } from '../services/duplicateDetector';
import { lookupBarcodeMetadata } from '../services/musicBrainz';
import { fetchAlbumTracklist } from '../services/coverArt';
import {
  fetchDiscogsReferencePrice,
  isDiscogsConfigured,
  type DiscogsValuationResult,
} from '../services/discogsPricing';
import type { GeminiCoverResult } from '../services/geminiVision';
import { BarcodeScanner } from '../components/scanner/BarcodeScanner';
import { CoverAIScanner } from '../components/scanner/CoverAIScanner';
import { DuplicateAlertBanner } from '../components/duplicate/DuplicateAlertBanner';
import {
  ItemForm,
  createEmptyFormValues,
  type ItemFormValues,
} from '../components/collection/ItemForm';

type ScanMode = 'barcode' | 'ai_cover';

interface AiQueueEntry {
  data: GeminiCoverResult;
  status: 'pending' | 'added' | 'skipped';
}

interface ScanPageProps {
  items: CollectionItem[];
  isOnline: boolean;
  onAddItem: (draft: CollectionItemDraft) => Promise<void>;
  onGoToSettings: () => void;
}

export function ScanPage({ items, isOnline, onAddItem, onGoToSettings }: ScanPageProps) {
  const { t } = useI18n();
  const { currency: preferredCurrency } = useCurrency();
  const [mode, setMode] = useState<ScanMode>('barcode');
  const [scannedValues, setScannedValues] = useState<ItemFormValues | null>(null);
  const [liveValues, setLiveValues] = useState<ItemFormValues | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);

  // Multi-record AI queue state
  const [aiQueue, setAiQueue] = useState<AiQueueEntry[]>([]);
  const [activeQueueIndex, setActiveQueueIndex] = useState<number>(0);
  const lookupSeqRef = useRef(0);

  const activeValues = liveValues ?? scannedValues;
  const isMultiQueue = aiQueue.length > 1;

  const matches = useMemo(() => {
    if (!activeValues) return [];
    return findDuplicates(
      {
        artist: activeValues.artist,
        title: activeValues.title,
        barcode: activeValues.barcode,
        catalogNumber: activeValues.catalogNumber,
        format: activeValues.format,
      },
      items,
    );
  }, [activeValues, items]);

  const loadAiEntryIntoForm = useCallback(
    async (entry: GeminiCoverResult) => {
      const seq = ++lookupSeqRef.current;
      const fmt = entry.format ?? 'vinyl';
      const initial = createEmptyFormValues({
        artist: entry.artist,
        title: entry.title,
        format: fmt,
        subFormat: fmt === 'vinyl' ? 'LP (12")' : 'Album (Jewel/Digipak)',
        releaseYear: entry.releaseYear ? String(entry.releaseYear) : '',
        label: entry.label ?? '',
        catalogNumber: entry.catalogNumber ?? '',
        source: 'ai_cover',
      });
      setScannedValues(initial);
      setLiveValues(initial);
      setFormKey((k) => k + 1);
      setStatusNote(
        entry.confidence
          ? `${t('scan.aiExtracted')} (${t('scan.aiConfidence')}: ${entry.confidence})`
          : t('scan.aiExtracted'),
      );

      if (!isOnline || (!entry.artist && !entry.title)) {
        setLookupLoading(false);
        return;
      }

      setLookupLoading(true);
      try {
        const [detailsSettled, valuationSettled] = await Promise.allSettled([
          fetchAlbumTracklist(entry.artist, entry.title, entry.releaseYear),
          isDiscogsConfigured()
            ? fetchDiscogsReferencePrice({
                artist: entry.artist,
                title: entry.title,
                catalogNumber: entry.catalogNumber,
                format: fmt,
                releaseYear: entry.releaseYear,
                targetCurrency: preferredCurrency,
              })
            : Promise.resolve<DiscogsValuationResult | null>(null),
        ]);
        if (lookupSeqRef.current !== seq) return;
        const details = detailsSettled.status === 'fulfilled' ? detailsSettled.value : null;
        const valuation = valuationSettled.status === 'fulfilled' ? valuationSettled.value : null;

        if (details || valuation) {
          const mergeEnrichment = (prev: ItemFormValues | null): ItemFormValues | null =>
            prev
              ? {
                  ...prev,
                  coverImageUrl: prev.coverImageUrl || details?.coverImageUrl || '',
                  genre: prev.genre || details?.primaryGenre || '',
                  label: prev.label || details?.label || '',
                  tracklist:
                    details && details.tracklist.length > 0 ? details.tracklist : prev.tracklist,
                  estimatedValue:
                    prev.estimatedValue ||
                    (valuation?.estimatedValue !== undefined
                      ? String(valuation.estimatedValue)
                      : ''),
                  priceSource: prev.priceSource ?? valuation?.priceSource,
                  priceCurrency: valuation?.priceCurrency ?? prev.priceCurrency,
                  priceFetchedAt: valuation?.priceFetchedAt ?? prev.priceFetchedAt,
                  discogsReleaseId: valuation?.discogsReleaseId ?? prev.discogsReleaseId,
                  discogsUrl: valuation?.discogsUrl ?? prev.discogsUrl,
                  discogsLowestPrice: valuation?.discogsLowestPrice ?? prev.discogsLowestPrice,
                  discogsNumForSale: valuation?.discogsNumForSale ?? prev.discogsNumForSale,
                  discogsHave: valuation?.discogsHave ?? prev.discogsHave,
                  discogsWant: valuation?.discogsWant ?? prev.discogsWant,
                  priceSuggestions: valuation?.priceSuggestions ?? prev.priceSuggestions,
                }
              : prev;
          setScannedValues(mergeEnrichment);
          setLiveValues(mergeEnrichment);
        }
      } finally {
        if (lookupSeqRef.current === seq) {
          setLookupLoading(false);
        }
      }
    },
    [isOnline, preferredCurrency, t],
  );

  const resetScanner = () => {
    lookupSeqRef.current++;
    setScannedValues(null);
    setLiveValues(null);
    setStatusNote(null);
    setLookupLoading(false);
    setAiQueue([]);
    setActiveQueueIndex(0);
  };

  const handleBarcodeDetected = async (barcode: string) => {
    const seq = ++lookupSeqRef.current;
    setAiQueue([]);
    setActiveQueueIndex(0);

    const initial = createEmptyFormValues({
      barcode,
      format: 'cd',
      subFormat: 'Album (Jewel/Digipak)',
      source: 'barcode',
    });

    setScannedValues(initial);
    setLiveValues(initial);
    setFormKey((k) => k + 1);
    setStatusNote(`${t('scan.barcodeFound')}: ${barcode}`);

    if (!isOnline) return;

    setLookupLoading(true);
    try {
      const [metaSettled, discogsSettled] = await Promise.allSettled([
        lookupBarcodeMetadata(barcode),
        isDiscogsConfigured()
          ? fetchDiscogsReferencePrice({ barcode, targetCurrency: preferredCurrency })
          : Promise.resolve<DiscogsValuationResult | null>(null),
      ]);
      if (lookupSeqRef.current !== seq) return;
      const meta = metaSettled.status === 'fulfilled' ? metaSettled.value : null;
      let valuation = discogsSettled.status === 'fulfilled' ? discogsSettled.value : null;

      // If barcode wasn't indexed on Discogs, retry valuation using artist + title from iTunes/MB
      if (!valuation && meta && isDiscogsConfigured()) {
        try {
          valuation = await fetchDiscogsReferencePrice({
            artist: meta.artist,
            title: meta.title,
            catalogNumber: meta.catalogNumber,
            format: meta.format,
            releaseYear: meta.releaseYear,
            targetCurrency: preferredCurrency,
          });
        } catch {
          // Keep barcode metadata even if Discogs lookup fails
        }
        if (lookupSeqRef.current !== seq) return;
      }

      if (meta || valuation) {
        const enriched = createEmptyFormValues({
          barcode,
          artist: meta?.artist ?? '',
          title: meta?.title ?? '',
          format: meta?.format ?? 'cd',
          subFormat: meta?.format === 'vinyl' ? 'LP (12")' : 'Album (Jewel/Digipak)',
          releaseYear: meta?.releaseYear ? String(meta.releaseYear) : '',
          label: meta?.label ?? '',
          catalogNumber: meta?.catalogNumber ?? '',
          genre: meta?.genre ?? '',
          coverImageUrl: meta?.coverImageUrl ?? '',
          tracklist: meta?.tracklist,
          estimatedValue:
            valuation?.estimatedValue !== undefined ? String(valuation.estimatedValue) : '',
          priceSource: valuation?.priceSource,
          priceCurrency: valuation?.priceCurrency ?? preferredCurrency,
          priceFetchedAt: valuation?.priceFetchedAt,
          discogsReleaseId: valuation?.discogsReleaseId,
          discogsUrl: valuation?.discogsUrl,
          discogsLowestPrice: valuation?.discogsLowestPrice,
          discogsNumForSale: valuation?.discogsNumForSale,
          discogsHave: valuation?.discogsHave,
          discogsWant: valuation?.discogsWant,
          priceSuggestions: valuation?.priceSuggestions,
          source: 'barcode',
        });
        setScannedValues(enriched);
        setLiveValues(enriched);
        setFormKey((k) => k + 1);
        setStatusNote(meta ? t('scan.metadataLoaded') : t('scan.metadataNotFound'));
      } else {
        setStatusNote(t('scan.metadataNotFound'));
      }
    } finally {
      if (lookupSeqRef.current === seq) {
        setLookupLoading(false);
      }
    }
  };

  const handleAiResults = (results: GeminiCoverResult[]) => {
    if (results.length === 0) return;
    const queue: AiQueueEntry[] = results.map((data) => ({ data, status: 'pending' }));
    setAiQueue(queue);
    setActiveQueueIndex(0);
    void loadAiEntryIntoForm(results[0]);
  };

  const advanceQueueAfterAction = (nextStatus: 'added' | 'skipped') => {
    if (!isMultiQueue) {
      resetScanner();
      return;
    }

    const updated = aiQueue.map((entry, idx) =>
      idx === activeQueueIndex ? { ...entry, status: nextStatus } : entry,
    );
    setAiQueue(updated);

    // Find next pending item (wrapping around if user jumped ahead earlier)
    let nextIdx = updated.findIndex((e, idx) => idx > activeQueueIndex && e.status === 'pending');
    if (nextIdx === -1) {
      nextIdx = updated.findIndex((e) => e.status === 'pending');
    }

    if (nextIdx === -1) {
      resetScanner();
    } else {
      setActiveQueueIndex(nextIdx);
      void loadAiEntryIntoForm(updated[nextIdx].data);
    }
  };

  const selectQueueIndex = (idx: number) => {
    if (idx < 0 || idx >= aiQueue.length) return;
    setActiveQueueIndex(idx);
    void loadAiEntryIntoForm(aiQueue[idx].data);
  };

  const pendingCount = aiQueue.filter((e) => e.status === 'pending').length;

  return (
    <div className="space-y-4">
      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-1.5">
        <button
          type="button"
          onClick={() => {
            setMode('barcode');
            resetScanner();
          }}
          className={`flex items-center justify-center gap-2 rounded-xl py-2 text-xs font-bold transition ${
            mode === 'barcode'
              ? 'bg-amber-500 text-zinc-950'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <ScanBarcode className="h-4 w-4" />
          {t('scan.modeBarcode')}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('ai_cover');
            resetScanner();
          }}
          className={`flex items-center justify-center gap-2 rounded-xl py-2 text-xs font-bold transition ${
            mode === 'ai_cover'
              ? 'bg-amber-500 text-zinc-950'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Sparkles className="h-4 w-4" />
          {t('scan.modeAiCover')}
        </button>
      </div>

      {/* Scanner or Result View */}
      {!scannedValues ? (
        mode === 'barcode' ? (
          <BarcodeScanner onDetected={handleBarcodeDetected} />
        ) : (
          <CoverAIScanner
            isOnline={isOnline}
            onResults={handleAiResults}
            onGoToSettings={onGoToSettings}
          />
        )
      ) : (
        <div className="space-y-3.5">
          {/* Multi-Record AI Queue Selector */}
          {isMultiQueue && (
            <section className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
                  <Layers className="h-4 w-4 text-amber-400" />
                  <span>
                    {t('scan.multiDetectedTitle')} ({aiQueue.length})
                  </span>
                </div>
                <span className="rounded-full bg-zinc-950/70 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                  {pendingCount} {t('scan.multiRemaining')}
                </span>
              </div>

              <div className="flex gap-2 overflow-x-auto pb-1">
                {aiQueue.map((entry, idx) => {
                  const isCurrent = idx === activeQueueIndex;
                  const entryDups = findDuplicates(
                    {
                      artist: entry.data.artist,
                      title: entry.data.title,
                      catalogNumber: entry.data.catalogNumber,
                      format: entry.data.format,
                    },
                    items,
                  );

                  return (
                    <button
                      key={`${idx}-${entry.data.artist}-${entry.data.title}`}
                      type="button"
                      onClick={() => selectQueueIndex(idx)}
                      className={`min-w-[148px] max-w-[180px] shrink-0 rounded-xl border p-2 text-left transition ${
                        isCurrent
                          ? 'border-amber-400 bg-zinc-950 shadow-md shadow-amber-500/10'
                          : 'border-zinc-800 bg-zinc-950/60 opacity-80 hover:opacity-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase">
                        <span className="text-zinc-400">#{idx + 1}</span>
                        {entry.status === 'added' ? (
                          <span className="inline-flex items-center gap-0.5 text-emerald-400">
                            <CheckCircle2 className="h-3 w-3" />
                            {t('scan.multiAdded')}
                          </span>
                        ) : entry.status === 'skipped' ? (
                          <span className="text-zinc-500">{t('scan.multiSkipped')}</span>
                        ) : entryDups.length > 0 ? (
                          <span className="inline-flex items-center gap-0.5 text-rose-400">
                            <AlertTriangle className="h-3 w-3" />
                            DUP
                          </span>
                        ) : (
                          <span className="text-emerald-300">NEW</span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-xs font-bold text-zinc-100">
                        {entry.data.title || '—'}
                      </p>
                      <p className="truncate text-[11px] text-zinc-400">{entry.data.artist || '—'}</p>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1 text-xs text-zinc-400">
              {lookupLoading ? (
                <span className="inline-flex items-center gap-1.5 text-sky-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {mode === 'ai_cover' ? t('scan.fetchingCover') : t('scan.lookingUpBarcode')}
                </span>
              ) : (
                statusNote && <span className="text-zinc-300">{statusNote}</span>
              )}
            </div>
            <button
              type="button"
              onClick={resetScanner}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {isMultiQueue ? t('scan.multiDone') : t('scan.rescan')}
            </button>
          </div>

          <DuplicateAlertBanner matches={matches} showClearState />

          <div className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4">
            <ItemForm
              key={formKey}
              initialValues={scannedValues}
              submitLabel={matches.length > 0 ? t('form.saveCopy') : t('form.saveAdd')}
              isDuplicate={matches.length > 0}
              secondaryActionLabel={isMultiQueue ? t('scan.multiSkip') : t('scan.scanAnother')}
              onSecondaryAction={() => advanceQueueAfterAction('skipped')}
              onChange={setLiveValues}
              onSubmit={async (draft) => {
                await onAddItem(draft);
                advanceQueueAfterAction('added');
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
