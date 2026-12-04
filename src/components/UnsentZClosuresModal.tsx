import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  Loader2,
  Printer,
  Send,
  X,
} from 'lucide-react';
import {
  UnsentZSlipPayload,
  dispatchUnsentZClosuresSlip,
} from '../services/zClosureRegisterService';
import { EpsonFiscalSettings, StoreSettings } from '../types/pos';

interface UnsentZClosuresModalProps {
  payload: UnsentZSlipPayload | null;
  storeSettings: StoreSettings;
  epsonSettings: EpsonFiscalSettings;
  onClose: () => void;
}

export const UnsentZClosuresModal: React.FC<UnsentZClosuresModalProps> = ({
  payload,
  storeSettings,
  epsonSettings,
  onClose,
}) => {
  const [showXml, setShowXml] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendFeedback, setResendFeedback] = useState<string | null>(null);

  if (!payload) return null;

  const handleSystemPrint = () => {
    try {
      window.print();
    } catch {
      // Ignore blocked print in restricted frames
    }
  };

  const handleResendToRt = async () => {
    if (resending) return;
    setResending(true);
    setResendFeedback(null);
    const next = await dispatchUnsentZClosuresSlip(
      payload.unsentRecords,
      epsonSettings,
      storeSettings,
      { emitModalEvent: false }
    );
    setResending(false);
    setResendFeedback(
      next.rtDispatch.simulated
        ? 'XML non fiscale generato in Simulazione Offline. Usa "Stampa Sistema" per stampare su carta.'
        : next.rtDispatch.ok
        ? 'Scontrino avviso chiusure Z non inviate ristampato sul Registratore Telematico.'
        : `Stampante RT non raggiungibile: ${next.rtDispatch.message}`
    );
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-stone-950/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unsent-z-slip-title"
    >
      <div className="w-full max-w-md bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-5 py-4 bg-red-50 border-b border-red-200 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-700 text-white flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="unsent-z-slip-title"
                className="text-base font-extrabold text-red-950 leading-tight"
              >
                Scontrino Chiusure Z Non Inviate ({payload.unsentCount})
              </h2>
              <p className="text-xs font-semibold text-red-800 mt-0.5">
                Chiusura Z non trasmessa all&apos;Agenzia delle Entrate
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi scontrino chiusure non inviate"
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-red-700 hover:bg-red-100 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto pos-scroll space-y-4 bg-stone-100/70">
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-950">
            {payload.reasonMessage}
          </div>

          {/* Thermal non-fiscal receipt preview */}
          <div
            id="printable-area"
            className="bg-white border border-stone-300 rounded-xl p-4 font-mono-num text-xs text-stone-900 shadow-xs space-y-1 text-center"
          >
            {payload.lines.map((line, idx) => {
              const isHighlight = line.startsWith('CHIUSURE NON INVIATE');
              return (
                <p
                  key={`${idx}-${line}`}
                  className={
                    isHighlight
                      ? 'text-sm font-extrabold text-red-700 py-1 bg-red-50 rounded-md border border-red-200'
                      : 'leading-snug'
                  }
                >
                  {line}
                </p>
              );
            })}
          </div>

          {/* RT Dispatch result */}
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
              payload.rtDispatch.ok && !payload.rtDispatch.simulated
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-stone-200 bg-white text-stone-700'
            }`}
          >
            {payload.rtDispatch.ok && !payload.rtDispatch.simulated ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            ) : (
              <Printer className="w-4 h-4 text-stone-500 shrink-0 mt-0.5" />
            )}
            <span className="break-words">
              {resendFeedback || payload.rtDispatch.message}
            </span>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowXml((v) => !v)}
              className="h-9 px-3 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-bold text-stone-700 inline-flex items-center gap-1.5"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>
                {showXml ? 'Nascondi XML Non Fiscale' : 'Visualizza XML Non Fiscale'}
              </span>
            </button>
            {showXml && (
              <pre className="mt-2 p-2.5 rounded-lg bg-stone-950 text-amber-200 font-mono-num text-[11px] overflow-x-auto max-h-44">
                {payload.xmlSent}
              </pre>
            )}
          </div>
        </div>

        <div className="p-4 border-t border-stone-200 bg-white flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSystemPrint}
            className="h-11 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Stampa Scontrino</span>
          </button>

          <button
            type="button"
            disabled={resending}
            onClick={() => void handleResendToRt()}
            className="h-11 px-3.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {resending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4 text-orange-700" />
            )}
            <span>Invia su RT</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-11 px-4 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-xs sm:text-sm font-extrabold cursor-pointer"
          >
            Chiudi
          </button>
        </div>
      </div>
    </div>
  );
};
