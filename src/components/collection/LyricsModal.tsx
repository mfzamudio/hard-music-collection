import { useEffect, useState } from 'react';
import { ExternalLink, Loader2, Mic2, Music, WifiOff, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  buildExternalLyricsSearchUrl,
  fetchSongLyrics,
  type LyricsResult,
} from '../../services/lyrics';

interface LyricsModalProps {
  artist: string;
  albumTitle: string;
  trackTitle: string;
  sideHeader?: string;
  trackNumber: number;
  isOnline: boolean;
  onClose: () => void;
}

export function LyricsModal({
  artist,
  albumTitle,
  trackTitle,
  sideHeader,
  trackNumber,
  isOnline,
  onClose,
}: LyricsModalProps) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(isOnline);
  const [result, setResult] = useState<LyricsResult | null>(null);

  useEffect(() => {
    let active = true;
    if (!isOnline) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setResult(null);

    void fetchSongLyrics(artist, trackTitle, albumTitle).then((res) => {
      if (!active) return;
      setResult(res);
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [artist, trackTitle, albumTitle, isOnline]);

  const externalUrl = buildExternalLyricsSearchUrl(artist, trackTitle);

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4 backdrop-blur-sm">
      <div className="flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl sm:rounded-3xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-800/90 p-5 pb-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-amber-400">
              <Mic2 className="h-3.5 w-3.5" />
              <span>{t('lyrics.title')}</span>
              {sideHeader && (
                <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300">
                  {sideHeader} · #{trackNumber.toString().padStart(2, '0')}
                </span>
              )}
              {result && (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300">
                  {result.source}
                </span>
              )}
            </div>
            <h3 className="mt-1.5 text-base font-bold text-zinc-100 leading-snug">{trackTitle}</h3>
            <p className="truncate text-xs text-zinc-400">
              {artist} · {albumTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('detail.close')}
            className="rounded-full bg-zinc-900 p-2 text-zinc-400 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Lyrics Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {!isOnline ? (
            <div className="py-10 text-center space-y-2">
              <WifiOff className="mx-auto h-7 w-7 text-amber-400" />
              <p className="text-xs text-zinc-400">{t('lyrics.offline')}</p>
            </div>
          ) : loading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-zinc-400">
              <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
              <span>{t('lyrics.loading')}</span>
            </div>
          ) : result?.instrumental ? (
            <div className="py-10 text-center space-y-2">
              <Music className="mx-auto h-8 w-8 text-amber-400" />
              <p className="text-sm font-semibold text-zinc-200">{t('lyrics.instrumental')}</p>
            </div>
          ) : result?.lyrics ? (
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-zinc-200">
              {result.lyrics}
            </pre>
          ) : (
            <div className="py-8 text-center space-y-3">
              <p className="text-xs text-zinc-400">{t('lyrics.notFound')}</p>
              <a
                href={externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/25"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {t('lyrics.searchOnline')}
              </a>
            </div>
          )}
        </div>

        {/* Footer fallback link when lyrics are shown */}
        {isOnline && result?.lyrics && (
          <div className="flex items-center justify-between border-t border-zinc-800/80 px-5 py-3 text-[11px] text-zinc-500">
            <span>
              {t('lyrics.source')}: <strong className="text-zinc-300">{result.source}</strong>
            </span>
            <a
              href={externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
            >
              <ExternalLink className="h-3 w-3" />
              {t('lyrics.searchOnline')}
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
