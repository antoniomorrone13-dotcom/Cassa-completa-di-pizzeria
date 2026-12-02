import { useCallback, useEffect, useState } from 'react';
import { Calculator, UtensilsCrossed } from 'lucide-react';
import { ListinoPizzeriaApp } from './components/ListinoPizzeriaApp';
import { PuntoCassaApp } from './components/PuntoCassaApp';

type UnifiedAppMode = 'listino' | 'cassa';

function detectInitialAppMode(): UnifiedAppMode {
  if (typeof window === 'undefined') return 'listino';
  const params = new URLSearchParams(window.location.search);
  const appParam = (params.get('app') ?? params.get('view') ?? '')
    .trim()
    .toLowerCase();
  if (appParam === 'cassa' || appParam === 'pos' || appParam === 'punto-cassa') {
    return 'cassa';
  }
  const cleanPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  if (cleanPath === '/cassa' || cleanPath === '/pos' || cleanPath === '/punto-cassa') {
    return 'cassa';
  }
  const cleanHash = window.location.hash.replace(/^#/, '').toLowerCase();
  if (cleanHash === 'cassa' || cleanHash === 'pos' || cleanHash === 'punto-cassa') {
    return 'cassa';
  }
  return 'listino';
}

export default function App() {
  const [activeApp, setActiveApp] = useState<UnifiedAppMode>(detectInitialAppMode);

  useEffect(() => {
    const syncFromUrl = () => {
      setActiveApp(detectInitialAppMode());
    };
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener('hashchange', syncFromUrl);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener('hashchange', syncFromUrl);
    };
  }, []);

  useEffect(() => {
    if (activeApp === 'cassa') {
      document.title = 'Punto Vendita Panificio Morrone · Punto Cassa POS';
    } else {
      document.title = 'Listino pizzeria Morrone Cosimo';
    }
  }, [activeApp]);

  const switchApp = useCallback((nextApp: UnifiedAppMode) => {
    try {
      const nextUrl = new URL(window.location.href);
      if (nextApp === 'cassa') {
        nextUrl.searchParams.set('app', 'cassa');
        nextUrl.searchParams.delete('view');
      } else {
        const currentAppParam = (nextUrl.searchParams.get('app') ?? '').toLowerCase();
        if (currentAppParam !== 'pizzeria' && currentAppParam !== 'registro-pizzeria') {
          nextUrl.searchParams.delete('app');
        }
        nextUrl.searchParams.delete('view');
        if (currentAppParam === 'pizzeria' || currentAppParam === 'registro-pizzeria') {
          nextUrl.searchParams.delete('app');
        }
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
        className="screen-root shrink-0 z-50 bg-zinc-950 text-white border-b border-zinc-800"
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-5 h-12 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-display text-xs sm:text-sm font-semibold tracking-tight text-zinc-100 truncate">
              Panificio &amp; Pizzeria Morrone
            </span>
          </div>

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
              onClick={() => switchApp('cassa')}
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
        </div>
      </nav>

      {/* Active Application Workspace */}
      {activeApp === 'cassa' ? (
        <PuntoCassaApp onSwitchToListino={() => switchApp('listino')} />
      ) : (
        <ListinoPizzeriaApp onSwitchToCassa={() => switchApp('cassa')} />
      )}
    </div>
  );
}
