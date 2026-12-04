import {
  ClosureXmlSummary,
  EpsonFiscalSettings,
  EpsonHttpProtocol,
  EpsonWorkMode,
  PaymentMethod,
  Receipt,
  StoreSettings,
} from '../types/pos';
import {
  calculateLineTotal,
  formatCurrency,
  roundCurrency,
} from '../utils/posCalculations';

import {
  DEFAULT_CUSTOM_Q3X_SETTINGS,
  normalizeCustomQ3xSettings,
} from './customQ3xRtService';

export const EPSON_FISCAL_SETTINGS_STORAGE_KEY = 'morrone_epson_fiscal_settings_v1';

export const DEFAULT_EPSON_VENTILATION_DEPARTMENT = 1;

export const DEFAULT_EPSON_FISCAL_SETTINGS: EpsonFiscalSettings = {
  activeDriver: 'custom-q3x-rt',
  workMode: 'simulation',
  ipAddress: '192.168.16.103',
  protocol: 'http',
  operator: '1',
  vatVentilationDepartment: DEFAULT_EPSON_VENTILATION_DEPARTMENT,
  customQ3x: { ...DEFAULT_CUSTOM_Q3X_SETTINGS },
};

function sanitizeDepartmentNumber(value: unknown, fallback: number): number {
  const num = Number(value);
  if (Number.isInteger(num) && num >= 1 && num <= 99) {
    return num;
  }
  return fallback;
}

export function loadEpsonFiscalSettings(): EpsonFiscalSettings {
  if (typeof window === 'undefined') {
    return {
      ...DEFAULT_EPSON_FISCAL_SETTINGS,
      customQ3x: { ...DEFAULT_CUSTOM_Q3X_SETTINGS },
    };
  }
  try {
    const raw = window.localStorage.getItem(EPSON_FISCAL_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_EPSON_FISCAL_SETTINGS,
        customQ3x: { ...DEFAULT_CUSTOM_Q3X_SETTINGS },
      };
    }
    const parsed = JSON.parse(raw) as Partial<EpsonFiscalSettings>;
    const workMode: EpsonWorkMode =
      parsed.workMode === 'real' ? 'real' : 'simulation';
    const protocol: EpsonHttpProtocol =
      parsed.protocol === 'https' ? 'https' : 'http';
    const ipAddress =
      typeof parsed.ipAddress === 'string' && parsed.ipAddress.trim()
        ? parsed.ipAddress.trim()
        : DEFAULT_EPSON_FISCAL_SETTINGS.ipAddress;
    const operator =
      typeof parsed.operator === 'string' && parsed.operator.trim()
        ? parsed.operator.trim()
        : DEFAULT_EPSON_FISCAL_SETTINGS.operator;

    return {
      activeDriver:
        parsed.activeDriver === 'epson-rt' ? 'epson-rt' : 'custom-q3x-rt',
      workMode,
      ipAddress,
      protocol,
      operator,
      vatVentilationDepartment: sanitizeDepartmentNumber(
        parsed.vatVentilationDepartment,
        DEFAULT_EPSON_VENTILATION_DEPARTMENT
      ),
      customQ3x: normalizeCustomQ3xSettings(parsed.customQ3x, workMode),
    };
  } catch {
    return {
      ...DEFAULT_EPSON_FISCAL_SETTINGS,
      customQ3x: { ...DEFAULT_CUSTOM_Q3X_SETTINGS },
    };
  }
}

export function saveEpsonFiscalSettings(
  settings: EpsonFiscalSettings
): EpsonFiscalSettings {
  const workMode: EpsonWorkMode =
    settings.workMode === 'real' ? 'real' : 'simulation';
  const normalized: EpsonFiscalSettings = {
    activeDriver:
      settings.activeDriver === 'epson-rt' ? 'epson-rt' : 'custom-q3x-rt',
    workMode,
    ipAddress: settings.ipAddress.trim() || DEFAULT_EPSON_FISCAL_SETTINGS.ipAddress,
    protocol: settings.protocol === 'https' ? 'https' : 'http',
    operator: settings.operator.trim() || DEFAULT_EPSON_FISCAL_SETTINGS.operator,
    vatVentilationDepartment: sanitizeDepartmentNumber(
      settings.vatVentilationDepartment,
      DEFAULT_EPSON_VENTILATION_DEPARTMENT
    ),
    customQ3x: normalizeCustomQ3xSettings(settings.customQ3x, workMode),
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        EPSON_FISCAL_SETTINGS_STORAGE_KEY,
        JSON.stringify(normalized)
      );
    } catch {
      // Ignore storage quota errors
    }
  }
  return normalized;
}

