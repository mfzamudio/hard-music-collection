import { useMemo, useState } from 'react';
import { Loader2, RotateCcw, ScanBarcode, Sparkles } from 'lucide-react';
import { useI18n } from '../i18n';
import type { CollectionItem, CollectionItemDraft } from '../types/collection';
import { findDuplicates } from '../services/duplicateDetector';
import { lookupBarcodeMusicBrainz } from '../services/musicBrainz';
import { fetchCoverArt } from '../services/coverArt';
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

interface ScanPageProps {
  items: CollectionItem[];
  isOnline: boolean;
  onAddItem: (draft: CollectionItemDraft) => Promise<void>;
  onGoToSettings: () => void;
}

export function ScanPage({ items, isOnline, onAddItem, onGoToSettings }: ScanPageProps) {
  const { t } = useI18n();
  const [mode, setMode] = useState<ScanMode>('barcode');
  const [scannedValues, setScannedValues] = useState<ItemFormValues | null>(null);
  const [liveValues, setLiveValues] = useState<ItemFormValues | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);

  const activeValues = liveValues ?? scannedValues;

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

  const handleBarcodeDetected = async (barcode: string) => {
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
      const meta = await lookupBarcodeMusicBrainz(barcode);
      if (meta) {
        let coverUrl = meta.coverImageUrl ?? '';
        let genre = '';
        if (!coverUrl && (meta.artist || meta.title)) {
          const art = await fetchCoverArt(meta.artist, meta.title);
          if (art) {
            coverUrl = art.coverImageUrl;
            genre = art.primaryGenre ?? '';
          }
        }
        const enriched = createEmptyFormValues({
          barcode,
          artist: meta.artist,
          title: meta.title,
          format: meta.format ?? 'cd',
          subFormat: meta.format === 'vinyl' ? 'LP (12")' : 'Album (Jewel/Digipak)',
          releaseYear: meta.releaseYear ? String(meta.releaseYear) : '',
          label: meta.label ?? '',
          catalogNumber: meta.catalogNumber ?? '',
          genre,
          coverImageUrl: coverUrl,
          source: 'barcode',
        });
        setScannedValues(enriched);
        setLiveValues(enriched);
        setFormKey((k) => k + 1);
        setStatusNote(t('scan.metadataLoaded'));
      } else {
        setStatusNote(t('scan.metadataNotFound'));
      }
    } finally {
      setLookupLoading(false);
    }
  };

  const handleAiResult = async (result: GeminiCoverResult) => {
    const fmt = result.format ?? 'vinyl';
    const initial = createEmptyFormValues({
      artist: result.artist,
      title: result.title,
      format: fmt,
      subFormat: fmt === 'vinyl' ? 'LP (12")' : 'Album (Jewel/Digipak)',
      releaseYear: result.releaseYear ? String(result.releaseYear) : '',
      label: result.label ?? '',
      catalogNumber: result.catalogNumber ?? '',
      source: 'ai_cover',
    });
    setScannedValues(initial);
    setLiveValues(initial);
    setFormKey((k) => k + 1);
    const aiNote = result.confidence
      ? `${t('scan.aiExtracted')} (${t('scan.aiConfidence')}: ${result.confidence})`
      : t('scan.aiExtracted');
    setStatusNote(aiNote);

    if (!isOnline || (!result.artist && !result.title)) return;

    setLookupLoading(true);
    try {
      const art = await fetchCoverArt(result.artist, result.title);
      if (art) {
        setScannedValues((prev) =>
          prev
            ? {
                ...prev,
                coverImageUrl: prev.coverImageUrl || art.coverImageUrl,
                genre: prev.genre || art.primaryGenre || '',
              }
            : prev,
        );
        setLiveValues((prev) =>
          prev
            ? {
                ...prev,
                coverImageUrl: prev.coverImageUrl || art.coverImageUrl,
                genre: prev.genre || art.primaryGenre || '',
              }
            : prev,
        );
      }
    } finally {
      setLookupLoading(false);
    }
  };

  const resetScanner = () => {
    setScannedValues(null);
    setLiveValues(null);
    setStatusNote(null);
    setLookupLoading(false);
  };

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
            onResult={handleAiResult}
            onGoToSettings={onGoToSettings}
          />
        )
      ) : (
        <div className="space-y-3.5">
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
              {t('scan.rescan')}
            </button>
          </div>

          <DuplicateAlertBanner matches={matches} showClearState />

          <div className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4">
            <ItemForm
              key={formKey}
              initialValues={scannedValues}
              submitLabel={matches.length > 0 ? t('form.saveCopy') : t('form.saveAdd')}
              isDuplicate={matches.length > 0}
              secondaryActionLabel={t('scan.scanAnother')}
              onSecondaryAction={resetScanner}
              onChange={setLiveValues}
              onSubmit={async (draft) => {
                await onAddItem(draft);
                resetScanner();
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
