import { useCallback, useEffect, useState } from 'react';
import { Calculator, UtensilsCrossed } from 'lucide-react';
import { ListinoPizzeriaApp } from './components/ListinoPizzeriaApp';
import {
  OverdueClosureOutcome,
  OverdueCorrispettiviModal,
  dismissOverduePromptForThisLoad,
  isOverduePromptDismissedThisLoad,
} from './components/OverdueCorrispettiviModal';
import { PuntoCassaApp, PuntoCassaTab } from './components/PuntoCassaApp';
import {
  DEFAULT_HARDWARE_CONNECTIONS,
  DEFAULT_STORE_SETTINGS,
} from './data/initialProducts';
import { formatSupabaseError } from './lib/supabase';
import { computeActiveCashSessionSummary } from './services/cashSessionStorage';
import {
  DispatchResult,
  sendCorrispettiviClosureToRt,
} from './services/hardwareBridge';
import { resolveNormalizedLoyaltyQrConfig } from './services/loyaltyQrService';
import {
  closeCashSessionInSupabase,
  fetchCashSessionsFromSupabase,
  fetchMovementsAndReceiptsFromSupabase,
  fetchProductsFromSupabase,
} from './services/supabasePosService';
import type { OrderReceipt } from './types/pizzeria';
import type {
  ActiveCashSessionSummary,
  Receipt,
  StoreSettings,
} from './types/pos';
import {
  getPosBusinessDayKey,
  isCashSessionOverdueFor2AmClosure,
  roundCurrency,
} from './utils/posCalculations';
import { playSoftCassaBeep } from './utils/posSound';

type UnifiedAppMode = 'listino' | 'cassa';

export interface PendingComandaTransfer {
  order: OrderReceipt;
  autoPrint?: boolean;
  targetStation?: 1 | 2;
}

const PENDING_COMANDA_STORAGE_KEY = 'morrone_pending_comanda_cassa_v1';
const POS_SETTINGS_STORAGE_KEY = 'fornobanco_settings_v1';

