import {
  ClosureXmlSummary,
  CustomQ3xRtSettings,
  EpsonWorkMode,
  FatturaEmessa,
  PaymentMethod,
  Receipt,
  StoreSettings,
  VatRate,
} from '../types/pos';
import {
  calculateLineTotal,
  formatCurrency,
  formatWeightOrQty,
  roundCurrency,
} from '../utils/posCalculations';

export const DEFAULT_CUSTOM_Q3X_SETTINGS: CustomQ3xRtSettings = {
  ipAddress: '192.168.1.100',
  operator: '1',
  workMode: 'simulation',
  useCapacitorHttpFallback: true,
  printNonFiscalOnInvoice: true,
};

interface CapacitorHttpResponse {
  status: number;
  data: unknown;
  headers?: Record<string, string>;
}

interface CapacitorHttpPluginLike {
  post?: (options: {
    url: string;
    headers?: Record<string, string>;
    data?: string;
    connectTimeout?: number;
    readTimeout?: number;
  }) => Promise<CapacitorHttpResponse>;
  request?: (options: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    data?: string;
    connectTimeout?: number;
    readTimeout?: number;
  }) => Promise<CapacitorHttpResponse>;
}

interface CapacitorWindowLike {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      CapacitorHttp?: CapacitorHttpPluginLike;
    };
  };
  CapacitorHttp?: CapacitorHttpPluginLike;
}

export function normalizeCustomQ3xSettings(
  raw?: Partial<CustomQ3xRtSettings> | null,
  fallbackWorkMode: EpsonWorkMode = 'simulation'
): CustomQ3xRtSettings {
  return {
    ipAddress:
      typeof raw?.ipAddress === 'string' && raw.ipAddress.trim()
        ? raw.ipAddress.trim()
        : DEFAULT_CUSTOM_Q3X_SETTINGS.ipAddress,
    operator:
      typeof raw?.operator === 'string' && raw.operator.trim()
        ? raw.operator.trim()
        : DEFAULT_CUSTOM_Q3X_SETTINGS.operator,
    workMode:
      raw?.workMode === 'real' || raw?.workMode === 'simulation'
        ? raw.workMode
        : fallbackWorkMode,
    useCapacitorHttpFallback:
      raw?.useCapacitorHttpFallback !== undefined
        ? Boolean(raw.useCapacitorHttpFallback)
        : DEFAULT_CUSTOM_Q3X_SETTINGS.useCapacitorHttpFallback,
    printNonFiscalOnInvoice:
      raw?.printNonFiscalOnInvoice !== undefined
        ? Boolean(raw.printNonFiscalOnInvoice)
        : DEFAULT_CUSTOM_Q3X_SETTINGS.printNonFiscalOnInvoice,
  };
}

/**
 * Builds direct LAN endpoint for Custom Q3X-F RT XML Web Services:
 * http://<IP_STAMPANTE>/xml/printer.htm
 */
export function buildCustomQ3xEndpoint(ipAddress: string): string {
  const cleanHost = (ipAddress || DEFAULT_CUSTOM_Q3X_SETTINGS.ipAddress)
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  return `http://${cleanHost}/xml/printer.htm`;
}

/**
 * Maps VAT rate to Custom Q3X-F RT department numbers:
 * 1 = 4% Pane / forno base
 * 2 = 10% Pizza / Rosticceria / Somministrazione
 * 3 = 22% Bevande asporto / Alcolici
 */
export function mapVatRateToCustomQ3xDepartment(vatRate: VatRate | 0): number {
  if (vatRate === 4) return 1;
  if (vatRate === 22) return 3;
  return 2;
}

