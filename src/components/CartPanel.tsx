import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  Printer,
  Receipt,
  ShoppingBag,
  Trash2,
  User,
  UtensilsCrossed,
  X,
  Zap,
} from 'lucide-react';
import type { CartItem, DeliveryMode, OrderReceipt } from '../types/pizzeria';
import {
  BRAND_PHONE,
  ORDER_AUTO_COMPLETE_MINUTES,
  PANZEROTTI_SLOT_CAPACITY,
  PIZZE_SLOT_CAPACITY,
  buildDailySlotLoad,
  countOrderStationQuantities,
  formatEuro,
  formatOrderCompletionTime,
  generateQuarterHourSlots,
  isEveningWindowItem,
  isFrittiOrPizzaItem,
  isNextDayBookingItem,
  isQuarterHourSlot,
  isSlotAvailableForCart,
  isSlotInPast,
  isTimeWithinEveningWindow,
} from '../data/menuData';
import {
  buildPrintableReceiptHtml,
  formatReceiptPlainText,
} from '../utils/receiptFormatter';
import {
  loadStoredCartFormDraft,
  saveStoredCartFormDraft,
} from '../utils/orderDraftStorage';
import { OrderBarcode } from './OrderBarcode';

interface CartPanelProps {
  items: CartItem[];
  orders: OrderReceipt[];
  kitchenNotes: string;
  onChangeKitchenNotes: (notes: string) => void;
  onUpdateQuantity: (cartItemId: string, delta: number) => void;
  onRemoveItem: (cartItemId: string) => void;
  onClearCart: () => void;
  onSubmitOrder: (customerDetails: {
    deliveryMode: DeliveryMode;
    tableNumber?: number;
    name: string;
    phone: string;
    pickupDate: string;
    pickupDateIso: string;
    pickupTime: string;
    sameDayCallRequired: boolean;
  }) => OrderReceipt;
  latestReceipt: OrderReceipt | null;
  onResetReceipt: () => void;
  autoGoToCassa?: boolean;
  pauseBackgroundTimers?: boolean;
  isDrawer?: boolean;
  onCloseDrawer?: () => void;
}

