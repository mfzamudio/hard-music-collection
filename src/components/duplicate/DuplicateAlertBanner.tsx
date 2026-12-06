import { AlertTriangle, CheckCircle2, Disc3, ShieldAlert } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { DuplicateConfidence, DuplicateMatch } from '../../types/collection';

interface DuplicateAlertBannerProps {
  matches: DuplicateMatch[];
  showClearState?: boolean;
}

export function DuplicateAlertBanner({ matches, showClearState = false }: DuplicateAlertBannerProps) {
  const { t } = useI18n();

  if (matches.length === 0) {
    if (!showClearState) return null;
    return (
      <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-emerald-200">
        <div className="flex items-start gap-2.5">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
          <div>
            <p className="text-sm font-semibold text-emerald-200">{t('duplicate.clearTitle')}</p>
            <p className="mt-0.5 text-xs text-emerald-300/80">{t('duplicate.clearSubtitle')}</p>
          </div>
        </div>
      </div>
    );
  }

  const hasExactSameFormat = matches.some(
    (m) => (m.confidence === 'exact_barcode' || m.confidence === 'exact_catalog' || m.sameFormat) && m.sameFormat,
  );
  const onlyDifferentFormat = matches.every((m) => !m.sameFormat);

  const confidenceLabel = (c: DuplicateConfidence): string => {
    if (c === 'exact_barcode') return t('duplicate.matchBarcode');
    if (c === 'exact_catalog') return t('duplicate.matchCatalog');
    return t('duplicate.matchArtistTitle');
  };

  const containerStyle = hasExactSameFormat
    ? 'border-rose-500/50 bg-rose-500/15 text-rose-100'
    : 'border-amber-500/50 bg-amber-500/15 text-amber-100';

  return (
    <div className={`rounded-2xl border p-3.5 ${containerStyle}`}>
      <div className="flex items-start gap-2.5">
        {hasExactSameFormat ? (
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
        ) : (
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">
            {hasExactSameFormat ? t('duplicate.exactTitle') : t('duplicate.possibleTitle')}
          </p>
          {onlyDifferentFormat && (
            <p className="mt-0.5 text-xs text-amber-200/90">{t('duplicate.differentFormatHint')}</p>
          )}

          <div className="mt-2.5 space-y-2">
            {matches.slice(0, 3).map((match) => (
              <div
                key={match.item.id}
                className="rounded-xl bg-zinc-950/60 px-3 py-2 text-xs border border-white/10"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-zinc-100 truncate">
                    {match.item.artist} — {match.item.title}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold uppercase text-amber-300">
                    <Disc3 className="h-3 w-3" />
                    {match.item.format === 'vinyl' ? t('collection.vinyl') : t('collection.cd')}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-zinc-300">
                  <span className="text-zinc-400">{confidenceLabel(match.confidence)}</span>
                  {match.item.subFormat && <span>{match.item.subFormat}</span>}
                  {match.item.mediaCondition && (
                    <span>
                      {t('duplicate.condition')}: <strong>{match.item.mediaCondition}</strong>
                    </span>
                  )}
                  {match.item.releaseYear && <span>{match.item.releaseYear}</span>}
                </div>
                {match.item.notes && (
                  <p className="mt-1 text-[11px] text-zinc-400 line-clamp-2">
                    {t('duplicate.notes')}: {match.item.notes}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
