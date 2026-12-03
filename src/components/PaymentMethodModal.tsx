import React, { useEffect } from 'react';
import { Banknote, Calculator, CreditCard, Wallet, X } from 'lucide-react';
import { PaymentMethod } from '../types/pos';
import { formatCurrency } from '../utils/posCalculations';

interface PaymentMethodModalProps {
  isOpen: boolean;
  totalGross: number;
  isBusy?: boolean;
  onSelectDirectMethod: (
    method: PaymentMethod,
    cashReceived?: number,
    changeGiven?: number
  ) => void;
  onSelectCashWithChange: () => void;
  onClose: () => void;
}

export const PaymentMethodModal: React.FC<PaymentMethodModalProps> = ({
  isOpen,
  totalGross,
  isBusy = false,
  onSelectDirectMethod,
  onSelectCashWithChange,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isBusy, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-method-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200 bg-stone-50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="payment-method-modal-title"
                className="text-base sm:text-lg font-extrabold text-stone-900 truncate"
              >
                Metodo di Pagamento
              </h2>
              <p className="text-xs text-stone-500 truncate">
                Scegli come chiudere lo scontrino fiscale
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

        {/* Total Summary */}
        <div className="px-5 py-4 bg-stone-900 text-white flex items-baseline justify-between gap-3">
          <span className="text-xs font-semibold text-stone-400">Totale Scontrino</span>
          <span className="font-mono-num text-3xl font-extrabold tracking-tight text-white">
            {formatCurrency(totalGross)}
          </span>
        </div>

        {/* Payment Options */}
        <div className="p-5 space-y-2.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onSelectDirectMethod('Contanti', totalGross, 0)}
            className="w-full h-14 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-stone-300 text-white font-extrabold flex items-center justify-between gap-3 active:scale-[0.98] transition-all cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <Banknote className="w-5 h-5 shrink-0" />
              <span className="text-sm sm:text-base">Contanti (Importo Esatto)</span>
            </span>
            <span className="font-mono-num text-sm opacity-95 shrink-0">
              {formatCurrency(totalGross)}
            </span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={onSelectCashWithChange}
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

          <button
            type="button"
            disabled={isBusy}
            onClick={() => onSelectDirectMethod('Carta / POS')}
            className="w-full h-14 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white font-extrabold flex items-center justify-between gap-3 active:scale-[0.98] transition-all cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <CreditCard className="w-5 h-5 shrink-0" />
              <span className="text-sm sm:text-base">Carta / POS (Bancomat)</span>
            </span>
            <span className="font-mono-num text-xs text-stone-300 shrink-0">
              POS
            </span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => onSelectDirectMethod('Carta di Credito')}
            className="w-full h-14 px-4 rounded-xl bg-orange-700 hover:bg-orange-800 disabled:bg-stone-300 text-white font-extrabold flex items-center justify-between gap-3 active:scale-[0.98] transition-all cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <CreditCard className="w-5 h-5 shrink-0" />
              <span className="text-sm sm:text-base">Carta di Credito</span>
            </span>
            <span className="font-mono-num text-xs text-orange-100 shrink-0">
              Carta Cred.
            </span>
          </button>
        </div>

        <div className="px-5 py-3 border-t border-stone-200 bg-stone-50 flex justify-end">
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="h-10 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-xs font-bold text-stone-700"
          >
            Annulla
          </button>
        </div>
      </div>
    </div>
  );
};
