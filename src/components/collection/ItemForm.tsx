import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Disc3, ExternalLink, ImageDown, Sparkles } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  CD_SUBFORMATS,
  GOLDMINE_CONDITIONS,
  VINYL_SUBFORMATS,
  type CollectionItemDraft,
  type ItemSource,
  type MediaCondition,
  type MediaFormat,
  type TrackItem,
} from '../../types/collection';
import { buildDiscogsSearchUrl } from '../../services/discogsLink';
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
  estimatedValue: string;
  storeName: string;
  isTreasure: boolean;
  notes: string;
  source: ItemSource;
}

export function createEmptyFormValues(partial?: Partial<ItemFormValues>): ItemFormValues {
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
    estimatedValue: '',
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
  const [values, setValues] = useState<ItemFormValues>(initialValues);
  const [showMore, setShowMore] = useState(expandDetailsByDefault);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showCoverPicker, setShowCoverPicker] = useState(false);

  useEffect(() => {
    setValues(initialValues);
  }, [initialValues]);

  const updateField = <K extends keyof ItemFormValues>(key: K, val: ItemFormValues[K]) => {
    setValues((prev) => {
      const next = { ...prev, [key]: val };
      if (key === 'format') {
        next.subFormat = val === 'vinyl' ? VINYL_SUBFORMATS[0] : CD_SUBFORMATS[0];
      }
      onChange?.(next);
      return next;
    });
    if (error) setError(null);
  };

  const canOpenDiscogs = Boolean(
    values.artist.trim() || values.title.trim() || values.barcode.trim() || values.catalogNumber.trim(),
  );

  const discogsUrl = buildDiscogsSearchUrl({
    artist: values.artist,
    title: values.title,
    catalogNumber: values.catalogNumber,
    barcode: values.barcode,
  });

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
        currency: 'USD',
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
              {t('form.purchasePrice')} ($)
            </label>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={values.purchasePrice}
              onChange={(e) => updateField('purchasePrice', e.target.value)}
              placeholder="4.99"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
            />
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

          {/* Estimated Reference Value */}
          <div>
            <label className="mb-1 block text-xs text-zinc-400">{t('form.estimatedValue')} ($)</label>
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
