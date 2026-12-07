import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  Ban,
  Calculator,
  Check,
  CheckCircle2,
  ChefHat,
  Edit3,
  ExternalLink,
  Folder,
  FolderOpen,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Minus,
  Package,
  Percent,
  Plus,
  Printer,
  Scale,
  Search,
  ShoppingBag,
  Trash2,
  Utensils,
  X,
} from 'lucide-react';
import {
  AutoBarcodeScanner,
  BarcodeResolveOutcome,
} from './AutoBarcodeScanner';
import { BarcodeRegisterModal } from './BarcodeRegisterModal';
import { CashMovementModal } from './CashMovementModal';
import { CashOpeningModal } from './CashOpeningModal';
import { CashPaymentModal } from './CashPaymentModal';
import { ComandaModal } from './ComandaModal';
import { CustomPriceKeypadModal } from './CustomPriceKeypadModal';
import { DiscountModal } from './DiscountModal';
import { FatturaArchivioView } from './FatturaArchivioView';
import { FatturaModal } from './FatturaModal';
import { HistoryClosureView } from './HistoryClosureView';
import { OrderBarcode, getOrderBarcodeValue } from './OrderBarcode';
import { InlinePriceKeypad } from './InlinePriceKeypad';
import { MultiplyProductModal } from './MultiplyProductModal';
import { NoteModal } from './NoteModal';
import {
  OverdueClosureOutcome,
  OverdueCorrispettiviModal,
  dismissOverduePromptForThisLoad,
  isOverduePromptDismissedThisLoad,
} from './OverdueCorrispettiviModal';
import {
  PaymentDispatchModal,
  PendingDispatchJob,
} from './PaymentDispatchModal';
import { PaymentMethodModal } from './PaymentMethodModal';
import { ProductQuickEditModal } from './ProductQuickEditModal';
import { ReceiptDetailModal } from './ReceiptDetailModal';
import { RubricaClientiView } from './RubricaClientiView';
import {
  ScaleOcrCartLineInput,
  ScaleReceiptOcrModal,
} from './ScaleReceiptOcrModal';
import { SettingsView } from './SettingsView';
import { UnsentZClosuresModal } from './UnsentZClosuresModal';
import { VoidReceiptModal } from './VoidReceiptModal';
import { WeightKeypadModal } from './WeightKeypadModal';
import {
  CATEGORIES,
  DEFAULT_HARDWARE_CONNECTIONS,
  DEFAULT_STORE_SETTINGS,
} from '../data/initialProducts';
import { formatSupabaseError, supabase } from '../lib/supabase';
import { computeActiveCashSessionSummary } from '../services/cashSessionStorage';
import {
  buildCustomQ3xNonFiscalInvoiceSlipXml,
  buildCustomQ3xVoidReceiptSlipXml,
  buildCustomQ3xZReportXml,
  sendCustomQ3xXml,
} from '../services/customQ3xRtService';
import {
  ARUBA_UPLOAD_REMINDER_MESSAGE,
  hasValidArubaCredentials,
  loadArubaSdiSettings,
  loadIssuedInvoices,
  saveIssuedInvoices,
} from '../services/fatturaPaService';
import type { PendingComandaTransfer } from '../App';
import {
  ComandaPrintPayload,
  DispatchResult,
  sendComandaToPrinter,
  sendCorrispettiviClosureToRt,
  sendReceiptToRt,
  verifyRawBtSwitch,
} from '../services/hardwareBridge';
import {
  buildEpsonFiscalReceiptXml,
  loadEpsonFiscalSettings,
  sendEpsonFiscalXml,
} from '../services/epsonFiscalService';
import { loadRubricaClienti } from '../services/rubricaClientiService';
import {
  UNSENT_Z_SLIP_EVENT,
  UnsentZSlipPayload,
  executeAndRegisterZClosure,
} from '../services/zClosureRegisterService';
import {
  clearAllCashMovementsAndClosedSessionsInSupabase,
  closeCashSessionInSupabase,
  completeSaleInSupabase,
  convertOrderReceiptToLoadedComanda,
  purgeAllTestRecordsInSupabase,
  createProductInSupabase,
  deleteProductInSupabase,
  fetchCashSessionsFromSupabase,
  fetchMovementsAndReceiptsFromSupabase,
  fetchProductsFromSupabase,
  findComandaByBarcodeInSupabase,
  openCashSessionInSupabase,
  recordDrawerMovementInSupabase,
  replacePizzeriaFolderWithListinoInSupabase,
  seedDefaultProductsInSupabase,
  updateProductInSupabase,
  voidSaleInSupabase,
} from '../services/supabasePosService';
import {
  CartItem,
  CashMovement,
  CashMovementType,
  CashSession,
  Category,
  DiscountConfig,
  EpsonFiscalSettings,
  FatturaEmessa,
  LoadedComanda,
  PaymentMethod,
  Product,
  Receipt,
  RubricaCliente,
  StoreSettings,
  VatRate,
} from '../types/pos';
import type { OrderReceipt } from '../types/pizzeria';
import {
  calculateLineTotal,
  calculateReceiptTotals,
  formatCurrency,
  formatWeightOrQty,
  getLocalDateKey,
  getPosBusinessDayKey,
  isCashSessionOverdueFor2AmClosure,
  isSameLocalDate,
  roundCurrency,
} from '../utils/posCalculations';
import { playScanBeep, playSoftCassaBeep } from '../utils/posSound';
import { ScaleBarcodeMatch, parseScaleReceiptBarcode } from '../utils/scaleBarcode';

const STORAGE_KEYS = {
  cart: 'fornobanco_cart_v1',
  discount: 'fornobanco_discount_v1',
  settings: 'fornobanco_settings_v1',
};

function loadArrayFromStorage<T>(key: string, fallback: T[]): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

function loadObjectFromStorage<T extends object>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as T)
      : fallback;
  } catch {
    return fallback;
  }
}

function safeSaveToStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota or restricted iframe errors
  }
}

export type PuntoCassaTab =
  | 'cassa'
  | 'storico'
  | 'fatture'
  | 'clienti'
  | 'impostazioni';

export interface PuntoCassaAppProps {
  initialTab?: PuntoCassaTab;
  onSwitchToListino?: () => void;
  pendingComanda?: PendingComandaTransfer | OrderReceipt | null;
  onConsumePendingComanda?: (orderId: string) => void;
}