function loadStartupStoreSettings(): StoreSettings {
  if (typeof window === 'undefined') return DEFAULT_STORE_SETTINGS;
  try {
    const raw = window.localStorage.getItem(POS_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_STORE_SETTINGS;
    const saved = JSON.parse(raw) as Partial<StoreSettings>;
    return {
      ...DEFAULT_STORE_SETTINGS,
      ...saved,
      connections: {
        rt: {
          ...DEFAULT_HARDWARE_CONNECTIONS.rt,
          ...(saved.connections?.rt || {}),
        },
        comandaPrinter: {
          ...DEFAULT_HARDWARE_CONNECTIONS.comandaPrinter!,
          ...(saved.connections?.comandaPrinter || {}),
        },
        posBancomat: {
          ...DEFAULT_HARDWARE_CONNECTIONS.posBancomat,
          ...(saved.connections?.posBancomat || {}),
        },
        posCreditCard: {
          ...DEFAULT_HARDWARE_CONNECTIONS.posCreditCard,
          ...(saved.connections?.posCreditCard || {}),
        },
      },
      loyaltyQr: resolveNormalizedLoyaltyQrConfig(saved.loyaltyQr),
    };
  } catch {
    return DEFAULT_STORE_SETTINGS;
  }
}

function readStoredPendingComanda(): PendingComandaTransfer | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PENDING_COMANDA_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') {
      const maybeWrapper = parsed as Partial<PendingComandaTransfer>;
      if (
        maybeWrapper.order &&
        typeof maybeWrapper.order.id === 'string' &&
        Array.isArray(maybeWrapper.order.items)
      ) {
        return {
          order: maybeWrapper.order,
          autoPrint: maybeWrapper.autoPrint !== false,
          targetStation:
            maybeWrapper.targetStation === 2
              ? 2
              : maybeWrapper.targetStation === 1
                ? 1
                : undefined,
        };
      }
      const legacyOrder = parsed as OrderReceipt;
      if (typeof legacyOrder.id === 'string' && Array.isArray(legacyOrder.items)) {
        return { order: legacyOrder, autoPrint: true };
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function detectQrOrderMode(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const qrParam = (
    params.get('qr') ??
    params.get('source') ??
    params.get('mode') ??
    ''
  )
    .trim()
    .toLowerCase();
  if (qrParam === '1' || qrParam === 'true' || qrParam === 'qr') {
    return true;
  }
  const cleanHash = window.location.hash.replace(/^#/, '').toLowerCase();
  return cleanHash === 'qr' || cleanHash === 'listino-qr';
}

function detectInitialAppMode(): UnifiedAppMode {
  if (typeof window === 'undefined') return 'cassa';
  if (detectQrOrderMode()) return 'listino';
  const params = new URLSearchParams(window.location.search);
  const appParam = (params.get('app') ?? params.get('view') ?? '')
    .trim()
    .toLowerCase();
  if (appParam === 'listino' || appParam === 'pizzeria' || appParam === 'registro-pizzeria') {
    return 'listino';
  }
  if (appParam === 'cassa' || appParam === 'pos' || appParam === 'punto-cassa') {
    return 'cassa';
  }
  const cleanPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  if (cleanPath === '/listino' || cleanPath === '/registro-pizzeria' || cleanPath === '/pizzeria') {
    return 'listino';
  }
  if (cleanPath === '/cassa' || cleanPath === '/pos' || cleanPath === '/punto-cassa') {
    return 'cassa';
  }
  const cleanHash = window.location.hash.replace(/^#/, '').toLowerCase();
  if (cleanHash === 'listino' || cleanHash === 'registro-pizzeria' || cleanHash === 'pizzeria') {
    return 'listino';
  }
  return 'cassa';
}

export default function App() {
  const [activeApp, setActiveApp] = useState<UnifiedAppMode>(detectInitialAppMode);
  const [isQrOrderMode, setIsQrOrderMode] = useState<boolean>(detectQrOrderMode);
  const [cassaInitialTab, setCassaInitialTab] = useState<PuntoCassaTab>('cassa');
  const [pendingComandaForCassa, setPendingComandaForCassa] =
    useState<PendingComandaTransfer | null>(readStoredPendingComanda);
  const [overdueStartup, setOverdueStartup] = useState<{
    activeSession: ActiveCashSessionSummary;
    receipts: Receipt[];
    storeSettings: StoreSettings;
  } | null>(null);
  const [overdueSubmitting, setOverdueSubmitting] = useState(false);

  useEffect(() => {
    const syncFromUrl = () => {
      setActiveApp(detectInitialAppMode());
      setIsQrOrderMode(detectQrOrderMode());
    };
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener('hashchange', syncFromUrl);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener('hashchange', syncFromUrl);
    };
  }, []);

  // Check on app startup/reopen even when landing on Listino Pizzeria
  useEffect(() => {
    if (activeApp !== 'listino' || isOverduePromptDismissedThisLoad()) return;
    let cancelled = false;

    const checkOverdueAtStartup = async () => {
      try {
        const { openSession } = await fetchCashSessionsFromSupabase();
        if (!openSession || !isCashSessionOverdueFor2AmClosure(openSession)) {
          return;
        }
        const startupSettings = loadStartupStoreSettings();
        const products = await fetchProductsFromSupabase();
        const { movements, receipts } = await fetchMovementsAndReceiptsFromSupabase(
          products,
          startupSettings
        );
        const summary = computeActiveCashSessionSummary(openSession, movements);
        if (!cancelled && summary && !isOverduePromptDismissedThisLoad()) {
          setOverdueStartup({
            activeSession: summary,
            receipts,
            storeSettings: startupSettings,
          });
        }
      } catch {
        // Ignore transient offline errors on startup check; PuntoCassaApp checks again
      }
    };

    void checkOverdueAtStartup();
    return () => {
      cancelled = true;
    };
  }, [activeApp]);

  useEffect(() => {
    if (activeApp === 'cassa') {
      document.title = 'Cassa + Pizzeria Morrone · Punto Cassa';
    } else {
      document.title = 'Cassa + Pizzeria Morrone';
    }
  }, [activeApp]);

  const switchApp = useCallback((nextApp: UnifiedAppMode, targetTab?: PuntoCassaTab) => {
    if (nextApp === 'cassa') {
      setCassaInitialTab(targetTab || 'cassa');
    }
    setIsQrOrderMode(false);
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete('qr');
      nextUrl.searchParams.delete('source');
      nextUrl.searchParams.delete('mode');
      if (nextApp === 'listino') {
        nextUrl.searchParams.set('app', 'listino');
        nextUrl.searchParams.delete('view');
      } else {
        nextUrl.searchParams.delete('app');
        nextUrl.searchParams.delete('view');
      }
      window.history.pushState(null, '', nextUrl.toString());
    } catch {
      // Ignore history errors in sandboxed iframes
    }
    setActiveApp(nextApp);
    if (nextApp === 'listino') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handleExecuteStartupOverdueClosure = useCallback(
    async ({
      countedCash,
      notes,
      sendRt,
    }: {
      countedCash: number;
      notes: string;
      sendRt: boolean;
    }): Promise<OverdueClosureOutcome> => {
      if (!overdueStartup) {
        return { closed: false, error: 'Nessuna sessione attiva.' };
      }
      setOverdueSubmitting(true);
      try {
        const { activeSession, receipts, storeSettings } = overdueStartup;
        const rtConfig = storeSettings.connections?.rt || DEFAULT_HARDWARE_CONNECTIONS.rt;
        let rtResult: DispatchResult | undefined;

        if (sendRt && rtConfig.enabled) {
          const openBusinessDay = getPosBusinessDayKey(
            new Date(activeSession.session.aperturaOra)
          );
          const openMs = new Date(activeSession.session.aperturaOra).getTime();
          const dayReceipts = receipts.filter(
            (r) =>
              new Date(r.timestamp).getTime() >= openMs ||
              getPosBusinessDayKey(new Date(r.timestamp)) === openBusinessDay
          );
          const valid = dayReceipts.filter((r) => r.status === 'completed');
          const voided = dayReceipts.filter((r) => r.status === 'voided');
          const voidedTotal = roundCurrency(
            voided.reduce((s, r) => s + r.totalGross, 0)
          );
          const totalGross = Math.max(
            roundCurrency(valid.reduce((s, r) => s + r.totalGross, 0)),
            roundCurrency(
              activeSession.venditeContanti + activeSession.totaleCarta
            )
          );

          rtResult = await sendCorrispettiviClosureToRt(
            rtConfig,
            {
              sessionId: activeSession.session.id,
              aperturaOra: activeSession.session.aperturaOra,
              businessDayLabel: openBusinessDay,
              receiptsCount: valid.length,
              voidedCount: voided.length,
              voidedTotal,
              totalGross,
              cashExpected: activeSession.totaleContantiAtteso,
              cashCounted: countedCash,
              cashDifference: roundCurrency(
                countedCash - activeSession.totaleContantiAtteso
              ),
              cardTotal: activeSession.totaleCarta,
              vatMode: storeSettings.vatMode,
            },
            storeSettings
          );
          if (!rtResult.ok) {
            return { closed: false, rtResult };
          }
        }

        await closeCashSessionInSupabase({
          sessionId: activeSession.session.id,
          totaleContantiAtteso: activeSession.totaleContantiAtteso,
          totaleContantiContati: countedCash,
          totaleCarta: activeSession.totaleCarta,
          noteChiusura: notes,
        });

        return {
          closed: true,
          rtResult: rtResult ?? {
            ok: true,
            message:
              'Sessione chiusa correttamente. Ricorda di inviare i corrispettivi anche dal registratore di cassa.',
          },
        };
      } catch (error) {
        return {
          closed: false,
          error: formatSupabaseError(
            error,
            'Impossibile chiudere la sessione cassa su Supabase.'
          ),
        };
      } finally {
        setOverdueSubmitting(false);
      }
    },
    [overdueStartup]
  );

  const handleComandaClosedToCassa = useCallback(
    (
      order: OrderReceipt,
      options?: { autoPrint?: boolean; targetStation?: 1 | 2 }
    ) => {
      const transfer: PendingComandaTransfer = {
        order,
        autoPrint: options?.autoPrint ?? true,
        targetStation: options?.targetStation,
      };
      try {
        window.localStorage.setItem(
          PENDING_COMANDA_STORAGE_KEY,
          JSON.stringify(transfer)
        );
      } catch {
        // ignore storage quota errors
      }
      setPendingComandaForCassa(transfer);
      switchApp('cassa', 'cassa');
    },
    [switchApp]
  );

  const handleConsumePendingComanda = useCallback((orderId: string) => {
    try {
      window.localStorage.removeItem(PENDING_COMANDA_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    setPendingComandaForCassa((prev) =>
      prev && prev.order.id === orderId ? null : prev
    );
  }, []);

  return (
    <div
      className={
        activeApp === 'cassa'
          ? 'h-screen supports-[height:100dvh]:h-dvh flex flex-col overflow-hidden bg-[#F6F5F1]'
          : 'min-h-screen flex flex-col bg-zinc-50'
      }
    >
      {/* Unified Top-Level Navigation Switcher */}
      <nav
        aria-label="Menu di navigazione principale"
        className="screen-root sticky top-0 shrink-0 z-50 bg-zinc-950 text-white border-b border-zinc-800"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-5 h-12 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-display text-xs sm:text-sm font-semibold tracking-tight text-zinc-100 truncate">
              Cassa + Pizzeria Morrone
            </span>
          </div>

          {!isQrOrderMode && (
            <div
              role="tablist"
              aria-label="Seleziona area operativa"
              className="flex items-center gap-1.5 shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeApp === 'listino'}
                onClick={() => switchApp('listino')}
                className={`h-8 px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeApp === 'listino'
                    ? 'bg-red-700 text-white shadow-xs'
                    : 'text-zinc-300 hover:text-white hover:bg-zinc-800'
                }`}
              >
                <UtensilsCrossed className="w-3.5 h-3.5 shrink-0" />
                <span>Listino Pizzeria</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeApp === 'cassa'}
                onPointerDown={() => playSoftCassaBeep()}
                onClick={() => switchApp('cassa', 'cassa')}
                className={`h-8 px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeApp === 'cassa'
                    ? 'bg-orange-600 text-white shadow-xs'
                    : 'text-zinc-300 hover:text-white hover:bg-zinc-800'
                }`}
              >
                <Calculator className="w-3.5 h-3.5 shrink-0" />
                <span>Punto Cassa</span>
              </button>
            </div>
          )}
        </div>
      </nav>

      {/* Active Application Workspace */}
      {activeApp === 'cassa' ? (
        <PuntoCassaApp
          initialTab={cassaInitialTab}
          onSwitchToListino={() => switchApp('listino')}
          pendingComanda={pendingComandaForCassa}
          onConsumePendingComanda={handleConsumePendingComanda}
        />
      ) : (
        <ListinoPizzeriaApp
          isQrOrderMode={isQrOrderMode}
          onSwitchToCassa={
            isQrOrderMode ? undefined : () => switchApp('cassa', 'cassa')
          }
          onComandaClosedToCassa={
            isQrOrderMode ? undefined : handleComandaClosedToCassa
          }
        />
      )}

      {activeApp === 'listino' && (
        <OverdueCorrispettiviModal
          isOpen={Boolean(overdueStartup)}
          activeSession={overdueStartup?.activeSession || null}
          receipts={overdueStartup?.receipts || []}
          storeSettings={overdueStartup?.storeSettings || DEFAULT_STORE_SETTINGS}
          isSubmitting={overdueSubmitting}
          onExecuteClosure={handleExecuteStartupOverdueClosure}
          onGoToClosureHistory={() => {
            dismissOverduePromptForThisLoad();
            setOverdueStartup(null);
            switchApp('cassa', 'storico');
          }}
          onDismissForNow={() => {
            dismissOverduePromptForThisLoad();
            setOverdueStartup(null);
          }}
        />
      )}
    </div>
  );
}

