import { useMemo, useState } from 'react';
import {
  Calculator,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import type { CartItem, OrderReceipt, OrderStation, OrderStatus } from '../types/pizzeria';
import {
  getActiveOrderStations,
  getItemStation,
  getOrderStatusForStation,
  sortOrdersByNearestPickup,
} from '../data/menuData';

export type SubRegistryView = 'pizzeria' | 'fritti' | 'entrambi';
export type StatusFilter = 'tutti' | 'attivi' | 'completati';

interface KitchenSubRegistriesProps {
  orders: OrderReceipt[];
  activeView: SubRegistryView;
  onChangeView: (view: SubRegistryView) => void;
  onUpdateStatus: (orderId: string, station: OrderStation, status: OrderStatus) => void;
  onCloseAndSendToCassa?: (order: OrderReceipt, station: OrderStation) => void;
  onDeleteOrder: (orderId: string, station: OrderStation) => void;
  onClearStation: (station: OrderStation) => void;
  onEditOrder?: (order: OrderReceipt) => void;
  onAddOrder?: () => void;
  onClose: () => void;
  onOpenStandalonePizzeria?: () => void;
}

function stripPricesFromText(text: string): string {
  return text
    .replace(/\s*\(€\s*[\d.,]+\)/gi, '')
    .replace(/€\s*[\d.,]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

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

function KitchenItemRow({
  item,
  stationLabel,
}: {
  item: CartItem;
  stationLabel?: string;
}) {
  const removedSet = new Set(item.removedIngredients ?? []);
  const activeBaseIngredients = (item.menuItem.baseIngredients ?? []).filter(
    (ing) => !removedSet.has(ing)
  );
  const fallbackDescription =
    activeBaseIngredients.length === 0 && (item.menuItem.baseIngredients?.length ?? 0) === 0
      ? stripPricesFromText(item.menuItem.description)
      : '';

  return (
    <div className="py-3.5 first:pt-0 last:pb-0 space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-base sm:text-lg font-bold text-zinc-900 leading-snug">
          <span className="font-mono tabular-nums text-red-700 mr-2">
            {item.quantity}×
          </span>
          <span>{item.menuItem.name}</span>
          {item.variantLabel && (
            <span className="ml-2 font-mono text-sm font-semibold text-zinc-700">
              ({item.variantLabel})
            </span>
          )}
        </p>
        {stationLabel && (
          <span className="text-xs font-semibold text-zinc-500 whitespace-nowrap">
            {stationLabel}
          </span>
        )}
      </div>

      {item.dough && (
        <p className="text-sm font-semibold text-zinc-800">
          Impasto: <span className="text-zinc-950">{item.dough.name}</span>
        </p>
      )}

      {activeBaseIngredients.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-zinc-600">
            Ingredienti base:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {activeBaseIngredients.map((ing) => (
              <span
                key={ing}
                className="inline-block rounded-md border border-zinc-300 bg-zinc-50 px-2.5 py-1 text-sm sm:text-base font-semibold text-zinc-900"
              >
                {ing}
              </span>
            ))}
          </div>
        </div>
      )}

      {fallbackDescription && (
        <p className="text-sm sm:text-base font-medium text-zinc-800 leading-relaxed">
          {fallbackDescription}
        </p>
      )}

      {item.removedIngredients && item.removedIngredients.length > 0 && (
        <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm sm:text-base font-bold text-red-900 uppercase tracking-wide">
          SENZA: {item.removedIngredients.join(', ')}
        </div>
      )}

      {item.extras.length > 0 && (
        <div className="rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-sm sm:text-base font-bold text-zinc-950 uppercase tracking-wide">
          + AGGIUNTE: {item.extras.map((ex) => ex.name).join(', ')}
        </div>
      )}

      {item.itemNote && (
        <div className="rounded-lg border border-zinc-300 bg-zinc-100 px-3 py-2 text-sm font-semibold text-zinc-900">
          Nota articolo: {item.itemNote}
        </div>
      )}
    </div>
  );
}

interface StationColumnProps {
  station: OrderStation;
  title: string;
  subtitle: string;
  orders: OrderReceipt[];
  statusFilter: StatusFilter;
  onUpdateStatus: (orderId: string, station: OrderStation, status: OrderStatus) => void;
  onCloseAndSendToCassa?: (order: OrderReceipt, station: OrderStation) => void;
  onDeleteOrder: (orderId: string, station: OrderStation) => void;
  onClearStation: (station: OrderStation) => void;
  onEditOrder?: (order: OrderReceipt) => void;
}

export function StationColumn({
  station,
  title,
  subtitle,
  orders,
  statusFilter,
  onUpdateStatus,
  onCloseAndSendToCassa,
  onDeleteOrder,
  onClearStation,
  onEditOrder,
}: StationColumnProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  const stationOrders = useMemo(() => {
    const sorted = sortOrdersByNearestPickup(orders);
    return sorted.filter((order) => {
      const activeStations = getActiveOrderStations(order);
      if (!activeStations.includes(station)) return false;
      const st = getOrderStatusForStation(order, station);
      if (statusFilter === 'attivi') {
        return st === 'nuova' || st === 'in_preparazione';
      }
      if (statusFilter === 'completati') {
        return st === 'completata';
      }
      return true;
    });
  }, [orders, station, statusFilter]);

  const totalStationOrdersCount = useMemo(
    () =>
      orders.filter((order) => getActiveOrderStations(order).includes(station)).length,
    [orders, station]
  );

  return (
    <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden flex flex-col">
      {/* Station Header */}
      <div className="px-5 py-4 border-b border-zinc-200 bg-zinc-50 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
              station === 'pizzeria'
                ? 'bg-red-700 text-white'
                : 'bg-zinc-900 text-white'
            }`}
          >
            {station === 'pizzeria' ? (
              <Flame className="w-4 h-4" />
            ) : (
              <Utensils className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-lg font-semibold text-zinc-900 truncate">
              {title}
            </h3>
            <p className="text-xs text-zinc-500">
              {subtitle} ·{' '}
              <span className="font-mono tabular-nums font-semibold text-zinc-700">
                {stationOrders.length} {stationOrders.length === 1 ? 'ordine' : 'ordini'}
              </span>
            </p>
          </div>
        </div>

        {totalStationOrdersCount > 0 && (
          <div>
            {confirmClear ? (
              <div className="inline-flex items-center gap-2 bg-white border border-zinc-300 rounded-lg px-2.5 py-1.5 text-xs">
                <span className="text-zinc-700 font-medium">Svuotare?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearStation(station);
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-xs font-medium text-zinc-700 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>Pulisci reparto</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Orders List (NO PRICES) */}
      {stationOrders.length === 0 ? (
        <div className="p-10 text-center space-y-1.5">
          <p className="text-sm font-semibold text-zinc-900">
            Nessun ordine in questo sottoregistro
          </p>
          <p className="text-xs text-zinc-500">
            {statusFilter === 'tutti'
              ? 'Gli ordini inviati per questo reparto appariranno qui senza prezzi, con gli ingredienti in evidenza.'
              : 'Nessun ordine corrisponde al filtro selezionato.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-zinc-200">
          {stationOrders.map((order) => {
            const hasPizzeria = order.items.some(
              (item) => getItemStation(item.menuItem) === 'pizzeria'
            );
            const hasFritti = order.items.some(
              (item) => getItemStation(item.menuItem) === 'friggitrice'
            );
            const isMixedOrder = hasPizzeria && hasFritti;
            const status = getOrderStatusForStation(order, station);
            const isCompleted = status === 'completata';
            const isInPrep = status === 'in_preparazione';

            return (
              <article
                key={`${station}-${order.id}`}
                className={`p-5 space-y-4 ${
                  isCompleted ? 'bg-zinc-50/70' : 'bg-white'
                }`}
              >
                {/* Order Header Metadata (Zero Pills, Zero Prices) */}
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-zinc-200">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-base sm:text-lg font-bold text-zinc-900">
                      <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-red-700">
                        <Clock className="w-4 h-4 shrink-0" />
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
                        /
                      </span>
                      <span className="uppercase tracking-wide text-sm sm:text-base text-zinc-900">
                        {order.deliveryMode === 'tavolo'
                          ? order.tableNumber
                            ? `Tavolo ${order.tableNumber}`
                            : 'Tavolo'
                          : 'Asporto'}
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm text-zinc-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-mono font-semibold text-zinc-800">
                        Comanda #{order.orderNumber}
                      </span>
                      {order.customerName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-zinc-800">
                            {order.customerName}
                          </span>
                        </>
                      )}
                      {order.customerPhone && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-zinc-700">
                            Tel: {order.customerPhone}
                          </span>
                        </>
                      )}
                      {isMixedOrder && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-red-700">
                            Comanda mista (Pizzeria + Fritti) · ordine completo
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  {/* Status Indicator (explicit text + icon, not color-only) */}
                  <div
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold whitespace-nowrap ${
                      isCompleted
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : isInPrep
                          ? 'border-amber-300 bg-amber-50 text-amber-950'
                          : 'border-red-300 bg-red-50 text-red-900'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{getStatusLabel(status)}</span>
                  </div>
                </div>

                {/* Items with High-Visibility Ingredients (Complete Order for Mixed Orders) */}
                <div className="divide-y divide-zinc-100">
                  {order.items.map((item) => (
                    <KitchenItemRow
                      key={item.cartItemId}
                      item={item}
                      stationLabel={
                        isMixedOrder
                          ? getItemStation(item.menuItem) === 'pizzeria'
                            ? 'Pizzeria'
                            : 'Fritti'
                          : undefined
                      }
                    />
                  ))}
                </div>

                {/* Order-level Kitchen Notes */}
                {order.kitchenNotes && (
                  <div className="rounded-lg border border-zinc-300 bg-zinc-100 px-3.5 py-2.5 text-sm font-semibold text-zinc-900">
                    Note cucina: {order.kitchenNotes}
                  </div>
                )}

                {/* Station Action Controls */}
                <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100">
                  <div className="flex flex-wrap items-center gap-2">
                    {!isInPrep && !isCompleted && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateStatus(order.id, station, 'in_preparazione')
                        }
                        className="px-3 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-xs font-semibold text-zinc-800 transition-colors whitespace-nowrap"
                      >
                        Segna in preparazione
                      </button>
                    )}
                    {!isCompleted ? (
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(order.id, station, 'completata')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Segna completata</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(order.id, station, 'nuova')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-xs font-medium text-zinc-700 transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                        <span>Riapri ordine</span>
                      </button>
                    )}
                    {onCloseAndSendToCassa && order.status !== 'annullata' && (
                      <button
                        type="button"
                        onClick={() => onCloseAndSendToCassa(order, station)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Calculator className="w-3.5 h-3.5 shrink-0" />
                        <span>Chiudi, Stampa e Vai in Cassa</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onEditOrder && (
                      <button
                        type="button"
                        onClick={() => onEditOrder(order)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-xs font-semibold text-zinc-800 transition-colors whitespace-nowrap"
                      >
                        <Pencil className="w-3.5 h-3.5 shrink-0" />
                        <span>Modifica</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onDeleteOrder(order.id, station)}
                      aria-label={`Rimuovi comanda #${order.orderNumber} da ${title}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-500 hover:text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Rimuovi</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function KitchenSubRegistries({
  orders,
  activeView,
  onChangeView,
  onUpdateStatus,
  onCloseAndSendToCassa,
  onDeleteOrder,
  onClearStation,
  onEditOrder,
  onAddOrder,
  onClose,
  onOpenStandalonePizzeria,
}: KitchenSubRegistriesProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('tutti');
  const [copiedSubAppLink, setCopiedSubAppLink] = useState(false);

  const handleCopyStandaloneLink = async () => {
    const publicOrigin = window.location.origin.replace(/:\/\/ais-dev-/i, '://ais-pre-');
    const url = `${publicOrigin}/?app=pizzeria`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSubAppLink(true);
      window.setTimeout(() => setCopiedSubAppLink(false), 2200);
    } catch {
      // Ignore clipboard permission restrictions
    }
  };

  const pizzeriaCount = useMemo(
    () => orders.filter((o) => getActiveOrderStations(o).includes('pizzeria')).length,
    [orders]
  );
  const frittiCount = useMemo(
    () => orders.filter((o) => getActiveOrderStations(o).includes('friggitrice')).length,
    [orders]
  );

  return (
    <section className="space-y-6">
      {/* Control Header */}
      <div className="bg-white border border-zinc-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-semibold text-zinc-900">
            {activeView === 'pizzeria'
              ? 'Sottoregistro Pizzeria'
              : activeView === 'fritti'
                ? 'Sottoregistro Fritti'
                : 'Sottoregistri Pizzeria e Fritti'}
          </h2>
          <p className="text-xs sm:text-sm text-zinc-500">
            Solo ordini per la preparazione con ingredienti in evidenza e senza prezzi · Ordinati dal ritiro più vicino
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Station Segmented Switcher */}
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 border border-zinc-200">
            <button
              type="button"
              onClick={() => onChangeView('pizzeria')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'pizzeria'
                  ? 'bg-red-700 text-white'
                  : 'text-zinc-700 hover:text-zinc-950'
              }`}
            >
              <Flame className="w-3.5 h-3.5 shrink-0" />
              <span>Pizzeria</span>
              <span className="font-mono tabular-nums opacity-85">({pizzeriaCount})</span>
            </button>

            <button
              type="button"
              onClick={() => onChangeView('fritti')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'fritti'
                  ? 'bg-zinc-900 text-white'
                  : 'text-zinc-700 hover:text-zinc-950'
              }`}
            >
              <Utensils className="w-3.5 h-3.5 shrink-0" />
              <span>Fritti</span>
              <span className="font-mono tabular-nums opacity-85">({frittiCount})</span>
            </button>

            <button
              type="button"
              onClick={() => onChangeView('entrambi')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeView === 'entrambi'
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-zinc-700 hover:text-zinc-950'
              }`}
            >
              Affiancati
            </button>
          </div>

          {/* Status Filter */}
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 border border-zinc-200">
            <button
              type="button"
              onClick={() => setStatusFilter('tutti')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === 'tutti'
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Tutti
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('attivi')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === 'attivi'
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Da preparare
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('completati')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === 'completati'
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              Completati
            </button>
          </div>

          {onAddOrder && (
            <button
              type="button"
              onClick={onAddOrder}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>Aggiungi ordine</span>
            </button>
          )}

          {activeView === 'pizzeria' && (
            <>
              <button
                type="button"
                onClick={handleCopyStandaloneLink}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-700 transition-colors whitespace-nowrap shrink-0"
              >
                {copiedSubAppLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span className="text-emerald-800 font-semibold">Link copiato</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span>Link sotto-app</span>
                  </>
                )}
              </button>

              <a
                href="?app=pizzeria"
                onClick={(e) => {
                  if (onOpenStandalonePizzeria) {
                    e.preventDefault();
                    onOpenStandalonePizzeria();
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>Apri Sotto-app</span>
              </a>
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-800 transition-colors whitespace-nowrap shrink-0"
          >
            <X className="w-3.5 h-3.5 shrink-0" />
            <span>Torna al Menu</span>
          </button>
        </div>
      </div>

      {/* Sub-Registry Boards */}
      {activeView === 'pizzeria' && (
        <StationColumn
          station="pizzeria"
          title="Sottoregistro Pizzeria"
          subtitle="Pizze e comande miste complete"
          orders={orders}
          statusFilter={statusFilter}
          onUpdateStatus={onUpdateStatus}
          onCloseAndSendToCassa={onCloseAndSendToCassa}
          onDeleteOrder={onDeleteOrder}
          onClearStation={onClearStation}
          onEditOrder={onEditOrder}
        />
      )}

      {activeView === 'fritti' && (
        <StationColumn
          station="friggitrice"
          title="Sottoregistro Fritti"
          subtitle="Fritti, teglie e comande miste complete"
          orders={orders}
          statusFilter={statusFilter}
          onUpdateStatus={onUpdateStatus}
          onCloseAndSendToCassa={onCloseAndSendToCassa}
          onDeleteOrder={onDeleteOrder}
          onClearStation={onClearStation}
          onEditOrder={onEditOrder}
        />
      )}

      {activeView === 'entrambi' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
          <StationColumn
            station="pizzeria"
            title="Sottoregistro Pizzeria"
            subtitle="Pizze e comande miste complete"
            orders={orders}
            statusFilter={statusFilter}
            onUpdateStatus={onUpdateStatus}
            onCloseAndSendToCassa={onCloseAndSendToCassa}
            onDeleteOrder={onDeleteOrder}
            onClearStation={onClearStation}
            onEditOrder={onEditOrder}
          />
          <StationColumn
            station="friggitrice"
            title="Sottoregistro Fritti"
            subtitle="Fritti, teglie e comande miste complete"
            orders={orders}
            statusFilter={statusFilter}
            onUpdateStatus={onUpdateStatus}
            onCloseAndSendToCassa={onCloseAndSendToCassa}
            onDeleteOrder={onDeleteOrder}
            onClearStation={onClearStation}
            onEditOrder={onEditOrder}
          />
        </div>
      )}
    </section>
  );
}
