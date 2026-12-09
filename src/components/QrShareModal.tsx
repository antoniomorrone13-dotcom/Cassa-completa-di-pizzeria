import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  QrCode,
  RotateCcw,
  Share2,
  X,
} from 'lucide-react';
import {
  APP_TITLE,
  BRAND_ADDRESS,
  BRAND_NAME,
  BRAND_PHONE,
  PUBLIC_SHARED_URL,
  QR_URL_STORAGE_KEY,
} from '../data/menuData';

interface QrShareModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function isLocalhostUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return lower.includes('localhost') || lower.includes('127.0.0.1');
}

function isDevPreviewUrl(url: string): boolean {
  return url.toLowerCase().includes('://ais-dev-');
}

function isSharedPreviewProxyUrl(url: string): boolean {
  return url.toLowerCase().includes('://ais-pre-');
}

function isPreviewOrInternalUrl(url: string): boolean {
  return isLocalhostUrl(url) || isDevPreviewUrl(url) || isSharedPreviewProxyUrl(url);
}

function ensureQrClientUrl(raw: string): string {
  if (!raw) return raw;
  try {
    const parsed = new URL(raw);
    parsed.searchParams.set('app', 'listino');
    parsed.searchParams.set('qr', '1');
    return parsed.toString();
  } catch {
    return raw;
  }
}

function toPublicClientUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return ensureQrClientUrl(PUBLIC_SHARED_URL);

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  if (isLocalhostUrl(withProtocol)) {
    return ensureQrClientUrl(PUBLIC_SHARED_URL);
  }

  if (isDevPreviewUrl(withProtocol)) {
    return ensureQrClientUrl(withProtocol.replace(/:\/\/ais-dev-/i, '://ais-pre-'));
  }

  return ensureQrClientUrl(withProtocol);
}

function getCurrentPagePublicUrl(): string {
  if (typeof window === 'undefined') return ensureQrClientUrl(PUBLIC_SHARED_URL);
  return toPublicClientUrl(window.location.origin);
}

function loadInitialShareUrl(): string {
  const currentOrigin = getCurrentPagePublicUrl();
  if (typeof window === 'undefined') return currentOrigin;

  // If the user opened the app from an actual deployed/public domain (not ais-dev/ais-pre/localhost),
  // always prefer that live public URL directly.
  if (!isPreviewOrInternalUrl(window.location.origin)) {
    return ensureQrClientUrl(window.location.origin);
  }

  try {
    const saved = window.localStorage.getItem(QR_URL_STORAGE_KEY);
    if (saved && saved.trim()) {
      const normalized = toPublicClientUrl(saved);
      if (!isPreviewOrInternalUrl(normalized)) {
        return normalized;
      }
    }
  } catch {
    // Ignore storage read errors
  }

  return currentOrigin;
}

function normalizeManualUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return ensureQrClientUrl(withProto);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function QrShareModal({ isOpen, onClose }: QrShareModalProps) {
  const [shareUrl, setShareUrl] = useState<string>(loadInitialShareUrl);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const normalizedUrl = useMemo(() => normalizeManualUrl(shareUrl), [shareUrl]);
  const isValidHttpUrl = useMemo(() => {
    if (!normalizedUrl) return false;
    try {
      const parsed = new URL(normalizedUrl);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, [normalizedUrl]);

  const urlIsInternalDev = useMemo(
    () => (normalizedUrl ? isLocalhostUrl(normalizedUrl) || isDevPreviewUrl(normalizedUrl) : false),
    [normalizedUrl]
  );

  const urlIsPreviewProxy = useMemo(
    () => (normalizedUrl ? isSharedPreviewProxyUrl(normalizedUrl) : false),
    [normalizedUrl]
  );

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(() => {
    try {
      if (isValidHttpUrl && !urlIsInternalDev) {
        window.localStorage.setItem(QR_URL_STORAGE_KEY, normalizedUrl);
      }
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [isValidHttpUrl, urlIsInternalDev, normalizedUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    if (!isValidHttpUrl) {
      setQrDataUrl('');
      setQrError(
        normalizedUrl
          ? 'Inserisci un indirizzo web completo valido (es. https://...)'
          : ''
      );
      return;
    }

    let cancelled = false;
    QRCode.toDataURL(normalizedUrl, {
      width: 480,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#18181B',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
          setQrError('');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrError('Impossibile generare il QR code per questo collegamento.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, isValidHttpUrl, normalizedUrl]);

  if (!isOpen) return null;

  const handleCopyUrl = async () => {
    if (!normalizedUrl) return;
    try {
      await navigator.clipboard.writeText(normalizedUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore clipboard failure gracefully
    }
  };

  const handleNativeShare = async () => {
    if (!isValidHttpUrl || !canNativeShare) return;
    try {
      await navigator.share({
        title: APP_TITLE,
        text: `Sfoglia il ${APP_TITLE} (${BRAND_NAME} - ${BRAND_ADDRESS})`,
        url: normalizedUrl,
      });
    } catch {
      // Ignore user cancellation gracefully
    }
  };

  const handleRestoreDefaultUrl = () => {
    const restored = getCurrentPagePublicUrl();
    setShareUrl(restored);
    try {
      window.localStorage.setItem(QR_URL_STORAGE_KEY, restored);
    } catch {
      // Ignore storage quota errors gracefully
    }
  };

  const handleDownloadPng = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = 'qr-listino-morrone-cosimo.png';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadPoster = () => {
    if (!qrDataUrl || !isValidHttpUrl) return;
    const safeTitle = escapeHtml(APP_TITLE);
    const safeBrand = escapeHtml(BRAND_NAME);
    const safeAddress = escapeHtml(BRAND_ADDRESS);
    const safePhone = escapeHtml(BRAND_PHONE);
    const safeUrl = escapeHtml(normalizedUrl);

    const posterHtml = `<!doctype html>
<html lang="it">
<head>
  <meta charset="UTF-8" />
  <title>Locandina QR - ${safeTitle}</title>
  <style>
    @page { size: A5 portrait; margin: 12mm; }
    body {
      font-family: system-ui, -apple-system, sans-serif;
      color: #18181B;
      text-align: center;
      padding: 24px;
      margin: 0 auto;
      max-width: 440px;
    }
    .card {
      border: 2px solid #18181B;
      border-radius: 16px;
      padding: 28px 20px;
    }
    h1 { font-size: 22px; margin: 0 0 6px; }
    .sub { font-size: 14px; color: #52525B; margin: 0 0 18px; }
    img { width: 260px; height: 260px; display: block; margin: 0 auto 18px; }
    .cta { font-size: 16px; font-weight: 700; color: #B91C1C; margin-bottom: 10px; }
    .url {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      color: #27272A;
      word-break: break-all;
      background: #F4F4F5;
      padding: 6px 10px;
      border-radius: 6px;
      margin: 0 auto 12px;
    }
    .info { font-size: 13px; color: #3F3F46; line-height: 1.5; }
    .btn { margin-top: 18px; padding: 10px 18px; font-size: 14px; cursor: pointer; }
    @media print { .btn { display: none; } }
  </style>
</head>
<body>
  <div class="card">
    <h1>${safeTitle}</h1>
    <p class="sub">${safeBrand}</p>
    <img src="${qrDataUrl}" alt="QR Code Menu" />
    <div class="cta">Inquadra il QR Code per sfogliare il listino e ordinare</div>
    <div class="url">${safeUrl}</div>
    <div class="info">
      <div>${safeAddress}</div>
      <div>Tel e WhatsApp: <strong>${safePhone}</strong></div>
    </div>
  </div>
  <button class="btn" onclick="window.print()">Stampa Locandina QR</button>
</body>
</html>`;
    const blob = new Blob([posterHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'locandina-qr-morrone-cosimo.html';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const whatsappShareText = encodeURIComponent(
    `Ecco il link al ${APP_TITLE} (${BRAND_NAME} - ${BRAND_ADDRESS}): ${normalizedUrl}`
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-zinc-950/50 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full sm:max-w-md max-h-[92vh] sm:rounded-xl rounded-t-xl border border-zinc-200 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-zinc-200">
          <div className="flex items-center gap-2.5 min-w-0">
            <QrCode className="w-5 h-5 text-red-700 shrink-0" />
            <div className="min-w-0">
              <h2
                id="qr-modal-title"
                className="font-display text-lg font-semibold text-zinc-900 truncate"
              >
                QR Code e Link Clienti
              </h2>
              <p className="text-xs text-zinc-500 truncate">{BRAND_NAME}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi QR Code"
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 min-h-0 p-5 space-y-4">
          {/* QR Card Preview */}
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-5 flex flex-col items-center text-center space-y-3">
            {qrDataUrl ? (
              <div className="p-3 bg-white rounded-xl border border-zinc-200 shadow-xs">
                <img
                  src={qrDataUrl}
                  alt={`QR Code per ${APP_TITLE}`}
                  className="w-52 h-52 object-contain"
                />
              </div>
            ) : (
              <div className="w-52 h-52 rounded-xl border border-dashed border-zinc-300 bg-white flex items-center justify-center text-xs text-zinc-500 p-4">
                {qrError || 'Inserisci un link valido per generare il QR code'}
              </div>
            )}
            <div className="space-y-0.5">
              <p className="font-display text-sm font-semibold text-zinc-900">{APP_TITLE}</p>
              <p className="text-xs text-zinc-600">{BRAND_ADDRESS}</p>
              <p className="text-xs font-mono text-zinc-700">Tel / WhatsApp: {BRAND_PHONE}</p>
            </div>
          </div>

          {/* URL Status Banner */}
          {urlIsInternalDev ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2 text-xs text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  Questo indirizzo è di anteprima interna e non è apribile da altri telefoni.
                </span>
              </div>
              <button
                type="button"
                onClick={handleRestoreDefaultUrl}
                className="px-2.5 py-1 rounded bg-amber-900 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Ripristina
              </button>
            </div>
          ) : urlIsPreviewProxy ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-1.5 text-xs text-amber-950">
              <div className="flex items-start gap-2 font-semibold">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>Link di anteprima condivisa (può richiedere accesso Google)</span>
              </div>
              <p className="leading-relaxed text-amber-900 pl-6">
                Per farlo aprire da qualsiasi telefono senza login, usa l’indirizzo finale ottenuto con <strong>Deploy / Cloud Run</strong> e incollalo qui sotto, oppure apri direttamente il menu dal link distribuito.
              </p>
            </div>
          ) : isValidHttpUrl ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 flex items-start gap-2 text-xs text-emerald-950">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <span>
                Indirizzo QR pronto: gli ordini effettuati da questo QR Code richiedono la password <strong className="font-mono">0211</strong>, non vengono aggiunti allo scontrino di cassa e finiscono direttamente nel <strong>Registro Comande</strong>.
              </span>
            </div>
          ) : null}

          {/* Editable Public Share Link */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="qr-share-url" className="block text-xs font-semibold text-zinc-800">
                Link collegato al QR Code
              </label>
              {normalizedUrl !== getCurrentPagePublicUrl() && (
                <button
                  type="button"
                  onClick={handleRestoreDefaultUrl}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-900"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Ripristina</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                id="qr-share-url"
                type="url"
                value={shareUrl}
                onChange={(e) => setShareUrl(e.target.value)}
                placeholder="https://..."
                className="flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-mono text-zinc-900 focus:border-red-700 focus:outline-none"
              />
              <button
                type="button"
                disabled={!isValidHttpUrl}
                onClick={() => void handleCopyUrl()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 disabled:opacity-45 text-xs font-semibold text-zinc-800 transition-colors whitespace-nowrap shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    <span className="text-emerald-800">Copiato</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copia</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Direct Test / Open & Share Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {isValidHttpUrl ? (
              <a
                href={normalizedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-4 h-4 shrink-0" />
                <span>Apri link clienti</span>
              </a>
            ) : (
              <span className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-zinc-200 text-zinc-500 text-xs font-semibold whitespace-nowrap">
                <ExternalLink className="w-4 h-4 shrink-0" />
                <span>Apri link clienti</span>
              </span>
            )}

            <a
              href={isValidHttpUrl ? `https://wa.me/?text=${whatsappShareText}` : '#'}
              target={isValidHttpUrl ? '_blank' : undefined}
              rel={isValidHttpUrl ? 'noopener noreferrer' : undefined}
              onClick={(e) => {
                if (!isValidHttpUrl) e.preventDefault();
              }}
              className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                isValidHttpUrl
                  ? 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900'
                  : 'border-zinc-200 bg-zinc-100 text-zinc-400 pointer-events-none'
              }`}
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>Invia su WhatsApp</span>
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={!qrDataUrl}
              className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:bg-zinc-300 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Scarica QR (PNG)</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPoster}
              disabled={!qrDataUrl}
              className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 disabled:opacity-50 text-zinc-900 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Locandina stampabile</span>
            </button>
          </div>

          {canNativeShare && (
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              disabled={!isValidHttpUrl}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 disabled:opacity-50 text-zinc-900 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Share2 className="w-4 h-4 shrink-0" />
              <span>Condividi dal dispositivo</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
