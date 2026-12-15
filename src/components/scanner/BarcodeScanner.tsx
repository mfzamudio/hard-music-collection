import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Flashlight,
  FlashlightOff,
  Focus,
  Keyboard,
  SwitchCamera,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { BrowserMultiFormatReader } from '@zxing/browser';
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
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

export interface ExtendedTrackCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
  focusMode?: string[];
  zoom?: { min: number; max: number; step?: number };
  pointsOfInterest?: boolean;
}

export interface ExtendedConstraintSet extends MediaTrackConstraintSet {
  torch?: boolean;
  focusMode?: string;
  zoom?: number;
  pointsOfInterest?: Array<{ x: number; y: number }>;
}

declare global {
  interface Window {
    BarcodeDetector?: NativeBarcodeDetectorConstructor;
  }
}

const DESIRED_DETECTOR_FORMATS = [
  'ean_13',
  'upc_a',
  'ean_8',
  'upc_e',
  'code_128',
  'code_39',
  'itf',
] as const;

export function selectSupportedDetectorFormats(supported: string[]): string[] {
  const set = new Set(supported.map((f) => f.toLowerCase()));
  return DESIRED_DETECTOR_FORMATS.filter((f) => set.has(f));
}

export function cleanScannedBarcode(rawValue: string): string | null {
  const cleaned = rawValue.replace(/\D/g, '');
  if (cleaned.length < 7 || cleaned.length > 18) return null;
  return cleaned;
}

/**
 * Builds a combined MediaTrackConstraintSet that preserves active focusMode, zoom,
 * and torch together so changing zoom never drops continuous autofocus on Android Camera2.
 */
export function buildCombinedCameraConstraints(
  caps: ExtendedTrackCapabilities | null,
  options: {
    zoom?: number;
    torch?: boolean;
    focusMode?: string;
    pointOfInterest?: { x: number; y: number };
  },
): ExtendedConstraintSet {
  const set: ExtendedConstraintSet = {};
  if (!caps) return set;

  const modes = Array.isArray(caps.focusMode) ? caps.focusMode : [];
  if (options.focusMode && modes.includes(options.focusMode)) {
    set.focusMode = options.focusMode;
  } else if (modes.includes('continuous')) {
    set.focusMode = 'continuous';
  }

  if (
    typeof options.zoom === 'number' &&
    caps.zoom &&
    typeof caps.zoom.min === 'number' &&
    typeof caps.zoom.max === 'number' &&
    caps.zoom.max > caps.zoom.min
  ) {
    const clamped = Math.min(caps.zoom.max, Math.max(caps.zoom.min, options.zoom));
    set.zoom = Math.round(clamped * 10) / 10;
  }

  if (typeof options.torch === 'boolean' && caps.torch) {
    set.torch = options.torch;
  }

  if (options.pointOfInterest) {
    set.pointsOfInterest = [
      {
        x: Math.min(1, Math.max(0, options.pointOfInterest.x)),
        y: Math.min(1, Math.max(0, options.pointOfInterest.y)),
      },
    ];
  }

  return set;
}

/**
 * Computes a centered crop rectangle matching the scan framing area, capped to a
 * fast decoding resolution so both BarcodeDetector and ZXing decode 1D bars sharply.
 */
export function computeCenterCropRect(
  videoWidth: number,
  videoHeight: number,
  maxOutputWidth = 960,
): { sx: number; sy: number; sw: number; sh: number; dw: number; dh: number } {
  const sw = Math.max(1, Math.round(videoWidth * 0.86));
  const sh = Math.max(1, Math.round(videoHeight * 0.54));
  const sx = Math.max(0, Math.round((videoWidth - sw) / 2));
  const sy = Math.max(0, Math.round((videoHeight - sh) / 2));
  const scale = sw > maxOutputWidth ? maxOutputWidth / sw : 1;
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));
  return { sx, sy, sw, sh, dw, dh };
}

function createZxingReader(): BrowserMultiFormatReader {
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.UPC_A,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.ITF,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints);
}

interface BarcodeScannerProps {
  onDetected: (barcode: string) => void;
  paused?: boolean;
}

