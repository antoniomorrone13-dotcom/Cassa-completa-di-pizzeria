import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HTMLCanvasElementLuminanceSource,
  HybridBinarizer,
  MultiFormatReader,
} from '@zxing/library';
import { Camera, RefreshCw, ScanBarcode, X } from 'lucide-react';

interface CameraModalProps {
  isOpen: boolean;
  mode: 'barcode' | 'photo';
  title?: string;
  onClose: () => void;
  onScanBarcode?: (code: string) => void;
  onCapturePhoto?: (dataUrl: string) => void;
}

interface DetectedCamera {
  deviceId: string;
  label: string;
}

type BarcodeDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

export function CameraModal({
  isOpen,
  mode,
  title,
  onClose,
  onScanBarcode,
  onCapturePhoto,
}: CameraModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const hasScannedRef = useRef(false);

  const [cameras, setCameras] = useState<DetectedCamera[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [isStarting, setIsStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string>('');
  const [lastDebugHint, setLastDebugHint] = useState<string>('');

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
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
  }, []);

  const refreshCameraList = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.enumerateDevices
    ) {
      return [];
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label?.trim() || `Fotocamera ${idx + 1}`,
        }));
      setCameras(videoInputs);
      return videoInputs;
    } catch {
      return [];
    }
  }, []);

  const startCamera = useCallback(
    async (preferredDeviceId?: string) => {
      stopCamera();
      setCameraError('');
      setLastDebugHint('');
      hasScannedRef.current = false;

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraError(
          'Questo browser o contesto (es. collegamento non HTTPS) non espone la fotocamera (`mediaDevices`). Apri il sito in HTTPS e verifica i permessi fotocamera.'
        );
        return;
      }

      setIsStarting(true);
      try {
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

        const enumeratedList = await refreshCameraList();
        for (const dev of enumeratedList) {
          if (dev.deviceId && dev.deviceId !== preferredDeviceId) {
            candidates.push({
              video: { deviceId: { exact: dev.deviceId } },
              audio: false,
            });
          }
        }

        let stream: MediaStream | null = null;
        let lastErr: unknown = null;

        for (const constraints of candidates) {
          try {
            stream = await navigator.mediaDevices.getUserMedia(constraints);
            break;
          } catch (err) {
            lastErr = err;
            const errName = (err as { name?: string })?.name ?? '';
            if (
              errName === 'NotAllowedError' ||
              errName === 'PermissionDeniedError' ||
              errName === 'SecurityError'
            ) {
              break;
            }
          }
        }

        if (!stream) {
          throw lastErr ?? new Error('Nessuna fotocamera disponibile.');
        }

        streamRef.current = stream;

        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.muted = true;
          videoEl.playsInline = true;
          videoEl.setAttribute('playsinline', 'true');
          videoEl.setAttribute('muted', 'true');
          videoEl.srcObject = stream;
          try {
            await videoEl.play();
          } catch {
            // Autoplay fallback handled by playsInline + muted attributes
          }
        }

        const activeTrack = stream.getVideoTracks()[0];
        const activeDeviceId = activeTrack?.getSettings?.().deviceId;
        const foundList = await refreshCameraList();
        if (activeDeviceId && !preferredDeviceId) {
          setSelectedDeviceId(activeDeviceId);
        } else if (!preferredDeviceId && foundList.length > 0) {
          setSelectedDeviceId(foundList[0].deviceId);
        }
      } catch (err: unknown) {
        const name = (err as { name?: string })?.name ?? '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            'Accesso alla fotocamera negato. Consenti il permesso fotocamera nelle impostazioni del browser o del monitor e riprova.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError(
            'Nessuna fotocamera rilevata dal dispositivo. Collega la webcam/fotocamera al monitor o verifica che non sia disattivata.'
          );
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setCameraError(
            'La fotocamera è già occupata da un’altra applicazione. Chiudi altre app che usano la camera e riprova.'
          );
        } else {
          const msg = err instanceof Error ? err.message : 'Errore avvio fotocamera.';
          setCameraError(`Impossibile avviare la fotocamera: ${msg}`);
        }
      } finally {
        setIsStarting(false);
      }
    },
    [refreshCameraList, stopCamera]
  );

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }
    void startCamera(selectedDeviceId || undefined);
    return () => {
      stopCamera();
    };
    // Intentionally only restart on open/close or explicit device change handler
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || mode !== 'barcode' || cameraError || isStarting) return;

    const hints = new Map<DecodeHintType, unknown>();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
      BarcodeFormat.CODE_128,
      BarcodeFormat.CODE_39,
      BarcodeFormat.ITF,
      BarcodeFormat.QR_CODE,
    ]);
    hints.set(DecodeHintType.TRY_HARDER, true);

    const zxingReader = new MultiFormatReader();
    zxingReader.setHints(hints);

    let nativeDetector: BarcodeDetectorLike | null = null;
    const winWithBarcode = window as unknown as {
      BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
    };
    if (typeof winWithBarcode.BarcodeDetector === 'function') {
      try {
        nativeDetector = new winWithBarcode.BarcodeDetector({
          formats: [
            'ean_13',
            'ean_8',
            'upc_a',
            'upc_e',
            'code_128',
            'code_39',
            'itf',
            'qr_code',
          ],
        });
      } catch {
        nativeDetector = null;
      }
    }

    const rotatedCanvas = document.createElement('canvas');
    let tickCount = 0;
    let busy = false;
    const tick = async () => {
      if (busy || hasScannedRef.current) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2) return;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return;

      busy = true;
      try {
        const maxDim = 960;
        let tw = vw;
        let th = vh;
        if (tw > maxDim || th > maxDim) {
          if (tw >= th) {
            th = Math.max(1, Math.round((th * maxDim) / tw));
            tw = maxDim;
          } else {
            tw = Math.max(1, Math.round((tw * maxDim) / th));
            th = maxDim;
          }
        }
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, tw, th);

        let decoded: string | null = null;

        if (nativeDetector) {
          try {
            const matches = await nativeDetector.detect(canvas);
            const raw = matches.find((m) => m.rawValue && m.rawValue.trim())?.rawValue;
            if (raw) decoded = raw.trim();
          } catch {
            // Fall through to ZXing
          }
        }

        if (!decoded) {
          try {
            const luminanceSource = new HTMLCanvasElementLuminanceSource(canvas);
            const binaryBitmap = new BinaryBitmap(new HybridBinarizer(luminanceSource));
            const result = zxingReader.decode(binaryBitmap);
            const txt = result?.getText()?.trim();
            if (txt) decoded = txt;
          } catch {
            // No barcode found in current frame
          }
        }

        if (!decoded && tickCount % 2 === 1) {
          try {
            rotatedCanvas.width = th;
            rotatedCanvas.height = tw;
            const rctx = rotatedCanvas.getContext('2d', { willReadFrequently: true });
            if (rctx) {
              rctx.save();
              rctx.translate(th / 2, tw / 2);
              rctx.rotate(Math.PI / 2);
              rctx.drawImage(canvas, -tw / 2, -th / 2);
              rctx.restore();
              const luminanceSource = new HTMLCanvasElementLuminanceSource(rotatedCanvas);
              const binaryBitmap = new BinaryBitmap(new HybridBinarizer(luminanceSource));
              const result = zxingReader.decode(binaryBitmap);
              const txt = result?.getText()?.trim();
              if (txt) decoded = txt;
            }
          } catch {
            // Ignore rotated miss
          }
        }

        if (decoded && !hasScannedRef.current) {
          hasScannedRef.current = true;
          stopCamera();
          onScanBarcode?.(decoded);
          onClose();
        }
      } finally {
        tickCount += 1;
        busy = false;
      }
    };

    scanTimerRef.current = window.setInterval(() => {
      void tick();
    }, 160);

    return () => {
      if (scanTimerRef.current !== null) {
        window.clearInterval(scanTimerRef.current);
        scanTimerRef.current = null;
      }
    };
  }, [isOpen, mode, cameraError, isStarting, onClose, onScanBarcode, stopCamera]);

  if (!isOpen) return null;

  const handleCaptureSnapshot = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth || !video.videoHeight) {
      setLastDebugHint('Attendi che il flusso video sia attivo prima di scattare.');
      return;
    }

    const maxDim = 1200;
    let width = video.videoWidth;
    let height = video.videoHeight;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }

    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    stopCamera();
    onCapturePhoto?.(dataUrl);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-zinc-950/70 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopCamera();
          onClose();
        }
      }}
    >
      <div className="bg-white w-full sm:max-w-lg max-h-[92vh] sm:rounded-xl rounded-t-xl border border-zinc-200 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-200 bg-zinc-50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            {mode === 'barcode' ? (
              <ScanBarcode className="w-4 h-4 text-red-700 shrink-0" />
            ) : (
              <Camera className="w-4 h-4 text-red-700 shrink-0" />
            )}
            <h2
              id="camera-modal-title"
              className="font-display text-base sm:text-lg font-semibold text-zinc-900 truncate"
            >
              {title ||
                (mode === 'barcode'
                  ? 'Scansiona codice a barre con fotocamera'
                  : 'Scatta foto con fotocamera')}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Chiudi fotocamera"
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/70 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {cameras.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Seleziona fotocamera"
                value={selectedDeviceId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedDeviceId(nextId);
                  void startCamera(nextId);
                }}
                className="flex-1 min-w-[180px] rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-900 focus:border-red-700 focus:outline-none"
              >
                {cameras.map((cam) => (
                  <option key={cam.deviceId} value={cam.deviceId}>
                    {cam.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void startCamera(selectedDeviceId || undefined)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-800 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>Rileva</span>
              </button>
            </div>
          )}

          {cameraError ? (
            <div className="rounded-xl border border-red-300 bg-red-50 p-4 space-y-3 text-xs text-red-900">
              <p className="font-semibold">{cameraError}</p>
              <button
                type="button"
                onClick={() => void startCamera(selectedDeviceId || undefined)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>Riprova rilevamento fotocamera</span>
              </button>
            </div>
          ) : (
            <div className="relative rounded-xl overflow-hidden border border-zinc-300 bg-zinc-900 aspect-video flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              {isStarting && (
                <div className="absolute inset-0 bg-zinc-950/60 flex items-center justify-center text-xs font-medium text-white">
                  Attivazione fotocamera...
                </div>
              )}
              {mode === 'barcode' && !isStarting && (
                <div className="pointer-events-none absolute inset-x-8 top-1/2 -translate-y-1/2 h-20 border-2 border-red-500 rounded-lg" />
              )}
            </div>
          )}

          <canvas ref={canvasRef} className="hidden" />

          {mode === 'barcode' && !cameraError && (
            <p className="text-xs text-zinc-600 text-center">
              Inquadra il codice a barre stampato sullo scontrino della comanda per leggere numero e importo.
            </p>
          )}
          {lastDebugHint && (
            <p className="text-xs text-amber-800 text-center">{lastDebugHint}</p>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-zinc-200 bg-zinc-50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="px-4 py-2 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-xs font-semibold text-zinc-700"
          >
            Chiudi
          </button>
          {mode === 'photo' && !cameraError && (
            <button
              type="button"
              onClick={handleCaptureSnapshot}
              disabled={isStarting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 disabled:bg-zinc-400 text-white text-xs font-semibold"
            >
              <Camera className="w-3.5 h-3.5 shrink-0" />
              <span>Scatta foto</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
