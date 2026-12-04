import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileCode2,
  Loader2,
  Printer,
  RefreshCw,
  Settings,
  X,
} from 'lucide-react';
import {
  CustomQ3xDispatchResult,
  buildCustomQ3xEndpoint,
  buildCustomQ3xFiscalReceiptXml,
  sendCustomQ3xXml,
} from '../services/customQ3xRtService';
import {
  buildEpsonFiscalEndpoint,
  buildEpsonFiscalReceiptXml,
  EpsonPrintDispatchResult,
  sendEpsonFiscalXml,
} from '../services/epsonFiscalService';
import {
  EpsonFiscalSettings,
  HardwareConnections,
  PaymentMethod,
  Receipt,
  StoreSettings,
} from '../types/pos';
import { sendPosPaymentRequest } from '../services/hardwareBridge';
import { formatCurrency } from '../utils/posCalculations';
import { EpsonSimulationModal } from './EpsonSimulationModal';

export interface PendingDispatchJob {
  paymentMethod: PaymentMethod;
  receiptDraft: Receipt;
}

interface PaymentDispatchModalProps {
  job: PendingDispatchJob | null;
  storeSettings: StoreSettings;
  connections: HardwareConnections;
  epsonSettings: EpsonFiscalSettings;
  onCompleted: (receipt: Receipt) => void;
  onCancel: (hadConnectionError?: boolean) => void;
  onOpenSettings?: () => void;
  onOpenImpostazioniCassa?: () => void;
  onEpsonRealPrintSuccess?: (message: string) => void;
}

type StepStatus = 'idle' | 'running' | 'success' | 'error' | 'skipped';

