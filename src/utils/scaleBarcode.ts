import { Product } from '../types/pos';
import { roundCurrency } from './posCalculations';

export type ScaleBarcodeMatch =
  | {
      kind: 'total_receipt';
      barcode: string;
      amount: number;
    }
  | {
      kind: 'plu_product';
      barcode: string;
      amount: number;
      product: Product;
    };

export function hasValidEan13CheckDigit(digits: string): boolean {
  if (!/^\d{13}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const val = digits.charCodeAt(i) - 48;
    sum += i % 2 === 0 ? val : val * 3;
  }
  const expectedCheck = (10 - (sum % 10)) % 10;
  return expectedCheck === digits.charCodeAt(12) - 48;
}

function findPluProductMatch(
  digits13: string,
  products: Product[]
): Product | undefined {
  if (products.length === 0) return undefined;

  const candidatesRaw = [
    digits13.slice(0, 7),
    digits13.slice(0, 6),
    digits13.slice(1, 7),
    digits13.slice(2, 7),
    digits13.slice(2, 6),
  ];

  const lookupKeys = new Set<string>();
  for (const key of candidatesRaw) {
    const trimmedZeroes = key.replace(/^0+/, '');
    if (trimmedZeroes.length > 0) {
      lookupKeys.add(key);
      lookupKeys.add(trimmedZeroes);
    }
  }

  if (lookupKeys.size === 0) return undefined;

  return products.find((product) => {
    const barcode = product.barcode?.replace(/[\s-]+/g, '').trim();
    if (!barcode) return false;
    return lookupKeys.has(barcode);
  });
}

/**
 * Decodes Italian scale (bilancia) EAN-13 barcodes starting with prefix `2`.
 * Specifically supports scale total receipts such as `2 000000004129` (€ 4,12),
 * variable-price receipts up to 9.999,99 € (`200000XXXXXXC` / `2X00000XXXXXC`),
 * and optional PLU-encoded labels mapped to catalog products.
 */
export function parseScaleReceiptBarcode(
  rawCode: string,
  products: Product[] = []
): ScaleBarcodeMatch | null {
  const compact = rawCode.replace(/[\s-]+/g, '').trim();
  if (!compact) return null;

  if (/^2\d{12}$/.test(compact) && hasValidEan13CheckDigit(compact)) {
    const cents5 = Number.parseInt(compact.slice(7, 12), 10);
    const cents6 = Number.parseInt(compact.slice(6, 12), 10);

    // 1. Check if digits 1..6 encode a known product PLU with embedded price
    if (compact.slice(1, 7) !== '000000' && cents5 > 0) {
      const matchedPlu = findPluProductMatch(compact, products);
      if (matchedPlu) {
        return {
          kind: 'plu_product',
          barcode: compact,
          amount: roundCurrency(cents5 / 100),
          product: matchedPlu,
        };
      }
    }

    // 2. Scale total receipt (e.g. 2000000004129 -> € 4,12, or 2X00000XXXXX C)
    if (compact.slice(1, 7) === '000000' || compact.slice(2, 7) === '00000') {
      if (cents5 > 0) {
        return {
          kind: 'total_receipt',
          barcode: compact,
          amount: roundCurrency(cents5 / 100),
        };
      }
    }

    // 3. Scale total receipt >= 1.000,00 € (6 price digits after `200000`)
    if (compact.slice(1, 6) === '00000' && cents6 > 0) {
      return {
        kind: 'total_receipt',
        barcode: compact,
        amount: roundCurrency(cents6 / 100),
      };
    }

    // 4. Prefix `20` with operator/scale ID digits followed by zero padding (e.g. 2004000XXXXX C)
    if (
      compact.startsWith('20') &&
      (compact.slice(3, 7) === '0000' || compact.slice(4, 7) === '000') &&
      cents5 > 0
    ) {
      return {
        kind: 'total_receipt',
        barcode: compact,
        amount: roundCurrency(cents5 / 100),
      };
    }
  }

  // Fallback for USB scanners configured to strip the EAN-13 check digit (12 digits)
  if (/^200000\d{6}$/.test(compact) || /^2\d00000\d{5}$/.test(compact)) {
    const cents = compact.startsWith('200000')
      ? Number.parseInt(compact.slice(6, 12), 10)
      : Number.parseInt(compact.slice(7, 12), 10);
    if (cents > 0) {
      return {
        kind: 'total_receipt',
        barcode: compact,
        amount: roundCurrency(cents / 100),
      };
    }
  }

  return null;
}
