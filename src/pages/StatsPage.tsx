import { useMemo, useState } from 'react';
import {
  BarChart3,
  Database,
  DollarSign,
  Download,
  ExternalLink,
  Globe2,
  Loader2,
  PieChart,
  Sparkles,
  Store,
  TrendingUp,
  WifiOff,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { useCurrency } from '../currency';
import type { CollectionItem, MediaFormat } from '../types/collection';
import { formatMoney } from '../services/currency';
import {
  computeCollectionAnalytics,
  downloadAnalyticsCsv,
  downloadAnalyticsNdjson,
  type RankedBucket,
} from '../services/analyticsEngine';
import {
  enrichCollectionWithMusicBrainz,
  type EnrichmentProgress,
} from '../services/globalEnrichment';
import {
  backfillDiscogsPrices,
  isDiscogsConfigured,
  type DiscogsBackfillProgress,
} from '../services/discogsPricing';
import { DonutChart, buildDonutSlices } from '../components/stats/DonutChart';
import { WorldChoroplethMap } from '../components/stats/WorldChoroplethMap';

type GenreView = 'combined' | 'local' | 'global';
type DonutDimension = 'format' | 'genres' | 'conditions' | 'stores';

interface StatsPageProps {
  items: CollectionItem[];
  isOnline: boolean;
  onDataEnriched: () => void;
  onToast: (message: string) => void;
}

function HorizontalBarList({
  rows,
  barColor = 'bg-amber-500',
  emptyText,
}: {
  rows: RankedBucket[];
  barColor?: string;
  emptyText: string;
}) {
  if (rows.length === 0) {
    return <p className="py-3 text-xs text-zinc-500">{emptyText}</p>;
  }
  const max = Math.max(...rows.map((r) => r.count), 1);

  return (
    <div className="space-y-2.5">
      {rows.map((row) => {
        const widthPct = Math.max(6, Math.round((row.count / max) * 100));
        return (
          <div key={row.label} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="truncate pr-2 font-medium text-zinc-200">{row.label}</span>
              <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                {row.count} <span className="text-zinc-500">({row.pct}%)</span>
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800/90">
              <div
                className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                style={{ width: `${widthPct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function StatsPage({ items, isOnline, onDataEnriched, onToast }: StatsPageProps) {
  const { lang, t } = useI18n();
  const { currency, fxRates } = useCurrency();
  const [formatFilter, setFormatFilter] = useState<'all' | MediaFormat>('all');
  const [genreView, setGenreView] = useState<GenreView>('combined');
  const [donutDim, setDonutDim] = useState<DonutDimension>('format');
  const [enriching, setEnriching] = useState(false);
  const [progress, setProgress] = useState<EnrichmentProgress | null>(null);
  const [valuing, setValuing] = useState(false);
  const [priceProgress, setPriceProgress] = useState<DiscogsBackfillProgress | null>(null);
  const [sellerSettingsHint, setSellerSettingsHint] = useState(false);

  const scopedItems = useMemo(() => {
    if (formatFilter === 'all') return items;
    return items.filter((i) => i.format === formatFilter);
  }, [items, formatFilter]);

  const analytics = useMemo(
    () => computeCollectionAnalytics(scopedItems, { displayCurrency: currency, fxRates }),
    [scopedItems, currency, fxRates],
  );

  const unenrichedCount = useMemo(
    () => items.filter((i) => !i.deletedAt && !i.enrichedAt).length,
    [items],
  );

  const unvaluedCount = useMemo(
    () => items.filter((i) => !i.deletedAt && i.estimatedValue === undefined).length,
    [items],
  );

  const hasDiscogsToken = isDiscogsConfigured();

  const genreRows =
    genreView === 'local'
      ? analytics.localGenres
      : genreView === 'global'
        ? analytics.globalGenres
        : analytics.combinedGenres;

  const donutSlices = useMemo(() => {
    const otherLabel = t('stats.otherSlice');
    if (donutDim === 'format') {
      const formatBuckets: RankedBucket[] = [
        {
          label: t('collection.vinyl'),
          count: analytics.vinylCount,
          pct: analytics.vinylRatioPct,
        },
        {
          label: t('collection.cd'),
          count: analytics.cdCount,
          pct: Math.round((100 - analytics.vinylRatioPct) * 10) / 10,
        },
      ];
      return buildDonutSlices(formatBuckets, {
        maxSlices: 2,
        otherLabel,
        palette: ['#f59e0b', '#38bdf8'],
      });
    }
    if (donutDim === 'genres') {
      return buildDonutSlices(analytics.combinedGenres, { maxSlices: 6, otherLabel });
    }
    if (donutDim === 'conditions') {
      return buildDonutSlices(analytics.conditions, { maxSlices: 6, otherLabel });
    }
    return buildDonutSlices(analytics.stores, { maxSlices: 6, otherLabel });
  }, [analytics, donutDim, t]);

  const handleEnrich = async (forceRefresh: boolean) => {
    if (!isOnline || enriching) return;
    setEnriching(true);
    setProgress(null);
    try {
      const result = await enrichCollectionWithMusicBrainz(items, {
        forceRefresh,
        onProgress: setProgress,
      });
      if (result.enrichedItems > 0) {
        onDataEnriched();
      }
      onToast(`${t('stats.enrichDone')} (${result.enrichedItems})`);
    } catch {
      onToast(t('stats.enrichOffline'));
    } finally {
      setEnriching(false);
    }
  };

  const handleBackfillPrices = async (forceRefresh: boolean) => {
    if (!isOnline || !hasDiscogsToken || valuing) return;
    setValuing(true);
    setPriceProgress(null);
    setSellerSettingsHint(false);
    try {
      const result = await backfillDiscogsPrices(items, {
        forceRefresh,
        targetCurrency: currency,
        onProgress: setPriceProgress,
      });
      if (result.valuedCount > 0) {
        onDataEnriched();
      }
      if (result.sellerSettingsNeeded) {
        setSellerSettingsHint(true);
      }
      onToast(`${t('stats.discogsValDone')} (${result.valuedCount})`);
    } catch {
      onToast(t('form.priceLookupError'));
    } finally {
      setValuing(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-14 text-center">
        <BarChart3 className="mx-auto mb-3 h-10 w-10 text-amber-400/70" />
        <h2 className="text-base font-bold text-zinc-100">{t('stats.title')}</h2>
        <p className="mt-1 text-xs text-zinc-400">{t('stats.noDataYet')}</p>
      </div>
    );
  }

  const maxDecade = Math.max(...analytics.decades.map((d) => d.count), 1);
  const maxArtist = Math.max(...analytics.topArtists.map((a) => a.count), 1);

  return (
    <div className="space-y-4 pb-6">
      {/* Header & Format Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-zinc-100">{t('stats.title')}</h2>
          <p className="text-xs text-zinc-400">{t('stats.subtitle')}</p>
        </div>

        <div className="flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-900 p-1">
          {(['all', 'vinyl', 'cd'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => setFormatFilter(fmt)}
              className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                formatFilter === fmt ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t(`collection.${fmt}`)}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl border border-zinc-800/90 bg-zinc-900/70 p-3.5">
          <p className="text-[11px] text-zinc-400">{t('stats.kpiTotal')}</p>
          <p className="mt-1 text-2xl font-bold text-zinc-100">{analytics.totalItems}</p>
          <p className="mt-1 text-[11px] text-zinc-400">
            <span className="text-amber-400 font-semibold">{analytics.vinylCount} {t('collection.vinyl')}</span>
            {' · '}
            <span className="text-sky-400 font-semibold">{analytics.cdCount} {t('collection.cd')}</span>
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-800/90 bg-zinc-900/70 p-3.5">
          <div className="flex items-center justify-between gap-1">
            <p className="text-[11px] text-zinc-400">{t('stats.kpiSpent')}</p>
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
              {currency}
            </span>
          </div>
          <p className="mt-1 text-2xl font-bold text-emerald-400">
            {formatMoney(analytics.totalSpent, currency)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-400">
            {analytics.avgPurchasePrice !== null
              ? `${t('stats.kpiAvgPrice')}: ${formatMoney(analytics.avgPurchasePrice, currency)} (n=${analytics.pricedCount})`
              : `${t('stats.basedOn')} 0 ${t('stats.items')}`}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-800/90 bg-zinc-900/70 p-3.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] text-zinc-400">{t('stats.kpiEstValue')}</p>
            <TrendingUp className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <p className="mt-1 text-2xl font-bold text-sky-400">
            {formatMoney(analytics.totalEstimatedValue, currency)}
          </p>
          <p className="mt-1 text-[11px] text-zinc-400">
            {analytics.estimatedGain !== null ? (
              <span className={analytics.estimatedGain >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                {t('stats.kpiGain')}: {formatMoney(analytics.estimatedGain, currency, { signed: true })}{' '}
                (n={analytics.gainPairCount})
              </span>
            ) : (
              `${t('stats.basedOn')} ${analytics.valuedCount} ${t('stats.items')}`
            )}
          </p>
        </div>

        <div className="rounded-2xl border border-zinc-800/90 bg-zinc-900/70 p-3.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] text-zinc-400">{t('stats.kpiEnriched')}</p>
            <Globe2 className="h-3.5 w-3.5 text-violet-400" />
          </div>
          <p className="mt-1 text-2xl font-bold text-violet-300">{analytics.enrichmentCoveragePct}%</p>
          <p className="mt-1 text-[11px] text-zinc-400">
            {analytics.enrichedCount}/{analytics.totalItems} {t('stats.items')} · {analytics.treasureCount}{' '}
            <Sparkles className="inline h-3 w-3 text-amber-400" />
          </p>
        </div>
      </div>

      {/* Interactive Distribution Donut Chart */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-zinc-100">
            <PieChart className="h-4 w-4 text-amber-400" />
            <h3>{t('stats.donutTitle')}</h3>
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-full bg-zinc-950 p-0.5 text-[11px]">
            {(
              [
                { id: 'format', label: t('stats.donutFormat') },
                { id: 'genres', label: t('stats.donutGenres') },
                { id: 'conditions', label: t('stats.donutConditions') },
                { id: 'stores', label: t('stats.donutStores') },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDonutDim(tab.id)}
                className={`rounded-full px-2.5 py-1 font-semibold transition ${
                  donutDim === tab.id ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <DonutChart
          key={`${donutDim}-${formatFilter}`}
          slices={donutSlices}
          centerTotalLabel={t('stats.items')}
          emptyText={t('stats.donutEmpty')}
          ariaLabel={t('stats.donutTitle')}
        />
      </section>

      {/* Discogs Automated Valuation Card */}
      <section className="rounded-3xl border border-sky-500/30 bg-sky-500/10 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-sky-200">
          <DollarSign className="h-4 w-4 text-sky-400" />
          <span>{t('stats.discogsValTitle')}</span>
        </div>
        <p className="text-xs text-sky-200/80">{t('stats.discogsValDesc')}</p>

        {!isOnline ? (
          <div className="flex items-center gap-2 rounded-xl bg-zinc-950/60 px-3 py-2 text-xs text-amber-200">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>{t('stats.discogsValOffline')}</span>
          </div>
        ) : !hasDiscogsToken ? (
          <p className="rounded-xl bg-zinc-950/60 px-3 py-2 text-xs text-zinc-300">
            {t('form.priceNoTokenHint')}
          </p>
        ) : valuing && priceProgress ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-sky-200">
              <span className="inline-flex items-center gap-1.5 truncate">
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                {priceProgress.currentLabel || t('form.priceFetching')}
              </span>
              <span className="font-mono text-[11px]">
                {priceProgress.completed}/{priceProgress.total}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-950/80">
              <div
                className="h-full rounded-full bg-sky-400 transition-all"
                style={{
                  width: `${Math.round((priceProgress.completed / Math.max(priceProgress.total, 1)) * 100)}%`,
                }}
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {unvaluedCount > 0 ? (
              <button
                type="button"
                onClick={() => void handleBackfillPrices(false)}
                className="flex-1 rounded-xl bg-sky-500 px-3.5 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-sky-400 active:scale-[0.98]"
              >
                {t('stats.discogsValButton')} ({unvaluedCount})
              </button>
            ) : (
              <p className="flex-1 self-center text-xs font-medium text-emerald-300">
                {t('stats.discogsValUpToDate')}
              </p>
            )}
            <button
              type="button"
              onClick={() => void handleBackfillPrices(true)}
              className="rounded-xl border border-sky-400/40 bg-zinc-950/50 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-zinc-900"
            >
              {t('stats.discogsValRefreshAll')} ({currency})
            </button>
          </div>
        )}

        {sellerSettingsHint && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200 space-y-1">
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
        )}
      </section>

      {/* Global Enrichment Card (MusicBrainz Open Data) */}
      <section className="rounded-3xl border border-violet-500/30 bg-violet-500/10 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-violet-200">
          <Globe2 className="h-4 w-4 text-violet-400" />
          <span>{t('stats.enrichCardTitle')}</span>
        </div>
        <p className="text-xs text-violet-200/80">{t('stats.enrichCardDesc')}</p>

        {!isOnline ? (
          <div className="flex items-center gap-2 rounded-xl bg-zinc-950/60 px-3 py-2 text-xs text-amber-200">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>{t('stats.enrichOffline')}</span>
          </div>
        ) : enriching && progress ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-violet-200">
              <span className="inline-flex items-center gap-1.5 truncate">
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                {progress.currentArtist || t('stats.enrichingProgress')}
              </span>
              <span className="font-mono text-[11px]">
                {progress.completedArtists}/{progress.totalArtists}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-950/80">
              <div
                className="h-full rounded-full bg-violet-400 transition-all"
                style={{
                  width: `${Math.round((progress.completedArtists / Math.max(progress.totalArtists, 1)) * 100)}%`,
                }}
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {unenrichedCount > 0 ? (
              <button
                type="button"
                onClick={() => handleEnrich(false)}
                className="flex-1 rounded-xl bg-violet-500 px-3.5 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-violet-400 active:scale-[0.98]"
              >
                {t('stats.enrichButton')} ({unenrichedCount})
              </button>
            ) : (
              <p className="flex-1 self-center text-xs font-medium text-emerald-300">
                {t('stats.enrichUpToDate')}
              </p>
            )}
            <button
              type="button"
              onClick={() => handleEnrich(true)}
              className="rounded-xl border border-violet-400/40 bg-zinc-950/50 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-zinc-900"
            >
              {t('stats.enrichReRun')}
            </button>
          </div>
        )}
      </section>

      {/* Top Genres (Local vs Global vs Combined) */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-zinc-100">{t('stats.genresTitle')}</h3>
          <div className="flex items-center gap-1 rounded-full bg-zinc-950 p-0.5 text-[11px]">
            {(['combined', 'local', 'global'] as const).map((view) => (
              <button
                key={view}
                type="button"
                onClick={() => setGenreView(view)}
                className={`rounded-full px-2.5 py-1 font-semibold transition ${
                  genreView === view ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400'
                }`}
              >
                {view === 'combined'
                  ? t('stats.genresCombined')
                  : view === 'local'
                    ? t('stats.genresLocal')
                    : t('stats.genresGlobal')}
              </button>
            ))}
          </div>
        </div>

        <HorizontalBarList
          rows={genreRows}
          barColor={genreView === 'global' ? 'bg-violet-400' : 'bg-amber-500'}
          emptyText={genreView === 'global' ? t('stats.noGlobalYet') : t('stats.noDataYet')}
        />
      </section>

      {/* Top Artists (Stacked Vinyl / CD + Country Badge) */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
        <h3 className="text-sm font-bold text-zinc-100">{t('stats.topArtists')}</h3>
        <div className="space-y-2.5">
          {analytics.topArtists.map((artist) => {
            const vinylW = Math.round((artist.vinylCount / maxArtist) * 100);
            const cdW = Math.round((artist.cdCount / maxArtist) * 100);
            return (
              <div key={artist.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5 min-w-0 pr-2">
                    <span className="truncate font-medium text-zinc-200">{artist.label}</span>
                    {artist.country && (
                      <span className="shrink-0 rounded bg-violet-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-300">
                        {artist.country}
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                    {artist.count} ({artist.vinylCount}V / {artist.cdCount}CD)
                  </span>
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-zinc-800/90">
                  {artist.vinylCount > 0 && (
                    <div className="h-full bg-amber-500" style={{ width: `${Math.max(4, vinylW)}%` }} />
                  )}
                  {artist.cdCount > 0 && (
                    <div className="h-full bg-sky-400" style={{ width: `${Math.max(4, cdW)}%` }} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Collection by Decade Histogram */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
        <h3 className="text-sm font-bold text-zinc-100">{t('stats.decadesTitle')}</h3>
        <div className="flex h-36 items-end gap-2 pt-4">
          {analytics.decades.map((dec) => {
            const heightPct = Math.max(10, Math.round((dec.count / maxDecade) * 100));
            return (
              <div key={dec.label} className="flex flex-1 flex-col items-center gap-1.5 h-full justify-end">
                <span className="font-mono text-[10px] text-zinc-400">{dec.count}</span>
                <div className="w-full max-w-[36px] flex-1 flex items-end">
                  <div
                    className={`w-full rounded-t-lg transition-all ${
                      dec.label === 'Unknown' ? 'bg-zinc-700' : 'bg-amber-500/85'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
                <span className="text-[10px] font-medium text-zinc-400 truncate max-w-full">
                  {dec.label === 'Unknown' ? '?' : dec.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Global Artist Countries + Offline World Choropleth Map */}
      <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-zinc-100">
            <Globe2 className="h-4 w-4 text-violet-400" />
            <h3>{t('stats.countriesTitle')}</h3>
          </div>
          {analytics.allCountries.length > 0 && (
            <span className="rounded-full bg-violet-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-violet-300">
              {analytics.allCountries.length} {t('stats.countriesUnit')}
            </span>
          )}
        </div>

        <WorldChoroplethMap
          countries={analytics.allCountries}
          lang={lang}
          ariaLabel={t('stats.worldMapTitle')}
          emptyText={t('stats.noGlobalYet')}
          tapHintText={t('stats.mapTapHint')}
          recordsWord={t('stats.items')}
          countriesWord={t('stats.countriesUnit')}
          canEnrich={isOnline && unenrichedCount > 0 && !enriching}
          enrichButtonLabel={`${t('stats.enrichButton')} (${unenrichedCount})`}
          onEnrichClick={() => void handleEnrich(false)}
        />

        {analytics.countries.length > 0 && (
          <div className="pt-1">
            <HorizontalBarList
              rows={analytics.countries}
              barColor="bg-violet-400"
              emptyText={t('stats.noGlobalYet')}
            />
          </div>
        )}
      </section>

      {/* Condition & Stores Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
          <h3 className="text-sm font-bold text-zinc-100">{t('stats.conditionsTitle')}</h3>
          <HorizontalBarList
            rows={analytics.conditions}
            barColor="bg-emerald-400"
            emptyText="—"
          />
        </section>

        <section className="rounded-3xl border border-zinc-800/90 bg-zinc-900/60 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-zinc-100">
            <Store className="h-4 w-4 text-sky-400" />
            <h3>{t('stats.storesTitle')}</h3>
          </div>
          <HorizontalBarList
            rows={analytics.stores}
            barColor="bg-sky-400"
            emptyText="—"
          />
        </section>
      </div>

      {/* Data Analytics Export Card */}
      <section className="rounded-3xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-emerald-200">
          <Database className="h-4 w-4 text-emerald-400" />
          <span>{t('stats.exportTitle')}</span>
        </div>
        <p className="text-xs text-emerald-200/80">{t('stats.exportDesc')}</p>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => downloadAnalyticsCsv(scopedItems)}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-emerald-400 active:scale-[0.98]"
          >
            <Download className="h-4 w-4" />
            {t('stats.exportCsv')}
          </button>
          <button
            type="button"
            onClick={() => downloadAnalyticsNdjson(scopedItems)}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/40 bg-zinc-950/60 py-2.5 text-xs font-bold text-emerald-200 transition hover:bg-zinc-900 active:scale-[0.98]"
          >
            <Download className="h-4 w-4" />
            {t('stats.exportNdjson')}
          </button>
        </div>
      </section>
    </div>
  );
}
