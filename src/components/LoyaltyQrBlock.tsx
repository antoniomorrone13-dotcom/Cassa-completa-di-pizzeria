import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  LOYALTY_THRESHOLD_EUR,
  LoyaltySourceType,
  QrTokenSyncState,
  buildLoyaltyRedeemUrl,
  calculateLoyaltyPoints,
  getQrTokenSyncState,
  subscribeQrTokenSyncStatus,
  syncQrTokenToSupabasePunti,
} from '../services/loyaltyQrService';
import type { LoyaltyQrConfig } from '../types/pos';

export interface QrMatrixSvgData {
  viewBoxSize: number;
  path: string;
}

export function buildLoyaltyQrSvgData(url: string, quietMargin: number = 2): QrMatrixSvgData | null {
  try {
    const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
    const size = qr.modules.size;
    const parts: string[] = [];
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (qr.modules.get(r, c)) {
          const x = c + quietMargin;
          const y = r + quietMargin;
          parts.push(`M${x},${y}h1v1h-1z`);
        }
      }
    }
    return {
      viewBoxSize: size + quietMargin * 2,
      path: parts.join(''),
    };
  } catch {
    return null;
  }
}

export function buildLoyaltyQrSvgMarkup(url: string, pxSize: number = 132): string {
  const data = buildLoyaltyQrSvgData(url, 2);
  if (!data) return '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${data.viewBoxSize} ${data.viewBoxSize}" width="${pxSize}" height="${pxSize}" shape-rendering="crispEdges" role="img" aria-label="QR Code Raccolta Punti"><rect width="100%" height="100%" fill="#ffffff"/><path d="${data.path}" fill="#000000"/></svg>`;
}

interface LoyaltyQrBlockProps {
  token?: string;
  totalAmount: number;
  compact?: boolean;
  thermalPrint?: boolean;
  configOverride?: LoyaltyQrConfig;
  sourceType?: LoyaltySourceType;
  docNumber?: string;
  disableSync?: boolean;
}

export function LoyaltyQrBlock({
  token,
  totalAmount,
  compact = false,
  thermalPrint = false,
  configOverride,
  sourceType = 'scontrino',
  docNumber,
  disableSync = false,
}: LoyaltyQrBlockProps) {
  const points = useMemo(() => calculateLoyaltyPoints(totalAmount), [totalAmount]);
  const shouldSync = Boolean(
    !disableSync &&
      !configOverride &&
      token &&
      totalAmount >= LOYALTY_THRESHOLD_EUR &&
      points >= 1
  );

  const [syncState, setSyncState] = useState<QrTokenSyncState | null>(() =>
    getQrTokenSyncState(token)
  );

  useEffect(() => {
    setSyncState(getQrTokenSyncState(token));
    if (!token) return;
    return subscribeQrTokenSyncStatus(() => {
      setSyncState(getQrTokenSyncState(token));
    });
  }, [token]);

  useEffect(() => {
    if (!shouldSync || !token) return;
    const current = getQrTokenSyncState(token);
    if (!current || current.status === 'idle') {
      void syncQrTokenToSupabasePunti({
        token,
        points,
        totalEur: totalAmount,
        sourceType,
        docNumber,
      });
    }
  }, [shouldSync, token, points, totalAmount, sourceType, docNumber]);

  const qrSvg = useMemo(() => {
    if (!token || totalAmount < LOYALTY_THRESHOLD_EUR || points < 1) {
      return null;
    }
    const url = buildLoyaltyRedeemUrl(token, configOverride);
    return buildLoyaltyQrSvgData(url, 2);
  }, [token, totalAmount, points, configOverride]);

  if (!token || !qrSvg || totalAmount < LOYALTY_THRESHOLD_EUR || points < 1) {
    return null;
  }

  const pointsLabel = points === 1 ? '1 PUNTO' : `${points} PUNTI`;
  const svgDimensionClass = compact
    ? 'w-24 h-24'
    : thermalPrint
      ? 'w-28 h-28'
      : 'w-28 h-28 sm:w-32 sm:h-32';

  return (
    <div
      className={
        thermalPrint
          ? 'mt-2 pt-2 border-t border-dashed border-black text-center text-black flex flex-col items-center gap-1'
          : 'mt-3 pt-2.5 border-t border-dashed border-zinc-400 text-center text-zinc-900 flex flex-col items-center gap-1'
      }
    >
      <p className="text-[11px] font-bold uppercase tracking-wider">
        RACCOLTA PUNTI · +{pointsLabel}
      </p>
      <div className="bg-white p-1 border border-zinc-300 rounded">
        <svg
          viewBox={`0 0 ${qrSvg.viewBoxSize} ${qrSvg.viewBoxSize}`}
          shapeRendering="crispEdges"
          role="img"
          aria-label={`QR Raccolta Punti valido una sola volta per ${pointsLabel}`}
          className={`${svgDimensionClass} block`}
        >
          <rect width="100%" height="100%" fill="#ffffff" />
          <path d={qrSvg.path} fill="#000000" />
        </svg>
      </div>
      <p className="text-[10px] leading-tight font-medium">
        1 punto ogni 20€ di spesa · QR valido 1 sola volta
      </p>
      <p className="text-[9px] font-mono tracking-tight text-zinc-600 break-all">
        {token}
      </p>

      {shouldSync && syncState?.status === 'error' && (
        <div
          role="alert"
          className="print:hidden mt-1.5 w-full rounded-lg border border-red-300 bg-red-50 px-2.5 py-2 text-left text-[11px] text-red-900 font-sans"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-bold text-red-900">
                Errore salvataggio QR su supabasePunti (qr_tokens)
              </p>
              <p className="mt-0.5 break-words text-red-800">
                {syncState.error}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void syncQrTokenToSupabasePunti({
                  token,
                  points,
                  totalEur: totalAmount,
                  sourceType,
                  docNumber,
                })
              }
              className="shrink-0 rounded-md border border-red-300 bg-white hover:bg-red-100 px-2 py-1 text-[10px] font-bold text-red-800 cursor-pointer"
            >
              Riprova
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
