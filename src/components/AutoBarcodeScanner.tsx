import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HTMLCanvasElementLuminanceSource,
  HybridBinarizer,
  MultiFormatReader,
} from '@zxing/library';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  ReceiptText,
  RefreshCw,
  ScanBarcode,
  Search,
} from 'lucide-react';
import { Product } from '../types/pos';
import { formatCurrency } from '../utils/posCalculations';
import { playScanBeep } from '../utils/posSound';

export interface BarcodeResolveOutcome {
  handled: boolean;
  feedbackType?: 'found' | 'unknown';
  title?: string;
  subtitle?: string;
  openRegisterModal?: boolean;
}

interface AutoBarcodeScannerProps {
  active: boolean;
  products: Product[];
  onProductFound: (product: Product) => void;
  onResolveUnknownBarcode?: (code: string) => Promise<BarcodeResolveOutcome>;
  onUnknownBarcode: (code: string) => void;
  onOpenScaleOcr?: () => void;
}

interface ScanFeedback {
  type: 'found' | 'unknown' | 'loading';
  title: string;
  subtitle: string;
}

interface NativeDetectedBarcode {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<NativeDetectedBarcode[]>;
}

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

const TARGET_NATIVE_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'itf',
  'qr_code',
];

const ZXING_HINTS = new Map<DecodeHintType, unknown>([
  [
    DecodeHintType.POSSIBLE_FORMATS,
    [
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
      BarcodeFormat.CODE_128,
      BarcodeFormat.CODE_39,
      BarcodeFormat.ITF,
      BarcodeFormat.QR_CODE,
    ],
  ],
  [DecodeHintType.TRY_HARDER, true],
]);

function extractScannerChar(e: KeyboardEvent): string | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;

  if (typeof e.key === 'string' && e.key.length === 1) {
    return e.key;
  }

  // Android WebView / Chromium often sends e.key === 'Unidentified' for external USB HID readers
  const code = e.code || '';
  if (code.startsWith('Digit') && code.length === 6) {
    return code.slice(5);
  }
  if (code.startsWith('Numpad') && code.length === 7 && /\d/.test(code[6])) {
    return code[6];
  }
  if (code.startsWith('Key') && code.length === 4) {
    const ch = code.slice(3);
    return e.shiftKey ? ch.toUpperCase() : ch.toLowerCase();
  }
  if (code === 'Minus' || code === 'NumpadSubtract') return '-';
  if (code === 'Period' || code === 'NumpadDecimal') return '.';
  if (code === 'Slash' || code === 'NumpadDivide') return '/';

  const keyCode = e.keyCode || e.which;
  if (keyCode >= 48 && keyCode <= 57) {
    return String.fromCharCode(keyCode);
  }
  if (keyCode >= 96 && keyCode <= 105) {
    return String.fromCharCode(keyCode - 48);
  }
  if (keyCode >= 65 && keyCode <= 90) {
    const ch = String.fromCharCode(keyCode);
    return e.shiftKey ? ch : ch.toLowerCase();
  }
  if (keyCode === 189 || keyCode === 109) return '-';

  return null;
}

async function openBestCameraStream(preferredDeviceId?: string): Promise<{
  stream: MediaStream;
  devices: MediaDeviceInfo[];
}> {
  const candidates: MediaStreamConstraints[] = [];

  if (preferredDeviceId) {
    candidates.push({
      video: {
        deviceId: { exact: preferredDeviceId },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });
    candidates.push({
      video: { deviceId: { exact: preferredDeviceId } },
      audio: false,
    });
  }

  candidates.push({
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
    audio: false,
  });

  candidates.push({
    video: {
      width: { ideal: 640 },
      height: { ideal: 480 },
    },
    audio: false,
  });

  candidates.push({
    video: true,
    audio: false,
  });

  let enumerated: MediaDeviceInfo[] = [];
  if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      enumerated = all.filter((d) => d.kind === 'videoinput');
      for (const dev of enumerated) {
        if (dev.deviceId && dev.deviceId !== preferredDeviceId) {
          candidates.push({
            video: { deviceId: { exact: dev.deviceId } },
            audio: false,
          });
        }
      }
    } catch {
      // ignore enumeration failures before permission grant
    }
  }

  let lastError: unknown = null;
  for (const constraints of candidates) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
        try {
          const refreshed = await navigator.mediaDevices.enumerateDevices();
          enumerated = refreshed.filter((d) => d.kind === 'videoinput' && Boolean(d.deviceId));
        } catch {
          // keep prior list
        }
      }
      return { stream, devices: enumerated };
    } catch (err) {
      lastError = err;
      const errName = err instanceof Error ? err.name : '';
      // If user explicitly blocked permission or non-secure origin, stop cascading immediately
      if (
        errName === 'NotAllowedError' ||
        errName === 'PermissionDeniedError' ||
        errName === 'SecurityError'
      ) {
        throw err;
      }
    }
  }

  throw lastError ?? new Error('NotFoundError');
}

