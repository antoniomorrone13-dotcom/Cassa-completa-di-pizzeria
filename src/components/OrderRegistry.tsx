import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  Pencil,
  Phone,
  Plus,
  Printer,
  ScanBarcode,
  Search,
  ShoppingBag,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import type { OrderReceipt, OrderStatus } from '../types/pizzeria';
import { formatEuro, sortOrdersByNearestPickup } from '../data/menuData';
import {
  OrderBarcode,
  getOrderBarcodeValue,
  normalizeBarcodeScanInput,
  parseOrderBarcodeScan,
} from './OrderBarcode';
import { CameraModal } from './CameraModal';

interface OrderRegistryProps {
  orders: OrderReceipt[];
  onUpdateStatus: (orderId: string, status: OrderStatus) => void;
  onDeleteOrder: (orderId: string) => void;
  onClearOrders: () => void;
  onPrintOrder: (order: OrderReceipt) => void;
  onSendOrderToCassa?: (order: OrderReceipt) => void;
  onAddOrder?: () => void;
  onEditOrder?: (order: OrderReceipt) => void;
}

type StatusFilter = 'tutte' | 'attive' | 'completate';

function getStatusLabel(status: OrderStatus): string {
  switch (status) {
    case 'nuova':
      return 'Nuova';
    case 'in_preparazione':
      return 'In preparazione';
    case 'completata':
      return 'Completata';
    case 'annullata':
      return 'Annullata';
  }
}

interface ScannedReceiptReadout {
  barcodeCode: string;
  orderNumber: string;
  scannedTotal: number | null;
  scannedSubtotal: number | null;
  matchedOrder: OrderReceipt | null;
}

