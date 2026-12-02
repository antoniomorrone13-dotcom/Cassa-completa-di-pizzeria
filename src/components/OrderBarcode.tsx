import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { formatEuro } from '../data/menuData';

export interface ParsedOrderBarcode {
  raw: string;
  orderNumber: string;
  totalAmount: number | null;
  subtotalAmount: number | null;
}

function toCents(amount: number): number {
  return Math.max(0, Math.round(amount * 100));
}

export function getOrderBarcodeValue(
  orderNumber: string,
  total?: number,
  subtotal?: number
): string {
  const cleaned = orderNumber.trim() || '0000';
  if (typeof total !== 'number' || !Number.isFinite(total)) {
    return `CMD-${cleaned}`;
  }

  const totalCents = toCents(total);
  if (typeof subtotal === 'number' && Number.isFinite(subtotal)) {
    const subtotalCents = toCents(subtotal);
    if (subtotalCents !== totalCents) {
      return `CMD-${cleaned}-${totalCents}-${subtotalCents}`;
    }
  }
  return `CMD-${cleaned}-${totalCents}`;
}

export function getOrderBarcodeDisplayText(
  orderNumber: string,
  total?: number,
  subtotal?: number
): string {
  const code = getOrderBarcodeValue(orderNumber, total, subtotal);
  if (typeof total === 'number' && Number.isFinite(total)) {
    return `${code} · ${formatEuro(total)}`;
  }
  return code;
}

export function parseOrderBarcodeScan(raw: string): ParsedOrderBarcode | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Normalize Italian keyboard-wedge separator quirks (-, _, /, ')
  const normalized = trimmed.replace(/['/_]/g, '-');
  const match = /^(?:cmd[-\s#]*)?(\d+)(?:[-\s]+(\d+))?(?:[-\s]+(\d+))?$/i.exec(
    normalized
  );

  if (!match) return null;

  const orderNumber = match[1];
  const totalCents = match[2] !== undefined ? Number(match[2]) : null;
  const subtotalCents = match[3] !== undefined ? Number(match[3]) : null;

  const totalAmount =
    totalCents !== null && Number.isFinite(totalCents)
      ? Math.round(totalCents) / 100
      : null;
  const subtotalAmount =
    subtotalCents !== null && Number.isFinite(subtotalCents)
      ? Math.round(subtotalCents) / 100
      : totalAmount;

  return {
    raw: trimmed,
    orderNumber,
    totalAmount,
    subtotalAmount,
  };
}

export function normalizeBarcodeScanInput(raw: string): string {
  const parsed = parseOrderBarcodeScan(raw);
  if (parsed) return parsed.orderNumber;
  return raw.trim().replace(/^cmd[-_\s#]*/i, '').replace(/^#/, '').trim();
}

export function generateOrderBarcodeSvgMarkup(
  value: string,
  displayText?: string
): string {
  if (typeof document === 'undefined') return '';
  try {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svg, value, {
      format: 'CODE128',
      width: 1.7,
      height: 46,
      displayValue: true,
      text: displayText ?? value,
      font: 'monospace',
      fontSize: 11,
      textMargin: 3,
      margin: 8,
      background: '#ffffff',
      lineColor: '#000000',
    });
    svg.setAttribute('style', 'max-width: 100%; height: auto; display: block; margin: 0 auto;');
    return svg.outerHTML;
  } catch {
    return '';
  }
}

interface OrderBarcodeProps {
  orderNumber: string;
  total?: number;
  subtotal?: number;
  compact?: boolean;
}

export function OrderBarcode({
  orderNumber,
  total,
  subtotal,
  compact = false,
}: OrderBarcodeProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const barcodeValue = getOrderBarcodeValue(orderNumber, total, subtotal);
  const displayText = getOrderBarcodeDisplayText(orderNumber, total, subtotal);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    try {
      JsBarcode(svg, barcodeValue, {
        format: 'CODE128',
        width: compact ? 1.6 : 1.9,
        height: compact ? 42 : 52,
        displayValue: true,
        text: displayText,
        font: 'monospace',
        fontSize: compact ? 10 : 11,
        textMargin: 3,
        margin: 8,
        background: '#ffffff',
        lineColor: '#000000',
      });
    } catch {
      // Fallback safely if invalid value is passed
    }
  }, [barcodeValue, displayText, compact]);

  return (
    <div className="inline-flex flex-col items-center bg-white border border-zinc-300 rounded-lg px-2 py-1.5 shrink-0">
      <svg
        ref={svgRef}
        role="img"
        aria-label={`Codice a barre comanda ${displayText}`}
        className="max-w-full h-auto block"
      />
    </div>
  );
}
