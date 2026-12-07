import React, { useEffect, useState } from 'react';
import { Calculator, Delete, Minus, PackageSearch, Plus, X } from 'lucide-react';
import { Category, VatMode, VatRate } from '../types/pos';
import { formatCurrency, roundCurrency } from '../utils/posCalculations';

interface InlinePriceKeypadProps {
  activeCategory: Category | null;
  vatMode: VatMode;
  pendingMultiplier: number | null;
  operatorLabel?: string;
  accentColor?: 'orange' | 'blue';
  compact?: boolean;
  onMultiplierChange: (multiplier: number | null) => void;
  onOpenMultiplyProduct: (multiplier: number) => void;
  onAddCustomItem: (payload: {
    name: string;
    category: Category;
    price: number;
    vatRate: VatRate;
    quantity: number;
  }) => void;
}

const DEFAULT_VAT_BY_CATEGORY: Record<Category, VatRate> = {
  'Pane e Lievitati': 4,
  Pizzeria: 10,
  Gastronomia: 10,
  Dolci: 10,
  Bevande: 22,
};

export const InlinePriceKeypad: React.FC<InlinePriceKeypadProps> = ({
  activeCategory,
  vatMode,
  pendingMultiplier,
  operatorLabel = 'Tastiera Prezzo e Q.tà',
  accentColor = 'orange',
  compact = false,
  onMultiplierChange,
  onOpenMultiplyProduct,
  onAddCustomItem,
}) => {
  const [priceStr, setPriceStr] = useState<string>('');
  const [customName, setCustomName] = useState<string>('');
  const [category, setCategory] = useState<Category>(activeCategory || 'Gastronomia');
  const [vatRate, setVatRate] = useState<VatRate>(
    DEFAULT_VAT_BY_CATEGORY[activeCategory || 'Gastronomia'] || 10
  );
  const [quantity, setQuantity] = useState<number>(1);

  const isBlue = accentColor === 'blue';
  const headerBgClass = isBlue ? 'bg-sky-50/80' : 'bg-orange-50/70';
  const badgeBgClass = isBlue ? 'bg-sky-700 text-white' : 'bg-orange-700 text-white';
  const primaryBtnClass = isBlue
    ? 'bg-sky-700 hover:bg-sky-800'
    : 'bg-orange-700 hover:bg-orange-800';
  const ringFocusClass = isBlue
    ? 'focus:ring-sky-600'
    : 'focus:ring-orange-600';
  const accentTextClass = isBlue ? 'text-sky-700' : 'text-orange-700';
  const multActiveBtnClass = isBlue
    ? 'bg-sky-700 border-sky-700 text-white'
    : 'bg-orange-700 border-orange-700 text-white';

  // Sync keypad department when the user selects a folder tab
  useEffect(() => {
    if (activeCategory) {
      setCategory(activeCategory);
      setVatRate(DEFAULT_VAT_BY_CATEGORY[activeCategory] || 10);
    }
  }, [activeCategory]);

  // Sync quantity if external multiplier was cleared (e.g. after picking a product in catalog)
  useEffect(() => {
    if (pendingMultiplier === null) {
      setQuantity(1);
    }
  }, [pendingMultiplier]);

  const normalized = priceStr.replace(',', '.');
  const enteredValue = normalized ? parseFloat(normalized) || 0 : 0;
  const effectiveMultiplier = pendingMultiplier ?? quantity;
  const unitPrice = roundCurrency(enteredValue);
  const lineTotal = roundCurrency(enteredValue * effectiveMultiplier);

  const handleKey = (char: string) => {
    setPriceStr((prev) => {
      if (char === ',') {
        if (prev.includes(',')) return prev;
        return prev === '' ? '0,' : prev + ',';
      }
      if (prev.includes(',')) {
        const [, dec] = prev.split(',');
        if (dec && dec.length >= 2) return prev;
      }
      if (prev.length >= 7) return prev;
      if (prev === '0') return char;
      return prev + char;
    });
  };

  const handleBackspace = () => {
    setPriceStr((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    setPriceStr('');
    setQuantity(1);
    onMultiplierChange(null);
  };

  const handleMultiply = () => {
    if (enteredValue > 0) {
      onMultiplierChange(enteredValue);
      setQuantity(Math.max(1, Math.round(enteredValue)));
      setPriceStr('');
    } else if (pendingMultiplier === null) {
      onMultiplierChange(quantity);
    }
  };

  const handleSubmit = () => {
    if (unitPrice <= 0) return;
    const trimmed = customName.trim();
    const mult = pendingMultiplier ?? quantity;
    const isIntegerMult = Number.isInteger(mult) && mult >= 1;

    if (isIntegerMult) {
      onAddCustomItem({
        name: trimmed || `Reparto ${category} (Libero)`,
        category,
        price: unitPrice,
        vatRate,
        quantity: mult,
      });
    } else {
      onAddCustomItem({
        name:
          trimmed ||
          `Reparto ${category} (${mult.toLocaleString('it-IT')} × ${formatCurrency(
            unitPrice
          )})`,
        category,
        price: roundCurrency(unitPrice * mult),
        vatRate,
        quantity: 1,
      });
    }

    setPriceStr('');
    setCustomName('');
    setQuantity(1);
    onMultiplierChange(null);
  };

  const multiplierForCatalog =
    pendingMultiplier ?? (enteredValue > 0 ? enteredValue : quantity);

  const handlePickStoredArticle = () => {
    const mult = multiplierForCatalog > 0 ? multiplierForCatalog : 1;
    setPriceStr('');
    onMultiplierChange(null);
    onOpenMultiplyProduct(mult);
  };

  const keyBtnSizeClass = compact
    ? 'h-9 lg:h-10 xl:h-11 rounded-lg text-lg lg:text-xl xl:text-[26px]'
    : 'h-12 lg:h-[52px] rounded-xl text-[30px] lg:text-[36px]';

  return (
    <div className="flex flex-col h-full bg-white border-stone-200">
      {/* Compact Header */}
      <div
        className={`px-2.5 py-1.5 border-b border-stone-200 ${headerBgClass} flex items-center justify-between gap-2 shrink-0`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-6 h-6 rounded-md ${badgeBgClass} flex items-center justify-center shrink-0`}
          >
            <Calculator className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-extrabold text-stone-900 truncate">
              {operatorLabel}
            </h2>
            <p className="text-[10px] text-stone-500 truncate">
              {category} · {vatMode === 'ventilata' ? 'IVA VI' : `IVA ${vatRate}%`}
            </p>
          </div>
        </div>
      </div>

      {/* Compact Price & Multiplier LCD Display */}
      <div className={`${compact ? 'px-2.5 py-1.5' : 'px-2.5 py-2'} bg-stone-900 text-white shrink-0`}>
        {pendingMultiplier !== null && (
          <div
            className={`mb-1 px-2 py-0.5 rounded-md ${
              isBlue ? 'bg-sky-700/90' : 'bg-orange-700/90'
            } flex items-center justify-between gap-1.5`}
          >
            <span className="font-mono-num text-[11px] font-extrabold text-white">
              {pendingMultiplier.toLocaleString('it-IT')} × attivo
            </span>
            <button
              type="button"
              onClick={() => onMultiplierChange(null)}
              aria-label="Annulla moltiplicatore"
              className="text-white/90 hover:text-white flex items-center gap-0.5 text-[10px] font-bold"
            >
              <span>Annulla</span>
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        <div className="flex items-baseline justify-between gap-1.5">
          <span className="text-[10px] text-stone-400 truncate">
            {pendingMultiplier !== null ? 'Prezzo (€)' : 'Importo / N°'}
          </span>
          {effectiveMultiplier !== 1 && enteredValue > 0 && (
            <span className="text-[11px] font-mono-num text-orange-300 font-bold shrink-0">
              {formatCurrency(lineTotal)}
            </span>
          )}
        </div>

        <div className="mt-0.5 flex items-center justify-between gap-1.5">
          <div
            className={`font-mono-num ${
              compact ? 'text-lg lg:text-xl xl:text-2xl' : 'text-2xl lg:text-[26px]'
            } font-extrabold tracking-tight text-white truncate`}
          >
            {priceStr
              ? pendingMultiplier !== null
                ? `€ ${priceStr}`
                : priceStr
              : pendingMultiplier !== null
              ? '€ 0,00'
              : formatCurrency(0)}
          </div>

          {/* Compact qty adjuster with crisp numeral */}
          <div className="inline-flex items-center rounded-lg bg-stone-800 border border-stone-700 p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                onMultiplierChange(null);
                setQuantity((q) => Math.max(1, q - 1));
              }}
              aria-label="Diminuisci quantità"
              className="w-6 h-6 xl:w-7 xl:h-7 rounded-md flex items-center justify-center text-stone-200 hover:bg-stone-700 active:scale-95"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="w-6 text-center font-mono-num text-xs xl:text-sm font-black text-white">
              {pendingMultiplier !== null
                ? pendingMultiplier.toLocaleString('it-IT')
                : quantity}
            </span>
            <button
              type="button"
              onClick={() => {
                onMultiplierChange(null);
                setQuantity((q) => q + 1);
              }}
              aria-label="Aumenta quantità"
              className="w-6 h-6 xl:w-7 xl:h-7 rounded-md flex items-center justify-center text-stone-200 hover:bg-stone-700 active:scale-95"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Numeric Keypad Block */}
      <div
        className={`flex-1 min-h-0 overflow-y-auto pos-scroll ${
          compact ? 'p-2 gap-1.5' : 'p-2.5 gap-2'
        } flex flex-col`}
      >
        <div className="space-y-1.5 shrink-0">
          <input
            type="text"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="Descrizione (opzionale)..."
            aria-label={`Descrizione articolo fuori listino (${operatorLabel})`}
            className={`w-full ${
              compact ? 'h-8 px-2.5 text-[11px]' : 'h-9 px-3 text-xs'
            } rounded-lg border border-stone-200 bg-stone-50 text-stone-900 placeholder:text-stone-400 focus:bg-white focus:outline-none focus:ring-2 ${ringFocusClass}`}
          />

          {vatMode === 'analitica' && (
            <div className="grid grid-cols-3 gap-1">
              {([4, 10, 22] as VatRate[]).map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => setVatRate(rate)}
                  className={`h-7 rounded-md border text-[10px] font-bold font-mono-num transition-all ${
                    vatRate === rate
                      ? `${primaryBtnClass} border-transparent text-white`
                      : 'bg-stone-50 border-stone-200 text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  IVA {rate}%
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Compact 4x4 Numeric Keypad */}
        <div className={`grid grid-cols-4 ${compact ? 'gap-1.5' : 'gap-2'} shrink-0`}>
          {['1', '2', '3'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleKey(digit)}
              className={`${keyBtnSizeClass} bg-stone-100 hover:bg-stone-200 text-stone-900 font-black leading-none font-mono-num flex items-center justify-center active:scale-[0.95] transition-all touch-manipulation cursor-pointer`}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={handleBackspace}
            aria-label="Cancella ultima cifra"
            className={`${
              compact ? 'h-10 xl:h-11 rounded-lg' : 'h-12 lg:h-[52px] rounded-xl'
            } border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 font-semibold flex items-center justify-center active:scale-[0.95] transition-all touch-manipulation cursor-pointer`}
          >
            <Delete className={compact ? 'w-4 h-4' : 'w-5 h-5'} />
          </button>

          {['4', '5', '6'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleKey(digit)}
              className={`${keyBtnSizeClass} bg-stone-100 hover:bg-stone-200 text-stone-900 font-black leading-none font-mono-num flex items-center justify-center active:scale-[0.95] transition-all touch-manipulation cursor-pointer`}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={handleMultiply}
            title="Moltiplica numero per prezzo o articolo"
            aria-label="Moltiplica"
            className={`${
              compact
                ? 'h-10 xl:h-11 rounded-lg text-xl xl:text-2xl'
                : 'h-12 lg:h-[52px] rounded-xl text-[28px] lg:text-[32px]'
            } border font-black leading-none font-mono-num flex items-center justify-center active:scale-[0.95] transition-all touch-manipulation cursor-pointer ${
              pendingMultiplier !== null
                ? multActiveBtnClass
                : 'bg-amber-100 hover:bg-amber-200 border-amber-300 text-amber-900'
            }`}
          >
            ×
          </button>

          {['7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleKey(digit)}
              className={`${keyBtnSizeClass} bg-stone-100 hover:bg-stone-200 text-stone-900 font-black leading-none font-mono-num flex items-center justify-center active:scale-[0.95] transition-all touch-manipulation cursor-pointer`}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={handleClear}
            className={`${
              compact
                ? 'h-9 lg:h-10 xl:h-11 rounded-lg text-[10px] lg:text-[11px]'
                : 'h-12 lg:h-[52px] rounded-xl text-xs'
            } bg-stone-200/80 hover:bg-stone-300 text-stone-800 font-extrabold active:scale-[0.95] transition-all touch-manipulation cursor-pointer`}
          >
            Canc
          </button>

          <button
            type="button"
            onClick={() => handleKey('0')}
            className={`${keyBtnSizeClass} bg-stone-100 hover:bg-stone-200 text-stone-900 font-black leading-none font-mono-num flex items-center justify-center active:scale-[0.95] transition-all touch-manipulation cursor-pointer`}
          >
            0
          </button>
          <button
            type="button"
            onClick={() => handleKey(',')}
            className={`${keyBtnSizeClass} bg-stone-100 hover:bg-stone-200 text-stone-900 font-black leading-none font-mono-num flex items-center justify-center active:scale-[0.95] transition-all touch-manipulation cursor-pointer`}
          >
            ,
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={unitPrice <= 0}
            className={`col-span-2 ${
              compact
                ? 'h-9 lg:h-10 xl:h-11 rounded-lg text-[11px] lg:text-xs'
                : 'h-12 lg:h-[52px] rounded-xl text-sm'
            } ${primaryBtnClass} disabled:bg-stone-300 disabled:text-stone-500 text-white font-extrabold active:scale-[0.97] transition-all px-2 truncate touch-manipulation cursor-pointer`}
          >
            + {unitPrice > 0 ? formatCurrency(lineTotal) : 'Aggiungi'}
          </button>
        </div>

        <button
          type="button"
          onClick={handlePickStoredArticle}
          className={`w-full ${
            compact ? 'h-8' : 'h-9'
          } px-2 rounded-lg border border-stone-300 bg-stone-50 hover:bg-stone-100 text-stone-900 text-[11px] font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all shrink-0`}
        >
          <PackageSearch className={`w-3.5 h-3.5 ${accentTextClass} shrink-0`} />
          <span className="truncate">
            {multiplierForCatalog > 0
              ? `${multiplierForCatalog.toLocaleString('it-IT')} × Articolo`
              : 'Moltiplica × Articolo'}
          </span>
        </button>
      </div>
    </div>
  );
};
