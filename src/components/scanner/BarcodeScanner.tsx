import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Flashlight, FlashlightOff, AlertCircle } from 'lucide-react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { useI18n } from '../../i18n';

const HAPTICS_KEY = 'hmc_haptics_enabled';

export function isHapticsEnabled(): boolean {
  try {
    return localStorage.getItem(HAPTICS_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setHapticsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(HAPTICS_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

interface NativeBarcodeDetector {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => NativeBarcodeDetector;
  }
}

interface BarcodeScannerProps {
  onDetected: (barcode: string) => void;
  paused?: boolean;
}

export function BarcodeScanner({ onDetected, paused = false }: BarcodeScannerProps) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const zxingControlsRef = useRef<IScannerControls | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });

  const [active, setActive] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (zxingControlsRef.current) {
      try {
        zxingControlsRef.current.stop();
      } catch {
        // ignore
      }
      zxingControlsRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setActive(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const handleBarcodeHit = useCallback(
    (rawValue: string) => {
      const cleaned = rawValue.replace(/\D/g, '');
      if (cleaned.length < 7) return;
      const now = Date.now();
      if (lastScanRef.current.code === cleaned && now - lastScanRef.current.at < 2500) {
        return;
      }
      lastScanRef.current = { code: cleaned, at: now };

      if (isHapticsEnabled() && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(80);
      }

      stopCamera();
      onDetected(cleaned);
    },
    [onDetected, stopCamera],
  );

  const startCamera = useCallback(async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg(t('scan.cameraNotSupported'));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stopCamera();
        return;
      }

      video.srcObject = stream;
      await video.play();
      setActive(true);

      // Check torch capability on active video track
      const [track] = stream.getVideoTracks();
      if (track && typeof track.getCapabilities === 'function') {
        const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
        setTorchSupported(Boolean(caps.torch));
      }

      // Prefer native BarcodeDetector on Android Chrome; fall back to ZXing
      if (typeof window.BarcodeDetector === 'function') {
        const detector = new window.BarcodeDetector({
          formats: ['ean_13', 'upc_a', 'ean_8', 'upc_e', 'code_128'],
        });

        let running = true;
        const tick = async () => {
          if (!running || !videoRef.current || !streamRef.current) return;
          if (videoRef.current.readyState >= 2) {
            try {
              const results = await detector.detect(videoRef.current);
              const found = results.find((r) => r.rawValue)?.rawValue;
              if (found) {
                running = false;
                handleBarcodeHit(found);
                return;
              }
            } catch {
              // Ignore single-frame detection errors
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } else {
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13,
          BarcodeFormat.UPC_A,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_E,
          BarcodeFormat.CODE_128,
        ]);
        const reader = new BrowserMultiFormatReader(hints);
        const controls = await reader.decodeFromStream(stream, video, (result) => {
          if (result?.getText()) {
            handleBarcodeHit(result.getText());
          }
        });
        zxingControlsRef.current = controls;
      }
    } catch (err) {
      stopCamera();
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMsg(t('scan.cameraPermissionDenied'));
      } else {
        setErrorMsg(err instanceof Error ? err.message : t('scan.cameraNotSupported'));
      }
    }
  }, [handleBarcodeHit, stopCamera, t]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // Ignore unsupported torch constraint failure
    }
  };

  useEffect(() => {
    if (paused) stopCamera();
  }, [paused, stopCamera]);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-900 aspect-[4/3]">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`h-full w-full object-cover ${active ? 'opacity-100' : 'opacity-0'}`}
        />

        {active ? (
          <>
            {/* Barcode Framing Overlay */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6">
              <div className="relative h-36 w-full max-w-[270px] rounded-2xl border-2 border-amber-400/90 shadow-[0_0_0_9999px_rgba(9,9,11,0.48)]">
                <div className="absolute left-3 right-3 top-1/2 h-0.5 -translate-y-1/2 bg-rose-500/80 shadow-[0_0_8px_rgba(244,63,94,0.8)]" />
              </div>
              <p className="mt-4 rounded-full bg-zinc-950/80 px-3 py-1 text-xs font-medium text-zinc-200">
                {t('scan.cameraHint')}
              </p>
            </div>

            {torchSupported && (
              <button
                type="button"
                onClick={toggleTorch}
                className={`absolute right-3 top-3 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold backdrop-blur-md transition ${
                  torchOn
                    ? 'bg-amber-400 text-zinc-950'
                    : 'bg-zinc-950/75 text-zinc-200 border border-white/15'
                }`}
              >
                {torchOn ? <FlashlightOff className="h-3.5 w-3.5" /> : <Flashlight className="h-3.5 w-3.5" />}
                {t('scan.torch')}
              </button>
            )}
          </>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
              <Camera className="h-7 w-7" />
            </div>
            <p className="max-w-xs text-xs text-zinc-400">{t('scan.cameraHint')}</p>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      <button
        type="button"
        onClick={active ? stopCamera : startCamera}
        className={`flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold transition active:scale-[0.98] ${
          active
            ? 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
            : 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
        }`}
      >
        {active ? (
          <>
            <CameraOff className="h-4 w-4" />
            {t('scan.stopCamera')}
          </>
        ) : (
          <>
            <Camera className="h-4 w-4" />
            {t('scan.startCamera')}
          </>
        )}
      </button>
    </div>
  );
}
