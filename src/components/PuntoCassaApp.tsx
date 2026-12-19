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
  Clock,
  Edit3,
  ExternalLink,
  FileText,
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
  Settings,
  ShoppingBag,
  Trash2,
  Users,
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
import { LoyaltyQrBlock } from './LoyaltyQrBlock';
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
  LOYALTY_THRESHOLD_EUR,
  QrTokenSyncState,
  calculateLoyaltyPoints,
  clearLatestQrTokenSyncError,
  ensureLoyaltyTokenForAmount,
  getLatestQrTokenSyncError,
  resolveNormalizedLoyaltyQrConfig,
  subscribeQrTokenSyncStatus,
  syncQrTokenToSupabasePunti,
} from '../services/loyaltyQrService';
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

type StationId = 1 | 2;

const STORAGE_KEYS = {
  cart: 'fornobanco_cart_v1',
  discount: 'fornobanco_discount_v1',
  cart2: 'fornobanco_cart2_v1',
  discount2: 'fornobanco_discount2_v1',
  dualMode: 'fornobanco_dual_operator_v1',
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

type SettingsSubTab = 'generali' | 'storico' | 'fatture' | 'clienti';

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
  const [activeTab, setActiveTab] = useState<'cassa' | 'impostazioni'>(() =>
    initialTab === 'cassa' ? 'cassa' : 'impostazioni'
  );
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>(() =>
    initialTab === 'storico' || initialTab === 'fatture' || initialTab === 'clienti'
      ? initialTab
      : 'generali'
  );
  const [, setOverdueDismissedTick] = useState<number>(0);

  const openSettingsSection = useCallback((subTab: SettingsSubTab = 'generali') => {
    setActiveTab('impostazioni');
    setSettingsSubTab(subTab);
  }, []);

  useEffect(() => {
    if (initialTab === 'cassa') {
      setActiveTab('cassa');
    } else {
      setActiveTab('impostazioni');
      if (initialTab === 'storico' || initialTab === 'fatture' || initialTab === 'clienti') {
        setSettingsSubTab(initialTab);
      } else {
        setSettingsSubTab('generali');
      }
    }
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
  const [qrSyncError, setQrSyncError] = useState<QrTokenSyncState | null>(() =>
    getLatestQrTokenSyncError()
  );

  useEffect(() => {
    setQrSyncError(getLatestQrTokenSyncError());
    return subscribeQrTokenSyncStatus(() => {
      setQrSyncError(getLatestQrTokenSyncError());
    });
  }, []);
  const [isOpeningModalRequested, setIsOpeningModalRequested] =
    useState<boolean>(false);
  const [isMovementModalOpen, setIsMovementModalOpen] =
    useState<boolean>(false);
  const [isVoidModalOpen, setIsVoidModalOpen] = useState<boolean>(false);
  const [voidModalStation, setVoidModalStation] = useState<StationId>(1);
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
  const [invoiceFlowStation, setInvoiceFlowStation] = useState<StationId>(1);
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

  const [isDualOperatorMode, setIsDualOperatorMode] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.dualMode);
      return raw === null ? true : raw === '1';
    } catch {
      return true;
    }
  });
  const [activeCatalogStation, setActiveCatalogStation] = useState<StationId>(1);

  const [cart, setCart] = useState<CartItem[]>(() =>
    loadArrayFromStorage<CartItem>(STORAGE_KEYS.cart, []).map((item) => ({
      ...item,
      notes: Array.isArray(item.notes) ? item.notes : [],
    }))
  );
  const [cart2, setCart2] = useState<CartItem[]>(() =>
    loadArrayFromStorage<CartItem>(STORAGE_KEYS.cart2, []).map((item) => ({
      ...item,
      notes: Array.isArray(item.notes) ? item.notes : [],
    }))
  );
  const showDualStations = isDualOperatorMode || cart2.length > 0;

  const parseDiscountStorage = (key: string): DiscountConfig | null => {
    try {
      const raw = localStorage.getItem(key);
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
  };

  const [discount, setDiscount] = useState<DiscountConfig | null>(() =>
    parseDiscountStorage(STORAGE_KEYS.discount)
  );
  const [discount2, setDiscount2] = useState<DiscountConfig | null>(() =>
    parseDiscountStorage(STORAGE_KEYS.discount2)
  );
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
      loyaltyQr: resolveNormalizedLoyaltyQrConfig(saved.loyaltyQr),
    };
  });

  useEffect(() => {
    safeSaveToStorage(STORAGE_KEYS.cart, cart);
  }, [cart]);

  useEffect(() => {
    safeSaveToStorage(STORAGE_KEYS.cart2, cart2);
  }, [cart2]);

  useEffect(() => {
    safeSaveToStorage(STORAGE_KEYS.discount, discount);
  }, [discount]);

  useEffect(() => {
    safeSaveToStorage(STORAGE_KEYS.discount2, discount2);
  }, [discount2]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.dualMode, isDualOperatorMode ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [isDualOperatorMode]);

  useEffect(() => {
    safeSaveToStorage(STORAGE_KEYS.settings, storeSettings);
  }, [storeSettings]);

  // Catalog filters (null = vista Cartelle, Category = sottocartella aperta)
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState<boolean>(false);
  const [printPreviewStation, setPrintPreviewStation] = useState<StationId>(1);

  // Modals state
  const [weighingProduct, setWeighingProduct] = useState<Product | null>(null);
  const [weighingStation, setWeighingStation] = useState<StationId>(1);
  const [editingWeightLineId, setEditingWeightLineId] = useState<string | null>(null);
  const [noteEditingItem, setNoteEditingItem] = useState<CartItem | null>(null);
  const [noteEditingStation, setNoteEditingStation] = useState<StationId>(1);
  const [isDiscountOpen, setIsDiscountOpen] = useState<boolean>(false);
  const [discountStation, setDiscountStation] = useState<StationId>(1);
  const [isPaymentMethodOpen, setIsPaymentMethodOpen] = useState<boolean>(false);
  const [paymentMethodStation, setPaymentMethodStation] = useState<StationId>(1);
  const [isCashOpen, setIsCashOpen] = useState<boolean>(false);
  const [cashOpenStation, setCashOpenStation] = useState<StationId>(1);
  const [isComandaOpen, setIsComandaOpen] = useState<boolean>(false);
  const [comandaModalStation, setComandaModalStation] = useState<StationId>(1);
  const [comandaPrintingStation, setComandaPrintingStation] =
    useState<StationId | null>(null);
  const [comandaToast, setComandaToast] = useState<{
    station?: StationId;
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
  const [pendingMultiplier2, setPendingMultiplier2] = useState<number | null>(null);
  const [multiplyModalTarget, setMultiplyModalTarget] = useState<{
    station: StationId;
    multiplier: number;
  } | null>(null);
  const [pendingDispatchJob, setPendingDispatchJob] =
    useState<PendingDispatchJob | null>(null);
  const [pendingDispatchStation, setPendingDispatchStation] = useState<StationId>(1);
  const [activeReceiptModal, setActiveReceiptModal] = useState<{
    receipt: Receipt;
    justCompleted: boolean;
  } | null>(null);
  type LoadedComandaMetaMap = Record<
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
      | 'loyaltyQrToken'
      | 'loyaltyPoints'
    >
  >;
  const [loadedComandeMeta, setLoadedComandeMeta] = useState<LoadedComandaMetaMap>(
    {}
  );
  const [loadedComandeMeta2, setLoadedComandeMeta2] = useState<LoadedComandaMetaMap>(
    {}
  );

  const cartRef = useRef<CartItem[]>(cart);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);
  const cart2Ref = useRef<CartItem[]>(cart2);
  useEffect(() => {
    cart2Ref.current = cart2;
  }, [cart2]);
  const activeCatalogStationRef = useRef<StationId>(activeCatalogStation);
  useEffect(() => {
    activeCatalogStationRef.current = activeCatalogStation;
  }, [activeCatalogStation]);

  const setStationCart = useCallback(
    (station: StationId, updater: React.SetStateAction<CartItem[]>) => {
      if (station === 1) {
        setCart(updater);
      } else {
        setCart2(updater);
      }
    },
    []
  );

  const setStationDiscount = useCallback(
    (station: StationId, value: DiscountConfig | null) => {
      if (station === 1) {
        setDiscount(value);
      } else {
        setDiscount2(value);
      }
    },
    []
  );

  const setStationComandeMeta = useCallback(
    (station: StationId, updater: React.SetStateAction<LoadedComandaMetaMap>) => {
      if (station === 1) {
        setLoadedComandeMeta(updater);
      } else {
        setLoadedComandeMeta2(updater);
      }
    },
    []
  );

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
      (activeTab === 'impostazioni' && settingsSubTab === 'generali')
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
      (activeTab === 'cassa' ||
        (activeTab === 'impostazioni' && settingsSubTab === 'storico')) &&
      !isEditingCassaCatalogRef.current
    ) {
      void refreshSupabaseData(true);
    }
  }, [activeTab, settingsSubTab, refreshSupabaseData]);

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
      multiplyModalTarget !== null ||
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

  const totals2 = useMemo(
    () =>
      calculateReceiptTotals(
        cart2,
        discount2,
        storeSettings.vatMode,
        storeSettings.ventilationPurchases
      ),
    [cart2, discount2, storeSettings.vatMode, storeSettings.ventilationPurchases]
  );

  const computeLoadedComande = (
    metaMap: LoadedComandaMetaMap,
    stationCart: CartItem[]
  ) => {
    const entries = Object.values(metaMap);
    return entries.filter((meta) =>
      stationCart.some((item) => item.lineId.startsWith(`cmd-${meta.orderId}-`))
    );
  };

  const activeLoadedComande = useMemo(
    () => computeLoadedComande(loadedComandeMeta, cart),
    [loadedComandeMeta, cart]
  );
  const activeLoadedComande2 = useMemo(
    () => computeLoadedComande(loadedComandeMeta2, cart2),
    [loadedComandeMeta2, cart2]
  );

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

  const primaryComandaMeta2 = activeLoadedComande2[0];
  const station2ProgressivePreview =
    nextProgressiveNumber + (cart.length > 0 ? 1 : 0);
  const resolvedComandaOrderNumber2 =
    primaryComandaMeta2?.orderNumber ||
    String(station2ProgressivePreview).padStart(3, '0');
  const resolvedComandaTotal2 = primaryComandaMeta2?.total ?? totals2.totalGross;
  const resolvedComandaBarcode2 = getOrderBarcodeValue(
    resolvedComandaOrderNumber2,
    resolvedComandaTotal2,
    totals2.subtotalGross
  );

  const [draftOrderLoyalty, setDraftOrderLoyalty] = useState<{
    1?: string;
    2?: string;
  }>({});

  const loadedComandaToken1 = useMemo(
    () =>
      activeLoadedComande.find((c) => Boolean(c.loyaltyQrToken))
        ?.loyaltyQrToken,
    [activeLoadedComande]
  );
  const loadedComandaToken2 = useMemo(
    () =>
      activeLoadedComande2.find((c) => Boolean(c.loyaltyQrToken))
        ?.loyaltyQrToken,
    [activeLoadedComande2]
  );

  useEffect(() => {
    setDraftOrderLoyalty((prev) => {
      const effectiveTotal1 = Math.max(totals.totalGross, resolvedComandaTotal);
      const effectiveTotal2 = Math.max(
        totals2.totalGross,
        resolvedComandaTotal2
      );
      const seed1 = loadedComandaToken1 ?? prev[1];
      const seed2 = loadedComandaToken2 ?? prev[2];
      const next1 =
        cart.length === 0 && activeLoadedComande.length === 0
          ? undefined
          : ensureLoyaltyTokenForAmount(seed1, 'scontrino', effectiveTotal1)
              .token;
      const next2 =
        cart2.length === 0 && activeLoadedComande2.length === 0
          ? undefined
          : ensureLoyaltyTokenForAmount(seed2, 'scontrino', effectiveTotal2)
              .token;
      if (prev[1] === next1 && prev[2] === next2) return prev;
      return { 1: next1, 2: next2 };
    });
  }, [
    cart.length,
    cart2.length,
    activeLoadedComande.length,
    activeLoadedComande2.length,
    totals.totalGross,
    totals2.totalGross,
    resolvedComandaTotal,
    resolvedComandaTotal2,
    loadedComandaToken1,
    loadedComandaToken2,
  ]);

  const dispatchClosedComandaPrint = useCallback(
    async (
      payload: ComandaPrintPayload,
      insertedMessage: string,
      targetStation: StationId = 1
    ) => {
      const printer =
        storeSettings.connections?.comandaPrinter ||
        DEFAULT_HARDWARE_CONNECTIONS.comandaPrinter;

      if (!printer?.enabled || printer.protocol === 'system-print') {
        setComandaModalStation(targetStation);
        setComandaModalPayload(payload);
        setComandaModalInitialFeedback({
          ok: true,
          text: `${insertedMessage}. Stampa comanda avviata (se la finestra di stampa non si apre nell'anteprima, usa i pulsanti qui sotto).`,
          showFallbacks: true,
        });
        setComandaModalAutoSystemPrint(true);
        setIsComandaOpen(true);
        setComandaToast({ station: targetStation, ok: true, text: insertedMessage });
        return;
      }

      setComandaPrintingStation(targetStation);
      setComandaToast({
        station: targetStation,
        ok: true,
        text: `${insertedMessage} · Invio stampa comanda...`,
      });
      const res = await sendComandaToPrinter(printer, payload);
      setComandaPrintingStation(null);

      if (res.ok) {
        if (res.rawBtIntentLaunched) {
          const switched = await verifyRawBtSwitch(700);
          if (!switched) {
            const target = `${printer.ipAddress || '192.168.16.95'}:${
              printer.port || 9100
            }`;
            setComandaModalStation(targetStation);
            setComandaModalPayload(payload);
            setComandaModalAutoSystemPrint(false);
            setComandaModalInitialFeedback({
              ok: false,
              text: `${insertedMessage}. LAN diretta non raggiungibile e app RawBT non avviata automaticamente su questo dispositivo. Installa RawBT (impostato su ${target}) oppure premi "Invia via RawBT" o "Stampa Sistema" qui sotto.`,
              showFallbacks: true,
            });
            setIsComandaOpen(true);
            setComandaToast({
              station: targetStation,
              ok: false,
              text: `${insertedMessage} · Completa stampa comanda`,
            });
            return;
          }
        }
        setComandaToast({
          station: targetStation,
          ok: true,
          text: `${insertedMessage} · ${res.message}`,
        });
        return;
      }

      setComandaModalStation(targetStation);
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
        station: targetStation,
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

    const explicitStation = isWrapper
      ? (pendingComanda as PendingComandaTransfer).targetStation
      : undefined;
    const targetStation: StationId =
      explicitStation === 2 || explicitStation === 1
        ? explicitStation
        : activeCatalogStationRef.current;

    if (explicitStation === 2) {
      setIsDualOperatorMode(true);
    }
    if (explicitStation === 1 || explicitStation === 2) {
      setActiveCatalogStation(targetStation);
    }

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

      setStationCart(targetStation, (prev) => {
        if (prev.some((item) => item.lineId.startsWith(`cmd-${comanda.orderId}-`))) {
          return prev;
        }
        return [...prev, ...newLines];
      });
      const transferLoyalty = ensureLoyaltyTokenForAmount(
        targetOrder.loyaltyQrToken || comanda.loyaltyQrToken,
        'comanda',
        roundCurrency(
          Number.isFinite(targetOrder.total) ? targetOrder.total : comanda.total
        )
      );
      if (transferLoyalty.token) {
        setDraftOrderLoyalty((prev) => ({
          ...prev,
          [targetStation]: prev[targetStation] && !targetOrder.loyaltyQrToken && !comanda.loyaltyQrToken
            ? prev[targetStation]
            : transferLoyalty.token,
        }));
      }

      setStationComandeMeta(targetStation, (prev) => ({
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
          loyaltyQrToken: transferLoyalty.token,
          loyaltyPoints:
            transferLoyalty.points > 0 ? transferLoyalty.points : undefined,
        },
      }));
      setActiveTab('cassa');
      setCheckoutError(null);

      const insertedMsg = `Comanda #${comanda.orderNumber} inserita in Operatore ${targetStation} (Scontrino ${targetStation})`;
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
            progressiveNumber:
              targetStation === 1 ? nextProgressiveNumber : station2ProgressivePreview,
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
            loyaltyQrToken: transferLoyalty.token,
            loyaltyPoints:
              transferLoyalty.points > 0 ? transferLoyalty.points : undefined,
          },
          insertedMsg,
          targetStation
        );
      } else {
        setComandaToast({ station: targetStation, ok: true, text: insertedMsg });
      }
    }

    onConsumePendingComanda?.(targetOrder.id);
  }, [
    pendingComanda,
    products,
    onConsumePendingComanda,
    nextProgressiveNumber,
    station2ProgressivePreview,
    storeSettings,
    dispatchClosedComandaPrint,
    setStationCart,
    setStationComandeMeta,
  ]);

  const addPieceLineToCart = (
    productId: string,
    name: string,
    category: Category,
    unitPrice: number,
    vatRate: VatRate,
    qtyToAdd: number,
    station: StationId = activeCatalogStationRef.current
  ) => {
    setStationCart(station, (prev) => {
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
  const handleMultiplyStoredProduct = (
    product: Product,
    multiplier: number,
    station: StationId = activeCatalogStationRef.current
  ) => {
    const safeMultiplier = multiplier > 0 ? multiplier : 1;

    if (product.unit === 'kg') {
      const grams = Math.max(1, Math.round(safeMultiplier * 1000));
      setStationCart(station, (prev) => [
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
        safeMultiplier,
        station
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
        1,
        station
      );
    }
  };

  // Add product click handler
  const handleProductClick = (
    product: Product,
    station: StationId = activeCatalogStationRef.current
  ) => {
    if (!activeCashSession) {
      setIsOpeningModalRequested(true);
      return;
    }

    const stationPendingMult = station === 1 ? pendingMultiplier : pendingMultiplier2;
    if (stationPendingMult !== null) {
      handleMultiplyStoredProduct(product, stationPendingMult, station);
      if (station === 1) setPendingMultiplier(null);
      else setPendingMultiplier2(null);
      return;
    }

    if (product.unit === 'kg') {
      setEditingWeightLineId(null);
      setWeighingStation(station);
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
      1,
      station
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
      setStationCart(weighingStation, (prev) =>
        prev.map((item) =>
          item.lineId === editingWeightLineId
            ? { ...item, quantityOrGrams: grams }
            : item
        )
      );
    } else {
      setStationCart(weighingStation, (prev) => [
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

  const handleEditCartLineWeight = (item: CartItem, station: StationId = 1) => {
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
    setWeighingStation(station);
    setWeighingProduct(product);
  };

  const handleAdjustPieceQty = (
    lineId: string,
    delta: number,
    station: StationId = 1
  ) => {
    setStationCart(station, (prev) =>
      prev
        .map((item) =>
          item.lineId === lineId
            ? { ...item, quantityOrGrams: item.quantityOrGrams + delta }
            : item
        )
        .filter((item) => item.quantityOrGrams > 0)
    );
  };

  const handleRemoveLine = (lineId: string, station: StationId = 1) => {
    setStationCart(station, (prev) => prev.filter((item) => item.lineId !== lineId));
  };

  const handleSaveNotes = (lineId: string, notes: string[]) => {
    setStationCart(noteEditingStation, (prev) =>
      prev.map((item) => (item.lineId === lineId ? { ...item, notes } : item))
    );
    setNoteEditingItem(null);
  };

  const handleClearCart = (station: StationId = 1) => {
    setStationCart(station, []);
    setStationDiscount(station, null);
    setStationComandeMeta(station, {});
    setDraftOrderLoyalty((prev) => ({ ...prev, [station]: undefined }));
  };

  const handleAddCustomPriceItem = (
    payload: {
      name: string;
      category: Category;
      price: number;
      vatRate: VatRate;
      quantity: number;
    },
    station: StationId = activeCatalogStationRef.current
  ) => {
    if (!activeCashSession) {
      setIsCustomPriceOpen(false);
      setIsOpeningModalRequested(true);
      return;
    }
    const customProductId = `custom-${payload.category}-${payload.vatRate}`;
    setStationCart(station, (prev) => {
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

  const handleDirectComandaPrint = async (station: StationId = 1) => {
    const targetCart = station === 1 ? cart : cart2;
    const targetTotals = station === 1 ? totals : totals2;
    const targetMeta = station === 1 ? primaryComandaMeta : primaryComandaMeta2;
    const targetOrderNum =
      station === 1 ? resolvedComandaOrderNumber : resolvedComandaOrderNumber2;
    const targetOrderTotal =
      station === 1 ? resolvedComandaTotal : resolvedComandaTotal2;
    const targetBarcode =
      station === 1 ? resolvedComandaBarcode : resolvedComandaBarcode2;
    const targetProg =
      station === 1 ? nextProgressiveNumber : station2ProgressivePreview;

    if (targetCart.length === 0 || comandaPrintingStation !== null) return;
    const stationLoadedToken =
      station === 1 ? loadedComandaToken1 : loadedComandaToken2;
    const effectiveComandaTotal = Math.max(
      targetOrderTotal,
      targetTotals.totalGross
    );
    const comandaLoyalty = ensureLoyaltyTokenForAmount(
      stationLoadedToken ?? targetMeta?.loyaltyQrToken ?? draftOrderLoyalty[station],
      'comanda',
      effectiveComandaTotal
    );
    if (comandaLoyalty.token !== draftOrderLoyalty[station]) {
      setDraftOrderLoyalty((prev) => ({
        ...prev,
        [station]: comandaLoyalty.token,
      }));
    }

    const printer = activeConnections.comandaPrinter;

    // If printer is not configured or uses OS print dialog, open the slip modal directly.
    if (!printer?.enabled || printer.protocol === 'system-print') {
      setComandaModalStation(station);
      setComandaModalPayload(null);
      setComandaModalAutoSystemPrint(false);
      setComandaModalInitialFeedback(null);
      setIsComandaOpen(true);
      return;
    }

    setComandaPrintingStation(station);
    setComandaToast(null);
    const res = await sendComandaToPrinter(printer, {
      items: targetCart,
      progressiveNumber: targetProg,
      storeSettings,
      orderNumber: targetOrderNum,
      deliveryMode: targetMeta?.deliveryMode,
      tableNumber: targetMeta?.tableNumber,
      pickupDate: targetMeta?.pickupDate,
      pickupTime: targetMeta?.pickupTime,
      customerName: targetMeta?.customerName,
      totalAmount: effectiveComandaTotal,
      subtotalAmount: targetTotals.subtotalGross,
      barcodeValue: targetBarcode,
      loyaltyQrToken: comandaLoyalty.token,
      loyaltyPoints:
        comandaLoyalty.points > 0 ? comandaLoyalty.points : undefined,
    });
    setComandaPrintingStation(null);

    if (res.ok) {
      if (res.rawBtIntentLaunched) {
        const switched = await verifyRawBtSwitch(700);
        if (!switched) {
          const target = `${printer.ipAddress || '192.168.16.95'}:${printer.port || 9100}`;
          setComandaModalStation(station);
          setComandaModalInitialFeedback({
            ok: false,
            text: `LAN diretta non raggiungibile e app RawBT non avviata automaticamente su questo dispositivo. Installa RawBT (impostato su ${target}) oppure usa "Stampa Sistema" qui sotto.`,
            showFallbacks: true,
          });
          setIsComandaOpen(true);
          return;
        }
      }
      setComandaToast({ station, ok: true, text: res.message });
      return;
    }

    setComandaModalStation(station);
    setComandaModalPayload(null);
    setComandaModalAutoSystemPrint(false);
    setComandaModalInitialFeedback({
      ok: false,
      text: res.message,
      showFallbacks: Boolean(res.needsLocalBridge || printer.protocol === 'custom-p3l-lan'),
    });
    setIsComandaOpen(true);
  };

  const handlePrintActiveReceipt = (station: StationId = 1) => {
    const targetCart = station === 1 ? cart : cart2;
    if (targetCart.length === 0) return;
    const targetTotals = station === 1 ? totals : totals2;
    const targetLoyaltyToken =
      (station === 1 ? loadedComandaToken1 : loadedComandaToken2) ??
      draftOrderLoyalty[station];
    if (
      targetLoyaltyToken &&
      targetTotals.totalGross >= LOYALTY_THRESHOLD_EUR
    ) {
      const prog =
        station === 1 ? nextProgressiveNumber : station2ProgressivePreview;
      void syncQrTokenToSupabasePunti({
        token: targetLoyaltyToken,
        points: calculateLoyaltyPoints(targetTotals.totalGross),
        totalEur: targetTotals.totalGross,
        sourceType: 'scontrino',
        docNumber: `#${String(prog).padStart(3, '0')}`,
      });
    }
    setPrintPreviewStation(station);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        try {
          window.print();
        } catch {
          // Ignore blocked print inside restricted iframe
        }
      });
    });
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
    const targetStation = pendingDispatchStation;
    setSessionActionPending(true);
    setSupabaseError(null);
    setCheckoutError(null);
    try {
      const { savedReceipt } = await completeSaleInSupabase(
        completedReceipt,
        knownProductIds,
        activeCashSession?.session.id ?? null
      );
      setStationCart(targetStation, []);
      setStationDiscount(targetStation, null);
      setStationComandeMeta(targetStation, {});
      setDraftOrderLoyalty((prev) => ({ ...prev, [targetStation]: undefined }));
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
    codiceLotteria?: string,
    station: StationId = paymentMethodStation
  ) => {
    const stationCart = station === 1 ? cart : cart2;
    const stationTotals = station === 1 ? totals : totals2;
    if (stationCart.length === 0) return;

    if (!activeCashSession) {
      setIsCashOpen(false);
      setIsOpeningModalRequested(true);
      return;
    }

    setCheckoutError(null);

    // Mandatory fiscal rule: lottery code only allowed on electronic payments > 0.00 EUR
    const normalizedLottery =
      paymentMethod !== 'Contanti' && stationTotals.totalGross > 0 && codiceLotteria
        ? codiceLotteria.trim().toUpperCase()
        : undefined;

    const stationLoadedToken =
      station === 1 ? loadedComandaToken1 : loadedComandaToken2;
    const ensuredLoyalty = ensureLoyaltyTokenForAmount(
      stationLoadedToken ?? draftOrderLoyalty[station],
      'scontrino',
      stationTotals.totalGross
    );

    const newReceipt: Receipt = {
      id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      progressiveNumber: nextProgressiveNumber,
      timestamp: new Date().toISOString(),
      items: stationCart,
      subtotalGross: stationTotals.subtotalGross,
      discountAmount: stationTotals.discountAmount,
      discountLabel: stationTotals.discountLabel,
      totalGross: stationTotals.totalGross,
      vatMode: storeSettings.vatMode,
      vatBreakdown: stationTotals.vatBreakdown,
      paymentMethod,
      cashReceived,
      changeGiven,
      codiceLotteria: normalizedLottery,
      documentType: 'scontrino',
      status: 'completed',
      loyaltyQrToken: ensuredLoyalty.token,
      loyaltyPoints:
        ensuredLoyalty.points > 0 ? ensuredLoyalty.points : undefined,
    };

    setIsCashOpen(false);
    setPendingDispatchStation(station);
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

    const targetStation = invoiceFlowStation;
    const stationTotals = targetStation === 1 ? totals : totals2;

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
        subtotalGross: stationTotals.subtotalGross,
        discountAmount: stationTotals.discountAmount,
        discountLabel: stationTotals.discountLabel,
        totalGross: fattura.totaleDocumento,
        vatMode: 'analitica',
        vatBreakdown: fattura.vatBreakdown || stationTotals.vatBreakdown,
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

      setStationCart(targetStation, []);
      setStationDiscount(targetStation, null);
      setStationComandeMeta(targetStation, {});
      setInvoiceFlowMethod(null);
      setMobileCartOpen(false);
      openSettingsSection('fatture');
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
    ? (weighingStation === 1 ? cart : cart2).find(
        (i) => i.lineId === editingWeightLineId
      )?.quantityOrGrams
    : undefined;

  const applyScaleMatchToCart = useCallback(
    (
      scaleMatch: ScaleBarcodeMatch,
      station: StationId = activeCatalogStationRef.current
    ): {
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
          setStationCart(station, (prev) => [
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

        setStationCart(station, (prev) => [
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

      setStationCart(station, (prev) => [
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
    },
    [setStationCart]
  );

  const handleConfirmScaleOcrLines = useCallback(
    (lines: ScaleOcrCartLineInput[]) => {
      if (!activeCashSession) {
        setIsOpeningModalRequested(true);
        return;
      }
      if (lines.length === 0) return;

      const targetStation = activeCatalogStationRef.current;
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

      setStationCart(targetStation, (prev) => [...prev, ...mapped]);
      playScanBeep(true);

      const totalAdded = roundCurrency(
        mapped.reduce(
          (acc, item) =>
            acc + calculateLineTotal(item.unit, item.unitPrice, item.quantityOrGrams),
          0
        )
      );
      setComandaToast({
        station: targetStation,
        ok: true,
        text: `Inserite ${mapped.length} ${
          mapped.length === 1 ? 'riga' : 'righe'
        } bilancia su Scontrino ${targetStation} (${formatCurrency(totalAdded)})`,
      });
    },
    [activeCashSession, setStationCart]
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

      const targetStation = activeCatalogStationRef.current;
      const targetCartRef = targetStation === 1 ? cartRef : cart2Ref;

      const scaleMatch = parseScaleReceiptBarcode(code, products);
      if (scaleMatch) {
        const feedback = applyScaleMatchToCart(scaleMatch, targetStation);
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

        const alreadyInCart = targetCartRef.current.some((item) =>
          item.lineId.startsWith(`cmd-${comanda.orderId}-`)
        );
        if (alreadyInCart) {
          return {
            handled: true,
            feedbackType: 'found',
            title: `Comanda #${comanda.orderNumber}`,
            subtitle: `Già caricata sullo Scontrino ${targetStation}`,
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

        const scannedLoyalty = ensureLoyaltyTokenForAmount(
          comanda.loyaltyQrToken,
          'comanda',
          comanda.total
        );
        if (scannedLoyalty.token) {
          setDraftOrderLoyalty((prev) => ({
            ...prev,
            [targetStation]: scannedLoyalty.token,
          }));
        }

        setStationCart(targetStation, (prev) => [...prev, ...newLines]);
        setStationComandeMeta(targetStation, (prev) => ({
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
            loyaltyQrToken: scannedLoyalty.token,
            loyaltyPoints:
              scannedLoyalty.points > 0
                ? scannedLoyalty.points
                : comanda.loyaltyPoints,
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
          title: `Comanda #${comanda.orderNumber} caricata (Op. ${targetStation})`,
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
    [activeCashSession, products, applyScaleMatchToCart, setStationCart, setStationComandeMeta]
  );


  // Shared Receipt Column JSX (supports independent Station 1 & Station 2)
  const renderReceiptPanel = (
    isDrawer: boolean = false,
    station: StationId = 1,
    compact: boolean = false
  ) => {
    const stationCart = station === 1 ? cart : cart2;
    const stationTotals = station === 1 ? totals : totals2;
    const stationComande =
      station === 1 ? activeLoadedComande : activeLoadedComande2;
    const stationProg =
      station === 1 ? nextProgressiveNumber : station2ProgressivePreview;
    const isStation2 = station === 2;
    const isComandaPrintingThis = comandaPrintingStation === station;
    const isComandaBusyAny = comandaPrintingStation !== null;
    const stationToast =
      comandaToast && (!comandaToast.station || comandaToast.station === station)
        ? comandaToast
        : null;
    const isCatalogTarget = showDualStations && activeCatalogStation === station;

    return (
      <div className="flex flex-col h-full bg-white">
        {/* Receipt Header */}
        <div
          className={`${
            compact ? 'px-2.5 xl:px-3.5 py-2.5' : 'px-3.5 lg:px-5 py-3 lg:py-3.5'
          } border-b border-stone-200 flex items-center justify-between gap-1.5 shrink-0 ${
            showDualStations
              ? isStation2
                ? 'bg-sky-50/75'
                : 'bg-orange-50/70'
              : 'bg-white'
          }`}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2
                className={`${
                  compact ? 'text-[13px] xl:text-sm' : 'text-base'
                } font-extrabold truncate ${
                  showDualStations
                    ? isStation2
                      ? 'text-sky-900'
                      : 'text-orange-950'
                    : 'text-stone-900'
                }`}
              >
                {showDualStations
                  ? `Scontrino ${station} · Op. ${station}`
                  : 'Scontrino Attivo'}
              </h2>
              {showDualStations && (
                <button
                  type="button"
                  onClick={() => setActiveCatalogStation(station)}
                  title={`Invia articoli catalogo su Scontrino ${station}`}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold transition-colors shrink-0 ${
                    isCatalogTarget
                      ? isStation2
                        ? 'bg-sky-700 text-white'
                        : 'bg-orange-700 text-white'
                      : 'bg-white/80 border border-stone-300 text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {isCatalogTarget ? 'Catalogo ✓' : 'Usa Catalogo'}
                </button>
              )}
            </div>
            <p className="text-[11px] text-stone-500 font-mono-num truncate">
              {stationCart.length === 0
                ? 'Nessun articolo'
                : `${stationCart.length} ${
                    stationCart.length === 1 ? 'riga' : 'righe'
                  } · #${String(stationProg).padStart(3, '0')}`}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setVoidModalStation(station);
                setIsVoidModalOpen(true);
              }}
              title={`Annulla uno scontrino emesso o lo Scontrino ${station}`}
              className={`${
                compact ? 'h-8 px-2 text-[11px]' : 'h-9 px-2.5 text-xs'
              } rounded-lg border border-red-200 bg-red-50/70 hover:bg-red-100 text-red-700 font-extrabold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer`}
            >
              <Ban className="w-3.5 h-3.5 shrink-0" />
              <span>{compact ? 'Annulla' : 'Annulla Scontrino'}</span>
            </button>
            {stationCart.length > 0 && (
              <button
                type="button"
                onClick={() => handleClearCart(station)}
                className={`${
                  compact ? 'h-8 px-2 text-[11px]' : 'h-9 px-2.5 text-xs'
                } rounded-lg border border-stone-200 bg-white hover:bg-red-50 hover:border-red-200 text-stone-600 hover:text-red-700 font-bold transition-colors whitespace-nowrap shrink-0`}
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

        {stationComande.length > 0 && (
          <div className="px-3 py-1.5 border-b border-amber-200 bg-amber-50/90 flex items-center gap-1.5 text-[11px] text-amber-950 shrink-0">
            <ChefHat className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span className="font-bold truncate">
              {stationComande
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
          {stationCart.length === 0 ? (
            <div className="h-full min-h-[180px] flex flex-col items-center justify-center p-5 text-center">
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-2.5 ${
                  showDualStations && isStation2
                    ? 'bg-sky-50 text-sky-600'
                    : 'bg-stone-100 text-stone-400'
                }`}
              >
                <ShoppingBag className="w-6 h-6" />
              </div>
              <p className="text-xs font-bold text-stone-800">
                {showDualStations
                  ? `Scontrino ${station} vuoto`
                  : 'Scontrino vuoto'}
              </p>
              <p className="text-[11px] text-stone-500 mt-1 max-w-[200px]">
                {showDualStations
                  ? `Usa la Tastiera ${station} oppure seleziona Op. ${station} nel catalogo.`
                  : 'Seleziona i prodotti dal catalogo per iniziare la vendita.'}
              </p>
            </div>
          ) : (
            stationCart.map((item) => {
              const lineTotal = calculateLineTotal(
                item.unit,
                item.unitPrice,
                item.quantityOrGrams
              );

              return (
                <div
                  key={item.lineId}
                  className={`${
                    compact ? 'px-2.5 xl:px-3.5 py-2.5' : 'px-3.5 lg:px-5 py-3 lg:py-3.5'
                  } hover:bg-stone-50/60 transition-colors`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-stone-900 leading-snug">
                        {item.name}
                      </p>
                      <p className="text-[11px] text-stone-500 font-mono-num mt-0.5">
                        {formatCurrency(item.unitPrice)}/{item.unit} ·{' '}
                        {isVentilated ? 'IVA VI' : `IVA ${item.vatRate}%`}
                      </p>
                    </div>
                    <span className="font-mono-num text-xs xl:text-sm font-extrabold text-stone-900 shrink-0">
                      {formatCurrency(lineTotal)}
                    </span>
                  </div>

                  {item.notes.length > 0 && (
                    <div className="mt-1.5 px-2 py-1 rounded-lg bg-amber-50 border border-amber-200/80 text-[11px] font-semibold text-amber-900">
                      Nota: {item.notes.join(' · ')}
                    </div>
                  )}

                  <div className="mt-2 flex items-center justify-between gap-1.5">
                    {item.unit === 'pz' ? (
                      <div className="inline-flex items-center rounded-xl border border-stone-200 bg-stone-50 p-0.5">
                        <button
                          type="button"
                          onClick={() => handleAdjustPieceQty(item.lineId, -1, station)}
                          aria-label={`Diminuisci ${item.name}`}
                          className={`${
                            compact ? 'w-7 h-7' : 'w-8 h-8 lg:w-9 lg:h-9'
                          } rounded-lg flex items-center justify-center text-stone-700 hover:bg-white active:scale-95 transition-all`}
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span
                          className={`${
                            compact ? 'w-6 text-xs' : 'w-7 lg:w-10 text-xs lg:text-sm'
                          } text-center font-mono-num font-extrabold text-stone-900`}
                        >
                          {item.quantityOrGrams}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAdjustPieceQty(item.lineId, 1, station)}
                          aria-label={`Aumenta ${item.name}`}
                          className={`${
                            compact ? 'w-7 h-7' : 'w-8 h-8 lg:w-9 lg:h-9'
                          } rounded-lg flex items-center justify-center text-stone-700 hover:bg-white active:scale-95 transition-all`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleEditCartLineWeight(item, station)}
                        className={`${
                          compact ? 'h-7 px-2' : 'h-8 lg:h-9 px-2.5 lg:px-3'
                        } rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-800 text-[11px] font-bold font-mono-num flex items-center gap-1 active:scale-[0.97] transition-all`}
                      >
                        <Scale
                          className={`w-3.5 h-3.5 ${
                            isStation2 ? 'text-sky-700' : 'text-orange-700'
                          }`}
                        />
                        <span>{formatWeightOrQty('kg', item.quantityOrGrams)}</span>
                      </button>
                    )}

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setNoteEditingStation(station);
                          setNoteEditingItem(item);
                        }}
                        className={`${
                          compact ? 'h-7 px-2' : 'h-8 lg:h-9 px-2 lg:px-3'
                        } rounded-xl border text-[11px] font-bold flex items-center gap-1 active:scale-[0.97] transition-all ${
                          item.notes.length > 0
                            ? 'border-amber-300 bg-amber-50 text-amber-900'
                            : 'border-stone-200 bg-white hover:bg-stone-100 text-stone-700'
                        }`}
                      >
                        <MessageSquarePlus className="w-3 h-3" />
                        <span>Nota</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveLine(item.lineId, station)}
                        aria-label={`Rimuovi ${item.name}`}
                        className={`${
                          compact ? 'w-7 h-7' : 'w-8 h-8 lg:w-9 lg:h-9'
                        } rounded-xl border border-stone-200 bg-white hover:bg-red-50 hover:border-red-200 text-stone-400 hover:text-red-700 flex items-center justify-center active:scale-[0.97] transition-all`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Bottom Checkout & VAT Summary */}
        <div
          className={`border-t border-stone-200 bg-stone-50/90 ${
            compact ? 'p-2.5 space-y-2' : 'p-3 lg:p-4 space-y-2.5 lg:space-y-3'
          } shrink-0`}
        >
          {/* Regime IVA / Scorporo */}
          {isVentilated ? (
            <div className="bg-white border border-stone-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="block text-[11px] font-bold text-stone-900 truncate">
                  IVA Ventilata (VI)
                </span>
                {!compact && (
                  <span className="block text-[11px] text-stone-500">
                    Corrispettivo lordo · Ripartizione a cura del commercialista
                  </span>
                )}
              </div>
              <span className="font-mono-num text-xs font-bold text-stone-700 shrink-0">
                VI
              </span>
            </div>
          ) : (
            <div className="bg-white border border-stone-200 rounded-xl px-3 py-2">
              <div className="flex items-center justify-between text-[10px] font-bold text-stone-500 pb-1 border-b border-stone-100">
                <span>Scorporo IVA</span>
                <span className="font-mono-num">Impon. / IVA / Lordo</span>
              </div>
              {stationTotals.vatBreakdown.length === 0 ? (
                <p className="text-[11px] text-stone-400 pt-1 font-mono-num">
                  4% · 10% · 22% — € 0,00
                </p>
              ) : (
                <div className="space-y-0.5 pt-1">
                  {stationTotals.vatBreakdown.map((row) => (
                    <div
                      key={row.rate}
                      className="flex items-center justify-between text-[11px] font-mono-num text-stone-700"
                    >
                      <span className="font-bold text-stone-900">{row.rate}%</span>
                      <span className="truncate">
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
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              disabled={stationCart.length === 0}
              onClick={() => {
                setDiscountStation(station);
                setIsDiscountOpen(true);
              }}
              className={`${
                compact ? 'h-9 text-[11px]' : 'h-10 lg:h-11 text-[11px] lg:text-xs'
              } px-1.5 rounded-xl border font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all disabled:opacity-45 disabled:pointer-events-none ${
                stationTotals.discountAmount > 0
                  ? 'border-orange-300 bg-orange-50 text-orange-800'
                  : 'border-stone-300 bg-white hover:bg-stone-100 text-stone-800'
              }`}
            >
              <Percent className="w-3 h-3 shrink-0" />
              <span className="truncate">
                {stationTotals.discountAmount > 0
                  ? `${stationTotals.discountLabel}`
                  : 'Sconto'}
              </span>
            </button>

            <button
              type="button"
              disabled={stationCart.length === 0 || isComandaBusyAny}
              onClick={() => void handleDirectComandaPrint(station)}
              className={`${
                compact ? 'h-9 text-[11px]' : 'h-10 lg:h-11 text-[11px] lg:text-xs'
              } px-1.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-45 disabled:pointer-events-none text-stone-800 font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all cursor-pointer touch-manipulation`}
            >
              {isComandaPrintingThis ? (
                <Loader2 className="w-3 h-3 animate-spin text-amber-700 shrink-0" />
              ) : (
                <ChefHat className="w-3 h-3 text-amber-700 shrink-0" />
              )}
              <span className="truncate">
                {isComandaPrintingThis ? 'Invio...' : 'Comanda'}
              </span>
            </button>

            <button
              type="button"
              disabled={stationCart.length === 0}
              onClick={() => handlePrintActiveReceipt(station)}
              className={`${
                compact ? 'h-9 text-[11px]' : 'h-10 lg:h-11 text-[11px] lg:text-xs'
              } px-1.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-45 disabled:pointer-events-none text-stone-800 font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all cursor-pointer touch-manipulation`}
            >
              <Printer className="w-3 h-3 text-stone-700 shrink-0" />
              <span className="truncate">{compact ? 'Stampa' : 'Stampa Scontrino'}</span>
            </button>
          </div>

          {stationToast && (
            <div
              role="status"
              className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold flex items-center justify-between gap-1.5 ${
                stationToast.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-1 min-w-0">
                <Check
                  className={`w-3.5 h-3.5 shrink-0 ${
                    stationToast.ok ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                />
                <span className="truncate">{stationToast.text}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setComandaModalStation(station);
                    setComandaModalPayload(null);
                    setComandaModalAutoSystemPrint(false);
                    setComandaModalInitialFeedback(null);
                    setIsComandaOpen(true);
                  }}
                  className={`px-1.5 py-0.5 rounded bg-white border text-[10px] font-bold ${
                    stationToast.ok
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
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}

          {/* Grand Total (with automatic 5-cent rounding) */}
          <div className="flex items-baseline justify-between gap-2 pt-0.5">
            <div className="min-w-0">
              <span className="text-[11px] lg:text-xs font-bold text-stone-600">
                {showDualStations ? `Totale Op. ${station}` : 'Totale da Pagare'}
              </span>
              {(stationTotals.discountAmount > 0 ||
                stationTotals.roundingAdjustment !== 0) && (
                <span className="block text-[10px] text-stone-500 font-mono-num truncate">
                  {stationTotals.discountAmount > 0 && (
                    <span className="line-through text-stone-400 mr-1">
                      {formatCurrency(stationTotals.subtotalGross)}
                    </span>
                  )}
                  {stationTotals.roundingAdjustment !== 0 && (
                    <span>
                      Arrot.: {stationTotals.roundingAdjustment > 0 ? '+' : ''}
                      {formatCurrency(stationTotals.roundingAdjustment)}
                    </span>
                  )}
                </span>
              )}
            </div>
            <span
              className={`font-mono-num ${
                compact ? 'text-xl xl:text-2xl' : 'text-2xl lg:text-3xl'
              } font-extrabold text-stone-900 tracking-tight shrink-0`}
            >
              {formatCurrency(stationTotals.totalGross)}
            </span>
          </div>

          {/* Final Cash Register (RT) Closure opens Payment Method Selector */}
          <button
            type="button"
            disabled={stationCart.length === 0 || sessionActionPending}
            onClick={() => {
              setPaymentMethodStation(station);
              setIsPaymentMethodOpen(true);
            }}
            className={`w-full ${
              compact ? 'h-11 text-xs xl:text-sm' : 'h-12 lg:h-14 text-sm sm:text-base'
            } rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-stone-300 disabled:text-stone-500 text-white font-extrabold flex items-center justify-center gap-1.5 shadow-xs active:scale-[0.98] transition-all cursor-pointer`}
          >
            {sessionActionPending ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Printer className="w-4 h-4 shrink-0" />
            )}
            <span className="truncate">
              {sessionActionPending
                ? 'Salvataggio...'
                : compact
                ? `Chiudi Scontrino ${station}`
                : 'Chiudi Scontrino (Cassa RT)'}
            </span>
          </button>
        </div>
      </div>
    );
  };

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

        {/* Zone 2: Navigation Tabs (solo Cassa e Impostazioni) */}
        <nav
          aria-label="Navigazione principale"
          className="flex items-center gap-1 sm:gap-1.5 lg:gap-2 min-w-0 overflow-x-auto"
        >
          <button
            type="button"
            onClick={() => setActiveTab('cassa')}
            className={`h-10 px-3 sm:px-4 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'cassa'
                ? 'bg-orange-700 text-white'
                : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
            }`}
          >
            Cassa
          </button>
          <button
            type="button"
            onClick={() => openSettingsSection('generali')}
            className={`h-10 px-3 sm:px-4 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
              activeTab === 'impostazioni'
                ? 'bg-orange-700 text-white'
                : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>Impostazioni</span>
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
            onClick={() => openSettingsSection('storico')}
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

      {qrSyncError?.status === 'error' && (
        <div
          role="alert"
          className="print:hidden px-4 lg:px-6 py-2.5 bg-red-600 text-white border-b border-red-700 flex items-center justify-between gap-3 text-xs font-semibold shrink-0"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="break-words">
              Errore salvataggio QR su supabasePunti (qr_tokens):{' '}
              {qrSyncError.error}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                void syncQrTokenToSupabasePunti({
                  token: qrSyncError.token,
                  points: qrSyncError.points ?? 1,
                  totalEur: qrSyncError.totalEur ?? LOYALTY_THRESHOLD_EUR,
                  sourceType: qrSyncError.sourceType ?? 'scontrino',
                  docNumber: qrSyncError.docNumber,
                })
              }
              className="px-2.5 py-1 rounded-lg bg-white text-red-700 hover:bg-red-50 font-bold cursor-pointer"
            >
              Riprova
            </button>
            <button
              type="button"
              onClick={() => clearLatestQrTokenSyncError()}
              aria-label="Chiudi avviso QR"
              className="p-1 rounded-lg hover:bg-red-700 text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      {activeTab === 'cassa' && (
        <main
          className={`flex-1 flex overflow-hidden relative ${
            showDualStations ? 'md:overflow-x-auto lg:overflow-x-hidden' : ''
          }`}
        >
          {/* LEFT STATION (Op. 1): Tastiera 1 + Scontrino 1 */}
          {showDualStations ? (
            <>
              <aside
                aria-label="Tastiera Operatore 1"
                className="hidden md:flex md:w-[174px] lg:w-[200px] xl:w-[238px] 2xl:w-[268px] shrink-0 border-r border-stone-200 bg-white flex-col overflow-hidden"
              >
                <InlinePriceKeypad
                  compact
                  accentColor="orange"
                  operatorLabel="Tastiera 1 · Op. 1"
                  activeCategory={selectedCategory}
                  vatMode={storeSettings.vatMode}
                  pendingMultiplier={pendingMultiplier}
                  onMultiplierChange={setPendingMultiplier}
                  onOpenMultiplyProduct={(mult) =>
                    setMultiplyModalTarget({ station: 1, multiplier: mult })
                  }
                  onAddCustomItem={(payload) => handleAddCustomPriceItem(payload, 1)}
                />
              </aside>
              <aside
                aria-label="Scontrino attivo 1"
                className="hidden md:flex md:w-[188px] lg:w-[210px] xl:w-[254px] 2xl:w-[292px] shrink-0 border-r-2 border-stone-300 bg-white flex-col overflow-hidden"
              >
                {renderReceiptPanel(false, 1, true)}
              </aside>
            </>
          ) : (
            <>
              <aside
                aria-label="Tastiera prezzo libero"
                className="hidden md:flex md:w-[318px] lg:w-[338px] xl:w-[358px] shrink-0 border-r border-stone-200 bg-white flex-col overflow-hidden"
              >
                <InlinePriceKeypad
                  accentColor="orange"
                  activeCategory={selectedCategory}
                  vatMode={storeSettings.vatMode}
                  pendingMultiplier={pendingMultiplier}
                  onMultiplierChange={setPendingMultiplier}
                  onOpenMultiplyProduct={(mult) =>
                    setMultiplyModalTarget({ station: 1, multiplier: mult })
                  }
                  onAddCustomItem={(payload) => handleAddCustomPriceItem(payload, 1)}
                />
              </aside>
              <aside
                aria-label="Scontrino attivo"
                className="hidden md:flex md:w-[250px] lg:w-[310px] xl:w-[355px] shrink-0 border-r border-stone-200 bg-white flex-col overflow-hidden"
              >
                {renderReceiptPanel(false, 1, false)}
              </aside>
            </>
          )}

          {/* CENTER COLUMN: Cartelle Reparti & Sottoprodotti */}
          <section
            aria-label="Cartelle e Prodotti"
            className={`flex-1 flex flex-col min-w-0 overflow-hidden ${
              showDualStations
                ? 'md:min-w-[168px] lg:min-w-[185px] xl:min-w-[215px]'
                : 'md:min-w-[200px] lg:min-w-[260px]'
            }`}
          >
            {/* Category Folder Tabs, Dual-Operator Switcher & Search */}
            <div className="px-2.5 xl:px-3.5 pt-2.5 pb-2 bg-[#F6F5F1] border-b border-stone-200/80 space-y-2 shrink-0">
              {/* Dual-Operator Mode & Target Station Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="Modalità postazioni"
                  className="inline-flex items-center p-0.5 rounded-xl bg-stone-200/80 border border-stone-300/60"
                >
                  <button
                    type="button"
                    aria-pressed={!showDualStations}
                    disabled={cart2.length > 0}
                    title={
                      cart2.length > 0
                        ? 'Chiudi o svuota lo Scontrino 2 per tornare a 1 postazione'
                        : 'Passa a 1 postazione'
                    }
                    onClick={() => {
                      if (cart2.length > 0) return;
                      setIsDualOperatorMode(false);
                      setActiveCatalogStation(1);
                    }}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                      !showDualStations
                        ? 'bg-white text-stone-900 shadow-2xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    1 Op.
                  </button>
                  <button
                    type="button"
                    aria-pressed={showDualStations}
                    onClick={() => setIsDualOperatorMode(true)}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-all ${
                      showDualStations
                        ? 'bg-stone-900 text-white shadow-2xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>2 Op.</span>
                  </button>
                </div>

                {showDualStations && (
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[11px] font-bold text-stone-500 hidden sm:inline">
                      Catalogo →
                    </span>
                    <div
                      role="group"
                      aria-label="Scontrino di destinazione catalogo"
                      className="inline-flex items-center p-0.5 rounded-xl bg-white border border-stone-200 shadow-2xs"
                    >
                      <button
                        type="button"
                        aria-pressed={activeCatalogStation === 1}
                        onClick={() => setActiveCatalogStation(1)}
                        className={`h-7 px-2 rounded-lg text-[11px] font-extrabold font-mono-num transition-all whitespace-nowrap ${
                          activeCatalogStation === 1
                            ? 'bg-orange-700 text-white'
                            : 'text-stone-600 hover:bg-stone-100'
                        }`}
                      >
                        Op. 1{cart.length > 0 ? ` (${cart.length})` : ''}
                      </button>
                      <button
                        type="button"
                        aria-pressed={activeCatalogStation === 2}
                        onClick={() => setActiveCatalogStation(2)}
                        className={`h-7 px-2 rounded-lg text-[11px] font-extrabold font-mono-num transition-all whitespace-nowrap ${
                          activeCatalogStation === 2
                            ? 'bg-sky-700 text-white'
                            : 'text-stone-600 hover:bg-stone-100'
                        }`}
                      >
                        Op. 2{cart2.length > 0 ? ` (${cart2.length})` : ''}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center flex-1 rounded-xl border-2 border-orange-600 bg-white shadow-xs overflow-hidden focus-within:ring-2 focus-within:ring-orange-500/35">
                  <Search className="w-4 h-4 xl:w-5 xl:h-5 text-orange-700 ml-2.5 shrink-0 pointer-events-none" />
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
                        const targetStation = activeCatalogStationRef.current;
                        const fb = applyScaleMatchToCart(scaleMatch, targetStation);
                        setComandaToast({
                          station: targetStation,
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
                    className="flex-1 min-w-0 h-10 px-2 bg-transparent text-xs xl:text-sm font-bold text-stone-900 placeholder:text-stone-500 placeholder:font-bold focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        searchInputRef.current?.focus();
                      }}
                      aria-label="Pulisci ricerca"
                      className="w-7 h-7 mr-1 rounded-lg flex items-center justify-center text-stone-500 hover:bg-stone-100 hover:text-stone-900 shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => searchInputRef.current?.focus()}
                    className="h-10 px-3 bg-orange-700 hover:bg-orange-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Cerca</span>
                  </button>
                </div>

                {/* Mobile-only modal trigger (on md+ the keypad is permanently docked in view) */}
                <button
                  type="button"
                  onClick={() => setIsCustomPriceOpen(true)}
                  className="md:hidden h-10 px-3 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 active:scale-[0.98] transition-all"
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

                  <div
                    className={`grid gap-2.5 ${
                      showDualStations
                        ? 'grid-cols-2 2xl:grid-cols-3'
                        : 'grid-cols-2 lg:grid-cols-3'
                    }`}
                  >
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
                    <div
                      className={`grid gap-2.5 ${
                        showDualStations
                          ? 'grid-cols-2 2xl:grid-cols-3'
                          : 'grid-cols-2 lg:grid-cols-3'
                      }`}
                    >
                      {visibleProducts.map((product) => {
                        const isKg = product.unit === 'kg';
                        const activeCatalogCart =
                          activeCatalogStation === 1 ? cart : cart2;
                        const activeCatalogMultiplier =
                          activeCatalogStation === 1
                            ? pendingMultiplier
                            : pendingMultiplier2;
                        const inCartCount = activeCatalogCart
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
                              activeCatalogMultiplier !== null
                                ? 'bg-amber-50/70 border-amber-300 hover:border-orange-500'
                                : inCartCount > 0
                                ? activeCatalogStation === 2 && showDualStations
                                  ? 'bg-sky-50/70 border-sky-300 hover:border-sky-400'
                                  : 'bg-orange-50/60 border-orange-300 hover:border-orange-400'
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
                                  activeCatalogMultiplier !== null || isKg
                                    ? activeCatalogStation === 2 && showDualStations
                                      ? 'text-sky-700'
                                      : 'text-orange-700'
                                    : 'text-stone-600'
                                }`}
                              >
                                {activeCatalogMultiplier !== null
                                  ? `${activeCatalogMultiplier.toLocaleString('it-IT')} ×`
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

          {/* RIGHT STATION (Op. 2): Tastiera 2 + Scontrino 2 */}
          {showDualStations && (
            <>
              <aside
                aria-label="Tastiera Operatore 2"
                className="hidden md:flex md:w-[174px] lg:w-[200px] xl:w-[238px] 2xl:w-[268px] shrink-0 border-l-2 border-stone-300 bg-white flex-col overflow-hidden"
              >
                <InlinePriceKeypad
                  compact
                  accentColor="blue"
                  operatorLabel="Tastiera 2 · Op. 2"
                  activeCategory={selectedCategory}
                  vatMode={storeSettings.vatMode}
                  pendingMultiplier={pendingMultiplier2}
                  onMultiplierChange={setPendingMultiplier2}
                  onOpenMultiplyProduct={(mult) =>
                    setMultiplyModalTarget({ station: 2, multiplier: mult })
                  }
                  onAddCustomItem={(payload) => handleAddCustomPriceItem(payload, 2)}
                />
              </aside>
              <aside
                aria-label="Scontrino attivo 2"
                className="hidden md:flex md:w-[188px] lg:w-[210px] xl:w-[254px] 2xl:w-[292px] shrink-0 border-l border-stone-200 bg-white flex-col overflow-hidden"
              >
                {renderReceiptPanel(false, 2, true)}
              </aside>
            </>
          )}

          {/* Mobile Sticky Bottom Bar (< md) */}
          <div className="md:hidden fixed bottom-0 left-0 right-0 z-30 p-2.5 bg-white/95 backdrop-blur-md border-t border-stone-200 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="block text-[11px] text-stone-500 font-semibold truncate">
                {showDualStations ? `Scontrino ${activeCatalogStation}` : 'Scontrino'} (
                {(activeCatalogStation === 1 ? cart : cart2).length}{' '}
                {(activeCatalogStation === 1 ? cart : cart2).length === 1
                  ? 'riga'
                  : 'righe'}
                )
              </span>
              <span className="font-mono-num text-lg font-extrabold text-stone-900">
                {formatCurrency(
                  (activeCatalogStation === 1 ? totals : totals2).totalGross
                )}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {showDualStations && (
                <div className="inline-flex items-center p-0.5 rounded-xl bg-stone-100 border border-stone-200">
                  <button
                    type="button"
                    onClick={() => setActiveCatalogStation(1)}
                    className={`h-9 px-2.5 rounded-lg text-xs font-extrabold ${
                      activeCatalogStation === 1
                        ? 'bg-orange-700 text-white'
                        : 'text-stone-600'
                    }`}
                  >
                    1
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveCatalogStation(2)}
                    className={`h-9 px-2.5 rounded-lg text-xs font-extrabold ${
                      activeCatalogStation === 2
                        ? 'bg-sky-700 text-white'
                        : 'text-stone-600'
                    }`}
                  >
                    2
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setMobileCartOpen(true)}
                className={`h-11 px-4 rounded-xl text-white text-xs font-bold flex items-center gap-1.5 active:scale-[0.98] transition-all ${
                  showDualStations && activeCatalogStation === 2
                    ? 'bg-sky-700 hover:bg-sky-800'
                    : 'bg-orange-700 hover:bg-orange-800'
                }`}
              >
                <ShoppingBag className="w-4 h-4" />
                <span>
                  {showDualStations
                    ? `Scontrino ${activeCatalogStation}`
                    : 'Apri Scontrino'}
                </span>
              </button>
            </div>
          </div>

          {/* Mobile Slide-Over Receipt Drawer (< md) */}
          {mobileCartOpen && (
            <div className="md:hidden fixed inset-0 z-50 flex justify-end bg-stone-950/50 backdrop-blur-xs">
              <div className="w-full max-w-md h-full bg-white shadow-2xl flex flex-col overflow-hidden">
                {renderReceiptPanel(
                  true,
                  showDualStations ? activeCatalogStation : 1,
                  false
                )}
              </div>
            </div>
          )}
        </main>
      )}

      {activeTab === 'impostazioni' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div
            role="tablist"
            aria-label="Sezioni Impostazioni"
            className="bg-white border-b border-stone-200 px-3 sm:px-6 py-2.5 flex items-center gap-1.5 sm:gap-2 overflow-x-auto shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={settingsSubTab === 'generali'}
              onClick={() => setSettingsSubTab('generali')}
              className={`h-9 px-3.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                settingsSubTab === 'generali'
                  ? 'bg-orange-700 text-white'
                  : 'bg-stone-100 text-stone-700 hover:bg-stone-200 hover:text-stone-900'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span>Impostazioni e Listino</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={settingsSubTab === 'storico'}
              onClick={() => setSettingsSubTab('storico')}
              className={`h-9 px-3.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                settingsSubTab === 'storico'
                  ? 'bg-orange-700 text-white'
                  : 'bg-stone-100 text-stone-700 hover:bg-stone-200 hover:text-stone-900'
              }`}
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>Storico e Chiusura</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={settingsSubTab === 'fatture'}
              onClick={() => setSettingsSubTab('fatture')}
              className={`h-9 px-3.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                settingsSubTab === 'fatture'
                  ? 'bg-orange-700 text-white'
                  : 'bg-stone-100 text-stone-700 hover:bg-stone-200 hover:text-stone-900'
              }`}
            >
              <FileText className="w-4 h-4 shrink-0" />
              <span>Fatture ({issuedFatture.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={settingsSubTab === 'clienti'}
              onClick={() => setSettingsSubTab('clienti')}
              className={`h-9 px-3.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                settingsSubTab === 'clienti'
                  ? 'bg-orange-700 text-white'
                  : 'bg-stone-100 text-stone-700 hover:bg-stone-200 hover:text-stone-900'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>Clienti ({rubricaClienti.length})</span>
            </button>
          </div>

          {settingsSubTab === 'generali' && (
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
                    vatMode:
                      data.storeSettings.vatMode || DEFAULT_STORE_SETTINGS.vatMode,
                    ventilationPurchases: {
                      ...DEFAULT_STORE_SETTINGS.ventilationPurchases,
                      ...(data.storeSettings.ventilationPurchases || {}),
                    },
                  });
                }
              }}
            />
          )}

          {settingsSubTab === 'storico' && (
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
              onOpenFatture={() => setSettingsSubTab('fatture')}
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

          {settingsSubTab === 'fatture' && (
            <FatturaArchivioView
              fatture={issuedFatture}
              storeSettings={storeSettings}
              onUpdateFatture={handleUpdateIssuedFatture}
              onPrintNonFiscalCourtesy={
                epsonSettings.activeDriver === 'custom-q3x-rt'
                  ? handlePrintNonFiscalInvoiceCourtesy
                  : undefined
              }
              onOpenArubaSettings={() => setSettingsSubTab('generali')}
            />
          )}

          {settingsSubTab === 'clienti' && (
            <RubricaClientiView
              clienti={rubricaClienti}
              onChangeClienti={setRubricaClienti}
            />
          )}
        </div>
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
        subtotalGross={
          discountStation === 1 ? totals.subtotalGross : totals2.subtotalGross
        }
        currentDiscount={discountStation === 1 ? discount : discount2}
        onApply={(newDiscount) => {
          setStationDiscount(discountStation, newDiscount);
          setIsDiscountOpen(false);
        }}
        onClose={() => setIsDiscountOpen(false)}
      />

      <PaymentMethodModal
        isOpen={isPaymentMethodOpen}
        totalGross={
          paymentMethodStation === 1 ? totals.totalGross : totals2.totalGross
        }
        isBusy={sessionActionPending}
        onSelectDirectMethod={(method, cashReceived, changeGiven, codiceLotteria) => {
          setIsPaymentMethodOpen(false);
          finalizeReceipt(
            method,
            cashReceived,
            changeGiven,
            codiceLotteria,
            paymentMethodStation
          );
        }}
        onSelectCashWithChange={() => {
          setIsPaymentMethodOpen(false);
          setCashOpenStation(paymentMethodStation);
          setIsCashOpen(true);
        }}
        onProceedToInvoice={(method) => {
          setIsPaymentMethodOpen(false);
          setInvoiceFlowStation(paymentMethodStation);
          setInvoiceFlowMethod(method);
        }}
        onClose={() => setIsPaymentMethodOpen(false)}
      />

      <FatturaModal
        isOpen={invoiceFlowMethod !== null}
        items={invoiceFlowStation === 1 ? cart : cart2}
        discountAmount={
          invoiceFlowStation === 1 ? totals.discountAmount : totals2.discountAmount
        }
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
        totalGross={cashOpenStation === 1 ? totals.totalGross : totals2.totalGross}
        onConfirm={(cashReceived, changeGiven) =>
          finalizeReceipt('Contanti', cashReceived, changeGiven, undefined, cashOpenStation)
        }
        onClose={() => setIsCashOpen(false)}
      />

      <ComandaModal
        isOpen={isComandaOpen}
        items={
          comandaModalPayload?.items ?? (comandaModalStation === 1 ? cart : cart2)
        }
        nextProgressiveNumber={
          comandaModalPayload?.progressiveNumber ??
          (comandaModalStation === 1
            ? nextProgressiveNumber
            : station2ProgressivePreview)
        }
        storeSettings={comandaModalPayload?.storeSettings ?? storeSettings}
        comandaPrinter={activeConnections.comandaPrinter}
        orderNumber={
          comandaModalPayload?.orderNumber ??
          (comandaModalStation === 1
            ? resolvedComandaOrderNumber
            : resolvedComandaOrderNumber2)
        }
        deliveryMode={
          comandaModalPayload?.deliveryMode ??
          (comandaModalStation === 1
            ? primaryComandaMeta?.deliveryMode
            : primaryComandaMeta2?.deliveryMode)
        }
        tableNumber={
          comandaModalPayload?.tableNumber ??
          (comandaModalStation === 1
            ? primaryComandaMeta?.tableNumber
            : primaryComandaMeta2?.tableNumber)
        }
        pickupDate={
          comandaModalPayload?.pickupDate ??
          (comandaModalStation === 1
            ? primaryComandaMeta?.pickupDate
            : primaryComandaMeta2?.pickupDate)
        }
        pickupTime={
          comandaModalPayload?.pickupTime ??
          (comandaModalStation === 1
            ? primaryComandaMeta?.pickupTime
            : primaryComandaMeta2?.pickupTime)
        }
        customerName={
          comandaModalPayload?.customerName ??
          (comandaModalStation === 1
            ? primaryComandaMeta?.customerName
            : primaryComandaMeta2?.customerName)
        }
        totalAmount={
          comandaModalPayload?.totalAmount ??
          (comandaModalStation === 1 ? resolvedComandaTotal : resolvedComandaTotal2)
        }
        subtotalAmount={
          comandaModalPayload?.subtotalAmount ??
          (comandaModalStation === 1 ? totals.subtotalGross : totals2.subtotalGross)
        }
        loyaltyQrToken={
          comandaModalPayload?.loyaltyQrToken ??
          (comandaModalStation === 1
            ? (loadedComandaToken1 ?? draftOrderLoyalty[1])
            : (loadedComandaToken2 ?? draftOrderLoyalty[2]))
        }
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
        onOpenMultiplyProduct={(mult) =>
          setMultiplyModalTarget({
            station: showDualStations ? activeCatalogStation : 1,
            multiplier: mult,
          })
        }
        onConfirm={(payload) =>
          handleAddCustomPriceItem(
            payload,
            showDualStations ? activeCatalogStation : 1
          )
        }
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
        isOpen={multiplyModalTarget !== null}
        multiplier={multiplyModalTarget?.multiplier ?? 1}
        products={products}
        onSelectProduct={(prod, mult) => {
          if (multiplyModalTarget) {
            handleMultiplyStoredProduct(prod, mult, multiplyModalTarget.station);
            setActiveCatalogStation(multiplyModalTarget.station);
          }
        }}
        onClose={() => setMultiplyModalTarget(null)}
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
          openSettingsSection('generali');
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
                openSettingsSection('storico');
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
          openSettingsSection('storico');
        }}
        onDismissForNow={() => {
          dismissOverduePromptForThisLoad();
          setOverdueDismissedTick((n) => n + 1);
        }}
      />

      <VoidReceiptModal
        isOpen={isVoidModalOpen}
        todayReceipts={todayReceipts}
        hasActiveCartItems={(voidModalStation === 1 ? cart : cart2).length > 0}
        activeCartTotal={(voidModalStation === 1 ? totals : totals2).totalGross}
        activeCartCount={(voidModalStation === 1 ? cart : cart2).length}
        onVoidActiveCart={() => handleClearCart(voidModalStation)}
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

      {!activeReceiptModal &&
        !isComandaOpen &&
        (printPreviewStation === 1 ? cart : cart2).length > 0 && (() => {
          const printCart = printPreviewStation === 1 ? cart : cart2;
          const printTotals = printPreviewStation === 1 ? totals : totals2;
          const printProg =
            printPreviewStation === 1
              ? nextProgressiveNumber
              : station2ProgressivePreview;
          const printComande =
            printPreviewStation === 1 ? activeLoadedComande : activeLoadedComande2;
          const printOrderNum =
            printPreviewStation === 1
              ? resolvedComandaOrderNumber
              : resolvedComandaOrderNumber2;
          const printOrderTotal =
            printPreviewStation === 1 ? resolvedComandaTotal : resolvedComandaTotal2;
          const printLoyaltyToken =
            printPreviewStation === 1
              ? (loadedComandaToken1 ?? draftOrderLoyalty[1])
              : (loadedComandaToken2 ?? draftOrderLoyalty[2]);

          return (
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
                    SCONTRINO #{String(printProg).padStart(3, '0')}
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
                  {printComande.length > 0 && (
                    <div className="text-[11px] font-bold mt-1 space-y-0.5">
                      <p>
                        {printComande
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
                          orderNumber={printOrderNum}
                          total={printOrderTotal}
                          subtotal={printTotals.subtotalGross}
                          compact
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 border-b border-dashed border-black pb-2 mb-2">
                  {printCart.map((item) => {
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
                  {(printTotals.discountAmount > 0 ||
                    Math.abs(printTotals.roundingAdjustment) >= 0.005) && (
                    <div className="flex justify-between">
                      <span>Subtotale</span>
                      <span>{formatCurrency(printTotals.subtotalGross)}</span>
                    </div>
                  )}
                  {printTotals.discountAmount > 0 && (
                    <div className="flex justify-between font-semibold">
                      <span>{printTotals.discountLabel || 'Sconto'}</span>
                      <span>-{formatCurrency(printTotals.discountAmount)}</span>
                    </div>
                  )}
                  {Math.abs(printTotals.roundingAdjustment) >= 0.005 && (
                    <div className="flex justify-between text-[11px]">
                      <span>Arrotondamento 5 cent</span>
                      <span>
                        {printTotals.roundingAdjustment > 0 ? '+' : ''}
                        {formatCurrency(printTotals.roundingAdjustment)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-base font-extrabold pt-1">
                    <span>TOTALE</span>
                    <span>{formatCurrency(printTotals.totalGross)}</span>
                  </div>
                </div>

                {isVentilated ? (
                  <p className="text-[10px] mb-2">
                    Aliquota: VI (Ventilazione IVA) — {formatCurrency(printTotals.totalGross)}
                  </p>
                ) : (
                  <div className="mb-2 text-[10px]">
                    {printTotals.vatBreakdown.map((row) => (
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

                <LoyaltyQrBlock
                  token={printLoyaltyToken}
                  totalAmount={printTotals.totalGross}
                  thermalPrint
                  disableSync
                />

                <p className="text-center font-sans text-[11px] border-t border-dashed border-black pt-2 mt-2">
                  {storeSettings.receiptFooter}
                </p>
              </div>
            </div>
          );
        })()}
    </div>
  );
}
