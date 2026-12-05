import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Ban,
  Banknote,
  Calendar,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Eye,
  FileCode2,
  FileText,
  History,
  Loader2,
  Lock,
  LockOpen,
  Plus,
  Printer,
  Receipt as ReceiptIcon,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
} from 'lucide-react';
import { CustomQ3xDispatchResult } from '../services/customQ3xRtService';
import {
  EpsonPrintDispatchResult,
  loadEpsonFiscalSettings,
} from '../services/epsonFiscalService';
import {
  Z_REGISTER_UPDATED_EVENT,
  clearZClosureRegister,
  dispatchUnsentZClosuresSlip,
  executeAndRegisterZClosure,
  getUnsentZClosures,
  loadZClosureRegister,
  markAllUnsentZClosuresSent,
} from '../services/zClosureRegisterService';
import {
  ActiveCashSessionSummary,
  CashMovement,
  CashSession,
  EpsonFiscalSettings,
  Receipt,
  StoreSettings,
  VatRate,
  ZClosureRecord,
} from '../types/pos';
import {
  formatCurrency,
  formatDateTime,
  formatTime,
  getLocalDateKey,
  isSameLocalDate,
  roundCurrency,
} from '../utils/posCalculations';

interface HistoryClosureViewProps {
  receipts: Receipt[];
  storeSettings: StoreSettings;
  epsonSettings?: EpsonFiscalSettings;
  fattureCount?: number;
  activeSession: ActiveCashSessionSummary | null;
  movements?: CashMovement[];
  closedSessions: CashSession[];
  isClosingSession: boolean;
  sessionError: string | null;
  onOpenCashModal: () => void;
  onOpenMovementModal: () => void;
  onOpenFatture?: () => void;
  onCloseCashSession: (
    sessionId: string,
    totaleContantiContati: number,
    noteChiusura: string
  ) => Promise<void>;
  onClearClosedSessions?: () => Promise<void>;
  onClearCashMovements?: () => Promise<void>;
  onVoidReceipt: (receiptId: string) => void;
  onInspectReceipt: (receipt: Receipt) => void;
  onRefreshData?: () => void;
  isRefreshing?: boolean;
}

