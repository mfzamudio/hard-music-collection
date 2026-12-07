import React, { useRef, useState } from 'react';
import { AlertCircle, Camera, Loader2, Settings, Sparkles, WifiOff } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  analyzeCoverWithGemini,
  getGeminiApiKey,
  type GeminiCoverResult,
} from '../../services/geminiVision';

interface CoverAIScannerProps {
  isOnline: boolean;
  onResults: (results: GeminiCoverResult[], previewUrl: string) => void;
  onGoToSettings: () => void;
}

export function CoverAIScanner({ isOnline, onResults, onGoToSettings }: CoverAIScannerProps) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const hasKey = Boolean(getGeminiApiKey());

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    const localPreview = URL.createObjectURL(file);
    setPreview(localPreview);
    setAnalyzing(true);

    try {
      const results = await analyzeCoverWithGemini(file);
      onResults(results, localPreview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI analysis failed.');
    } finally {
      setAnalyzing(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  if (!isOnline) {
    return (
      <div className="rounded-3xl border border-amber-500/30 bg-amber-500/10 p-6 text-center space-y-2">
        <WifiOff className="mx-auto h-8 w-8 text-amber-400" />
        <p className="text-sm font-semibold text-amber-200">{t('scan.aiOffline')}</p>
      </div>
    );
  }

  if (!hasKey) {
    return (
      <div className="rounded-3xl border border-zinc-800 bg-zinc-900/70 p-6 text-center space-y-3">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
          <Sparkles className="h-6 w-6" />
        </div>
        <h3 className="text-sm font-bold text-zinc-100">{t('scan.aiTitle')}</h3>
        <p className="text-xs text-zinc-400">{t('scan.aiNoKey')}</p>
        <button
          type="button"
          onClick={onGoToSettings}
          className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-zinc-950 hover:bg-amber-400"
        >
          <Settings className="h-4 w-4" />
          {t('scan.aiGoToSettings')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="rounded-3xl border border-zinc-800 bg-zinc-900/70 p-6 text-center space-y-3">
        {preview && analyzing ? (
          <img
            src={preview}
            alt="Captured album cover"
            className="mx-auto h-40 w-40 rounded-2xl object-cover opacity-70"
          />
        ) : (
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
            <Sparkles className="h-7 w-7" />
          </div>
        )}

        <div>
          <h3 className="text-sm font-bold text-zinc-100">{t('scan.aiTitle')}</h3>
          <p className="mt-1 text-xs text-zinc-400">{t('scan.aiSubtitle')}</p>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileSelected}
          className="hidden"
        />

        <button
          type="button"
          disabled={analyzing}
          onClick={() => inputRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-500 py-3 text-sm font-bold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.98] disabled:opacity-60"
        >
          {analyzing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('scan.aiAnalyzing')}
            </>
          ) : (
            <>
              <Camera className="h-4 w-4" />
              {t('scan.aiTakePhoto')}
            </>
          )}
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