export function BarcodeScanner({ onDetected, paused = false }: BarcodeScannerProps) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const capsRef = useRef<ExtendedTrackCapabilities | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const refocusTimerRef = useRef<number | null>(null);
  const zoomRefocusTimerRef = useRef<number | null>(null);
  const focusPulseTimerRef = useRef<number | null>(null);
  const scanSessionRef = useRef(0);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const desiredZoomRef = useRef<number>(1);
  const desiredTorchRef = useRef<boolean>(false);
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [active, setActive] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [autofocusSupported, setAutofocusSupported] = useState(false);
  const [focusPulse, setFocusPulse] = useState<{ x: number; y: number } | null>(null);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number; step: number } | null>(null);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [rearDevices, setRearDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const applyTrackState = useCallback(
    async (overrides?: {
      zoom?: number;
      torch?: boolean;
      focusMode?: string;
      pointOfInterest?: { x: number; y: number };
    }) => {
      const track = streamRef.current?.getVideoTracks()[0];
      const caps = capsRef.current;
      if (!track || !caps) return false;

      const nextZoom = overrides?.zoom ?? desiredZoomRef.current;
      const nextTorch = overrides?.torch ?? desiredTorchRef.current;

      const fullSet = buildCombinedCameraConstraints(caps, {
        zoom: nextZoom,
        torch: nextTorch,
        focusMode: overrides?.focusMode,
        pointOfInterest: overrides?.pointOfInterest,
      });

      if (Object.keys(fullSet).length === 0) return false;

      try {
        await track.applyConstraints({ advanced: [fullSet] });
        return true;
      } catch {
        // Retry without pointsOfInterest if the device rejects ROI focus constraints
        if (fullSet.pointsOfInterest) {
          const fallbackSet = { ...fullSet };
          delete fallbackSet.pointsOfInterest;
          try {
            await track.applyConstraints({ advanced: [fallbackSet] });
            return true;
          } catch {
            // Fall through to individual fallback below
          }
        }
        // Final fallback: apply only the requested key so at least zoom or torch works
        if (overrides?.zoom !== undefined && caps.zoom) {
          try {
            await track.applyConstraints({
              advanced: [{ zoom: fullSet.zoom } as ExtendedConstraintSet],
            });
            return true;
          } catch {
            return false;
          }
        }
        return false;
      }
    },
    [],
  );

  const triggerFocusPulseAt = useCallback((x: number, y: number) => {
    setFocusPulse({ x, y });
    if (focusPulseTimerRef.current !== null) window.clearTimeout(focusPulseTimerRef.current);
    focusPulseTimerRef.current = window.setTimeout(() => setFocusPulse(null), 900);
  }, []);

  const kickAutofocus = useCallback(
    async (pointOfInterest?: { x: number; y: number }) => {
      const caps = capsRef.current;
      const modes = Array.isArray(caps?.focusMode) ? caps.focusMode : [];
      if (modes.length === 0) return;

      if (refocusTimerRef.current !== null) {
        window.clearTimeout(refocusTimerRef.current);
        refocusTimerRef.current = null;
      }

      if (modes.includes('single-shot')) {
        await applyTrackState({ focusMode: 'single-shot', pointOfInterest });
        if (modes.includes('continuous')) {
          refocusTimerRef.current = window.setTimeout(() => {
            void applyTrackState({ focusMode: 'continuous' });
          }, 500);
        }
      } else if (modes.includes('continuous')) {
        await applyTrackState({ focusMode: 'continuous', pointOfInterest });
      }
    },
    [applyTrackState],
  );

  const stopCamera = useCallback(() => {
    scanSessionRef.current += 1;
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (refocusTimerRef.current !== null) {
      window.clearTimeout(refocusTimerRef.current);
      refocusTimerRef.current = null;
    }
    if (zoomRefocusTimerRef.current !== null) {
      window.clearTimeout(zoomRefocusTimerRef.current);
      zoomRefocusTimerRef.current = null;
    }
    if (focusPulseTimerRef.current !== null) {
      window.clearTimeout(focusPulseTimerRef.current);
      focusPulseTimerRef.current = null;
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
    capsRef.current = null;
    desiredZoomRef.current = 1;
    desiredTorchRef.current = false;
    setActive(false);
    setTorchOn(false);
    setTorchSupported(false);
    setAutofocusSupported(false);
    setFocusPulse(null);
    setZoomRange(null);
    setZoomLevel(1);
  }, []);

  const handleBarcodeHit = useCallback(
    (rawValue: string) => {
      const cleaned = cleanScannedBarcode(rawValue);
      if (!cleaned) return;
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

  const applyZoom = useCallback(
    async (nextValue: number) => {
      if (!zoomRange) return;
      const clamped = Math.min(zoomRange.max, Math.max(zoomRange.min, nextValue));
      const rounded = Math.round(clamped * 10) / 10;
      desiredZoomRef.current = rounded;
      setZoomLevel(rounded);

      await applyTrackState({ zoom: rounded, focusMode: 'continuous' });

      // Debounced AF re-lock after zoom settles so Android Camera2 refocuses at the new zoom level
      if (zoomRefocusTimerRef.current !== null) {
        window.clearTimeout(zoomRefocusTimerRef.current);
      }
      zoomRefocusTimerRef.current = window.setTimeout(() => {
        void kickAutofocus({ x: 0.5, y: 0.5 });
      }, 240);
    },
    [applyTrackState, kickAutofocus, zoomRange],
  );

  const triggerTapToRefocus = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    triggerFocusPulseAt(x, y);
    await kickAutofocus({
      x: rect.width > 0 ? x / rect.width : 0.5,
      y: rect.height > 0 ? y / rect.height : 0.5,
    });
  };

  const startCamera = useCallback(
    async (preferredDeviceId?: string) => {
      stopCamera();
      setErrorMsg(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setErrorMsg(t('scan.cameraNotSupported'));
        return;
      }

      const session = ++scanSessionRef.current;

      try {
        const videoConstraints: MediaTrackConstraints = preferredDeviceId
          ? {
              deviceId: { exact: preferredDeviceId },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            }
          : {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });

        if (scanSessionRef.current !== session) {
          for (const tr of stream.getTracks()) tr.stop();
          return;
        }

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
        const settings =
          track && typeof track.getSettings === 'function'
            ? (track.getSettings() as MediaTrackSettings & { zoom?: number })
            : undefined;
        if (settings?.deviceId) {
          setActiveDeviceId(settings.deviceId);
        }

        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as ExtendedTrackCapabilities;
          capsRef.current = caps;
          setTorchSupported(Boolean(caps.torch));

          const modes = Array.isArray(caps.focusMode) ? caps.focusMode : [];
          setAutofocusSupported(modes.includes('continuous') || modes.includes('single-shot'));

          if (
            caps.zoom &&
            typeof caps.zoom.min === 'number' &&
            typeof caps.zoom.max === 'number' &&
            caps.zoom.max > caps.zoom.min
          ) {
            const cappedMax = Math.min(caps.zoom.max, 4);
            const step = caps.zoom.step && caps.zoom.step > 0 ? caps.zoom.step : 0.1;
            setZoomRange({ min: caps.zoom.min, max: cappedMax, step });
            const initialZoom =
              typeof settings?.zoom === 'number'
                ? Math.round(Math.min(cappedMax, Math.max(caps.zoom.min, settings.zoom)) * 10) / 10
                : caps.zoom.min <= 1 && cappedMax >= 1
                  ? 1
                  : caps.zoom.min;
            desiredZoomRef.current = initialZoom;
            setZoomLevel(initialZoom);
          }

          await applyTrackState({ focusMode: 'continuous' });
        }

        // Enumerate rear cameras so multi-lens Android phones can switch away from ultra-wide/fixed-focus lenses
        if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
          try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const videos = devices.filter((d) => d.kind === 'videoinput');
            const backOnly = videos.filter((d) => !/\b(front|user|selfie)\b/i.test(d.label));
            setRearDevices(backOnly.length > 1 ? backOnly : []);
          } catch {
            setRearDevices([]);
          }
        }

        // Prepare native BarcodeDetector (only if it actually supports 1D music barcode formats)
        let detector: NativeBarcodeDetector | null = null;
        if (typeof window.BarcodeDetector === 'function') {
          try {
            let formats: string[] = [...DESIRED_DETECTOR_FORMATS];
            if (typeof window.BarcodeDetector.getSupportedFormats === 'function') {
              const supported = await window.BarcodeDetector.getSupportedFormats();
              formats = selectSupportedDetectorFormats(supported);
            }
            if (formats.includes('ean_13') || formats.includes('upc_a')) {
              detector = new window.BarcodeDetector({ formats });
            }
          } catch {
            detector = null;
          }
        }

        // Always prepare ZXing (with TRY_HARDER) as primary fallback or hybrid co-decoder
        const zxingReader = createZxingReader();
        if (!cropCanvasRef.current) {
          cropCanvasRef.current = document.createElement('canvas');
        }
        const canvas = cropCanvasRef.current;

        let tickCount = 0;

        const scanStep = async () => {
          if (scanSessionRef.current !== session || !videoRef.current || !streamRef.current) return;
          const v = videoRef.current;

          if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            tickCount += 1;
            const rect = computeCenterCropRect(v.videoWidth, v.videoHeight, 960);
            if (canvas.width !== rect.dw || canvas.height !== rect.dh) {
              canvas.width = rect.dw;
              canvas.height = rect.dh;
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, rect.dw, rect.dh);
            }

            // 1. Native BarcodeDetector on cropped reticle (fast & magnified) + full frame on alternating ticks
            if (detector) {
              try {
                const target: ImageBitmapSource = tickCount % 3 === 0 ? v : canvas;
                const results = await detector.detect(target);
                const found = results.find((r) => r.rawValue && cleanScannedBarcode(r.rawValue))?.rawValue;
                if (found) {
                  handleBarcodeHit(found);
                  return;
                }
              } catch {
                // Continue to ZXing co-decoder
              }
            }

            // 2. ZXing TRY_HARDER on the cropped reticle canvas (every tick if no native detector, or every 2nd tick as hybrid backup)
            if (!detector || tickCount % 2 === 0) {
              try {
                const zxingResult = zxingReader.decodeFromCanvas(canvas);
                const text = zxingResult?.getText();
                if (text && cleanScannedBarcode(text)) {
                  handleBarcodeHit(text);
                  return;
                }
              } catch {
                // NotFoundException on frames without a legible barcode — expected
              }
            }
          }

          if (scanSessionRef.current === session) {
            scanTimerRef.current = window.setTimeout(() => {
              void scanStep();
            }, 140);
          }
        };

        scanTimerRef.current = window.setTimeout(() => {
          void scanStep();
        }, 120);
      } catch (err) {
        stopCamera();
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMsg(t('scan.cameraPermissionDenied'));
        } else {
          setErrorMsg(err instanceof Error ? err.message : t('scan.cameraNotSupported'));
        }
      }
    },
    [applyTrackState, handleBarcodeHit, stopCamera, t],
  );

  const handleSwitchLens = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (rearDevices.length < 2) return;
    const currentIdx = rearDevices.findIndex((d) => d.deviceId === activeDeviceId);
    const nextDevice = rearDevices[(currentIdx + 1) % rearDevices.length];
    if (nextDevice?.deviceId) {
      void startCamera(nextDevice.deviceId);
    }
  };

  const toggleTorch = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = !torchOn;
    desiredTorchRef.current = next;
    const ok = await applyTrackState({ torch: next });
    if (ok) {
      setTorchOn(next);
    } else {
      desiredTorchRef.current = torchOn;
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = cleanScannedBarcode(manualCode);
    if (!cleaned) return;
    setManualCode('');
    handleBarcodeHit(cleaned);
  };

  useEffect(() => {
    if (paused) stopCamera();
  }, [paused, stopCamera]);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const zoomPresets = zoomRange
    ? [1, 1.5, 2, 3].filter((z) => z >= zoomRange.min && z <= zoomRange.max)
    : [];

  return (
    <div className="space-y-3">
      <div
        onClick={(e) => void triggerTapToRefocus(e)}
        className="camera-viewport-surface relative overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-900 aspect-[4/3] select-none"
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

            {/* Top Right Camera Controls (Switch Lens + Torch) */}
            <div className="absolute right-3 top-3 flex items-center gap-1.5">
              {rearDevices.length > 1 && (
                <button
                  type="button"
                  onClick={handleSwitchLens}
                  className="flex items-center gap-1 rounded-full bg-zinc-950/75 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 border border-white/15 backdrop-blur-md transition hover:border-amber-400/60"
                >
                  <SwitchCamera className="h-3.5 w-3.5" />
                  {t('scan.switchLens')}
                </button>
              )}
              {torchSupported && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold backdrop-blur-md transition ${
                    torchOn
                      ? 'bg-amber-400 text-zinc-950'
                      : 'bg-zinc-950/75 text-zinc-200 border border-white/15'
                  }`}
                >
                  {torchOn ? <FlashlightOff className="h-3.5 w-3.5" /> : <Flashlight className="h-3.5 w-3.5" />}
                  {t('scan.torch')}
                </button>
              )}
            </div>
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
                      className={`rounded-lg px-2 py-1 font-mono text-xs font-bold transition ${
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
          <p className="text-[11px] text-zinc-500">{t('scan.zoomDistanceTip')}</p>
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
        onClick={() => (active ? stopCamera() : void startCamera())}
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

      {/* Manual Barcode Fallback (for torn, glossy, or unreadable stickers) */}
      <form
        onSubmit={handleManualSubmit}
        className="flex items-center gap-2 rounded-2xl border border-zinc-800/90 bg-zinc-900/60 p-2"
      >
        <Keyboard className="ml-1.5 h-4 w-4 shrink-0 text-zinc-500" />
        <input
          type="text"
          inputMode="numeric"
          value={manualCode}
          onChange={(e) => setManualCode(e.target.value)}
          placeholder={t('scan.manualBarcodePlaceholder')}
          className="min-w-0 flex-1 bg-transparent px-1 py-1 text-xs font-mono text-zinc-100 placeholder-zinc-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!cleanScannedBarcode(manualCode)}
          className="shrink-0 rounded-xl bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:bg-amber-500 hover:text-zinc-950 disabled:opacity-40"
        >
          {t('scan.manualBarcodeBtn')}
        </button>
      </form>
    </div>
  );
}