export function PuntoCassaApp({
  initialTab = 'cassa',
  onSwitchToListino,
  pendingComanda,
  onConsumePendingComanda,
}: PuntoCassaAppProps = {}) {
  const [activeTab, setActiveTab] = useState<PuntoCassaTab>(initialTab);
  const [, setOverdueDismissedTick] = useState<number>(0);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Cash register opening/closing session state backed by live Supabase sessioni_cassa + movimenti_cassa
  const [openSession, setOpenSession] = useState<CashSession | null>(null);
  const [closedSessions, setClosedSessions] = useState<CashSession[]>([]);
  const [supabaseMovements, setSupabaseMovements] = useState<CashMovement[]>([]);
  const [dataLoading, setDataLoading] = useState<boolean>(true);
  const [sessionActionPending, setSessionActionPending] =
    useState<boolean>(false);
  const [supabaseError, setSupabaseError] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [isOpeningModalRequested, setIsOpeningModalRequested] =
    useState<boolean>(false);
  const [isMovementModalOpen, setIsMovementModalOpen] =
    useState<boolean>(false);
  const [isVoidModalOpen, setIsVoidModalOpen] = useState<boolean>(false);
  const [unsentZSlipPayload, setUnsentZSlipPayload] =
    useState<UnsentZSlipPayload | null>(null);
  const [epsonSettings, setEpsonSettings] = useState<EpsonFiscalSettings>(() =>
    loadEpsonFiscalSettings()
  );
  const [epsonSuccessToast, setEpsonSuccessToast] = useState<string | null>(null);
  const [issuedFatture, setIssuedFatture] = useState<FatturaEmessa[]>(() =>
    loadIssuedInvoices()
  );
  const [rubricaClienti, setRubricaClienti] = useState<RubricaCliente[]>(() =>
    loadRubricaClienti()
  );
  const [invoiceFlowMethod, setInvoiceFlowMethod] =
    useState<PaymentMethod | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  useEffect(() => {
    const handleUnsentSlip = (ev: Event) => {
      const detail = (ev as CustomEvent<UnsentZSlipPayload>).detail;
      if (detail) {
        setUnsentZSlipPayload(detail);
      }
    };
    window.addEventListener(UNSENT_Z_SLIP_EVENT, handleUnsentSlip);
    return () => {
      window.removeEventListener(UNSENT_Z_SLIP_EVENT, handleUnsentSlip);
    };
  }, []);

  useEffect(() => {
    if (!epsonSuccessToast) return;
    const t = window.setTimeout(() => setEpsonSuccessToast(null), 6000);
    return () => window.clearTimeout(t);
  }, [epsonSuccessToast]);

  useEffect(() => {
    const syncFullscreen = () => {
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
      };
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
    };
  }, []);

  const handleToggleFullscreen = async () => {
    try {
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitExitFullscreen?: () => Promise<void>;
      };
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } else if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
    } catch {
      // ignore if blocked by embedded preview iframe
    }
  };

  // Live Supabase states
  const [products, setProducts] = useState<Product[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);

  const [cart, setCart] = useState<CartItem[]>(() =>
    loadArrayFromStorage<CartItem>(STORAGE_KEYS.cart, []).map((item) => ({
      ...item,
      notes: Array.isArray(item.notes) ? item.notes : [],
    }))
  );
  const [discount, setDiscount] = useState<DiscountConfig | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.discount);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (
        parsed !== null &&
        typeof parsed === 'object' &&
        (parsed.type === 'percent' || parsed.type === 'fixed') &&
        typeof parsed.value === 'number'
      ) {
        return parsed as DiscountConfig;
      }
      return null;
    } catch {
      return null;
    }
  });
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(() => {
    const saved = loadObjectFromStorage<Partial<StoreSettings>>(
      STORAGE_KEYS.settings,
      DEFAULT_STORE_SETTINGS
    );
    const storeName =
      !saved.storeName || saved.storeName === 'Forno & Banco'
        ? DEFAULT_STORE_SETTINGS.storeName
        : saved.storeName;
    const address =
      !saved.address ||
      saved.address === 'Via Roma 42, 20121 Milano' ||
      saved.address === 'Via delle Sirene sn\n74020 Torricella Ta'
        ? DEFAULT_STORE_SETTINGS.address
        : saved.address;
    const vatNumber =
      !saved.vatNumber ||
      saved.vatNumber === 'P.IVA 08452910964' ||
      saved.vatNumber === 'P.I. 03071610731,C.F. MRRCSM77S02E882Q'
        ? DEFAULT_STORE_SETTINGS.vatNumber
        : saved.vatNumber;
    const phone =
      !saved.phone || saved.phone === '☎️ 3287212060'
        ? DEFAULT_STORE_SETTINGS.phone
        : saved.phone;

    return {
      ...DEFAULT_STORE_SETTINGS,
      ...saved,
      storeName,
      address,
      vatNumber,
      phone,
      vatMode: saved.vatMode || DEFAULT_STORE_SETTINGS.vatMode,
      ventilationPurchases: {
        ...DEFAULT_STORE_SETTINGS.ventilationPurchases,
        ...(saved.ventilationPurchases || {}),
      },
      connections: {
        rt: {
          ...DEFAULT_HARDWARE_CONNECTIONS.rt,
          ...(saved.connections?.rt || {}),
        },
        comandaPrinter: (() => {
          const savedCmd = saved.connections?.comandaPrinter;
          const isOldPlaceholder =
            !savedCmd ||
            (!savedCmd.enabled &&
              savedCmd.protocol === 'epson-epos-xml' &&
              savedCmd.endpointUrl === 'http://127.0.0.1:8081/comanda' &&
              !savedCmd.ipAddress);
          if (isOldPlaceholder) {
            return { ...DEFAULT_HARDWARE_CONNECTIONS.comandaPrinter! };
          }
          return {
            ...DEFAULT_HARDWARE_CONNECTIONS.comandaPrinter!,
            ...savedCmd,
            ipAddress: savedCmd.ipAddress || '192.168.16.95',
            port: savedCmd.port || 9100,
          };
        })(),
        posBancomat: {
          ...DEFAULT_HARDWARE_CONNECTIONS.posBancomat,
          ...(saved.connections?.posBancomat || {}),
        },
        posCreditCard: {
          ...DEFAULT_HARDWARE_CONNECTIONS.posCreditCard,
          ...(saved.connections?.posCreditCard || {}),
        },
      },
    };
  });

  useEffect(() => {
    safeSaveToStorage(STORAGE_KEYS.cart, cart);
  }, [cart]);

  useEffect(() => {
    safeSaveToStorage(STORAGE_KEYS.discount, discount);
  }, [discount]);

  useEffect(() => {
    safeSaveToStorage(STORAGE_KEYS.settings, storeSettings);
  }, [storeSettings]);

  // Catalog filters (null = vista Cartelle, Category = sottocartella aperta)
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState<boolean>(false);

  // Modals state
  const [weighingProduct, setWeighingProduct] = useState<Product | null>(null);
  const [editingWeightLineId, setEditingWeightLineId] = useState<string | null>(null);
  const [noteEditingItem, setNoteEditingItem] = useState<CartItem | null>(null);
  const [isDiscountOpen, setIsDiscountOpen] = useState<boolean>(false);
  const [isPaymentMethodOpen, setIsPaymentMethodOpen] = useState<boolean>(false);
  const [isCashOpen, setIsCashOpen] = useState<boolean>(false);
  const [isComandaOpen, setIsComandaOpen] = useState<boolean>(false);
  const [comandaPrinting, setComandaPrinting] = useState<boolean>(false);
  const [comandaToast, setComandaToast] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [comandaModalInitialFeedback, setComandaModalInitialFeedback] = useState<{
    ok: boolean;
    text: string;
    showFallbacks?: boolean;
  } | null>(null);
  const [comandaModalPayload, setComandaModalPayload] =
    useState<ComandaPrintPayload | null>(null);
  const [comandaModalAutoSystemPrint, setComandaModalAutoSystemPrint] =
    useState<boolean>(false);
  const [isCustomPriceOpen, setIsCustomPriceOpen] = useState<boolean>(false);
  const [isScaleOcrOpen, setIsScaleOcrOpen] = useState<boolean>(false);
  const [pendingRegisterBarcode, setPendingRegisterBarcode] = useState<string | null>(
    null
  );
  const [quickEditingProduct, setQuickEditingProduct] = useState<Product | null>(null);
  const [isCreateProductOpen, setIsCreateProductOpen] = useState<boolean>(false);
  const [isFolderManageMode, setIsFolderManageMode] = useState<boolean>(false);
  const [confirmDeleteProductId, setConfirmDeleteProductId] = useState<string | null>(
    null
  );
  const [pendingMultiplier, setPendingMultiplier] = useState<number | null>(null);
  const [multiplyModalMultiplier, setMultiplyModalMultiplier] = useState<number | null>(
    null
  );
  const [pendingDispatchJob, setPendingDispatchJob] =
    useState<PendingDispatchJob | null>(null);
  const [activeReceiptModal, setActiveReceiptModal] = useState<{
    receipt: Receipt;
    justCompleted: boolean;
  } | null>(null);
  const [loadedComandeMeta, setLoadedComandeMeta] = useState<
    Record<
      string,
      Pick<
        LoadedComanda,
        | 'orderId'
        | 'orderNumber'
        | 'tableNumber'
        | 'deliveryMode'
        | 'pickupDate'
        | 'pickupTime'
        | 'customerName'
        | 'total'
      >
    >
  >({});

  const cartRef = useRef<CartItem[]>(cart);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  const consumedComandaIdsRef = useRef<Set<string>>(new Set());

  const isInteractiveControl = (target: EventTarget | null): boolean => {
    const el = target as HTMLElement | null;
    const control = el?.closest(
      'button, [role="button"], [role="tab"], input[type="checkbox"], input[type="radio"], select'
    );
    if (!control) return false;
    if (
      (control as HTMLButtonElement).disabled ||
      control.getAttribute('aria-disabled') === 'true'
    ) {
      return false;
    }
    return true;
  };

  const handleCassaPointerDownCapture = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== undefined && e.button !== 0) return;
      if (!isInteractiveControl(e.target)) return;
      playSoftCassaBeep('pointer');
    },
    []
  );

  const handleCassaClickCapture = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!isInteractiveControl(e.target)) return;
      playSoftCassaBeep('click');
    },
    []
  );

  // Long-press gesture refs for quick product editing
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef<boolean>(false);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const isRefreshingRef = useRef(false);

  const refreshSupabaseData = useCallback(
    async (silent = false) => {
      if (isRefreshingRef.current && silent) {
        return;
      }
      isRefreshingRef.current = true;
      if (!silent) {
        setDataLoading(true);
      }
      try {
        let alreadyPurgedTest = false;
        try {
          alreadyPurgedTest =
            localStorage.getItem('morrone_purge_db_test_v3') === '1';
        } catch {
          alreadyPurgedTest = false;
        }
        if (!alreadyPurgedTest) {
          await purgeAllTestRecordsInSupabase();
          try {
            localStorage.removeItem(STORAGE_KEYS.cart);
            localStorage.removeItem(STORAGE_KEYS.discount);
            if (!pendingComanda) {
              localStorage.removeItem('morrone_pending_comanda_cassa_v1');
            }
            localStorage.setItem('morrone_purge_db_test_v3', '1');
          } catch {
            // ignore storage errors
          }
          if (!pendingComanda && !cartRef.current.some((item) => item.lineId.startsWith('cmd-'))) {
            setCart([]);
            setDiscount(null);
            setLoadedComandeMeta({});
          }
        }

        const [initialProducts, sessionsState] = await Promise.all([
          fetchProductsFromSupabase(),
          fetchCashSessionsFromSupabase(),
        ]);
        let loadedProducts = initialProducts;
        if (loadedProducts.length === 0) {
          let alreadySeeded = false;
          try {
            alreadySeeded =
              localStorage.getItem('panificio_seeded_prodotti_v1') === '1';
          } catch {
            alreadySeeded = false;
          }
          if (!alreadySeeded) {
            try {
              localStorage.setItem('panificio_seeded_prodotti_v1', '1');
            } catch {
              // ignore storage errors
            }
            loadedProducts = await seedDefaultProductsInSupabase();
          }
        }

        // Replace legacy Pizzeria folder items with live Listino Pizzeria catalog once
        let pizzeriaSynced = false;
        try {
          pizzeriaSynced =
            localStorage.getItem('panificio_pizzeria_folder_replaced_v1') === '1';
        } catch {
          pizzeriaSynced = false;
        }
        if (!pizzeriaSynced) {
          loadedProducts = await replacePizzeriaFolderWithListinoInSupabase();
          try {
            localStorage.setItem('panificio_pizzeria_folder_replaced_v1', '1');
            localStorage.setItem('panificio_seeded_prodotti_v1', '1');
          } catch {
            // ignore storage errors
          }
        }

        setProducts(loadedProducts);
        setOpenSession(sessionsState.openSession);
        setClosedSessions(sessionsState.closedSessions);
        const { movements, receipts: loadedReceipts } =
          await fetchMovementsAndReceiptsFromSupabase(
            loadedProducts,
            storeSettings
          );
        setSupabaseMovements(movements);
        setReceipts(loadedReceipts);
        setSupabaseError(null);
      } catch (error) {
        setSupabaseError(
          formatSupabaseError(
            error,
            'Impossibile sincronizzare i dati con Supabase.'
          )
        );
      } finally {
        isRefreshingRef.current = false;
        if (!silent) {
          setDataLoading(false);
        }
      }
    },
    [storeSettings]
  );

  useEffect(() => {
    void refreshSupabaseData(false);
  }, [refreshSupabaseData]);

  const isEditingCassaCatalog = Boolean(
    isCreateProductOpen ||
      quickEditingProduct ||
      pendingRegisterBarcode ||
      noteEditingItem ||
      isCustomPriceOpen ||
      isFolderManageMode ||
      confirmDeleteProductId ||
      activeTab === 'impostazioni'
  );
  const isEditingCassaCatalogRef = useRef<boolean>(isEditingCassaCatalog);
  isEditingCassaCatalogRef.current = isEditingCassaCatalog;
  const pendingCatalogRefreshRef = useRef<boolean>(false);

  // Real-time Supabase subscriptions + focus/visibility/periodic sync to align receipts across all apps
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let debounceTimer: number | null = null;
    const triggerSafeBackgroundRefresh = () => {
      if (isEditingCassaCatalogRef.current) {
        pendingCatalogRefreshRef.current = true;
        return;
      }
      void refreshSupabaseData(true);
    };

    const scheduleRefresh = () => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(() => {
        triggerSafeBackgroundRefresh();
      }, 150);
    };

    const channel = client
      .channel('pos-realtime-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'prodotti' },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'movimenti_cassa' },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'dettagli_vendita' },
        scheduleRefresh
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'sessioni_cassa' },
        scheduleRefresh
      )
      .subscribe();

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        triggerSafeBackgroundRefresh();
      }
    };
    const handleOnline = () => {
      triggerSafeBackgroundRefresh();
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        triggerSafeBackgroundRefresh();
      }
    }, 10000);

    return () => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      void client.removeChannel(channel);
    };
  }, [refreshSupabaseData]);

  useEffect(() => {
    if (!isEditingCassaCatalog && pendingCatalogRefreshRef.current) {
      pendingCatalogRefreshRef.current = false;
      void refreshSupabaseData(true);
    }
  }, [isEditingCassaCatalog, refreshSupabaseData]);

  useEffect(() => {
    if (
      (activeTab === 'storico' || activeTab === 'cassa') &&
      !isEditingCassaCatalogRef.current
    ) {
      void refreshSupabaseData(true);
    }
  }, [activeTab, refreshSupabaseData]);

  const activeCashSession = useMemo(
    () => computeActiveCashSessionSummary(openSession, supabaseMovements),
    [openSession, supabaseMovements]
  );

  const isOverdueClosureNeeded =
    !dataLoading &&
    Boolean(activeCashSession) &&
    isCashSessionOverdueFor2AmClosure(activeCashSession?.session) &&
    !isOverduePromptDismissedThisLoad();

  const shouldForceOpenModal =
    !dataLoading &&
    !activeCashSession &&
    (activeTab === 'cassa' || isOpeningModalRequested);

  const isAnyModalOpen = Boolean(
    weighingProduct ||
      noteEditingItem ||
      isDiscountOpen ||
      isPaymentMethodOpen ||
      invoiceFlowMethod !== null ||
      isCashOpen ||
      isComandaOpen ||
      isCustomPriceOpen ||
      isScaleOcrOpen ||
      pendingRegisterBarcode ||
      quickEditingProduct ||
      isCreateProductOpen ||
      multiplyModalMultiplier !== null ||
      pendingDispatchJob ||
      activeReceiptModal ||
      isOverdueClosureNeeded ||
      shouldForceOpenModal ||
      isMovementModalOpen ||
      isVoidModalOpen ||
      Boolean(unsentZSlipPayload)
  );

  const todayKey = getLocalDateKey();

  const todayReceipts = useMemo(
    () => receipts.filter((r) => isSameLocalDate(r.timestamp, todayKey)),
    [receipts, todayKey]
  );

  const todayClosureSummary = useMemo(() => {
    const valid = todayReceipts.filter((r) => r.status === 'completed');
    const voided = todayReceipts.filter((r) => r.status === 'voided');
    let cashTotal = 0;
    let cardTotal = 0;
    let totalGross = 0;
    for (const r of valid) {
      totalGross = roundCurrency(totalGross + r.totalGross);
      if (r.paymentMethod === 'Contanti') {
        cashTotal = roundCurrency(cashTotal + r.totalGross);
      } else {
        cardTotal = roundCurrency(cardTotal + r.totalGross);
      }
    }
    const voidedTotal = roundCurrency(
      voided.reduce((acc, r) => acc + r.totalGross, 0)
    );
    return {
      businessDay: todayKey,
      receiptsCount: valid.length,
      voidedCount: voided.length,
      voidedTotal,
      totalGross,
      cashTotal,
      cardTotal,
    };
  }, [todayReceipts, todayKey]);

  const todayValidTotal = todayClosureSummary.totalGross;

  const nextProgressiveNumber = useMemo(() => {
    if (todayReceipts.length === 0) return 1;
    return Math.max(...todayReceipts.map((r) => r.progressiveNumber)) + 1;
  }, [todayReceipts]);

  const catalogCategories = useMemo(() => {
    const dynamic = Array.from(
      new Set(
        products
          .filter((p) => p.active)
          .map((p) => p.category)
          .filter(Boolean)
      )
    );
    return dynamic.length > 0 ? dynamic : CATEGORIES;
  }, [products]);

  const folderSummaries = useMemo(() => {
    return catalogCategories.map((cat) => {
      const items = products.filter((p) => p.active && p.category === cat);
      return {
        category: cat,
        count: items.length,
        preview: items
          .slice(0, 3)
          .map((i) => i.name)
          .join(', '),
      };
    });
  }, [catalogCategories, products]);

  const isSearching = searchQuery.trim().length > 0;

  const visibleProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.active) return false;
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          (p.barcode && p.barcode.toLowerCase().includes(q))
        );
      }
      return selectedCategory !== null && p.category === selectedCategory;
    });
  }, [products, selectedCategory, searchQuery]);

  const isVentilated = storeSettings.vatMode === 'ventilata';

  const totals = useMemo(
    () =>
      calculateReceiptTotals(
        cart,
        discount,
        storeSettings.vatMode,
        storeSettings.ventilationPurchases
      ),
    [cart, discount, storeSettings.vatMode, storeSettings.ventilationPurchases]
  );

  const activeLoadedComande = useMemo(() => {
    const entries = Object.values(loadedComandeMeta) as Array<
      Pick<
        LoadedComanda,
        | 'orderId'
        | 'orderNumber'
        | 'tableNumber'
        | 'deliveryMode'
        | 'pickupDate'
        | 'pickupTime'
        | 'customerName'
        | 'total'
      >
    >;
    return entries.filter((meta) =>
      cart.some((item) => item.lineId.startsWith(`cmd-${meta.orderId}-`))
    );
  }, [loadedComandeMeta, cart]);

  const primaryComandaMeta = activeLoadedComande[0];
  const resolvedComandaOrderNumber =
    primaryComandaMeta?.orderNumber ||
    String(nextProgressiveNumber).padStart(3, '0');
  const resolvedComandaTotal = primaryComandaMeta?.total ?? totals.totalGross;
  const resolvedComandaBarcode = getOrderBarcodeValue(
    resolvedComandaOrderNumber,
    resolvedComandaTotal,
    totals.subtotalGross
  );

  const dispatchClosedComandaPrint = useCallback(
    async (payload: ComandaPrintPayload, insertedMessage: string) => {
      const printer =
        storeSettings.connections?.comandaPrinter ||
        DEFAULT_HARDWARE_CONNECTIONS.comandaPrinter;

      if (!printer?.enabled || printer.protocol === 'system-print') {
        setComandaModalPayload(payload);
        setComandaModalInitialFeedback({
          ok: true,
          text: `${insertedMessage}. Stampa comanda avviata (se la finestra di stampa non si apre nell'anteprima, usa i pulsanti qui sotto).`,
          showFallbacks: true,
        });
        setComandaModalAutoSystemPrint(true);
        setIsComandaOpen(true);
        setComandaToast({ ok: true, text: insertedMessage });
        return;
      }

      setComandaPrinting(true);
      setComandaToast({
        ok: true,
        text: `${insertedMessage} · Invio stampa comanda...`,
      });
      const res = await sendComandaToPrinter(printer, payload);
      setComandaPrinting(false);

      if (res.ok) {
        if (res.rawBtIntentLaunched) {
          const switched = await verifyRawBtSwitch(700);
          if (!switched) {
            const target = `${printer.ipAddress || '192.168.16.95'}:${
              printer.port || 9100
            }`;
            setComandaModalPayload(payload);
            setComandaModalAutoSystemPrint(false);
            setComandaModalInitialFeedback({
              ok: false,
              text: `${insertedMessage}. LAN diretta non raggiungibile e app RawBT non avviata automaticamente su questo dispositivo. Installa RawBT (impostato su ${target}) oppure premi "Invia via RawBT" o "Stampa Sistema" qui sotto.`,
              showFallbacks: true,
            });
            setIsComandaOpen(true);
            setComandaToast({
              ok: false,
              text: `${insertedMessage} · Completa stampa comanda`,
            });
            return;
          }
        }
        setComandaToast({
          ok: true,
          text: `${insertedMessage} · ${res.message}`,
        });
        return;
      }

      setComandaModalPayload(payload);
      setComandaModalAutoSystemPrint(false);
      setComandaModalInitialFeedback({
        ok: false,
        text: `${insertedMessage}. ${res.message}`,
        showFallbacks: Boolean(
          res.needsLocalBridge ||
            printer.protocol === 'custom-p3l-lan' ||
            printer.protocol === 'custom-p3l-rawbt'
        ),
      });
      setIsComandaOpen(true);
      setComandaToast({
        ok: false,
        text: `${insertedMessage} · ${res.message}`,
      });
    },
    [storeSettings]
  );

  useEffect(() => {
    if (!pendingComanda) return;
    const isWrapper =
      typeof pendingComanda === 'object' &&
      'order' in pendingComanda &&
      pendingComanda.order !== undefined;
    const targetOrder: OrderReceipt = isWrapper
      ? (pendingComanda as PendingComandaTransfer).order
      : (pendingComanda as OrderReceipt);
    const shouldAutoPrint = isWrapper
      ? (pendingComanda as PendingComandaTransfer).autoPrint !== false
      : true;

    if (!targetOrder || consumedComandaIdsRef.current.has(targetOrder.id)) {
      return;
    }
    consumedComandaIdsRef.current.add(targetOrder.id);

    const comanda = convertOrderReceiptToLoadedComanda(targetOrder, products);
    if (comanda.items.length > 0) {
      const stamp = Date.now();
      const newLines: CartItem[] = comanda.items.map((ci, idx) => ({
        lineId: `cmd-${comanda.orderId}-${idx}-${stamp}`,
        productId: ci.id,
        name: ci.name,
        category: ci.category,
        unit: ci.unit,
        unitPrice: ci.unitPrice,
        vatRate: ci.vatRate,
        quantityOrGrams: ci.quantityOrGrams,
        notes: ci.notes,
      }));

      setCart((prev) => {
        if (prev.some((item) => item.lineId.startsWith(`cmd-${comanda.orderId}-`))) {
          return prev;
        }
        return [...prev, ...newLines];
      });
      setLoadedComandeMeta((prev) => ({
        ...prev,
        [comanda.orderId]: {
          orderId: comanda.orderId,
          orderNumber: comanda.orderNumber,
          tableNumber: comanda.tableNumber,
          deliveryMode: comanda.deliveryMode,
          pickupDate: comanda.pickupDate,
          pickupTime: comanda.pickupTime,
          customerName: comanda.customerName,
          total: comanda.total,
        },
      }));
      setActiveTab('cassa');
      setCheckoutError(null);

      const insertedMsg = `Comanda #${comanda.orderNumber} inserita nello scontrino`;
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setMobileCartOpen(true);
      }

      if (shouldAutoPrint) {
        const orderSubtotal = roundCurrency(
          Number.isFinite(targetOrder.subtotal)
            ? targetOrder.subtotal
            : comanda.total
        );
        const orderTotal = roundCurrency(
          Number.isFinite(targetOrder.total) ? targetOrder.total : comanda.total
        );
        void dispatchClosedComandaPrint(
          {
            items: newLines,
            progressiveNumber: nextProgressiveNumber,
            storeSettings,
            orderNumber: comanda.orderNumber,
            deliveryMode: comanda.deliveryMode,
            tableNumber: comanda.tableNumber,
            pickupDate: comanda.pickupDate,
            pickupTime: comanda.pickupTime,
            customerName: comanda.customerName,
            totalAmount: orderTotal,
            subtotalAmount: orderSubtotal,
            barcodeValue: getOrderBarcodeValue(
              comanda.orderNumber,
              orderTotal,
              orderSubtotal
            ),
          },
          insertedMsg
        );
      } else {
        setComandaToast({ ok: true, text: insertedMsg });
      }
    }

    onConsumePendingComanda?.(targetOrder.id);
  }, [
    pendingComanda,
    products,
    onConsumePendingComanda,
    nextProgressiveNumber,
    storeSettings,
    dispatchClosedComandaPrint,
  ]);

  const addPieceLineToCart = (
    productId: string,
    name: string,
    category: Category,
    unitPrice: number,
    vatRate: VatRate,
    qtyToAdd: number
  ) => {
    setCart((prev) => {
      const existingIndex = prev.findIndex(
        (item) =>
          item.unit === 'pz' &&
          item.productId === productId &&
          item.name === name &&
          item.unitPrice === unitPrice
      );
      if (existingIndex !== -1) {
        const updated = [...prev];
        updated[existingIndex] = {
          ...updated[existingIndex],
          quantityOrGrams: updated[existingIndex].quantityOrGrams + qtyToAdd,
        };
        return updated;
      }
      return [
        ...prev,
        {
          lineId: `${productId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          productId,
          name,
          category,
          unit: 'pz',
          unitPrice,
          vatRate,
          quantityOrGrams: qtyToAdd,
          notes: [],
        },
      ];
    });
  };

  // Multiply a stored product by a user-entered number from keypad
  const handleMultiplyStoredProduct = (product: Product, multiplier: number) => {
    const safeMultiplier = multiplier > 0 ? multiplier : 1;

    if (product.unit === 'kg') {
      const grams = Math.max(1, Math.round(safeMultiplier * 1000));
      setCart((prev) => [
        ...prev,
        {
          lineId: `${product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          productId: product.id,
          name: product.name,
          category: product.category,
          unit: 'kg',
          unitPrice: product.price,
          vatRate: product.vatRate,
          quantityOrGrams: grams,
          notes: [],
        },
      ]);
      return;
    }

    if (Number.isInteger(safeMultiplier) && safeMultiplier >= 1) {
      addPieceLineToCart(
        product.id,
        product.name,
        product.category,
        product.price,
        product.vatRate,
        safeMultiplier
      );
    } else {
      const label = `${product.name} (${safeMultiplier.toLocaleString('it-IT')} ×)`;
      const totalUnit = roundCurrency(product.price * safeMultiplier);
      addPieceLineToCart(
        `${product.id}-mult`,
        label,
        product.category,
        totalUnit,
        product.vatRate,
        1
      );
    }
  };

  // Add product click handler
  const handleProductClick = (product: Product) => {
    if (!activeCashSession) {
      setIsOpeningModalRequested(true);
      return;
    }

    if (pendingMultiplier !== null) {
      handleMultiplyStoredProduct(product, pendingMultiplier);
      setPendingMultiplier(null);
      return;
    }

    if (product.unit === 'kg') {
      setEditingWeightLineId(null);
      setWeighingProduct(product);
      return;
    }

    // Unit === 'pz': sum pieces of the same article on the same row
    addPieceLineToCart(
      product.id,
      product.name,
      product.category,
      product.price,
      product.vatRate,
      1
    );
  };

  // Long-press handlers for editing product name, photo, and price
  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pointerStartRef.current = null;
  };

  const handleProductPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    product: Product
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearLongPressTimer();
    longPressTriggeredRef.current = false;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };

    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      longPressTimerRef.current = null;
      pointerStartRef.current = null;
      setQuickEditingProduct(product);
    }, 550);
  };

  const handleProductPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!pointerStartRef.current) return;
    const dx = e.clientX - pointerStartRef.current.x;
    const dy = e.clientY - pointerStartRef.current.y;
    if (Math.hypot(dx, dy) > 10) {
      clearLongPressTimer();
    }
  };

  // Confirm weight from keypad modal
  const handleConfirmWeight = (grams: number) => {
    if (!weighingProduct) return;

    if (editingWeightLineId) {
      setCart((prev) =>
        prev.map((item) =>
          item.lineId === editingWeightLineId
            ? { ...item, quantityOrGrams: grams }
            : item
        )
      );
    } else {
      setCart((prev) => [
        ...prev,
        {
          lineId: `${weighingProduct.id}-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 6)}`,
          productId: weighingProduct.id,
          name: weighingProduct.name,
          category: weighingProduct.category,
          unit: 'kg',
          unitPrice: weighingProduct.price,
          vatRate: weighingProduct.vatRate,
          quantityOrGrams: grams,
          notes: [],
        },
      ]);
    }

    setWeighingProduct(null);
    setEditingWeightLineId(null);
  };

  const handleEditCartLineWeight = (item: CartItem) => {
    const product = products.find((p) => p.id === item.productId) || {
      id: item.productId,
      name: item.name,
      category: item.category,
      unit: item.unit,
      price: item.unitPrice,
      vatRate: item.vatRate,
      active: true,
    };
    setEditingWeightLineId(item.lineId);
    setWeighingProduct(product);
  };

  const handleAdjustPieceQty = (lineId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.lineId === lineId
            ? { ...item, quantityOrGrams: item.quantityOrGrams + delta }
            : item
        )
        .filter((item) => item.quantityOrGrams > 0)
    );
  };

  const handleRemoveLine = (lineId: string) => {
    setCart((prev) => prev.filter((item) => item.lineId !== lineId));
  };

  const handleSaveNotes = (lineId: string, notes: string[]) => {
    setCart((prev) =>
      prev.map((item) => (item.lineId === lineId ? { ...item, notes } : item))
    );
    setNoteEditingItem(null);
  };

  const handleClearCart = () => {
    setCart([]);
    setDiscount(null);
    setLoadedComandeMeta({});
  };

  const handleAddCustomPriceItem = (payload: {
    name: string;
    category: Category;
    price: number;
    vatRate: VatRate;
    quantity: number;
  }) => {
    if (!activeCashSession) {
      setIsCustomPriceOpen(false);
      setIsOpeningModalRequested(true);
      return;
    }
    const customProductId = `custom-${payload.category}-${payload.vatRate}`;
    setCart((prev) => {
      const existingIndex = prev.findIndex(
        (item) =>
          item.unit === 'pz' &&
          item.productId === customProductId &&
          item.name === payload.name &&
          item.unitPrice === payload.price
      );
      if (existingIndex !== -1) {
        const updated = [...prev];
        updated[existingIndex] = {
          ...updated[existingIndex],
          quantityOrGrams:
            updated[existingIndex].quantityOrGrams + payload.quantity,
        };
        return updated;
      }
      return [
        ...prev,
        {
          lineId: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          productId: customProductId,
          name: payload.name,
          category: payload.category,
          unit: 'pz',
          unitPrice: payload.price,
          vatRate: payload.vatRate,
          quantityOrGrams: payload.quantity,
          notes: [],
        },
      ];
    });
    setIsCustomPriceOpen(false);
  };

  const activeConnections = storeSettings.connections || DEFAULT_HARDWARE_CONNECTIONS;

  useEffect(() => {
    if (!comandaToast?.ok) return;
    const timer = window.setTimeout(() => {
      setComandaToast(null);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [comandaToast]);

  const handleDirectComandaPrint = async () => {
    if (cart.length === 0 || comandaPrinting) return;
    const printer = activeConnections.comandaPrinter;

    // If printer is not configured or uses OS print dialog, open the slip modal directly.
    if (!printer?.enabled || printer.protocol === 'system-print') {
      setComandaModalPayload(null);
      setComandaModalAutoSystemPrint(false);
      setComandaModalInitialFeedback(null);
      setIsComandaOpen(true);
      return;
    }

    setComandaPrinting(true);
    setComandaToast(null);
    const res = await sendComandaToPrinter(printer, {
      items: cart,
      progressiveNumber: nextProgressiveNumber,
      storeSettings,
      orderNumber: resolvedComandaOrderNumber,
      deliveryMode: primaryComandaMeta?.deliveryMode,
      tableNumber: primaryComandaMeta?.tableNumber,
      pickupDate: primaryComandaMeta?.pickupDate,
      pickupTime: primaryComandaMeta?.pickupTime,
      customerName: primaryComandaMeta?.customerName,
      totalAmount: resolvedComandaTotal,
      subtotalAmount: totals.subtotalGross,
      barcodeValue: resolvedComandaBarcode,
    });
    setComandaPrinting(false);

    if (res.ok) {
      if (res.rawBtIntentLaunched) {
        const switched = await verifyRawBtSwitch(700);
        if (!switched) {
          const target = `${printer.ipAddress || '192.168.16.95'}:${printer.port || 9100}`;
          setComandaModalInitialFeedback({
            ok: false,
            text: `LAN diretta non raggiungibile e app RawBT non avviata automaticamente su questo dispositivo. Installa RawBT (impostato su ${target}) oppure usa "Stampa Sistema" qui sotto.`,
            showFallbacks: true,
          });
          setIsComandaOpen(true);
          return;
        }
      }
      setComandaToast({ ok: true, text: res.message });
      return;
    }

    setComandaModalPayload(null);
    setComandaModalAutoSystemPrint(false);
    setComandaModalInitialFeedback({
      ok: false,
      text: res.message,
      showFallbacks: Boolean(res.needsLocalBridge || printer.protocol === 'custom-p3l-lan'),
    });
    setIsComandaOpen(true);
  };

  const handlePrintActiveReceipt = () => {
    if (cart.length === 0) return;
    try {
      window.print();
    } catch {
      // Ignore blocked print inside restricted iframe
    }
  };

  const handleOpenCashSession = async (fondoIniziale: number) => {
    setSessionActionPending(true);
    setSupabaseError(null);
    try {
      const opened = await openCashSessionInSupabase(fondoIniziale);
      setOpenSession(opened);
      setIsOpeningModalRequested(false);
      await refreshSupabaseData(true);
    } catch (error) {
      setSupabaseError(
        formatSupabaseError(error, 'Errore apertura cassa su Supabase.')
      );
    } finally {
      setSessionActionPending(false);
    }
  };

  const handleRecordDrawerMovement = async (payload: {
    tipo: Extract<CashMovementType, 'entrata' | 'uscita'>;
    metodoPagamento: PaymentMethod;
    importo: number;
    descrizione: string;
  }) => {
    if (!activeCashSession) return;
    setSessionActionPending(true);
    setSupabaseError(null);
    try {
      await recordDrawerMovementInSupabase({
        ...payload,
        sessioneId: activeCashSession.session.id,
      });
      await refreshSupabaseData(true);
      setIsMovementModalOpen(false);
    } catch (error) {
      setSupabaseError(
        formatSupabaseError(error, 'Errore nella registrazione del movimento.')
      );
      throw error;
    } finally {
      setSessionActionPending(false);
    }
  };

  const handleCloseCashSession = async (
    sessionId: string,
    totaleContantiContati: number,
    noteChiusura: string
  ) => {
    if (!activeCashSession || activeCashSession.session.id !== sessionId) {
      return;
    }
    setSessionActionPending(true);
    setSupabaseError(null);
    try {
      const closedRecord = await closeCashSessionInSupabase({
        sessionId,
        totaleContantiAtteso: activeCashSession.totaleContantiAtteso,
        totaleContantiContati,
        totaleCarta: activeCashSession.totaleCarta,
        noteChiusura,
      });
      setOpenSession(null);
      setClosedSessions((prev) => [closedRecord, ...prev]);
      await refreshSupabaseData(true);
    } catch (error) {
      setSupabaseError(
        formatSupabaseError(error, 'Impossibile chiudere la cassa su Supabase.')
      );
      throw error;
    } finally {
      setSessionActionPending(false);
    }
  };

  const handleClearCashMovements = async () => {
    setSessionActionPending(true);
    setSupabaseError(null);
    try {
      await clearAllCashMovementsAndClosedSessionsInSupabase();
      setSupabaseMovements([]);
      setReceipts([]);
      setClosedSessions([]);
      await refreshSupabaseData(true);
    } catch (error) {
      setSupabaseError(
        formatSupabaseError(
          error,
          'Impossibile cancellare i movimenti cassa su Supabase.'
        )
      );
      throw error;
    } finally {
      setSessionActionPending(false);
    }
  };

  const handleExecuteOverdueClosure = async ({
    countedCash,
    notes,
    sendRt,
  }: {
    countedCash: number;
    notes: string;
    sendRt: boolean;
  }): Promise<OverdueClosureOutcome> => {
    if (!activeCashSession) {
      return { closed: false, error: 'Nessuna sessione attiva da chiudere.' };
    }
    setSessionActionPending(true);
    setSupabaseError(null);
    try {
      const openDate = new Date(activeCashSession.session.aperturaOra);
      const openBusinessDay = getPosBusinessDayKey(openDate);
      const openMs = openDate.getTime();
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
          activeCashSession.venditeContanti + activeCashSession.totaleCarta
        )
      );

      let rtResult: DispatchResult | undefined;
      if (sendRt && activeConnections.rt.enabled) {
        rtResult = await sendCorrispettiviClosureToRt(
          activeConnections.rt,
          {
            sessionId: activeCashSession.session.id,
            aperturaOra: activeCashSession.session.aperturaOra,
            businessDayLabel: openBusinessDay,
            receiptsCount: valid.length,
            voidedCount: voided.length,
            voidedTotal,
            totalGross,
            cashExpected: activeCashSession.totaleContantiAtteso,
            cashCounted: countedCash,
            cashDifference: roundCurrency(
              countedCash - activeCashSession.totaleContantiAtteso
            ),
            cardTotal: activeCashSession.totaleCarta,
            vatMode: storeSettings.vatMode,
          },
          storeSettings
        );
        if (!rtResult.ok) {
          return { closed: false, rtResult };
        }
      }

      const closedRecord = await closeCashSessionInSupabase({
        sessionId: activeCashSession.session.id,
        totaleContantiAtteso: activeCashSession.totaleContantiAtteso,
        totaleContantiContati: countedCash,
        totaleCarta: activeCashSession.totaleCarta,
        noteChiusura: notes,
      });

      const preExecutedDispatch =
        rtResult?.ok &&
        activeConnections.rt.enabled &&
        activeConnections.rt.protocol !== 'system-print'
          ? {
              ok: true,
              simulated: false,
              endpointUrl: activeConnections.rt.endpointUrl,
              xmlSent: rtResult.xmlSent || buildCustomQ3xZReportXml(),
              message: rtResult.message,
            }
          : null;

      const zOutcome = await executeAndRegisterZClosure({
        rtSettings: epsonSettings,
        storeSettings,
        source: 'overdue-2am',
        businessDay: openBusinessDay,
        receiptsCount: valid.length,
        voidedCount: voided.length,
        voidedTotal,
        totalGross,
        cashTotal: activeCashSession.venditeContanti,
        cardTotal: activeCashSession.totaleCarta,
        preExecutedDispatch,
        skipRtCall: !sendRt,
        emitSlipModalOnUnsent: true,
      });

      setOpenSession(null);
      setClosedSessions((prev) => [closedRecord, ...prev]);
      await refreshSupabaseData(true);
      return {
        closed: true,
        rtResult: rtResult ?? {
          ok: zOutcome.record.adEStatus === 'inviata',
          message:
            zOutcome.record.adEStatus === 'inviata'
              ? 'Sessione chiusa e corrispettivi trasmessi al Registratore Telematico.'
              : `Sessione chiusa senza trasmissione telematica all'Agenzia delle Entrate (chiusure non inviate: ${zOutcome.unsentCount}). Scontrino avviso generato.`,
        },
      };
    } catch (error) {
      const msg = formatSupabaseError(
        error,
        'Impossibile chiudere la cassa su Supabase.'
      );
      setSupabaseError(msg);
      return { closed: false, error: msg };
    } finally {
      setSessionActionPending(false);
    }
  };

  const knownProductIds = useMemo(
    () => new Set(products.map((p) => p.id)),
    [products]
  );

  const commitCompletedReceipt = async (completedReceipt: Receipt) => {
    setSessionActionPending(true);
    setSupabaseError(null);
    setCheckoutError(null);
    try {
      const { savedReceipt } = await completeSaleInSupabase(
        completedReceipt,
        knownProductIds,
        activeCashSession?.session.id ?? null
      );
      setCart([]);
      setDiscount(null);
      setLoadedComandeMeta({});
      setIsCashOpen(false);
      setMobileCartOpen(false);
      setPendingDispatchJob(null);
      setActiveReceiptModal({ receipt: savedReceipt, justCompleted: true });
      await refreshSupabaseData(true);
    } catch (error) {
      setPendingDispatchJob(null);
      setIsCashOpen(false);
      setSupabaseError(
        formatSupabaseError(
          error,
          'Impossibile salvare la vendita su Supabase. Lo scontrino è rimasto aperto.'
        )
      );
    } finally {
      setSessionActionPending(false);
    }
  };

  const handleUpdateIssuedFatture = useCallback((next: FatturaEmessa[]) => {
    setIssuedFatture(next);
    saveIssuedInvoices(next);
  }, []);

  const handlePrintNonFiscalInvoiceCourtesy = useCallback(
    async (fattura: FatturaEmessa) => {
      if (epsonSettings.activeDriver !== 'custom-q3x-rt') return;
      const xml = buildCustomQ3xNonFiscalInvoiceSlipXml(
        fattura,
        storeSettings,
        epsonSettings.customQ3x.operator
      );
      const res = await sendCustomQ3xXml(xml, epsonSettings.customQ3x);
      setEpsonSuccessToast(
        res.ok
          ? `Promemoria non fiscale Fattura ${fattura.numero}: ${res.message}`
          : `Promemoria non fiscale (${fattura.numero}): ${res.message}`
      );
    },
    [epsonSettings, storeSettings]
  );

  // Finalize checkout (requires open cash session and ALWAYS verifies POS & RT connections before closing receipt)
  const finalizeReceipt = (
    paymentMethod: PaymentMethod,
    cashReceived?: number,
    changeGiven?: number,
    codiceLotteria?: string
  ) => {
    if (cart.length === 0) return;

    if (!activeCashSession) {
      setIsCashOpen(false);
      setIsOpeningModalRequested(true);
      return;
    }

    setCheckoutError(null);

    // Mandatory fiscal rule: lottery code only allowed on electronic payments > 0.00 EUR
    const normalizedLottery =
      paymentMethod !== 'Contanti' && totals.totalGross > 0 && codiceLotteria
        ? codiceLotteria.trim().toUpperCase()
        : undefined;

    const newReceipt: Receipt = {
      id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      progressiveNumber: nextProgressiveNumber,
      timestamp: new Date().toISOString(),
      items: cart,
      subtotalGross: totals.subtotalGross,
      discountAmount: totals.discountAmount,
      discountLabel: totals.discountLabel,
      totalGross: totals.totalGross,
      vatMode: storeSettings.vatMode,
      vatBreakdown: totals.vatBreakdown,
      paymentMethod,
      cashReceived,
      changeGiven,
      codiceLotteria: normalizedLottery,
      documentType: 'scontrino',
      status: 'completed',
    };

    setIsCashOpen(false);
    setPendingDispatchJob({
      paymentMethod,
      receiptDraft: newReceipt,
    });
  };

  // Issue Electronic Invoice instead of Fiscal Receipt (anti-duplication: NEVER sends <printerFiscalReceipt>)
  const handleEmitFattura = async ({
    fattura,
    printNonFiscalCourtesySlip,
  }: {
    fattura: FatturaEmessa;
    printNonFiscalCourtesySlip: boolean;
  }) => {
    if (!activeCashSession) {
      setInvoiceFlowMethod(null);
      setIsOpeningModalRequested(true);
      return;
    }

    setSessionActionPending(true);
    setSupabaseError(null);
    setCheckoutError(null);

    try {
      const updatedList = [fattura, ...issuedFatture];
      handleUpdateIssuedFatture(updatedList);

      // Record accounting movement & stock deduction in Supabase marked explicitly as Fattura (non-RT)
      const invoiceAccountingReceipt: Receipt = {
        id: `inv-${fattura.id}`,
        progressiveNumber: nextProgressiveNumber,
        timestamp: fattura.dataEmissione,
        items: fattura.items,
        subtotalGross: totals.subtotalGross,
        discountAmount: totals.discountAmount,
        discountLabel: totals.discountLabel,
        totalGross: fattura.totaleDocumento,
        vatMode: 'analitica',
        vatBreakdown: fattura.vatBreakdown || totals.vatBreakdown,
        paymentMethod: fattura.paymentMethod,
        documentType: 'fattura',
        fatturaCollegataId: fattura.id,
        numeroFattura: fattura.numero,
        status: 'completed',
      };

      await completeSaleInSupabase(
        invoiceAccountingReceipt,
        knownProductIds,
        activeCashSession.session.id
      );

      let courtesyNotice = '';
      if (
        printNonFiscalCourtesySlip &&
        epsonSettings.activeDriver === 'custom-q3x-rt'
      ) {
        const nonFiscalXml = buildCustomQ3xNonFiscalInvoiceSlipXml(
          fattura,
          storeSettings,
          epsonSettings.customQ3x.operator
        );
        const nfRes = await sendCustomQ3xXml(
          nonFiscalXml,
          epsonSettings.customQ3x
        );
        courtesyNotice = nfRes.simulated
          ? ' · Promemoria non fiscale simulato.'
          : nfRes.ok
          ? ' · Promemoria non fiscale stampato su RT.'
          : ` · Promemoria RT non stampato (${nfRes.errorCode || 'rete'}).`;
      }

      setCart([]);
      setDiscount(null);
      setLoadedComandeMeta({});
      setInvoiceFlowMethod(null);
      setMobileCartOpen(false);
      setActiveTab('fatture');
      const hasArubaCreds = hasValidArubaCredentials(loadArubaSdiSettings());
      setEpsonSuccessToast(
        hasArubaCreds
          ? `Fattura ${fattura.numero} emessa (${formatCurrency(
              fattura.totaleDocumento
            )}) — Pronta per invio tramite API Aruba${courtesyNotice}`
          : `Fattura ${fattura.numero} emessa — ${ARUBA_UPLOAD_REMINDER_MESSAGE}${courtesyNotice}`
      );
      await refreshSupabaseData(true);
    } catch (error) {
      setInvoiceFlowMethod(null);
      setSupabaseError(
        formatSupabaseError(
          error,
          'Errore durante il salvataggio della fattura su Supabase.'
        )
      );
    } finally {
      setSessionActionPending(false);
    }
  };

  // Void receipt from Cassa, detail modal, or history (inserts compensating uscita, restores giacenza on Supabase, and prints the voided receipt)
  const handleVoidReceipt = async (receiptId: string) => {
    const target = receipts.find((r) => r.id === receiptId);
    if (!target || target.status === 'voided') return;
    setSupabaseError(null);
    try {
      await voidSaleInSupabase(
        target,
        knownProductIds,
        activeCashSession?.session.id ?? null
      );

      const voidedReceipt: Receipt = {
        ...target,
        status: 'voided',
        voidedAt: new Date().toISOString(),
      };

      let voidSlipNotice = '';
      let printedToDevice = false;

      if (
        epsonSettings.activeDriver === 'custom-q3x-rt' &&
        epsonSettings.customQ3x.workMode === 'real'
      ) {
        const voidXml = buildCustomQ3xVoidReceiptSlipXml(
          voidedReceipt,
          storeSettings,
          epsonSettings.customQ3x.operator
        );
        const res = await sendCustomQ3xXml(voidXml, epsonSettings.customQ3x);
        if (res.ok) {
          printedToDevice = true;
          voidSlipNotice = ' · Scontrino annullato stampato su Custom Q3X-F RT.';
        }
      } else if (
        epsonSettings.activeDriver === 'epson-rt' &&
        epsonSettings.workMode === 'real'
      ) {
        const voidXml = buildEpsonFiscalReceiptXml(voidedReceipt, epsonSettings);
        const res = await sendEpsonFiscalXml(voidXml, epsonSettings);
        if (res.ok) {
          printedToDevice = true;
          voidSlipNotice = ' · Scontrino annullato stampato su Epson RT.';
        }
      }

      if (
        !printedToDevice &&
        activeConnections.rt.enabled &&
        activeConnections.rt.protocol !== 'system-print'
      ) {
        const rtRes = await sendReceiptToRt(
          activeConnections.rt,
          voidedReceipt,
          storeSettings
        );
        if (rtRes.ok) {
          printedToDevice = true;
          voidSlipNotice = ' · Scontrino annullato inviato alla stampante RT.';
        }
      }

      if (!printedToDevice) {
        setIsVoidModalOpen(false);
        setActiveReceiptModal({ receipt: voidedReceipt, justCompleted: false });
        window.setTimeout(() => {
          try {
            window.print();
          } catch {
            // ignore iframe print restrictions
          }
        }, 180);
        voidSlipNotice = ' · Stampa scontrino annullato avviata.';
      } else {
        setActiveReceiptModal((prev) =>
          prev && prev.receipt.id === receiptId
            ? { ...prev, receipt: voidedReceipt }
            : prev
        );
      }

      setEpsonSuccessToast(
        `Scontrino #${String(target.progressiveNumber).padStart(
          3,
          '0'
        )} annullato (${formatCurrency(target.totalGross)})${voidSlipNotice}`
      );
      await refreshSupabaseData(true);
    } catch (error) {
      setSupabaseError(
        formatSupabaseError(
          error,
          "Impossibile registrare l'annullo su Supabase."
        )
      );
      throw error;
    }
  };

  // Product CRUD synced with Supabase tabella prodotti
  const handleAddProduct = async (
    newProd: Omit<Product, 'id'>
  ): Promise<Product | null> => {
    setSupabaseError(null);
    try {
      const created = await createProductInSupabase(newProd);
      setProducts((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
      );
      return created;
    } catch (error) {
      setSupabaseError(
        formatSupabaseError(error, 'Impossibile aggiungere il prodotto su Supabase.')
      );
      return null;
    }
  };

  const handleSaveScannedProduct = async (
    newProd: Omit<Product, 'id'>,
    addToCartAfterSave: boolean
  ) => {
    const created = await handleAddProduct(newProd);
    setPendingRegisterBarcode(null);
    if (created && addToCartAfterSave) {
      handleProductClick(created);
    }
  };

  const handleUpdateProduct = async (updated: Product) => {
    setSupabaseError(null);
    try {
      const saved = await updateProductInSupabase(updated);
      setProducts((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
    } catch (error) {
      setSupabaseError(
        formatSupabaseError(error, 'Impossibile aggiornare il prodotto su Supabase.')
      );
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    setSupabaseError(null);
    try {
      await deleteProductInSupabase(productId);
      setProducts((prev) => prev.filter((p) => p.id !== productId));
    } catch (error) {
      setSupabaseError(
        formatSupabaseError(error, 'Impossibile eliminare il prodotto su Supabase.')
      );
    }
  };

  const handleSeedDefaultProducts = async () => {
    setSupabaseError(null);
    setDataLoading(true);
    try {
      const seeded = await seedDefaultProductsInSupabase();
      try {
        localStorage.setItem('panificio_seeded_prodotti_v1', '1');
      } catch {
        // ignore storage errors
      }
      setProducts(seeded);
    } catch (error) {
      setSupabaseError(
        formatSupabaseError(
          error,
          'Impossibile caricare il listino predefinito su Supabase.'
        )
      );
    } finally {
      setDataLoading(false);
    }
  };

  const handleSyncPizzeriaFolder = async () => {
    setSupabaseError(null);
    setDataLoading(true);
    try {
      const updatedProducts = await replacePizzeriaFolderWithListinoInSupabase();
      try {
        localStorage.setItem('panificio_pizzeria_folder_replaced_v1', '1');
      } catch {
        // ignore storage errors
      }
      setProducts(updatedProducts);
      setComandaToast({
        ok: true,
        text: 'Cartella Pizzeria aggiornata dal Listino Pizzeria',
      });
    } catch (error) {
      setSupabaseError(
        formatSupabaseError(
          error,
          'Impossibile sincronizzare la cartella Pizzeria dal listino.'
        )
      );
    } finally {
      setDataLoading(false);
    }
  };

  const editingInitialGrams = editingWeightLineId
    ? cart.find((i) => i.lineId === editingWeightLineId)?.quantityOrGrams
    : undefined;

  const applyScaleMatchToCart = useCallback((scaleMatch: ScaleBarcodeMatch): {
    title: string;
    subtitle: string;
  } => {
    const stamp = Date.now();
    const rand = Math.random().toString(36).slice(2, 6);

    if (scaleMatch.kind === 'plu_product') {
      const prod = scaleMatch.product;
      if (prod.unit === 'kg' && prod.price > 0) {
        const grams = Math.max(
          1,
          Math.round((scaleMatch.amount / prod.price) * 1000)
        );
        const lineTotal = calculateLineTotal('kg', prod.price, grams);
        setCart((prev) => [
          ...prev,
          {
            lineId: `scale-${scaleMatch.barcode}-${stamp}-${rand}`,
            productId: prod.id,
            name: prod.name,
            category: prod.category,
            unit: 'kg',
            unitPrice: prod.price,
            vatRate: prod.vatRate,
            quantityOrGrams: grams,
            notes: [`Bilancia ${scaleMatch.barcode}`],
          },
        ]);
        return {
          title: prod.name,
          subtitle: `${formatWeightOrQty('kg', grams)} · ${formatCurrency(lineTotal)}`,
        };
      }

      setCart((prev) => [
        ...prev,
        {
          lineId: `scale-${scaleMatch.barcode}-${stamp}-${rand}`,
          productId: prod.id,
          name: prod.name,
          category: prod.category,
          unit: 'pz',
          unitPrice: scaleMatch.amount,
          vatRate: prod.vatRate,
          quantityOrGrams: 1,
          notes: [`Bilancia ${scaleMatch.barcode}`],
        },
      ]);
      return {
        title: prod.name,
        subtitle: `Aggiunto ${formatCurrency(scaleMatch.amount)} · Cod. ${scaleMatch.barcode}`,
      };
    }

    setCart((prev) => [
      ...prev,
      {
        lineId: `scale-${scaleMatch.barcode}-${stamp}-${rand}`,
        productId: `scale-receipt-${scaleMatch.barcode}`,
        name: 'Scontrino Bilancia',
        category: 'Pane e Lievitati',
        unit: 'pz',
        unitPrice: scaleMatch.amount,
        vatRate: 4,
        quantityOrGrams: 1,
        notes: [`Bilancia ${scaleMatch.barcode}`],
      },
    ]);
    return {
      title: 'Scontrino Bilancia',
      subtitle: `Aggiunto ${formatCurrency(scaleMatch.amount)} · Cod. ${scaleMatch.barcode}`,
    };
  }, []);

  const handleConfirmScaleOcrLines = useCallback(
    (lines: ScaleOcrCartLineInput[]) => {
      if (!activeCashSession) {
        setIsOpeningModalRequested(true);
        return;
      }
      if (lines.length === 0) return;

      const stamp = Date.now();
      const mapped: CartItem[] = lines.map((line, idx) => ({
        lineId: `scale-ocr-${stamp}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        productId: `scale-ocr-${stamp}-${idx}`,
        name: line.name,
        category: 'Pane e Lievitati',
        unit: line.unit,
        unitPrice: line.unitPrice,
        vatRate: line.vatRate,
        quantityOrGrams: line.quantityOrGrams,
        notes: line.notes,
      }));

      setCart((prev) => [...prev, ...mapped]);
      playScanBeep(true);

      const totalAdded = roundCurrency(
        mapped.reduce(
          (acc, item) =>
            acc + calculateLineTotal(item.unit, item.unitPrice, item.quantityOrGrams),
          0
        )
      );
      setComandaToast({
        ok: true,
        text: `Inserite ${mapped.length} ${
          mapped.length === 1 ? 'riga' : 'righe'
        } bilancia (${formatCurrency(totalAdded)})`,
      });
    },
    [activeCashSession]
  );

  const handleResolveUnknownBarcode = useCallback(
    async (code: string): Promise<BarcodeResolveOutcome> => {
      if (!activeCashSession) {
        setIsOpeningModalRequested(true);
        return {
          handled: true,
          feedbackType: 'unknown',
          title: 'Cassa chiusa',
          subtitle: 'Apri la cassa prima di leggere lo scontrino',
          openRegisterModal: false,
        };
      }

      const scaleMatch = parseScaleReceiptBarcode(code, products);
      if (scaleMatch) {
        const feedback = applyScaleMatchToCart(scaleMatch);
        return {
          handled: true,
          feedbackType: 'found',
          title: feedback.title,
          subtitle: feedback.subtitle,
          openRegisterModal: false,
        };
      }

      try {
        const comanda = await findComandaByBarcodeInSupabase(code, products);
        if (!comanda) {
          return { handled: false, openRegisterModal: true };
        }

        const normalizedStatus = comanda.status.toLowerCase();
        if (
          normalizedStatus.includes('annullat') ||
          normalizedStatus.includes('cancellat')
        ) {
          return {
            handled: true,
            feedbackType: 'unknown',
            title: `Comanda #${comanda.orderNumber}`,
            subtitle: 'Comanda annullata su Supabase',
            openRegisterModal: false,
          };
        }

        if (comanda.items.length === 0) {
          return {
            handled: true,
            feedbackType: 'unknown',
            title: `Comanda #${comanda.orderNumber}`,
            subtitle: 'La comanda non contiene articoli',
            openRegisterModal: false,
          };
        }

        const alreadyInCart = cartRef.current.some((item) =>
          item.lineId.startsWith(`cmd-${comanda.orderId}-`)
        );
        if (alreadyInCart) {
          return {
            handled: true,
            feedbackType: 'found',
            title: `Comanda #${comanda.orderNumber}`,
            subtitle: 'Già caricata sullo scontrino attivo',
            openRegisterModal: false,
          };
        }

        const stamp = Date.now();
        const newLines: CartItem[] = comanda.items.map((ci, idx) => ({
          lineId: `cmd-${comanda.orderId}-${idx}-${stamp}`,
          productId: ci.id,
          name: ci.name,
          category: ci.category,
          unit: ci.unit,
          unitPrice: ci.unitPrice,
          vatRate: ci.vatRate,
          quantityOrGrams: ci.quantityOrGrams,
          notes: ci.notes,
        }));

        setCart((prev) => [...prev, ...newLines]);
        setLoadedComandeMeta((prev) => ({
          ...prev,
          [comanda.orderId]: {
            orderId: comanda.orderId,
            orderNumber: comanda.orderNumber,
            tableNumber: comanda.tableNumber,
            deliveryMode: comanda.deliveryMode,
            pickupDate: comanda.pickupDate,
            pickupTime: comanda.pickupTime,
            customerName: comanda.customerName,
            total: comanda.total,
          },
        }));

        const linesTotal = roundCurrency(
          newLines.reduce(
            (sum, line) =>
              sum +
              calculateLineTotal(
                line.unit,
                line.unitPrice,
                line.quantityOrGrams
              ),
            0
          )
        );

        return {
          handled: true,
          feedbackType: 'found',
          title: `Comanda #${comanda.orderNumber} caricata`,
          subtitle: `${newLines.length} ${
            newLines.length === 1 ? 'riga' : 'righe'
          } sullo scontrino · ${formatCurrency(linesTotal)}`,
          openRegisterModal: false,
        };
      } catch (error) {
        return {
          handled: true,
          feedbackType: 'unknown',
          title: `Codice ${code}`,
          subtitle: formatSupabaseError(
            error,
            'Errore verifica comanda su Supabase.'
          ),
          openRegisterModal: false,
        };
      }
    },
    [activeCashSession, products, applyScaleMatchToCart]
  );


  // Shared Receipt Column JSX
  const renderReceiptPanel = (isDrawer: boolean = false) => (
    <div className="flex flex-col h-full bg-white">
      {/* Receipt Header */}
      <div className="px-3.5 lg:px-5 py-3 lg:py-3.5 border-b border-stone-200 flex items-center justify-between gap-2 lg:gap-3 shrink-0">
        <div>
          <h2 className="text-base font-extrabold text-stone-900">Scontrino Attivo</h2>
          <p className="text-xs text-stone-500 font-mono-num">
            {cart.length === 0
              ? 'Nessun articolo inserito'
              : `${cart.length} ${cart.length === 1 ? 'riga' : 'righe'} · Ordine #${String(
                  nextProgressiveNumber
                ).padStart(3, '0')}`}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsVoidModalOpen(true)}
            title="Annulla uno scontrino emesso o lo scontrino attivo"
            className="h-9 px-2.5 rounded-lg border border-red-200 bg-red-50/70 hover:bg-red-100 text-red-700 text-xs font-extrabold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Ban className="w-3.5 h-3.5 shrink-0" />
            <span>Annulla Scontrino</span>
          </button>
          {cart.length > 0 && (
            <button
              type="button"
              onClick={handleClearCart}
              className="h-9 px-2.5 rounded-lg border border-stone-200 hover:bg-red-50 hover:border-red-200 text-stone-600 hover:text-red-700 text-xs font-bold transition-colors whitespace-nowrap shrink-0"
            >
              Svuota
            </button>
          )}
          {isDrawer && (
            <button
              type="button"
              onClick={() => setMobileCartOpen(false)}
              aria-label="Chiudi scontrino"
              className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-100"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {activeLoadedComande.length > 0 && (
        <div className="px-4 py-2 border-b border-amber-200 bg-amber-50/90 flex items-center gap-2 text-xs text-amber-950 shrink-0">
          <ChefHat className="w-4 h-4 text-amber-700 shrink-0" />
          <span className="font-bold truncate">
            {activeLoadedComande
              .map((cmd) => {
                const details: string[] = [`Comanda #${cmd.orderNumber}`];
                if (cmd.tableNumber !== undefined) {
                  details.push(`Tavolo ${cmd.tableNumber}`);
                } else if (cmd.deliveryMode) {
                  details.push(cmd.deliveryMode);
                }
                return details.join(' · ');
              })
              .join(' | ')}
          </span>
        </div>
      )}

      {/* Receipt Items List */}
      <div className="flex-1 overflow-y-auto pos-scroll divide-y divide-stone-100">
        {cart.length === 0 ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center p-8 text-center">
            <div className="w-14 h-14 rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center mb-3">
              <ShoppingBag className="w-7 h-7" />
            </div>
            <p className="text-sm font-bold text-stone-800">Scontrino vuoto</p>
            <p className="text-xs text-stone-500 mt-1 max-w-[240px]">
              Seleziona i prodotti dal catalogo a sinistra per iniziare la vendita.
            </p>
          </div>
        ) : (
          cart.map((item) => {
            const lineTotal = calculateLineTotal(
              item.unit,
              item.unitPrice,
              item.quantityOrGrams
            );

            return (
              <div key={item.lineId} className="px-3.5 lg:px-5 py-3 lg:py-3.5 hover:bg-stone-50/60 transition-colors">
                <div className="flex items-start justify-between gap-2 lg:gap-3">
                  <div className="min-w-0">
                    <p className="text-xs lg:text-sm font-bold text-stone-900 leading-snug">
                      {item.name}
                    </p>
                    <p className="text-[11px] lg:text-xs text-stone-500 font-mono-num mt-0.5">
                      {formatCurrency(item.unitPrice)}/{item.unit} ·{' '}
                      {isVentilated ? 'IVA VI' : `IVA ${item.vatRate}%`}
                    </p>
                  </div>
                  <span className="font-mono-num text-sm lg:text-base font-extrabold text-stone-900 shrink-0">
                    {formatCurrency(lineTotal)}
                  </span>
                </div>

                {item.notes.length > 0 && (
                  <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200/80 text-xs font-semibold text-amber-900">
                    Nota: {item.notes.join(' · ')}
                  </div>
                )}

                <div className="mt-2 lg:mt-2.5 flex items-center justify-between gap-1.5 lg:gap-2">
                  {/* Quantity or Weight adjuster */}
                  {item.unit === 'pz' ? (
                    <div className="inline-flex items-center rounded-xl border border-stone-200 bg-stone-50 p-0.5">
                      <button
                        type="button"
                        onClick={() => handleAdjustPieceQty(item.lineId, -1)}
                        aria-label={`Diminuisci ${item.name}`}
                        className="w-8 h-8 lg:w-9 lg:h-9 rounded-lg flex items-center justify-center text-stone-700 hover:bg-white active:scale-95 transition-all"
                      >
                        <Minus className="w-3.5 h-3.5 lg:w-4 lg:h-4" />
                      </button>
                      <span className="w-7 lg:w-10 text-center font-mono-num text-xs lg:text-sm font-extrabold text-stone-900">
                        {item.quantityOrGrams}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleAdjustPieceQty(item.lineId, 1)}
                        aria-label={`Aumenta ${item.name}`}
                        className="w-8 h-8 lg:w-9 lg:h-9 rounded-lg flex items-center justify-center text-stone-700 hover:bg-white active:scale-95 transition-all"
                      >
                        <Plus className="w-3.5 h-3.5 lg:w-4 lg:h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleEditCartLineWeight(item)}
                      className="h-8 lg:h-9 px-2.5 lg:px-3 rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-800 text-xs font-bold font-mono-num flex items-center gap-1.5 active:scale-[0.97] transition-all"
                    >
                      <Scale className="w-3.5 h-3.5 text-orange-700" />
                      <span>{formatWeightOrQty('kg', item.quantityOrGrams)}</span>
                    </button>
                  )}

                  <div className="flex items-center gap-1 lg:gap-1.5">
                    <button
                      type="button"
                      onClick={() => setNoteEditingItem(item)}
                      className={`h-8 lg:h-9 px-2 lg:px-3 rounded-xl border text-xs font-bold flex items-center gap-1 active:scale-[0.97] transition-all ${
                        item.notes.length > 0
                          ? 'border-amber-300 bg-amber-50 text-amber-900'
                          : 'border-stone-200 bg-white hover:bg-stone-100 text-stone-700'
                      }`}
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      <span>Nota</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveLine(item.lineId)}
                      aria-label={`Rimuovi ${item.name}`}
                      className="w-8 h-8 lg:w-9 lg:h-9 rounded-xl border border-stone-200 bg-white hover:bg-red-50 hover:border-red-200 text-stone-400 hover:text-red-700 flex items-center justify-center active:scale-[0.97] transition-all"
                    >
                      <Trash2 className="w-3.5 h-3.5 lg:w-4 lg:h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Checkout & VAT Summary */}
      <div className="border-t border-stone-200 bg-stone-50/90 p-3 lg:p-4 space-y-2.5 lg:space-y-3 shrink-0">
        {/* Regime IVA / Scorporo */}
        {isVentilated ? (
          <div className="bg-white border border-stone-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div>
              <span className="block text-xs font-bold text-stone-900">
                Regime: IVA Ventilata (VI)
              </span>
              <span className="block text-[11px] text-stone-500">
                Corrispettivo lordo · Ripartizione a cura del commercialista
              </span>
            </div>
            <span className="font-mono-num text-xs font-bold text-stone-700 shrink-0">
              VI
            </span>
          </div>
        ) : (
          <div className="bg-white border border-stone-200 rounded-xl px-3.5 py-2.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-stone-500 pb-1 border-b border-stone-100">
              <span>Scorporo IVA</span>
              <span className="font-mono-num">Imponibile / IVA / Lordo</span>
            </div>
            {totals.vatBreakdown.length === 0 ? (
              <p className="text-[11px] text-stone-400 pt-1.5 font-mono-num">
                4% · 10% · 22% — € 0,00
              </p>
            ) : (
              <div className="space-y-1 pt-1.5">
                {totals.vatBreakdown.map((row) => (
                  <div
                    key={row.rate}
                    className="flex items-center justify-between text-xs font-mono-num text-stone-700"
                  >
                    <span className="font-bold text-stone-900">IVA {row.rate}%</span>
                    <span>
                      {formatCurrency(row.net)} + {formatCurrency(row.vat)} ={' '}
                      <strong className="text-stone-900">{formatCurrency(row.gross)}</strong>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Discount, Comanda & Print Actions */}
        <div className="grid grid-cols-3 gap-1.5 lg:gap-2">
          <button
            type="button"
            disabled={cart.length === 0}
            onClick={() => setIsDiscountOpen(true)}
            className={`h-10 lg:h-11 px-2 rounded-xl border text-[11px] lg:text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all disabled:opacity-45 disabled:pointer-events-none ${
              totals.discountAmount > 0
                ? 'border-orange-300 bg-orange-50 text-orange-800'
                : 'border-stone-300 bg-white hover:bg-stone-100 text-stone-800'
            }`}
          >
            <Percent className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {totals.discountAmount > 0
                ? `${totals.discountLabel} (-${formatCurrency(totals.discountAmount)})`
                : 'Sconto'}
            </span>
          </button>

          <button
            type="button"
            disabled={cart.length === 0 || comandaPrinting}
            onClick={() => void handleDirectComandaPrint()}
            className="h-10 lg:h-11 px-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-45 disabled:pointer-events-none text-stone-800 text-[11px] lg:text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all cursor-pointer touch-manipulation"
          >
            {comandaPrinting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-700 shrink-0" />
            ) : (
              <ChefHat className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            )}
            <span className="truncate">
              {comandaPrinting ? 'Invio...' : 'Comanda'}
            </span>
          </button>

          <button
            type="button"
            disabled={cart.length === 0}
            onClick={handlePrintActiveReceipt}
            className="h-10 lg:h-11 px-2 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-45 disabled:pointer-events-none text-stone-800 text-[11px] lg:text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all cursor-pointer touch-manipulation"
          >
            <Printer className="w-3.5 h-3.5 text-stone-700 shrink-0" />
            <span className="truncate">Stampa Scontrino</span>
          </button>
        </div>

        {comandaToast && (
          <div
            role="status"
            className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
              comandaToast.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Check
                className={`w-3.5 h-3.5 shrink-0 ${
                  comandaToast.ok ? 'text-emerald-700' : 'text-amber-700'
                }`}
              />
              <span className="truncate">{comandaToast.text}</span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setComandaModalPayload(null);
                  setComandaModalAutoSystemPrint(false);
                  setComandaModalInitialFeedback(null);
                  setIsComandaOpen(true);
                }}
                className={`px-2 py-0.5 rounded-md bg-white border text-[11px] font-bold ${
                  comandaToast.ok
                    ? 'border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                    : 'border-amber-200 text-amber-900 hover:bg-amber-100'
                }`}
              >
                Anteprima
              </button>
              <button
                type="button"
                onClick={() => setComandaToast(null)}
                aria-label="Chiudi avviso comanda"
                className="p-0.5 rounded text-emerald-700 hover:bg-emerald-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Grand Total (with automatic 5-cent rounding) */}
        <div className="flex items-baseline justify-between gap-2 pt-0.5 lg:pt-1">
          <div className="min-w-0">
            <span className="text-xs lg:text-sm font-bold text-stone-600">Totale da Pagare</span>
            {(totals.discountAmount > 0 || totals.roundingAdjustment !== 0) && (
              <span className="block text-[11px] text-stone-500 font-mono-num truncate">
                {totals.discountAmount > 0 && (
                  <span className="line-through text-stone-400 mr-1.5">
                    {formatCurrency(totals.subtotalGross)}
                  </span>
                )}
                {totals.roundingAdjustment !== 0 && (
                  <span>
                    Arrot. 5 cent: {totals.roundingAdjustment > 0 ? '+' : ''}
                    {formatCurrency(totals.roundingAdjustment)}
                  </span>
                )}
              </span>
            )}
          </div>
          <span className="font-mono-num text-2xl lg:text-3xl font-extrabold text-stone-900 tracking-tight shrink-0">
            {formatCurrency(totals.totalGross)}
          </span>
        </div>

        {(checkoutError || supabaseError) && (
          <div
            role="alert"
            className="p-2.5 rounded-xl border border-red-200 bg-red-50 text-xs font-semibold text-red-800 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            <span className="break-words">{checkoutError || supabaseError}</span>
          </div>
        )}

        {/* Final Cash Register (RT) Closure opens Payment Method Selector */}
        <button
          type="button"
          disabled={cart.length === 0 || sessionActionPending}
          onClick={() => setIsPaymentMethodOpen(true)}
          className="w-full h-12 lg:h-14 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-stone-300 disabled:text-stone-500 text-white text-sm sm:text-base font-extrabold flex items-center justify-center gap-2 shadow-xs active:scale-[0.98] transition-all cursor-pointer"
        >
          {sessionActionPending ? (
            <Loader2 className="w-5 h-5 animate-spin shrink-0" />
          ) : (
            <Printer className="w-5 h-5 shrink-0" />
          )}
          <span className="truncate">
            {sessionActionPending
              ? 'Salvataggio...'
              : 'Chiudi Scontrino (Cassa RT)'}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div
      onPointerDownCapture={handleCassaPointerDownCapture}
      onClickCapture={handleCassaClickCapture}
      className="pos-print-scope flex-1 min-h-0 flex flex-col bg-[#F6F5F1] text-stone-900 overflow-hidden"
    >
      {/* Top Bar: 3 clean zones */}
      <header className="h-16 px-2.5 sm:px-4 lg:px-6 bg-white border-b border-stone-200 flex items-center justify-between gap-2 sm:gap-4 lg:gap-6 shrink-0 overflow-hidden">
        {/* Zone 1: Top-left Listino button + Brand Wordmark */}
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          {onSwitchToListino ? (
            <button
              type="button"
              onClick={onSwitchToListino}
              className="h-10 px-2.5 sm:px-3.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-[0.98] transition-all"
            >
              <Utensils className="w-4 h-4 text-orange-400" />
              <span>Listino Pizzeria</span>
            </button>
          ) : (
            <a
              href="?app=listino"
              className="h-10 px-2.5 sm:px-3.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-[0.98] transition-all"
            >
              <ExternalLink className="w-4 h-4 text-orange-400" />
              <span>Listino Pizzeria</span>
            </a>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('cassa')}
            className="hidden xl:block text-base font-extrabold tracking-tight text-stone-900 whitespace-nowrap shrink-0 hover:text-orange-700 transition-colors"
          >
            Cassa + Pizzeria Morrone
          </button>
        </div>

        {/* Zone 2: Navigation Tabs */}
        <nav
          aria-label="Navigazione principale"
          className="flex items-center gap-1 sm:gap-1.5 lg:gap-2 min-w-0 overflow-x-auto"
        >
          <button
            type="button"
            onClick={() => setActiveTab('cassa')}
            className={`h-10 px-2.5 sm:px-3.5 lg:px-4 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'cassa'
                ? 'bg-orange-700 text-white'
                : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
            }`}
          >
            Cassa
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('storico')}
            className={`h-10 px-2.5 sm:px-3.5 lg:px-4 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'storico'
                ? 'bg-orange-700 text-white'
                : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
            }`}
          >
            Storico e Chiusura
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('fatture')}
            className={`h-10 px-2.5 sm:px-3.5 lg:px-4 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'fatture'
                ? 'bg-orange-700 text-white'
                : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
            }`}
          >
            Fatture ({issuedFatture.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('clienti')}
            className={`h-10 px-2.5 sm:px-3.5 lg:px-4 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'clienti'
                ? 'bg-orange-700 text-white'
                : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
            }`}
          >
            Clienti ({rubricaClienti.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('impostazioni')}
            className={`h-10 px-2.5 sm:px-3.5 lg:px-4 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'impostazioni'
                ? 'bg-orange-700 text-white'
                : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
            }`}
          >
            Impostazioni
          </button>
        </nav>

        {/* Zone 3: Drawer Movement + Today's Total + Fullscreen */}
        <div className="flex items-center gap-2 shrink-0">
          {activeCashSession && (
            <button
              type="button"
              onClick={() => setIsMovementModalOpen(true)}
              className="hidden sm:inline-flex h-10 px-3 rounded-xl border border-stone-200 bg-white hover:bg-stone-100 text-xs font-bold text-stone-800 items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-orange-700" />
              <span>Entrata / Uscita</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('storico')}
            className="hidden sm:inline-flex items-center h-10 px-3.5 rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 text-xs font-bold text-stone-800 font-mono-num whitespace-nowrap shrink-0 transition-colors"
          >
            Oggi: {formatCurrency(todayValidTotal)}
          </button>
          <button
            type="button"
            onClick={() => void handleToggleFullscreen()}
            title={isFullscreen ? 'Esci da schermo intero' : 'Schermo intero'}
            aria-label={isFullscreen ? 'Esci da schermo intero' : 'Schermo intero'}
            className="h-10 px-2.5 sm:px-3 rounded-xl border border-stone-200 bg-white hover:bg-stone-100 text-xs font-bold text-stone-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-[0.98] transition-all cursor-pointer touch-manipulation"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4 text-orange-700" />
            ) : (
              <Maximize2 className="w-4 h-4 text-stone-700" />
            )}
            <span className="hidden lg:inline">
              {isFullscreen ? 'Riduci' : 'Schermo Intero'}
            </span>
          </button>
        </div>
      </header>

      {epsonSuccessToast && (
        <div
          role="status"
          className="px-4 lg:px-6 py-2.5 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between gap-3 text-xs font-bold text-emerald-900 shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span className="truncate">{epsonSuccessToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setEpsonSuccessToast(null)}
            aria-label="Chiudi conferma Epson"
            className="p-1 rounded-lg hover:bg-emerald-100 text-emerald-800 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {(checkoutError || supabaseError) && (
        <div
          role="alert"
          className="px-4 lg:px-6 py-2.5 bg-red-50 border-b border-red-200 flex items-center justify-between gap-3 text-xs font-semibold text-red-800 shrink-0"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            <span className="break-words">{checkoutError || supabaseError}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {supabaseError && (
              <button
                type="button"
                onClick={() => void refreshSupabaseData(false)}
                className="px-2.5 py-1 rounded-lg bg-white border border-red-200 hover:bg-red-100 text-red-800 font-bold"
              >
                Riprova
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setCheckoutError(null);
                setSupabaseError(null);
              }}
              aria-label="Chiudi avviso"
              className="p-1 rounded-lg hover:bg-red-100 text-red-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      {activeTab === 'cassa' && (
        <main className="flex-1 flex overflow-hidden relative">
          {/* LEFT COLUMN: Cartelle Reparti & Sottoprodotti */}
          <section
            aria-label="Cartelle e Prodotti"
            className="flex-1 flex flex-col min-w-0 md:min-w-[200px] lg:min-w-[260px] overflow-hidden"
          >
            {/* Category Folder Tabs & Prominent Product Search */}
            <div className="px-3 lg:px-4 pt-3 pb-2.5 bg-[#F6F5F1] border-b border-stone-200/80 space-y-2.5 shrink-0">
              <div className="flex items-center gap-2">
                <div className="flex items-center flex-1 rounded-xl border-2 border-orange-600 bg-white shadow-xs overflow-hidden focus-within:ring-2 focus-within:ring-orange-500/35">
                  <Search className="w-5 h-5 text-orange-700 ml-3 shrink-0 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      const raw = searchQuery.trim();
                      if (raw.length < 4) return;
                      const compact = raw.replace(/[\s-]+/g, '').toLowerCase();
                      const exactProduct = products.find((p) => {
                        const b = p.barcode?.trim().toLowerCase();
                        return Boolean(
                          b && (b === raw.toLowerCase() || b.replace(/[\s-]+/g, '') === compact)
                        );
                      });
                      if (exactProduct) {
                        e.preventDefault();
                        playScanBeep(true);
                        handleProductClick(exactProduct);
                        setSearchQuery('');
                        return;
                      }
                      const scaleMatch = parseScaleReceiptBarcode(raw, products);
                      if (scaleMatch) {
                        e.preventDefault();
                        if (!activeCashSession) {
                          setIsOpeningModalRequested(true);
                          return;
                        }
                        playScanBeep(true);
                        const fb = applyScaleMatchToCart(scaleMatch);
                        setComandaToast({
                          ok: true,
                          text: `${fb.title} · ${fb.subtitle}`,
                        });
                        setSearchQuery('');
                        return;
                      }
                      const looksLikeBarcode =
                        /^\d{5,}$/.test(compact) ||
                        /^(cmd|ord|comanda)[-_]?\d+/i.test(raw) ||
                        (/^[a-z0-9_-]{6,}$/i.test(raw) && /\d/.test(raw));
                      if (looksLikeBarcode) {
                        e.preventDefault();
                        setSearchQuery('');
                        void handleResolveUnknownBarcode(raw).then((outcome) => {
                          if (!outcome.handled) {
                            playScanBeep(false);
                            setPendingRegisterBarcode(raw);
                          } else {
                            playScanBeep(outcome.feedbackType === 'found');
                            if (outcome.openRegisterModal) {
                              setPendingRegisterBarcode(raw);
                            }
                          }
                        });
                      }
                    }}
                    placeholder="Cerca prodotto..."
                    aria-label="Cerca prodotto"
                    className="flex-1 min-w-0 h-11 px-2.5 bg-transparent text-sm font-bold text-stone-900 placeholder:text-stone-500 placeholder:font-bold focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        searchInputRef.current?.focus();
                      }}
                      aria-label="Pulisci ricerca"
                      className="w-8 h-8 mr-1 rounded-lg flex items-center justify-center text-stone-500 hover:bg-stone-100 hover:text-stone-900 shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => searchInputRef.current?.focus()}
                    className="h-11 px-3.5 sm:px-4 bg-orange-700 hover:bg-orange-800 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <Search className="w-4 h-4 shrink-0" />
                    <span>Cerca Prodotto</span>
                  </button>
                </div>

                {/* Mobile-only modal trigger (on md+ the keypad is permanently docked in view) */}
                <button
                  type="button"
                  onClick={() => setIsCustomPriceOpen(true)}
                  className="md:hidden h-11 px-3 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 active:scale-[0.98] transition-all"
                >
                  <Calculator className="w-4 h-4" />
                  <span>Tastiera</span>
                </button>
              </div>

              {/* Automatic Live Barcode Scanner (Camera + USB) */}
              <AutoBarcodeScanner
                active={activeTab === 'cassa' && !isAnyModalOpen && !mobileCartOpen}
                products={products}
                onProductFound={handleProductClick}
                onResolveUnknownBarcode={handleResolveUnknownBarcode}
                onUnknownBarcode={(code) => setPendingRegisterBarcode(code)}
                onOpenScaleOcr={() => {
                  if (!activeCashSession) {
                    setIsOpeningModalRequested(true);
                    return;
                  }
                  setIsScaleOcrOpen(true);
                }}
              />

              {/* Folder Tabs Bar */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 pos-scroll">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory(null);
                    setSearchQuery('');
                  }}
                  className={`h-9 px-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 active:scale-[0.98] ${
                    selectedCategory === null && !isSearching
                      ? 'bg-stone-900 text-white shadow-xs'
                      : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50 hover:text-stone-900'
                  }`}
                >
                  <Folder className="w-3.5 h-3.5" />
                  <span>Cartelle</span>
                </button>

                {catalogCategories.map((cat) => {
                  const isActive = selectedCategory === cat && !isSearching;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(cat);
                        setSearchQuery('');
                      }}
                      className={`h-9 px-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 active:scale-[0.98] ${
                        isActive
                          ? 'bg-orange-700 text-white shadow-xs'
                          : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50 hover:text-stone-900'
                      }`}
                    >
                      {isActive && <FolderOpen className="w-3.5 h-3.5" />}
                      <span>{cat}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Folders Grid OR Selected Folder's Sub-Products */}
            <div className="flex-1 overflow-y-auto pos-scroll p-2.5 lg:p-3.5 pb-24 md:pb-3.5">
              {dataLoading && products.length === 0 ? (
                <div className="py-16 flex flex-col items-center justify-center gap-3 text-stone-600">
                  <Loader2 className="w-7 h-7 text-orange-700 animate-spin" />
                  <p className="text-xs font-bold text-center">
                    Caricamento listino prodotti da Supabase...
                  </p>
                </div>
              ) : selectedCategory === null && !isSearching ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <h2 className="text-xs font-bold text-stone-600 truncate">
                        Reparti
                      </h2>
                      <span className="text-[11px] font-mono-num text-stone-500 shrink-0">
                        {catalogCategories.length} cartelle
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteProductId(null);
                        setQuickEditingProduct(null);
                        setIsCreateProductOpen(true);
                      }}
                      className="h-9 px-3 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-xs font-bold inline-flex items-center gap-1.5 active:scale-[0.97] transition-all shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Nuovo articolo</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                    {folderSummaries.map((folder) => (
                      <button
                        key={folder.category}
                        type="button"
                        onClick={() => {
                          setSelectedCategory(folder.category);
                          setConfirmDeleteProductId(null);
                        }}
                        className="group min-h-[104px] p-4 rounded-2xl border border-stone-200 bg-white hover:border-orange-400 hover:bg-orange-50/40 text-left flex flex-col justify-between transition-all duration-150 active:scale-[0.98] touch-manipulation cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 group-hover:bg-orange-700 group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                            <Folder className="w-5 h-5" />
                          </div>
                          <span className="font-mono-num text-xs font-bold text-stone-500">
                            {folder.count}
                          </span>
                        </div>

                        <div className="mt-2.5">
                          <h3 className="text-sm sm:text-[15px] font-extrabold text-stone-900 truncate">
                            {folder.category}
                          </h3>
                          <p className="text-[11px] text-stone-500 mt-0.5 line-clamp-1">
                            {folder.preview || 'Nessun prodotto attivo'}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Active folder breadcrumb header */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCategory(null);
                          setSearchQuery('');
                          setIsFolderManageMode(false);
                          setConfirmDeleteProductId(null);
                        }}
                        className="h-9 px-2.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-bold inline-flex items-center gap-1 active:scale-[0.97] transition-all shrink-0"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Cartelle</span>
                      </button>
                      <div className="min-w-0">
                        <h2 className="text-sm font-extrabold text-stone-900 truncate">
                          {isSearching
                            ? `"${searchQuery.trim()}"`
                            : selectedCategory}
                        </h2>
                      </div>
                      <span className="text-[11px] font-mono-num font-semibold text-stone-500 shrink-0">
                        ({visibleProducts.length})
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setIsFolderManageMode((v) => !v);
                          setConfirmDeleteProductId(null);
                        }}
                        aria-pressed={isFolderManageMode}
                        className={`h-9 px-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 active:scale-[0.97] transition-all ${
                          isFolderManageMode
                            ? 'bg-stone-900 border-stone-900 text-white'
                            : 'bg-white border-stone-300 text-stone-800 hover:bg-stone-100'
                        }`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{isFolderManageMode ? 'Fine' : 'Gestisci'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteProductId(null);
                          setQuickEditingProduct(null);
                          setIsCreateProductOpen(true);
                        }}
                        className="h-9 px-3 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-xs font-bold inline-flex items-center gap-1 active:scale-[0.97] transition-all"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Aggiungi</span>
                      </button>
                    </div>
                  </div>

                  {isFolderManageMode && visibleProducts.length > 0 && (
                    <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-900 flex items-center justify-between gap-2">
                      <span>
                        Modalità modifica cartella: scegli tra <strong>pz</strong> e{' '}
                        <strong>kg</strong>, modifica o elimina gli articoli.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsFolderManageMode(false);
                          setConfirmDeleteProductId(null);
                        }}
                        className="text-amber-950 font-extrabold underline shrink-0"
                      >
                        Torna a vendita
                      </button>
                    </div>
                  )}

                  {visibleProducts.length === 0 ? (
                    <div className="py-10 px-4 text-center bg-white rounded-2xl border border-stone-200 space-y-3">
                      <p className="text-sm font-bold text-stone-700">
                        Nessun sottoprodotto trovato
                      </p>
                      <p className="text-xs text-stone-500">
                        {products.length === 0
                          ? 'La tabella prodotti su Supabase è vuota.'
                          : 'Puoi aggiungere un nuovo articolo qui oppure cambiare ricerca.'}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteProductId(null);
                            setQuickEditingProduct(null);
                            setIsCreateProductOpen(true);
                          }}
                          className="h-10 px-4 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-xs font-bold inline-flex items-center gap-2 active:scale-[0.98] transition-all"
                        >
                          <Plus className="w-4 h-4" />
                          <span>
                            {selectedCategory && !isSearching
                              ? `Aggiungi in ${selectedCategory}`
                              : 'Aggiungi Articolo'}
                          </span>
                        </button>
                        {!isSearching && products.length === 0 && (
                          <button
                            type="button"
                            onClick={() => void handleSeedDefaultProducts()}
                            className="h-10 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 text-xs font-bold inline-flex items-center gap-2 active:scale-[0.98] transition-all"
                          >
                            <Plus className="w-4 h-4" />
                            <span>Carica Sottoprodotti Predefiniti</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {visibleProducts.map((product) => {
                        const isKg = product.unit === 'kg';
                        const inCartCount = cart
                          .filter((i) => i.productId === product.id)
                          .reduce((sum, i) => sum + (isKg ? 1 : i.quantityOrGrams), 0);

                        if (isFolderManageMode) {
                          const isConfirmingDel = confirmDeleteProductId === product.id;

                          return (
                            <div
                              key={product.id}
                              className="min-h-[140px] p-2.5 lg:p-3 rounded-xl border border-stone-300 bg-white flex flex-col justify-between gap-2 shadow-2xs"
                            >
                              <button
                                type="button"
                                onClick={() => setQuickEditingProduct(product)}
                                className="w-full text-left flex-1 flex flex-col justify-between group cursor-pointer"
                              >
                                <div>
                                  {product.image && (
                                    <div className="mb-1.5 rounded-lg overflow-hidden border border-stone-100 bg-stone-100 h-14 w-full">
                                      <img
                                        src={product.image}
                                        alt={product.name}
                                        draggable={false}
                                        className="w-full h-full object-cover select-none"
                                      />
                                    </div>
                                  )}
                                  <div className="flex items-center justify-between gap-1.5 text-[10px] font-medium text-stone-500">
                                    <span className="truncate">{product.category}</span>
                                    <span className="font-mono-num shrink-0">
                                      {isVentilated ? 'VI' : `${product.vatRate}%`}
                                    </span>
                                  </div>
                                  <h3 className="mt-1 text-xs lg:text-[13px] font-bold text-stone-900 group-hover:text-orange-700 leading-snug line-clamp-2 transition-colors">
                                    {product.name}
                                  </h3>
                                </div>

                                <div className="mt-1.5 flex items-baseline justify-between gap-1 font-mono-num">
                                  <span className="text-sm font-extrabold text-stone-900">
                                    {formatCurrency(product.price)}
                                    <span className="text-[11px] font-semibold text-stone-500">
                                      /{product.unit}
                                    </span>
                                  </span>
                                  {product.stock !== undefined && (
                                    <span className="text-[10px] font-bold text-stone-400">
                                      {product.stock} {product.unit}
                                    </span>
                                  )}
                                </div>
                              </button>

                              {/* Quick pz / kg switch + Edit + Delete */}
                              <div className="pt-2 border-t border-stone-100 space-y-1.5">
                                <div className="grid grid-cols-2 gap-1 p-0.5 bg-stone-100 rounded-lg">
                                  <button
                                    type="button"
                                    aria-pressed={product.unit === 'pz'}
                                    onClick={() => {
                                      if (product.unit !== 'pz') {
                                        void handleUpdateProduct({ ...product, unit: 'pz' });
                                      }
                                    }}
                                    className={`h-7 rounded-md text-[11px] font-extrabold inline-flex items-center justify-center gap-1 transition-all ${
                                      product.unit === 'pz'
                                        ? 'bg-orange-700 text-white shadow-2xs'
                                        : 'text-stone-600 hover:bg-white'
                                    }`}
                                  >
                                    <Package className="w-3 h-3 shrink-0" />
                                    <span>pz</span>
                                  </button>
                                  <button
                                    type="button"
                                    aria-pressed={product.unit === 'kg'}
                                    onClick={() => {
                                      if (product.unit !== 'kg') {
                                        void handleUpdateProduct({ ...product, unit: 'kg' });
                                      }
                                    }}
                                    className={`h-7 rounded-md text-[11px] font-extrabold inline-flex items-center justify-center gap-1 transition-all ${
                                      product.unit === 'kg'
                                        ? 'bg-orange-700 text-white shadow-2xs'
                                        : 'text-stone-600 hover:bg-white'
                                    }`}
                                  >
                                    <Scale className="w-3 h-3 shrink-0" />
                                    <span>kg</span>
                                  </button>
                                </div>

                                {isConfirmingDel ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void handleDeleteProduct(product.id);
                                        setConfirmDeleteProductId(null);
                                      }}
                                      className="flex-1 h-7 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-extrabold"
                                    >
                                      Conferma
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteProductId(null)}
                                      className="h-7 px-2.5 rounded-lg border border-stone-300 bg-white text-stone-700 text-[11px] font-bold"
                                    >
                                      No
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => setQuickEditingProduct(product)}
                                      className="flex-1 h-7 rounded-lg border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-800 text-[11px] font-bold inline-flex items-center justify-center gap-1"
                                    >
                                      <Edit3 className="w-3 h-3" />
                                      <span>Modifica</span>
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Elimina ${product.name}`}
                                      onClick={() => setConfirmDeleteProductId(product.id)}
                                      className="h-7 w-8 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 inline-flex items-center justify-center shrink-0"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        }

                        return (
                          <button
                            key={product.id}
                            type="button"
                            onPointerDown={(e) => handleProductPointerDown(e, product)}
                            onPointerMove={handleProductPointerMove}
                            onPointerUp={clearLongPressTimer}
                            onPointerLeave={clearLongPressTimer}
                            onPointerCancel={clearLongPressTimer}
                            onContextMenu={(e) => e.preventDefault()}
                            onClick={() => {
                              if (longPressTriggeredRef.current) {
                                longPressTriggeredRef.current = false;
                                return;
                              }
                              handleProductClick(product);
                            }}
                            className={`group relative min-h-[96px] p-2.5 lg:p-3 rounded-xl border text-left flex flex-col justify-between select-none transition-all duration-150 active:scale-[0.97] ${
                              pendingMultiplier !== null
                                ? 'bg-amber-50/70 border-amber-300 hover:border-orange-500'
                                : inCartCount > 0
                                ? 'bg-orange-50/60 border-orange-300 hover:border-orange-400'
                                : 'bg-white border-stone-200 hover:border-stone-300 hover:bg-stone-50/40'
                            }`}
                          >
                            <div>
                              {product.image && (
                                <div className="mb-1.5 rounded-lg overflow-hidden border border-stone-100 bg-stone-100 h-14 w-full">
                                  <img
                                    src={product.image}
                                    alt={product.name}
                                    draggable={false}
                                    className="w-full h-full object-cover select-none"
                                  />
                                </div>
                              )}
                              <div className="flex items-center justify-between gap-1.5 text-[10px] font-medium text-stone-500">
                                <span className="truncate">{product.category}</span>
                                <span className="font-mono-num shrink-0">
                                  {isVentilated ? 'VI' : `${product.vatRate}%`}
                                </span>
                              </div>
                              <h3 className="mt-1 text-xs lg:text-[13px] font-bold text-stone-900 leading-snug line-clamp-2">
                                {product.name}
                              </h3>
                            </div>

                            <div className="mt-2 pt-1.5 border-t border-stone-100 flex items-end justify-between gap-1.5">
                              <div className="font-mono-num">
                                <span className="text-sm lg:text-base font-extrabold text-stone-900">
                                  {formatCurrency(product.price)}
                                </span>
                                <span className="text-[11px] font-semibold text-stone-500">
                                  /{product.unit}
                                </span>
                                {product.stock !== undefined && (
                                  <span
                                    className={`block text-[10px] font-bold mt-0.5 ${
                                      product.stock <= 0
                                        ? 'text-red-700'
                                        : product.stock <= 5
                                        ? 'text-amber-700'
                                        : 'text-stone-400'
                                    }`}
                                  >
                                    Disp: {product.stock} {product.unit}
                                  </span>
                                )}
                              </div>

                              <span
                                className={`text-[11px] font-bold whitespace-nowrap shrink-0 ${
                                  pendingMultiplier !== null || isKg
                                    ? 'text-orange-700'
                                    : 'text-stone-600'
                                }`}
                              >
                                {pendingMultiplier !== null
                                  ? `${pendingMultiplier.toLocaleString('it-IT')} ×`
                                  : isKg
                                  ? 'Al kg'
                                  : inCartCount > 0
                                  ? `${inCartCount} pz`
                                  : '+1 pz'}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* CENTER DOCKED PANEL: Tastiera Prezzo e Q.tà (+3 cm larghezza) */}
          <aside
            aria-label="Tastiera prezzo libero"
            className="hidden md:flex md:w-[318px] lg:w-[338px] xl:w-[358px] shrink-0 border-l border-stone-200 bg-white flex-col overflow-hidden"
          >
            <InlinePriceKeypad
              activeCategory={selectedCategory}
              vatMode={storeSettings.vatMode}
              pendingMultiplier={pendingMultiplier}
              onMultiplierChange={setPendingMultiplier}
              onOpenMultiplyProduct={(mult) => setMultiplyModalMultiplier(mult)}
              onAddCustomItem={handleAddCustomPriceItem}
            />
          </aside>

          {/* RIGHT COLUMN: Scontrino Attivo (Landscape / Tablet md+) */}
          <aside
            aria-label="Scontrino attivo"
            className="hidden md:flex md:w-[250px] lg:w-[310px] xl:w-[355px] shrink-0 border-l border-stone-200 bg-white flex-col overflow-hidden"
          >
            {renderReceiptPanel(false)}
          </aside>

          {/* Mobile Sticky Bottom Bar (< md) */}
          <div className="md:hidden fixed bottom-0 left-0 right-0 z-30 p-3 bg-white/95 backdrop-blur-md border-t border-stone-200 flex items-center justify-between gap-3">
            <div>
              <span className="block text-xs text-stone-500 font-medium">
                Scontrino ({cart.length} {cart.length === 1 ? 'riga' : 'righe'})
              </span>
              <span className="font-mono-num text-xl font-extrabold text-stone-900">
                {formatCurrency(totals.totalGross)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="h-12 px-5 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-sm font-bold flex items-center gap-2 active:scale-[0.98] transition-all"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Apri Scontrino</span>
            </button>
          </div>

          {/* Mobile Slide-Over Receipt Drawer (< md) */}
          {mobileCartOpen && (
            <div className="md:hidden fixed inset-0 z-50 flex justify-end bg-stone-950/50 backdrop-blur-xs">
              <div className="w-full max-w-md h-full bg-white shadow-2xl flex flex-col overflow-hidden">
                {renderReceiptPanel(true)}
              </div>
            </div>
          )}
        </main>
      )}

      {activeTab === 'storico' && (
        <HistoryClosureView
          receipts={receipts}
          movements={supabaseMovements}
          storeSettings={storeSettings}
          epsonSettings={epsonSettings}
          fattureCount={issuedFatture.length}
          activeSession={activeCashSession}
          closedSessions={closedSessions}
          isClosingSession={sessionActionPending}
          sessionError={supabaseError}
          onOpenCashModal={() => setIsOpeningModalRequested(true)}
          onOpenMovementModal={() => setIsMovementModalOpen(true)}
          onOpenFatture={() => setActiveTab('fatture')}
          onCloseCashSession={handleCloseCashSession}
          onClearClosedSessions={handleClearCashMovements}
          onClearCashMovements={handleClearCashMovements}
          onVoidReceipt={(id) => void handleVoidReceipt(id)}
          onInspectReceipt={(receipt) =>
            setActiveReceiptModal({ receipt, justCompleted: false })
          }
          onRefreshData={() => void refreshSupabaseData(false)}
          isRefreshing={dataLoading}
        />
      )}

      {activeTab === 'fatture' && (
        <FatturaArchivioView
          fatture={issuedFatture}
          storeSettings={storeSettings}
          onUpdateFatture={handleUpdateIssuedFatture}
          onPrintNonFiscalCourtesy={
            epsonSettings.activeDriver === 'custom-q3x-rt'
              ? handlePrintNonFiscalInvoiceCourtesy
              : undefined
          }
          onOpenArubaSettings={() => setActiveTab('impostazioni')}
        />
      )}

      {activeTab === 'clienti' && (
        <RubricaClientiView
          clienti={rubricaClienti}
          onChangeClienti={setRubricaClienti}
        />
      )}

      {activeTab === 'impostazioni' && (
        <SettingsView
          products={products}
          availableCategories={catalogCategories}
          storeSettings={storeSettings}
          closureSummary={todayClosureSummary}
          epsonSettings={epsonSettings}
          onUpdateEpsonSettings={setEpsonSettings}
          onAddProduct={handleAddProduct}
          onUpdateProduct={handleUpdateProduct}
          onDeleteProduct={handleDeleteProduct}
          onRefreshCatalog={() => refreshSupabaseData(false)}
          onSeedDefaults={handleSeedDefaultProducts}
          onSyncPizzeriaFromListino={handleSyncPizzeriaFolder}
          onUpdateStoreSettings={setStoreSettings}
          onImportBackup={(data) => {
            if (data.storeSettings) {
              setStoreSettings({
                ...DEFAULT_STORE_SETTINGS,
                ...data.storeSettings,
                phone: data.storeSettings.phone ?? DEFAULT_STORE_SETTINGS.phone,
                vatMode: data.storeSettings.vatMode || DEFAULT_STORE_SETTINGS.vatMode,
                ventilationPurchases: {
                  ...DEFAULT_STORE_SETTINGS.ventilationPurchases,
                  ...(data.storeSettings.ventilationPurchases || {}),
                },
              });
            }
          }}
        />
      )}

      {/* Modals */}
      <WeightKeypadModal
        product={weighingProduct}
        initialGrams={editingInitialGrams}
        isEditing={Boolean(editingWeightLineId)}
        vatMode={storeSettings.vatMode}
        onConfirm={handleConfirmWeight}
        onClose={() => {
          setWeighingProduct(null);
          setEditingWeightLineId(null);
        }}
      />

      <NoteModal
        item={noteEditingItem}
        onSave={handleSaveNotes}
        onClose={() => setNoteEditingItem(null)}
      />

      <DiscountModal
        isOpen={isDiscountOpen}
        subtotalGross={totals.subtotalGross}
        currentDiscount={discount}
        onApply={(newDiscount) => {
          setDiscount(newDiscount);
          setIsDiscountOpen(false);
        }}
        onClose={() => setIsDiscountOpen(false)}
      />

      <PaymentMethodModal
        isOpen={isPaymentMethodOpen}
        totalGross={totals.totalGross}
        isBusy={sessionActionPending}
        onSelectDirectMethod={(method, cashReceived, changeGiven, codiceLotteria) => {
          setIsPaymentMethodOpen(false);
          finalizeReceipt(method, cashReceived, changeGiven, codiceLotteria);
        }}
        onSelectCashWithChange={() => {
          setIsPaymentMethodOpen(false);
          setIsCashOpen(true);
        }}
        onProceedToInvoice={(method) => {
          setIsPaymentMethodOpen(false);
          setInvoiceFlowMethod(method);
        }}
        onClose={() => setIsPaymentMethodOpen(false)}
      />

      <FatturaModal
        isOpen={invoiceFlowMethod !== null}
        items={cart}
        discountAmount={totals.discountAmount}
        paymentMethod={invoiceFlowMethod || 'Contanti'}
        storeSettings={storeSettings}
        rubricaClienti={rubricaClienti}
        onRubricaUpdated={setRubricaClienti}
        defaultPrintNonFiscalSlip={epsonSettings.customQ3x.printNonFiscalOnInvoice}
        isSubmitting={sessionActionPending}
        onEmitFattura={(payload) => void handleEmitFattura(payload)}
        onClose={() => setInvoiceFlowMethod(null)}
      />

      <CashPaymentModal
        isOpen={isCashOpen}
        totalGross={totals.totalGross}
        onConfirm={(cashReceived, changeGiven) =>
          finalizeReceipt('Contanti', cashReceived, changeGiven)
        }
        onClose={() => setIsCashOpen(false)}
      />

      <ComandaModal
        isOpen={isComandaOpen}
        items={comandaModalPayload?.items ?? cart}
        nextProgressiveNumber={
          comandaModalPayload?.progressiveNumber ?? nextProgressiveNumber
        }
        storeSettings={comandaModalPayload?.storeSettings ?? storeSettings}
        comandaPrinter={activeConnections.comandaPrinter}
        orderNumber={comandaModalPayload?.orderNumber ?? resolvedComandaOrderNumber}
        deliveryMode={
          comandaModalPayload?.deliveryMode ?? primaryComandaMeta?.deliveryMode
        }
        tableNumber={
          comandaModalPayload?.tableNumber ?? primaryComandaMeta?.tableNumber
        }
        pickupDate={comandaModalPayload?.pickupDate ?? primaryComandaMeta?.pickupDate}
        pickupTime={comandaModalPayload?.pickupTime ?? primaryComandaMeta?.pickupTime}
        customerName={
          comandaModalPayload?.customerName ?? primaryComandaMeta?.customerName
        }
        totalAmount={comandaModalPayload?.totalAmount ?? resolvedComandaTotal}
        subtotalAmount={comandaModalPayload?.subtotalAmount ?? totals.subtotalGross}
        initialFeedback={comandaModalInitialFeedback}
        autoSystemPrint={comandaModalAutoSystemPrint}
        onClose={() => {
          setIsComandaOpen(false);
          setComandaModalInitialFeedback(null);
          setComandaModalPayload(null);
          setComandaModalAutoSystemPrint(false);
        }}
      />

      <ReceiptDetailModal
        receipt={activeReceiptModal?.receipt || null}
        storeSettings={storeSettings}
        justCompleted={activeReceiptModal?.justCompleted}
        onVoidReceipt={(receipt) => handleVoidReceipt(receipt.id)}
        onClose={() => setActiveReceiptModal(null)}
      />

      <CustomPriceKeypadModal
        isOpen={isCustomPriceOpen}
        vatMode={storeSettings.vatMode}
        onOpenMultiplyProduct={(mult) => setMultiplyModalMultiplier(mult)}
        onConfirm={handleAddCustomPriceItem}
        onClose={() => setIsCustomPriceOpen(false)}
      />

      <BarcodeRegisterModal
        barcode={pendingRegisterBarcode}
        defaultCategory={selectedCategory}
        availableCategories={catalogCategories}
        vatMode={storeSettings.vatMode}
        onSaveNewProduct={(newProd, addToCartAfterSave) =>
          void handleSaveScannedProduct(newProd, addToCartAfterSave)
        }
        onClose={() => setPendingRegisterBarcode(null)}
      />

      <ProductQuickEditModal
        isOpen={isCreateProductOpen || Boolean(quickEditingProduct)}
        mode={quickEditingProduct ? 'edit' : 'create'}
        product={quickEditingProduct}
        defaultCategory={selectedCategory}
        availableCategories={catalogCategories}
        vatMode={storeSettings.vatMode}
        onCreate={(newProd) => {
          void handleAddProduct(newProd).then((created) => {
            if (created && !selectedCategory) {
              setSelectedCategory(created.category);
            }
          });
        }}
        onSave={(updated) => {
          void handleUpdateProduct(updated);
          setQuickEditingProduct(null);
        }}
        onDelete={(productId) => {
          void handleDeleteProduct(productId);
          setQuickEditingProduct(null);
        }}
        onClose={() => {
          setIsCreateProductOpen(false);
          setQuickEditingProduct(null);
        }}
      />

      <MultiplyProductModal
        isOpen={multiplyModalMultiplier !== null}
        multiplier={multiplyModalMultiplier ?? 1}
        products={products}
        onSelectProduct={handleMultiplyStoredProduct}
        onClose={() => setMultiplyModalMultiplier(null)}
      />

      <PaymentDispatchModal
        job={pendingDispatchJob}
        storeSettings={storeSettings}
        connections={activeConnections}
        epsonSettings={epsonSettings}
        onCompleted={(receipt) => void commitCompletedReceipt(receipt)}
        onCancel={(hadConnectionError) => {
          setPendingDispatchJob(null);
          if (hadConnectionError) {
            setCheckoutError(
              'Mancato collegamento cassa. Lo scontrino non è stato chiuso.'
            );
          }
        }}
        onOpenSettings={() => {
          setPendingDispatchJob(null);
          setMobileCartOpen(false);
          setActiveTab('impostazioni');
        }}
        onEpsonRealPrintSuccess={(msg) => setEpsonSuccessToast(msg)}
      />

      <CashOpeningModal
        isOpen={shouldForceOpenModal}
        isSubmitting={sessionActionPending}
        errorMessage={supabaseError}
        onOpenSession={handleOpenCashSession}
        onGoToHistory={
          activeTab === 'cassa'
            ? () => {
                setIsOpeningModalRequested(false);
                setActiveTab('storico');
              }
            : undefined
        }
      />

      <CashMovementModal
        isOpen={isMovementModalOpen}
        sessioneId={activeCashSession?.session.id ?? null}
        isSubmitting={sessionActionPending}
        errorMessage={supabaseError}
        onSubmit={handleRecordDrawerMovement}
        onClose={() => setIsMovementModalOpen(false)}
      />

      <OverdueCorrispettiviModal
        isOpen={isOverdueClosureNeeded}
        activeSession={activeCashSession}
        receipts={receipts}
        storeSettings={storeSettings}
        isSubmitting={sessionActionPending}
        onExecuteClosure={handleExecuteOverdueClosure}
        onGoToClosureHistory={() => {
          dismissOverduePromptForThisLoad();
          setOverdueDismissedTick((n) => n + 1);
          setActiveTab('storico');
        }}
        onDismissForNow={() => {
          dismissOverduePromptForThisLoad();
          setOverdueDismissedTick((n) => n + 1);
        }}
      />

      <VoidReceiptModal
        isOpen={isVoidModalOpen}
        todayReceipts={todayReceipts}
        hasActiveCartItems={cart.length > 0}
        activeCartTotal={totals.totalGross}
        activeCartCount={cart.length}
        onVoidActiveCart={handleClearCart}
        onVoidIssuedReceipt={(receipt) => handleVoidReceipt(receipt.id)}
        onClose={() => setIsVoidModalOpen(false)}
      />

      <UnsentZClosuresModal
        payload={unsentZSlipPayload}
        storeSettings={storeSettings}
        epsonSettings={epsonSettings}
        onClose={() => setUnsentZSlipPayload(null)}
      />

      <ScaleReceiptOcrModal
        isOpen={isScaleOcrOpen}
        vatMode={storeSettings.vatMode}
        onConfirmLines={handleConfirmScaleOcrLines}
        onClose={() => setIsScaleOcrOpen(false)}
      />

      {!activeReceiptModal && !isComandaOpen && cart.length > 0 && (
        <div className="pos-print-active-receipt">
          <div id="printable-area" className="font-mono-num text-xs text-black">
            <div className="text-center border-b border-dashed border-black pb-2 mb-2">
              <p className="font-sans text-sm font-extrabold">
                {storeSettings.storeName}
              </p>
              <p className="text-[11px] font-sans whitespace-pre-line">
                {storeSettings.address}
              </p>
              <p className="text-[11px]">{storeSettings.vatNumber}</p>
              {storeSettings.phone && (
                <p className="text-[11px] font-sans">{storeSettings.phone}</p>
              )}
              <p className="text-[11px] font-bold mt-1.5">
                SCONTRINO #{String(nextProgressiveNumber).padStart(3, '0')}
              </p>
              <p className="text-[11px]">
                {new Date().toLocaleString('it-IT', {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </p>
              {activeLoadedComande.length > 0 && (
                <div className="text-[11px] font-bold mt-1 space-y-0.5">
                  <p>
                    {activeLoadedComande
                      .map((cmd) => {
                        const parts = [`Comanda #${cmd.orderNumber}`];
                        if (cmd.tableNumber !== undefined) {
                          parts.push(`Tavolo n. ${cmd.tableNumber}`);
                        } else if (cmd.deliveryMode) {
                          parts.push(
                            cmd.deliveryMode === 'tavolo' ? 'Tavolo' : 'Asporto'
                          );
                        }
                        if (cmd.pickupTime) {
                          parts.push(
                            cmd.pickupTime.toUpperCase() === 'SUBITO'
                              ? 'Ritiro SUBITO'
                              : `Ritiro ore ${cmd.pickupTime}`
                          );
                        }
                        return parts.join(' · ');
                      })
                      .join(' | ')}
                  </p>
                  <div className="flex justify-center pt-1">
                    <OrderBarcode
                      orderNumber={resolvedComandaOrderNumber}
                      total={resolvedComandaTotal}
                      subtotal={totals.subtotalGross}
                      compact
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5 border-b border-dashed border-black pb-2 mb-2">
              {cart.map((item) => {
                const lineTotal = calculateLineTotal(
                  item.unit,
                  item.unitPrice,
                  item.quantityOrGrams
                );
                return (
                  <div key={item.lineId}>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-sans font-semibold">{item.name}</span>
                      <span className="font-bold shrink-0">
                        {formatCurrency(lineTotal)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span>
                        {formatWeightOrQty(item.unit, item.quantityOrGrams)} ×{' '}
                        {formatCurrency(item.unitPrice)}/{item.unit}
                      </span>
                      <span>{isVentilated ? 'IVA VI' : `IVA ${item.vatRate}%`}</span>
                    </div>
                    {item.notes.length > 0 && (
                      <p className="text-[11px] font-sans italic">
                        Note: {item.notes.join(', ')}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="space-y-1 border-b border-dashed border-black pb-2 mb-2">
              {(totals.discountAmount > 0 ||
                Math.abs(totals.roundingAdjustment) >= 0.005) && (
                <div className="flex justify-between">
                  <span>Subtotale</span>
                  <span>{formatCurrency(totals.subtotalGross)}</span>
                </div>
              )}
              {totals.discountAmount > 0 && (
                <div className="flex justify-between font-semibold">
                  <span>{totals.discountLabel || 'Sconto'}</span>
                  <span>-{formatCurrency(totals.discountAmount)}</span>
                </div>
              )}
              {Math.abs(totals.roundingAdjustment) >= 0.005 && (
                <div className="flex justify-between text-[11px]">
                  <span>Arrotondamento 5 cent</span>
                  <span>
                    {totals.roundingAdjustment > 0 ? '+' : ''}
                    {formatCurrency(totals.roundingAdjustment)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-base font-extrabold pt-1">
                <span>TOTALE</span>
                <span>{formatCurrency(totals.totalGross)}</span>
              </div>
            </div>

            {isVentilated ? (
              <p className="text-[10px] mb-2">
                Aliquota: VI (Ventilazione IVA) — {formatCurrency(totals.totalGross)}
              </p>
            ) : (
              <div className="mb-2 text-[10px]">
                {totals.vatBreakdown.map((row) => (
                  <div key={row.rate} className="flex justify-between">
                    <span>IVA {row.rate}%</span>
                    <span>
                      {formatCurrency(row.net)} + {formatCurrency(row.vat)} ={' '}
                      {formatCurrency(row.gross)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <p className="text-center font-sans text-[11px] border-t border-dashed border-black pt-2">
              {storeSettings.receiptFooter}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