async function applyContinuousFocus(stream: MediaStream) {
  try {
    const track = stream.getVideoTracks()[0];
    if (!track || typeof track.getCapabilities !== 'function') return;
    const caps = track.getCapabilities() as MediaTrackCapabilities & {
      focusMode?: string[];
    };
    if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
      await track.applyConstraints({
        advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
      });
    }
  } catch {
    // ignore unsupported focus constraints
  }
}

export const AutoBarcodeScanner: React.FC<AutoBarcodeScannerProps> = ({
  active,
  products,
  onProductFound,
  onResolveUnknownBarcode,
  onUnknownBarcode,
  onOpenScaleOcr,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotatedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafTimerRef = useRef<number | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const inFlightLookupRef = useRef<string | null>(null);
  const feedbackTimeoutRef = useRef<number | null>(null);

  const productsRef = useRef<Product[]>(products);
  const onProductFoundRef = useRef(onProductFound);
  const onResolveUnknownBarcodeRef = useRef(onResolveUnknownBarcode);
  const onUnknownBarcodeRef = useRef(onUnknownBarcode);

  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  useEffect(() => {
    onProductFoundRef.current = onProductFound;
  }, [onProductFound]);

  useEffect(() => {
    onResolveUnknownBarcodeRef.current = onResolveUnknownBarcode;
  }, [onResolveUnknownBarcode]);

  useEffect(() => {
    onUnknownBarcodeRef.current = onUnknownBarcode;
  }, [onUnknownBarcode]);

  const [autoEnabled, setAutoEnabled] = useState<boolean>(true);
  const [retryTick, setRetryTick] = useState<number>(0);
  const [expandedPreview, setExpandedPreview] = useState<boolean>(false);
  const [cameraReady, setCameraReady] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | undefined>(undefined);
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null);
  const [showManualInput, setShowManualInput] = useState<boolean>(false);
  const [manualCode, setManualCode] = useState<string>('');

  const stopScanner = useCallback(() => {
    if (rafTimerRef.current !== null) {
      window.clearTimeout(rafTimerRef.current);
      rafTimerRef.current = null;
    }

    if (streamRef.current) {
      try {
        streamRef.current.getTracks().forEach((t) => t.stop());
      } catch {
        // ignore
      }
      streamRef.current = null;
    }

    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }

    setCameraReady(false);
  }, []);

  const showTemporaryFeedback = useCallback((nextFeedback: ScanFeedback) => {
    setFeedback(nextFeedback);
    if (feedbackTimeoutRef.current !== null) {
      window.clearTimeout(feedbackTimeoutRef.current);
    }
    feedbackTimeoutRef.current = window.setTimeout(() => {
      setFeedback(null);
      feedbackTimeoutRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimeoutRef.current !== null) {
        window.clearTimeout(feedbackTimeoutRef.current);
      }
    };
  }, []);

  const processBarcode = useCallback(
    async (rawCode: string, bypassCooldown: boolean = false) => {
      const code = rawCode.trim();
      if (!code) return;

      const normalizedCode = code.toLowerCase();
      if (inFlightLookupRef.current === normalizedCode) {
        return;
      }

      const now = Date.now();
      if (!bypassCooldown) {
        const isSameCode =
          lastScanRef.current.code.toLowerCase() === normalizedCode;
        const elapsed = now - lastScanRef.current.at;
        if ((isSameCode && elapsed < 2000) || (!isSameCode && elapsed < 750)) {
          return;
        }
      }
      lastScanRef.current = { code, at: now };

      const compactCode = code.replace(/[\s-]+/g, '').toLowerCase();
      const existing = productsRef.current.find((p) => {
        const b = p.barcode?.trim().toLowerCase();
        if (!b) return false;
        return b === normalizedCode || b.replace(/[\s-]+/g, '') === compactCode;
      });

      if (existing) {
        playScanBeep(true);
        onProductFoundRef.current(existing);
        showTemporaryFeedback({
          type: 'found',
          title: existing.name,
          subtitle:
            existing.unit === 'pz'
              ? `Aggiunto (+1 pz) · ${formatCurrency(existing.price)}`
              : `Inserisci peso · ${formatCurrency(existing.price)}/kg`,
        });
        return;
      }

      if (onResolveUnknownBarcodeRef.current) {
        inFlightLookupRef.current = normalizedCode;
        setFeedback({
          type: 'loading',
          title: `Codice ${code}`,
          subtitle: 'Verifica codice a barre...',
        });

        try {
          const outcome = await onResolveUnknownBarcodeRef.current(code);
          lastScanRef.current = { code, at: Date.now() };
          if (outcome.handled) {
            const isFound = outcome.feedbackType === 'found';
            playScanBeep(isFound);
            showTemporaryFeedback({
              type: isFound ? 'found' : 'unknown',
              title: outcome.title || `Codice ${code}`,
              subtitle: outcome.subtitle || '',
            });
            if (outcome.openRegisterModal) {
              onUnknownBarcodeRef.current(code);
            }
            return;
          }
        } catch {
          // Fall through to unknown product registration if lookup failed unexpectedly
        } finally {
          if (inFlightLookupRef.current === normalizedCode) {
            inFlightLookupRef.current = null;
          }
        }
      }

      playScanBeep(false);
      showTemporaryFeedback({
        type: 'unknown',
        title: `Codice ${code}`,
        subtitle: 'Nuovo articolo — assegna nome e cartella',
      });
      onUnknownBarcodeRef.current(code);
    },
    [showTemporaryFeedback]
  );

  // Automatic high-speed camera lifecycle (Native BarcodeDetector + fast ZXing fallback)
  useEffect(() => {
    if (!active || !autoEnabled) {
      stopScanner();
      return;
    }

    let cancelled = false;

    async function startCamera() {
      setCameraError(null);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        if (!cancelled) {
          setCameraReady(false);
          setCameraError('Fotocamera non supportata');
        }
        return;
      }

      const videoElem = videoRef.current;
      if (!videoElem) return;

      // Ensure muted + playsInline for Android 8.1 WebView autoplay compatibility
      videoElem.muted = true;
      videoElem.playsInline = true;
      videoElem.setAttribute('playsinline', 'true');
      videoElem.setAttribute('muted', 'true');

      try {
        // Open best available camera stream using full fallback cascade
        const { stream, devices: videoDevices } = await openBestCameraStream(
          selectedDeviceId
        );

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoDevices.length > 0) {
          setDevices(videoDevices);
        }
        await applyContinuousFocus(stream);

        // Check if hardware-accelerated native BarcodeDetector is available
        const DetectorCtor = (
          window as unknown as {
            BarcodeDetector?: NativeBarcodeDetectorConstructor;
          }
        ).BarcodeDetector;

        let nativeDetector: NativeBarcodeDetector | null = null;
        if (DetectorCtor) {
          try {
            if (typeof DetectorCtor.getSupportedFormats === 'function') {
              const supported = await DetectorCtor.getSupportedFormats();
              const valid = TARGET_NATIVE_FORMATS.filter((f) =>
                supported.includes(f)
              );
              if (valid.length > 0) {
                nativeDetector = new DetectorCtor({ formats: valid });
              }
            } else {
              nativeDetector = new DetectorCtor({ formats: TARGET_NATIVE_FORMATS });
            }
          } catch {
            nativeDetector = null;
          }
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        if (nativeDetector) {
          // Even when BarcodeDetector exists, never trust it exclusively (many Android WebViews return [])
          // We run BarcodeDetector first and always fall back to ZXing canvas decoding if nothing is found.
        }

        videoElem.srcObject = stream;
        await videoElem.play().catch(() => {});

        if (cancelled) return;
        setCameraReady(true);

        if (!scanCanvasRef.current) {
          scanCanvasRef.current = document.createElement('canvas');
        }
        if (!rotatedCanvasRef.current) {
          rotatedCanvasRef.current = document.createElement('canvas');
        }

        const zxingReader = new MultiFormatReader();
        zxingReader.setHints(ZXING_HINTS);
        let tickCount = 0;

        const decodeCanvas = (canvas: HTMLCanvasElement): string | null => {
          try {
            const luminanceSource = new HTMLCanvasElementLuminanceSource(canvas);
            const binaryBitmap = new BinaryBitmap(new HybridBinarizer(luminanceSource));
            const result = zxingReader.decode(binaryBitmap);
            const txt = result?.getText()?.trim();
            return txt || null;
          } catch {
            return null;
          }
        };

        const scanLoop = async () => {
          if (cancelled) return;

          if (videoElem.readyState >= 2 && videoElem.videoWidth > 0 && videoElem.videoHeight > 0) {
            const canvas = scanCanvasRef.current!;
            const maxDim = 960;
            let targetW = videoElem.videoWidth;
            let targetH = videoElem.videoHeight;
            if (targetW > maxDim || targetH > maxDim) {
              if (targetW >= targetH) {
                targetH = Math.max(1, Math.round((targetH * maxDim) / targetW));
                targetW = maxDim;
              } else {
                targetW = Math.max(1, Math.round((targetW * maxDim) / targetH));
                targetH = maxDim;
              }
            }

            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(videoElem, 0, 0, targetW, targetH);

              let decoded: string | null = null;

              if (nativeDetector) {
                try {
                  const barcodes = await nativeDetector.detect(canvas);
                  const first = barcodes.find((b) => Boolean(b.rawValue?.trim()));
                  if (first?.rawValue) {
                    decoded = first.rawValue.trim();
                  }
                } catch {
                  // Fall back silently to ZXing
                }
              }

              if (!decoded) {
                decoded = decodeCanvas(canvas);
              }

              // Every 2nd miss, check 90-degree rotated frame for vertical 1D barcodes
              if (!decoded && tickCount % 2 === 1) {
                const rotCanvas = rotatedCanvasRef.current!;
                if (rotCanvas.width !== targetH || rotCanvas.height !== targetW) {
                  rotCanvas.width = targetH;
                  rotCanvas.height = targetW;
                }
                const rotCtx = rotCanvas.getContext('2d', { willReadFrequently: true });
                if (rotCtx) {
                  rotCtx.save();
                  rotCtx.translate(targetH / 2, targetW / 2);
                  rotCtx.rotate(Math.PI / 2);
                  rotCtx.drawImage(canvas, -targetW / 2, -targetH / 2);
                  rotCtx.restore();
                  decoded = decodeCanvas(rotCanvas);
                }
              }

              if (!cancelled && decoded) {
                processBarcode(decoded, false);
              }
            }
          }

          tickCount += 1;
          if (!cancelled) {
            rafTimerRef.current = window.setTimeout(scanLoop, 120);
          }
        };

        rafTimerRef.current = window.setTimeout(scanLoop, 90);
      } catch (err) {
        if (cancelled) return;
        setCameraReady(false);
        const message =
          err instanceof Error ? err.message : typeof err === 'string' ? err : '';
        const errName = err instanceof Error ? err.name : '';
        if (
          errName === 'NotAllowedError' ||
          errName === 'PermissionDeniedError' ||
          errName === 'SecurityError' ||
          message.toLowerCase().includes('permission') ||
          message.toLowerCase().includes('notallowed')
        ) {
          setCameraError('Permesso cam negato');
        } else if (
          errName === 'NotReadableError' ||
          errName === 'TrackStartError'
        ) {
          setCameraError('Cam occupata');
        } else {
          setCameraError('Nessuna cam');
          // Auto-open quick manual/USB input when monitor has no camera hardware
          setShowManualInput(true);
        }
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      stopScanner();
    };
  }, [active, autoEnabled, retryTick, selectedDeviceId, processBarcode, stopScanner]);

  // Automatic USB / Bluetooth keyboard-wedge barcode scanner listener
  useEffect(() => {
    if (!active) return;

    let buffer = '';
    let lastKeyTime = 0;
    let idleTimer: number | null = null;

    const clearBufferLater = () => {
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
      }
      idleTimer = window.setTimeout(() => {
        buffer = '';
        idleTimer = null;
      }, 450);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      // Skip pure modifier keys without clearing buffered characters
      if (
        e.key === 'Shift' ||
        e.key === 'Control' ||
        e.key === 'Alt' ||
        e.key === 'Meta' ||
        e.key === 'CapsLock' ||
        e.key === 'Process' ||
        e.key === 'Dead'
      ) {
        return;
      }

      const now = Date.now();
      if (now - lastKeyTime > 400) {
        buffer = '';
      }
      lastKeyTime = now;

      if (e.key === 'Enter' || e.key === 'Tab') {
        if (buffer.length >= 4) {
          e.preventDefault();
          e.stopPropagation();
          const scanned = buffer;
          buffer = '';
          if (idleTimer !== null) {
            window.clearTimeout(idleTimer);
            idleTimer = null;
          }
          processBarcode(scanned, false);
        } else {
          buffer = '';
        }
        return;
      }

      const char = extractScannerChar(e);
      if (char) {
        buffer += char;
        clearBufferLater();
      }
    };

    // Use capture phase so a focused button in the POS does not swallow Enter/Tab from USB scanners
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
      }
    };
  }, [active, processBarcode]);

  const handleSwitchCamera = () => {
    if (devices.length < 2) return;
    const idx = devices.findIndex((d) => d.deviceId === selectedDeviceId);
    const next = devices[(idx + 1) % devices.length];
    setSelectedDeviceId(next.deviceId);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    const code = manualCode.trim();
    setManualCode('');
    processBarcode(code, true);
  };

  return (
    <div className="bg-white border border-stone-200 rounded-xl p-2 flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        {/* Live camera viewfinder */}
        <div
          className={`relative rounded-lg overflow-hidden bg-stone-950 border border-stone-800 shrink-0 flex items-center justify-center transition-all ${
            expandedPreview
              ? 'w-40 h-28 sm:w-48 sm:h-32'
              : 'w-20 h-14 sm:w-24 sm:h-16'
          }`}
        >
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`w-full h-full object-cover ${
              autoEnabled && !cameraError ? 'block' : 'hidden'
            }`}
          />

          {autoEnabled && !cameraError ? (
            <>
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-2">
                <div className="w-full h-full relative">
                  <span className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-orange-400 rounded-tl-sm" />
                  <span className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-orange-400 rounded-tr-sm" />
                  <span className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-orange-400 rounded-bl-sm" />
                  <span className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-orange-400 rounded-br-sm" />
                  <div className="absolute left-1.5 right-1.5 top-1/2 -translate-y-1/2 h-[1.5px] bg-orange-400/80" />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExpandedPreview((v) => !v)}
                aria-label={expandedPreview ? 'Riduci anteprima camera' : 'Ingrandisci anteprima camera'}
                className="absolute bottom-1 right-1 w-5 h-5 rounded-md bg-stone-900/75 hover:bg-stone-900 text-white flex items-center justify-center"
              >
                {expandedPreview ? (
                  <Minimize2 className="w-3 h-3" />
                ) : (
                  <Maximize2 className="w-3 h-3" />
                )}
              </button>
            </>
          ) : (
            <div className="text-center px-1">
              {autoEnabled ? (
                <CameraOff className="w-4 h-4 text-stone-500 mx-auto" />
              ) : (
                <Camera className="w-4 h-4 text-stone-500 mx-auto" />
              )}
              <span className="block text-[9px] text-stone-400 font-semibold mt-0.5 leading-tight">
                {autoEnabled ? 'No cam' : 'Pausa'}
              </span>
            </div>
          )}
        </div>

        {/* Status / Feedback */}
        <div className="min-w-0 flex-1">
          {feedback ? (
            <div className="flex items-start gap-1.5">
              {feedback.type === 'loading' ? (
                <Loader2 className="w-4 h-4 shrink-0 mt-0.5 text-orange-700 animate-spin" />
              ) : (
                <CheckCircle2
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    feedback.type === 'found' ? 'text-emerald-700' : 'text-orange-700'
                  }`}
                />
              )}
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-stone-900 truncate">
                  {feedback.title}
                </p>
                <p
                  className={`text-[11px] font-semibold truncate ${
                    feedback.type === 'found'
                      ? 'text-emerald-700'
                      : 'text-orange-700'
                  }`}
                >
                  {feedback.subtitle}
                </p>
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-1">
                <ScanBarcode className="w-3.5 h-3.5 text-orange-700 shrink-0" />
                <span className="text-[11px] font-extrabold text-stone-900 truncate">
                  {autoEnabled && !cameraError
                    ? cameraReady
                      ? 'Scansione Attiva'
                      : 'Avvio cam...'
                    : cameraError
                    ? `${cameraError} · USB attivo`
                    : 'USB / Manuale attivo'}
                </span>
              </div>
              <p className="text-[10px] text-stone-500 mt-0.5 truncate">
                {autoEnabled && !cameraError
                  ? 'Inquadra barcode o usa lettore USB'
                  : 'Usa lettore USB o digita EAN/comanda'}
              </p>
            </div>
          )}
        </div>

        {/* Compact Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {devices.length > 1 && autoEnabled && !cameraError && (
            <button
              type="button"
              onClick={handleSwitchCamera}
              title="Cambia fotocamera"
              aria-label="Cambia fotocamera"
              className="w-9 h-9 rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-700 flex items-center justify-center active:scale-95 transition-all"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          )}

          {cameraError && autoEnabled ? (
            <button
              type="button"
              onClick={() => setRetryTick((t) => t + 1)}
              title="Riprova fotocamera"
              className="h-9 px-2.5 rounded-xl border border-orange-700 bg-orange-700 hover:bg-orange-800 text-white text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Riprova</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAutoEnabled((v) => !v)}
              title={autoEnabled ? 'Metti in pausa fotocamera' : 'Attiva scansione automatica'}
              aria-label={autoEnabled ? 'Pausa scansione' : 'Avvia scansione'}
              className={`h-9 px-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 active:scale-95 transition-all ${
                autoEnabled
                  ? 'border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-700'
                  : 'border-orange-700 bg-orange-700 hover:bg-orange-800 text-white'
              }`}
            >
              {autoEnabled ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Pausa</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Attiva</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowManualInput((v) => !v)}
            title="Inserisci codice manualmente"
            aria-label="Inserisci codice manualmente"
            className={`h-9 px-2.5 rounded-xl border text-xs font-bold flex items-center gap-1 active:scale-95 transition-all ${
              showManualInput
                ? 'border-stone-900 bg-stone-900 text-white'
                : 'border-stone-200 bg-white hover:bg-stone-100 text-stone-700'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">EAN</span>
          </button>

          {onOpenScaleOcr && (
            <button
              type="button"
              onClick={onOpenScaleOcr}
              title="Fotografa scontrino bilancia per estrarre le singole righe"
              aria-label="Leggi righe scontrino bilancia da foto"
              className="h-9 px-2.5 rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-100 text-orange-800 text-xs font-extrabold flex items-center gap-1.5 active:scale-95 transition-all whitespace-nowrap"
            >
              <ReceiptText className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Foto Righe</span>
            </button>
          )}
        </div>
      </div>

      {/* Optional compact manual barcode entry */}
      {showManualInput && (
        <form onSubmit={handleManualSubmit} className="flex items-center gap-2 pt-1">
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="Digita EAN, bilancia (es. 2000000004129) o N° comanda..."
            className="flex-1 h-10 px-3 rounded-xl border border-stone-300 font-mono-num text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
          />
          <button
            type="submit"
            disabled={!manualCode.trim()}
            className="h-10 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white text-xs font-bold shrink-0"
          >
            Verifica
          </button>
        </form>
      )}
    </div>
  );
};
