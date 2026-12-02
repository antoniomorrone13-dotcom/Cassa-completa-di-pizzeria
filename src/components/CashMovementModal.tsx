import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Building2,
  Check,
  Loader2,
  X,
} from 'lucide-react';
import { CashMovementType, PaymentMethod } from '../types/pos';

interface CashMovementModalProps {
  isOpen: boolean;
  sessioneId: string | null;
  isSubmitting: boolean;
  errorMessage: string | null;
  onSubmit: (payload: {
    tipo: Extract<CashMovementType, 'entrata' | 'uscita'>;
    metodoPagamento: PaymentMethod;
    importo: number;
    descrizione: string;
  }) => Promise<void>;
  onClose: () => void;
}

const QUICK_DESCRIPTIONS: Record<'entrata' | 'uscita', string[]> = {
  entrata: ['Integrazione fondo cassa', 'Incasso extra banco', 'Resto versato'],
  uscita: ['Pagamento fornitore', 'Spese varie', 'Prelievo cassa'],
};

const DEFAULT_SUPPLIERS: string[] = [
  'F.lli Morleo',
  'Logis Market',
  'Taras',
  'Algida',
  'Mazzilli',
];

const CUSTOM_SUPPLIERS_STORAGE_KEY = 'fornobanco_custom_suppliers_v1';

function loadSavedSuppliers(): string[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_SUPPLIERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .map((s) => s.trim());
  } catch {
    return [];
  }
}