export function buildEpsonFiscalEndpoint(settings: EpsonFiscalSettings): string {
  const protocol: EpsonHttpProtocol = settings.protocol === 'https' ? 'https' : 'http';
  const cleanHost = (settings.ipAddress || DEFAULT_EPSON_FISCAL_SETTINGS.ipAddress)
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  return `${protocol}://${cleanHost}/cgi-bin/fpmate.cgi?devid=local_printer&timeout=10000`;
}

/**
 * Sanitizes text so it contains no raw invalid XML characters (&, <, >, quotes, control chars)
 * and keeps descriptions concise for Epson RT thermal printers.
 */
export function sanitizeEpsonXmlDescription(raw: string, maxLength: number = 40): string {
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

/**
 * Resolves the fixed Epson department for Ventilazione IVA regime (default 1).
 * Never distinguishes between 22%, 10%, 4% or 0%.
 */
export function resolveEpsonVentilationDepartment(
  settings: Pick<EpsonFiscalSettings, 'vatVentilationDepartment'>
): number {
  return sanitizeDepartmentNumber(
    settings.vatVentilationDepartment,
    DEFAULT_EPSON_VENTILATION_DEPARTMENT
  );
}

export function resolveEpsonPaymentTagParams(paymentMethod: PaymentMethod): {
  paymentType: '0' | '1';
  description: 'CONTANTI' | 'PAGAMENTO ELETTRONICO';
} {
  if (paymentMethod === 'Contanti') {
    return {
      paymentType: '0',
      description: 'CONTANTI',
    };
  }
  return {
    paymentType: '1',
    description: 'PAGAMENTO ELETTRONICO',
  };
}

export function buildEpsonPrintRecItemTag(params: {
  operator: string;
  description: string;
  quantity: number;
  quantityDecimals?: number;
  unitPrice: number;
  department: number;
}): string {
  const op = escapeXmlAttr(sanitizeEpsonXmlDescription(params.operator || '1', 8));
  const desc = escapeXmlAttr(sanitizeEpsonXmlDescription(params.description, 40));
  const qtyStr = formatXmlDecimal(params.quantity, params.quantityDecimals ?? 2);
  const priceStr = formatXmlDecimal(params.unitPrice, 2);
  return `<printRecItem operator="${op}" description="${desc}" quantity="${qtyStr}" unitPrice="${priceStr}" department="${params.department}" justification="1" />`;
}

export function buildEpsonPrintRecItemAdjustmentTag(params: {
  operator: string;
  description: string;
  amount: number;
  department: number;
  adjustmentType?: '0' | '1' | '2' | '3';
}): string {
  const op = escapeXmlAttr(sanitizeEpsonXmlDescription(params.operator || '1', 8));
  const desc = escapeXmlAttr(sanitizeEpsonXmlDescription(params.description, 40));
  const amountStr = formatXmlDecimal(Math.abs(params.amount), 2);
  const adjType = params.adjustmentType ?? '0';
  return `<printRecItemAdjustment operator="${op}" description="${desc}" department="${params.department}" amount="${amountStr}" adjustmentType="${adjType}" justification="1" />`;
}

export function buildEpsonPrintRecRefundTag(params: {
  operator: string;
  description: string;
  quantity: number;
  quantityDecimals?: number;
  unitPrice: number;
  department: number;
}): string {
  const op = escapeXmlAttr(sanitizeEpsonXmlDescription(params.operator || '1', 8));
  const desc = escapeXmlAttr(sanitizeEpsonXmlDescription(params.description, 40));
  const qtyStr = formatXmlDecimal(params.quantity, params.quantityDecimals ?? 2);
  const priceStr = formatXmlDecimal(Math.abs(params.unitPrice), 2);
  return `<printRecRefund operator="${op}" description="${desc}" quantity="${qtyStr}" unitPrice="${priceStr}" department="${params.department}" justification="1" />`;
}

export function buildEpsonFiscalReceiptXml(
  receipt: Receipt,
  settings: EpsonFiscalSettings
): string {
  const op = escapeXmlAttr(
    sanitizeEpsonXmlDescription(settings.operator || '1', 8)
  );
  const fixedDepartment = resolveEpsonVentilationDepartment(settings);
  const { paymentType, description: paymentDesc } = resolveEpsonPaymentTagParams(
    receipt.paymentMethod
  );

  const fiscalCommands: string[] = [];
  fiscalCommands.push(`<beginFiscalReceipt operator="${op}" />`);

  let itemsSum = 0;
  const isRefundReceipt = receipt.status === 'voided';

  for (const item of receipt.items) {
    const quantityNumber =
      item.unit === 'kg'
        ? Math.max(0.001, item.quantityOrGrams / 1000)
        : Math.max(1, item.quantityOrGrams);
    const quantityDecimals = item.unit === 'kg' ? 3 : 2;
    const lineAmount = calculateLineTotal(
      item.unit,
      item.unitPrice,
      item.quantityOrGrams
    );
    itemsSum = roundCurrency(itemsSum + lineAmount);

    if (isRefundReceipt) {
      fiscalCommands.push(
        buildEpsonPrintRecRefundTag({
          operator: settings.operator || '1',
          description: item.name,
          quantity: quantityNumber,
          quantityDecimals,
          unitPrice: item.unitPrice,
          department: fixedDepartment,
        })
      );
    } else if (item.unitPrice < 0) {
      fiscalCommands.push(
        buildEpsonPrintRecItemAdjustmentTag({
          operator: settings.operator || '1',
          description: item.name,
          amount: Math.abs(lineAmount),
          department: fixedDepartment,
          adjustmentType: '0',
        })
      );
    } else {
      fiscalCommands.push(
        buildEpsonPrintRecItemTag({
          operator: settings.operator || '1',
          description: item.name,
          quantity: quantityNumber,
          quantityDecimals,
          unitPrice: item.unitPrice,
          department: fixedDepartment,
        })
      );
    }
  }

  const targetTotal = roundCurrency(receipt.totalGross);
  const diffFromItems = roundCurrency(itemsSum - targetTotal);
  if (!isRefundReceipt && diffFromItems > 0.009) {
    fiscalCommands.push(
      buildEpsonPrintRecItemAdjustmentTag({
        operator: settings.operator || '1',
        description: receipt.discountLabel || 'SCONTO',
        amount: diffFromItems,
        department: fixedDepartment,
        adjustmentType: '0',
      })
    );
  }

  const paymentStr = formatXmlDecimal(targetTotal, 2);
  fiscalCommands.push(
    `<printRecTotal operator="${op}" description="${paymentDesc}" payment="${paymentStr}" paymentType="${paymentType}" index="1" justification="1" />`
  );
  fiscalCommands.push(`<endFiscalReceipt operator="${op}" />`);

  return `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>
    <printerFiscalReceipt>
      ${fiscalCommands.join('\n      ')}
    </printerFiscalReceipt>
  </s:Body>
</s:Envelope>`;
}

export function buildEpsonNonFiscalTestXml(
  settings: EpsonFiscalSettings,
  storeSettings?: StoreSettings
): string {
  const op = escapeXmlAttr(
    sanitizeEpsonXmlDescription(settings.operator || '1', 8)
  );
  const storeName = sanitizeEpsonXmlDescription(
    storeSettings?.storeName || 'Cassa Pizzeria Morrone',
    38
  );
  const ventDept = resolveEpsonVentilationDepartment(settings);
  const timestamp = new Date().toLocaleString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const lines = [
    '========================================',
    storeName,
    'TEST CONNESSIONE - STAMPA NON FISCALE',
    `Operatore: ${sanitizeEpsonXmlDescription(settings.operator || '1', 8)}`,
    `Reparto Ventilazione IVA: ${ventDept}`,
    `Data/Ora: ${sanitizeEpsonXmlDescription(timestamp, 28)}`,
    'Stampante collegata e pronta',
    '========================================',
  ];

  const commands: string[] = [
    `<beginNonFiscal operator="${op}" />`,
    ...lines.map(
      (line) =>
        `<printNormal operator="${op}" data="${escapeXmlAttr(line)}&#10;" />`
    ),
    `<endNonFiscal operator="${op}" />`,
  ];

  return `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>
    <printerNonFiscal>
      ${commands.join('\n      ')}
    </printerNonFiscal>
  </s:Body>
</s:Envelope>`;
}

export function buildEpsonXReportXml(settings: EpsonFiscalSettings): string {
  const op = escapeXmlAttr(
    sanitizeEpsonXmlDescription(settings.operator || '1', 8)
  );
  return `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>
    <printerFiscalReport>
      <printXReport operator="${op}" />
    </printerFiscalReport>
  </s:Body>
</s:Envelope>`;
}

export function buildEpsonZReportXml(settings: EpsonFiscalSettings): string {
  const op = escapeXmlAttr(
    sanitizeEpsonXmlDescription(settings.operator || '1', 8)
  );
  return `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>
    <printerFiscalReport>
      <printZReport operator="${op}" />
    </printerFiscalReport>
  </s:Body>
</s:Envelope>`;
}

export function buildEpsonClosureSummaryXml(
  summary: ClosureXmlSummary,
  settings: EpsonFiscalSettings,
  storeSettings?: StoreSettings
): string {
  const storeName = sanitizeEpsonXmlDescription(
    storeSettings?.storeName || 'Cassa Pizzeria Morrone',
    38
  );
  const voidedCount = summary.voidedCount ?? 0;
  const voidedTotal = roundCurrency(summary.voidedTotal ?? 0);
  const totalGross = roundCurrency(summary.totalGross ?? 0);
  const cashTotal = roundCurrency(summary.cashTotal ?? 0);
  const cardTotal = roundCurrency(summary.cardTotal ?? 0);
  const adEStatusLine =
    summary.adEStatus === 'inviata'
      ? 'Esito Agenzia Entrate: INVIATA'
      : 'Esito Agenzia Entrate: NON INVIATA';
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
    ? sanitizeEpsonXmlDescription(summary.adEMessage, 40)
    : summary.adEStatus === 'inviata'
    ? 'Trasmissione telematica confermata'
    : 'Corrispettivi non trasmessi ad AdE';

  const lines: string[] = [
    '========================================',
    storeName,
    'RIEPILOGO CHIUSURA CASSA (Z)',
    ...(summary.businessDay ? [`Giornata: ${summary.businessDay}`] : []),
    '----------------------------------------',
    `Scontrini validi: ${summary.receiptsCount ?? 0}`,
    `Scontrini annullati: ${voidedCount}`,
    `Totale Annullamenti: ${formatCurrency(voidedTotal)}`,
    ...(summary.includeMonetaryTotals !== false
      ? [
          '----------------------------------------',
          `Contanti: ${formatCurrency(cashTotal)}`,
          `POS / Carte: ${formatCurrency(cardTotal)}`,
          `TOTALE CORRISPETTIVI: ${formatCurrency(totalGross)}`,
        ]
      : []),
    '----------------------------------------',
    adEStatusLine,
    ...(adESentLabel ? [`Data invio AdE: ${adESentLabel}`] : []),
    adEDetail,
    ...(typeof summary.unsentZCount === 'number' && summary.unsentZCount > 0
      ? [`Chiusure Z non inviate: ${summary.unsentZCount}`]
      : []),
    '========================================',
  ];

  return buildEpsonNonFiscalLinesXml(lines, settings);
}

export function buildEpsonNonFiscalLinesXml(
  lines: string[],
  settings: EpsonFiscalSettings
): string {
  const op = escapeXmlAttr(
    sanitizeEpsonXmlDescription(settings.operator || '1', 8)
  );
  const commands: string[] = [
    `<beginNonFiscal operator="${op}" />`,
    ...lines.map(
      (line) =>
        `<printNormal operator="${op}" data="${escapeXmlAttr(line)}&#10;" />`
    ),
    `<endNonFiscal operator="${op}" />`,
  ];

  return `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>
    <printerNonFiscal>
      ${commands.join('\n      ')}
    </printerNonFiscal>
  </s:Body>
</s:Envelope>`;
}

export interface EpsonPrintDispatchResult {
  ok: boolean;
  simulated: boolean;
  endpointUrl: string;
  xmlSent: string;
  rawResponse?: string;
  errorCode?: string;
  message: string;
}

const EPSON_ERROR_TRANSLATIONS: Record<string, string> = {
  EPTR_COVER_OPEN: 'Sportello carta aperto sulla stampante Epson.',
  EPTR_REC_EMPTY: 'Carta esaurita sulla stampante Epson.',
  EPTR_MECHANICAL: 'Errore meccanico nella stampante fiscale.',
  EPTR_AUTORECOVER: 'Errore termico / tensione temporaneo sulla stampante.',
  EPTR_UNRECOVERABLE: 'Errore hardware irreversibile sulla stampante.',
  EPTR_CUTTER: 'Errore taglierina sulla stampante.',
  SchemaError: 'Errore sintassi XML inviato al registratore.',
  DeviceNotFound: 'Dispositivo local_printer non trovato su Epson RT.',
  TooManyRequests: 'Stampante occupata con altra richiesta.',
  RequestTimeout: 'Timeout interno della stampante fiscale.',
};

export function parseEpsonFiscalXmlResponse(
  rawText: string
): { ok: boolean; code?: string; message: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: false,
      code: 'EMPTY_RESPONSE',
      message: 'Risposta XML vuota dalla stampante fiscale Epson.',
    };
  }

  let successAttr: string | null = null;
  let codeAttr: string | null = null;
  let statusAttr: string | null = null;
  let detailText: string | null = null;

  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(trimmed, 'text/xml');
      const parserError = doc.querySelector('parsererror');
      if (!parserError) {
        const allNodes = Array.from(doc.getElementsByTagName('*'));
        const responseNode =
          allNodes.find(
            (n) =>
              n.localName === 'response' ||
              n.nodeName.toLowerCase().endsWith('response') ||
              n.hasAttribute('success')
          ) ?? null;

        if (responseNode) {
          successAttr = responseNode.getAttribute('success');
          codeAttr = responseNode.getAttribute('code');
          statusAttr = responseNode.getAttribute('status');
        }
        const faultNode = allNodes.find(
          (n) =>
            n.localName === 'faultstring' ||
            n.localName === 'message' ||
            n.localName === 'error'
        );
        if (faultNode?.textContent?.trim()) {
          detailText = faultNode.textContent.trim();
        }
      }
    } catch {
      // Fallback to regex parsing below
    }
  }

  if (successAttr === null) {
    const successMatch = trimmed.match(/success\s*=\s*["'](true|false)["']/i);
    if (successMatch) {
      successAttr = successMatch[1];
    }
  }
  if (codeAttr === null) {
    const codeMatch = trimmed.match(/\bcode\s*=\s*["']([^"']*)["']/i);
    if (codeMatch) {
      codeAttr = codeMatch[1];
    }
  }
  if (statusAttr === null) {
    const statusMatch = trimmed.match(/\bstatus\s*=\s*["']([^"']*)["']/i);
    if (statusMatch) {
      statusAttr = statusMatch[1];
    }
  }

  const normalizedSuccess = successAttr?.trim().toLowerCase();
  const normalizedCode = codeAttr?.trim() || '';

  if (normalizedSuccess === 'true') {
    return {
      ok: true,
      code: normalizedCode || undefined,
      message:
        'Documento inviato e confermato dal Registratore Telematico Epson (success="true").',
    };
  }

  const translated = normalizedCode
    ? EPSON_ERROR_TRANSLATIONS[normalizedCode]
    : undefined;
  if (normalizedSuccess === 'false' || normalizedCode || detailText) {
    const codeLabel = normalizedCode
      ? `Codice errore Epson: ${normalizedCode}`
      : 'Errore Epson RT';
    const extra =
      translated || detailText || (statusAttr ? `Stato: ${statusAttr}` : '');
    return {
      ok: false,
      code: normalizedCode || 'EPSON_ERROR',
      message: extra ? `${codeLabel} — ${extra}` : codeLabel,
    };
  }

  return {
    ok: false,
    code: 'UNRECOGNIZED_XML',
    message: `Risposta stampante non riconosciuta (atteso success="true"): ${trimmed.slice(
      0,
      140
    )}`,
  };
}

export async function sendEpsonFiscalXml(
  xmlPayload: string,
  settings: EpsonFiscalSettings
): Promise<EpsonPrintDispatchResult> {
  const endpointUrl = buildEpsonFiscalEndpoint(settings);

  if (settings.workMode === 'simulation') {
    return {
      ok: true,
      simulated: true,
      endpointUrl,
      xmlSent: xmlPayload,
      message: 'Simulazione offline completata (nessuna chiamata di rete effettuata).',
    };
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        SOAPAction: '""',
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
        message: `Errore HTTP ${response.status} da ${settings.ipAddress}: ${
          rawResponse.trim().slice(0, 140) ||
          response.statusText ||
          'Risposta non valida'
        }`,
      };
    }

    const parsed = parseEpsonFiscalXmlResponse(rawResponse);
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
        message: `Timeout connessione (10s): nessuna risposta da ${endpointUrl}. Verifica che la stampante Epson sia accesa e collegata alla rete.`,
      };
    }

    const isMixedContent =
      typeof window !== 'undefined' &&
      window.location.protocol === 'https:' &&
      settings.protocol === 'http';

    const detail = err instanceof Error ? err.message : 'Errore di rete';
    return {
      ok: false,
      simulated: false,
      endpointUrl,
      xmlSent: xmlPayload,
      errorCode: 'NETWORK_ERROR',
      message: isMixedContent
        ? `Errore di rete verso ${endpointUrl} (${detail}). Il browser HTTPS può bloccare richieste dirette verso http://${settings.ipAddress}: seleziona HTTPS nelle Impostazioni Cassa oppure usa la rete locale.`
        : `Impossibile raggiungere la stampante Epson su ${endpointUrl} (${detail}).`,
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}
