import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileCode2,
  Printer,
  Settings2,
  Ticket,
  X,
} from 'lucide-react';
import {
  mapVatRateToCustomQ3xDepartment,
  resolveCustomQ3xPaymentParams,
} from '../services/customQ3xRtService';
import {
  resolveEpsonPaymentTagParams,
  resolveEpsonVentilationDepartment,
} from '../services/epsonFiscalService';
import {
  EpsonFiscalSettings,
  Receipt,
  StoreSettings,
} from '../types/pos';
import {
  calculateLineTotal,
  formatCurrency,
  formatWeightOrQty,
} from '../utils/posCalculations';
import { LoyaltyQrBlock } from './LoyaltyQrBlock';

interface EpsonSimulationModalProps {
  isOpen: boolean;
  receipt: Receipt;
  storeSettings: StoreSettings;
  epsonSettings: EpsonFiscalSettings;
  xmlPayload: string;
  onConfirmCloseReceipt: () => void;
  onCancel: () => void;
  onOpenImpostazioniCassa?: () => void;
}

export const EpsonSimulationModal: React.FC<EpsonSimulationModalProps> = ({
  isOpen,
  receipt,
  storeSettings,
  epsonSettings,
  xmlPayload,
  onConfirmCloseReceipt,
  onCancel,
  onOpenImpostazioniCassa,
}) => {
  const [showXml, setShowXml] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setShowXml(false);
      setCopied(false);
    }
  }, [isOpen, receipt.id]);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(t);
  }, [copied]);

  if (!isOpen) return null;

  const isCustomDriver = epsonSettings.activeDriver === 'custom-q3x-rt';
  const paymentMeta = isCustomDriver
    ? resolveCustomQ3xPaymentParams(receipt.paymentMethod)
    : resolveEpsonPaymentTagParams(receipt.paymentMethod);
  const fixedVentDept = resolveEpsonVentilationDepartment(epsonSettings);
  const activeOperator = isCustomDriver
    ? epsonSettings.customQ3x.operator
    : epsonSettings.operator;

  const handleCopyXml = async () => {
    try {
      await navigator.clipboard.writeText(xmlPayload);
      setCopied(true);
    } catch {
      // Ignore clipboard restriction inside iframe
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="epson-sim-title"
    >
      <div className="w-full max-w-2xl max-h-[92vh] bg-white rounded-2xl border border-stone-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-5 py-4 border-b border-stone-200 bg-stone-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center shrink-0">
              <Printer className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="epson-sim-title"
                className="text-base sm:text-lg font-extrabold text-stone-900 truncate"
              >
                Anteprima Scontrino (Simulazione Offline)
              </h2>
              <p className="text-xs text-stone-500">
                {isCustomDriver ? 'Custom Q3X-F RT' : 'Epson RT'} · Nessuna chiamata di rete inviata · Operatore {activeOperator}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Chiudi anteprima simulazione"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-200/70 hover:text-stone-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto pos-scroll p-4 sm:p-6 space-y-5 bg-[#F6F5F1]">
          {/* Graphical Thermal Receipt Preview */}
          <div className="mx-auto max-w-md bg-white border border-stone-300 rounded-xl shadow-sm p-5 font-mono-num text-xs text-stone-900">
            {/* Test Banner */}
            <div className="mb-3 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-center font-sans">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-900">
                {isCustomDriver
                  ? 'DOCUMENTO DI PROVA — SIMULAZIONE CUSTOM Q3X-F RT'
                  : 'DOCUMENTO DI PROVA — SIMULAZIONE EPSON RT'}
              </span>
            </div>

            {/* Store / Test Header */}
            <div className="text-center border-b border-dashed border-stone-400 pb-3 mb-3 space-y-0.5">
              <p className="font-sans text-sm font-extrabold text-stone-900">
                {storeSettings.storeName || 'Cassa + Pizzeria Morrone'}
              </p>
              {storeSettings.address && (
                <p className="font-sans text-[11px] text-stone-600 whitespace-pre-line">
                  {storeSettings.address}
                </p>
              )}
              {storeSettings.vatNumber && (
                <p className="text-[11px] text-stone-600">{storeSettings.vatNumber}</p>
              )}
              <p className="text-[11px] font-bold pt-1 text-stone-900">
                SCONTRINO #{String(receipt.progressiveNumber).padStart(3, '0')} · OP.{' '}
                {activeOperator}
              </p>
              <p className="text-[11px] text-stone-500">
                {new Date(receipt.timestamp).toLocaleString('it-IT', {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </p>
              {receipt.codiceLotteria && (
                <p className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-orange-50 border border-orange-200 text-[11px] font-extrabold text-orange-900">
                  <Ticket className="w-3 h-3" />
                  <span>LOTTERIA: {receipt.codiceLotteria}</span>
                </p>
              )}
            </div>

            {/* Receipt Line Items */}
            <div className="space-y-2 border-b border-dashed border-stone-400 pb-3 mb-3">
              {receipt.items.map((item) => {
                const lineTotal = calculateLineTotal(
                  item.unit,
                  item.unitPrice,
                  item.quantityOrGrams
                );
                const deptNum = isCustomDriver
                  ? mapVatRateToCustomQ3xDepartment(item.vatRate)
                  : fixedVentDept;
                return (
                  <div key={item.lineId} className="space-y-0.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-sans font-bold text-stone-900">
                        {item.name}
                      </span>
                      <span className="font-extrabold shrink-0">
                        {formatCurrency(lineTotal)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-stone-500">
                      <span>
                        {formatWeightOrQty(item.unit, item.quantityOrGrams)} ×{' '}
                        {formatCurrency(item.unitPrice)}/{item.unit}
                      </span>
                      <span>
                        Rep. {deptNum} ·{' '}
                        {isCustomDriver ? `IVA ${item.vatRate}%` : 'Ventilazione IVA'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Subtotal / Discount / Total */}
            <div className="space-y-1 border-b border-dashed border-stone-400 pb-3 mb-3">
              {receipt.discountAmount > 0 && (
                <>
                  <div className="flex justify-between text-stone-600">
                    <span>Subtotale</span>
                    <span>{formatCurrency(receipt.subtotalGross)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-red-700">
                    <span>{receipt.discountLabel || 'Sconto'}</span>
                    <span>-{formatCurrency(receipt.discountAmount)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between items-baseline text-base font-extrabold text-stone-900 pt-1">
                <span>TOTALE COMPLESSIVO</span>
                <span>{formatCurrency(receipt.totalGross)}</span>
              </div>
            </div>

            {/* Payment Method */}
            <div className="space-y-1 text-[11px]">
              <div className="flex justify-between font-bold text-stone-900">
                <span>{paymentMeta.description}</span>
                <span>{formatCurrency(receipt.totalGross)}</span>
              </div>
              <div className="flex justify-between text-stone-500">
                <span>
                  Metodo Cassa: {receipt.paymentMethod} (paymentType=&quot;
                  {paymentMeta.paymentType}&quot;)
                </span>
              </div>
              {receipt.paymentMethod === 'Contanti' &&
                receipt.cashReceived !== undefined && (
                  <div className="flex justify-between text-stone-600 pt-0.5">
                    <span>Contanti ricevuti: {formatCurrency(receipt.cashReceived)}</span>
                    <span>Resto: {formatCurrency(receipt.changeGiven ?? 0)}</span>
                  </div>
                )}
            </div>

            <LoyaltyQrBlock
              token={receipt.loyaltyQrToken}
              totalAmount={receipt.totalGross}
              disableSync
            />
            {receipt.loyaltyQrToken && receipt.totalGross >= 20 && (
              <p className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-center font-sans text-[10px] font-semibold text-amber-900">
                Anteprima: premi «Conferma e Chiudi Scontrino» per attivare questo QR su supabasePunti.
              </p>
            )}

            <p className="text-center font-sans text-[11px] text-stone-500 border-t border-dashed border-stone-300 mt-3 pt-2.5">
              {storeSettings.receiptFooter || 'Grazie e arrivederci'}
            </p>
          </div>

          {/* Expandable XML Viewer */}
          <div className="bg-white rounded-xl border border-stone-200 overflow-hidden">
            <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowXml((prev) => !prev)}
                className="h-10 px-3 rounded-lg border border-stone-300 bg-stone-50 hover:bg-stone-100 text-xs font-extrabold text-stone-900 inline-flex items-center gap-2 cursor-pointer"
              >
                <FileCode2 className="w-4 h-4 text-orange-700" />
                <span>Visualizza XML Generato</span>
                {showXml ? (
                  <ChevronUp className="w-4 h-4 text-stone-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-stone-500" />
                )}
              </button>

              {showXml && (
                <button
                  type="button"
                  onClick={() => void handleCopyXml()}
                  className="h-10 px-3 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-xs font-bold text-stone-700 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Copiato</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copia XML</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {showXml && (
              <div className="border-t border-stone-200 bg-stone-950 p-3.5">
                <pre className="font-mono-num text-[11px] leading-relaxed text-emerald-300 overflow-x-auto max-h-64">
                  {xmlPayload}
                </pre>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-stone-200 bg-white flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="h-12 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 text-xs sm:text-sm font-bold cursor-pointer"
            >
              Annulla
            </button>
            {onOpenImpostazioniCassa && (
              <button
                type="button"
                onClick={onOpenImpostazioniCassa}
                className="h-12 px-3.5 rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Settings2 className="w-4 h-4 text-orange-700" />
                <span className="hidden sm:inline">Impostazioni Cassa</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onConfirmCloseReceipt}
            className="h-12 px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Conferma e Chiudi Scontrino</span>
          </button>
        </div>
      </div>
    </div>
  );
};
