import { useMemo, useState } from 'react';
import { geoNaturalEarth1, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import worldTopology from 'world-atlas/countries-110m.json';
import type { RankedBucket } from '../../services/analyticsEngine';
import {
  ISO_NUMERIC_TO_ALPHA2,
  formatCountryName,
  getChoroplethLevel,
} from '../../services/worldCountries';

interface ProjectedCountryFeature {
  id: string;
  iso2: string;
  fallbackName: string;
  path: string;
}

interface GeoFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id?: string | number;
    properties?: { name?: string };
    geometry: unknown;
  }>;
}

const MAP_WIDTH = 800;
const MAP_HEIGHT = 400;

let cachedCountries: ProjectedCountryFeature[] | null = null;

function getProjectedCountries(): ProjectedCountryFeature[] {
  if (cachedCountries) return cachedCountries;

  const fc = feature<GeoFeatureCollection>(worldTopology, worldTopology.objects.countries);
  // Exclude Antarctica (010) so populated regions fill the mobile viewport cleanly
  const populated = {
    ...fc,
    features: fc.features.filter((f) => String(f.id ?? '') !== '010'),
  };

  const projection = geoNaturalEarth1().fitSize([MAP_WIDTH, MAP_HEIGHT], populated);
  const pathGen = geoPath(projection);

  cachedCountries = populated.features
    .map((f, idx) => {
      const numericId = String(f.id ?? '').padStart(3, '0');
      const d = pathGen(f);
      if (!d) return null;
      return {
        id: numericId !== '000' ? numericId : `unmapped-${idx}`,
        iso2: ISO_NUMERIC_TO_ALPHA2[numericId] ?? '',
        fallbackName: f.properties?.name ?? '',
        path: d,
      };
    })
    .filter((entry): entry is ProjectedCountryFeature => entry !== null);

  return cachedCountries;
}

const LEVEL_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'var(--color-zinc-800)',
  1: '#8b5cf6', // violet-500 (light presence)
  2: '#a855f7', // purple-500 (medium)
  3: '#d97706', // amber-600 (high)
  4: '#f59e0b', // amber-500 (top country)
};

interface WorldChoroplethMapProps {
  countries: RankedBucket[];
  lang: 'en' | 'es' | 'fr';
  ariaLabel: string;
  emptyText: string;
  tapHintText: string;
  recordsWord: string;
  countriesWord: string;
  canEnrich?: boolean;
  enrichButtonLabel?: string;
  onEnrichClick?: () => void;
}

export function WorldChoroplethMap({
  countries,
  lang,
  ariaLabel,
  emptyText,
  tapHintText,
  recordsWord,
  countriesWord,
  canEnrich = false,
  enrichButtonLabel,
  onEnrichClick,
}: WorldChoroplethMapProps) {
  const [selectedIso, setSelectedIso] = useState<string | null>(null);

  const projected = useMemo(() => getProjectedCountries(), []);

  const { countByIso, maxCount } = useMemo(() => {
    const map = new Map<string, RankedBucket>();
    let max = 0;
    for (const row of countries) {
      const code = row.label.trim().toUpperCase();
      if (!code) continue;
      map.set(code, row);
      if (row.count > max) max = row.count;
    }
    return { countByIso: map, maxCount: max };
  }, [countries]);

  const activeSelection = useMemo(() => {
    if (!selectedIso) return null;
    const bucket = countByIso.get(selectedIso);
    if (!bucket) return null;
    const matchedFeature = projected.find((f) => f.iso2 === selectedIso);
    return {
      iso2: selectedIso,
      name: formatCountryName(selectedIso, lang, matchedFeature?.fallbackName),
      count: bucket.count,
      pct: bucket.pct,
    };
  }, [countByIso, lang, projected, selectedIso]);

  const hasData = countries.length > 0;

  return (
    <div className="space-y-2.5">
      {/* Interactive Map Canvas */}
      <div className="relative overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-950/70 p-2">
        <svg
          viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
          role="img"
          aria-label={ariaLabel}
          className={`h-auto w-full select-none ${hasData ? 'opacity-100' : 'opacity-35'}`}
        >
          {projected.map((country) => {
            const bucket = country.iso2 ? countByIso.get(country.iso2) : undefined;
            const level = getChoroplethLevel(bucket?.count ?? 0, maxCount);
            const isSelected = Boolean(country.iso2 && selectedIso === country.iso2);

            return (
              <path
                key={country.id}
                d={country.path}
                fill={LEVEL_COLORS[level]}
                stroke={isSelected ? '#f8fafc' : 'var(--color-zinc-950)'}
                strokeWidth={isSelected ? 1.6 : 0.6}
                className={bucket ? 'cursor-pointer transition-opacity hover:opacity-85' : ''}
                onClick={() => {
                  if (!bucket || !country.iso2) return;
                  setSelectedIso((prev) => (prev === country.iso2 ? null : country.iso2));
                }}
              >
                {bucket && (
                  <title>{`${formatCountryName(country.iso2, lang, country.fallbackName)} (${country.iso2}): ${bucket.count} (${bucket.pct}%)`}</title>
                )}
              </path>
            );
          })}
        </svg>

        {!hasData && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-zinc-950/45 p-4 text-center backdrop-blur-[1px]">
            <p className="max-w-xs text-xs font-medium text-zinc-200">{emptyText}</p>
            {canEnrich && enrichButtonLabel && onEnrichClick && (
              <button
                type="button"
                onClick={onEnrichClick}
                className="rounded-xl bg-violet-500 px-3.5 py-2 text-xs font-bold text-zinc-950 transition hover:bg-violet-400 active:scale-[0.98]"
              >
                {enrichButtonLabel}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Selected Country Readout or Summary Bar */}
      {hasData && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 text-xs">
            {activeSelection ? (
              <div className="flex items-center gap-2 min-w-0">
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[11px] font-bold text-amber-300">
                  {activeSelection.iso2}
                </span>
                <span className="truncate font-semibold text-zinc-100">{activeSelection.name}</span>
                <span className="shrink-0 font-mono text-[11px] text-zinc-400">
                  {activeSelection.count} {recordsWord} ({activeSelection.pct}%)
                </span>
              </div>
            ) : (
              <span className="text-[11px] text-zinc-400">
                {countries.length} {countriesWord} · {tapHintText}
              </span>
            )}

            {/* Compact Heat Legend */}
            <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
              {([1, 2, 3, 4] as const).map((lvl) => (
                <span
                  key={lvl}
                  className="h-2.5 w-3 rounded-xs"
                  style={{ backgroundColor: LEVEL_COLORS[lvl] }}
                />
              ))}
            </div>
          </div>

          {/* Tappable Country Chips (handy for small island/European countries on touch screens) */}
          <div className="flex flex-wrap gap-1.5">
            {countries.slice(0, 12).map((row) => {
              const iso = row.label.trim().toUpperCase();
              const isSelected = selectedIso === iso;
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setSelectedIso((prev) => (prev === iso ? null : iso))}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                    isSelected
                      ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                      : 'border-zinc-800 bg-zinc-950/60 text-zinc-300 hover:border-violet-400/50'
                  }`}
                >
                  <span className="font-mono font-bold">{iso}</span>
                  <span className="text-zinc-400">{row.count}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