function getLocalIsoDate(offsetDays = 0, baseDate: Date = new Date()): string {
  const d = new Date(baseDate.getTime());
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatPickupDateLabel(isoDate: string, baseDate: Date = new Date()): string {
  if (!isoDate) return '';
  if (isoDate === getLocalIsoDate(0, baseDate)) {
    const [, m, d] = isoDate.split('-');
    return `Oggi (${d}/${m})`;
  }
  if (isoDate === getLocalIsoDate(1, baseDate)) {
    const [, m, d] = isoDate.split('-');
    return `Domani (${d}/${m})`;
  }
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function CartPanel({
  items,
  orders,
  kitchenNotes,
  onChangeKitchenNotes,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onSubmitOrder,
  latestReceipt,
  onResetReceipt,
  autoGoToCassa = false,
  pauseBackgroundTimers = false,
  isDrawer = false,
  onCloseDrawer,
}: CartPanelProps) {
  const initialFormDraft = useMemo(() => loadStoredCartFormDraft(), []);
  const [serviceMode, setServiceMode] = useState<DeliveryMode | null>(
    initialFormDraft?.serviceMode ?? null
  );
  const [isSubito, setIsSubito] = useState<boolean>(
    initialFormDraft?.isSubito ?? false
  );
  const [tableNumberInput, setTableNumberInput] = useState(
    initialFormDraft?.tableNumberInput ?? ''
  );
  const [customerName, setCustomerName] = useState(
    initialFormDraft?.customerName ?? ''
  );
  const [customerPhone, setCustomerPhone] = useState(
    initialFormDraft?.customerPhone ?? ''
  );
  const [pickupDate, setPickupDate] = useState(
    initialFormDraft?.pickupDate ?? ''
  );
  const [pickupTime, setPickupTime] = useState(
    initialFormDraft?.pickupTime ?? ''
  );
  const [showLunchSlots, setShowLunchSlots] = useState(
    initialFormDraft?.showLunchSlots ?? false
  );
  const [sameDayCallConfirmed, setSameDayCallConfirmed] = useState(
    initialFormDraft?.sameDayCallConfirmed ?? false
  );
  const [formError, setFormError] = useState('');
  const [printNotice, setPrintNotice] = useState('');
  const [copiedReceipt, setCopiedReceipt] = useState(false);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  useEffect(() => {
    saveStoredCartFormDraft({
      serviceMode,
      isSubito,
      tableNumberInput,
      customerName,
      customerPhone,
      pickupDate,
      pickupTime,
      showLunchSlots,
      sameDayCallConfirmed,
    });
  }, [
    serviceMode,
    isSubito,
    tableNumberInput,
    customerName,
    customerPhone,
    pickupDate,
    pickupTime,
    showLunchSlots,
    sameDayCallConfirmed,
  ]);

  useEffect(() => {
    if (pauseBackgroundTimers) return;
    const timer = window.setInterval(() => {
      setNowTick(new Date());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [pauseBackgroundTimers]);

  const hasNextDayOnlyItems = items.some((item) => isNextDayBookingItem(item.menuItem));
  const hasEveningWindowItems = items.some((item) => isEveningWindowItem(item.menuItem));
  const hasFrittiOrPizza = items.some((item) => isFrittiOrPizzaItem(item.menuItem));

  const { panzerottiCount, pizzeCount } = useMemo(
    () => countOrderStationQuantities(items),
    [items]
  );

  const todayIso = getLocalIsoDate(0, nowTick);
  const tomorrowIso = getLocalIsoDate(1, nowTick);
  const minPickupDate = isSubito || !hasNextDayOnlyItems ? todayIso : tomorrowIso;
  const effectivePickupDate = isSubito
    ? todayIso
    : pickupDate || (hasNextDayOnlyItems ? tomorrowIso : todayIso);
  const isSameDayOrder = effectivePickupDate === todayIso;
  const effectiveServiceMode: DeliveryMode | null = isSubito
    ? 'asporto'
    : isSameDayOrder
      ? serviceMode
      : 'asporto';
  const requiresTableNumber = !isSubito && effectiveServiceMode === 'tavolo' && isSameDayOrder;
  const isSameDayEveningOrder = !isSubito && hasEveningWindowItems && isSameDayOrder;

  const prevHasEveningRef = useRef(false);

  useEffect(() => {
    if (items.length === 0) {
      setIsSubito(false);
    }
  }, [items.length]);

  useEffect(() => {
    if (!isSameDayOrder && !isSubito) {
      if (serviceMode === 'tavolo') {
        setServiceMode(null);
      }
      if (tableNumberInput) {
        setTableNumberInput('');
      }
    }
  }, [isSameDayOrder, isSubito, serviceMode, tableNumberInput]);

  useEffect(() => {
    if (isSubito) {
      if (pickupDate !== todayIso) {
        setPickupDate(todayIso);
      }
      return;
    }
    if (hasNextDayOnlyItems && (!pickupDate || pickupDate < tomorrowIso)) {
      setPickupDate(tomorrowIso);
      setFormError('');
    } else if (items.length > 0 && (!pickupDate || pickupDate < todayIso)) {
      setPickupDate(todayIso);
    }
  }, [hasNextDayOnlyItems, isSubito, items.length, pickupDate, todayIso, tomorrowIso]);

  useEffect(() => {
    if (hasEveningWindowItems && !prevHasEveningRef.current) {
      setShowLunchSlots(false);
      if (pickupTime && !isTimeWithinEveningWindow(pickupTime)) {
        setPickupTime('');
      }
    } else if (!hasEveningWindowItems) {
      setSameDayCallConfirmed(false);
    }
    prevHasEveningRef.current = hasEveningWindowItems;
  }, [hasEveningWindowItems, pickupTime]);

  const timeSlots = useMemo(() => {
    if (hasEveningWindowItems) {
      return generateQuarterHourSlots(19, 0, 23, 0);
    }
    if (showLunchSlots) {
      return [
        ...generateQuarterHourSlots(11, 30, 14, 30),
        ...generateQuarterHourSlots(18, 0, 23, 0),
      ];
    }
    return generateQuarterHourSlots(18, 0, 23, 0);
  }, [hasEveningWindowItems, showLunchSlots]);

  const slotLoadSnapshot = useMemo(
    () => buildDailySlotLoad(orders, effectivePickupDate),
    [orders, effectivePickupDate]
  );

  const slotChecks = useMemo(() => {
    const map = new Map<
      string,
      {
        available: boolean;
        isPast: boolean;
        panzUsed: number;
        pizzeUsed: number;
        reason?: string;
      }
    >();
    for (const slot of timeSlots) {
      if (isSlotInPast(effectivePickupDate, slot, nowTick)) {
        map.set(slot, {
          available: false,
          isPast: true,
          panzUsed: 0,
          pizzeUsed: 0,
          reason: 'Orario già passato: seleziona un orario futuro.',
        });
      } else {
        const res = isSlotAvailableForCart(
          slotLoadSnapshot,
          slot,
          panzerottiCount,
          pizzeCount,
          '23:00'
        );
        map.set(slot, { ...res, isPast: false });
      }
    }
    return map;
  }, [timeSlots, effectivePickupDate, nowTick, slotLoadSnapshot, panzerottiCount, pizzeCount]);

  const allSlotsPassedForDate = useMemo(
    () => timeSlots.length > 0 && timeSlots.every((slot) => slotChecks.get(slot)?.isPast),
    [timeSlots, slotChecks]
  );

  // If selected pickupTime became unavailable or passed, clear it only when background timers are active
  useEffect(() => {
    if (pauseBackgroundTimers || !pickupTime) return;
    const status = slotChecks.get(pickupTime);
    if (status && !status.available) {
      setPickupTime('');
    }
  }, [pauseBackgroundTimers, pickupTime, slotChecks]);

  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const total = subtotal;
  const totalCount = items.reduce((sum, item) => sum + item.quantity, 0);

  const requiredPanzIntervals =
    panzerottiCount > 0 ? Math.ceil(panzerottiCount / PANZEROTTI_SLOT_CAPACITY) : 0;
  const requiredPizzeIntervals =
    pizzeCount > 0 ? Math.ceil(pizzeCount / PIZZE_SLOT_CAPACITY) : 0;

  const handleCheckout = (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) return;

    const now = new Date();
    const currentTodayIso = getLocalIsoDate(0, now);
    const currentTomorrowIso = getLocalIsoDate(1, now);

    if (isSubito) {
      setFormError('');
      const formattedToday = formatPickupDateLabel(currentTodayIso, now);
      onSubmitOrder({
        deliveryMode: 'asporto',
        tableNumber: undefined,
        name: customerName.trim() || 'Cliente',
        phone: customerPhone.trim(),
        pickupDate: formattedToday,
        pickupDateIso: currentTodayIso,
        pickupTime: 'SUBITO',
        sameDayCallRequired: false,
      });
      setIsSubito(false);
      setServiceMode(null);
      setTableNumberInput('');
      setCustomerName('');
      setCustomerPhone('');
      setPickupDate('');
      setPickupTime('');
      setSameDayCallConfirmed(false);
      return;
    }

    if (!effectivePickupDate || effectivePickupDate < currentTodayIso) {
      setNowTick(now);
      setPickupDate(currentTodayIso);
      setPickupTime('');
      setFormError(
        'Non è possibile ordinare per una data già passata: seleziona oggi o un giorno futuro.'
      );
      return;
    }

    if (hasNextDayOnlyItems && effectivePickupDate < currentTomorrowIso) {
      setFormError(
        'Le Teglie Focaccia e la Focaccia Ripiena sono prenotabili dal giorno successivo: scegli una data da domani in poi.'
      );
      return;
    }

    const checkoutIsSameDay = effectivePickupDate === currentTodayIso;
    const resolvedServiceMode: DeliveryMode | null = checkoutIsSameDay
      ? serviceMode
      : 'asporto';

    if (!resolvedServiceMode) {
      setFormError('Seleziona obbligatoriamente Tavolo, Asporto oppure SUBITO.');
      return;
    }

    const isSameDayTableOrder = resolvedServiceMode === 'tavolo' && checkoutIsSameDay;
    let validatedTableNumber: number | undefined;
    if (isSameDayTableOrder) {
      const trimmedTable = tableNumberInput.trim();
      const parsedTable = Number(trimmedTable);
      if (
        !trimmedTable ||
        !Number.isInteger(parsedTable) ||
        parsedTable < 1 ||
        parsedTable > 16
      ) {
        setFormError(
          'Per prenotazioni al tavolo per lo stesso giorno inserisci un numero di tavolo valido da 1 a 16.'
        );
        return;
      }
      validatedTableNumber = parsedTable;
    }

    if (!pickupTime || !isQuarterHourSlot(pickupTime)) {
      setFormError(
        hasFrittiOrPizza
          ? 'Seleziona obbligatoriamente un orario di prenotazione a intervalli di 15 minuti.'
          : 'Seleziona obbligatoriamente un orario di ritiro / prenotazione.'
      );
      return;
    }

    if (isSlotInPast(effectivePickupDate, pickupTime, now)) {
      setNowTick(now);
      setPickupTime('');
      setFormError(
        'Non è possibile ordinare per un orario già passato: seleziona una fascia oraria futura.'
      );
      return;
    }

    if (hasEveningWindowItems && !isTimeWithinEveningWindow(pickupTime)) {
      setFormError(
        'Panzerotti e patatine sono prenotabili solo dalle 19:00 alle 23:00: seleziona un orario in questa fascia.'
      );
      return;
    }

    const slotCheck = isSlotAvailableForCart(
      slotLoadSnapshot,
      pickupTime,
      panzerottiCount,
      pizzeCount,
      '23:00'
    );
    if (!slotCheck.available) {
      setFormError(
        slotCheck.reason ||
          'Orario pieno per la quantità selezionata: scegli un altro intervallo da 15 minuti.'
      );
      return;
    }

    if (isSameDayEveningOrder && !sameDayCallConfirmed) {
      setFormError(
        `Per ordinare panzerotti o patatine nella stessa giornata chiama il ${BRAND_PHONE} e conferma la chiamata qui sotto.`
      );
      return;
    }

    const phoneDigits = customerPhone.replace(/\D/g, '');
    if (phoneDigits.length < 6) {
      setFormError('Inserisci obbligatoriamente un numero di telefono valido per confermare l’ordine.');
      return;
    }

    setFormError('');
    const formattedDate = formatPickupDateLabel(effectivePickupDate, now);
    onSubmitOrder({
      deliveryMode: resolvedServiceMode,
      tableNumber: validatedTableNumber,
      name: customerName.trim() || 'Cliente',
      phone: customerPhone.trim(),
      pickupDate: formattedDate,
      pickupDateIso: effectivePickupDate,
      pickupTime: pickupTime.trim(),
      sameDayCallRequired: isSameDayEveningOrder,
    });
    setIsSubito(false);
    setServiceMode(null);
    setTableNumberInput('');
    setCustomerName('');
    setCustomerPhone('');
    setPickupDate('');
    setPickupTime('');
    setSameDayCallConfirmed(false);
  };

  const handlePrintReceipt = () => {
    const inIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

    try {
      window.print();
      if (inIframe) {
        setPrintNotice(
          'Se la finestra di stampa non si apre in anteprima incorporata, usa "Scarica ricevuta" o apri l\'app in una nuova scheda.'
        );
      } else {
        setPrintNotice('');
      }
    } catch {
      setPrintNotice(
        'Stampa diretta bloccata dal browser in questa vista: usa "Scarica ricevuta" o "Copia testo".'
      );
    }
  };

  const handleDownloadHtmlReceipt = () => {
    if (!latestReceipt) return;
    const html = buildPrintableReceiptHtml(latestReceipt);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `comanda-${latestReceipt.orderNumber}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopyReceipt = async () => {
    if (!latestReceipt) return;
    try {
      await navigator.clipboard.writeText(formatReceiptPlainText(latestReceipt));
      setCopiedReceipt(true);
      setTimeout(() => setCopiedReceipt(false), 2500);
    } catch {
      setPrintNotice('Impossibile copiare automaticamente negli appunti.');
    }
  };

  if (latestReceipt) {
    const whatsappText = encodeURIComponent(formatReceiptPlainText(latestReceipt));
    const isCompleted = latestReceipt.status === 'completata';
    const autoCompleteTimeLabel = formatOrderCompletionTime(latestReceipt);
    return (
      <div className="bg-white border border-zinc-200 rounded-xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <CheckCircle2
              className={`w-6 h-6 shrink-0 mt-0.5 ${
                isCompleted ? 'text-emerald-700' : 'text-amber-600'
              }`}
            />
            <div>
              <p className="text-xs font-mono text-zinc-500">
                Comanda #{latestReceipt.orderNumber} · {latestReceipt.timestamp}
              </p>
              <h3 className="font-display text-lg font-semibold text-zinc-900 mt-0.5">
                {isCompleted ? 'Comanda completata' : 'Comanda inviata in cucina'}
              </h3>
            </div>
          </div>
          {isDrawer && onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              aria-label="Chiudi comanda"
              className="p-2 rounded-lg text-zinc-500 hover:bg-zinc-100"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <div
          className={`rounded-lg border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
            isCompleted
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-amber-200 bg-amber-50 text-amber-950'
          }`}
        >
          <span className="font-semibold">
            {isCompleted ? 'Stato: Completata' : 'Stato: In attesa / In preparazione'}
          </span>
          <span className="font-mono text-[11px]">
            {isCompleted
              ? `+${ORDER_AUTO_COMPLETE_MINUTES} min trascorsi`
              : autoCompleteTimeLabel
                ? `Completamento alle ${autoCompleteTimeLabel}`
                : `+${ORDER_AUTO_COMPLETE_MINUTES} min`}
          </span>
        </div>

        <div className="border-t border-b border-zinc-200 py-3 space-y-2.5 text-sm">
          {latestReceipt.items.map((item) => (
            <div key={item.cartItemId} className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium text-zinc-900">
                  <span className="font-mono text-zinc-500 mr-1.5">{item.quantity}×</span>
                  {item.menuItem.name}
                  {item.variantLabel && (
                    <span className="ml-1.5 font-mono text-xs font-semibold text-zinc-700">
                      ({item.variantLabel})
                    </span>
                  )}
                </p>
                {item.dough && (
                  <p className="text-xs text-zinc-500">{item.dough.name}</p>
                )}
                {item.removedIngredients && item.removedIngredients.length > 0 && (
                  <p className="inline-block mt-1 px-2 py-0.5 rounded bg-red-50 border border-red-300 text-xs font-bold text-red-800 uppercase">
                    SENZA: {item.removedIngredients.join(', ')}
                  </p>
                )}
                {item.extras.length > 0 && (
                  <p className="inline-block mt-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-300 text-xs sm:text-sm font-bold uppercase tracking-wide text-zinc-900">
                    + AGGIUNTE: {item.extras.map((e) => e.name.toUpperCase()).join(', ')}
                  </p>
                )}
                {item.itemNote && (
                  <p className="text-xs text-zinc-600 italic mt-0.5">Nota: {item.itemNote}</p>
                )}
              </div>
              <span className="font-mono text-xs font-medium text-zinc-900 tabular-nums shrink-0">
                {formatEuro(item.unitPrice * item.quantity)}
              </span>
            </div>
          ))}
        </div>

        <div className="space-y-1.5 text-sm">
          <div className="flex justify-between text-zinc-600">
            <span>Servizio</span>
            <span className="font-semibold text-zinc-900">
              {latestReceipt.deliveryMode === 'tavolo'
                ? latestReceipt.tableNumber
                  ? `Tavolo n. ${latestReceipt.tableNumber}`
                  : 'Tavolo'
                : 'Asporto'}
            </span>
          </div>
          {(latestReceipt.pickupDate || latestReceipt.pickupTime) && (
            <div className="flex justify-between text-zinc-600 gap-4">
              <span>Giorno e ora prenotazione</span>
              <span className="font-mono font-semibold text-zinc-900 text-right">
                {[
                  latestReceipt.pickupDate,
                  latestReceipt.pickupTime
                    ? latestReceipt.pickupTime.toUpperCase() === 'SUBITO'
                      ? 'SUBITO'
                      : `ore ${latestReceipt.pickupTime}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
          )}
          {latestReceipt.customerName && (
            <div className="flex justify-between text-zinc-600">
              <span>Cliente</span>
              <span className="text-zinc-900">{latestReceipt.customerName}</span>
            </div>
          )}
          {latestReceipt.customerPhone && (
            <div className="flex justify-between text-zinc-600">
              <span>Telefono</span>
              <span className="font-mono text-zinc-900">{latestReceipt.customerPhone}</span>
            </div>
          )}
          {latestReceipt.sameDayCallRequired && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950 space-y-1.5">
              <p className="font-semibold">
                Conferma telefonica in giornata richiesta ({BRAND_PHONE})
              </p>
              <a
                href={`tel:+39${BRAND_PHONE}`}
                className="inline-flex items-center gap-1.5 font-mono font-bold text-red-700 hover:underline"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Chiama {BRAND_PHONE}</span>
              </a>
            </div>
          )}
          {latestReceipt.kitchenNotes && (
            <div className="pt-1 text-xs text-zinc-600 bg-zinc-50 border border-zinc-200 rounded-lg p-2.5">
              <span className="font-semibold text-zinc-900">Note cucina:</span> {latestReceipt.kitchenNotes}
            </div>
          )}
          <div className="flex justify-between text-base font-semibold text-zinc-900 pt-2 border-t border-zinc-200">
            <span>Totale ordine</span>
            <span className="font-mono tabular-nums">{formatEuro(latestReceipt.total)}</span>
          </div>

          <div className="pt-2 flex justify-center">
            <OrderBarcode
              orderNumber={latestReceipt.orderNumber}
              total={latestReceipt.total}
              subtotal={latestReceipt.subtotal}
              compact
            />
          </div>
        </div>

        {/* Print & Export Actions */}
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handlePrintReceipt}
              className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-900 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span>Stampa Comanda</span>
            </button>
            <button
              type="button"
              onClick={onResetReceipt}
              className="flex-1 py-2.5 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
            >
              Nuova comanda
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleDownloadHtmlReceipt}
              className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-700 text-xs font-medium transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Scarica ricevuta</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyReceipt()}
              className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-700 text-xs font-medium transition-colors whitespace-nowrap"
            >
              {copiedReceipt ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span className="text-emerald-800">Copiata</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                  <span>Copia testo</span>
                </>
              )}
            </button>
          </div>

          <a
            href={`https://wa.me/39${BRAND_PHONE}?text=${whatsappText}`}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
            <span>Invia comanda su WhatsApp</span>
          </a>

          {printNotice && (
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-700 space-y-2">
              <p>{printNotice}</p>
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-red-700 hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Apri in una nuova scheda per stampare</span>
              </a>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`bg-white border border-zinc-200 rounded-xl flex flex-col ${
        isDrawer ? 'w-full' : 'max-h-full overflow-hidden'
      }`}
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Receipt className="w-4 h-4 text-red-700 shrink-0" />
          <h2 className="font-display text-lg font-semibold text-zinc-900">
            Comanda
          </h2>
          <span className="text-xs font-mono text-zinc-500 tabular-nums">
            ({totalCount} {totalCount === 1 ? 'articolo' : 'articoli'})
          </span>
        </div>

        <div className="flex items-center gap-2">
          {items.length > 0 && (
            <button
              type="button"
              onClick={onClearCart}
              className="text-xs font-medium text-zinc-500 hover:text-red-700 transition-colors px-2 py-1"
            >
              Svuota
            </button>
          )}
          {isDrawer && onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              aria-label="Chiudi carrello"
              className="p-2 rounded-lg text-zinc-500 hover:bg-zinc-100"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Empty State */}
      {items.length === 0 ? (
        <div className="p-8 text-center space-y-2">
          <p className="text-sm font-medium text-zinc-900">La comanda è vuota</p>
          <p className="text-xs text-zinc-500 leading-relaxed">
            Seleziona una pizza, un panzerotto, fritti o teglie dal listino per impostare servizio, orario di prenotazione e telefono.
          </p>
        </div>
      ) : (
        <form onSubmit={handleCheckout} className="flex-1 min-h-0 flex flex-col overflow-y-auto divide-y divide-zinc-200">
          {/* Item List */}
          <div className="p-4 space-y-3.5 max-h-[260px] overflow-y-auto">
            {items.map((item) => (
              <div key={item.cartItemId} className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-zinc-900 leading-snug">
                    {item.menuItem.name}
                    {item.variantLabel && (
                      <span className="ml-1.5 font-mono text-xs font-semibold text-red-700">
                        ({item.variantLabel})
                      </span>
                    )}
                  </p>
                  {item.dough && (
                    <p className="text-xs text-zinc-500">{item.dough.name}</p>
                  )}
                  {item.removedIngredients && item.removedIngredients.length > 0 && (
                    <p className="inline-block mt-1 px-2 py-0.5 rounded bg-red-50 border border-red-300 text-xs font-bold text-red-800 uppercase">
                      SENZA: {item.removedIngredients.join(', ')}
                    </p>
                  )}
                  {item.extras.length > 0 && (
                    <p className="inline-block mt-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-300 text-xs sm:text-sm font-bold uppercase tracking-wide text-zinc-900 leading-snug">
                      + AGGIUNTE: {item.extras.map((e) => e.name.toUpperCase()).join(', ')}
                    </p>
                  )}
                  {item.itemNote && (
                    <p className="text-xs text-zinc-600 italic mt-0.5">“{item.itemNote}”</p>
                  )}

                  <div className="flex items-center gap-2 mt-2">
                    <div className="inline-flex items-center border border-zinc-200 rounded-md bg-zinc-50">
                      <button
                        type="button"
                        onClick={() => onUpdateQuantity(item.cartItemId, -1)}
                        aria-label={`Riduci quantità di ${item.menuItem.name}`}
                        className="w-7 h-7 flex items-center justify-center text-zinc-700 hover:bg-zinc-200/70 rounded-l-md transition-colors"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-7 text-center font-mono text-xs font-semibold text-zinc-900 tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQuantity(item.cartItemId, 1)}
                        aria-label={`Aumenta quantità di ${item.menuItem.name}`}
                        className="w-7 h-7 flex items-center justify-center text-zinc-700 hover:bg-zinc-200/70 rounded-r-md transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.cartItemId)}
                      aria-label={`Rimuovi ${item.menuItem.name}`}
                      className="p-1.5 text-zinc-400 hover:text-red-700 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <span className="font-mono text-sm font-semibold text-zinc-900 tabular-nums shrink-0">
                  {formatEuro(item.unitPrice * item.quantity)}
                </span>
              </div>
            ))}
          </div>

          {/* Booking Date & Conditional Service Type */}
          <div className="p-4 space-y-3 bg-zinc-50/60">
            {hasNextDayOnlyItems && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                <strong>Prenotazione dal giorno successivo:</strong> Teglie Focaccia e Focaccia Ripiena sono ritirabili da domani.
              </div>
            )}

            {hasEveningWindowItems && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                <strong>Fascia oraria 19:00 – 23:00:</strong> panzerotti e patatine sono prenotabili dalle 19:00 alle 23:00.
              </div>
            )}

            {/* Giorno */}
            <div className="space-y-1.5">
              <label
                htmlFor="pickup-date-input"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-800"
              >
                <Calendar className="w-3.5 h-3.5 text-zinc-500" />
                <span>
                  Giorno prenotazione <span className="text-red-700">*</span>
                </span>
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={hasNextDayOnlyItems}
                  onClick={() => {
                    if (!hasNextDayOnlyItems) {
                      setPickupDate(todayIso);
                      setFormError('');
                    }
                  }}
                  className={`px-2 py-1.5 rounded text-[11px] font-medium border transition-colors ${
                    hasNextDayOnlyItems
                      ? 'bg-zinc-100 border-zinc-200 text-zinc-400 line-through cursor-not-allowed'
                      : effectivePickupDate === todayIso
                        ? 'bg-zinc-900 border-zinc-900 text-white'
                        : 'bg-white border-zinc-300 text-zinc-700 hover:border-zinc-400'
                  }`}
                >
                  {hasNextDayOnlyItems ? 'Oggi (non disp.)' : 'Oggi'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPickupDate(tomorrowIso);
                    setSameDayCallConfirmed(false);
                    setFormError('');
                  }}
                  className={`px-2 py-1.5 rounded text-[11px] font-medium border transition-colors ${
                    effectivePickupDate === tomorrowIso
                      ? 'bg-zinc-900 border-zinc-900 text-white'
                      : 'bg-white border-zinc-300 text-zinc-700 hover:border-zinc-400'
                  }`}
                >
                  Domani
                </button>
              </div>
              <input
                id="pickup-date-input"
                type="date"
                min={minPickupDate}
                value={effectivePickupDate}
                onChange={(e) => {
                  setPickupDate(e.target.value);
                  if (e.target.value !== todayIso) {
                    setSameDayCallConfirmed(false);
                  }
                  setFormError('');
                }}
                aria-label="Seleziona giorno di prenotazione"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-mono text-zinc-900 focus:border-red-700 focus:outline-none"
              />
            </div>

            {/* Service Type: Tavolo, Asporto, or highlighted SUBITO */}
            <div className="pt-2 border-t border-zinc-200 space-y-2.5">
              {isSameDayOrder || isSubito ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-zinc-900">
                      Servizio <span className="text-red-700">*</span>
                    </p>
                    <span className="text-[11px] text-zinc-500">
                      {isSubito ? 'Immediato (SUBITO)' : 'Scegli modalità'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setIsSubito(false);
                        setServiceMode('tavolo');
                        setFormError('');
                      }}
                      aria-pressed={!isSubito && serviceMode === 'tavolo'}
                      className={`flex items-center justify-center gap-1 py-2.5 px-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                        !isSubito && serviceMode === 'tavolo'
                          ? 'bg-red-700 border-red-700 text-white'
                          : 'bg-white border-zinc-300 text-zinc-800 hover:border-zinc-400'
                      }`}
                    >
                      <UtensilsCrossed className="w-3.5 h-3.5 shrink-0" />
                      <span>Tavolo</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsSubito(false);
                        setServiceMode('asporto');
                        setFormError('');
                      }}
                      aria-pressed={!isSubito && serviceMode === 'asporto'}
                      className={`flex items-center justify-center gap-1 py-2.5 px-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                        !isSubito && serviceMode === 'asporto'
                          ? 'bg-red-700 border-red-700 text-white'
                          : 'bg-white border-zinc-300 text-zinc-800 hover:border-zinc-400'
                      }`}
                    >
                      <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                      <span>Asporto</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsSubito(true);
                        setServiceMode('asporto');
                        setPickupDate(todayIso);
                        setPickupTime('');
                        setSameDayCallConfirmed(false);
                        setFormError('');
                      }}
                      aria-pressed={isSubito}
                      className={`flex items-center justify-center gap-1 py-2.5 px-2 rounded-lg border-2 text-xs font-extrabold tracking-wide transition-all whitespace-nowrap ${
                        isSubito
                          ? 'bg-amber-500 border-amber-600 text-white shadow-sm ring-2 ring-amber-300'
                          : 'bg-amber-100 border-amber-500 text-amber-950 hover:bg-amber-200'
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5 shrink-0" />
                      <span>SUBITO</span>
                    </button>
                  </div>

                  {requiresTableNumber && (
                    <div className="mt-2 pt-3 border-t border-zinc-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="table-number-input"
                          className="text-xs font-semibold text-zinc-900"
                        >
                          Numero tavolo (1 – 16) <span className="text-red-700">*</span>
                        </label>
                        <span className="text-[11px] text-zinc-500">Obbligatorio oggi</span>
                      </div>

                      <input
                        id="table-number-input"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={16}
                        step={1}
                        required={requiresTableNumber}
                        value={tableNumberInput}
                        onChange={(e) => {
                          setTableNumberInput(e.target.value);
                          setFormError('');
                        }}
                        placeholder="Inserisci numero tavolo da 1 a 16"
                        aria-label="Numero di tavolo da 1 a 16 obbligatorio per oggi"
                        className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-mono text-zinc-900 placeholder:font-sans placeholder:text-zinc-400 focus:border-red-700 focus:outline-none"
                      />

                      <div
                        role="group"
                        aria-label="Scelta rapida numero tavolo da 1 a 16"
                        className="grid grid-cols-8 gap-1"
                      >
                        {Array.from({ length: 16 }, (_, idx) => {
                          const num = idx + 1;
                          const active = tableNumberInput.trim() === String(num);
                          return (
                            <button
                              key={num}
                              type="button"
                              onClick={() => {
                                setTableNumberInput(String(num));
                                setFormError('');
                              }}
                              className={`py-1.5 rounded border text-xs font-mono font-semibold tabular-nums transition-colors ${
                                active
                                  ? 'bg-red-700 border-red-700 text-white'
                                  : 'bg-white border-zinc-300 text-zinc-800 hover:border-zinc-500'
                              }`}
                            >
                              {num}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-2">
                  <div className="rounded-lg border border-zinc-200 bg-white px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-900">
                      <ShoppingBag className="w-3.5 h-3.5 text-red-700 shrink-0" />
                      <span>Servizio: Asporto</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsSubito(true);
                        setServiceMode('asporto');
                        setPickupDate(todayIso);
                        setPickupTime('');
                        setSameDayCallConfirmed(false);
                        setFormError('');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border-2 border-amber-500 bg-amber-100 hover:bg-amber-200 text-amber-950 text-[11px] font-extrabold tracking-wide whitespace-nowrap"
                    >
                      <Zap className="w-3 h-3 shrink-0" />
                      <span>SUBITO</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Orario a intervalli di 15 minuti (bypassed in modalità SUBITO) */}
            {isSubito ? (
              <div className="pt-2 border-t border-zinc-200">
                <div className="rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-950">
                  <div className="flex items-center gap-2 min-w-0">
                    <Zap className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="font-semibold leading-snug">
                      Comanda SUBITO attiva: orario e telefono non obbligatori (valida anche fuori orario).
                    </span>
                  </div>
                </div>
              </div>
            ) : (
            <div className="space-y-2 pt-2 border-t border-zinc-200">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
                  <Clock className="w-3.5 h-3.5 text-zinc-500" />
                  <span>
                    Orario prenotazione <span className="text-red-700">*</span>
                  </span>
                </span>
                <span className="text-[11px] text-zinc-500 font-mono">
                  ogni 15 min
                </span>
              </div>

              {(panzerottiCount > 0 || pizzeCount > 0) && (
                <div className="rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-[11px] text-zinc-700 space-y-0.5">
                  {panzerottiCount > 0 && (
                    <p>
                      <strong>Fritti (panzerotti):</strong> max{' '}
                      <span className="font-mono">{PANZEROTTI_SLOT_CAPACITY}</span> ogni 15 min
                      {requiredPanzIntervals > 1 && (
                        <span> · Questo ordine impegna {requiredPanzIntervals} fasce</span>
                      )}
                    </p>
                  )}
                  {pizzeCount > 0 && (
                    <p>
                      <strong>Pizzeria:</strong> max{' '}
                      <span className="font-mono">{PIZZE_SLOT_CAPACITY}</span> pizze ogni 15 min
                      {requiredPizzeIntervals > 1 && (
                        <span> · Questo ordine impegna {requiredPizzeIntervals} fasce</span>
                      )}
                    </p>
                  )}
                </div>
              )}

              {!hasEveningWindowItems && (
                <button
                  type="button"
                  onClick={() => setShowLunchSlots((v) => !v)}
                  className="text-[11px] font-medium text-red-700 hover:underline"
                >
                  {showLunchSlots
                    ? 'Mostra solo orari serali (18:00 – 23:00)'
                    : 'Serve orario di pranzo (11:30 – 14:30)?'}
                </button>
              )}

              {allSlotsPassedForDate && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-950 flex items-center justify-between gap-2">
                  <span>
                    Gli orari di oggi sono già passati. Seleziona <strong>Domani</strong> o un giorno futuro.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPickupDate(tomorrowIso);
                      setSameDayCallConfirmed(false);
                      setFormError('');
                    }}
                    className="shrink-0 px-2 py-1 rounded bg-zinc-900 text-white font-semibold hover:bg-zinc-800 whitespace-nowrap"
                  >
                    Passa a Domani
                  </button>
                </div>
              )}

              <div
                role="radiogroup"
                aria-label="Seleziona orario di prenotazione a intervalli di 15 minuti"
                className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 max-h-[190px] overflow-y-auto pr-0.5"
              >
                {timeSlots.map((slot) => {
                  const status = slotChecks.get(slot);
                  const available = status?.available ?? true;
                  const isPast = status?.isPast ?? false;
                  const active = pickupTime === slot;
                  const panzUsed = status?.panzUsed ?? 0;
                  const pizzeUsed = status?.pizzeUsed ?? 0;

                  const capacityHint = !available
                    ? isPast
                      ? 'Passato'
                      : 'Pieno'
                    : pizzeCount > 0 && pizzeUsed > 0
                      ? `${pizzeUsed}/${PIZZE_SLOT_CAPACITY} piz.`
                      : panzerottiCount > 0 && panzUsed > 0
                        ? `${panzUsed}/${PANZEROTTI_SLOT_CAPACITY} pz`
                        : null;

                  return (
                    <button
                      key={slot}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={!available}
                      title={status?.reason || `Prenota alle ${slot}`}
                      onClick={() => {
                        setPickupTime(slot);
                        setFormError('');
                      }}
                      className={`px-2 py-1.5 rounded-lg border text-center transition-colors ${
                        !available
                          ? 'bg-zinc-100 border-zinc-200 text-zinc-400 cursor-not-allowed'
                          : active
                            ? 'bg-red-700 border-red-700 text-white'
                            : 'bg-white border-zinc-300 text-zinc-800 hover:border-zinc-500'
                      }`}
                    >
                      <span
                        className={`block font-mono text-xs font-semibold ${
                          !available ? 'line-through' : ''
                        }`}
                      >
                        {slot}
                      </span>
                      {capacityHint && (
                        <span
                          className={`block font-mono text-[10px] leading-tight ${
                            !available
                              ? isPast
                                ? 'text-zinc-400 font-medium'
                                : 'text-red-600 font-medium'
                              : active
                                ? 'text-red-100'
                                : 'text-zinc-500'
                          }`}
                        >
                          {capacityHint}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {pickupTime && (
                <p className="text-[11px] font-mono text-zinc-700">
                  Orario selezionato: <strong>{pickupTime}</strong>
                </p>
              )}
            </div>
            )}

            {/* Same-day phone call requirement for Panzerotti & Patatine */}
            {isSameDayEveningOrder && (
              <div className="rounded-lg border border-red-200 bg-red-50/80 p-3 space-y-2">
                <p className="text-xs font-semibold text-red-900">
                  Chiamata richiesta per ordini nella stessa giornata
                </p>
                <p className="text-[11px] text-red-800 leading-relaxed">
                  Per prenotare panzerotti o patatine oggi (19:00 – 23:00), chiama prima il panificio per conferma.
                </p>
                <a
                  href={`tel:+39${BRAND_PHONE}`}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <Phone className="w-3.5 h-3.5 shrink-0" />
                  <span>Chiama ora {BRAND_PHONE}</span>
                </a>
                <label className="flex items-start gap-2 text-xs text-zinc-900 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={sameDayCallConfirmed}
                    onChange={(e) => {
                      setSameDayCallConfirmed(e.target.checked);
                      setFormError('');
                    }}
                    className="mt-0.5 w-4 h-4 accent-red-700 rounded shrink-0"
                  />
                  <span>
                    Confermo di aver chiamato / chiamare il <strong>{BRAND_PHONE}</strong> per il ritiro in giornata
                  </span>
                </label>
              </div>
            )}

            {/* Phone (optional when SUBITO) + Customer Name */}
            <div className="space-y-2 pt-2 border-t border-zinc-200">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
                  <User className="w-3.5 h-3.5 text-zinc-500" />
                  <span>Dati cliente</span>
                </span>
                <span className="text-[11px] text-zinc-500">
                  {isSubito ? 'Tutto opzionale' : 'Telefono obblig.'}
                </span>
              </div>
              <input
                type="tel"
                required={!isSubito}
                value={customerPhone}
                onChange={(e) => {
                  setCustomerPhone(e.target.value);
                  setFormError('');
                }}
                placeholder={
                  isSubito
                    ? 'Numero di telefono (opzionale)'
                    : 'Numero di telefono * (obbligatorio)'
                }
                aria-label={
                  isSubito
                    ? 'Numero di telefono opzionale'
                    : 'Numero di telefono obbligatorio'
                }
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-mono text-zinc-900 placeholder:font-sans placeholder:text-zinc-400 focus:border-red-700 focus:outline-none"
              />
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Nome e cognome (opzionale)"
                aria-label="Nome e cognome di chi ordina"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-red-700 focus:outline-none"
              />
            </div>
          </div>

          {/* Kitchen Notes */}
          <div className="p-4 space-y-2">
            <label htmlFor="kitchen-notes" className="block text-xs font-semibold text-zinc-900">
              Note per la cucina
            </label>
            <textarea
              id="kitchen-notes"
              rows={2}
              value={kitchenNotes}
              onChange={(e) => onChangeKitchenNotes(e.target.value)}
              placeholder="Es. Taglio pizza, allergie gravi, numero tavolo..."
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-red-700 focus:outline-none resize-none"
            />
          </div>

          {/* Totals & Submit */}
          <div className="p-4 bg-zinc-50 space-y-3">
            <div className="space-y-1.5 text-xs text-zinc-600">
              <div className="flex justify-between">
                <span>Servizio</span>
                <span className="font-semibold text-zinc-900">
                  {isSubito
                    ? 'Asporto · SUBITO'
                    : effectiveServiceMode === 'tavolo'
                    ? requiresTableNumber
                      ? tableNumberInput.trim()
                        ? `Tavolo n. ${tableNumberInput.trim()}`
                        : 'Tavolo (n. 1–16 obblig.)'
                      : 'Tavolo'
                    : isSameDayOrder
                      ? effectiveServiceMode === 'asporto'
                        ? 'Asporto'
                        : 'Da scegliere'
                      : 'Asporto (automatico)'}
                </span>
              </div>
              <div className="flex justify-between text-base font-semibold text-zinc-900 pt-2 border-t border-zinc-200">
                <span>Totale</span>
                <span className="font-mono tabular-nums">{formatEuro(total)}</span>
              </div>
            </div>

            {formError && (
              <p className="text-xs text-red-700 font-medium" role="alert">
                {formError}
              </p>
            )}

            <button
              type="submit"
              className="w-full py-3 px-4 rounded-lg bg-red-700 hover:bg-red-800 text-white text-sm font-semibold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              {autoGoToCassa
                ? `Chiudi, Stampa e Vai in Cassa · ${formatEuro(total)}`
                : `Invia Comanda · ${formatEuro(total)}`}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