export function sanitizeCustomXmlText(raw: string, maxLength: number = 30): string {
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/&/g, ' e ')
    .replace(/[<>"]/g, ' ')
    .replace(/'/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'ARTICOLO';
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength).trim() : cleaned;
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatXmlDecimal(value: number, decimals: number = 2): string {
  const factor = 10 ** decimals;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return rounded.toFixed(decimals).replace(',', '.');
}

export function resolveCustomQ3xPaymentParams(paymentMethod: PaymentMethod): {
  paymentType: '0' | '2';
  description: 'CONTANTI' | 'PAGAMENTO ELETTRONICO';
} {
  if (paymentMethod === 'Contanti') {
    return {
      paymentType: '0',
      description: 'CONTANTI',
    };
  }
  // Custom Q3X-F RT: paymentType="2" identifies electronic payments (Carta / POS / Bancomat)
  // required for Lotteria degli Scontrini and integrated POS.
  return {
    paymentType: '2',
    description: 'PAGAMENTO ELETTRONICO',
  };
}

export function isValidLotteryCode(raw: string | undefined | null): boolean {
  if (!raw) return false;
  return /^[A-Z0-9]{8}$/.test(raw.trim().toUpperCase());
}

/**
 * Generates Custom Q3X-F RT XML <printerFiscalReceipt>:
 * - <beginFiscalReceipt operator="1" />
 * - <printRecLotteryID code="XXXXXXXX" /> (only if valid lottery code + electronic payment + total > 0)
 * - <printRecItem description="..." (max 30 chars) quantity="..." unitPrice="..." department="1|2|3" justification="1" />
 * - <printRecTotal description="CONTANTI|PAGAMENTO ELETTRONICO" payment="..." paymentType="0|2" />
 * - <endFiscalReceipt />
 */
export function buildCustomQ3xFiscalReceiptXml(
  receipt: Receipt,
  settings: CustomQ3xRtSettings
): string {
  const op = escapeXmlAttr(sanitizeCustomXmlText(settings.operator || '1', 8));
  const { paymentType, description: paymentDesc } = resolveCustomQ3xPaymentParams(
    receipt.paymentMethod
  );

  const lines: string[] = [];
  lines.push(`<beginFiscalReceipt operator="${op}" />`);

  const lotteryCode = receipt.codiceLotteria?.trim().toUpperCase();
  const isElectronic = receipt.paymentMethod !== 'Contanti';
  if (isElectronic && receipt.totalGross > 0 && isValidLotteryCode(lotteryCode)) {
    lines.push(`<printRecLotteryID code="${escapeXmlAttr(lotteryCode!)}" />`);
  }

  let itemsSum = 0;
  for (const item of receipt.items) {
    const desc = escapeXmlAttr(sanitizeCustomXmlText(item.name, 30));
    const quantityNumber =
      item.unit === 'kg'
        ? Math.max(0.001, item.quantityOrGrams / 1000)
        : Math.max(1, item.quantityOrGrams);
    const qtyStr = formatXmlDecimal(quantityNumber, item.unit === 'kg' ? 3 : 2);
    const priceStr = formatXmlDecimal(item.unitPrice, 2);
    const department = mapVatRateToCustomQ3xDepartment(item.vatRate);
    itemsSum = roundCurrency(
      itemsSum + calculateLineTotal(item.unit, item.unitPrice, item.quantityOrGrams)
    );

    lines.push(
      `<printRecItem operator="${op}" description="${desc}" quantity="${qtyStr}" unitPrice="${priceStr}" department="${department}" justification="1" />`
    );
  }

  const targetTotal = roundCurrency(receipt.totalGross);
  const diffFromItems = roundCurrency(itemsSum - targetTotal);
  if (diffFromItems > 0.009) {
    const discDesc = escapeXmlAttr(
      sanitizeCustomXmlText(receipt.discountLabel || 'SCONTO', 30)
    );
    const discAmountStr = formatXmlDecimal(diffFromItems, 2);
    lines.push(`<printRecSubtotal operator="${op}" option="0" />`);
    lines.push(
      `<printRecSubtotalAdjustment operator="${op}" description="${discDesc}" amount="${discAmountStr}" justification="1" adjustmentType="0" />`
    );
  }

  const paymentStr = formatXmlDecimal(targetTotal, 2);
  lines.push(
    `<printRecTotal operator="${op}" description="${paymentDesc}" payment="${paymentStr}" paymentType="${paymentType}" index="1" justification="1" />`
  );
  lines.push(`<endFiscalReceipt />`);

  return `<?xml version="1.0" encoding="utf-8"?>
<printerFiscalReceipt>
  ${lines.join('\n  ')}
</printerFiscalReceipt>`;
}

/**
 * Generates non-fiscal courtesy slip XML (<printerNonFiscal>) when operator issues
 * a Fattura Elettronica instead of a Documento Commerciale (prevents double VAT taxation).
 */
export function buildCustomQ3xNonFiscalInvoiceSlipXml(
  fattura: FatturaEmessa,
  storeSettings: StoreSettings,
  operator: string = '1'
): string {
  const op = escapeXmlAttr(sanitizeCustomXmlText(operator || '1', 8));
  const textLines: string[] = [
    '================================',
    sanitizeCustomXmlText(storeSettings.storeName || 'Cassa Pizzeria Morrone', 32),
    'PROMEMORIA CORTESIA - NO FISCALE',
    `FATTURA N. ${sanitizeCustomXmlText(fattura.numero, 24)}`,
    `Cliente: ${sanitizeCustomXmlText(fattura.cliente.ragioneSociale, 26)}`,
    ...(fattura.cliente.partitaIva
      ? [`P.IVA: ${fattura.cliente.partitaIva}`]
      : []),
    ...(fattura.cliente.codiceFiscale
      ? [`C.F.: ${fattura.cliente.codiceFiscale}`]
      : []),
    '--------------------------------',
    ...fattura.items.map((item) => {
      const lineTot = calculateLineTotal(item.unit, item.unitPrice, item.quantityOrGrams);
      return `${sanitizeCustomXmlText(item.name, 20)} ${formatCurrency(lineTot)}`;
    }),
    '--------------------------------',
    `TOTALE FATTURA: ${formatCurrency(fattura.totaleDocumento)}`,
    `Pagamento: ${fattura.paymentMethod} (${fattura.modalitaPagamentoCodice})`,
    'DOCUMENTO NON FISCALE',
    '================================',
  ];

  return `<?xml version="1.0" encoding="utf-8"?>
<printerNonFiscal>
  <beginNonFiscal operator="${op}" />
  ${textLines
    .map((line) => `<printNormal operator="${op}" data="${escapeXmlAttr(line)}&#10;" />`)
    .join('\n  ')}
  <endNonFiscal />
</printerNonFiscal>`;
}

/**
 * Daily Fiscal Z-Closure command for Custom Q3X-F RT:
 * <printerFiscalReport><printZReport /></printerFiscalReport>
 */
export function buildCustomQ3xZReportXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<printerFiscalReport>
  <printZReport />
</printerFiscalReport>`;
}

/**
 * Generates Custom Q3X-F RT non-fiscal cash closure summary XML (<printerNonFiscal>)
 * including valid receipts, voided count, and total cancellations amount (Totale Annullamenti).
 */
export function buildCustomQ3xClosureSummarySlipXml(
  summary: ClosureXmlSummary,
  storeSettings?: StoreSettings,
  operator: string = '1'
): string {
  const op = escapeXmlAttr(sanitizeCustomXmlText(operator || '1', 8));
  const storeName = sanitizeCustomXmlText(
    storeSettings?.storeName || 'Cassa Pizzeria Morrone',
    32
  );
  const voidedCount = summary.voidedCount ?? 0;
  const voidedTotal = roundCurrency(summary.voidedTotal ?? 0);
  const totalGross = roundCurrency(summary.totalGross ?? 0);
  const cashTotal = roundCurrency(summary.cashTotal ?? 0);
  const cardTotal = roundCurrency(summary.cardTotal ?? 0);
  const adEStatusLine =
    summary.adEStatus === 'inviata'
      ? 'Esito AdE: INVIATA'
      : 'Esito AdE: NON INVIATA';
  const adESentLabel = summary.adESentAt
    ? new Date(summary.adESentAt).toLocaleString('it-IT', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;
  const adEDetail = summary.adEMessage
    ? sanitizeCustomXmlText(summary.adEMessage, 32)
    : summary.adEStatus === 'inviata'
    ? 'Trasmessa Agenzia Entrate'
    : 'Non trasmessa Agenzia Entrate';

  const lines: string[] = [
    '================================',
    storeName,
    'RIEPILOGO CHIUSURA CASSA (Z)',
    ...(summary.businessDay ? [`Giornata: ${summary.businessDay}`] : []),
    '--------------------------------',
    `Scontrini validi: ${summary.receiptsCount ?? 0}`,
    `Scontrini annullati: ${voidedCount}`,
    `Totale Annullamenti: ${formatCurrency(voidedTotal)}`,
    ...(summary.includeMonetaryTotals !== false
      ? [
          '--------------------------------',
          `Contanti: ${formatCurrency(cashTotal)}`,
          `POS / Carte: ${formatCurrency(cardTotal)}`,
          `TOTALE CORRISPETTIVI: ${formatCurrency(totalGross)}`,
        ]
      : []),
    '--------------------------------',
    'AGENZIA DELLE ENTRATE:',
    adEStatusLine,
    ...(adESentLabel ? [`Data invio: ${adESentLabel}`] : []),
    adEDetail,
    ...(typeof summary.unsentZCount === 'number' && summary.unsentZCount > 0
      ? [`Z non inviate in sospeso: ${summary.unsentZCount}`]
      : []),
    '================================',
  ];

  return `<?xml version="1.0" encoding="utf-8"?>
<printerNonFiscal>
  <beginNonFiscal operator="${op}" />
  ${lines
    .map((line) => `<printNormal operator="${op}" data="${escapeXmlAttr(line)}&#10;" />`)
    .join('\n  ')}
  <endNonFiscal />
</printerNonFiscal>`;
}

/**
 * Printer status probe XML (<printerStatus />) for Custom Q3X-F RT connectivity test.
 */
export function buildCustomQ3xPrinterStatusXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<printerStatus />`;
}

/**
 * Generates non-fiscal slip XML (<printerNonFiscal>) reporting the number of
 * Z-closures not yet transmitted to Agenzia delle Entrate.
 */
export function buildCustomQ3xUnsentZClosuresSlipXml(
  unsentLines: string[],
  operator: string = '1'
): string {
  const op = escapeXmlAttr(sanitizeCustomXmlText(operator || '1', 8));
  return `<?xml version="1.0" encoding="utf-8"?>
<printerNonFiscal>
  <beginNonFiscal operator="${op}" />
  ${unsentLines
    .map((line) => `<printNormal operator="${op}" data="${escapeXmlAttr(line)}&#10;" />`)
    .join('\n  ')}
  <endNonFiscal />
</printerNonFiscal>`;
}

/**
 * Generates non-fiscal receipt cancellation notice slip XML (<printerNonFiscal>)
 * for Custom Q3X-F RT when a receipt is voided from Cassa or Storico.
 */
export function buildCustomQ3xVoidReceiptSlipXml(
  receipt: Receipt,
  storeSettings: StoreSettings,
  operator: string = '1'
): string {
  const op = escapeXmlAttr(sanitizeCustomXmlText(operator || '1', 8));
  const numLabel = String(receipt.progressiveNumber).padStart(3, '0');
  const origDateLabel = new Date(receipt.timestamp).toLocaleString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const voidDateLabel = new Date(receipt.voidedAt || Date.now()).toLocaleString(
    'it-IT',
    {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }
  );

  const itemLines: string[] = [];
  for (const item of receipt.items) {
    const lineTot = calculateLineTotal(
      item.unit,
      item.unitPrice,
      item.quantityOrGrams
    );
    const qtyStr = formatWeightOrQty(item.unit, item.quantityOrGrams);
    itemLines.push(
      `${sanitizeCustomXmlText(item.name, 22)} ${formatCurrency(lineTot)}`
    );
    itemLines.push(
      `  ${sanitizeCustomXmlText(qtyStr, 10)} x ${formatCurrency(item.unitPrice)}`
    );
  }

  const lines: string[] = [
    '================================',
    sanitizeCustomXmlText(
      storeSettings.storeName || 'Cassa Pizzeria Morrone',
      32
    ),
    '*** SCONTRINO ANNULLATO ***',
    `Scontrino #${numLabel}`,
    `Emesso: ${origDateLabel}`,
    `Annullo: ${voidDateLabel}`,
    '--------------------------------',
    ...itemLines,
    ...(receipt.discountAmount > 0
      ? [
          `${sanitizeCustomXmlText(
            receipt.discountLabel || 'Sconto',
            20
          )}: -${formatCurrency(receipt.discountAmount)}`,
        ]
      : []),
    '--------------------------------',
    `TOTALE ANNULLATO: ${formatCurrency(receipt.totalGross)}`,
    `Metodo: ${sanitizeCustomXmlText(receipt.paymentMethod, 22)}`,
    'DOCUMENTO GESTIONALE ANNULLO',
    '================================',
  ];

  return `<?xml version="1.0" encoding="utf-8"?>
<printerNonFiscal>
  <beginNonFiscal operator="${op}" />
  ${lines
    .map((line) => `<printNormal operator="${op}" data="${escapeXmlAttr(line)}&#10;" />`)
    .join('\n  ')}
  <endNonFiscal />
</printerNonFiscal>`;
}

export interface CustomQ3xDispatchResult {
  ok: boolean;
  simulated: boolean;
  corsBlocked?: boolean;
  usedCapacitorHttp?: boolean;
  endpointUrl: string;
  xmlSent: string;
  rawResponse?: string;
  errorCode?: string;
  message: string;
}

export function isCapacitorNativeRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as CapacitorWindowLike;
  if (win.Capacitor?.isNativePlatform?.()) return true;
  if (win.Capacitor?.Plugins?.CapacitorHttp || win.CapacitorHttp) return true;
  return false;
}

