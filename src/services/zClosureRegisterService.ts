import {
  ClosureXmlSummary,
  EpsonFiscalSettings,
  StoreSettings,
  ZClosureRecord,
  ZClosureSource,
} from '../types/pos';
import { getLocalDateKey, roundCurrency } from '../utils/posCalculations';
import {
  CustomQ3xDispatchResult,
  buildCustomQ3xClosureSummarySlipXml,
  buildCustomQ3xEndpoint,
  buildCustomQ3xUnsentZClosuresSlipXml,
  buildCustomQ3xZReportXml,
  sanitizeCustomXmlText,
  sendCustomQ3xXml,
} from './customQ3xRtService';
import {
  EpsonPrintDispatchResult,
  buildEpsonClosureSummaryXml,
  buildEpsonFiscalEndpoint,
  buildEpsonNonFiscalLinesXml,
  buildEpsonZReportXml,
  sendEpsonFiscalXml,
} from './epsonFiscalService';

export const Z_CLOSURE_REGISTER_STORAGE_KEY = 'morrone_registro_chiusure_z_v1';
export const Z_REGISTER_RESET_KEY = 'morrone_z_register_cleared_v3';
export const Z_REGISTER_UPDATED_EVENT = 'morrone-z-register-updated';
export const UNSENT_Z_SLIP_EVENT = 'morrone-unsent-z-slip';

export interface UnsentZSlipPayload {
  unsentCount: number;
  unsentRecords: ZClosureRecord[];
  lines: string[];
  xmlSent: string;
  rtDispatch: CustomQ3xDispatchResult | EpsonPrintDispatchResult;
  triggeredAt: string;
  reasonMessage: string;
}

function emitRegisterUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(Z_REGISTER_UPDATED_EVENT));
  }
}

function ensureOneTimeRegisterReset(): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.localStorage.getItem(Z_REGISTER_RESET_KEY) !== '1') {
      window.localStorage.removeItem(Z_CLOSURE_REGISTER_STORAGE_KEY);
      window.localStorage.setItem(Z_REGISTER_RESET_KEY, '1');
    }
  } catch {
    // Ignore storage access errors
  }
}

ensureOneTimeRegisterReset();

export function loadZClosureRegister(): ZClosureRecord[] {
  if (typeof window === 'undefined') return [];
  ensureOneTimeRegisterReset();
  try {
    const raw = window.localStorage.getItem(Z_CLOSURE_REGISTER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as ZClosureRecord[])
      .filter((item) => item && typeof item.id === 'string' && typeof item.zNumber === 'number')
      .sort((a, b) => {
        if (b.zNumber !== a.zNumber) return b.zNumber - a.zNumber;
        return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
      });
  } catch {
    return [];
  }
}

export function saveZClosureRegister(records: ZClosureRecord[]): ZClosureRecord[] {
  const sorted = [...records].sort((a, b) => {
    if (b.zNumber !== a.zNumber) return b.zNumber - a.zNumber;
    return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
  });
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(Z_CLOSURE_REGISTER_STORAGE_KEY, JSON.stringify(sorted));
      emitRegisterUpdated();
    } catch {
      // Ignore storage quota errors
    }
  }
  return sorted;
}

export function clearZClosureRegister(): ZClosureRecord[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(Z_CLOSURE_REGISTER_STORAGE_KEY);
      window.localStorage.setItem(Z_REGISTER_RESET_KEY, '1');
      emitRegisterUpdated();
    } catch {
      // Ignore storage quota errors
    }
  }
  return [];
}

export function getUnsentZClosures(records?: ZClosureRecord[]): ZClosureRecord[] {
  const list = records ?? loadZClosureRegister();
  return list.filter((r) => r.adEStatus === 'non_inviata');
}

export function getNextZClosureNumber(records?: ZClosureRecord[]): number {
  const list = records ?? loadZClosureRegister();
  if (list.length === 0) return 1;
  return Math.max(...list.map((r) => r.zNumber)) + 1;
}

