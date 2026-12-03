import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, Clock, Minus, Phone, Plus, RotateCcw, Scale, X } from 'lucide-react';
import type { DoughOption, ExtraTopping, MenuItem, MenuVariant } from '../types/pizzeria';
import {
  BRAND_PHONE,
  DOUGH_OPTIONS,
  EXTRA_TOPPINGS,
  MIN_WEIGHT_GRAMS,
  PANZEROTTO_EXTRAS,
  WEIGHT_OPTIONS_GRAMS,
  WEIGHT_STEP_GRAMS,
  formatEuro,
  formatMenuItemPrice,
  formatWeightLabel,
  isEveningWindowItem,
  isNextDayBookingItem,
} from '../data/menuData';
import {
  clearPizzaModalDraft,
  loadPizzaModalDraft,
  savePizzaModalDraft,
} from '../utils/orderDraftStorage';
import { AllergenInlineList } from './AllergenBadge';
import { MenuArtwork } from './MenuArtwork';

interface PizzaModalProps {
  item: MenuItem | null;
  tegliaOptions?: MenuItem[];
  extraToppings?: ExtraTopping[];
  panzerottoExtras?: ExtraTopping[];
  onClose: () => void;
  onAddToCart: (params: {
    menuItem: MenuItem;
    quantity: number;
    variantLabel?: string;
    baseUnitPrice?: number;
    dough?: DoughOption;
    removedIngredients: string[];
    extras: ExtraTopping[];
    itemNote?: string;
  }) => void;
}

function shortTegliaName(name: string): string {
  return name.replace(/^Teglia\s+/i, '').trim() || name;
}