function getCapacitorHttpPlugin(): CapacitorHttpPluginLike | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as CapacitorWindowLike;
  return win.Capacitor?.Plugins?.CapacitorHttp || win.CapacitorHttp || null;
}

export function parseCustomQ3xXmlResponse(
  rawText: string
): { ok: boolean; code?: string; message: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: true,
      message: 'Comando accettato dalla stampante Custom Q3X-F RT.',
    };
  }

  const successMatch = trimmed.match(/success\s*=\s*["'](true|false)["']/i);
  const codeMatch =
    trimmed.match(/\bcode\s*=\s*["']([^"']*)["']/i) ||
    trimmed.match(/<errorCode>([^<]+)<\/errorCode>/i);
  const statusMatch = trimmed.match(/\bstatus\s*=\s*["']([^"']*)["']/i);

  if (successMatch?.[1]?.toLowerCase() === 'false') {
    const code = codeMatch?.[1] || 'CUSTOM_RT_ERROR';
    return {
      ok: false,
      code,
      message: `Custom Q3X-F RT ha restituito errore (${code})${
        statusMatch?.[1] ? ` — stato: ${statusMatch[1]}` : ''
      }.`,
    };
  }

  if (
    successMatch?.[1]?.toLowerCase() === 'true' ||
    /<printerStatus/i.test(trimmed) ||
    /<response/i.test(trimmed) ||
    /<printerFiscal/i.test(trimmed)
  ) {
    return {
      ok: true,
      code: codeMatch?.[1],
      message: 'Custom Q3X-F RT raggiungibile: comando eseguito con successo.',
    };
  }

  return {
    ok: true,
    message: `Risposta ricevuta da Custom Q3X-F RT: ${trimmed.slice(0, 120)}`,
  };
}

/**
 * [INTEGRAZIONE RT REALE CUSTOM Q3X-F]
 * Direct client-side HTTP POST to http://<IP_STAMPANTE>/xml/printer.htm
 * with Content-Type: text/xml; charset=utf-8.
 * Zero Node.js server dependencies; supports automatic CapacitorHttp fallback on Android APK
 * to bypass Chrome CORS / HTTPS-to-HTTP Mixed Content blocks.
 */
export async function sendCustomQ3xXml(
  xmlPayload: string,
  settings: CustomQ3xRtSettings
): Promise<CustomQ3xDispatchResult> {
  const endpointUrl = buildCustomQ3xEndpoint(settings.ipAddress);

  if (settings.workMode === 'simulation') {
    return {
      ok: true,
      simulated: true,
      endpointUrl,
      xmlSent: xmlPayload,
      message:
        'Simulazione Custom Q3X-F RT completata offline (nessuna chiamata HTTP inviata).',
    };
  }

  // 1. Capacitor / Android WebView native HTTP bridge (bypasses browser CORS & Mixed Content)
  const capHttp = settings.useCapacitorHttpFallback
    ? getCapacitorHttpPlugin()
    : null;
  if (capHttp && (capHttp.post || capHttp.request)) {
    try {
      const capOptions = {
        url: endpointUrl,
        headers: {
          'Content-Type': 'text/xml; charset=utf-8',
        },
        data: xmlPayload,
        connectTimeout: 8000,
        readTimeout: 10000,
      };
      const capRes = capHttp.post
        ? await capHttp.post(capOptions)
        : await capHttp.request!({ method: 'POST', ...capOptions });

      const rawText =
        typeof capRes.data === 'string'
          ? capRes.data
          : JSON.stringify(capRes.data ?? '');
      if (capRes.status < 200 || capRes.status >= 300) {
        return {
          ok: false,
          simulated: false,
          usedCapacitorHttp: true,
          endpointUrl,
          xmlSent: xmlPayload,
          rawResponse: rawText,
          errorCode: `HTTP_${capRes.status}`,
          message: `Errore HTTP ${capRes.status} da Custom Q3X-F RT (${settings.ipAddress}).`,
        };
      }

      const parsed = parseCustomQ3xXmlResponse(rawText);
      return {
        ok: parsed.ok,
        simulated: false,
        usedCapacitorHttp: true,
        endpointUrl,
        xmlSent: xmlPayload,
        rawResponse: rawText,
        errorCode: parsed.code,
        message: parsed.message,
      };
    } catch (capErr) {
      const msg =
        capErr instanceof Error ? capErr.message : 'Errore CapacitorHttp LAN';
      return {
        ok: false,
        simulated: false,
        usedCapacitorHttp: true,
        endpointUrl,
        xmlSent: xmlPayload,
        errorCode: 'CAPACITOR_HTTP_ERROR',
        message: `Errore connessione nativa Android (CapacitorHttp) verso ${endpointUrl}: ${msg}`,
      };
    }
  }

  // 2. Direct Browser fetch() HTTP POST (no external server or Node.js bridge)
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 9000);

  try {
    const response = await fetch(endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
      },
      body: xmlPayload,
      signal: controller.signal,
    });

    const rawResponse = await response.text().catch(() => '');
    if (!response.ok) {
      return {
        ok: false,
        simulated: false,
        endpointUrl,
        xmlSent: xmlPayload,
        rawResponse,
        errorCode: `HTTP_${response.status}`,
        message: `Custom Q3X-F RT ha risposto HTTP ${response.status}: ${
          rawResponse.trim().slice(0, 120) || response.statusText
        }`,
      };
    }

    const parsed = parseCustomQ3xXmlResponse(rawResponse);
    return {
      ok: parsed.ok,
      simulated: false,
      endpointUrl,
      xmlSent: xmlPayload,
      rawResponse,
      errorCode: parsed.code,
      message: parsed.message,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        simulated: false,
        endpointUrl,
        xmlSent: xmlPayload,
        errorCode: 'TIMEOUT',
        message: `Timeout connessione (9s): Custom Q3X-F RT non risponde su ${endpointUrl}. Verifica cavo LAN/Wi-Fi.`,
      };
    }

    const isMixedContent =
      typeof window !== 'undefined' &&
      window.location.protocol === 'https:';
    const rawMsg = err instanceof Error ? err.message : 'Failed to fetch';
    const likelyCorsOrMixed =
      rawMsg.toLowerCase().includes('fetch') ||
      rawMsg.toLowerCase().includes('network') ||
      rawMsg.toLowerCase().includes('cors');

    return {
      ok: false,
      simulated: false,
      corsBlocked: likelyCorsOrMixed,
      endpointUrl,
      xmlSent: xmlPayload,
      errorCode: isMixedContent ? 'MIXED_CONTENT_OR_CORS' : 'CORS_OR_NETWORK',
      message: isMixedContent
        ? `Richiesta bloccata dalle policy CORS/Mixed Content del browser (pagina HTTPS -> ${endpointUrl}). Pacchettizza con Capacitor APK (CapacitorHttp attivo) oppure apri il gestionale in HTTP sulla rete locale del POS.`
        : `Impossibile raggiungere Custom Q3X-F RT su ${endpointUrl} (${rawMsg}). La stampante potrebbe bloccare richieste CORS dal browser: usa l'APK Android Capacitor (CapacitorHttp) o verifica l'IP in LAN.`,
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}