export function appendZClosureRecord(
  input: Omit<ZClosureRecord, 'id' | 'zNumber'>
): {
  record: ZClosureRecord;
  allRecords: ZClosureRecord[];
  unsentCount: number;
} {
  const existing = loadZClosureRegister();
  const nextZNumber = getNextZClosureNumber(existing);
  const record: ZClosureRecord = {
    ...input,
    id: `z-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    zNumber: nextZNumber,
  };
  const allRecords = saveZClosureRegister([record, ...existing]);
  return {
    record,
    allRecords,
    unsentCount: getUnsentZClosures(allRecords).length,
  };
}

export function markAllUnsentZClosuresSent(message?: string): {
  updatedCount: number;
  sentAt: string;
  allRecords: ZClosureRecord[];
} {
  const existing = loadZClosureRegister();
  const sentAt = new Date().toISOString();
  let updatedCount = 0;
  const next = existing.map((rec) => {
    if (rec.adEStatus !== 'non_inviata') return rec;
    updatedCount += 1;
    return {
      ...rec,
      adEStatus: 'inviata' as const,
      adESentAt: sentAt,
      adEMessage:
        message ||
        "Trasmessa all'Agenzia delle Entrate (contatore chiusure non inviate azzerato).",
    };
  });
  const allRecords = saveZClosureRegister(next);
  return { updatedCount, sentAt, allRecords };
}

function formatBusinessDayIt(businessDay: string, fallbackTimestamp: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(businessDay.trim());
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return new Date(fallbackTimestamp).toLocaleDateString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function buildUnsentZClosuresSlipLines(
  unsentRecords: ZClosureRecord[],
  storeSettings?: StoreSettings
): string[] {
  const storeName = sanitizeCustomXmlText(
    storeSettings?.storeName || 'Panificio Pizzeria Morrone',
    32
  );
  const nowStr = new Date().toLocaleString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const sortedAsc = [...unsentRecords].sort((a, b) => a.zNumber - b.zNumber);
  const detailLines = sortedAsc.map((r) => {
    const dayStr = formatBusinessDayIt(r.businessDay, r.timestamp);
    const timeStr = new Date(r.timestamp).toLocaleTimeString('it-IT', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const eur = (r.totalGross ?? 0).toFixed(2).replace('.', ',');
    return `Z#${String(r.zNumber).padStart(3, '0')} ${dayStr} ${timeStr} EUR ${eur}`;
  });

  return [
    '================================',
    storeName,
    'AVVISO CHIUSURE Z NON INVIATE',
    'AGENZIA DELLE ENTRATE',
    '--------------------------------',
    `CHIUSURE NON INVIATE: ${unsentRecords.length}`,
    `Data stampa: ${nowStr}`,
    '--------------------------------',
    ...(detailLines.length > 0 ? detailLines : ['Nessuna chiusura in sospeso']),
    '--------------------------------',
    'Inviare i corrispettivi su RT',
    'per azzerare il conteggio.',
    '================================',
  ];
}

