import { useMemo, useState } from 'react';
import {
  Disc3,
  DollarSign,
  ExternalLink,
  ImageDown,
  LayoutGrid,
  List,
  Loader2,
  PlusCircle,
  ScanBarcode,
  Search,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { useCurrency } from '../currency';
import type { AppTab, CollectionItem, CollectionItemDraft, MediaFormat } from '../types/collection';
import { computeStats } from '../db/repository';
import { normalizeText } from '../services/normalize';
import { formatMoney } from '../services/currency';
import { backfillMissingCovers, type CoverBackfillProgress } from '../services/coverArt';
import {
  backfillDiscogsPrices,
  isDiscogsConfigured,
  type DiscogsBackfillProgress,
} from '../services/discogsPricing';
import { ItemDetailModal } from '../components/collection/ItemDetailModal';

type SortMode = 'newest' | 'artist' | 'title' | 'year';
type ViewMode = 'grid' | 'list';

const VIEW_MODE_STORAGE = 'hmc_collection_view_mode';

function readStoredViewMode(): ViewMode {
  try {
    return localStorage.getItem(VIEW_MODE_STORAGE) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

function formatCompactPrice(price: number, currency?: string): string {
  return formatMoney(price, currency || 'USD', { compact: true });
}

interface CollectionPageProps {
  items: CollectionItem[];
  isOnline: boolean;
  onNavigate: (tab: AppTab) => void;
  onUpdateItem: (id: string, draft: CollectionItemDraft) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
  onCoversUpdated: () => void;
  onToast: (message: string) => void;
}

export function CollectionPage({
  items,
  isOnline,
  onNavigate,
  onUpdateItem,
  onDeleteItem,
  onCoversUpdated,
  onToast,
}: CollectionPageProps) {
  const { t } = useI18n();
  const { currency, fxRates } = useCurrency();
  const [query, setQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState<'all' | MediaFormat>('all');
  const [treasuresOnly, setTreasuresOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [viewMode, setViewMode] = useState<ViewMode>(readStoredViewMode);
  const [selectedItem, setSelectedItem] = useState<CollectionItem | null>(null);

  const changeViewMode = (next: ViewMode) => {
    setViewMode(next);
    try {
      localStorage.setItem(VIEW_MODE_STORAGE, next);
    } catch {
      // ignore storage errors
    }
  };
  const [backfilling, setBackfilling] = useState(false);
  const [backfillProgress, setBackfillProgress] = useState<CoverBackfillProgress | null>(null);
  const [valuing, setValuing] = useState(false);
  const [priceProgress, setPriceProgress] = useState<DiscogsBackfillProgress | null>(null);
  const [showSellerHint, setShowSellerHint] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const stats = useMemo(
    () => computeStats(items, { displayCurrency: currency, fxRates }),
    [items, currency, fxRates],
  );
  const formatScopedItems = useMemo(
    () => (formatFilter === 'all' ? items : items.filter((i) => i.format === formatFilter)),
    [items, formatFilter],
  );
  const scopedStats = useMemo(
    () => computeStats(formatScopedItems, { displayCurrency: currency, fxRates }),
    [formatScopedItems, currency, fxRates],
  );
  const activeFormatSuffix =
    formatFilter === 'vinyl'
      ? ` · ${t('collection.statsVinyl')}`
      : formatFilter === 'cd'
        ? ` · ${t('collection.statsCd')}`
        : '';
  const missingCoverCount = useMemo(
    () => items.filter((i) => !i.deletedAt && !i.coverImageUrl).length,
    [items],
  );
  const missingPriceCount = useMemo(
    () => items.filter((i) => !i.deletedAt && i.estimatedValue === undefined).length,
    [items],
  );
  const hasDiscogsToken = isDiscogsConfigured();

  const handleBackfillCovers = async () => {
    if (!isOnline || backfilling) return;
    setBackfilling(true);
    setBackfillProgress(null);
    try {
      const found = await backfillMissingCovers(items, setBackfillProgress);
      if (found > 0) {
        onCoversUpdated();
      }
      onToast(`${t('collection.coversUpdated')}: ${found}`);
    } finally {
      setBackfilling(false);
    }
  };

  const handleBackfillPrices = async () => {
    if (!isOnline || !hasDiscogsToken || valuing) return;
    setValuing(true);
    setPriceProgress(null);
    setShowSellerHint(false);
    try {
      const result = await backfillDiscogsPrices(items, {
        forceRefresh: false,
        targetCurrency: currency,
        onProgress: setPriceProgress,
      });
      if (result.valuedCount > 0) {
        onCoversUpdated();
      }
      if (result.sellerSettingsNeeded) {
        setShowSellerHint(true);
      }
      onToast(`${t('stats.discogsValDone')}: ${result.valuedCount}`);
    } catch {
      onToast(t('form.priceLookupError'));
    } finally {
      setValuing(false);
    }
  };

  const filtered = useMemo(() => {
    const qNorm = normalizeText(query);
    const qRaw = query.trim().toLowerCase();

    const list = items.filter((item) => {
      if (formatFilter !== 'all' && item.format !== formatFilter) return false;
      if (treasuresOnly && !item.isTreasure) return false;
      if (!qRaw) return true;

      return (
        item.normalizedArtist.includes(qNorm) ||
        item.normalizedTitle.includes(qNorm) ||
        item.artist.toLowerCase().includes(qRaw) ||
        item.title.toLowerCase().includes(qRaw) ||
        (item.barcode && item.barcode.includes(qRaw.replace(/\D/g, '') || qRaw)) ||
        (item.catalogNumber && item.catalogNumber.toLowerCase().includes(qRaw)) ||
        (item.label && item.label.toLowerCase().includes(qRaw)) ||
        (item.notes && item.notes.toLowerCase().includes(qRaw))
      );
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'artist') return a.normalizedArtist.localeCompare(b.normalizedArtist);
      if (sortMode === 'title') return a.normalizedTitle.localeCompare(b.normalizedTitle);
      if (sortMode === 'year') return (b.releaseYear ?? 0) - (a.releaseYear ?? 0);
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [items, query, formatFilter, treasuresOnly, sortMode]);

  return (
    <div className="space-y-4">
      {/* Interactive Stats Strip: Clickable Format Counts + Filtered Financial Totals */}
      <div className="space-y-2">
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setFormatFilter('all')}
            aria-pressed={formatFilter === 'all'}
            className={`rounded-2xl border p-2.5 text-center transition active:scale-[0.98] ${
              formatFilter === 'all'
                ? 'border-zinc-500 bg-zinc-800/80 ring-1 ring-zinc-500/40'
                : 'border-zinc-800/90 bg-zinc-900/70 hover:border-zinc-700'
            }`}
          >
            <p className="text-lg font-bold text-zinc-100">{stats.total}</p>
            <p className="text-[11px] text-zinc-400">{t('collection.statsTotal')}</p>
          </button>
          <button
            type="button"
            onClick={() => setFormatFilter((f) => (f === 'vinyl' ? 'all' : 'vinyl'))}
            aria-pressed={formatFilter === 'vinyl'}
            className={`rounded-2xl border p-2.5 text-center transition active:scale-[0.98] ${
              formatFilter === 'vinyl'
                ? 'border-amber-500 bg-amber-500/15 ring-1 ring-amber-500/35'
                : 'border-zinc-800/90 bg-zinc-900/70 hover:border-amber-500/40'
            }`}
          >
            <p className="text-lg font-bold text-amber-400">{stats.vinyls}</p>
            <p className="text-[11px] text-zinc-400">{t('collection.statsVinyl')}</p>
          </button>
          <button
            type="button"
            onClick={() => setFormatFilter((f) => (f === 'cd' ? 'all' : 'cd'))}
            aria-pressed={formatFilter === 'cd'}
            className={`rounded-2xl border p-2.5 text-center transition active:scale-[0.98] ${
              formatFilter === 'cd'
                ? 'border-sky-500 bg-sky-500/15 ring-1 ring-sky-500/35'
                : 'border-zinc-800/90 bg-zinc-900/70 hover:border-sky-500/40'
            }`}
          >
            <p className="text-lg font-bold text-sky-400">{stats.cds}</p>
            <p className="text-[11px] text-zinc-400">{t('collection.statsCd')}</p>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div
            data-testid="collection-kpi-spent"
            className="rounded-2xl border border-zinc-800/90 bg-zinc-900/70 px-3 py-2.5 text-center"
          >
            <p className="text-lg font-bold text-emerald-400 font-mono">
              {formatMoney(scopedStats.totalSpent, currency, { wholeOnly: true })}
            </p>
            <p className="text-[11px] text-zinc-400">
              {t('collection.statsSpent')}
              {activeFormatSuffix}
            </p>
          </div>
          <div
            data-testid="collection-kpi-ref-value"
            className="rounded-2xl border border-sky-500/25 bg-sky-500/5 px-3 py-2.5 text-center"
          >
            <p className="text-lg font-bold text-sky-400 font-mono">
              {formatMoney(scopedStats.totalEstimatedValue, currency, { wholeOnly: true })}
            </p>
            <p className="text-[11px] text-zinc-400">
              {t('collection.statsEstValue')}
              {activeFormatSuffix}
            </p>
          </div>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('collection.searchPlaceholder')}
          className="w-full rounded-2xl border border-zinc-800 bg-zinc-900 py-3 pl-10 pr-9 text-sm text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-zinc-400 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Filter & Sort Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {(['all', 'vinyl', 'cd'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => setFormatFilter(fmt)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                formatFilter === fmt
                  ? 'bg-amber-500 text-zinc-950'
                  : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
              }`}
            >
              {t(`collection.${fmt}`)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setTreasuresOnly((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              treasuresOnly
                ? 'bg-amber-400/25 text-amber-200 border border-amber-400/50'
                : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            {t('collection.treasuresOnly')}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 focus:border-amber-500 focus:outline-none"
          >
            <option value="newest">{t('collection.sortNewest')}</option>
            <option value="artist">{t('collection.sortArtist')}</option>
            <option value="title">{t('collection.sortTitle')}</option>
            <option value="year">{t('collection.sortYear')}</option>
          </select>

          <div
            role="group"
            aria-label={t('collection.viewMode')}
            className="flex items-center rounded-xl border border-zinc-800 bg-zinc-900 p-0.5"
          >
            <button
              type="button"
              onClick={() => changeViewMode('grid')}
              aria-label={t('collection.viewGrid')}
              aria-pressed={viewMode === 'grid'}
              className={`rounded-lg p-1.5 transition ${
                viewMode === 'grid'
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => changeViewMode('list')}
              aria-label={t('collection.viewList')}
              aria-pressed={viewMode === 'list'}
              className={`rounded-lg p-1.5 transition ${
                viewMode === 'list'
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 1-Tap Cover Art & Discogs Reference Price Backfills */}
      {isOnline && (missingCoverCount > 0 || (hasDiscogsToken && missingPriceCount > 0)) && (
        <div className="space-y-2">
          {missingCoverCount > 0 && (
            <button
              type="button"
              disabled={backfilling}
              onClick={handleBackfillCovers}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20 active:scale-[0.99] disabled:opacity-70"
            >
              {backfilling ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    {t('collection.fetchingCovers')}{' '}
                    {backfillProgress ? `(${backfillProgress.completed}/${backfillProgress.total})` : ''}
                  </span>
                </>
              ) : (
                <>
                  <ImageDown className="h-4 w-4 text-amber-400" />
                  <span>
                    {t('collection.fetchMissingCovers')} ({missingCoverCount})
                  </span>
                </>
              )}
            </button>
          )}

          {hasDiscogsToken && missingPriceCount > 0 && (
            <button
              type="button"
              disabled={valuing}
              onClick={() => void handleBackfillPrices()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-sky-500/35 bg-sky-500/10 px-4 py-2.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/20 active:scale-[0.99] disabled:opacity-70"
            >
              {valuing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  <span className="truncate">
                    {t('collection.fetchingPrices')}{' '}
                    {priceProgress
                      ? `(${priceProgress.completed}/${priceProgress.total})`
                      : ''}
                  </span>
                </>
              ) : (
                <>
                  <DollarSign className="h-4 w-4 text-sky-400 shrink-0" />
                  <span>
                    {t('collection.fetchMissingPrices')} ({missingPriceCount}) · {currency}
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      )}

      {showSellerHint && (
        <div className="flex items-start justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[11px] text-amber-200">
          <div className="space-y-1">
            <p>{t('form.priceSellerSettingsHint')}</p>
            <a
              href="https://www.discogs.com/settings/seller"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-amber-300 underline"
            >
              {t('settings.discogsSellerLink')}
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <button
            type="button"
            onClick={() => setShowSellerHint(false)}
            aria-label={t('detail.close')}
            className="rounded-full p-1 text-amber-300 hover:bg-amber-500/20"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Empty State */}
      {items.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-12 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
            <Disc3 className="h-8 w-8" />
          </div>
          <h2 className="text-base font-bold text-zinc-100">{t('collection.emptyTitle')}</h2>
          <p className="mx-auto mt-1 max-w-xs text-xs text-zinc-400">{t('collection.emptySubtitle')}</p>
          <div className="mt-5 flex flex-col sm:flex-row items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('scan')}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-zinc-950 transition hover:bg-amber-400"
            >
              <ScanBarcode className="h-4 w-4" />
              {t('collection.scanFirst')}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('add')}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              <PlusCircle className="h-4 w-4" />
              {t('collection.addManual')}
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <p className="py-10 text-center text-sm text-zinc-500">{t('collection.noResults')}</p>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedItem(item)}
              className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-900/75 text-left transition hover:border-zinc-700 active:scale-[0.985]"
            >
              <div className="relative aspect-square w-full overflow-hidden bg-zinc-800/80">
                {item.coverImageUrl && !brokenImages[item.id] ? (
                  <img
                    src={item.coverImageUrl}
                    alt={item.title}
                    loading="lazy"
                    onError={() => setBrokenImages((prev) => ({ ...prev, [item.id]: true }))}
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                  />
                ) : (
                  <div
                    className={`flex h-full w-full items-center justify-center ${
                      item.format === 'vinyl'
                        ? 'bg-amber-500/10 text-amber-400/80'
                        : 'bg-sky-500/10 text-sky-400/80'
                    }`}
                  >
                    <Disc3 className="h-14 w-14" />
                  </div>
                )}

                <span
                  className={`cover-badge-overlay absolute left-2 top-2 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide backdrop-blur-sm ${
                    item.format === 'vinyl'
                      ? 'bg-zinc-950/75 text-amber-300 ring-1 ring-amber-400/35'
                      : 'bg-zinc-950/75 text-sky-300 ring-1 ring-sky-400/35'
                  }`}
                >
                  {item.format === 'vinyl' ? t('collection.vinyl') : t('collection.cd')}
                </span>

                {item.isTreasure && (
                  <span
                    aria-label={t('collection.treasureBadge')}
                    className="cover-badge-overlay absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-zinc-950/75 text-amber-400 ring-1 ring-amber-400/40 backdrop-blur-sm"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                )}
              </div>

              <div className="flex flex-1 flex-col justify-between gap-1 p-2.5">
                <div className="min-w-0">
                  <p className="line-clamp-2 text-xs font-bold leading-snug text-zinc-100">
                    {item.title}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-zinc-400">{item.artist}</p>
                </div>

                {(item.releaseYear ||
                  item.mediaCondition ||
                  item.purchasePrice !== undefined ||
                  item.estimatedValue !== undefined) && (
                  <div className="mt-1 space-y-1 text-[10px]">
                    {(item.releaseYear || item.mediaCondition) && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.releaseYear && <span className="text-zinc-400">{item.releaseYear}</span>}
                        {item.mediaCondition && (
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-semibold text-zinc-300">
                            {item.mediaCondition}
                          </span>
                        )}
                      </div>
                    )}
                    {(item.purchasePrice !== undefined || item.estimatedValue !== undefined) && (
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        {item.purchasePrice !== undefined && (
                          <span
                            title={t('detail.paid')}
                            className="font-mono font-semibold text-emerald-400"
                          >
                            {formatCompactPrice(item.purchasePrice, item.currency)}
                          </span>
                        )}
                        {item.estimatedValue !== undefined && (
                          <span
                            title={t('collection.statsEstValue')}
                            aria-label={`${t('collection.statsEstValue')}: ${formatCompactPrice(
                              item.estimatedValue,
                              item.priceCurrency || item.currency,
                            )}`}
                            className="ml-auto inline-flex items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono font-semibold text-sky-300 ring-1 ring-sky-500/25"
                          >
                            <TrendingUp className="h-2.5 w-2.5 shrink-0 text-sky-400" />
                            {formatCompactPrice(
                              item.estimatedValue,
                              item.priceCurrency || item.currency,
                            )}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedItem(item)}
              className="flex w-full items-center gap-3 rounded-2xl border border-zinc-800/90 bg-zinc-900/75 p-3 text-left transition hover:border-zinc-700 active:scale-[0.99]"
            >
              {item.coverImageUrl && !brokenImages[item.id] ? (
                <img
                  src={item.coverImageUrl}
                  alt={item.title}
                  loading="lazy"
                  onError={() => setBrokenImages((prev) => ({ ...prev, [item.id]: true }))}
                  className="h-16 w-16 shrink-0 rounded-xl bg-zinc-800 object-cover"
                />
              ) : (
                <div
                  className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-xl ${
                    item.format === 'vinyl'
                      ? 'bg-amber-500/15 text-amber-400'
                      : 'bg-sky-500/15 text-sky-400'
                  }`}
                >
                  <Disc3 className="h-8 w-8" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-sm font-bold text-zinc-100">{item.title}</p>
                  {item.isTreasure && <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                </div>
                <p className="truncate text-xs text-zinc-400">{item.artist}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-semibold uppercase ${
                      item.format === 'vinyl'
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-sky-500/15 text-sky-300'
                    }`}
                  >
                    {item.format === 'vinyl' ? t('collection.vinyl') : t('collection.cd')}
                  </span>
                  {item.releaseYear && <span className="text-zinc-400">{item.releaseYear}</span>}
                  {item.mediaCondition && (
                    <span className="rounded-md bg-zinc-800 px-1.5 py-0.5 text-zinc-300">
                      {item.mediaCondition}
                    </span>
                  )}
                  {item.purchasePrice !== undefined && (
                    <span
                      title={t('detail.paid')}
                      className="font-mono font-semibold text-emerald-400"
                    >
                      {formatCompactPrice(item.purchasePrice, item.currency)}
                    </span>
                  )}
                  {item.estimatedValue !== undefined && (
                    <span
                      title={t('collection.statsEstValue')}
                      aria-label={`${t('collection.statsEstValue')}: ${formatCompactPrice(
                        item.estimatedValue,
                        item.priceCurrency || item.currency,
                      )}`}
                      className="inline-flex items-center gap-0.5 rounded-md bg-sky-500/15 px-1.5 py-0.5 font-mono font-semibold text-sky-300 ring-1 ring-sky-500/25"
                    >
                      <TrendingUp className="h-3 w-3 shrink-0 text-sky-400" />
                      {formatCompactPrice(
                        item.estimatedValue,
                        item.priceCurrency || item.currency,
                      )}
                    </span>
                  )}
                  {item.catalogNumber && (
                    <span className="font-mono text-zinc-500 truncate max-w-[110px]">
                      {item.catalogNumber}
                    </span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {selectedItem && (
        <ItemDetailModal
          item={selectedItem}
          isOnline={isOnline}
          onClose={() => setSelectedItem(null)}
          onUpdate={onUpdateItem}
          onDelete={onDeleteItem}
          onTracklistCached={onCoversUpdated}
        />
      )}
    </div>
  );
}
