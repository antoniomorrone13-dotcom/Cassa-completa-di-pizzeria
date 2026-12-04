import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Banknote,
  CheckCircle2,
  CreditCard,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Receipt } from '../types/pos';
import { formatCurrency, formatTime } from '../utils/posCalculations';

interface VoidReceiptModalProps {
  isOpen: boolean;
  todayReceipts: Receipt[];
  hasActiveCartItems: boolean;
  activeCartTotal: number;
  activeCartCount: number;
  onVoidActiveCart: () => void;
  onVoidIssuedReceipt: (receipt: Receipt) => Promise<void>;
  onClose: () => void;
}

export const VoidReceiptModal: React.FC<VoidReceiptModalProps> = ({
  isOpen,
  todayReceipts,
  hasActiveCartItems,
  activeCartTotal,
  activeCartCount,
  onVoidActiveCart,
  onVoidIssuedReceipt,
  onClose,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [confirmReceiptId, setConfirmReceiptId] = useState<string | null>(null);
  const [confirmClearCart, setConfirmClearCart] = useState(false);
  const [voidingId, setVoidingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const validTodayReceipts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase().replace(/^#/, '');
    return todayReceipts
      .filter((r) => r.status === 'completed')
      .sort(
        (a, b) =>
          new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      )
      .filter((r) => {
        if (!q) return true;
        const progStr = String(r.progressiveNumber).padStart(3, '0');
        const itemsText = r.items.map((i) => i.name.toLowerCase()).join(' ');
        const totalStr = r.totalGross.toFixed(2);
        return (
          progStr.includes(q) ||
          String(r.progressiveNumber).includes(q) ||
          itemsText.includes(q) ||
          totalStr.includes(q)
        );
      });
  }, [todayReceipts, searchTerm]);

  if (!isOpen) return null;

  const handleConfirmVoidReceipt = async (receipt: Receipt) => {
    if (voidingId) return;
    setVoidingId(receipt.id);
    setFeedback(null);
    try {
      await onVoidIssuedReceipt(receipt);
      setConfirmReceiptId(null);
      setFeedback({
        ok: true,
        text: `Scontrino #${String(receipt.progressiveNumber).padStart(
          3,
          '0'
        )} annullato correttamente (${formatCurrency(
          receipt.totalGross
        )} stornati).`,
      });
    } catch {
      setFeedback({
        ok: false,
        text: 'Errore durante lo storno dello scontrino su Supabase.',
      });
    } finally {
      setVoidingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="void-receipt-modal-title"
    >
      <div className="w-full max-w-lg bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 border-b border-stone-200 bg-red-50/70 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-700 text-white flex items-center justify-center shrink-0">
              <Ban className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="void-receipt-modal-title"
                className="text-base sm:text-lg font-extrabold text-stone-900"
              >
                Annullamento Scontrino
              </h2>
              <p className="text-xs text-stone-600">
                Storna uno scontrino emesso oggi oppure annulla lo scontrino attivo
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi finestra annullamento"
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-stone-500 hover:bg-red-100 hover:text-stone-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto pos-scroll">
          {feedback && (
            <div
              role={feedback.ok ? 'status' : 'alert'}
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold flex items-center gap-2 ${
                feedback.ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-red-300 bg-red-50 text-red-900'
              }`}
            >
              {feedback.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Active cart void block if there are items in current receipt */}
          {hasActiveCartItems && (
            <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-extrabold text-stone-900">
                  Scontrino Attivo in Cassa ({activeCartCount}{' '}
                  {activeCartCount === 1 ? 'riga' : 'righe'})
                </p>
                <p className="text-xs text-stone-600 font-mono-num">
                  Totale provvisorio: {formatCurrency(activeCartTotal)}
                </p>
              </div>

              {confirmClearCart ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onVoidActiveCart();
                      setConfirmClearCart(false);
                      onClose();
                    }}
                    className="h-10 px-3.5 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-extrabold cursor-pointer"
                  >
                    Conferma Annulla Attivo
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearCart(false)}
                    className="h-10 px-3 rounded-xl border border-stone-300 bg-white text-xs font-bold text-stone-700"
                  >
                    No
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearCart(true)}
                  className="h-10 px-3.5 rounded-xl border border-red-300 bg-white hover:bg-red-50 text-red-700 text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Annulla Scontrino Attivo</span>
                </button>
              )}
            </div>
          )}

          {/* Search issued receipts */}
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cerca scontrino di oggi per numero (#001), importo o articolo..."
                className="w-full h-11 pl-10 pr-4 rounded-xl border border-stone-300 bg-white text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>

            {validTodayReceipts.length === 0 ? (
              <div className="py-10 px-4 text-center rounded-xl border border-stone-200 bg-stone-50">
                <p className="text-sm font-bold text-stone-700">
                  Nessuno scontrino valido trovato oggi
                </p>
                <p className="text-xs text-stone-500 mt-1">
                  Gli scontrini chiusi oggi appariranno qui per l&apos;eventuale annullamento.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-stone-100 rounded-xl border border-stone-200 overflow-hidden">
                {validTodayReceipts.map((receipt) => {
                  const numLabel = `#${String(receipt.progressiveNumber).padStart(
                    3,
                    '0'
                  )}`;
                  const isConfirming = confirmReceiptId === receipt.id;
                  const isBusy = voidingId === receipt.id;

                  return (
                    <div
                      key={receipt.id}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-stone-50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono-num font-extrabold text-stone-900">
                            {numLabel}
                          </span>
                          <span className="text-stone-300">·</span>
                          <span className="font-mono-num text-stone-500">
                            {formatTime(receipt.timestamp)}
                          </span>
                          <span className="text-stone-300">·</span>
                          <span className="inline-flex items-center gap-1 font-semibold text-stone-700">
                            {receipt.paymentMethod === 'Contanti' ? (
                              <Banknote className="w-3.5 h-3.5 text-emerald-700" />
                            ) : (
                              <CreditCard className="w-3.5 h-3.5 text-stone-600" />
                            )}
                            {receipt.paymentMethod}
                          </span>
                        </div>
                        <p className="text-xs text-stone-500 mt-1 truncate">
                          {receipt.items.map((i) => i.name).join(', ')}
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                        <span className="font-mono-num text-base font-extrabold text-stone-900 mr-1">
                          {formatCurrency(receipt.totalGross)}
                        </span>

                        {isConfirming ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleConfirmVoidReceipt(receipt)}
                              className="h-9 px-3 rounded-lg bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                            >
                              {isBusy && (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              )}
                              <span>Conferma Annullo</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmReceiptId(null)}
                              className="h-9 px-2.5 rounded-lg border border-stone-300 bg-white text-xs font-bold text-stone-700"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmReceiptId(receipt.id)}
                            className="h-9 px-3 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Annulla</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-stone-200 bg-stone-50 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-11 px-5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs sm:text-sm font-bold cursor-pointer"
          >
            Chiudi
          </button>
        </div>
      </div>
    </div>
  );
};