export const HistoryClosureView: React.FC<HistoryClosureViewProps> = ({
  receipts,
  storeSettings,
  epsonSettings,
  fattureCount = 0,
  activeSession,
  movements = [],
  closedSessions,
  isClosingSession,
  sessionError,
  onOpenCashModal,
  onOpenMovementModal,
  onOpenFatture,
  onCloseCashSession,
  onClearClosedSessions,
  onClearCashMovements,
  onVoidReceipt,
  onInspectReceipt,
  onRefreshData,
  isRefreshing = false,
}) => {
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateKey());
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'voided'>('all');
  const [confirmVoidId, setConfirmVoidId] = useState<string | null>(null);
  const [showPrintableClosure, setShowPrintableClosure] = useState<boolean>(false);

  // Z-Closure physical cash count inputs
  const [countedCashInput, setCountedCashInput] = useState<string>('');
  const [closingNotes, setClosingNotes] = useState<string>('');
  const [closingLocalError, setClosingLocalError] = useState<string | null>(null);
  const [lastClosedBanner, setLastClosedBanner] = useState<string | null>(null);

  // Fiscal RT Azzeramento Z state (double confirmation)
  const [zConfirmStep, setZConfirmStep] = useState<0 | 1 | 2>(0);
  const [zDispatching, setZDispatching] = useState<boolean>(false);
  const [zResult, setZResult] = useState<
    CustomQ3xDispatchResult | EpsonPrintDispatchResult | null
  >(null);
  const [showZXml, setShowZXml] = useState<boolean>(false);

  // Registro Chiusure Z state
  const [zRegister, setZRegister] = useState<ZClosureRecord[]>(() =>
    loadZClosureRegister()
  );
  const [zRegisterFilter, setZRegisterFilter] = useState<
    'all' | 'non_inviata' | 'inviata'
  >('all');
  const [expandedZXmlId, setExpandedZXmlId] = useState<string | null>(null);
  const [confirmManualAdEReset, setConfirmManualAdEReset] = useState(false);
  const [confirmClearZRegister, setConfirmClearZRegister] = useState(false);
  const [confirmClearClosedSessions, setConfirmClearClosedSessions] =
    useState(false);
  const [clearingClosedSessions, setClearingClosedSessions] = useState(false);
  const [zRegisterNotice, setZRegisterNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [sendingPendingAdE, setSendingPendingAdE] = useState(false);

  useEffect(() => {
    const refreshRegister = () => {
      setZRegister(loadZClosureRegister());
    };
    window.addEventListener(Z_REGISTER_UPDATED_EVENT, refreshRegister);
    return () => {
      window.removeEventListener(Z_REGISTER_UPDATED_EVENT, refreshRegister);
    };
  }, []);

  const unsentZClosures = useMemo(
    () => getUnsentZClosures(zRegister),
    [zRegister]
  );

  const filteredZRegister = useMemo(() => {
    if (zRegisterFilter === 'all') return zRegister;
    return zRegister.filter((rec) => rec.adEStatus === zRegisterFilter);
  }, [zRegister, zRegisterFilter]);

  const dayReceipts = useMemo(() => {
    return receipts
      .filter((r) => isSameLocalDate(r.timestamp, selectedDate))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [receipts, selectedDate]);

  const filteredReceipts = useMemo(() => {
    if (statusFilter === 'all') return dayReceipts;
    return dayReceipts.filter((r) => r.status === statusFilter);
  }, [dayReceipts, statusFilter]);

  const summary = useMemo(() => {
    const valid = dayReceipts.filter((r) => r.status === 'completed');
    const voided = dayReceipts.filter((r) => r.status === 'voided');

    let totalGross = 0;
    let totalDiscounts = 0;
    let cashTotal = 0;
    let cashCount = 0;
    let posTotal = 0;
    let posCount = 0;
    let creditCardTotal = 0;
    let creditCardCount = 0;

    const vatTotals: Record<VatRate, { net: number; vat: number; gross: number }> = {
      4: { net: 0, vat: 0, gross: 0 },
      10: { net: 0, vat: 0, gross: 0 },
      22: { net: 0, vat: 0, gross: 0 },
    };

    for (const r of valid) {
      totalGross = roundCurrency(totalGross + r.totalGross);
      totalDiscounts = roundCurrency(totalDiscounts + r.discountAmount);

      if (r.paymentMethod === 'Contanti') {
        cashTotal = roundCurrency(cashTotal + r.totalGross);
        cashCount += 1;
      } else if (r.paymentMethod === 'Carta di Credito') {
        creditCardTotal = roundCurrency(creditCardTotal + r.totalGross);
        creditCardCount += 1;
      } else {
        posTotal = roundCurrency(posTotal + r.totalGross);
        posCount += 1;
      }

      for (const row of r.vatBreakdown || []) {
        const bucket = vatTotals[row.rate];
        if (!bucket) continue;
        bucket.net = roundCurrency(bucket.net + row.net);
        bucket.vat = roundCurrency(bucket.vat + row.vat);
        bucket.gross = roundCurrency(bucket.gross + row.gross);
      }
    }

    const cardTotal = roundCurrency(posTotal + creditCardTotal);
    const cardCount = posCount + creditCardCount;
    const isVentilated = storeSettings.vatMode === 'ventilata';
    const totalNet = roundCurrency(vatTotals[4].net + vatTotals[10].net + vatTotals[22].net);
    const totalVat = roundCurrency(vatTotals[4].vat + vatTotals[10].vat + vatTotals[22].vat);
    const voidedTotal = roundCurrency(
      voided.reduce((acc, r) => acc + r.totalGross, 0)
    );

    return {
      validCount: valid.length,
      voidedCount: voided.length,
      voidedTotal,
      totalGross,
      totalNet,
      totalVat,
      totalDiscounts,
      cashTotal,
      cashCount,
      posTotal,
      posCount,
      creditCardTotal,
      creditCardCount,
      cardTotal,
      cardCount,
      vatTotals,
      isVentilated,
    };
  }, [dayReceipts, storeSettings.vatMode]);

  const parsedCountedCash = Number(countedCashInput.replace(',', '.'));
  const hasCountedCashInput =
    countedCashInput.trim() !== '' &&
    Number.isFinite(parsedCountedCash) &&
    parsedCountedCash >= 0;

  const liveDifference = useMemo(() => {
    if (!activeSession || !hasCountedCashInput) return null;
    return roundCurrency(
      parsedCountedCash - activeSession.totaleContantiAtteso
    );
  }, [activeSession, hasCountedCashInput, parsedCountedCash]);

  const latestZForSelectedDate = useMemo(
    () => zRegister.find((rec) => rec.businessDay === selectedDate) ?? null,
    [zRegister, selectedDate]
  );

  const activeRtSettings = epsonSettings || loadEpsonFiscalSettings();
  const isCustomRtActive = activeRtSettings.activeDriver === 'custom-q3x-rt';

  const handleConfirmClosure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession) return;
    if (!hasCountedCashInput) {
      setClosingLocalError(
        'Inserisci i contanti contati fisicamente nel cassetto prima di confermare.'
      );
      return;
    }

    setClosingLocalError(null);
    setLastClosedBanner(null);

    try {
      const cashExpectedForSession = activeSession.venditeContanti;
      const cardTotalForSession = activeSession.totaleCarta;
      await onCloseCashSession(
        activeSession.session.id,
        roundCurrency(parsedCountedCash),
        closingNotes.trim()
      );

      const zOutcome = await executeAndRegisterZClosure({
        rtSettings: activeRtSettings,
        storeSettings,
        source: 'chiusura-cassa',
        businessDay: selectedDate,
        receiptsCount: summary.validCount,
        voidedCount: summary.voidedCount,
        voidedTotal: summary.voidedTotal,
        totalGross:
          summary.totalGross > 0
            ? summary.totalGross
            : roundCurrency(cashExpectedForSession + cardTotalForSession),
        cashTotal: summary.cashTotal || cashExpectedForSession,
        cardTotal: summary.cardTotal || cardTotalForSession,
        emitSlipModalOnUnsent: true,
      });

      setZRegister(loadZClosureRegister());
      setZResult(zOutcome.dispatch);
      setCountedCashInput('');
      setClosingNotes('');
      setLastClosedBanner(
        zOutcome.record.adEStatus === 'inviata'
          ? `Chiusura #Z${zOutcome.record.zNumber} registrata e trasmessa all'Agenzia delle Entrate.`
          : `Chiusura #Z${zOutcome.record.zNumber} salvata nel Registro Z come NON INVIATA all'Agenzia delle Entrate (totale non inviate: ${zOutcome.unsentCount}). Scontrino avviso generato.`
      );
    } catch {
      // handled by sessionError prop
    }
  };

  const handlePrintClosure = () => {
    setShowPrintableClosure(true);
    setTimeout(() => {
      try {
        window.print();
      } catch {
        // ignore iframe print restrictions
      }
    }, 80);
  };

  const handleExecuteFiscalZReport = async () => {
    if (zDispatching) return;
    setZDispatching(true);
    setZResult(null);
    setShowZXml(false);
    setZRegisterNotice(null);

    const outcome = await executeAndRegisterZClosure({
      rtSettings: activeRtSettings,
      storeSettings,
      source: isCustomRtActive ? 'custom-q3x-rt' : 'epson-rt',
      businessDay: selectedDate,
      receiptsCount: summary.validCount,
      voidedCount: summary.voidedCount,
      voidedTotal: summary.voidedTotal,
      totalGross: summary.totalGross,
      cashTotal: summary.cashTotal,
      cardTotal: summary.cardTotal,
      emitSlipModalOnUnsent: true,
    });

    setZDispatching(false);
    setZResult(outcome.dispatch);
    setZRegister(loadZClosureRegister());
    if (outcome.dispatch.simulated) {
      setShowZXml(true);
    }
    if (outcome.record.adEStatus === 'inviata') {
      setZRegisterNotice({
        ok: true,
        text:
          outcome.resetCount > 0
            ? `Chiusura Z#${outcome.record.zNumber} inviata all'Agenzia delle Entrate. Azzerate ${outcome.resetCount} chiusure Z in sospeso.`
            : `Chiusura Z#${outcome.record.zNumber} inviata all'Agenzia delle Entrate.`,
      });
    } else {
      setZRegisterNotice({
        ok: false,
        text: `Chiusura Z#${outcome.record.zNumber} NON inviata all'Agenzia delle Entrate. Emesso scontrino con ${outcome.unsentCount} chiusure non inviate.`,
      });
    }
  };

  const handlePrintUnsentSlipNow = async () => {
    if (unsentZClosures.length === 0) return;
    await dispatchUnsentZClosuresSlip(
      unsentZClosures,
      activeRtSettings,
      storeSettings,
      {
        emitModalEvent: true,
        reasonMessage: `Ristampa avviso: ${unsentZClosures.length} ${
          unsentZClosures.length === 1
            ? 'chiusura Z non inviata'
            : 'chiusure Z non inviate'
        } all'Agenzia delle Entrate.`,
      }
    );
    setZRegister(loadZClosureRegister());
  };

  const handleTransmitPendingZToAdE = async () => {
    if (sendingPendingAdE || unsentZClosures.length === 0) return;
    setSendingPendingAdE(true);
    setZRegisterNotice(null);

    const outcome = await executeAndRegisterZClosure({
      rtSettings: activeRtSettings,
      storeSettings,
      source: isCustomRtActive ? 'custom-q3x-rt' : 'epson-rt',
      businessDay: selectedDate,
      receiptsCount: summary.validCount,
      voidedCount: summary.voidedCount,
      voidedTotal: summary.voidedTotal,
      totalGross: summary.totalGross,
      cashTotal: summary.cashTotal,
      cardTotal: summary.cardTotal,
      emitSlipModalOnUnsent: true,
    });

    setSendingPendingAdE(false);
    setZRegister(loadZClosureRegister());
    if (outcome.record.adEStatus === 'inviata') {
      setZRegisterNotice({
        ok: true,
        text: `Invio riuscito all'Agenzia delle Entrate! Contatore chiusure Z non inviate azzerato a 0 (${outcome.resetCount} precedenti marcate inviate).`,
      });
    } else {
      setZRegisterNotice({
        ok: false,
        text: outcome.dispatch.simulated
          ? `Impossibile inviare in Simulazione Offline: passa a "Stampa Reale (Rete LAN)" nelle Impostazioni Cassa. Chiusure non inviate: ${outcome.unsentCount}.`
          : `Trasmissione all'Agenzia delle Entrate non riuscita (${outcome.dispatch.message}). Chiusure non inviate: ${outcome.unsentCount}.`,
      });
    }
  };

  const handleConfirmManualAdESent = () => {
    const res = markAllUnsentZClosuresSent(
      "Confermato dall'operatore come trasmessa all'Agenzia delle Entrate da tastiera RT."
    );
    setZRegister(res.allRecords);
    setConfirmManualAdEReset(false);
    setZRegisterNotice({
      ok: true,
      text: `${res.updatedCount} ${
        res.updatedCount === 1 ? 'chiusura Z segnata' : 'chiusure Z segnate'
      } come inviate all'Agenzia delle Entrate. Contatore azzerato a 0.`,
    });
  };

  const handleClearZRegister = () => {
    const cleared = clearZClosureRegister();
    setZRegister(cleared);
    setExpandedZXmlId(null);
    setConfirmClearZRegister(false);
    setConfirmManualAdEReset(false);
    setZRegisterNotice({
      ok: true,
      text: 'Registro delle Chiusure Z cancellato.',
    });
  };

  const handleClearClosedSessions = async () => {
    const clearFn = onClearCashMovements || onClearClosedSessions;
    if (!clearFn || clearingClosedSessions) return;
    setClearingClosedSessions(true);
    try {
      await clearFn();
      setConfirmClearClosedSessions(false);
      setLastClosedBanner('Movimenti cassa cancellati.');
    } catch {
      // error displayed via sessionError prop
    } finally {
      setClearingClosedSessions(false);
    }
  };

  const formattedDateLabel = new Date(`${selectedDate}T12:00:00`).toLocaleDateString('it-IT', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="flex-1 overflow-y-auto pos-scroll p-4 lg:p-6 max-w-[1440px] w-full mx-auto space-y-6">
      {/* Top header & date selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900 tracking-tight">
            Storico Scontrini e Chiusura Giornaliera
          </h1>
          <p className="text-sm text-stone-500 capitalize mt-0.5">{formattedDateLabel}</p>
        </div>

        <div className="flex items-center gap-3">
          {onRefreshData && (
            <button
              type="button"
              onClick={onRefreshData}
              disabled={isRefreshing}
              className="h-11 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 disabled:opacity-60 text-sm font-bold text-stone-800 flex items-center gap-2 whitespace-nowrap shrink-0 active:scale-[0.98] transition-all"
            >
              <RefreshCw
                className={`w-4 h-4 text-orange-700 ${
                  isRefreshing ? 'animate-spin' : ''
                }`}
              />
              <span>{isRefreshing ? 'Allineamento...' : 'Allinea'}</span>
            </button>
          )}
          <div className="relative flex items-center">
            <Calendar className="w-4 h-4 text-stone-500 absolute left-3.5 pointer-events-none" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              aria-label="Seleziona data"
              className="h-11 pl-10 pr-3 rounded-xl border border-stone-300 bg-white text-sm font-semibold font-mono-num text-stone-800 focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>
          {selectedDate !== getLocalDateKey() && (
            <button
              type="button"
              onClick={() => setSelectedDate(getLocalDateKey())}
              className="h-11 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-sm font-semibold text-stone-700 flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Oggi</span>
            </button>
          )}
        </div>
      </div>

      {lastClosedBanner && (
        <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50 flex items-center gap-3 text-sm font-bold text-emerald-900">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
          <span>{lastClosedBanner}</span>
        </div>
      )}

      {/* Sessione Cassa Attiva & Chiusura Giornaliera (Report Z) */}
      <section className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 bg-stone-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                activeSession
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {activeSession ? (
                <LockOpen className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="text-base font-extrabold text-stone-900">
                {activeSession
                  ? `Sessione Cassa #${activeSession.session.id.length > 10 ? activeSession.session.id.slice(0, 8).toUpperCase() : activeSession.session.id} · Aperta`
                  : 'Nessuna Sessione Cassa Aperta'}
              </h2>
              <p className="text-xs text-stone-500 font-mono-num">
                {activeSession
                  ? `Aperta il ${formatDateTime(activeSession.session.aperturaOra)} · Fondo iniziale ${formatCurrency(activeSession.session.fondoIniziale)}`
                  : 'Apri la cassa con il fondo iniziale per iniziare a registrare vendite e movimenti'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {onOpenFatture && (
              <button
                type="button"
                onClick={onOpenFatture}
                className="h-10 px-3.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-bold flex items-center gap-1.5 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileText className="w-4 h-4 text-orange-700" />
                <span>Archivio Fatture ({fattureCount})</span>
              </button>
            )}

            <button
              type="button"
              disabled={zDispatching}
              onClick={() => setZConfirmStep(1)}
              className="h-10 px-4 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white text-xs font-extrabold flex items-center gap-1.5 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              {zDispatching ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Printer className="w-4 h-4" />
              )}
              <span>Chiusura Fiscale RT (Azzeramento Z)</span>
            </button>

            {activeSession ? (
              <button
                type="button"
                onClick={onOpenMovementModal}
                className="h-10 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-bold flex items-center gap-1.5 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 text-orange-700" />
                <span>Entrata / Uscita Cassa</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenCashModal}
                className="h-10 px-4 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-xs font-extrabold flex items-center gap-2 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
              >
                <LockOpen className="w-4 h-4" />
                <span>Apri Cassa Giornaliera</span>
              </button>
            )}
          </div>
        </div>

        {zResult && (
          <div
            role={zResult.ok ? 'status' : 'alert'}
            className={`mx-5 mt-4 rounded-xl border p-3.5 space-y-2 ${
              zResult.ok
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : 'border-red-300 bg-red-50 text-red-950'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                {zResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-extrabold">
                    {zResult.simulated
                      ? 'Azzeramento Fiscale Z — Simulazione Offline'
                      : zResult.ok
                      ? 'Azzeramento Fiscale Z inviato con successo'
                      : 'Errore invio Azzeramento Fiscale Z'}
                  </p>
                  <p className="text-xs opacity-90 mt-0.5 break-words">{zResult.message}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowZXml((p) => !p)}
                className="h-8 px-2.5 rounded-lg bg-white border border-black/15 text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                <span>{showZXml ? 'Nascondi XML' : 'XML Z'}</span>
              </button>
            </div>
            {showZXml && (
              <pre className="p-2.5 rounded-lg bg-stone-950 text-emerald-300 font-mono-num text-[11px] overflow-x-auto">
                {zResult.xmlSent}
              </pre>
            )}
          </div>
        )}

        {activeSession && (
          <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Calcolo automatico contanti attesi + carta + movimenti */}
            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5">
                  <span className="text-[11px] font-bold text-stone-500 uppercase">
                    Fondo Iniziale
                  </span>
                  <p className="mt-1 text-lg font-extrabold font-mono-num text-stone-900">
                    {formatCurrency(activeSession.session.fondoIniziale)}
                  </p>
                </div>

                <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5">
                  <span className="text-[11px] font-bold text-stone-500 uppercase">
                    Vendite + Entrate Contanti
                  </span>
                  <p className="mt-1 text-lg font-extrabold font-mono-num text-emerald-700">
                    +
                    {formatCurrency(
                      roundCurrency(
                        activeSession.venditeContanti +
                          activeSession.entrateContanti
                      )
                    )}
                  </p>
                </div>

                <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5">
                  <span className="text-[11px] font-bold text-stone-500 uppercase">
                    Uscite Contanti
                  </span>
                  <p className="mt-1 text-lg font-extrabold font-mono-num text-red-700">
                    -{formatCurrency(activeSession.usciteContanti)}
                  </p>
                </div>

                <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-3.5">
                  <span className="text-[11px] font-bold text-orange-800 uppercase">
                    Contanti Attesi
                  </span>
                  <p className="mt-1 text-lg font-extrabold font-mono-num text-stone-900">
                    {formatCurrency(activeSession.totaleContantiAtteso)}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-stone-200 p-4 flex flex-wrap items-center justify-between gap-3 bg-white">
                <div>
                  <span className="text-xs font-bold text-stone-500">
                    Totale Incassato con Carta / Elettronico (Sessione Attiva)
                  </span>
                  <p className="text-xs text-stone-500 font-mono-num mt-0.5">
                    Carta / POS: {formatCurrency(activeSession.totalePos)} · Carta di
                    Credito: {formatCurrency(activeSession.totaleCartaCredito)}
                  </p>
                </div>
                <span className="text-xl font-extrabold font-mono-num text-stone-900">
                  {formatCurrency(activeSession.totaleCarta)}
                </span>
              </div>

              {/* Movimenti della sessione attiva */}
              <div className="rounded-xl border border-stone-200 overflow-hidden">
                <div className="px-4 py-2.5 bg-stone-50 border-b border-stone-200 flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-700 uppercase tracking-wider">
                    Movimenti Sessione #{activeSession.session.id.length > 10 ? activeSession.session.id.slice(0, 8).toUpperCase() : activeSession.session.id} (
                    {activeSession.movimenti.length})
                  </span>
                  <span className="text-[11px] text-stone-500 font-mono-num">
                    sessione_id: {activeSession.session.id.length > 10 ? activeSession.session.id.slice(0, 8).toUpperCase() : activeSession.session.id}
                  </span>
                </div>

                {activeSession.movimenti.length === 0 ? (
                  <p className="p-4 text-xs text-stone-500 text-center">
                    Nessun movimento registrato in questa sessione.
                  </p>
                ) : (
                  <div className="max-h-60 overflow-y-auto pos-scroll divide-y divide-stone-100">
                    {activeSession.movimenti.map((mov) => {
                      const isOut = mov.tipo === 'uscita';
                      return (
                        <div
                          key={mov.id}
                          className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {isOut ? (
                              <ArrowUpCircle className="w-4 h-4 text-red-600 shrink-0" />
                            ) : (
                              <ArrowDownCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <p className="font-bold text-stone-900 truncate">
                                {mov.descrizione}
                              </p>
                              <p className="text-[11px] text-stone-500 font-mono-num">
                                {formatTime(mov.createdAt)} · {mov.tipo.toUpperCase()} ·{' '}
                                {mov.metodoPagamento}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`font-mono-num text-sm font-extrabold shrink-0 ${
                              isOut ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {isOut ? '-' : '+'}
                            {formatCurrency(mov.importo)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Form Chiusura Cassa / Conteggio Cassetto */}
            <form
              onSubmit={handleConfirmClosure}
              className="lg:col-span-5 rounded-2xl border border-stone-200 bg-stone-50/80 p-5 space-y-4 flex flex-col justify-between"
            >
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-extrabold text-stone-900">
                    Chiusura Cassetto (Report Z)
                  </h3>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Conta i contanti fisici nel cassetto e verifica eventuali ammanchi o eccedenze.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="counted-cash-input"
                    className="block text-xs font-bold text-stone-700 mb-1.5"
                  >
                    Contanti Contati nel Cassetto (€)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="counted-cash-input"
                      type="text"
                      inputMode="decimal"
                      value={countedCashInput}
                      onChange={(e) => {
                        setCountedCashInput(e.target.value);
                        setClosingLocalError(null);
                      }}
                      placeholder={activeSession.totaleContantiAtteso.toFixed(2)}
                      className="flex-1 h-12 px-3.5 rounded-xl border border-stone-300 bg-white text-xl font-extrabold font-mono-num text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setCountedCashInput(
                          activeSession.totaleContantiAtteso.toFixed(2)
                        );
                        setClosingLocalError(null);
                      }}
                      className="h-12 px-3 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-xs font-bold text-stone-700 whitespace-nowrap shrink-0"
                    >
                      Pari
                    </button>
                  </div>
                </div>

                {/* Differenza in tempo reale */}
                <div
                  className={`rounded-xl border p-3.5 ${
                    liveDifference === null
                      ? 'border-stone-200 bg-white'
                      : liveDifference < 0
                      ? 'border-red-300 bg-red-50'
                      : liveDifference > 0
                      ? 'border-amber-300 bg-amber-50'
                      : 'border-emerald-300 bg-emerald-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-stone-700">
                      Differenza in Tempo Reale
                    </span>
                    <span
                      className={`font-mono-num text-lg font-extrabold ${
                        liveDifference === null
                          ? 'text-stone-400'
                          : liveDifference < 0
                          ? 'text-red-700'
                          : liveDifference > 0
                          ? 'text-amber-800'
                          : 'text-emerald-700'
                      }`}
                    >
                      {liveDifference === null
                        ? '—'
                        : `${liveDifference > 0 ? '+' : ''}${formatCurrency(
                            liveDifference
                          )}`}
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-stone-600 mt-1">
                    {liveDifference === null
                      ? 'Inserisci i contanti contati per calcolare ammanco o eccedenza.'
                      : liveDifference < 0
                      ? `Ammanco rilevato di ${formatCurrency(
                          Math.abs(liveDifference)
                        )} rispetto ai contanti attesi.`
                      : liveDifference > 0
                      ? `Eccedenza rilevata di ${formatCurrency(
                          liveDifference
                        )} rispetto ai contanti attesi.`
                      : 'Cassetto in perfetto pareggio.'}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="closing-notes-input"
                    className="block text-xs font-bold text-stone-700 mb-1.5"
                  >
                    Note di Chiusura (opzionale)
                  </label>
                  <textarea
                    id="closing-notes-input"
                    rows={2}
                    value={closingNotes}
                    onChange={(e) => setClosingNotes(e.target.value)}
                    maxLength={500}
                    placeholder="Eventuali annotazioni su turno o differenze..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600 resize-none"
                  />
                </div>

                {(closingLocalError || sessionError) && (
                  <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs font-semibold text-red-700">
                    {closingLocalError || sessionError}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={isClosingSession || !hasCountedCashInput}
                className="w-full h-13 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 disabled:text-stone-500 text-white text-sm font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
              >
                {isClosingSession ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Lock className="w-4 h-4" />
                )}
                <span>
                  {isClosingSession ? 'Salvataggio...' : 'Conferma Chiusura'}
                </span>
              </button>
            </form>
          </div>
        )}
      </section>

      {/* KPI summary row (daily receipts) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-stone-200 p-5">
          <span className="text-xs font-semibold text-stone-500">Totale Netto Incassato</span>
          <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold font-mono-num text-stone-900">
            {formatCurrency(summary.totalGross)}
          </div>
          <p className="mt-1 text-xs text-stone-500">
            {summary.validCount} scontrini validi · {summary.voidedCount} annullati
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-5">
          <span className="text-xs font-semibold text-stone-500">Incasso Contanti</span>
          <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold font-mono-num text-emerald-700">
            {formatCurrency(summary.cashTotal)}
          </div>
          <p className="mt-1 text-xs text-stone-500">{summary.cashCount} operazioni</p>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 p-5">
          <span className="text-xs font-semibold text-stone-500">Incasso POS / Carte</span>
          <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold font-mono-num text-stone-900">
            {formatCurrency(summary.cardTotal)}
          </div>
          <p className="mt-1 text-xs text-stone-500">
            {summary.posCount} POS · {summary.creditCardCount} Carta di Credito
          </p>
        </div>

        {summary.isVentilated ? (
          <div className="bg-white rounded-2xl border border-stone-200 p-5">
            <span className="text-xs font-semibold text-stone-500">Scontrino Medio</span>
            <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold font-mono-num text-orange-700">
              {formatCurrency(
                summary.validCount > 0
                  ? roundCurrency(summary.totalGross / summary.validCount)
                  : 0
              )}
            </div>
            <p className="mt-1 text-xs text-stone-500">
              Regime IVA Ventilata (VI)
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-stone-200 p-5">
            <span className="text-xs font-semibold text-stone-500">Totale IVA Scorporata</span>
            <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold font-mono-num text-orange-700">
              {formatCurrency(summary.totalVat)}
            </div>
            <p className="mt-1 text-xs text-stone-500 font-mono-num">
              Imponibile {formatCurrency(summary.totalNet)}
            </p>
          </div>
        )}
      </div>

      {/* Main 2-column split: Receipts table + Z-Closure Report */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Daily Receipts List */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-stone-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-stone-900">
              Scontrini Emessi ({filteredReceipts.length})
            </h2>

            <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-xl">
              {(
                [
                  { id: 'all', label: 'Tutti' },
                  { id: 'completed', label: 'Validi' },
                  { id: 'voided', label: 'Annullati' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    statusFilter === tab.id
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredReceipts.length === 0 ? (
            <div className="py-16 px-6 text-center">
              <div className="w-12 h-12 rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center mx-auto mb-3">
                <ReceiptIcon className="w-6 h-6" />
              </div>
              <p className="text-base font-bold text-stone-800">
                Nessuno scontrino trovato
              </p>
              <p className="text-sm text-stone-500 mt-1">
                Gli scontrini emessi nella giornata appariranno qui automaticamente.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {filteredReceipts.map((receipt) => {
                const isVoided = receipt.status === 'voided';
                const isConfirming = confirmVoidId === receipt.id;

                return (
                  <div
                    key={receipt.id}
                    className={`px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                      isVoided ? 'bg-red-50/40' : 'hover:bg-stone-50/80'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono-num text-sm font-extrabold text-stone-900">
                          #{String(receipt.progressiveNumber).padStart(3, '0')}
                        </span>
                        <span className="text-stone-300">·</span>
                        <span className="font-mono-num text-xs text-stone-500">
                          {formatTime(receipt.timestamp)}
                        </span>
                        <span className="text-stone-300">·</span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-700">
                          {receipt.paymentMethod === 'Contanti' ? (
                            <Banknote className="w-3.5 h-3.5 text-emerald-700" />
                          ) : (
                            <CreditCard className="w-3.5 h-3.5 text-stone-600" />
                          )}
                          {receipt.paymentMethod}
                        </span>
                        {receipt.codiceLotteria && (
                          <>
                            <span className="text-stone-300">·</span>
                            <span className="font-mono-num text-[11px] font-bold text-orange-700">
                              Lotteria {receipt.codiceLotteria}
                            </span>
                          </>
                        )}
                        {receipt.documentType === 'fattura' && (
                          <>
                            <span className="text-stone-300">·</span>
                            <span className="text-[11px] font-bold text-stone-700">
                              Fattura {receipt.numeroFattura || ''}
                            </span>
                          </>
                        )}
                        {isVoided && (
                          <>
                            <span className="text-stone-300">·</span>
                            <span className="text-xs font-bold text-red-700">
                              Annullato
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-xs text-stone-500 mt-1 truncate">
                        {receipt.items.map((i) => i.name).join(', ')}
                      </p>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                      <span
                        className={`font-mono-num text-lg font-extrabold mr-1 ${
                          isVoided ? 'line-through text-stone-400' : 'text-stone-900'
                        }`}
                      >
                        {formatCurrency(receipt.totalGross)}
                      </span>

                      <button
                        type="button"
                        onClick={() => onInspectReceipt(receipt)}
                        className="h-10 px-3.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-100 text-stone-700 text-xs font-bold flex items-center gap-1.5 active:scale-[0.97] transition-all"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Dettagli</span>
                      </button>

                      {!isVoided &&
                        (isConfirming ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onVoidReceipt(receipt.id);
                                setConfirmVoidId(null);
                              }}
                              className="h-10 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold active:scale-[0.97] transition-all"
                            >
                              Conferma
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmVoidId(null)}
                              className="h-10 px-3 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-xs font-semibold"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmVoidId(receipt.id)}
                            className="h-10 px-3.5 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-bold flex items-center gap-1.5 active:scale-[0.97] transition-all"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Annulla</span>
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Chiusura di Cassa (Z-Report) */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-stone-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-stone-900">
                Riepilogo Fiscale (Report Z)
              </h2>
              <p className="text-xs text-stone-500">Corrispettivi e metodi di pagamento</p>
            </div>
            <button
              type="button"
              onClick={handlePrintClosure}
              className="h-10 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold flex items-center gap-2 active:scale-[0.97] transition-all whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              <span>Stampa Chiusura</span>
            </button>
          </div>

          <div
            id={showPrintableClosure ? 'printable-area' : undefined}
            className="p-5 space-y-5 bg-white"
          >
            {/* Header only visible in print */}
            <div className="hidden print:block text-center border-b border-dashed border-stone-400 pb-3">
              <p className="font-bold text-base">{storeSettings.storeName}</p>
              <p className="text-xs whitespace-pre-line">{storeSettings.address}</p>
              <p className="text-xs">{storeSettings.vatNumber}</p>
              {storeSettings.phone && <p className="text-xs">{storeSettings.phone}</p>}
              <p className="font-bold text-sm mt-2">CHIUSURA GIORNALIERA</p>
              <p className="text-xs capitalize">{formattedDateLabel}</p>
            </div>

            {/* Payment methods breakdown */}
            <div>
              <h3 className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-2.5">
                Metodi di Pagamento
              </h3>
              <div className="border border-stone-200 rounded-xl divide-y divide-stone-100">
                <div className="px-4 py-3 flex items-center justify-between">
                  <div>
                    <span className="text-sm font-semibold text-stone-900">Contanti</span>
                    <span className="block text-xs text-stone-500">
                      {summary.cashCount} scontrini
                    </span>
                  </div>
                  <span className="font-mono-num text-base font-bold text-stone-900">
                    {formatCurrency(summary.cashTotal)}
                  </span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between">
                  <div>
                    <span className="text-sm font-semibold text-stone-900">Carta / POS</span>
                    <span className="block text-xs text-stone-500">
                      {summary.posCount} scontrini
                    </span>
                  </div>
                  <span className="font-mono-num text-base font-bold text-stone-900">
                    {formatCurrency(summary.posTotal)}
                  </span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between">
                  <div>
                    <span className="text-sm font-semibold text-stone-900">Carta di Credito</span>
                    <span className="block text-xs text-stone-500">
                      {summary.creditCardCount} scontrini
                    </span>
                  </div>
                  <span className="font-mono-num text-base font-bold text-stone-900">
                    {formatCurrency(summary.creditCardTotal)}
                  </span>
                </div>
              </div>
            </div>

            {/* VAT / Corrispettivi summary */}
            {summary.isVentilated ? (
              <div>
                <h3 className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-2.5">
                  Corrispettivi in Ventilazione IVA
                </h3>
                <div className="border border-stone-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-3.5 bg-stone-900 text-white flex items-center justify-between">
                    <div>
                      <span className="block text-xs text-stone-300">
                        Totale Corrispettivi Lordi (VI)
                      </span>
                      <span className="block text-[11px] text-stone-400">
                        D.M. 24/02/1973 · Non ripartiti per aliquota
                      </span>
                    </div>
                    <span className="font-mono-num text-xl font-extrabold text-orange-400">
                      {formatCurrency(summary.totalGross)}
                    </span>
                  </div>
                  <div className="px-4 py-3 bg-stone-50 text-xs text-stone-600">
                    La ripartizione delle aliquote IVA viene eseguita dal commercialista
                    sulla base degli acquisti del periodo.
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <h3 className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-2.5">
                  Riepilogo per Aliquota IVA
                </h3>
                <div className="border border-stone-200 rounded-xl overflow-hidden">
                  <div className="grid grid-cols-4 bg-stone-50 px-4 py-2.5 text-xs font-bold text-stone-600 border-b border-stone-200">
                    <span>Aliquota</span>
                    <span className="text-right">Imponibile</span>
                    <span className="text-right">IVA</span>
                    <span className="text-right">Lordo</span>
                  </div>
                  {([4, 10, 22] as VatRate[]).map((rate) => {
                    const row = summary.vatTotals[rate];
                    return (
                      <div
                        key={rate}
                        className="grid grid-cols-4 px-4 py-3 text-sm border-b border-stone-100 last:border-b-0 font-mono-num"
                      >
                        <span className="font-bold text-stone-900">IVA {rate}%</span>
                        <span className="text-right text-stone-600">
                          {formatCurrency(row.net)}
                        </span>
                        <span className="text-right text-stone-600">
                          {formatCurrency(row.vat)}
                        </span>
                        <span className="text-right font-bold text-stone-900">
                          {formatCurrency(row.gross)}
                        </span>
                      </div>
                    );
                  })}
                  <div className="grid grid-cols-4 px-4 py-3 text-sm bg-stone-900 text-white font-mono-num font-bold">
                    <span>Totale</span>
                    <span className="text-right">{formatCurrency(summary.totalNet)}</span>
                    <span className="text-right">{formatCurrency(summary.totalVat)}</span>
                    <span className="text-right text-orange-400">
                      {formatCurrency(summary.totalGross)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Adjustments & voids */}
            <div className="border-t border-stone-200 pt-4 space-y-2 text-sm">
              <div className="flex items-center justify-between text-stone-600">
                <span>Sconti concessi</span>
                <span className="font-mono-num font-semibold">
                  {formatCurrency(summary.totalDiscounts)}
                </span>
              </div>
              <div className="flex items-center justify-between text-stone-600">
                <span>Scontrini annullati ({summary.voidedCount})</span>
                <span className="font-mono-num font-semibold text-red-700">
                  {formatCurrency(summary.voidedTotal)}
                </span>
              </div>
            </div>

            {/* Agenzia delle Entrate transmission outcome (included in print & summary) */}
            <div
              className={`rounded-xl border px-3.5 py-3 text-xs space-y-1 ${
                latestZForSelectedDate?.adEStatus === 'inviata'
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                  : 'border-red-200 bg-red-50/70 text-red-950'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-extrabold">
                <span>Esito Agenzia delle Entrate</span>
                <span>
                  {latestZForSelectedDate
                    ? latestZForSelectedDate.adEStatus === 'inviata'
                      ? `INVIATA (Z#${String(latestZForSelectedDate.zNumber).padStart(3, '0')})`
                      : `NON INVIATA (Z#${String(latestZForSelectedDate.zNumber).padStart(3, '0')})`
                    : 'NON INVIATA'}
                </span>
              </div>
              <p className="text-[11px] opacity-90">
                {latestZForSelectedDate
                  ? latestZForSelectedDate.adEMessage
                  : 'Nessuna chiusura fiscale Z inviata per questa giornata.'}
              </p>
              {latestZForSelectedDate?.adESentAt && (
                <p className="text-[11px] font-mono-num opacity-85">
                  Trasmessa il {formatDateTime(latestZForSelectedDate.adESentAt)}
                </p>
              )}
              {unsentZClosures.length > 0 && (
                <p className="text-[11px] font-bold">
                  Chiusure Z non inviate in sospeso: {unsentZClosures.length}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Registro delle Chiusure Z */}
      <section className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3 bg-stone-50/70">
          <div className="flex items-center gap-2.5">
            <ClipboardList className="w-5 h-5 text-orange-700" />
            <div>
              <h2 className="text-base font-extrabold text-stone-900">
                Registro delle Chiusure Z ({zRegister.length})
              </h2>
              <p className="text-xs text-stone-500">
                Tracciamento chiusure fiscali e stato trasmissione telematica Agenzia delle Entrate
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-xl">
              {(
                [
                  { id: 'all', label: `Tutte (${zRegister.length})` },
                  {
                    id: 'non_inviata',
                    label: `Non inviate AdE (${unsentZClosures.length})`,
                  },
                  {
                    id: 'inviata',
                    label: `Inviate AdE (${zRegister.length - unsentZClosures.length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setZRegisterFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    zRegisterFilter === tab.id
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {zRegister.length > 0 &&
              (confirmClearZRegister ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleClearZRegister}
                    className="h-9 px-3 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-extrabold cursor-pointer"
                  >
                    Conferma Cancella
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearZRegister(false)}
                    className="h-9 px-2.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-xs font-bold text-stone-700 cursor-pointer"
                  >
                    Annulla
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearZRegister(true)}
                  className="h-9 px-3 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Cancella Registro</span>
                </button>
              ))}
          </div>
        </div>

        {/* Status banner & Agenzia delle Entrate unsent counter */}
        <div className="p-4 sm:px-5 border-b border-stone-200 space-y-3">
          {unsentZClosures.length > 0 ? (
            <div className="rounded-xl border border-red-300 bg-red-50 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-700 text-white font-mono-num text-base font-extrabold flex items-center justify-center shrink-0">
                  {unsentZClosures.length}
                </div>
                <div>
                  <p className="text-sm font-extrabold text-red-950">
                    Chiusure Z non inviate all&apos;Agenzia delle Entrate:{' '}
                    <span className="font-mono-num">{unsentZClosures.length}</span>
                  </p>
                  <p className="text-xs text-red-800 mt-0.5">
                    Il contatore viene azzerato automaticamente non appena le chiusure risultano inviate all&apos;Agenzia delle Entrate.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handlePrintUnsentSlipNow()}
                  className="h-10 px-3.5 rounded-xl border border-red-300 bg-white hover:bg-red-100 text-red-800 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Stampa Scontrino Non Inviate ({unsentZClosures.length})</span>
                </button>

                <button
                  type="button"
                  disabled={sendingPendingAdE}
                  onClick={() => void handleTransmitPendingZToAdE()}
                  className="h-10 px-3.5 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {sendingPendingAdE ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>Invia all&apos;AdE (RT)</span>
                </button>

                {confirmManualAdEReset ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleConfirmManualAdESent}
                      className="h-10 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold cursor-pointer"
                    >
                      Conferma Invio Eseguito
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmManualAdEReset(false)}
                      className="h-10 px-2.5 rounded-xl border border-stone-300 bg-white text-xs font-bold text-stone-700"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmManualAdEReset(true)}
                    className="h-10 px-3 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-bold cursor-pointer"
                  >
                    Segna Inviate da RT
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center gap-2.5 text-xs font-bold text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                Nessuna chiusura Z in sospeso: tutte le chiusure risultano inviate all&apos;Agenzia delle Entrate (contatore = 0).
              </span>
            </div>
          )}

          {zRegisterNotice && (
            <div
              role={zRegisterNotice.ok ? 'status' : 'alert'}
              className={`rounded-xl border px-4 py-2.5 text-xs font-bold ${
                zRegisterNotice.ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-amber-300 bg-amber-50 text-amber-950'
              }`}
            >
              {zRegisterNotice.text}
            </div>
          )}
        </div>

        {filteredZRegister.length === 0 ? (
          <div className="py-10 px-6 text-center">
            <p className="text-sm font-bold text-stone-700">
              Nessuna chiusura Z registrata in questa vista
            </p>
            <p className="text-xs text-stone-500 mt-1">
              Ogni Azzeramento Z o Chiusura Cassa viene annotata automaticamente qui con lo stato di trasmissione verso l&apos;Agenzia delle Entrate.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto pos-scroll">
            <table className="w-full text-left border-collapse min-w-[920px]">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-bold text-stone-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Chiusura Z</th>
                  <th className="py-3 px-4">Giornata Chiusura</th>
                  <th className="py-3 px-4">Ora Registrazione</th>
                  <th className="py-3 px-4">Dispositivo / Modalità</th>
                  <th className="py-3 px-4 text-right">Scontrini</th>
                  <th className="py-3 px-4 text-right">Totale Lordo</th>
                  <th className="py-3 px-4">Stato Agenzia Entrate</th>
                  <th className="py-3 px-4 text-right">Dettaglio</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-xs">
                {filteredZRegister.map((rec) => {
                  const isSent = rec.adEStatus === 'inviata';
                  const isXmlOpen = expandedZXmlId === rec.id;
                  const dayParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(
                    (rec.businessDay || '').trim()
                  );
                  const businessDayIt = dayParts
                    ? `${dayParts[3]}/${dayParts[2]}/${dayParts[1]}`
                    : new Date(rec.timestamp).toLocaleDateString('it-IT', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                      });
                  const sourceLabel =
                    rec.source === 'custom-q3x-rt'
                      ? 'Custom Q3X-F RT'
                      : rec.source === 'epson-rt'
                      ? 'Epson RT'
                      : rec.source === 'overdue-2am'
                      ? 'Chiusura Dopo 02:00'
                      : 'Chiusura Cassa';

                  return (
                    <React.Fragment key={rec.id}>
                      <tr className={isSent ? 'hover:bg-stone-50/70' : 'bg-red-50/35 hover:bg-red-50/60'}>
                        <td className="py-3.5 px-4 font-mono-num font-extrabold text-stone-900">
                          Z#{String(rec.zNumber).padStart(3, '0')}
                        </td>
                        <td className="py-3.5 px-4 font-mono-num text-stone-900">
                          <div className="font-extrabold">{businessDayIt}</div>
                          <div className="text-[11px] font-sans text-stone-500">
                            Chiusura giornaliera
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono-num text-stone-700">
                          {formatDateTime(rec.timestamp)}
                        </td>
                        <td className="py-3.5 px-4 text-stone-700">
                          <div className="font-bold text-stone-900">{sourceLabel}</div>
                          <div className="text-[11px] text-stone-500">
                            {rec.workMode === 'real' ? 'Stampa Reale' : 'Simulazione Offline'}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num text-stone-700">
                          <div>{rec.receiptsCount} validi</div>
                          {rec.voidedCount > 0 && (
                            <div className="text-[11px] text-red-700">
                              {rec.voidedCount} annull. ({formatCurrency(rec.voidedTotal ?? 0)})
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num">
                          <div className="font-extrabold text-stone-900">
                            {formatCurrency(rec.totalGross ?? 0)}
                          </div>
                          <div className="text-[11px] text-stone-500">
                            Cont. {formatCurrency(rec.cashTotal ?? 0)} · POS{' '}
                            {formatCurrency(rec.cardTotal ?? 0)}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          {isSent ? (
                            <div className="text-emerald-800">
                              <span className="font-extrabold inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                                Inviata AdE
                              </span>
                              {rec.adESentAt && (
                                <div className="text-[11px] text-emerald-700 font-mono-num">
                                  {formatDateTime(rec.adESentAt)}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="text-red-800">
                              <span className="font-extrabold inline-flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5 text-red-700" />
                                Non inviata AdE
                              </span>
                              <div className="text-[11px] text-red-700 truncate max-w-[210px]">
                                {rec.slipPrintedForUnsent
                                  ? 'Scontrino avviso stampato'
                                  : 'In attesa trasmissione'}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedZXmlId(isXmlOpen ? null : rec.id)
                            }
                            className="h-8 px-2.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-[11px] font-bold text-stone-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FileCode2 className="w-3.5 h-3.5" />
                            <span>{isXmlOpen ? 'Chiudi' : 'XML'}</span>
                          </button>
                        </td>
                      </tr>
                      {isXmlOpen && (
                        <tr className="bg-stone-50">
                          <td colSpan={8} className="p-4 space-y-2">
                            <p className="text-xs font-semibold text-stone-700">
                              Esito: {rec.adEMessage} ({rec.endpointUrl})
                            </p>
                            <pre className="p-3 rounded-lg bg-stone-950 text-emerald-300 font-mono-num text-[11px] overflow-x-auto max-h-48">
                              {rec.xmlSent}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Movimenti cassa */}
      <section className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <History className="w-5 h-5 text-orange-700" />
            <div>
              <h2 className="text-base font-extrabold text-stone-900">
                Movimenti cassa ({movements.length})
              </h2>
              <p className="text-xs text-stone-500">
                Elenco completo di vendite, entrate e uscite registrate in cassa
              </p>
            </div>
          </div>

          {(onClearCashMovements || onClearClosedSessions) &&
            (movements.length > 0 || closedSessions.length > 0) &&
            (confirmClearClosedSessions ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={clearingClosedSessions}
                  onClick={() => void handleClearClosedSessions()}
                  className="h-9 px-3 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {clearingClosedSessions && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>Conferma Cancella</span>
                </button>
                <button
                  type="button"
                  disabled={clearingClosedSessions}
                  onClick={() => setConfirmClearClosedSessions(false)}
                  className="h-9 px-2.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-xs font-bold text-stone-700 cursor-pointer"
                >
                  Annulla
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearClosedSessions(true)}
                className="h-9 px-3 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Cancella Movimenti</span>
              </button>
            ))}
        </div>

        {movements.length === 0 && closedSessions.length === 0 ? (
          <div className="py-12 px-6 text-center">
            <p className="text-sm font-bold text-stone-700">
              Nessun movimento di cassa registrato
            </p>
            <p className="text-xs text-stone-500 mt-1">
              Vendite, entrate e uscite di cassa appariranno qui automaticamente.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-stone-200">
            {movements.length > 0 && (
              <div className="overflow-x-auto pos-scroll">
                <table className="w-full text-left border-collapse min-w-[760px]">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-bold text-stone-500 uppercase tracking-wider">
                      <th className="py-3 px-4">Data / Ora</th>
                      <th className="py-3 px-4">Tipo</th>
                      <th className="py-3 px-4">Metodo</th>
                      <th className="py-3 px-4">Descrizione</th>
                      <th className="py-3 px-4 text-right">Importo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 text-xs">
                    {movements.map((mov) => {
                      const isOut = mov.tipo === 'uscita';
                      const tipoLabel =
                        mov.tipo === 'vendita'
                          ? 'Vendita'
                          : mov.tipo === 'entrata'
                          ? 'Entrata'
                          : 'Uscita';
                      return (
                        <tr key={mov.id} className="hover:bg-stone-50/70">
                          <td className="py-3 px-4 font-mono-num text-stone-600 whitespace-nowrap">
                            {formatDateTime(mov.createdAt)}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold text-[11px] ${
                                isOut
                                  ? 'bg-red-50 text-red-700 border border-red-200'
                                  : mov.tipo === 'entrata'
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                  : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              }`}
                            >
                              {isOut ? (
                                <ArrowUpCircle className="w-3 h-3" />
                              ) : (
                                <ArrowDownCircle className="w-3 h-3" />
                              )}
                              <span>{tipoLabel}</span>
                            </span>
                          </td>
                          <td className="py-3 px-4 font-semibold text-stone-700 whitespace-nowrap">
                            {mov.metodoPagamento}
                          </td>
                          <td className="py-3 px-4 text-stone-800 max-w-[360px] truncate">
                            {mov.descrizione}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono-num font-extrabold whitespace-nowrap ${
                              isOut ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {isOut ? '-' : '+'}
                            {formatCurrency(mov.importo)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {closedSessions.length > 0 && (
              <div className="overflow-x-auto pos-scroll bg-stone-50/40">
                <div className="px-4 py-2.5 border-b border-stone-200 text-[11px] font-bold text-stone-500 uppercase tracking-wider">
                  Turni di cassa chiusi ({closedSessions.length})
                </div>
                <table className="w-full text-left border-collapse min-w-[760px]">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-bold text-stone-500 uppercase tracking-wider">
                      <th className="py-2.5 px-4">Sessione</th>
                      <th className="py-2.5 px-4">Apertura → Chiusura</th>
                      <th className="py-2.5 px-4 text-right">Fondo Iniziale</th>
                      <th className="py-2.5 px-4 text-right">Contanti Attesi</th>
                      <th className="py-2.5 px-4 text-right">Contanti Contati</th>
                      <th className="py-2.5 px-4 text-right">Totale Carta</th>
                      <th className="py-2.5 px-4 text-right">Differenza</th>
                      <th className="py-2.5 px-4">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 text-xs">
                    {closedSessions.map((s) => {
                      const diff = s.differenza ?? 0;
                      return (
                        <tr key={s.id} className="hover:bg-stone-50/70">
                          <td className="py-3 px-4 font-mono-num font-extrabold text-stone-900">
                            #{s.id.length > 10 ? s.id.slice(0, 8).toUpperCase() : s.id}
                          </td>
                          <td className="py-3 px-4 font-mono-num text-stone-600">
                            <div>{formatDateTime(s.aperturaOra)}</div>
                            <div className="text-[11px] text-stone-400">
                              → {s.chiusuraOra ? formatDateTime(s.chiusuraOra) : '—'}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono-num font-semibold text-stone-700">
                            {formatCurrency(s.fondoIniziale)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-num font-bold text-stone-900">
                            {formatCurrency(s.totaleContantiAtteso)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-num font-bold text-stone-900">
                            {s.totaleContantiContati !== null
                              ? formatCurrency(s.totaleContantiContati)
                              : '—'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-num font-bold text-stone-900">
                            {formatCurrency(s.totaleCarta)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-num font-extrabold">
                            <span
                              className={
                                diff < 0
                                  ? 'text-red-700'
                                  : diff > 0
                                  ? 'text-amber-800'
                                  : 'text-emerald-700'
                              }
                            >
                              {diff > 0 ? '+' : ''}
                              {formatCurrency(diff)}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-stone-600 max-w-[220px] truncate">
                            {s.noteChiusura || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Double Confirmation Dialog for Chiusura Fiscale RT (Azzeramento Z) */}
      {zConfirmStep > 0 && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-950/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="history-z-confirm-title"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 bg-red-50 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3
                id="history-z-confirm-title"
                className="text-base font-extrabold text-red-950"
              >
                {zConfirmStep === 1
                  ? 'Chiusura Fiscale RT — Conferma 1/2'
                  : 'Conferma Finale Azzeramento Z (2/2)'}
              </h3>
            </div>

            <div className="p-5 space-y-3">
              <p className="text-sm font-semibold text-stone-800 leading-relaxed">
                {zConfirmStep === 1
                  ? "Attenzione: la Chiusura Fiscale RT (Azzeramento Z) azzera la memoria giornaliera ed invia i corrispettivi telematici all'Agenzia delle Entrate. Vuoi procedere?"
                  : 'Confermi definitivamente di voler inviare <printerFiscalReport><printZReport /></printerFiscalReport> al Registratore Telematico?'}
              </p>
              <div className="rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs text-stone-600">
                Driver attivo:{' '}
                <strong className="text-stone-900">
                  {isCustomRtActive
                    ? `Custom Q3X-F RT (${activeRtSettings.customQ3x.ipAddress}) — ${
                        activeRtSettings.customQ3x.workMode === 'simulation'
                          ? 'Simulazione Offline'
                          : 'Stampa Reale LAN'
                      }`
                    : `Epson RT (${activeRtSettings.ipAddress}) — ${
                        activeRtSettings.workMode === 'simulation'
                          ? 'Simulazione Offline'
                          : 'Stampa Reale'
                      }`}
                </strong>
              </div>
            </div>

            <div className="px-5 py-4 border-t border-stone-200 bg-stone-50 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setZConfirmStep(0)}
                className="h-11 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-xs sm:text-sm font-bold text-stone-800 cursor-pointer"
              >
                Annulla
              </button>
              {zConfirmStep === 1 ? (
                <button
                  type="button"
                  onClick={() => setZConfirmStep(2)}
                  className="h-11 px-5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-extrabold cursor-pointer"
                >
                  Prosegui (1/2)
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setZConfirmStep(0);
                    void handleExecuteFiscalZReport();
                  }}
                  className="h-11 px-5 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Conferma Azzeramento Z</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
