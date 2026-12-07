import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Flashlight,
  FlashlightOff,
  Focus,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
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

interface ExtendedTrackCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
  focusMode?: string[];
  zoom?: { min: number; max: number; step?: number };
}

interface ExtendedConstraintSet extends MediaTrackConstraintSet {
  torch?: boolean;
  focusMode?: string;
  zoom?: number;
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
  const focusTimerRef = useRef<number | null>(null);

  const [active, setActive] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [autofocusSupported, setAutofocusSupported] = useState(false);
  const [focusModes, setFocusModes] = useState<string[]>([]);
  const [focusPulse, setFocusPulse] = useState<{ x: number; y: number } | null>(null);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number; step: number } | null>(null);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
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
    setAutofocusSupported(false);
    setFocusModes([]);
    setFocusPulse(null);
    setZoomRange(null);
    setZoomLevel(1);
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

  const applyZoom = useCallback(async (nextValue: number) => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !zoomRange) return;
    const clamped = Math.min(zoomRange.max, Math.max(zoomRange.min, nextValue));
    const rounded = Math.round(clamped * 10) / 10;
    try {
      await track.applyConstraints({
        advanced: [{ zoom: rounded } as ExtendedConstraintSet],
      });
      setZoomLevel(rounded);
    } catch {
      // Ignore unsupported zoom constraint errors
    }
  }, [zoomRange]);

  const triggerTapToRefocus = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setFocusPulse({ x, y });
    if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
    focusTimerRef.current = window.setTimeout(() => setFocusPulse(null), 900);

    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || focusModes.length === 0) return;

    try {
      if (focusModes.includes('single-shot')) {
        await track.applyConstraints({
          advanced: [{ focusMode: 'single-shot' } as ExtendedConstraintSet],
        });
        if (focusModes.includes('continuous')) {
          window.setTimeout(() => {
            void track
              .applyConstraints({
                advanced: [{ focusMode: 'continuous' } as ExtendedConstraintSet],
              })
              .catch(() => undefined);
          }, 600);
        }
      } else if (focusModes.includes('continuous')) {
        await track.applyConstraints({
          advanced: [{ focusMode: 'continuous' } as ExtendedConstraintSet],
        });
      }
    } catch {
      // Ignore refocus errors on devices with fixed focus
    }
  };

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
          width: { ideal: 1920 },
          height: { ideal: 1080 },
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

      // Inspect & enable camera capabilities (continuous autofocus, zoom, torch)
      const [track] = stream.getVideoTracks();
      if (track && typeof track.getCapabilities === 'function') {
        const caps = track.getCapabilities() as ExtendedTrackCapabilities;
        setTorchSupported(Boolean(caps.torch));

        const modes = Array.isArray(caps.focusMode) ? caps.focusMode : [];
        setFocusModes(modes);
        if (modes.includes('continuous')) {
          setAutofocusSupported(true);
          try {
            await track.applyConstraints({
              advanced: [{ focusMode: 'continuous' } as ExtendedConstraintSet],
            });
          } catch {
            // Device handles focus natively
          }
        }

        if (caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number' && caps.zoom.max > caps.zoom.min) {
          const cappedMax = Math.min(caps.zoom.max, 5);
          const step = caps.zoom.step && caps.zoom.step > 0 ? caps.zoom.step : 0.1;
          setZoomRange({ min: caps.zoom.min, max: cappedMax, step });
          const settings = typeof track.getSettings === 'function'
            ? (track.getSettings() as MediaTrackSettings & { zoom?: number })
            : undefined;
          setZoomLevel(typeof settings?.zoom === 'number' ? Math.round(settings.zoom * 10) / 10 : caps.zoom.min);
        }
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

  const toggleTorch = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as ExtendedConstraintSet],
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

  const zoomPresets = zoomRange
    ? [1, 2, 3].filter((z) => z >= zoomRange.min && z <= zoomRange.max)
    : [];

  return (
    <div className="space-y-3">
      <div
        onClick={(e) => void triggerTapToRefocus(e)}
        className="relative overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-900 aspect-[4/3] select-none"
      >
        <video
          ref={videoRef}
          playsInline
          muted
          className={`h-full w-full object-cover ${active ? 'opacity-100' : 'opacity-0'}`}
        />

        {active ? (
          <>
            {/* Tap-to-Focus Reticle Feedback */}
            {focusPulse && (
              <div
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 h-14 w-14 rounded-full border-2 border-amber-400 animate-ping"
                style={{ left: focusPulse.x, top: focusPulse.y }}
              />
            )}

            {/* Barcode Framing Overlay */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6">
              <div className="relative h-36 w-full max-w-[270px] rounded-2xl border-2 border-amber-400/90 shadow-[0_0_0_9999px_rgba(9,9,11,0.48)]">
                <div className="absolute left-3 right-3 top-1/2 h-0.5 -translate-y-1/2 bg-rose-500/80 shadow-[0_0_8px_rgba(244,63,94,0.8)]" />
              </div>
              <p className="mt-4 rounded-full bg-zinc-950/80 px-3 py-1 text-[11px] font-medium text-zinc-200 text-center">
                {autofocusSupported ? t('scan.cameraTapFocusHint') : t('scan.cameraHint')}
              </p>
            </div>

            {/* Top Left Status Pill (AF + Zoom indicator) */}
            <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5">
              {autofocusSupported && (
                <span className="inline-flex items-center gap-1 rounded-full bg-zinc-950/75 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 border border-white/15 backdrop-blur-md">
                  <Focus className="h-3 w-3" />
                  AF
                </span>
              )}
              {zoomRange && (
                <span className="rounded-full bg-zinc-950/75 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-300 border border-white/15 backdrop-blur-md">
                  {zoomLevel.toFixed(1)}x
                </span>
              )}
            </div>

            {/* Top Right Torch Toggle */}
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

      {/* Hardware Zoom Controls (shown when camera is active and exposes zoom) */}
      {active && zoomRange && (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/75 px-3.5 py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-300">
              {t('scan.zoomLabel')} ({zoomLevel.toFixed(1)}x)
            </span>
            {zoomPresets.length > 1 && (
              <div className="flex items-center gap-1">
                {zoomPresets.map((preset) => {
                  const isSelected = Math.abs(zoomLevel - preset) < 0.2;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => void applyZoom(preset)}
                      className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold transition ${
                        isSelected
                          ? 'bg-amber-500 text-zinc-950'
                          : 'bg-zinc-950 text-zinc-300 border border-zinc-800 hover:border-amber-500/50'
                      }`}
                    >
                      {preset}x
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => void applyZoom(zoomLevel - 0.5)}
              className="rounded-lg bg-zinc-950 p-1.5 text-zinc-400 hover:text-zinc-100 border border-zinc-800"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <input
              type="range"
              min={zoomRange.min}
              max={zoomRange.max}
              step={Math.max(zoomRange.step, 0.1)}
              value={zoomLevel}
              onChange={(e) => void applyZoom(Number.parseFloat(e.target.value))}
              className="h-2 flex-1 cursor-pointer accent-amber-500"
            />
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => void applyZoom(zoomLevel + 0.5)}
              className="rounded-lg bg-zinc-950 p-1.5 text-zinc-400 hover:text-zinc-100 border border-zinc-800"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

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