export function OrderRegistry({
  orders,
  onUpdateStatus,
  onDeleteOrder,
  onClearOrders,
  onPrintOrder,
  onSendOrderToCassa,
  onAddOrder,
  onEditOrder,
}: OrderRegistryProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('tutte');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [scannedOrderId, setScannedOrderId] = useState<string | null>(null);
  const [scannedReadout, setScannedReadout] =
    useState<ScannedReceiptReadout | null>(null);
  const [isCameraScannerOpen, setIsCameraScannerOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const sortedOrders = useMemo(() => sortOrdersByNearestPickup(orders), [orders]);

  const highlightMatchingOrder = (rawValue: string) => {
    const parsedScan = parseOrderBarcodeScan(rawValue);
    const normalized = (
      parsedScan?.orderNumber ?? normalizeBarcodeScanInput(rawValue)
    ).toLowerCase();
    if (!normalized) return;

    const exactMatch =
      sortedOrders.find(
        (order) =>
          order.orderNumber.toLowerCase() === normalized ||
          getOrderBarcodeValue(order.orderNumber, order.total, order.subtotal).toLowerCase() ===
            rawValue.trim().toLowerCase() ||
          getOrderBarcodeValue(order.orderNumber).toLowerCase() ===
            rawValue.trim().toLowerCase()
      ) ?? null;

    if (exactMatch) {
      setStatusFilter('tutte');
      setScannedOrderId(exactMatch.id);
    }

    if (
      parsedScan &&
      (parsedScan.totalAmount !== null ||
        /^cmd/i.test(rawValue.trim()) ||
        exactMatch !== null)
    ) {
      setScannedReadout({
        barcodeCode: rawValue.trim(),
        orderNumber: parsedScan.orderNumber,
        scannedTotal: parsedScan.totalAmount ?? exactMatch?.total ?? null,
        scannedSubtotal: parsedScan.subtotalAmount ?? exactMatch?.subtotal ?? null,
        matchedOrder: exactMatch,
      });
    }
  };

  useEffect(() => {
    if (!scannedOrderId) return;
    const el = document.getElementById(`registry-order-${scannedOrderId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    const timer = window.setTimeout(() => {
      setScannedOrderId(null);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [scannedOrderId]);

  useEffect(() => {
    let buffer = '';
    let lastKeyTime = 0;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const now = Date.now();
      if (now - lastKeyTime > 120) {
        buffer = '';
      }
      lastKeyTime = now;

      if (e.key === 'Enter') {
        const scanned = buffer.trim();
        buffer = '';
        if (scanned && (/^cmd/i.test(scanned) || scanned.length >= 4)) {
          e.preventDefault();
          setStatusFilter('tutte');
          setSearchQuery(scanned);
          highlightMatchingOrder(scanned);
        }
        return;
      }

      if (e.key.length === 1) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sortedOrders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const parsedScan = parseOrderBarcodeScan(searchQuery);
    const normalizedBarcode = (
      parsedScan?.orderNumber ?? normalizeBarcodeScanInput(searchQuery)
    ).toLowerCase();
    return sortedOrders.filter((order) => {
      if (statusFilter === 'attive') {
        if (order.status !== 'nuova' && order.status !== 'in_preparazione') {
          return false;
        }
      } else if (statusFilter === 'completate') {
        if (order.status !== 'completata') return false;
      }

      if (!q) return true;
      const barcodeValue = getOrderBarcodeValue(
        order.orderNumber,
        order.total,
        order.subtotal
      ).toLowerCase();
      const legacyBarcodeValue = getOrderBarcodeValue(order.orderNumber).toLowerCase();
      const tableText = order.tableNumber ? `tavolo ${order.tableNumber}` : '';
      return (
        barcodeValue.includes(q) ||
        legacyBarcodeValue.includes(q) ||
        order.orderNumber.toLowerCase().includes(q) ||
        (normalizedBarcode.length > 0 && order.orderNumber.toLowerCase().includes(normalizedBarcode)) ||
        (tableText.length > 0 && tableText.includes(q)) ||
        order.customerName.toLowerCase().includes(q) ||
        order.customerPhone.toLowerCase().includes(q) ||
        order.items.some((item) => item.menuItem.name.toLowerCase().includes(q))
      );
    });
  }, [sortedOrders, statusFilter, searchQuery]);

  const totalRevenue = useMemo(
    () =>
      filteredOrders
        .filter((o) => o.status !== 'annullata')
        .reduce((sum, o) => sum + o.total, 0),
    [filteredOrders]
  );

  return (
    <div className="divide-y divide-zinc-200">
      {/* Toolbar & Filters */}
      <div className="p-5 bg-white flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-1 min-w-[240px] max-w-md">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  if (/^cmd[-_\s'/]*\d+[-_\s'/]+\d+$/i.test(val.trim())) {
                    highlightMatchingOrder(val);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchQuery.trim()) {
                    e.preventDefault();
                    highlightMatchingOrder(searchQuery);
                  }
                }}
                placeholder="Scansiona codice a barre o cerca #, nome, tel..."
                aria-label="Cerca o scansiona codice a barre nel registro comande"
                className="w-full pl-9 pr-8 py-2 rounded-lg border border-zinc-300 bg-white text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-red-700 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setScannedOrderId(null);
                    setScannedReadout(null);
                  }}
                  aria-label="Pulisci ricerca"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => searchInputRef.current?.focus()}
              title="Attiva campo per lettore codice a barre"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 text-xs font-semibold text-zinc-800 transition-colors whitespace-nowrap shrink-0"
            >
              <ScanBarcode className="w-3.5 h-3.5 text-red-700 shrink-0" />
              <span>Lettore</span>
            </button>

            <button
              type="button"
              onClick={() => setIsCameraScannerOpen(true)}
              title="Scansiona codice a barre con la fotocamera"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Camera className="w-3.5 h-3.5 text-red-700 shrink-0" />
              <span>Fotocamera</span>
            </button>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 border border-zinc-200">
            <button
              type="button"
              onClick={() => setStatusFilter('tutte')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === 'tutte'
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Tutte
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('attive')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === 'attive'
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Da preparare
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('completate')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === 'completate'
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Completate
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3">
          {onAddOrder && (
            <button
              type="button"
              onClick={onAddOrder}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>Nuovo ordine</span>
            </button>
          )}

          <p className="text-xs text-zinc-600 font-mono tabular-nums">
            <span>{filteredOrders.length} comande</span>
            <span className="mx-2 text-zinc-300" aria-hidden="true">
              ·
            </span>
            <span className="font-semibold text-zinc-900">
              Totale: {formatEuro(totalRevenue)}
            </span>
          </p>

          {orders.length > 0 && (
            <div>
              {confirmClear ? (
                <div className="inline-flex items-center gap-2 bg-zinc-50 border border-zinc-300 rounded-lg px-2.5 py-1.5 text-xs">
                  <span className="text-zinc-700 font-medium">Svuotare registro?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearOrders();
                      setConfirmClear(false);
                    }}
                    className="font-semibold text-red-700 hover:underline px-1"
                  >
                    Sì
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="text-zinc-500 hover:text-zinc-900 px-1"
                  >
                    No
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-700 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Svuota registro</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Scanned Barcode Amounts Readout Card */}
      {scannedReadout && (
        <div
          role="region"
          aria-label="Importi letti dal codice a barre"
          className="p-5 bg-emerald-50/70 border-b border-emerald-200 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-0.5">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-900">
                <ScanBarcode className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>Lettura Codice a Barre · Importi Scontrino</span>
              </div>
              <p className="text-sm font-semibold text-zinc-900">
                Comanda #{scannedReadout.orderNumber}
                <span className="ml-2 font-mono text-xs text-zinc-600">
                  ({scannedReadout.barcodeCode})
                </span>
              </p>
            </div>

            <div className="flex items-center gap-3">
              {scannedReadout.scannedTotal !== null && (
                <div className="text-right">
                  <p className="text-[11px] font-medium text-emerald-900">
                    Totale scontrino
                  </p>
                  <p className="font-mono text-2xl font-bold text-zinc-950 tabular-nums">
                    {formatEuro(scannedReadout.scannedTotal)}
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => setScannedReadout(null)}
                aria-label="Chiudi lettura codice a barre"
                className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-white/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="bg-white border border-emerald-200 rounded-lg p-3.5 space-y-2 text-xs">
            {scannedReadout.matchedOrder ? (
              <>
                <div className="space-y-1">
                  {scannedReadout.matchedOrder.items.map((item) => (
                    <div
                      key={item.cartItemId}
                      className="flex items-center justify-between gap-3 text-zinc-800"
                    >
                      <span>
                        <strong className="font-mono">{item.quantity}×</strong>{' '}
                        {item.menuItem.name}
                        {item.variantLabel ? ` (${item.variantLabel})` : ''}
                      </span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatEuro(item.unitPrice * item.quantity)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="pt-2 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-2 font-semibold text-zinc-900">
                  <span>
                    Subtotale:{' '}
                    <span className="font-mono tabular-nums">
                      {formatEuro(
                        scannedReadout.scannedSubtotal ??
                          scannedReadout.matchedOrder.subtotal
                      )}
                    </span>
                  </span>
                  <span>
                    Totale letto:{' '}
                    <span className="font-mono tabular-nums text-emerald-800">
                      {formatEuro(
                        scannedReadout.scannedTotal ??
                          scannedReadout.matchedOrder.total
                      )}
                    </span>
                  </span>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-zinc-800">
                <span>
                  Importo letto direttamente dal codice a barre (ordine non più presente in registro):
                </span>
                <span className="font-mono font-bold text-zinc-950 tabular-nums">
                  {scannedReadout.scannedSubtotal !== null &&
                  scannedReadout.scannedTotal !== null &&
                  scannedReadout.scannedSubtotal !== scannedReadout.scannedTotal
                    ? `Subtotale ${formatEuro(scannedReadout.scannedSubtotal)} · Totale ${formatEuro(scannedReadout.scannedTotal)}`
                    : scannedReadout.scannedTotal !== null
                      ? `Totale ${formatEuro(scannedReadout.scannedTotal)}`
                      : 'Importo non codificato'}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Empty State */}
      {filteredOrders.length === 0 ? (
        <div className="p-12 text-center space-y-2 bg-white">
          <ClipboardList className="w-7 h-7 text-zinc-400 mx-auto" />
          <p className="text-sm font-semibold text-zinc-900">
            {orders.length === 0
              ? 'Nessuna comanda nel registro'
              : 'Nessuna comanda trovata con i filtri attuali'}
          </p>
          <p className="text-xs text-zinc-500 max-w-md mx-auto">
            {orders.length === 0
              ? 'Le nuove comande inviate verranno memorizzate qui in ordine di ritiro più vicino, con dettagli completi, importi e codice a barre.'
              : 'Prova a cambiare il filtro di stato o a cancellare il testo di ricerca.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-zinc-200 bg-white">
          {filteredOrders.map((order) => {
            const isCompleted = order.status === 'completata';
            const isCancelled = order.status === 'annullata';
            const isInPrep = order.status === 'in_preparazione';
            const isScannedMatch = scannedOrderId === order.id;

            return (
              <article
                id={`registry-order-${order.id}`}
                key={order.id}
                className={`p-5 space-y-4 transition-colors ${
                  isScannedMatch
                    ? 'bg-amber-50/80 ring-2 ring-inset ring-red-700'
                    : isCompleted || isCancelled
                      ? 'bg-zinc-50/60'
                      : 'bg-white'
                }`}
              >
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm font-semibold text-zinc-900">
                      <span className="font-mono text-base font-bold text-zinc-950 tabular-nums">
                        #{order.orderNumber}
                      </span>
                      <span className="text-zinc-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-red-700 tabular-nums">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {[
                            order.pickupDate || order.dateLabel,
                            order.pickupTime
                              ? order.pickupTime.toUpperCase() === 'SUBITO'
                                ? 'SUBITO'
                                : `ore ${order.pickupTime}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      <span className="text-zinc-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-1 uppercase text-xs font-bold text-zinc-800">
                        {order.deliveryMode === 'tavolo' ? (
                          <UtensilsCrossed className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {order.deliveryMode === 'tavolo'
                            ? order.tableNumber
                              ? `Tavolo ${order.tableNumber}`
                              : 'Tavolo'
                            : 'Asporto'}
                        </span>
                      </span>
                    </div>

                    <p className="text-xs text-zinc-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>Inviata il {order.dateLabel} alle {order.timestamp}</span>
                      {order.orderSource === 'qr' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-red-700">Ordine QR</span>
                        </>
                      )}
                      {order.customerName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-zinc-900">
                            {order.customerName}
                          </span>
                        </>
                      )}
                      {order.customerPhone && (
                        <>
                          <span aria-hidden="true">·</span>
                          <a
                            href={`tel:+39${order.customerPhone.replace(/\D/g, '')}`}
                            className="inline-flex items-center gap-1 font-mono text-zinc-800 hover:underline tabular-nums"
                          >
                            <Phone className="w-3 h-3 shrink-0" />
                            <span>{order.customerPhone}</span>
                          </a>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <OrderBarcode
                      orderNumber={order.orderNumber}
                      total={order.total}
                      subtotal={order.subtotal}
                      compact
                    />

                    <div className="flex flex-col items-end gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold whitespace-nowrap ${
                          isCompleted
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                            : isInPrep
                              ? 'border-amber-300 bg-amber-50 text-amber-950'
                              : isCancelled
                                ? 'border-zinc-300 bg-zinc-100 text-zinc-600'
                                : 'border-red-300 bg-red-50 text-red-900'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{getStatusLabel(order.status)}</span>
                      </span>

                      <span className="font-mono text-base font-bold text-zinc-950 tabular-nums whitespace-nowrap">
                        {formatEuro(order.total)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Items */}
                <div className="border-t border-b border-zinc-200 py-3 space-y-2.5 text-sm">
                  {order.items.map((item) => (
                    <div
                      key={item.cartItemId}
                      className="flex items-start justify-between gap-4"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="font-semibold text-zinc-900">
                          <span className="font-mono text-zinc-500 mr-1.5">
                            {item.quantity}×
                          </span>
                          {item.menuItem.name}
                          {item.variantLabel && (
                            <span className="ml-1.5 font-mono text-xs text-zinc-600">
                              ({item.variantLabel})
                            </span>
                          )}
                        </p>
                        {item.dough && (
                          <p className="text-xs text-zinc-600">{item.dough.name}</p>
                        )}
                        {item.removedIngredients &&
                          item.removedIngredients.length > 0 && (
                            <p className="inline-block px-2 py-0.5 rounded bg-red-50 border border-red-300 text-xs font-bold text-red-800 uppercase">
                              SENZA: {item.removedIngredients.join(', ')}
                            </p>
                          )}
                        {item.extras.length > 0 && (
                          <p className="inline-block px-2 py-0.5 rounded bg-amber-50 border border-amber-300 text-xs font-bold text-zinc-900 uppercase">
                            + AGGIUNTE: {item.extras.map((e) => e.name).join(', ')}
                          </p>
                        )}
                        {item.itemNote && (
                          <p className="text-xs text-zinc-600 italic">
                            Nota: {item.itemNote}
                          </p>
                        )}
                      </div>
                      <span className="font-mono text-xs font-medium text-zinc-900 tabular-nums shrink-0">
                        {formatEuro(item.unitPrice * item.quantity)}
                      </span>
                    </div>
                  ))}
                </div>

                {order.kitchenNotes && (
                  <p className="text-xs text-zinc-700 bg-zinc-50 border border-zinc-200 rounded-lg px-3 py-2">
                    <strong className="text-zinc-900">Note cucina:</strong>{' '}
                    {order.kitchenNotes}
                  </p>
                )}

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        ['nuova', 'Nuova'],
                        ['in_preparazione', 'In preparazione'],
                        ['completata', 'Completata'],
                        ['annullata', 'Annullata'],
                      ] as const
                    ).map(([st, label]) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => onUpdateStatus(order.id, st)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
                          order.status === st
                            ? 'bg-zinc-900 border-zinc-900 text-white'
                            : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-100'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onSendOrderToCassa && order.status !== 'annullata' && (
                      <button
                        type="button"
                        onClick={() => onSendOrderToCassa(order)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Calculator className="w-3.5 h-3.5 shrink-0" />
                        <span>Stampa e Vai in Cassa</span>
                      </button>
                    )}
                    {onEditOrder && (
                      <button
                        type="button"
                        onClick={() => onEditOrder(order)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-800 transition-colors whitespace-nowrap"
                      >
                        <Pencil className="w-3.5 h-3.5 shrink-0" />
                        <span>Modifica</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onPrintOrder(order)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-800 transition-colors whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5 shrink-0" />
                      <span>Stampa</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteOrder(order.id)}
                      aria-label={`Elimina comanda #${order.orderNumber}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-500 hover:text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Elimina</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <CameraModal
        isOpen={isCameraScannerOpen}
        mode="barcode"
        title="Scansiona codice a barre scontrino"
        onClose={() => setIsCameraScannerOpen(false)}
        onScanBarcode={(code) => {
          setStatusFilter('tutte');
          setSearchQuery(code);
          highlightMatchingOrder(code);
        }}
      />
    </div>
  );
}
