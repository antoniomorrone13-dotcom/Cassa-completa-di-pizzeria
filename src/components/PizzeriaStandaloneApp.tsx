import { useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, Flame, Plus, X } from 'lucide-react';
import type { OrderReceipt, OrderStation, OrderStatus } from '../types/pizzeria';
import {
  BRAND_NAME,
  getActiveOrderStations,
  getOrderStatusForStation,
} from '../data/menuData';
import { StationColumn, type StatusFilter } from './KitchenSubRegistries';

interface PizzeriaStandaloneAppProps {
  orders: OrderReceipt[];
  ordersSyncError: string | null;
  onDismissSyncError: () => void;
  onUpdateStatus: (
    orderId: string,
    station: OrderStation,
    status: OrderStatus
  ) => void;
  onDeleteOrder: (orderId: string, station: OrderStation) => void;
  onClearStation: (station: OrderStation) => void;
  onAddOrder?: () => void;
  onEditOrder?: (order: OrderReceipt) => void;
  onOpenFullApp?: () => void;
  onSwitchToCassa?: () => void;
}

export function PizzeriaStandaloneApp({
  orders,
  ordersSyncError,
  onDismissSyncError,
  onUpdateStatus,
  onDeleteOrder,
  onClearStation,
  onAddOrder,
  onEditOrder,
  onOpenFullApp,
  onSwitchToCassa,
}: PizzeriaStandaloneAppProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('tutti');

  const pendingCount = useMemo(
    () =>
      orders.filter((o) => {
        if (!getActiveOrderStations(o).includes('pizzeria')) return false;
        const st = getOrderStatusForStation(o, 'pizzeria');
        return st === 'nuova' || st === 'in_preparazione';
      }).length,
    [orders]
  );

  return (
    <div className="min-h-screen w-full overflow-x-clip flex flex-col bg-zinc-50 text-zinc-900">
      <header className="sticky top-0 z-40 bg-zinc-900 text-white border-b border-zinc-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-red-700 text-white flex items-center justify-center shrink-0">
              <Flame className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-white truncate">
                Registro Pizzeria
              </h1>
              <p className="text-xs text-zinc-400 truncate">
                {BRAND_NAME} ·{' '}
                <span className="font-mono tabular-nums text-zinc-200">
                  {pendingCount} {pendingCount === 1 ? 'attivo' : 'attivi'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="tablist"
              aria-label="Filtra ordini pizzeria"
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-800 border border-zinc-700"
            >
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === 'tutti'}
                onClick={() => setStatusFilter('tutti')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === 'tutti'
                    ? 'bg-white text-zinc-900 shadow-sm font-semibold'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Tutti
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === 'attivi'}
                onClick={() => setStatusFilter('attivi')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === 'attivi'
                    ? 'bg-white text-zinc-900 shadow-sm font-semibold'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Da preparare
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === 'completati'}
                onClick={() => setStatusFilter('completati')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === 'completati'
                    ? 'bg-white text-zinc-900 shadow-sm font-semibold'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Completati
              </button>
            </div>

            {onAddOrder && (
              <button
                type="button"
                onClick={onAddOrder}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Aggiungi ordine</span>
              </button>
            )}

            {onOpenFullApp && (
              <button
                type="button"
                onClick={onOpenFullApp}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span>App completa</span>
              </button>
            )}

            {onSwitchToCassa ? (
              <button
                type="button"
                onClick={onSwitchToCassa}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-zinc-100 text-zinc-900 text-xs font-bold transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span>Torna alla cassa</span>
              </button>
            ) : (
              <a
                href="?app=cassa"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-zinc-100 text-zinc-900 text-xs font-bold transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span>Torna alla cassa</span>
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        {ordersSyncError && (
          <div
            role="alert"
            className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs sm:text-sm text-amber-900 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>{ordersSyncError}</span>
            </div>
            <button
              type="button"
              onClick={onDismissSyncError}
              aria-label="Chiudi avviso sincronizzazione"
              className="p-1 text-amber-700 hover:text-amber-950 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <StationColumn
          station="pizzeria"
          title="Comande Pizzeria"
          subtitle="Solo ordini pizzeria con ingredienti in evidenza e senza prezzi · Ordinati dal ritiro più vicino"
          orders={orders}
          statusFilter={statusFilter}
          onUpdateStatus={onUpdateStatus}
          onDeleteOrder={onDeleteOrder}
          onClearStation={onClearStation}
          onEditOrder={onEditOrder}
        />
      </main>
    </div>
  );
}