export async function dispatchUnsentZClosuresSlip(
  unsentRecords: ZClosureRecord[],
  rtSettings: EpsonFiscalSettings,
  storeSettings?: StoreSettings,
  options?: {
    emitModalEvent?: boolean;
    reasonMessage?: string;
  }
): Promise<UnsentZSlipPayload> {
  const lines = buildUnsentZClosuresSlipLines(unsentRecords, storeSettings);
  const isCustom = rtSettings.activeDriver === 'custom-q3x-rt';

  let xmlSent: string;
  let rtDispatch: CustomQ3xDispatchResult | EpsonPrintDispatchResult;

  if (isCustom) {
    xmlSent = buildCustomQ3xUnsentZClosuresSlipXml(
      lines,
      rtSettings.customQ3x.operator
    );
    rtDispatch = await sendCustomQ3xXml(xmlSent, rtSettings.customQ3x);
  } else {
    xmlSent = buildEpsonNonFiscalLinesXml(lines, rtSettings);
    rtDispatch = await sendEpsonFiscalXml(xmlSent, rtSettings);
  }

  // Mark slipPrintedForUnsent on pending records
  const current = loadZClosureRegister();
  const pendingIds = new Set(unsentRecords.map((r) => r.id));
  if (pendingIds.size > 0) {
    saveZClosureRegister(
      current.map((r) =>
        pendingIds.has(r.id) ? { ...r, slipPrintedForUnsent: true } : r
      )
    );
  }

  const payload: UnsentZSlipPayload = {
    unsentCount: unsentRecords.length,
    unsentRecords,
    lines,
    xmlSent,
    rtDispatch,
    triggeredAt: new Date().toISOString(),
    reasonMessage:
      options?.reasonMessage ||
      `Chiusura Z non trasmessa all'Agenzia delle Entrate. Totale chiusure Z non inviate: ${unsentRecords.length}.`,
  };

  if (options?.emitModalEvent !== false && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(UNSENT_Z_SLIP_EVENT, { detail: payload }));
  }

  return payload;
}

