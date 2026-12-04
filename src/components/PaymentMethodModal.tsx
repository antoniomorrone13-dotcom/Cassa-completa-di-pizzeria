import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Barcode,
  Calculator,
  CheckCircle2,
  CreditCard,
  FileText,
  Receipt as ReceiptIcon,
  Ticket,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  isLotteryEligibleForPayment,
  normalizeLotteryCodeInput,
  validateLotteryCode,
} from '../services/fatturaPaService';
import { PaymentMethod } from '../types/pos';
import { formatCurrency } from '../utils/posCalculations';

interface PaymentMethodModalProps {
  isOpen: boolean;
  totalGross: number;
  isBusy?: boolean;
  onSelectDirectMethod: (
    method: PaymentMethod,
    cashReceived?: number,
    changeGiven?: number,
    codiceLotteria?: string
  ) => void;
  onSelectCashWithChange: () => void;
  onProceedToInvoice: (method: PaymentMethod) => void;
  onClose: () => void;
}

export const PaymentMethodModal: React.FC<PaymentMethodModalProps> = ({
  isOpen,
  totalGross,
  isBusy = false,
  onSelectDirectMethod,
  onSelectCashWithChange,
  onProceedToInvoice,
  onClose,
}) => {
  const [isInvoiceMode, setIsInvoiceMode] = useState<boolean>(false);
  const [selectedElectronicMethod, setSelectedElectronicMethod] = useState<
    Extract<PaymentMethod, 'Carta / POS' | 'Carta di Credito'> | null
  >(null);
  const [lotteryRaw, setLotteryRaw] = useState<string>('');
  const [lotteryDisabledReason, setLotteryDisabledReason] = useState<string | null>(
    null
  );
  const [lotteryAttemptError, setLotteryAttemptError] = useState<string | null>(null);
  const lotteryInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setIsInvoiceMode(false);
      setSelectedElectronicMethod(null);
      setLotteryRaw('');
      setLotteryDisabledReason(null);
      setLotteryAttemptError(null);
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isBusy, onClose]);

  // Mandatory fiscal rule: auto-focus Lotteria field when selecting electronic card payment
  useEffect(() => {
    if (!isOpen || isInvoiceMode || !selectedElectronicMethod || totalGross <= 0) {
      return;
    }
    const t = window.setTimeout(() => {
      lotteryInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(t);
  }, [isOpen, isInvoiceMode, selectedElectronicMethod, totalGross]);

  if (!isOpen) return null;

  const isZeroOrNegativeTotal = totalGross <= 0;
  const lotteryValidation = validateLotteryCode(lotteryRaw);
  const hasAnyLotteryInput = lotteryRaw.trim().length > 0;
  const isLotteryBlockedByModeOrTotal = isInvoiceMode || isZeroOrNegativeTotal;

  const handleToggleInvoiceMode = (nextInvoice: boolean) => {
    setIsInvoiceMode(nextInvoice);
    setLotteryAttemptError(null);
    if (nextInvoice) {
      if (lotteryRaw) {
        setLotteryRaw('');
      }
      setSelectedElectronicMethod(null);
      setLotteryDisabledReason(
        'Codice Lotteria disabilitato e azzerato: non è applicabile in caso di emissione Fattura.'
      );
    } else {
      setLotteryDisabledReason(null);
    }
  };

  const handleLotteryChange = (nextValue: string) => {
    const rawUpper = nextValue.toUpperCase();
    const hasForbiddenChars = /[^A-Z0-9\s]/.test(rawUpper);
    const normalized = normalizeLotteryCodeInput(rawUpper);
    setLotteryRaw(normalized);
    if (hasForbiddenChars) {
      setLotteryAttemptError(
        'Ammessi solo caratteri alfanumerici maiuscoli (A-Z, 0-9), esattamente 8 caratteri.'
      );
    } else {
      setLotteryAttemptError(null);
    }
  };

  const handleSelectCashDirect = () => {
    if (isInvoiceMode) {
      onProceedToInvoice('Contanti');
      return;
    }
    // Mandatory fiscal rule: Cash never carries a Lottery Code
    setSelectedElectronicMethod(null);
    if (lotteryRaw) {
      setLotteryRaw('');
      setLotteryDisabledReason(
        'Codice Lotteria rimosso: la Lotteria degli Scontrini è valida solo per pagamenti elettronici.'
      );
    }
    onSelectDirectMethod('Contanti', totalGross, 0, undefined);
  };

  const handleSelectCashWithChangeClick = () => {
    if (isInvoiceMode) {
      onProceedToInvoice('Contanti');
      return;
    }
    setSelectedElectronicMethod(null);
    if (lotteryRaw) {
      setLotteryRaw('');
    }
    onSelectCashWithChange();
  };

  const handleSelectElectronicCard = (
    method: Extract<PaymentMethod, 'Carta / POS' | 'Carta di Credito'>
  ) => {
    if (isInvoiceMode) {
      onProceedToInvoice(method);
      return;
    }
    setLotteryDisabledReason(null);
    setLotteryAttemptError(null);
    setSelectedElectronicMethod(method);
    window.setTimeout(() => {
      lotteryInputRef.current?.focus();
    }, 30);
  };

  const handleConfirmElectronicReceipt = () => {
    const method = selectedElectronicMethod || 'Carta / POS';
    if (!isLotteryEligibleForPayment(method, totalGross, isInvoiceMode)) {
      onSelectDirectMethod(method, undefined, undefined, undefined);
      return;
    }

    if (hasAnyLotteryInput && !lotteryValidation.valid) {
      setLotteryAttemptError(
        lotteryValidation.error ||
          'Codice Lotteria non valido (richiesti 8 caratteri A-Z/0-9).'
      );
      lotteryInputRef.current?.focus();
      return;
    }

    const codeToSend = lotteryValidation.normalized || undefined;
    onSelectDirectMethod(method, undefined, undefined, codeToSend);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-method-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-lg max-h-[94vh] bg-white rounded-2xl border border-stone-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-stone-200 bg-stone-50 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isInvoiceMode
                  ? 'bg-orange-100 text-orange-800'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {isInvoiceMode ? (
                <FileText className="w-5 h-5" />
              ) : (
                <Wallet className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="payment-method-modal-title"
                className="text-base sm:text-lg font-extrabold text-stone-900 truncate"
              >
                {isInvoiceMode
                  ? 'Emissione Fattura Elettronica'
                  : 'Chiusura Conto & Pagamento'}
              </h2>
              <p className="text-xs text-stone-500 truncate">
                {isInvoiceMode
                  ? 'Seleziona modalità pagamento per XML FatturaPA (MP01 / MP08)'
                  : 'Scegli pagamento, Lotteria degli Scontrini o Fattura'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="Chiudi selezione pagamento"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-200/70 hover:text-stone-900 active:scale-95 transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto pos-scroll">
          {/* Total Summary */}
          <div className="px-5 py-3.5 bg-stone-900 text-white flex items-baseline justify-between gap-3">
            <span className="text-xs font-semibold text-stone-400">
              {isInvoiceMode ? 'Totale Fattura (IVA incl.)' : 'Totale Documento'}
            </span>
            <span className="font-mono-num text-3xl font-extrabold tracking-tight text-white">
              {formatCurrency(totalGross)}
            </span>
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {/* Toggle Scontrino vs Fattura */}
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-stone-100 border border-stone-200">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleToggleInvoiceMode(false)}
                className={`min-h-[46px] px-3 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  !isInvoiceMode
                    ? 'bg-white text-stone-900 shadow-xs border border-stone-200'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <ReceiptIcon className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>Scontrino Fiscale RT</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleToggleInvoiceMode(true)}
                className={`min-h-[46px] px-3 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  isInvoiceMode
                    ? 'bg-orange-700 text-white shadow-xs'
                    : 'text-stone-700 hover:bg-white/70'
                }`}
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span className="truncate">Emetti Fattura invece di Scontrino</span>
              </button>
            </div>

            {isInvoiceMode && (
              <div className="rounded-xl border border-orange-300 bg-orange-50 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-orange-950">
                <AlertTriangle className="w-4 h-4 text-orange-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-extrabold">
                    Regola fiscale anti-duplicazione attiva
                  </p>
                  <p className="text-[11px] leading-snug text-orange-900">
                    La vendita sarà emessa come Fattura Elettronica XML (FPR12) e{' '}
                    <strong>non verrà inviato alcuno scontrino fiscale al Registratore Telematico</strong>, evitando la doppia tassazione IVA.
                  </p>
                </div>
              </div>
            )}

            {/* Modulo Lotteria degli Scontrini */}
            <div
              className={`rounded-xl border p-3.5 space-y-2 transition-colors ${
                isLotteryBlockedByModeOrTotal
                  ? 'border-stone-200 bg-stone-100/80 opacity-80'
                  : selectedElectronicMethod
                  ? 'border-orange-400 bg-orange-50/50'
                  : 'border-stone-200 bg-stone-50/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="codice-lotteria-input"
                  className="text-xs font-extrabold text-stone-900 flex items-center gap-1.5"
                >
                  <Ticket className="w-4 h-4 text-orange-700 shrink-0" />
                  <span>Codice Lotteria degli Scontrini</span>
                </label>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-500">
                  <Barcode className="w-3.5 h-3.5" />
                  <span>Scanner USB / 8 car.</span>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <input
                  ref={lotteryInputRef}
                  id="codice-lotteria-input"
                  type="text"
                  disabled={isBusy || isLotteryBlockedByModeOrTotal}
                  value={lotteryRaw}
                  maxLength={8}
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => handleLotteryChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && selectedElectronicMethod && !isInvoiceMode) {
                      e.preventDefault();
                      handleConfirmElectronicReceipt();
                    }
                  }}
                  placeholder={
                    isInvoiceMode
                      ? 'Non applicabile su Fattura'
                      : isZeroOrNegativeTotal
                      ? 'Importo 0,00 €'
                      : 'Es. A1B2C3D4 (solo pag. elettronico)'
                  }
                  className="flex-1 h-12 px-3.5 rounded-xl border border-stone-300 bg-white disabled:bg-stone-200/70 disabled:text-stone-500 font-mono-num text-base font-extrabold tracking-widest uppercase text-stone-900 placeholder:text-xs placeholder:tracking-normal placeholder:font-medium placeholder:normal-case placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
                {lotteryRaw && !isLotteryBlockedByModeOrTotal && (
                  <button
                    type="button"
                    onClick={() => {
                      setLotteryRaw('');
                      setLotteryAttemptError(null);
                      lotteryInputRef.current?.focus();
                    }}
                    aria-label="Cancella codice lotteria"
                    className="h-12 w-12 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-600 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Validation & Fiscal Rule Messages */}
              {isZeroOrNegativeTotal && (
                <p className="text-[11px] font-semibold text-amber-800">
                  Lotteria non applicabile: l&apos;importo deve essere superiore a 0,00 €.
                </p>
              )}

              {lotteryDisabledReason && (
                <p className="text-[11px] font-semibold text-amber-900">
                  {lotteryDisabledReason}
                </p>
              )}

              {!isLotteryBlockedByModeOrTotal &&
                (lotteryAttemptError || (hasAnyLotteryInput && !lotteryValidation.valid)) && (
                  <p role="alert" className="text-xs font-bold text-red-700 flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{lotteryAttemptError || lotteryValidation.error}</span>
                  </p>
                )}

              {!isLotteryBlockedByModeOrTotal &&
                hasAnyLotteryInput &&
                lotteryValidation.valid && (
                  <p className="text-xs font-bold text-emerald-700 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Codice valido ({lotteryValidation.normalized}) — pronto per invio a RT su pagamento elettronico.
                    </span>
                  </p>
                )}

              {!isLotteryBlockedByModeOrTotal && !hasAnyLotteryInput && (
                <p className="text-[11px] text-stone-500 leading-snug">
                  Valido <strong>solo con Carta / POS</strong>. Con Contanti viene ignorato e disabilitato per legge.
                </p>
              )}
            </div>

            {/* Payment Method Buttons */}
            <div className="space-y-2.5">
              {selectedElectronicMethod && !isInvoiceMode ? (
                <div className="rounded-xl border border-stone-900 bg-stone-50 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="block text-[11px] font-bold text-stone-500 uppercase">
                        Metodo selezionato
                      </span>
                      <span className="block text-sm font-extrabold text-stone-900">
                        {selectedElectronicMethod} (PAGAMENTO ELETTRONICO)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedElectronicMethod(null)}
                      className="h-9 px-3 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-xs font-bold text-stone-700 cursor-pointer shrink-0"
                    >
                      Cambia metodo
                    </button>
                  </div>

                  <p className="text-xs text-stone-600 leading-snug">
                    Spara il codice a barre della Lotteria con il lettore USB oppure premi conferma per chiudere lo scontrino fiscale.
                  </p>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleConfirmElectronicReceipt}
                    className="w-full h-14 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-stone-300 text-white text-sm sm:text-base font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    <span>
                      {lotteryValidation.normalized
                        ? `Conferma con Lotteria (${lotteryValidation.normalized})`
                        : `Conferma ${selectedElectronicMethod}`}
                    </span>
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleSelectCashDirect}
                    className="w-full h-14 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-stone-300 text-white font-extrabold flex items-center justify-between gap-3 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Banknote className="w-5 h-5 shrink-0" />
                      <span className="text-sm sm:text-base">
                        {isInvoiceMode
                          ? 'Contanti — MP01 (Compila Dati Fattura)'
                          : 'Contanti (Importo Esatto)'}
                      </span>
                    </span>
                    <span className="font-mono-num text-sm opacity-95 shrink-0">
                      {formatCurrency(totalGross)}
                    </span>
                  </button>

                  {!isInvoiceMode && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleSelectCashWithChangeClick}
                      className="w-full h-14 px-4 rounded-xl border border-emerald-700 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-950 font-extrabold flex items-center justify-between gap-3 active:scale-[0.98] transition-all cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <Calculator className="w-5 h-5 text-emerald-800 shrink-0" />
                        <span className="text-sm sm:text-base">Contanti con Resto</span>
                      </span>
                      <span className="text-xs font-bold text-emerald-800 shrink-0">
                        Inserisci banconota
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleSelectElectronicCard('Carta / POS')}
                    className="w-full h-14 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white font-extrabold flex items-center justify-between gap-3 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <CreditCard className="w-5 h-5 shrink-0" />
                      <span className="text-sm sm:text-base">
                        {isInvoiceMode
                          ? 'Carta / POS — MP08 (Compila Dati Fattura)'
                          : 'Carta / POS (Bancomat · Lotteria attiva)'}
                      </span>
                    </span>
                    <span className="font-mono-num text-xs text-stone-300 shrink-0">
                      POS
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleSelectElectronicCard('Carta di Credito')}
                    className="w-full h-14 px-4 rounded-xl bg-orange-700 hover:bg-orange-800 disabled:bg-stone-300 text-white font-extrabold flex items-center justify-between gap-3 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <CreditCard className="w-5 h-5 shrink-0" />
                      <span className="text-sm sm:text-base">
                        {isInvoiceMode
                          ? 'Carta di Credito — MP08 (Compila Dati Fattura)'
                          : 'Carta di Credito (Lotteria attiva)'}
                      </span>
                    </span>
                    <span className="font-mono-num text-xs text-orange-100 shrink-0">
                      Carta Cred.
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-stone-200 bg-stone-50 flex justify-end shrink-0">
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="h-10 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-xs font-bold text-stone-700 cursor-pointer"
          >
            Annulla
          </button>
        </div>
      </div>
    </div>
  );
};