export function PizzaModal({
  item,
  tegliaOptions = [],
  extraToppings = EXTRA_TOPPINGS,
  panzerottoExtras = PANZEROTTO_EXTRAS,
  onClose,
  onAddToCart,
}: PizzaModalProps) {
  const [selectedDough, setSelectedDough] = useState<DoughOption>(DOUGH_OPTIONS[0]);
  const [selectedVariant, setSelectedVariant] = useState<MenuVariant | null>(null);
  const [weightInput, setWeightInput] = useState<string>(String(MIN_WEIGHT_GRAMS));
  const [tegliaMode, setTegliaMode] = useState<'intera' | 'mista'>('intera');
  const [secondHalfTegliaId, setSecondHalfTegliaId] = useState<string | null>(null);
  const [removedIngredients, setRemovedIngredients] = useState<string[]>([]);
  const [selectedExtraIds, setSelectedExtraIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [itemNote, setItemNote] = useState('');

  const initializedItemIdRef = useRef<string | null>(null);
  const justHydratedRef = useRef<boolean>(false);

  const itemId = item?.id ?? null;

  useEffect(() => {
    if (!item || !itemId) {
      initializedItemIdRef.current = null;
      return;
    }

    // Only hydrate when opening the modal or switching to a different item.
    // Never reset local edits when background timers or menu sync update references.
    if (initializedItemIdRef.current === itemId) {
      return;
    }

    initializedItemIdRef.current = itemId;
    justHydratedRef.current = true;

    const draft = loadPizzaModalDraft(itemId);
    const defaultVariant =
      item.variants && item.variants.length > 0 ? item.variants[0] : null;
    const defaultOtherTeglia =
      tegliaOptions.find((t) => t.id !== itemId)?.id ?? null;

    if (draft) {
      const matchedDough =
        DOUGH_OPTIONS.find((d) => d.id === draft.doughId) ?? DOUGH_OPTIONS[0];
      const matchedVariant =
        draft.variantId && item.variants
          ? item.variants.find((v) => v.id === draft.variantId) ?? defaultVariant
          : defaultVariant;
      setSelectedDough(matchedDough);
      setSelectedVariant(matchedVariant);
      setWeightInput(draft.weightInput ?? String(MIN_WEIGHT_GRAMS));
      setTegliaMode(draft.tegliaMode === 'mista' ? 'mista' : 'intera');
      setSecondHalfTegliaId(draft.secondHalfTegliaId ?? defaultOtherTeglia);
      setRemovedIngredients(
        Array.isArray(draft.removedIngredients) ? draft.removedIngredients : []
      );
      setSelectedExtraIds(
        Array.isArray(draft.selectedExtraIds) ? draft.selectedExtraIds : []
      );
      setQuantity(
        typeof draft.quantity === 'number' && draft.quantity >= 1
          ? Math.min(20, draft.quantity)
          : 1
      );
      setItemNote(typeof draft.itemNote === 'string' ? draft.itemNote : '');
    } else {
      setSelectedDough(DOUGH_OPTIONS[0]);
      setSelectedVariant(defaultVariant);
      setWeightInput(String(MIN_WEIGHT_GRAMS));
      setTegliaMode('intera');
      setSecondHalfTegliaId(defaultOtherTeglia);
      setRemovedIngredients([]);
      setSelectedExtraIds([]);
      setQuantity(1);
      setItemNote('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  useEffect(() => {
    if (!itemId || initializedItemIdRef.current !== itemId) return;
    if (justHydratedRef.current) {
      justHydratedRef.current = false;
      return;
    }
    savePizzaModalDraft(itemId, {
      doughId: selectedDough.id,
      variantId: selectedVariant?.id ?? null,
      weightInput,
      tegliaMode,
      secondHalfTegliaId,
      removedIngredients,
      selectedExtraIds,
      quantity,
      itemNote,
    });
  }, [
    itemId,
    selectedDough,
    selectedVariant,
    weightInput,
    tegliaMode,
    secondHalfTegliaId,
    removedIngredients,
    selectedExtraIds,
    quantity,
    itemNote,
  ]);

  useEffect(() => {
    if (!itemId) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [itemId, onClose]);

  const otherTeglie = useMemo(
    () => (item ? tegliaOptions.filter((t) => t.id !== item.id) : []),
    [item, tegliaOptions]
  );

  const secondHalfTeglia = useMemo(
    () =>
      otherTeglie.find((t) => t.id === secondHalfTegliaId) ??
      otherTeglie[0] ??
      null,
    [otherTeglie, secondHalfTegliaId]
  );

  if (!item) return null;

  const baseList = item.baseIngredients ?? [];
  const hasVariants = Boolean(item.variants && item.variants.length > 0);
  const isWeightBased = item.priceUnit === 'kg';
  const isTeglia = item.category === 'Teglie Focaccia' && otherTeglie.length > 0;

  const isPizzaOrCalzone =
    item.category === 'Pizze Classiche' ||
    item.category === 'Pizze Speciali' ||
    item.category === 'Calzoni';

  const shouldShowDough =
    item.customizable && item.showDough !== false && isPizzaOrCalzone;

  const resolvedExtraGroup =
    item.extraGroup ??
    (isPizzaOrCalzone ||
    item.category === 'Teglie Focaccia' ||
    item.category === 'Focaccia Ripiena'
      ? 'pizza'
      : 'none');

  const requiresNextDay = isNextDayBookingItem(item);
  const isEveningOnly = isEveningWindowItem(item);

  const isTeglia40x60 =
    item.category === 'Teglie Focaccia' ||
    item.description.toLowerCase().includes('40x60') ||
    (item.highlight ?? '').toLowerCase().includes('40x60');
  const extrasMultiplier = isTeglia40x60 ? 2 : 1;

  const baseAvailableExtras: ExtraTopping[] = !item.customizable
    ? []
    : resolvedExtraGroup === 'panzerotto'
      ? panzerottoExtras
      : resolvedExtraGroup === 'pizza'
        ? extraToppings
        : [];

  const availableExtras: ExtraTopping[] =
    extrasMultiplier === 1
      ? baseAvailableExtras
      : baseAvailableExtras.map((extra) => ({
          ...extra,
          price: Math.round(extra.price * extrasMultiplier * 100) / 100,
        }));

  const selectedExtras: ExtraTopping[] = availableExtras.filter((extra) =>
    selectedExtraIds.includes(extra.id)
  );

  const toggleBaseIngredient = (ingredient: string) => {
    setRemovedIngredients((prev) =>
      prev.includes(ingredient)
        ? prev.filter((i) => i !== ingredient)
        : [...prev, ingredient]
    );
  };

  const toggleExtra = (extra: ExtraTopping) => {
    setSelectedExtraIds((prev) =>
      prev.includes(extra.id)
        ? prev.filter((id) => id !== extra.id)
        : [...prev, extra.id]
    );
  };

  const handleResetItemDraft = () => {
    clearPizzaModalDraft(item.id);
    setSelectedDough(DOUGH_OPTIONS[0]);
    setSelectedVariant(
      item.variants && item.variants.length > 0 ? item.variants[0] : null
    );
    setWeightInput(String(MIN_WEIGHT_GRAMS));
    setTegliaMode('intera');
    setSecondHalfTegliaId(otherTeglie[0]?.id ?? null);
    setRemovedIngredients([]);
    setSelectedExtraIds([]);
    setQuantity(1);
    setItemNote('');
  };

  const parsedWeightGrams = Number(weightInput.trim());
  const isWeightValid =
    !isWeightBased ||
    (Number.isInteger(parsedWeightGrams) &&
      parsedWeightGrams >= MIN_WEIGHT_GRAMS &&
      parsedWeightGrams % WEIGHT_STEP_GRAMS === 0);

  const effectiveWeightGrams =
    Number.isFinite(parsedWeightGrams) && parsedWeightGrams > 0 ? parsedWeightGrams : 0;

  const isMixedTeglia = isTeglia && tegliaMode === 'mista' && secondHalfTeglia !== null;

  const baseUnitPrice = hasVariants && selectedVariant
    ? selectedVariant.price
    : isWeightBased
      ? Math.round(((item.price * effectiveWeightGrams) / 1000) * 100) / 100
      : isMixedTeglia && secondHalfTeglia
        ? Math.round(((item.price + secondHalfTeglia.price) / 2) * 100) / 100
        : item.price;

  const variantLabel = hasVariants && selectedVariant
    ? selectedVariant.label
    : isWeightBased && isWeightValid
      ? formatWeightLabel(parsedWeightGrams)
      : isMixedTeglia && secondHalfTeglia
        ? `40x60 Mista: 1/2 ${shortTegliaName(item.name)} + 1/2 ${shortTegliaName(secondHalfTeglia.name)}`
        : item.category === 'Teglie Focaccia'
          ? '40x60 Intera'
          : undefined;

  const doughDelta = shouldShowDough ? selectedDough.priceDelta : 0;
  const extrasTotal = availableExtras.length > 0
    ? selectedExtras.reduce((sum, extra) => sum + extra.price, 0)
    : 0;
  const unitPrice = baseUnitPrice + doughDelta + extrasTotal;
  const totalLinePrice = unitPrice * quantity;

  const showBaseRemoval = item.customizable && baseList.length > 0 && !isMixedTeglia;

  let sectionStep = 1;
  const tegliaStep = isTeglia ? sectionStep++ : 0;
  const variantStep = hasVariants ? sectionStep++ : 0;
  const weightStep = isWeightBased ? sectionStep++ : 0;
  const doughStep = shouldShowDough ? sectionStep++ : 0;
  const baseStep = showBaseRemoval ? sectionStep++ : 0;
  const extrasStep = availableExtras.length > 0 ? sectionStep++ : 0;

  const hasCustomizations =
    removedIngredients.length > 0 ||
    selectedExtraIds.length > 0 ||
    itemNote.trim().length > 0 ||
    quantity > 1;

  const handleConfirm = () => {
    if (!isWeightValid) return;
    onAddToCart({
      menuItem: item,
      quantity,
      variantLabel,
      baseUnitPrice,
      dough: shouldShowDough ? selectedDough : undefined,
      removedIngredients: showBaseRemoval ? removedIngredients : [],
      extras: availableExtras.length > 0 ? selectedExtras : [],
      itemNote: itemNote.trim() || undefined,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-zinc-950/50 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pizza-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full sm:max-w-2xl max-h-[92vh] sm:rounded-xl rounded-t-xl border border-zinc-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-zinc-200 bg-white">
          <div className="min-w-0">
            <p className="text-xs text-zinc-500 mb-0.5">
              {item.category}
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatMenuItemPrice(item)}</span>
            </p>
            <h2 id="pizza-modal-title" className="font-display text-xl sm:text-2xl font-semibold text-zinc-900 truncate">
              {item.name}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hasCustomizations && (
              <button
                type="button"
                onClick={handleResetItemDraft}
                title="Ripristina modifiche di questo articolo"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-xs font-medium text-zinc-700 transition-colors focus-visible:outline-2 focus-visible:outline-red-700"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Ripristina</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Chiudi scheda prodotto"
              className="p-2 min-w-[40px] min-h-[40px] rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors flex items-center justify-center shrink-0 focus-visible:outline-2 focus-visible:outline-red-700"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto flex-1 min-h-0 px-5 py-5 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-start">
            <div className="sm:col-span-5 rounded-lg overflow-hidden border border-zinc-200">
              <MenuArtwork
                src={item.image}
                alt={item.name}
                category={item.category}
                motif={item.motif}
                itemName={item.name}
              />
            </div>
            <div className="sm:col-span-7 space-y-3">
              <p className="text-sm text-zinc-700 leading-relaxed">{item.description}</p>
              {requiresNextDay && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                  <Calendar className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
                  <span>
                    <strong>Prenotazione dal giorno successivo:</strong> questo articolo si prenota con ritiro a partire da domani.
                  </span>
                </div>
              )}
              {isEveningOnly && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                  <Clock className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p>
                      <strong>Prenotabile dalle 19:00 alle 23:00.</strong> Se ordini per la stessa giornata è richiesta conferma telefonica al{' '}
                      <a
                        href={`tel:+39${BRAND_PHONE}`}
                        className="inline-flex items-center gap-1 font-mono font-bold text-red-700 hover:underline"
                      >
                        <Phone className="w-3 h-3" />
                        <span>{BRAND_PHONE}</span>
                      </a>
                      .
                    </p>
                  </div>
                </div>
              )}
              <div className="pt-1">
                <p className="text-xs font-medium text-zinc-500 mb-1.5">Allergeni dichiarati</p>
                <AllergenInlineList allergens={item.allergens} />
              </div>
            </div>
          </div>

          {/* Teglia 40x60: Intera o Mista (2 varianti) */}
          {isTeglia && (
            <section aria-labelledby="teglia-mode-heading" className="space-y-3 pt-2 border-t border-zinc-200">
              <div className="flex items-baseline justify-between gap-2">
                <h3 id="teglia-mode-heading" className="text-sm font-semibold text-zinc-900">
                  {tegliaStep}. Teglia 40x60 cm · Intera o Mista
                </h3>
                <span className="text-xs text-zinc-500">Fino a 2 varianti</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setTegliaMode('intera')}
                  aria-pressed={tegliaMode === 'intera'}
                  className={`p-3 rounded-lg border text-left transition-colors flex flex-col justify-between gap-1 focus-visible:outline-2 focus-visible:outline-red-700 ${
                    tegliaMode === 'intera'
                      ? 'border-red-700 bg-red-50/40 ring-1 ring-red-700'
                      : 'border-zinc-200 bg-white hover:border-zinc-300'
                  }`}
                >
                  <span className="text-sm font-semibold text-zinc-900">Intera (1 gusto)</span>
                  <span className="font-mono text-xs font-medium text-zinc-700 tabular-nums">
                    {formatEuro(item.price)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTegliaMode('mista');
                    if (!secondHalfTeglia && otherTeglie.length > 0) {
                      setSecondHalfTegliaId(otherTeglie[0].id);
                    }
                  }}
                  aria-pressed={tegliaMode === 'mista'}
                  className={`p-3 rounded-lg border text-left transition-colors flex flex-col justify-between gap-1 focus-visible:outline-2 focus-visible:outline-red-700 ${
                    tegliaMode === 'mista'
                      ? 'border-red-700 bg-red-50/40 ring-1 ring-red-700'
                      : 'border-zinc-200 bg-white hover:border-zinc-300'
                  }`}
                >
                  <span className="text-sm font-semibold text-zinc-900">Mista (2 varianti)</span>
                  <span className="text-xs text-zinc-600">1/2 + 1/2 a scelta</span>
                </button>
              </div>

              {tegliaMode === 'mista' && (
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-600">
                      1ª metà:{' '}
                      <strong className="text-zinc-900">{shortTegliaName(item.name)}</strong>
                    </span>
                    <span className="font-mono text-zinc-700 tabular-nums">
                      {formatEuro(item.price)}
                    </span>
                  </div>

                  <p className="text-xs font-semibold text-zinc-800">
                    Scegli la 2ª metà della teglia 40x60:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {otherTeglie.map((opt) => {
                      const active = secondHalfTeglia?.id === opt.id;
                      const mixedPrice = Math.round(((item.price + opt.price) / 2) * 100) / 100;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSecondHalfTegliaId(opt.id)}
                          aria-pressed={active}
                          className={`px-3 py-2.5 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 focus-visible:outline-2 focus-visible:outline-red-700 ${
                            active
                              ? 'border-red-700 bg-white ring-1 ring-red-700 text-zinc-900'
                              : 'border-zinc-200 bg-white hover:border-zinc-300 text-zinc-800'
                          }`}
                        >
                          <span className="text-xs sm:text-sm font-semibold truncate">
                            + 1/2 {shortTegliaName(opt.name)}
                          </span>
                          <span className="font-mono text-xs font-semibold text-zinc-900 tabular-nums shrink-0">
                            {formatEuro(mixedPrice)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Variants (e.g., Patatine Piccola / Grande) */}
          {hasVariants && item.variants && (
            <section aria-labelledby="variant-heading" className="space-y-3 pt-2 border-t border-zinc-200">
              <div className="flex items-baseline justify-between">
                <h3 id="variant-heading" className="text-sm font-semibold text-zinc-900">
                  {variantStep}. Scegli formato
                </h3>
                <span className="text-xs text-zinc-500">Obbligatorio</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {item.variants.map((variant) => {
                  const isSelected = selectedVariant?.id === variant.id;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => setSelectedVariant(variant)}
                      className={`p-3.5 rounded-lg border text-left transition-colors flex items-center justify-between gap-3 focus-visible:outline-2 focus-visible:outline-red-700 ${
                        isSelected
                          ? 'border-red-700 bg-red-50/40 ring-1 ring-red-700'
                          : 'border-zinc-200 bg-white hover:border-zinc-300'
                      }`}
                    >
                      <span className="text-sm font-semibold text-zinc-900">{variant.label}</span>
                      <span className="font-mono text-sm font-semibold text-zinc-900 tabular-nums">
                        {formatEuro(variant.price)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Weight Selector (manual input + presets, min 250 g and multiples) */}
          {isWeightBased && (
            <section aria-labelledby="weight-heading" className="space-y-3 pt-2 border-t border-zinc-200">
              <div className="flex items-baseline justify-between gap-2">
                <h3 id="weight-heading" className="inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
                  <Scale className="w-4 h-4 text-red-700 shrink-0" />
                  <span>{weightStep}. Quantità in grammi (min. 250 g e multipli)</span>
                </h3>
                <span className="text-xs font-mono text-zinc-500 tabular-nums">
                  {formatEuro(item.price)} / kg
                </span>
              </div>

              {/* Manual Input + Stepper (-250 g / +250 g) */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const current = isWeightValid ? parsedWeightGrams : MIN_WEIGHT_GRAMS;
                    const next = Math.max(MIN_WEIGHT_GRAMS, current - WEIGHT_STEP_GRAMS);
                    setWeightInput(String(next));
                  }}
                  className="px-3 py-2.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-xs font-mono font-semibold text-zinc-800 transition-colors whitespace-nowrap"
                >
                  -250 g
                </button>

                <div className="relative flex-1 min-w-[150px]">
                  <input
                    id="weight-grams-input"
                    type="number"
                    inputMode="numeric"
                    min={MIN_WEIGHT_GRAMS}
                    step={WEIGHT_STEP_GRAMS}
                    value={weightInput}
                    onChange={(e) => setWeightInput(e.target.value)}
                    aria-label="Inserisci peso in grammi a multipli di 250"
                    placeholder="Es. 250, 500, 750..."
                    className={`w-full rounded-lg border bg-white pl-3.5 pr-10 py-2.5 text-sm font-mono font-semibold text-zinc-900 focus:outline-none focus:ring-1 ${
                      isWeightValid
                        ? 'border-zinc-300 focus:border-red-700 focus:ring-red-700'
                        : 'border-red-500 focus:border-red-700 focus:ring-red-700'
                    }`}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono font-medium text-zinc-500 pointer-events-none">
                    g
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const current =
                      Number.isInteger(parsedWeightGrams) && parsedWeightGrams >= MIN_WEIGHT_GRAMS
                        ? Math.floor(parsedWeightGrams / WEIGHT_STEP_GRAMS) * WEIGHT_STEP_GRAMS
                        : 0;
                    const next = Math.max(MIN_WEIGHT_GRAMS, current + WEIGHT_STEP_GRAMS);
                    setWeightInput(String(next));
                  }}
                  className="px-3 py-2.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-xs font-mono font-semibold text-zinc-800 transition-colors whitespace-nowrap"
                >
                  +250 g
                </button>
              </div>

              {!isWeightValid && (
                <p className="text-xs font-medium text-red-700" role="alert">
                  Inserisci una quantità valida a partire da 250 g e multipli di 250 g (es. 250, 500, 750, 1000, 1250).
                </p>
              )}

              {/* Quick Multiples Presets */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {WEIGHT_OPTIONS_GRAMS.map((grams) => {
                  const isSelected = isWeightValid && parsedWeightGrams === grams;
                  const weightPrice = Math.round(((item.price * grams) / 1000) * 100) / 100;
                  return (
                    <button
                      key={grams}
                      type="button"
                      onClick={() => setWeightInput(String(grams))}
                      aria-pressed={isSelected}
                      className={`p-2 rounded-lg border text-center transition-colors flex flex-col items-center justify-center gap-0.5 focus-visible:outline-2 focus-visible:outline-red-700 ${
                        isSelected
                          ? 'border-red-700 bg-red-50/50 ring-1 ring-red-700 text-zinc-900'
                          : 'border-zinc-200 bg-white hover:border-zinc-300 text-zinc-800'
                      }`}
                    >
                      <span className="text-xs font-bold">{formatWeightLabel(grams)}</span>
                      <span className="font-mono text-[11px] font-medium text-zinc-600 tabular-nums">
                        {formatEuro(weightPrice)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {item.customizable && (
            <>
              {/* Dough Selection (only for Pizzas/Calzoni) */}
              {shouldShowDough && (
                <section aria-labelledby="dough-heading" className="space-y-3 pt-2 border-t border-zinc-200">
                  <div className="flex items-baseline justify-between">
                    <h3 id="dough-heading" className="text-sm font-semibold text-zinc-900">
                      {doughStep}. Impasto
                    </h3>
                    <span className="text-xs text-zinc-500">Incluso</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5">
                    {DOUGH_OPTIONS.map((dough) => {
                      const isSelected = selectedDough.id === dough.id;
                      return (
                        <button
                          key={dough.id}
                          type="button"
                          onClick={() => setSelectedDough(dough)}
                          className={`text-left p-3 rounded-lg border transition-colors min-h-[44px] flex flex-col justify-between gap-1 focus-visible:outline-2 focus-visible:outline-red-700 ${
                            isSelected
                              ? 'border-red-700 bg-red-50/40 ring-1 ring-red-700'
                              : 'border-zinc-200 bg-white hover:border-zinc-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 w-full">
                            <span className="text-sm font-semibold text-zinc-900">{dough.name}</span>
                            <span className="font-mono text-xs font-medium text-zinc-700 tabular-nums shrink-0">
                              Incluso
                            </span>
                          </div>
                          <p className="text-xs text-zinc-500 leading-snug">{dough.description}</p>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Remove Base Ingredients */}
              {showBaseRemoval && (
                <section aria-labelledby="base-ingredients-heading" className="space-y-3 pt-2 border-t border-zinc-200">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 id="base-ingredients-heading" className="text-sm font-semibold text-zinc-900">
                      {baseStep}. Ingredienti di base (clicca per togliere)
                    </h3>
                    <span className="text-xs text-zinc-500">Facoltativo</span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {baseList.map((ing) => {
                      const isRemoved = removedIngredients.includes(ing);
                      return (
                        <button
                          key={ing}
                          type="button"
                          onClick={() => toggleBaseIngredient(ing)}
                          aria-pressed={isRemoved}
                          className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-red-700 ${
                            isRemoved
                              ? 'border-red-700 bg-red-50 text-red-800'
                              : 'border-zinc-300 bg-white text-zinc-800 hover:border-zinc-400'
                          }`}
                        >
                          {isRemoved ? (
                            <>
                              <X className="w-3.5 h-3.5 text-red-700 shrink-0" />
                              <span className="line-through">{ing}</span>
                              <span className="uppercase text-[10px] font-bold text-red-700 ml-0.5">
                                Senza
                              </span>
                            </>
                          ) : (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                              <span>{ing}</span>
                            </>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {removedIngredients.length > 0 && (
                    <p className="text-xs font-semibold text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                      SENZA: {removedIngredients.join(', ')}
                    </p>
                  )}
                </section>
              )}

              {/* Extra Toppings (Pizza extras or Panzerotto extras) */}
              {availableExtras.length > 0 && (
                <section aria-labelledby="extras-heading" className="space-y-3 pt-2 border-t border-zinc-200">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 id="extras-heading" className="text-sm font-semibold text-zinc-900">
                      {extrasStep}. Aggiungi ingredienti extra
                    </h3>
                    <span className="text-xs text-zinc-500">
                      {isTeglia40x60
                        ? 'Facoltativo · Tariffa doppia 40x60'
                        : 'Facoltativo'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {availableExtras.map((extra) => {
                      const checked = selectedExtras.some((e) => e.id === extra.id);
                      return (
                        <button
                          key={extra.id}
                          type="button"
                          onClick={() => toggleExtra(extra)}
                          aria-pressed={checked}
                          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 min-h-[44px] rounded-lg border text-left transition-colors focus-visible:outline-2 focus-visible:outline-red-700 ${
                            checked
                              ? 'border-red-700 bg-red-50/40'
                              : 'border-zinc-200 bg-white hover:border-zinc-300'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                                checked
                                  ? 'bg-red-700 border-red-700 text-white'
                                  : 'border-zinc-300 bg-white'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" strokeWidth={2.5} />}
                            </span>
                            <span className="text-sm sm:text-base font-bold uppercase tracking-wide text-zinc-900 leading-snug">
                              {extra.name}
                            </span>
                          </div>
                          <span className="font-mono text-xs font-semibold text-zinc-700 tabular-nums shrink-0">
                            +{formatEuro(extra.price)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}

          {/* Item-specific Kitchen Note */}
          <div className="pt-2 border-t border-zinc-200 space-y-2">
            <label htmlFor="item-note" className="block text-sm font-semibold text-zinc-900">
              Note per questo piatto
            </label>
            <input
              id="item-note"
              type="text"
              value={itemNote}
              onChange={(e) => setItemNote(e.target.value)}
              placeholder={
                item.category === 'Fritti'
                  ? 'Es. Ben caldi, senza sale, in vaschetta separata...'
                  : 'Es. Ben cotta, tagliata in 8 spicchi...'
              }
              maxLength={120}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-red-700 focus:outline-none focus:ring-1 focus:ring-red-700"
            />
          </div>
        </div>

        {/* Footer CTA */}
        <div className="px-5 py-4 border-t border-zinc-200 bg-zinc-50 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center border border-zinc-300 rounded-lg bg-white">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="Riduci quantità"
              className="w-11 h-11 flex items-center justify-center text-zinc-700 hover:bg-zinc-100 rounded-l-lg transition-colors"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-10 text-center font-mono text-sm font-semibold text-zinc-900 tabular-nums">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(20, q + 1))}
              aria-label="Aumenta quantità"
              className="w-11 h-11 flex items-center justify-center text-zinc-700 hover:bg-zinc-100 rounded-r-lg transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleConfirm}
            disabled={!isWeightValid}
            className="flex-1 sm:flex-initial min-w-[220px] px-6 py-3 rounded-lg bg-red-700 hover:bg-red-800 disabled:bg-zinc-300 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors flex items-center justify-between gap-4 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
          >
            <span>Aggiungi alla comanda</span>
            <span className="font-mono tabular-nums">
              {isWeightValid ? formatEuro(totalLinePrice) : '—'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
