import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Disc3,
  DollarSign,
  ExternalLink,
  ImageDown,
  Loader2,
  Pencil,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import { useCurrency } from '../../currency';
import {
  CD_SUBFORMATS,
  GOLDMINE_CONDITIONS,
  VINYL_SUBFORMATS,
  type CollectionItemDraft,
  type ItemSource,
  type MediaCondition,
  type MediaFormat,
  type PriceSource,
  type TrackItem,
} from '../../types/collection';
import {
  SUPPORTED_CURRENCIES,
  formatMoney,
  getPreferredCurrency,
  normalizeCurrencyCode,
  type CurrencyCode,
} from '../../services/currency';
import { buildDiscogsSearchUrl } from '../../services/discogsLink';
import {
  fetchDiscogsReferencePrice,
  isDiscogsConfigured,
  pickSuggestedPriceForCondition,
} from '../../services/discogsPricing';
import { CoverPickerModal } from './CoverPickerModal';

export interface ItemFormValues {
  artist: string;
  title: string;
  format: MediaFormat;
  subFormat: string;
  releaseYear: string;
  label: string;
  catalogNumber: string;
  barcode: string;
  genre: string;
  coverImageUrl: string;
  tracklist?: TrackItem[];
  mediaCondition: MediaCondition | '';
  sleeveCondition: MediaCondition | '';
  purchasePrice: string;
  currency: CurrencyCode;
  estimatedValue: string;
  priceSource?: PriceSource;
  priceCurrency?: string;
  priceFetchedAt?: string;
  discogsReleaseId?: number;
  discogsUrl?: string;
  discogsLowestPrice?: number;
  discogsNumForSale?: number;
  discogsHave?: number;
  discogsWant?: number;
  priceSuggestions?: Partial<Record<MediaCondition, { value: number; currency: string }>>;
  storeName: string;
  isTreasure: boolean;
  notes: string;
  source: ItemSource;
}

export function createEmptyFormValues(partial?: Partial<ItemFormValues>): ItemFormValues {
  const defaultCurr = getPreferredCurrency();
  return {
    artist: '',
    title: '',
    format: 'vinyl',
    subFormat: 'LP (12")',
    releaseYear: '',
    label: '',
    catalogNumber: '',
    barcode: '',
    genre: '',
    coverImageUrl: '',
    tracklist: undefined,
    mediaCondition: '',
    sleeveCondition: '',
    purchasePrice: '',
    currency: defaultCurr,
    estimatedValue: '',
    priceSource: undefined,
    priceCurrency: defaultCurr,
    priceFetchedAt: undefined,
    discogsReleaseId: undefined,
    discogsUrl: undefined,
    discogsLowestPrice: undefined,
    discogsNumForSale: undefined,
    discogsHave: undefined,
    discogsWant: undefined,
    priceSuggestions: undefined,
    storeName: '',
    isTreasure: false,
    notes: '',
    source: 'manual',
    ...partial,
  };
}

interface ItemFormProps {
  initialValues: ItemFormValues;
  submitLabel: string;
  isDuplicate?: boolean;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  onChange?: (values: ItemFormValues) => void;
  onSubmit: (draft: CollectionItemDraft) => Promise<void> | void;
  expandDetailsByDefault?: boolean;
}

