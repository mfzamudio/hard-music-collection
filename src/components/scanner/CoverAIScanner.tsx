import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Loader2,
  RotateCw,
  Settings,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  analyzeCoverWithGemini,
  compressImageToBase64,
  getGeminiApiKey,
  isGeminiCapacityError,
  type EncodedImage,
  type GeminiCoverResult,
} from '../../services/geminiVision';

interface CoverAIScannerProps {
  isOnline: boolean;
  onResults: (results: GeminiCoverResult[], previewUrl: string) => void;
  onGoToSettings: () => void;
}

interface CapturedPhoto {
  file: File;
  previewUrl: string;
  encoded?: EncodedImage;
}

export function CoverAIScanner({ isOnline, onResults, onGoToSettings }: CoverAIScannerProps) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [capturedPhoto, setCapturedPhoto] = useState<CapturedPhoto | null>(null);

  const hasKey = Boolean(getGeminiApiKey());

  // Clean up object URL on unmount or when replaced
  useEffect(() => {
    return () => {
      if (capturedPhoto?.previewUrl) {
        URL.revokeObjectURL(capturedPhoto.previewUrl);
      }
    };
  }, [capturedPhoto?.previewUrl]);

  const runAnalysis = async (photo: CapturedPhoto) => {
    setError(null);
    setAnalyzing(true);

    try {
      let encoded = photo.encoded;
      if (!encoded) {
        encoded = await compressImageToBase64(photo.file, 1280);
        setCapturedPhoto((prev) =>
          prev && prev.previewUrl === photo.previewUrl ? { ...prev, encoded } : prev,
        );
      }
      const results = await analyzeCoverWithGemini(encoded);
      onResults(results, photo.previewUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const localPreview = URL.createObjectURL(file);
    const nextPhoto: CapturedPhoto = { file, previewUrl: localPreview };
    setCapturedPhoto(nextPhoto);

    if (inputRef.current) inputRef.current.value = '';
    await runAnalysis(nextPhoto);
  };

  const handleRetry = () => {
    if (!capturedPhoto || analyzing) return;
    void runAnalysis(capturedPhoto);
  };

  const isCapacityError = error ? isGeminiCapacityError(error) : false;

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

  const canRetry = Boolean(capturedPhoto && error && !analyzing);

  return (
    <div className="space-y-3">
      <div className="rounded-3xl border border-zinc-800 bg-zinc-900/70 p-6 text-center space-y-3">
        {capturedPhoto ? (
          <img
            src={capturedPhoto.previewUrl}
            alt="Captured album cover"
            className={`mx-auto h-44 w-44 rounded-2xl border border-zinc-700/80 object-cover transition ${
              analyzing ? 'opacity-70' : 'opacity-100'
            }`}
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

        {canRetry ? (
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={handleRetry}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-500 py-3 text-sm font-bold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.98]"
            >
              <RotateCw className="h-4 w-4" />
              {t('scan.aiRetrySamePhoto')}
            </button>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-zinc-700 bg-zinc-950 py-2.5 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800 active:scale-[0.98]"
            >
              <Camera className="h-4 w-4" />
              {t('scan.aiRetakePhoto')}
            </button>
          </div>
        ) : (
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
        )}
      </div>

      {error && (
        <div className="space-y-1.5 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div className="space-y-1">
              {isCapacityError && (
                <p className="font-semibold text-amber-200">{t('scan.aiCapacityHint')}</p>
              )}
              <p className="text-rose-200/90">{error}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