export const PaymentDispatchModal: React.FC<PaymentDispatchModalProps> = ({
  job,
  storeSettings,
  connections,
  epsonSettings,
  onCompleted,
  onCancel,
  onOpenSettings,
  onOpenImpostazioniCassa,
  onEpsonRealPrintSuccess,
}) => {
  const [posStatus, setPosStatus] = useState<StepStatus>('idle');
  const [posMessage, setPosMessage] = useState<string>('');
  const [rtStatus, setRtStatus] = useState<StepStatus>('idle');
  const [rtMessage, setRtMessage] = useState<string>('');
  const [rtDispatchResult, setRtDispatchResult] = useState<
    EpsonPrintDispatchResult | CustomQ3xDispatchResult | null
  >(null);
  const [showDebugXml, setShowDebugXml] = useState<boolean>(false);
  const cancelledRef = useRef(false);

  const isCustomDriver = epsonSettings.activeDriver === 'custom-q3x-rt';
  const isSimulationMode = isCustomDriver
    ? epsonSettings.customQ3x.workMode === 'simulation'
    : epsonSettings.workMode === 'simulation';

  const isCardPayment =
    job?.paymentMethod === 'Carta / POS' || job?.paymentMethod === 'Carta di Credito';

  const generatedFiscalXml = useMemo(() => {
    if (!job) return '';
    return isCustomDriver
      ? buildCustomQ3xFiscalReceiptXml(job.receiptDraft, epsonSettings.customQ3x)
      : buildEpsonFiscalReceiptXml(job.receiptDraft, epsonSettings);
  }, [job, epsonSettings, isCustomDriver]);

  const activeRtEndpoint = isCustomDriver
    ? buildCustomQ3xEndpoint(epsonSettings.customQ3x.ipAddress)
    : buildEpsonFiscalEndpoint(epsonSettings);

  const activeRtIp = isCustomDriver
    ? epsonSettings.customQ3x.ipAddress
    : epsonSettings.ipAddress;

  const runRtStep = async (receipt: Receipt, posApproved: boolean) => {
    if (
      (receipt.paymentMethod === 'Carta / POS' ||
        receipt.paymentMethod === 'Carta di Credito') &&
      !posApproved
    ) {
      return;
    }

    const endpoint = isCustomDriver
      ? buildCustomQ3xEndpoint(epsonSettings.customQ3x.ipAddress)
      : buildEpsonFiscalEndpoint(epsonSettings);
    const xmlPayload = isCustomDriver
      ? buildCustomQ3xFiscalReceiptXml(receipt, epsonSettings.customQ3x)
      : buildEpsonFiscalReceiptXml(receipt, epsonSettings);

    setRtStatus('running');
    setRtDispatchResult(null);
    setShowDebugXml(false);
    setRtMessage(
      isCustomDriver
        ? `Invio XML Custom Q3X-F RT a ${endpoint}...`
        : `Invio XML fiscale Epson a ${endpoint}...`
    );

    const res = isCustomDriver
      ? await sendCustomQ3xXml(xmlPayload, epsonSettings.customQ3x)
      : await sendEpsonFiscalXml(xmlPayload, epsonSettings);

    if (cancelledRef.current) return;

    setRtDispatchResult(res);

    if (res.ok) {
      setRtStatus('success');
      setRtMessage(res.message);
      onEpsonRealPrintSuccess?.(res.message);
      window.setTimeout(() => {
        if (!cancelledRef.current) {
          onCompleted(receipt);
        }
      }, 850);
    } else {
      setRtStatus('error');
      setRtMessage(res.message);
    }
  };

  const runPosStep = async (currentJob: PendingDispatchJob) => {
    const isCard =
      currentJob.paymentMethod === 'Carta / POS' ||
      currentJob.paymentMethod === 'Carta di Credito';

    if (!isCard) {
      setPosStatus('skipped');
      await runRtStep(currentJob.receiptDraft, true);
      return;
    }

    const activePos =
      currentJob.paymentMethod === 'Carta di Credito'
        ? connections.posCreditCard
        : connections.posBancomat;

    // If external POS terminal bridge is not enabled, proceed straight to RT
    // with electronic paymentType ("2" for Custom Q3X-F, "1" for Epson).
    if (!activePos.enabled) {
      setPosStatus('skipped');
      await runRtStep(currentJob.receiptDraft, true);
      return;
    }

    setPosStatus('running');
    setPosMessage(
      `Invio ${formatCurrency(currentJob.receiptDraft.totalGross)} al terminale ${
        activePos.terminalId || currentJob.paymentMethod
      }...`
    );

    const res = await sendPosPaymentRequest(
      activePos,
      currentJob.receiptDraft.totalGross,
      currentJob.paymentMethod,
      currentJob.receiptDraft.progressiveNumber
    );
    if (cancelledRef.current) return;

    if (res.ok) {
      setPosStatus('success');
      setPosMessage(res.message);
      await runRtStep(currentJob.receiptDraft, true);
    } else {
      setPosStatus('error');
      setPosMessage(res.message);
    }
  };

  useEffect(() => {
    cancelledRef.current = false;
    if (!job) {
      setPosStatus('idle');
      setPosMessage('');
      setRtStatus('idle');
      setRtMessage('');
      setRtDispatchResult(null);
      setShowDebugXml(false);
      return;
    }

    setPosStatus('idle');
    setRtStatus('idle');
    setPosMessage('');
    setRtMessage('');
    setRtDispatchResult(null);
    setShowDebugXml(false);

    if (isSimulationMode) {
      return () => {
        cancelledRef.current = true;
      };
    }

    void runPosStep(job);

    return () => {
      cancelledRef.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job, isSimulationMode, epsonSettings.activeDriver]);

  if (!job) return null;

  // Offline Simulation Mode: no network request, graphical receipt preview + expandable XML
  if (isSimulationMode) {
    return (
      <EpsonSimulationModal
        isOpen
        receipt={job.receiptDraft}
        storeSettings={storeSettings}
        epsonSettings={epsonSettings}
        xmlPayload={generatedFiscalXml}
        onConfirmCloseReceipt={() => onCompleted(job.receiptDraft)}
        onCancel={() => onCancel(false)}
        onOpenImpostazioniCassa={
          onOpenImpostazioniCassa
            ? () => {
                cancelledRef.current = true;
                onCancel(false);
                onOpenImpostazioniCassa();
              }
            : undefined
        }
      />
    );
  }

  const hasError = posStatus === 'error' || rtStatus === 'error';
  const showPosRow = isCardPayment && posStatus !== 'skipped' && posStatus !== 'idle';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dispatch-modal-title"
    >
      <div className="w-full max-w-lg bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200 bg-stone-50">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                hasError
                  ? 'bg-red-100 text-red-700'
                  : rtStatus === 'success'
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-orange-100 text-orange-800'
              }`}
            >
              {hasError ? (
                <AlertTriangle className="w-5 h-5" />
              ) : rtStatus === 'success' ? (
                <CheckCircle2 className="w-5 h-5" />
              ) : (
                <Printer className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 id="dispatch-modal-title" className="text-lg font-bold text-stone-900">
                {isCustomDriver
                  ? 'Stampa Fiscale Custom Q3X-F RT (LAN)'
                  : 'Stampa Fiscale Epson (Rete)'}
              </h2>
              <p className="text-xs text-stone-500 font-mono-num">
                {job.paymentMethod} · {formatCurrency(job.receiptDraft.totalGross)} ·{' '}
                {activeRtEndpoint}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              cancelledRef.current = true;
              onCancel(hasError);
            }}
            aria-label="Chiudi e lascia scontrino aperto"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-200/70 hover:text-stone-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[80vh] overflow-y-auto pos-scroll">
          {rtStatus === 'success' && (
            <div
              role="status"
              className="rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 flex items-start gap-2.5 text-emerald-950"
            >
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold">
                  Scontrino fiscale emesso con successo!
                </p>
                <p className="text-xs text-emerald-800 mt-0.5 break-words">
                  {rtMessage}
                </p>
              </div>
            </div>
          )}

          {hasError && (
            <div
              role="alert"
              className="rounded-xl border border-red-300 bg-red-50 p-3.5 flex items-start gap-2.5 text-red-900"
            >
              <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold">
                  {posStatus === 'error'
                    ? 'Errore terminale pagamento POS'
                    : isCustomDriver
                    ? 'Errore invio alla stampante Custom Q3X-F RT'
                    : 'Errore invio alla stampante fiscale Epson'}
                </p>
                <p className="text-xs text-red-800 mt-0.5 break-words">
                  {posStatus === 'error' ? posMessage : rtMessage}
                </p>
                {rtDispatchResult?.errorCode && rtStatus === 'error' && (
                  <p className="text-[11px] font-mono-num font-bold text-red-900 mt-1">
                    Dettaglio codice: {rtDispatchResult.errorCode}
                  </p>
                )}
              </div>
            </div>
          )}

          {showPosRow && (
            <div
              className={`rounded-xl border p-4 flex items-start gap-3 ${
                posStatus === 'error'
                  ? 'border-red-200 bg-red-50'
                  : posStatus === 'success'
                  ? 'border-emerald-200 bg-emerald-50'
                  : 'border-stone-200 bg-stone-50'
              }`}
            >
              <div className="mt-0.5 shrink-0">
                {posStatus === 'running' && (
                  <Loader2 className="w-5 h-5 text-orange-700 animate-spin" />
                )}
                {posStatus === 'success' && (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                )}
                {posStatus === 'error' && (
                  <AlertTriangle className="w-5 h-5 text-red-700" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-stone-900">
                  Terminale {job.paymentMethod}
                </p>
                <p className="text-xs text-stone-600 mt-0.5 break-words">
                  {posMessage}
                </p>
              </div>
            </div>
          )}

          <div
            className={`rounded-xl border p-4 flex items-start gap-3 ${
              rtStatus === 'error'
                ? 'border-red-200 bg-red-50'
                : rtStatus === 'success'
                ? 'border-emerald-200 bg-emerald-50'
                : 'border-stone-200 bg-stone-50'
            }`}
          >
            <div className="mt-0.5 shrink-0">
              {rtStatus === 'running' && (
                <Loader2 className="w-5 h-5 text-orange-700 animate-spin" />
              )}
              {rtStatus === 'success' && (
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
              )}
              {rtStatus === 'error' && (
                <AlertTriangle className="w-5 h-5 text-red-700" />
              )}
              {rtStatus === 'idle' && <Printer className="w-5 h-5 text-stone-400" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-stone-900">
                {isCustomDriver
                  ? `Custom Q3X-F RT (${activeRtIp})`
                  : `Registratore Telematico Epson (${activeRtIp})`}
              </p>
              <p className="text-xs text-stone-600 mt-0.5 break-words">
                {rtMessage ||
                  (posStatus === 'error'
                    ? 'Scontrino NON inviato: errore sul terminale POS.'
                    : posStatus === 'running'
                    ? 'Invio fiscale dopo approvazione POS.'
                    : 'Preparazione tracciato XML...')}
              </p>
            </div>
          </div>

          {(rtDispatchResult || generatedFiscalXml) && (
            <div className="rounded-xl border border-stone-200 bg-stone-50 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowDebugXml((prev) => !prev)}
                className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-bold text-stone-800 hover:bg-stone-100 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <FileCode2 className="w-4 h-4 text-orange-700" />
                  <span>Visualizza XML Generato e Risposta RT</span>
                </span>
                {showDebugXml ? (
                  <ChevronUp className="w-4 h-4 text-stone-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-stone-500" />
                )}
              </button>

              {showDebugXml && (
                <div className="p-3 border-t border-stone-200 space-y-2 bg-white">
                  <pre className="p-2.5 rounded-lg bg-stone-950 text-emerald-300 font-mono-num text-[11px] leading-relaxed overflow-x-auto max-h-48">
                    {rtDispatchResult?.xmlSent || generatedFiscalXml}
                  </pre>
                  {rtDispatchResult?.rawResponse && (
                    <div>
                      <span className="block text-[11px] font-bold text-stone-700 mb-1">
                        Risposta Stampante:
                      </span>
                      <pre className="p-2.5 rounded-lg bg-stone-900 text-amber-200 font-mono-num text-[11px] leading-relaxed overflow-x-auto max-h-36">
                        {rtDispatchResult.rawResponse}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {hasError && (
            <div className="pt-1 space-y-2.5">
              {posStatus === 'error' && (
                <button
                  type="button"
                  onClick={() => void runPosStep(job)}
                  className="w-full h-12 px-4 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Riprova Pagamento POS</span>
                </button>
              )}

              {rtStatus === 'error' && (
                <>
                  <button
                    type="button"
                    onClick={() => void runRtStep(job.receiptDraft, true)}
                    className="w-full h-12 px-4 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>
                      {isCustomDriver
                        ? 'Riprova Invio a Custom Q3X-F RT'
                        : 'Riprova Invio a Stampante Epson'}
                    </span>
                  </button>
                  {posStatus !== 'error' && (
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          window.print();
                        } catch {
                          // ignore print errors in sandboxed iframe
                        }
                        onCompleted(job.receiptDraft);
                      }}
                      className="w-full h-11 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                      <span>Stampa Sistema e Chiudi Scontrino</span>
                    </button>
                  )}
                </>
              )}

              {(onOpenImpostazioniCassa || onOpenSettings) && (
                <button
                  type="button"
                  onClick={() => {
                    cancelledRef.current = true;
                    onCancel(true);
                    if (onOpenImpostazioniCassa) {
                      onOpenImpostazioniCassa();
                    } else {
                      onOpenSettings?.();
                    }
                  }}
                  className="w-full h-11 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-orange-700" />
                  <span>Apri Impostazioni Cassa</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  cancelledRef.current = true;
                  onCancel(true);
                }}
                className="w-full h-10 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100 cursor-pointer"
              >
                Annulla (Lascia Scontrino Aperto)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