export async function executeAndRegisterZClosure(params: {
  rtSettings: EpsonFiscalSettings;
  storeSettings?: StoreSettings;
  source?: ZClosureSource;
  businessDay?: string;
  receiptsCount?: number;
  voidedCount?: number;
  voidedTotal?: number;
  totalGross?: number;
  cashTotal?: number;
  cardTotal?: number;
  preExecutedDispatch?: CustomQ3xDispatchResult | EpsonPrintDispatchResult | null;
  skipRtCall?: boolean;
  emitSlipModalOnUnsent?: boolean;
}): Promise<{
  record: ZClosureRecord;
  dispatch: CustomQ3xDispatchResult | EpsonPrintDispatchResult;
  resetCount: number;
  unsentCount: number;
  slipPayload?: UnsentZSlipPayload;
}> {
  const {
    rtSettings,
    storeSettings,
    businessDay = getLocalDateKey(),
    receiptsCount = 0,
    voidedCount = 0,
    voidedTotal = 0,
    totalGross = 0,
    cashTotal = 0,
    cardTotal = 0,
    preExecutedDispatch = null,
    skipRtCall = false,
    emitSlipModalOnUnsent = true,
  } = params;

  const isCustom = rtSettings.activeDriver === 'custom-q3x-rt';
  const defaultSource: ZClosureSource =
    params.source || (isCustom ? 'custom-q3x-rt' : 'epson-rt');
  const activeWorkMode = isCustom
    ? rtSettings.customQ3x.workMode
    : rtSettings.workMode;
  const endpointUrl = isCustom
    ? buildCustomQ3xEndpoint(rtSettings.customQ3x.ipAddress)
    : buildEpsonFiscalEndpoint(rtSettings);

  const roundedVoidedTotal = roundCurrency(voidedTotal);

  let dispatch: CustomQ3xDispatchResult | EpsonPrintDispatchResult;
  if (preExecutedDispatch) {
    dispatch = preExecutedDispatch;
  } else if (skipRtCall) {
    const zXml = isCustom
      ? buildCustomQ3xZReportXml()
      : buildEpsonZReportXml(rtSettings);
    dispatch = {
      ok: false,
      simulated: activeWorkMode === 'simulation',
      endpointUrl,
      xmlSent: zXml,
      errorCode: 'RT_SKIPPED',
      message:
        'Chiusura cassa locale eseguita senza invio telematico al Registratore RT.',
    };
  } else if (isCustom) {
    dispatch = await sendCustomQ3xXml(
      buildCustomQ3xZReportXml(),
      rtSettings.customQ3x
    );
  } else {
    dispatch = await sendEpsonFiscalXml(
      buildEpsonZReportXml(rtSettings),
      rtSettings
    );
  }

  // Only a real non-simulated RT confirmation counts as transmitted to Agenzia delle Entrate
  const isSentToAdE = !dispatch.simulated && dispatch.ok;
  const nowIso = new Date().toISOString();

  let resetCount = 0;
  if (isSentToAdE) {
    const resetRes = markAllUnsentZClosuresSent(
      "Trasmessa all'Agenzia delle Entrate con invio RT riuscito."
    );
    resetCount = resetRes.updatedCount;
  }

  const adEMessage = isSentToAdE
    ? dispatch.message
    : dispatch.simulated
    ? 'Simulazione offline: corrispettivi NON trasmessi all’Agenzia delle Entrate.'
    : `Invio Agenzia delle Entrate non riuscito: ${dispatch.message}`;

  const pendingUnsentCount = isSentToAdE
    ? 0
    : getUnsentZClosures().length + 1;

  const includeMonetaryTotals = true;
  const roundedTotalGross = roundCurrency(totalGross);
  const roundedCashTotal = roundCurrency(cashTotal);
  const roundedCardTotal = roundCurrency(cardTotal);

  const closureSummary: ClosureXmlSummary = {
    businessDay,
    receiptsCount,
    voidedCount,
    voidedTotal: roundedVoidedTotal,
    includeMonetaryTotals,
    totalGross: roundedTotalGross,
    cashTotal: roundedCashTotal,
    cardTotal: roundedCardTotal,
    adEStatus: isSentToAdE ? 'inviata' : 'non_inviata',
    adESentAt: isSentToAdE ? nowIso : undefined,
    adEMessage,
    unsentZCount: pendingUnsentCount,
  };

  const summaryXml = isCustom
    ? buildCustomQ3xClosureSummarySlipXml(
        closureSummary,
        storeSettings,
        rtSettings.customQ3x.operator
      )
    : buildEpsonClosureSummaryXml(closureSummary, rtSettings, storeSettings);

  if (!preExecutedDispatch && !skipRtCall && isSentToAdE) {
    if (isCustom) {
      await sendCustomQ3xXml(summaryXml, rtSettings.customQ3x);
    } else {
      await sendEpsonFiscalXml(summaryXml, rtSettings);
    }
  }

  const hasSummaryInXml =
    /Totale Annullamenti/i.test(dispatch.xmlSent) &&
    /Agenzia/i.test(dispatch.xmlSent);
  const finalXmlSent = hasSummaryInXml
    ? dispatch.xmlSent
    : `${dispatch.xmlSent}\n\n${summaryXml}`;
  dispatch = {
    ...dispatch,
    xmlSent: finalXmlSent,
  };

  const appended = appendZClosureRecord({
    timestamp: nowIso,
    businessDay,
    source: defaultSource,
    workMode: activeWorkMode,
    endpointUrl,
    receiptsCount,
    voidedCount,
    voidedTotal: roundedVoidedTotal,
    totalGross: roundedTotalGross,
    cashTotal: roundedCashTotal,
    cardTotal: roundedCardTotal,
    adEStatus: isSentToAdE ? 'inviata' : 'non_inviata',
    adESentAt: isSentToAdE ? nowIso : undefined,
    adEMessage,
    xmlSent: finalXmlSent,
  });

  let slipPayload: UnsentZSlipPayload | undefined;
  if (!isSentToAdE) {
    const allUnsent = getUnsentZClosures(appended.allRecords);
    slipPayload = await dispatchUnsentZClosuresSlip(
      allUnsent,
      rtSettings,
      storeSettings,
      {
        emitModalEvent: emitSlipModalOnUnsent,
        reasonMessage: adEMessage,
      }
    );
  }

  return {
    record: appended.record,
    dispatch,
    resetCount,
    unsentCount: isSentToAdE ? 0 : appended.unsentCount,
    slipPayload,
  };
}