function saveCustomSuppliers(list: string[]): void {
  try {
    window.localStorage.setItem(CUSTOM_SUPPLIERS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export const CashMovementModal: React.FC<CashMovementModalProps> = ({
  isOpen,
  sessioneId,
  isSubmitting,
  errorMessage,
  onSubmit,
  onClose,
}) => {
  const [tipo, setTipo] = useState<'entrata' | 'uscita'>('uscita');
  const [metodoPagamento, setMetodoPagamento] =
    useState<PaymentMethod>('Contanti');
  const [amountInput, setAmountInput] = useState<string>('');
  const [descrizione, setDescrizione] = useState<string>('');
  const [customSuppliers, setCustomSuppliers] = useState<string[]>(loadSavedSuppliers);
  const [isSupplierPickerOpen, setIsSupplierPickerOpen] = useState<boolean>(false);
  const [selectedSupplier, setSelectedSupplier] = useState<string | null>(null);
  const [customSupplierInput, setCustomSupplierInput] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setCustomSuppliers(loadSavedSuppliers());
    }
  }, [isOpen]);

  const allSuppliers = useMemo(() => {
    const seen = new Set<string>();
    const combined: string[] = [];
    for (const name of [...DEFAULT_SUPPLIERS, ...customSuppliers]) {
      const normalized = name.trim().toLowerCase();
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      combined.push(name.trim());
    }
    return combined;
  }, [customSuppliers]);

  if (!isOpen || !sessioneId) return null;

  const parsedAmount = Number(amountInput.replace(',', '.'));
  const isValidAmount =
    amountInput.trim() !== '' &&
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0;

  const handleSelectTipo = (nextTipo: 'entrata' | 'uscita') => {
    setTipo(nextTipo);
    if (nextTipo !== 'uscita') {
      setIsSupplierPickerOpen(false);
      setSelectedSupplier(null);
      setCustomSupplierInput('');
    }
  };

  const handleSelectQuickChip = (chip: string) => {
    setLocalError(null);
    if (tipo === 'uscita' && chip === 'Pagamento fornitore') {
      setIsSupplierPickerOpen(true);
      const activeSupplier =
        selectedSupplier || customSupplierInput.trim() || null;
      setDescrizione(
        activeSupplier ? `Pagamento fornitore - ${activeSupplier}` : 'Pagamento fornitore'
      );
      return;
    }
    setIsSupplierPickerOpen(false);
    setSelectedSupplier(null);
    setCustomSupplierInput('');
    setDescrizione(chip);
  };

  const handleSelectPresetSupplier = (supplier: string) => {
    setLocalError(null);
    setSelectedSupplier(supplier);
    setCustomSupplierInput('');
    setDescrizione(`Pagamento fornitore - ${supplier}`);
  };

  const handleCustomSupplierChange = (value: string) => {
    setLocalError(null);
    setCustomSupplierInput(value);
    const trimmed = value.trim();
    if (trimmed) {
      setSelectedSupplier(null);
      setDescrizione(`Pagamento fornitore - ${trimmed}`);
    } else {
      setDescrizione('Pagamento fornitore');
    }
  };

  const handleRemoveCustomSupplier = (supplier: string) => {
    const targetLower = supplier.toLowerCase();
    const nextCustom = customSuppliers.filter(
      (s) => s.trim().toLowerCase() !== targetLower
    );
    setCustomSuppliers(nextCustom);
    saveCustomSuppliers(nextCustom);
    if (selectedSupplier?.toLowerCase() === targetLower) {
      setSelectedSupplier(null);
      setDescrizione('Pagamento fornitore');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidAmount) {
      setLocalError('Inserisci un importo valido maggiore di zero.');
      return;
    }
    const cleanDesc = descrizione.trim();
    if (!cleanDesc) {
      setLocalError('Inserisci una causale o descrizione.');
      return;
    }

    const customName = customSupplierInput.trim();
    if (isSupplierPickerOpen && customName) {
      const existsAlready = allSuppliers.some(
        (s) => s.toLowerCase() === customName.toLowerCase()
      );
      if (!existsAlready) {
        const nextCustom = [...customSuppliers, customName];
        setCustomSuppliers(nextCustom);
        saveCustomSuppliers(nextCustom);
      }
    }

    setLocalError(null);
    await onSubmit({
      tipo,
      metodoPagamento,
      importo: Math.round((parsedAmount + Number.EPSILON) * 100) / 100,
      descrizione: cleanDesc,
    });
    setAmountInput('');
    setDescrizione('');
    setIsSupplierPickerOpen(false);
    setSelectedSupplier(null);
    setCustomSupplierInput('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cash-movement-title"
    >
      <div className="w-full max-w-md max-h-[92vh] bg-white rounded-2xl border border-stone-200 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200 bg-stone-50 shrink-0">
          <div>
            <h2
              id="cash-movement-title"
              className="text-lg font-extrabold text-stone-900"
            >
              Movimento Cassetto
            </h2>
            <p className="text-xs text-stone-500 font-mono-num">
              Sessione #{sessioneId.length > 10 ? sessioneId.slice(0, 8).toUpperCase() : sessioneId} · Registra entrata o uscita
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi finestra movimento"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-200/70 hover:text-stone-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto pos-scroll">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleSelectTipo('entrata')}
              className={`h-12 px-3 rounded-xl border text-sm font-bold flex items-center justify-center gap-2 transition-all ${
                tipo === 'entrata'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                  : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
              }`}
            >
              <ArrowDownCircle className="w-4 h-4" />
              <span>Entrata (+)</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectTipo('uscita')}
              className={`h-12 px-3 rounded-xl border text-sm font-bold flex items-center justify-center gap-2 transition-all ${
                tipo === 'uscita'
                  ? 'border-red-600 bg-red-50 text-red-800'
                  : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
              }`}
            >
              <ArrowUpCircle className="w-4 h-4" />
              <span>Uscita (-)</span>
            </button>
          </div>

          <div>
            <label
              htmlFor="mov-importo"
              className="block text-xs font-bold text-stone-700 mb-1.5"
            >
              Importo (€)
            </label>
            <input
              id="mov-importo"
              type="text"
              inputMode="decimal"
              value={amountInput}
              onChange={(e) => {
                setAmountInput(e.target.value);
                setLocalError(null);
              }}
              placeholder="0,00"
              autoFocus
              className="w-full h-12 px-3.5 rounded-xl border border-stone-300 bg-stone-50 text-xl font-extrabold font-mono-num text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600 focus:bg-white"
            />
          </div>

          <div>
            <label
              htmlFor="mov-metodo"
              className="block text-xs font-bold text-stone-700 mb-1.5"
            >
              Metodo
            </label>
            <select
              id="mov-metodo"
              value={metodoPagamento}
              onChange={(e) =>
                setMetodoPagamento(e.target.value as PaymentMethod)
              }
              className="w-full h-11 px-3 rounded-xl border border-stone-300 bg-white text-sm font-semibold text-stone-800 focus:outline-none focus:ring-2 focus:ring-orange-600"
            >
              <option value="Contanti">Contanti (Cassetto)</option>
              <option value="Carta / POS">Carta / POS</option>
              <option value="Carta di Credito">Carta di Credito</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="mov-desc"
              className="block text-xs font-bold text-stone-700 mb-1.5"
            >
              Descrizione / Causale
            </label>
            <input
              id="mov-desc"
              type="text"
              value={descrizione}
              onChange={(e) => {
                const nextVal = e.target.value;
                setDescrizione(nextVal);
                setLocalError(null);
                if (
                  tipo === 'uscita' &&
                  nextVal.trim().toLowerCase().startsWith('pagamento fornitore')
                ) {
                  setIsSupplierPickerOpen(true);
                }
              }}
              placeholder="Es. Pagamento fornitore farina..."
              maxLength={200}
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 bg-white text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {QUICK_DESCRIPTIONS[tipo].map((chip) => {
                const isSupplierChip =
                  tipo === 'uscita' && chip === 'Pagamento fornitore';
                const isActive =
                  (isSupplierChip && isSupplierPickerOpen) ||
                  descrizione.trim() === chip;
                return (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => handleSelectQuickChip(chip)}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                      isActive
                        ? 'border-orange-700 bg-orange-50 text-orange-800'
                        : 'border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-700'
                    }`}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>

            {tipo === 'uscita' && isSupplierPickerOpen && (
              <div className="mt-3 p-3.5 rounded-xl border border-orange-200 bg-orange-50/60 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-stone-800">
                    <Building2 className="w-3.5 h-3.5 text-orange-700" />
                    <span>Seleziona fornitore</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsSupplierPickerOpen(false)}
                    className="text-[11px] font-semibold text-stone-500 hover:text-stone-800"
                  >
                    Chiudi elenco
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {allSuppliers.map((supplier) => {
                    const isSelected = selectedSupplier === supplier;
                    const isDefault = DEFAULT_SUPPLIERS.some(
                      (d) => d.toLowerCase() === supplier.toLowerCase()
                    );
                    return (
                      <div key={supplier} className="inline-flex items-center">
                        <button
                          type="button"
                          onClick={() => handleSelectPresetSupplier(supplier)}
                          className={`h-9 px-3 text-xs font-bold inline-flex items-center gap-1.5 border transition-colors ${
                            !isDefault ? 'rounded-l-lg border-r-0' : 'rounded-lg'
                          } ${
                            isSelected
                              ? 'border-orange-700 bg-orange-700 text-white'
                              : 'border-stone-300 bg-white hover:bg-stone-50 text-stone-800'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                          <span>{supplier}</span>
                        </button>
                        {!isDefault && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCustomSupplier(supplier)}
                            aria-label={`Rimuovi fornitore salvato ${supplier}`}
                            title="Rimuovi fornitore salvato"
                            className={`h-9 px-2 rounded-r-lg border text-xs transition-colors ${
                              isSelected
                                ? 'border-orange-700 bg-orange-800 text-orange-100 hover:text-white'
                                : 'border-stone-300 bg-stone-50 hover:bg-red-50 text-stone-400 hover:text-red-700'
                            }`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="mov-custom-supplier"
                    className="block text-[11px] font-bold text-stone-700"
                  >
                    Altro fornitore (verrà memorizzato per le prossime volte)
                  </label>
                  <input
                    id="mov-custom-supplier"
                    type="text"
                    value={customSupplierInput}
                    onChange={(e) => handleCustomSupplierChange(e.target.value)}
                    placeholder="Scrivi nome nuovo fornitore..."
                    maxLength={80}
                    className="w-full h-10 px-3 rounded-lg border border-stone-300 bg-white text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-600"
                  />
                </div>
              </div>
            )}
          </div>

          {(localError || errorMessage) && (
            <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs font-semibold text-red-700">
              {localError || errorMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full h-12 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:bg-stone-300 text-white text-sm font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
          >
            {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {tipo === 'entrata' ? 'Registra Entrata' : 'Registra Uscita'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};