export function ItemForm({
  initialValues,
  submitLabel,
  isDuplicate = false,
  secondaryActionLabel,
  onSecondaryAction,
  onChange,
  onSubmit,
  expandDetailsByDefault = false,
}: ItemFormProps) {
  const { t } = useI18n();
  const { currency: preferredCurrency } = useCurrency();
  const [values, setValues] = useState<ItemFormValues>(initialValues);
  const [showMore, setShowMore] = useState(expandDetailsByDefault);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showCoverPicker, setShowCoverPicker] = useState(false);
  const [fetchingPrice, setFetchingPrice] = useState(false);
  const [priceLookupMsg, setPriceLookupMsg] = useState<string | null>(null);
  const [manualOverrideOpen, setManualOverrideOpen] = useState(
    initialValues.priceSource === 'manual',
  );

  useEffect(() => {
    setValues(initialValues);
  }, [initialValues]);

  const updateField = <K extends keyof ItemFormValues>(key: K, val: ItemFormValues[K]) => {
    setValues((prev) => {
      const next = { ...prev, [key]: val };
      if (key === 'format') {
        next.subFormat = val === 'vinyl' ? VINYL_SUBFORMATS[0] : CD_SUBFORMATS[0];
      }
      // Dynamically adjust auto-loaded Discogs suggested price when the user picks a different Goldmine grade
      if (
        key === 'mediaCondition' &&
        prev.priceSuggestions &&
        prev.priceSource !== 'manual'
      ) {
        const gradeVal = val as MediaCondition | '';
        const picked = pickSuggestedPriceForCondition(prev.priceSuggestions, gradeVal);
        if (picked) {
          next.estimatedValue = String(picked.value);
          next.priceCurrency = picked.currency;
          next.priceSource =
            gradeVal && prev.priceSuggestions[gradeVal] ? 'discogs_suggested' : 'discogs_median';
        }
      }
      if (key === 'estimatedValue') {
        next.priceSource = String(val).trim() ? 'manual' : undefined;
      }
      onChange?.(next);
      return next;
    });
    if (error) setError(null);
  };

  const canOpenDiscogs = Boolean(
    values.artist.trim() || values.title.trim() || values.barcode.trim() || values.catalogNumber.trim(),
  );

  const discogsUrl =
    values.discogsUrl ||
    buildDiscogsSearchUrl({
      artist: values.artist,
      title: values.title,
      catalogNumber: values.catalogNumber,
      barcode: values.barcode,
    });

  const hasDiscogsToken = isDiscogsConfigured();
  const isOnlineNow = typeof navigator !== 'undefined' ? navigator.onLine : true;

  const handleFetchDiscogsPrice = async () => {
    if (!canOpenDiscogs || !hasDiscogsToken || !isOnlineNow || fetchingPrice) return;
    setFetchingPrice(true);
    setPriceLookupMsg(null);
    try {
      const parsedYear = values.releaseYear.trim()
        ? Number.parseInt(values.releaseYear.trim(), 10)
        : undefined;
      const result = await fetchDiscogsReferencePrice({
        artist: values.artist,
        title: values.title,
        barcode: values.barcode,
        catalogNumber: values.catalogNumber,
        format: values.format,
        releaseYear: parsedYear && Number.isFinite(parsedYear) ? parsedYear : undefined,
        mediaCondition: values.mediaCondition,
        targetCurrency: preferredCurrency,
      });

      if (!result) {
        setPriceLookupMsg(t('form.priceNotFound'));
        return;
      }

      setValues((prev) => {
        const next: ItemFormValues = {
          ...prev,
          discogsReleaseId: result.discogsReleaseId,
          discogsUrl: result.discogsUrl,
          discogsLowestPrice: result.discogsLowestPrice,
          discogsNumForSale: result.discogsNumForSale,
          discogsHave: result.discogsHave,
          discogsWant: result.discogsWant,
          priceFetchedAt: result.priceFetchedAt,
          priceCurrency: result.priceCurrency,
          priceSuggestions: result.priceSuggestions ?? prev.priceSuggestions,
          estimatedValue:
            result.estimatedValue !== undefined ? String(result.estimatedValue) : prev.estimatedValue,
          priceSource: result.priceSource ?? prev.priceSource,
        };
        onChange?.(next);
        return next;
      });
      setManualOverrideOpen(false);
      if (result.estimatedValue === undefined) {
        setPriceLookupMsg(t('form.priceNoMarketData'));
      } else if (result.suggestionsAuthRequired) {
        setPriceLookupMsg(t('form.priceSellerSettingsHint'));
      }
    } catch (err) {
      setPriceLookupMsg(err instanceof Error ? err.message : t('form.priceLookupError'));
    } finally {
      setFetchingPrice(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!values.artist.trim() || !values.title.trim()) {
      setError(t('form.requiredError'));
      return;
    }

    setSubmitting(true);
    try {
      const parsedYear = values.releaseYear.trim() ? Number.parseInt(values.releaseYear.trim(), 10) : undefined;
      const parsedPrice = values.purchasePrice.trim() ? Number.parseFloat(values.purchasePrice.trim()) : undefined;
      const parsedEst = values.estimatedValue.trim() ? Number.parseFloat(values.estimatedValue.trim()) : undefined;

      const draft: CollectionItemDraft = {
        artist: values.artist.trim(),
        title: values.title.trim(),
        format: values.format,
        subFormat: values.subFormat || undefined,
        releaseYear: parsedYear && Number.isFinite(parsedYear) ? parsedYear : undefined,
        label: values.label.trim() || undefined,
        catalogNumber: values.catalogNumber.trim() || undefined,
        barcode: values.barcode.trim() || undefined,
        genre: values.genre.trim() || undefined,
        coverImageUrl: values.coverImageUrl.trim() || undefined,
        tracklist: values.tracklist && values.tracklist.length > 0 ? values.tracklist : undefined,
        mediaCondition: values.mediaCondition || undefined,
        sleeveCondition: values.sleeveCondition || undefined,
        purchasePrice: parsedPrice !== undefined && Number.isFinite(parsedPrice) ? parsedPrice : undefined,
        estimatedValue: parsedEst !== undefined && Number.isFinite(parsedEst) ? parsedEst : undefined,
        priceSource:
          parsedEst !== undefined && Number.isFinite(parsedEst)
            ? values.priceSource ?? 'manual'
            : undefined,
        priceCurrency: values.priceCurrency || preferredCurrency,
        priceFetchedAt: values.priceFetchedAt,
        discogsReleaseId: values.discogsReleaseId,
        discogsLowestPrice: values.discogsLowestPrice,
        discogsNumForSale: values.discogsNumForSale,
        discogsHave: values.discogsHave,
        discogsWant: values.discogsWant,
        currency: normalizeCurrencyCode(values.currency, preferredCurrency),
        isTreasure: values.isTreasure,
        storeName: values.storeName.trim() || undefined,
        notes: values.notes.trim() || undefined,
        discogsUrl: canOpenDiscogs ? discogsUrl : undefined,
        source: values.source,
      };

      await onSubmit(draft);
    } finally {
      setSubmitting(false);
    }
  };

  const subformats = values.format === 'vinyl' ? VINYL_SUBFORMATS : CD_SUBFORMATS;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Cover preview if loaded */}
      {values.coverImageUrl && (
        <div className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-2.5">
          <img
            src={values.coverImageUrl}
            alt={`${values.artist} ${values.title}`}
            className="h-16 w-16 rounded-xl object-cover bg-zinc-800"
          />
          <div className="min-w-0 flex-1 text-xs text-zinc-400">
            <p className="font-semibold text-zinc-200 truncate">{values.artist || '—'}</p>
            <p className="truncate">{values.title || '—'}</p>
          </div>
        </div>
      )}

      {/* Format Switch */}
      <div>
        <label className="mb-1.5 block text-xs font-medium text-zinc-400">{t('form.format')}</label>
        <div className="grid grid-cols-2 gap-2">
          {(['vinyl', 'cd'] as const).map((fmt) => {
            const selected = values.format === fmt;
            return (
              <button
                key={fmt}
                type="button"
                onClick={() => updateField('format', fmt)}
                className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-semibold transition active:scale-[0.98] ${
                  selected
                    ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                <Disc3 className="h-4 w-4" />
                {fmt === 'vinyl' ? t('collection.vinyl') : t('collection.cd')}
              </button>
            );
          })}
        </div>
      </div>

      {/* Primary Required Fields */}
      <div className="space-y-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-300">{t('form.artist')}</label>
          <input
            type="text"
            value={values.artist}
            onChange={(e) => updateField('artist', e.target.value)}
            placeholder={t('form.artistPlaceholder')}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-300">{t('form.title')}</label>
          <input
            type="text"
            value={values.title}
            onChange={(e) => updateField('title', e.target.value)}
            placeholder={t('form.titlePlaceholder')}
            className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
          />
        </div>

        {/* High-Frequency Crate-Digging Fields (Always Visible) */}
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              {t('form.purchasePrice')}
            </label>
            <div className="flex gap-1.5">
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={values.purchasePrice}
                onChange={(e) => updateField('purchasePrice', e.target.value)}
                placeholder="4.99"
                className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />
              <select
                aria-label={t('settings.currencyLabel')}
                value={values.currency}
                onChange={(e) => updateField('currency', e.target.value as CurrencyCode)}
                className="w-[68px] shrink-0 rounded-xl border border-zinc-800 bg-zinc-900 px-1.5 py-2 text-xs font-semibold text-zinc-200 focus:border-amber-500 focus:outline-none"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              {t('form.storeName')}
            </label>
            <input
              type="text"
              value={values.storeName}
              onChange={(e) => updateField('storeName', e.target.value)}
              placeholder={t('form.storePlaceholder')}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Media Condition Pills (Always Visible) */}
        <div>
          <label className="mb-1.5 block text-xs font-medium text-zinc-300">
            {t('form.mediaCondition')}
          </label>
          <div className="flex flex-wrap gap-1.5">
            {GOLDMINE_CONDITIONS.map((grade) => {
              const active = values.mediaCondition === grade;
              return (
                <button
                  key={grade}
                  type="button"
                  onClick={() => updateField('mediaCondition', active ? '' : grade)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    active
                      ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700'
                  }`}
                >
                  {grade}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-400">{t('form.releaseYear')}</label>
            <input
              type="number"
              inputMode="numeric"
              min={1900}
              max={2100}
              value={values.releaseYear}
              onChange={(e) => updateField('releaseYear', e.target.value)}
              placeholder="1973"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-400">{t('form.catalogNumber')}</label>
            <input
              type="text"
              value={values.catalogNumber}
              onChange={(e) => updateField('catalogNumber', e.target.value)}
              placeholder={t('form.catalogPlaceholder')}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Automated Reference Price (Discogs API + Optional Manual Override) */}
        <div className="rounded-2xl border border-sky-500/25 bg-sky-500/5 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
              <DollarSign className="h-3.5 w-3.5 text-sky-400" />
              <span>{t('form.referencePriceTitle')}</span>
              {values.priceSource && (
                <span className="rounded-full bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-zinc-300 border border-zinc-800">
                  {values.priceSource === 'discogs_median'
                    ? t('form.priceSourceMedian')
                    : values.priceSource === 'discogs_suggested'
                      ? t('form.priceSourceSuggested')
                      : values.priceSource === 'discogs_lowest'
                        ? t('form.priceSourceLowest')
                        : t('form.priceSourceManual')}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {canOpenDiscogs && hasDiscogsToken && isOnlineNow && (
                <button
                  type="button"
                  disabled={fetchingPrice}
                  onClick={() => void handleFetchDiscogsPrice()}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[11px] font-semibold text-sky-300 transition hover:bg-sky-500/25 disabled:opacity-50"
                >
                  {fetchingPrice ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  {fetchingPrice ? t('form.priceFetching') : t('form.priceRefresh')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setManualOverrideOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:border-amber-500/50 hover:text-amber-300"
              >
                <Pencil className="h-3 w-3" />
                {t('form.priceManualOverride')}
              </button>
            </div>
          </div>

          {values.estimatedValue ? (
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-base font-bold text-sky-300 font-mono">
                {formatMoney(
                  Number.parseFloat(values.estimatedValue),
                  values.priceCurrency || preferredCurrency,
                )}{' '}
                <span className="text-[11px] font-normal text-zinc-400">
                  {values.priceCurrency || preferredCurrency}
                </span>
              </p>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                {values.discogsLowestPrice !== undefined && (
                  <span>
                    {t('form.priceLowestShort')}:{' '}
                    {formatMoney(
                      values.discogsLowestPrice,
                      values.priceCurrency || preferredCurrency,
                    )}
                  </span>
                )}
                {values.discogsNumForSale !== undefined && (
                  <span>
                    · {values.discogsNumForSale} {t('form.priceForSale')}
                  </span>
                )}
                {(values.discogsHave !== undefined || values.discogsWant !== undefined) && (
                  <span>
                    · {values.discogsHave ?? 0}/{values.discogsWant ?? 0} H/W
                  </span>
                )}
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-zinc-400">
              {hasDiscogsToken ? t('form.priceAutoEmpty') : t('form.priceNoTokenHint')}
            </p>
          )}

          {priceLookupMsg && (
            <p className="text-[11px] text-amber-300">{priceLookupMsg}</p>
          )}

          {manualOverrideOpen && (
            <div className="pt-1">
              <label className="mb-1 block text-[11px] text-zinc-400">
                {t('form.estimatedValue')} ({values.priceCurrency || preferredCurrency})
              </label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={values.estimatedValue}
                onChange={(e) => updateField('estimatedValue', e.target.value)}
                placeholder="35.00"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />
            </div>
          )}
        </div>
      </div>

      {/* Zero-Cost Discogs Price Lookup & Official Cover Art Lookup */}
      {canOpenDiscogs && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <a
            href={discogsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-sm font-semibold text-sky-300 transition hover:bg-sky-500/20 active:scale-[0.98]"
          >
            <ExternalLink className="h-4 w-4" />
            {t('form.searchDiscogs')}
          </a>
          {(values.artist.trim() || values.title.trim()) && (
            <button
              type="button"
              onClick={() => setShowCoverPicker(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-sm font-semibold text-amber-200 transition hover:bg-amber-500/20 active:scale-[0.98]"
            >
              <ImageDown className="h-4 w-4" />
              {t('form.findCover')}
            </button>
          )}
        </div>
      )}

      {/* Expandable Extra Details */}
      <button
        type="button"
        onClick={() => setShowMore((prev) => !prev)}
        className="flex w-full items-center justify-between rounded-xl border border-zinc-800/80 bg-zinc-900/50 px-3.5 py-2.5 text-xs font-medium text-zinc-300"
      >
        <span>{showMore ? t('form.showLess') : t('form.showMore')}</span>
        {showMore ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>

      {showMore && (
        <div className="space-y-3.5 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-3.5">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">{t('form.subFormat')}</label>
              <select
                value={values.subFormat}
                onChange={(e) => updateField('subFormat', e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
              >
                {subformats.map((sf) => (
                  <option key={sf} value={sf}>
                    {sf}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">{t('form.label')}</label>
              <input
                type="text"
                value={values.label}
                onChange={(e) => updateField('label', e.target.value)}
                placeholder={t('form.labelPlaceholder')}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">{t('form.barcode')}</label>
              <input
                type="text"
                inputMode="numeric"
                value={values.barcode}
                onChange={(e) => updateField('barcode', e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">{t('form.genre')}</label>
              <input
                type="text"
                value={values.genre}
                onChange={(e) => updateField('genre', e.target.value)}
                placeholder={t('form.genrePlaceholder')}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Sleeve Condition Pills */}
          <div>
            <label className="mb-1.5 block text-xs text-zinc-400">{t('form.sleeveCondition')}</label>
            <div className="flex flex-wrap gap-1.5">
              {GOLDMINE_CONDITIONS.map((grade) => {
                const active = values.sleeveCondition === grade;
                return (
                  <button
                    key={grade}
                    type="button"
                    onClick={() => updateField('sleeveCondition', active ? '' : grade)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                      active
                        ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400'
                    }`}
                  >
                    {grade}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Treasure Flag */}
          <button
            type="button"
            onClick={() => updateField('isTreasure', !values.isTreasure)}
            className={`flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
              values.isTreasure
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400'
            }`}
          >
            <Sparkles className="h-4 w-4" />
            {t('form.isTreasure')}
          </button>

          <div>
            <label className="mb-1 block text-xs text-zinc-400">{t('form.notes')}</label>
            <textarea
              rows={2}
              value={values.notes}
              onChange={(e) => updateField('notes', e.target.value)}
              placeholder={t('form.notesPlaceholder')}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>
      )}

      {error && (
        <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </p>
      )}

      {/* Submit & Secondary Buttons */}
      <div className="flex flex-col gap-2 pt-1">
        <button
          type="submit"
          disabled={submitting}
          className={`w-full rounded-xl py-3 text-sm font-bold transition active:scale-[0.98] disabled:opacity-60 ${
            isDuplicate
              ? 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
              : 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
          }`}
        >
          {submitLabel}
        </button>

        {secondaryActionLabel && onSecondaryAction && (
          <button
            type="button"
            onClick={onSecondaryAction}
            className="w-full rounded-xl border border-zinc-700 bg-zinc-900 py-2.5 text-sm font-medium text-zinc-300 transition hover:bg-zinc-800 active:scale-[0.98]"
          >
            {secondaryActionLabel}
          </button>
        )}
      </div>

      {showCoverPicker && (
        <CoverPickerModal
          initialArtist={values.artist}
          initialTitle={values.title}
          currentCoverUrl={values.coverImageUrl || undefined}
          isOnline={typeof navigator !== 'undefined' ? navigator.onLine : true}
          onSelect={(sel) => {
            setValues((prev) => {
              const next = {
                ...prev,
                coverImageUrl: sel.coverImageUrl,
                genre: prev.genre || sel.primaryGenre || '',
                tracklist: sel.tracklist && sel.tracklist.length > 0 ? sel.tracklist : prev.tracklist,
              };
              onChange?.(next);
              return next;
            });
          }}
          onRemove={() => {
            setValues((prev) => {
              const next = { ...prev, coverImageUrl: '' };
              onChange?.(next);
              return next;
            });
          }}
          onClose={() => setShowCoverPicker(false)}
        />
      )}
    </form>
  );
}
