import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Minus, Plus, Trash2, X } from 'lucide-react';
import type {
  CartItem,
  DeliveryMode,
  ExtraTopping,
  MenuItem,
  OrderReceipt,
  OrderStatus,
} from '../types/pizzeria';
import {
  MIN_WEIGHT_GRAMS,
  WEIGHT_OPTIONS_GRAMS,
  WEIGHT_STEP_GRAMS,
  formatEuro,
  formatWeightLabel,
  generateQuarterHourSlots,
} from '../data/menuData';
import {
  clearAllOrderEditorItemDrafts,
  loadOrderEditorItemDraft,
  saveOrderEditorItemDraft,
} from '../utils/orderDraftStorage';
import { ensureLoyaltyTokenForAmount } from '../services/loyaltyQrService';

interface OrderEditorModalProps {
  isOpen: boolean;
  order: OrderReceipt | null;
  menuItems: MenuItem[];
  extraToppings: ExtraTopping[];
  panzerottoExtras: ExtraTopping[];
  hidePrices?: boolean;
  onClose: () => void;
  onSaveOrder: (order: OrderReceipt) => void;
}

function getLocalIsoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatPickupLabel(isoDate: string): string {
  if (!isoDate) return '';
  if (isoDate === getLocalIsoDate(0)) {
    const [, m, d] = isoDate.split('-');
    return `Oggi (${d}/${m})`;
  }
  if (isoDate === getLocalIsoDate(1)) {
    const [, m, d] = isoDate.split('-');
    return `Domani (${d}/${m})`;
  }
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDate;
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function OrderEditorModal({
  isOpen,
  order,
  menuItems,
  extraToppings,
  panzerottoExtras,
  hidePrices = false,
  onClose,
  onSaveOrder,
}: OrderEditorModalProps) {
  const visibleMenu = useMemo(
    () => menuItems.filter((item) => !item.hidden),
    [menuItems]
  );

  const [items, setItems] = useState<CartItem[]>([]);
  const [status, setStatus] = useState<OrderStatus>('nuova');
  const [pickupDateIso, setPickupDateIso] = useState<string>(getLocalIsoDate(0));
  const [pickupTime, setPickupTime] = useState<string>('20:00');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('asporto');
  const [tableNumberInput, setTableNumberInput] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [kitchenNotes, setKitchenNotes] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Quick product adder state
  const [menuSearchFilter, setMenuSearchFilter] = useState<string>('');
  const [selectedMenuId, setSelectedMenuId] = useState<string>('');
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [weightGrams, setWeightGrams] = useState<number>(MIN_WEIGHT_GRAMS);
  const [newRemovedIngredients, setNewRemovedIngredients] = useState<string[]>([]);
  const [selectedExtraIds, setSelectedExtraIds] = useState<string[]>([]);
  const [newQty, setNewQty] = useState<number>(1);
  const [newItemNote, setNewItemNote] = useState<string>('');

  const initializedSessionKeyRef = useRef<string | null>(null);
  const justHydratedItemRef = useRef<boolean>(false);

  const allSlots = useMemo(() => generateQuarterHourSlots(11, 30, 23, 0), []);
  const todayIso = getLocalIsoDate(0);
  const isToday = pickupDateIso === todayIso;
  const sessionKey = isOpen ? (order?.id ?? '__new__') : null;

  useEffect(() => {
    if (!isOpen || !sessionKey) {
      initializedSessionKeyRef.current = null;
      return;
    }

    // Only hydrate when the editor opens or switches to a different order.
    // Background menu/order updates must NEVER reset current edits.
    if (initializedSessionKeyRef.current === sessionKey) {
      return;
    }
    initializedSessionKeyRef.current = sessionKey;

    if (order) {
      setItems(order.items);
      setStatus(order.status);
      setPickupDateIso(order.pickupDateIso || getLocalIsoDate(0));
      setPickupTime(order.pickupTime || '20:00');
      setDeliveryMode(order.deliveryMode === 'tavolo' ? 'tavolo' : 'asporto');
      setTableNumberInput(order.tableNumber ? String(order.tableNumber) : '');
      setCustomerName(order.customerName || '');
      setCustomerPhone(order.customerPhone || '');
      setKitchenNotes(order.kitchenNotes || '');
    } else {
      setItems([]);
      setStatus('nuova');
      setPickupDateIso(getLocalIsoDate(0));
      setPickupTime('20:00');
      setDeliveryMode('asporto');
      setTableNumberInput('');
      setCustomerName('');
      setCustomerPhone('');
      setKitchenNotes('');
    }
    setErrorMsg('');

    const defaultItem = visibleMenu[0];
    setMenuSearchFilter('');
    if (defaultItem) {
      const itemDraft = loadOrderEditorItemDraft(defaultItem.id);
      justHydratedItemRef.current = true;
      setSelectedMenuId(defaultItem.id);
      setSelectedVariantId(
        itemDraft?.variantId ?? defaultItem.variants?.[0]?.id ?? ''
      );
      setWeightGrams(itemDraft?.weightGrams ?? MIN_WEIGHT_GRAMS);
      setNewRemovedIngredients(itemDraft?.removedIngredients ?? []);
      setSelectedExtraIds(itemDraft?.selectedExtraIds ?? []);
      setNewQty(itemDraft?.quantity ?? 1);
      setNewItemNote(itemDraft?.itemNote ?? '');
    } else {
      setSelectedMenuId('');
      setSelectedVariantId('');
      setWeightGrams(MIN_WEIGHT_GRAMS);
      setNewRemovedIngredients([]);
      setSelectedExtraIds([]);
      setNewQty(1);
      setNewItemNote('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, sessionKey]);

  useEffect(() => {
    if (!isToday && deliveryMode === 'tavolo') {
      setDeliveryMode('asporto');
      setTableNumberInput('');
    }
  }, [isToday, deliveryMode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const filteredPickerMenu = useMemo(() => {
    const q = menuSearchFilter.trim().toLowerCase();
    if (!q) return visibleMenu;
    return visibleMenu.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
    );
  }, [visibleMenu, menuSearchFilter]);

  const activeMenuItem = useMemo(
    () =>
      filteredPickerMenu.find((m) => m.id === selectedMenuId) ??
      filteredPickerMenu[0] ??
      visibleMenu.find((m) => m.id === selectedMenuId) ??
      visibleMenu[0] ??
      null,
    [filteredPickerMenu, visibleMenu, selectedMenuId]
  );

  const availableExtrasForItem = useMemo(() => {
    if (!activeMenuItem || !activeMenuItem.customizable) return [];
    const group =
      activeMenuItem.extraGroup ??
      (activeMenuItem.category === 'Pizze Classiche' ||
      activeMenuItem.category === 'Pizze Speciali' ||
      activeMenuItem.category === 'Calzoni' ||
      activeMenuItem.category === 'Teglie Focaccia' ||
      activeMenuItem.category === 'Focaccia Ripiena'
        ? 'pizza'
        : 'none');
    if (group === 'none') return [];
    const base = group === 'panzerotto' ? panzerottoExtras : extraToppings;
    const isTeglia40x60 =
      activeMenuItem.category === 'Teglie Focaccia' ||
      activeMenuItem.description.toLowerCase().includes('40x60') ||
      (activeMenuItem.highlight ?? '').toLowerCase().includes('40x60');
    if (!isTeglia40x60) return base;
    return base.map((ex) => ({
      ...ex,
      price: Math.round(ex.price * 2 * 100) / 100,
    }));
  }, [activeMenuItem, extraToppings, panzerottoExtras]);

  useEffect(() => {
    if (!isOpen || !activeMenuItem) return;
    if (justHydratedItemRef.current) {
      justHydratedItemRef.current = false;
      return;
    }
    saveOrderEditorItemDraft(activeMenuItem.id, {
      variantId: selectedVariantId,
      weightGrams,
      removedIngredients: newRemovedIngredients,
      selectedExtraIds,
      quantity: newQty,
      itemNote: newItemNote,
    });
  }, [
    isOpen,
    activeMenuItem,
    selectedVariantId,
    weightGrams,
    newRemovedIngredients,
    selectedExtraIds,
    newQty,
    newItemNote,
  ]);

  if (!isOpen) return null;

  const effectiveDeliveryMode: DeliveryMode = isToday ? deliveryMode : 'asporto';

  const handleSelectMenuItem = (id: string) => {
    justHydratedItemRef.current = true;
    setSelectedMenuId(id);
    const found = visibleMenu.find((m) => m.id === id);
    const saved = loadOrderEditorItemDraft(id);
    setSelectedVariantId(saved?.variantId ?? found?.variants?.[0]?.id ?? '');
    setWeightGrams(saved?.weightGrams ?? MIN_WEIGHT_GRAMS);
    setNewRemovedIngredients(saved?.removedIngredients ?? []);
    setSelectedExtraIds(saved?.selectedExtraIds ?? []);
    setNewQty(saved?.quantity ?? 1);
    setNewItemNote(saved?.itemNote ?? '');
  };

  const handleAddArticle = () => {
    if (!activeMenuItem) return;

    const variant = activeMenuItem.variants?.find((v) => v.id === selectedVariantId);
    const isWeight = activeMenuItem.priceUnit === 'kg';
    const basePrice = variant
      ? variant.price
      : isWeight
        ? Math.round(((activeMenuItem.price * weightGrams) / 1000) * 100) / 100
        : activeMenuItem.price;

    const variantLabel = variant
      ? variant.label
      : isWeight
        ? formatWeightLabel(weightGrams)
        : activeMenuItem.category === 'Teglie Focaccia'
          ? '40x60 Intera'
          : undefined;

    const baseListForActive = activeMenuItem.baseIngredients ?? [];
    const chosenRemoved = activeMenuItem.customizable
      ? newRemovedIngredients.filter((ing) => baseListForActive.includes(ing))
      : [];
    const chosenExtras = availableExtrasForItem.filter((ex) =>
      selectedExtraIds.includes(ex.id)
    );
    const extrasDelta = chosenExtras.reduce((sum, ex) => sum + ex.price, 0);
    const unitPrice = Math.round((basePrice + extrasDelta) * 100) / 100;

    const removedKey = [...chosenRemoved].sort().join(',');
    const extrasKey = chosenExtras.map((e) => e.id).sort().join(',');
    const noteClean = newItemNote.trim() || undefined;
    const signature = `${activeMenuItem.id}|${variantLabel ?? ''}|none|${removedKey}|${extrasKey}|${noteClean ?? ''}|${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const nextItem: CartItem = {
      cartItemId: signature,
      menuItem: activeMenuItem,
      quantity: Math.max(1, newQty),
      variantLabel,
      removedIngredients: chosenRemoved,
      extras: chosenExtras,
      itemNote: noteClean,
      unitPrice,
    };

    setItems((prev) => [...prev, nextItem]);
    setErrorMsg('');
  };

  const handleUpdateItemQty = (cartItemId: string, delta: number) => {
    setItems((prev) =>
      prev
        .map((item) =>
          item.cartItemId === cartItemId
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleRemoveItem = (cartItemId: string) => {
    setItems((prev) => prev.filter((item) => item.cartItemId !== cartItemId));
  };

  const computedTotal = items.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) {
      setErrorMsg('Aggiungi almeno un articolo alla comanda prima di salvare.');
      return;
    }

    let parsedTable: number | undefined;
    if (effectiveDeliveryMode === 'tavolo') {
      const trimmed = tableNumberInput.trim();
      if (trimmed) {
        const num = Number(trimmed);
        if (!Number.isInteger(num) || num < 1 || num > 16) {
          setErrorMsg('Il numero tavolo deve essere compreso tra 1 e 16.');
          return;
        }
        parsedTable = num;
      } else {
        setErrorMsg('Inserisci il numero del tavolo (1–16) o scegli Asporto.');
        return;
      }
    }

    const now = new Date();
    const cleanSubtotal = Math.round(computedTotal * 100) / 100;
    const ensuredLoyalty =
      status !== 'annullata'
        ? ensureLoyaltyTokenForAmount(order?.loyaltyQrToken, 'comanda', cleanSubtotal)
        : { token: undefined, points: 0 };

    const nextOrder: OrderReceipt = order
      ? {
          ...order,
          status,
          stationStatuses: {
            pizzeria: status,
            friggitrice: status,
          },
          removedStations: [],
          items,
          deliveryMode: effectiveDeliveryMode,
          tableNumber: parsedTable,
          pickupDateIso,
          pickupDate: formatPickupLabel(pickupDateIso),
          pickupTime: pickupTime.trim() || '20:00',
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          kitchenNotes: kitchenNotes.trim(),
          subtotal: cleanSubtotal,
          total: cleanSubtotal,
          loyaltyQrToken: ensuredLoyalty.token,
          loyaltyPoints: ensuredLoyalty.points > 0 ? ensuredLoyalty.points : undefined,
        }
      : {
          id: generateUuid(),
          orderNumber: String(Math.floor(1000 + Math.random() * 9000)),
          createdAtIso: now.toISOString(),
          dateLabel: now.toLocaleDateString('it-IT', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
          }),
          timestamp: now.toLocaleTimeString('it-IT', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          status,
          stationStatuses: {
            pizzeria: status,
            friggitrice: status,
          },
          items,
          deliveryMode: effectiveDeliveryMode,
          tableNumber: parsedTable,
          deliveryFee: 0,
          pickupDateIso,
          pickupDate: formatPickupLabel(pickupDateIso),
          pickupTime: pickupTime.trim() || '20:00',
          kitchenNotes: kitchenNotes.trim(),
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerAddress: '',
          subtotal: cleanSubtotal,
          total: cleanSubtotal,
          loyaltyQrToken: ensuredLoyalty.token,
          loyaltyPoints: ensuredLoyalty.points > 0 ? ensuredLoyalty.points : undefined,
        };

    clearAllOrderEditorItemDrafts();
    onSaveOrder(nextOrder);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-zinc-950/60 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-editor-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white w-full sm:max-w-3xl max-h-[92vh] sm:rounded-xl rounded-t-xl border border-zinc-200 shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between gap-3 bg-zinc-50">
          <div>
            <h2 id="order-editor-title" className="font-display text-lg font-semibold text-zinc-900">
              {order ? `Modifica Comanda #${order.orderNumber}` : 'Nuova Comanda Rapida'}
            </h2>
            <p className="text-xs text-zinc-500">
              Modifica articoli, quantità, orario, tavolo o aggiungi piatti con sincronizzazione immediata
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi editor comanda"
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/70 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 min-h-0 p-5 space-y-5">
          {/* Row 1: Date, Time, Status, Service */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-zinc-700">Giorno ritiro</label>
              <input
                type="date"
                value={pickupDateIso}
                onChange={(e) => setPickupDateIso(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-mono text-zinc-900 focus:border-red-700 focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-zinc-700">Orario ritiro</label>
              <select
                value={allSlots.includes(pickupTime) ? pickupTime : ''}
                onChange={(e) => {
                  if (e.target.value) setPickupTime(e.target.value);
                }}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-mono text-zinc-900 focus:border-red-700 focus:outline-none"
              >
                {!allSlots.includes(pickupTime) && pickupTime && (
                  <option value="">{pickupTime}</option>
                )}
                {allSlots.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-zinc-700">Servizio</label>
              {isToday ? (
                <select
                  value={deliveryMode}
                  onChange={(e) => setDeliveryMode(e.target.value as DeliveryMode)}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-900 focus:border-red-700 focus:outline-none"
                >
                  <option value="asporto">Asporto</option>
                  <option value="tavolo">Tavolo</option>
                </select>
              ) : (
                <div className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-700">
                  Asporto (automatico)
                </div>
              )}
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-zinc-700">Stato</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as OrderStatus)}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-900 focus:border-red-700 focus:outline-none"
              >
                <option value="nuova">Nuova</option>
                <option value="in_preparazione">In preparazione</option>
                <option value="completata">Completata</option>
                <option value="annullata">Annullata</option>
              </select>
            </div>
          </div>

          {isToday && deliveryMode === 'tavolo' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-zinc-700">
                Numero Tavolo (1–16) *
              </label>
              <input
                type="number"
                min={1}
                max={16}
                value={tableNumberInput}
                onChange={(e) => setTableNumberInput(e.target.value)}
                placeholder="Es. 5"
                className="w-full sm:w-40 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-mono text-zinc-900 focus:border-red-700 focus:outline-none"
              />
            </div>
          )}

          {/* Row 2: Customer info & notes */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-zinc-700">Nome cliente</label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Nome cliente"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-red-700 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-zinc-700">Telefono</label>
              <input
                type="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="Telefono"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-mono text-zinc-900 focus:border-red-700 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-zinc-700">Note cucina</label>
              <input
                type="text"
                value={kitchenNotes}
                onChange={(e) => setKitchenNotes(e.target.value)}
                placeholder="Es. Ben cotte, taglio in 8..."
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-red-700 focus:outline-none"
              />
            </div>
          </div>

          {/* Current Items in Order */}
          <div className="space-y-2 pt-2 border-t border-zinc-200">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-900">
                Articoli nella comanda ({items.reduce((s, i) => s + i.quantity, 0)})
              </h3>
              {!hidePrices && (
                <span className="font-mono text-sm font-bold text-zinc-900 tabular-nums">
                  Totale: {formatEuro(computedTotal)}
                </span>
              )}
            </div>

            {items.length === 0 ? (
              <p className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-4 py-4 text-xs text-zinc-500 text-center">
                Nessun articolo inserito. Usa il selettore qui sotto per aggiungere prodotti alla comanda.
              </p>
            ) : (
              <div className="divide-y divide-zinc-200 border border-zinc-200 rounded-lg bg-white">
                {items.map((item) => (
                  <div
                    key={item.cartItemId}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs sm:text-sm font-semibold text-zinc-900">
                        {item.menuItem.name}
                        {item.variantLabel && (
                          <span className="ml-1.5 font-mono text-xs text-zinc-600">
                            ({item.variantLabel})
                          </span>
                        )}
                      </p>
                      {item.extras.length > 0 && (
                        <p className="text-[11px] font-bold uppercase text-amber-900">
                          + AGGIUNTE: {item.extras.map((e) => e.name).join(', ')}
                        </p>
                      )}
                      {item.removedIngredients.length > 0 && (
                        <p className="text-[11px] font-bold uppercase text-red-800">
                          SENZA: {item.removedIngredients.join(', ')}
                        </p>
                      )}
                      {item.itemNote && (
                        <p className="text-[11px] text-zinc-600 italic">
                          Nota: {item.itemNote}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      {!hidePrices && (
                        <span className="font-mono text-xs font-semibold text-zinc-800 tabular-nums">
                          {formatEuro(item.unitPrice * item.quantity)}
                        </span>
                      )}
                      <div className="inline-flex items-center border border-zinc-300 rounded-md bg-zinc-50">
                        <button
                          type="button"
                          onClick={() => handleUpdateItemQty(item.cartItemId, -1)}
                          aria-label={`Riduci ${item.menuItem.name}`}
                          className="w-7 h-7 flex items-center justify-center text-zinc-700 hover:bg-zinc-200/70 rounded-l-md"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-7 text-center font-mono text-xs font-bold text-zinc-900 tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleUpdateItemQty(item.cartItemId, 1)}
                          aria-label={`Aumenta ${item.menuItem.name}`}
                          className="w-7 h-7 flex items-center justify-center text-zinc-700 hover:bg-zinc-200/70 rounded-r-md"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item.cartItemId)}
                        aria-label={`Rimuovi ${item.menuItem.name}`}
                        className="p-1.5 rounded text-zinc-400 hover:text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Add Dish from Menu */}
          {activeMenuItem && (
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-zinc-700">
                  Aggiungi piatto alla comanda
                </p>
                <input
                  type="search"
                  value={menuSearchFilter}
                  onChange={(e) => {
                    const nextQ = e.target.value;
                    setMenuSearchFilter(nextQ);
                    const qLower = nextQ.trim().toLowerCase();
                    if (qLower) {
                      const firstMatch = visibleMenu.find(
                        (m) =>
                          m.name.toLowerCase().includes(qLower) ||
                          m.category.toLowerCase().includes(qLower) ||
                          m.description.toLowerCase().includes(qLower)
                      );
                      if (firstMatch && firstMatch.id !== selectedMenuId) {
                        handleSelectMenuItem(firstMatch.id);
                      }
                    }
                  }}
                  placeholder="Cerca articolo..."
                  aria-label="Filtra articoli menu"
                  className="w-full sm:w-52 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-red-700 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-6">
                  <select
                    aria-label="Seleziona prodotto dal menu"
                    value={activeMenuItem.id}
                    onChange={(e) => handleSelectMenuItem(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-medium text-zinc-900 focus:border-red-700 focus:outline-none"
                  >
                    {(filteredPickerMenu.length > 0 ? filteredPickerMenu : visibleMenu).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.category} · {m.name}
                        {!hidePrices ? ` (${formatEuro(m.price)})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {activeMenuItem.variants && activeMenuItem.variants.length > 0 && (
                  <div className="sm:col-span-3">
                    <select
                      aria-label="Seleziona formato"
                      value={selectedVariantId}
                      onChange={(e) => setSelectedVariantId(e.target.value)}
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-red-700 focus:outline-none"
                    >
                      {activeMenuItem.variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label} {!hidePrices ? `(${formatEuro(v.price)})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {activeMenuItem.priceUnit === 'kg' && (
                  <div className="sm:col-span-3">
                    <select
                      aria-label="Seleziona grammatura"
                      value={weightGrams}
                      onChange={(e) =>
                        setWeightGrams(
                          Math.max(
                            MIN_WEIGHT_GRAMS,
                            Math.round(Number(e.target.value) / WEIGHT_STEP_GRAMS) *
                              WEIGHT_STEP_GRAMS
                          )
                        )
                      }
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-mono text-zinc-900 focus:border-red-700 focus:outline-none"
                    >
                      {WEIGHT_OPTIONS_GRAMS.map((g) => (
                        <option key={g} value={g}>
                          {formatWeightLabel(g)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="sm:col-span-2 flex items-center border border-zinc-300 rounded-lg bg-white">
                  <button
                    type="button"
                    onClick={() => setNewQty((q) => Math.max(1, q - 1))}
                    className="flex-1 py-2 flex items-center justify-center text-zinc-700 hover:bg-zinc-100"
                    aria-label="Riduci quantità"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 font-mono text-xs font-bold tabular-nums">
                    {newQty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setNewQty((q) => Math.min(20, q + 1))}
                    className="flex-1 py-2 flex items-center justify-center text-zinc-700 hover:bg-zinc-100"
                    aria-label="Aumenta quantità"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="sm:col-span-4">
                  <input
                    type="text"
                    value={newItemNote}
                    onChange={(e) => setNewItemNote(e.target.value)}
                    placeholder="Nota piatto (opz.)"
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-red-700 focus:outline-none"
                  />
                </div>
              </div>

              {activeMenuItem.customizable &&
                activeMenuItem.baseIngredients &&
                activeMenuItem.baseIngredients.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-600">
                      Ingredienti base (clicca per togliere)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {activeMenuItem.baseIngredients.map((ing) => {
                        const isRemoved = newRemovedIngredients.includes(ing);
                        return (
                          <button
                            key={ing}
                            type="button"
                            onClick={() =>
                              setNewRemovedIngredients((prev) =>
                                prev.includes(ing)
                                  ? prev.filter((item) => item !== ing)
                                  : [...prev, ing]
                              )
                            }
                            aria-pressed={isRemoved}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-semibold transition-colors ${
                              isRemoved
                                ? 'bg-red-50 border-red-700 text-red-800'
                                : 'bg-white border-zinc-300 text-zinc-800 hover:border-zinc-500'
                            }`}
                          >
                            {isRemoved ? (
                              <>
                                <X className="w-3 h-3 shrink-0 text-red-700" />
                                <span className="line-through">{ing}</span>
                                <span className="uppercase text-[10px] font-bold">Senza</span>
                              </>
                            ) : (
                              <>
                                <Check className="w-3 h-3 shrink-0 text-emerald-700" />
                                <span>{ing}</span>
                              </>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

              {availableExtrasForItem.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-600">
                    Ingredienti extra (clicca per aggiungere o rimuovere)
                  </p>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {availableExtrasForItem.map((ex) => {
                      const active = selectedExtraIds.includes(ex.id);
                      return (
                        <button
                          key={ex.id}
                          type="button"
                          onClick={() =>
                            setSelectedExtraIds((prev) =>
                              prev.includes(ex.id)
                                ? prev.filter((id) => id !== ex.id)
                                : [...prev, ex.id]
                            )
                          }
                          aria-pressed={active}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-bold uppercase transition-colors ${
                            active
                              ? 'bg-red-700 border-red-700 text-white'
                              : 'bg-white border-zinc-300 text-zinc-800 hover:border-zinc-500'
                          }`}
                        >
                          {active && <Check className="w-3 h-3 shrink-0" />}
                          <span>{ex.name}</span>
                          {!hidePrices && (
                            <span className="font-mono font-normal opacity-85">
                              +{formatEuro(ex.price)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={handleAddArticle}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Aggiungi alla comanda</span>
              </button>
            </div>
          )}

          {errorMsg && (
            <p className="text-xs font-medium text-red-700" role="alert">
              {errorMsg}
            </p>
          )}
        </div>

        <div className="px-5 py-4 border-t border-zinc-200 bg-zinc-50 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-zinc-300 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
          >
            Annulla
          </button>
          <button
            type="submit"
            className="px-5 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold transition-colors"
          >
            {order ? 'Salva modifiche comanda' : 'Crea e invia comanda'}
          </button>
        </div>
      </form>
    </div>
  );
}
