import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  Send,
  X,
} from 'lucide-react';
import {
  ActiveCashSessionSummary,
  Receipt,
  StoreSettings,
} from '../types/pos';
import type { DispatchResult } from '../services/hardwareBridge';
import {
  formatCurrency,
  formatDateTime,
  getPosBusinessDayKey,
  getSessionClosingDeadline,
  roundCurrency,
} from '../utils/posCalculations';

export interface OverdueClosureOutcome {
  closed: boolean;
  rtResult?: DispatchResult;
  error?: string;
}

let overduePromptDismissedThisLoad = false;

export function isOverduePromptDismissedThisLoad(): boolean {
  return overduePromptDismissedThisLoad;
}

export function dismissOverduePromptForThisLoad(): void {
  overduePromptDismissedThisLoad = true;
}

interface OverdueCorrispettiviModalProps {
  isOpen: boolean;
  activeSession: ActiveCashSessionSummary | null;
  receipts: Receipt[];
  storeSettings: StoreSettings;
  isSubmitting: boolean;
  onExecuteClosure: (payload: {
    countedCash: number;
    notes: string;
    sendRt: boolean;
  }) => Promise<OverdueClosureOutcome>;
  onGoToClosureHistory?: () => void;
  onDismissForNow: () => void;
}

export const OverdueCorrispettiviModal: React.FC<OverdueCorrispettiviModalProps> = ({
  isOpen,
  activeSession,
  receipts,
  storeSettings,
  isSubmitting,
  onExecuteClosure,
  onGoToClosureHistory,
  onDismissForNow,
}) => {
  const [countedCashInput, setCountedCashInput] = useState<string>('');
  const [closingNotes, setClosingNotes] = useState<string>(
    'Chiusura posticipata / invio corrispettivi alla riapertura'
  );
  const [localError, setLocalError] = useState<string | null>(null);
  const [rtFeedback, setRtFeedback] = useState<DispatchResult | null>(null);
  const [completedSuccess, setCompletedSuccess] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen && activeSession) {
      setCountedCashInput(activeSession.totaleContantiAtteso.toFixed(2));
      setClosingNotes('Chiusura posticipata / invio corrispettivi alla riapertura');
      setLocalError(null);
      setRtFeedback(null);
      setCompletedSuccess(false);
    }
  }, [isOpen, activeSession?.session.id]);

  const sessionDayStats = useMemo(() => {
    if (!activeSession) {
      return {
        businessDayLabel: '',
        deadlineLabel: '',
        validCount: 0,
        voidedCount: 0,
        totalCorrispettivi: 0,
      };
    }

    const openDate = new Date(activeSession.session.aperturaOra);
    const openBusinessDay = getPosBusinessDayKey(openDate);
    const deadline = getSessionClosingDeadline(activeSession.session.aperturaOra);

    const openMs = openDate.getTime();
    const dayReceipts = receipts.filter((r) => {
      const rMs = new Date(r.timestamp).getTime();
      return (
        rMs >= openMs ||
        getPosBusinessDayKey(new Date(r.timestamp)) === openBusinessDay
      );
    });

    const valid = dayReceipts.filter((r) => r.status === 'completed');
    const voided = dayReceipts.filter((r) => r.status === 'voided');

    const receiptsGross = roundCurrency(
      valid.reduce((sum, r) => sum + r.totalGross, 0)
    );
    const salesGrossFromMovements = roundCurrency(
      activeSession.venditeContanti + activeSession.totaleCarta
    );

    return {
      businessDayLabel: new Date(`${openBusinessDay}T12:00:00`).toLocaleDateString(
        'it-IT',
        {
          weekday: 'short',
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        }
      ),
      deadlineLabel: formatDateTime(deadline.toISOString()),
      validCount: valid.length,
      voidedCount: voided.length,
      totalCorrispettivi: Math.max(receiptsGross, salesGrossFromMovements),
    };
  }, [activeSession, receipts]);

  if (!isOpen || !activeSession) return null;

  const parsedCounted = Number(countedCashInput.replace(',', '.'));
  const hasValidCash =
    countedCashInput.trim() !== '' &&
    Number.isFinite(parsedCounted) &&
    parsedCounted >= 0;

  const difference = hasValidCash
    ? roundCurrency(parsedCounted - activeSession.totaleContantiAtteso)
    : null;

  const handleAction = async (sendRt: boolean) => {
    if (!hasValidCash) {
      setLocalError('Inserisci i contanti contati nel cassetto prima di procedere.');
      return;
    }

    setLocalError(null);
    setRtFeedback(null);

    const result = await onExecuteClosure({
      countedCash: roundCurrency(parsedCounted),
      notes: closingNotes.trim(),
      sendRt,
    });

    if (result.rtResult) {
      setRtFeedback(result.rtResult);
    }
    if (result.error) {
      setLocalError(result.error);
      return;
    }
    if (result.closed) {
      setCompletedSuccess(true);
    }
  };

  const shortSessionId =
    activeSession.session.id.length > 10
      ? activeSession.session.id.slice(0, 8).toUpperCase()
      : activeSession.session.id;

  const rtEnabled = Boolean(storeSettings.connections?.rt?.enabled);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="overdue-corrispettivi-title"
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-stone-950/75 backdrop-blur-xs"
    >
      <div className="w-full max-w-xl bg-white rounded-3xl border border-stone-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-5 bg-amber-50 border-b border-amber-200 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-600 text-white flex items-center justify-center shrink-0">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h2
                id="overdue-corrispettivi-title"
                className="text-lg font-extrabold text-stone-900 leading-tight"
              >
                Chiusura Cassa Non Effettuata Entro le 02:00
              </h2>
              <p className="text-xs font-semibold text-amber-900 mt-1">
                È necessario effettuare l&apos;invio dei corrispettivi e chiudere la sessione #{shortSessionId}.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismissForNow}
            aria-label="Rimanda avviso"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-stone-500 hover:bg-amber-100 hover:text-stone-900 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto pos-scroll space-y-4">
          {completedSuccess ? (
            <div className="py-6 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-stone-900">
                  Corrispettivi e Chiusura Registrati
                </h3>
                <p className="text-sm text-stone-600 mt-1">
                  {rtFeedback?.message ||
                    'La sessione precedente è stata chiusa correttamente.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onDismissForNow}
                className="h-12 px-6 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-extrabold"
              >
                Prosegui
              </button>
            </div>
          ) : (
            <>
              {/* Session Summary Info */}
              <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-stone-800">
                    <Clock className="w-4 h-4 text-amber-700" />
                    Aperta: {formatDateTime(activeSession.session.aperturaOra)}
                  </span>
                  <span className="font-mono-num font-bold text-red-700">
                    Scadenza 02:00: {sessionDayStats.deadlineLabel}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5 pt-2 border-t border-stone-200">
                  <div className="rounded-xl bg-white border border-stone-200 p-2.5">
                    <span className="block text-[10px] font-bold uppercase text-stone-500">
                      Corrispettivi
                    </span>
                    <span className="font-mono-num text-base font-extrabold text-stone-900">
                      {formatCurrency(sessionDayStats.totalCorrispettivi)}
                    </span>
                    <span className="block text-[10px] text-stone-500">
                      {sessionDayStats.validCount} scontrini
                    </span>
                  </div>

                  <div className="rounded-xl bg-white border border-stone-200 p-2.5">
                    <span className="block text-[10px] font-bold uppercase text-stone-500">
                      Contanti Attesi
                    </span>
                    <span className="font-mono-num text-base font-extrabold text-stone-900">
                      {formatCurrency(activeSession.totaleContantiAtteso)}
                    </span>
                  </div>

                  <div className="rounded-xl bg-white border border-stone-200 p-2.5">
                    <span className="block text-[10px] font-bold uppercase text-stone-500">
                      POS / Carte
                    </span>
                    <span className="font-mono-num text-base font-extrabold text-stone-900">
                      {formatCurrency(activeSession.totaleCarta)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Counted Cash Input */}
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="overdue-counted-cash"
                    className="block text-xs font-bold text-stone-700 mb-1.5"
                  >
                    Contanti Contati nel Cassetto (€)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="overdue-counted-cash"
                      type="text"
                      inputMode="decimal"
                      value={countedCashInput}
                      onChange={(e) => {
                        setCountedCashInput(e.target.value);
                        setLocalError(null);
                      }}
                      className="flex-1 h-12 px-4 rounded-xl border border-stone-300 bg-white text-xl font-extrabold font-mono-num text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setCountedCashInput(
                          activeSession.totaleContantiAtteso.toFixed(2)
                        );
                        setLocalError(null);
                      }}
                      className="h-12 px-4 rounded-xl border border-stone-300 bg-stone-50 hover:bg-stone-100 text-xs font-bold text-stone-800 whitespace-nowrap shrink-0"
                    >
                      Pari
                    </button>
                  </div>
                </div>

                {difference !== null && (
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between text-xs font-bold ${
                      difference < 0
                        ? 'border-red-200 bg-red-50 text-red-800'
                        : difference > 0
                        ? 'border-amber-200 bg-amber-50 text-amber-900'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    }`}
                  >
                    <span>Differenza cassetto</span>
                    <span className="font-mono-num text-sm font-extrabold">
                      {difference > 0 ? '+' : ''}
                      {formatCurrency(difference)}
                    </span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="overdue-closing-notes"
                    className="block text-xs font-bold text-stone-700 mb-1.5"
                  >
                    Note Chiusura
                  </label>
                  <input
                    id="overdue-closing-notes"
                    type="text"
                    maxLength={500}
                    value={closingNotes}
                    onChange={(e) => setClosingNotes(e.target.value)}
                    className="w-full h-10 px-3.5 rounded-xl border border-stone-300 bg-white text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                  />
                </div>
              </div>

              {rtFeedback && !rtFeedback.ok && (
                <div className="p-3.5 rounded-xl border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-950 space-y-2">
                  <p>{rtFeedback.message}</p>
                  <p className="text-[11px] text-amber-800">
                    Puoi verificare il collegamento RT nelle Impostazioni oppure chiudere comunque la sessione dopo aver inviato i corrispettivi dal registratore.
                  </p>
                </div>
              )}

              {localError && (
                <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs font-semibold text-red-700">
                  {localError}
                </div>
              )}

              {/* Actions */}
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  disabled={isSubmitting || !hasValidCash}
                  onClick={() => void handleAction(true)}
                  className="w-full h-13 px-4 rounded-xl bg-orange-700 hover:bg-orange-800 disabled:bg-stone-300 disabled:text-stone-500 text-white text-sm font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>
                    {rtEnabled
                      ? 'Invia Corrispettivi (RT) e Chiudi Cassa'
                      : 'Conferma Invio Corrispettivi e Chiudi Cassa'}
                  </span>
                </button>

                {rtFeedback && !rtFeedback.ok && (
                  <button
                    type="button"
                    disabled={isSubmitting || !hasValidCash}
                    onClick={() => void handleAction(false)}
                    className="w-full h-11 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                    <span>Chiudi Sessione Cassa (Invio Corrispettivi Manuale su RT)</span>
                  </button>
                )}

                <div className="grid grid-cols-2 gap-2">
                  {onGoToClosureHistory && (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={onGoToClosureHistory}
                      className="h-10 px-3 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <span>Storico e Chiusura</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={onDismissForNow}
                    className={`h-10 px-3 rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-600 text-xs font-semibold ${
                      onGoToClosureHistory ? '' : 'col-span-2'
                    }`}
                  >
                    Rimanda a più tardi
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
