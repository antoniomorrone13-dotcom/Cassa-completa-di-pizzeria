import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertCircle,
  ArrowLeft,
  ClipboardList,
  Download,
  Eye,
  EyeOff,
  Flame,
  Info,
  Lock,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Plus,
  Printer,
  QrCode,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Unlock,
  UserCheck,
  Utensils,
  X,
} from 'lucide-react';
import type {
  CartItem,
  DeliveryMode,
  DoughOption,
  ExtraTopping,
  MenuCategory,
  MenuItem,
  OrderReceipt,
  OrderStation,
  OrderStatus,
} from '../types/pizzeria';
import {
  APP_TITLE,
  BRAND_ADDRESS,
  BRAND_NAME,
  BRAND_PHONE,
  CATEGORIES,
  EXTRA_TOPPINGS,
  EXTRAS_STORAGE_KEY,
  HERO_IMAGE_URL,
  HERO_STORAGE_KEY,
  INITIAL_MENU_ITEMS,
  LATEST_RECEIPT_ID_STORAGE_KEY,
  LEGACY_ORDERS_STORAGE_KEY,
  MENU_STORAGE_KEY,
  ORDER_AUTO_DELETE_EFFECTIVE_AT_MS,
  ORDERS_STORAGE_KEY,
  PANZEROTTO_EXTRAS,
  PANZEROTTO_EXTRAS_STORAGE_KEY,
  PREVIOUS_MENU_STORAGE_KEY,
  QR_ORDER_PASSWORD,
  applyAutoCompletionToOrders,
  formatEuro,
  formatMenuItemPrice,
  getActiveOrderStations,
  getOrderAutoCompletionTimestamp,
  getOrderAutoDeletionTimestamp,
  getOrderStatusForStation,
  isOrderExpiredForDeletion,
  mergeExtraToppingsWithDefaults,
  normalizePanzerottiPatatineMenuCopy,
  partitionExpiredOrders,
} from '../data/menuData';
import { AllergenInlineList, AllergenLegendBar } from './AllergenBadge';
import { MenuArtwork } from './MenuArtwork';
import { PizzaModal } from './PizzaModal';
import { CartPanel, type CheckoutCustomerDetails } from './CartPanel';
import { ManagerPanel } from './ManagerPanel';
import { OrderBarcode } from './OrderBarcode';
import { LoyaltyQrBlock } from './LoyaltyQrBlock';
import {
  LOYALTY_THRESHOLD_EUR,
  QrTokenSyncState,
  calculateLoyaltyPoints,
  clearLatestQrTokenSyncError,
  ensureLoyaltyTokenForAmount,
  generateLoyaltyToken,
  getLatestQrTokenSyncError,
  subscribeQrTokenSyncStatus,
  syncQrTokenToSupabasePunti,
} from '../services/loyaltyQrService';
import {
  KitchenSubRegistries,
  type SubRegistryView,
} from './KitchenSubRegistries';
import { ChefAssistantDrawer } from './ChefAssistantDrawer';
import { QrShareModal } from './QrShareModal';
import { PizzeriaStandaloneApp } from './PizzeriaStandaloneApp';
import { OrderEditorModal } from './OrderEditorModal';
import {
  type MenuConfigRecord,
  deleteOrderInSupabase,
  deleteOrdersInSupabase,
  fetchOrdersFromSupabase,
  sortOrdersNewestFirst,
  subscribeOrdersRealtime,
  upsertMenuConfigInSupabase,
  upsertOrderInSupabase,
  upsertOrdersBatchInSupabase,
} from '../utils/ordersSupabase';
import {
  clearAllOrderDraftStorage,
  loadStoredCartItems,
  loadStoredKitchenNotes,
  saveStoredCartItems,
  saveStoredKitchenNotes,
} from '../utils/orderDraftStorage';
import {
  buildComandaPayloadFromOrderReceipt,
  printOrderReceiptViaRawBt,
  renderComandaThermalPng,
  verifyRawBtSwitch,
} from '../services/hardwareBridge';

type CategoryFilter = 'Tutti' | MenuCategory;

function loadStoredMenu(): MenuItem[] {
  try {
    const raw = window.localStorage.getItem(MENU_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        return normalizePanzerottiPatatineMenuCopy(parsed as MenuItem[]);
      }
    }
    const prevRaw = window.localStorage.getItem(PREVIOUS_MENU_STORAGE_KEY);
    if (prevRaw) {
      const prevParsed = JSON.parse(prevRaw) as unknown;
      if (Array.isArray(prevParsed) && prevParsed.length > 0) {
        const initialById = new Map(INITIAL_MENU_ITEMS.map((m) => [m.id, m]));
        const migrated = (prevParsed as MenuItem[]).map((item) => {
          const fresh = initialById.get(item.id);
          if (!fresh) return item;
          const isSpecialUpdated =
            item.priceUnit === 'kg' ||
            item.category === 'Teglie Focaccia' ||
            item.id.startsWith('fritto-panzerotto-') ||
            item.id === 'fritto-patatine';
          if (isSpecialUpdated) {
            return {
              ...item,
              description: fresh.description,
              highlight: fresh.highlight,
              requiresNextDayBooking: fresh.requiresNextDayBooking,
              eveningWindowOnly: fresh.eveningWindowOnly,
              image: item.image || fresh.image,
            };
          }
          return {
            ...item,
            image: item.image || fresh.image,
          };
        });
        const existingIds = new Set(migrated.map((m) => m.id));
        const newItems = INITIAL_MENU_ITEMS.filter((m) => !existingIds.has(m.id));
        return normalizePanzerottiPatatineMenuCopy([...newItems, ...migrated]);
      }
    }
    return INITIAL_MENU_ITEMS;
  } catch {
    return INITIAL_MENU_ITEMS;
  }
}

function loadStoredHeroImage(): string {
  try {
    const raw = window.localStorage.getItem(HERO_STORAGE_KEY);
    return raw && raw.trim().length > 0 ? raw : HERO_IMAGE_URL;
  } catch {
    return HERO_IMAGE_URL;
  }
}

function loadStoredExtraToppings(): ExtraTopping[] {
  try {
    const raw = window.localStorage.getItem(EXTRAS_STORAGE_KEY);
    if (!raw) return EXTRA_TOPPINGS;
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed) && parsed.length > 0) {
      return mergeExtraToppingsWithDefaults(
        parsed as ExtraTopping[],
        EXTRA_TOPPINGS
      );
    }
    return EXTRA_TOPPINGS;
  } catch {
    return EXTRA_TOPPINGS;
  }
}

function loadStoredPanzerottoExtras(): ExtraTopping[] {
  try {
    const raw = window.localStorage.getItem(PANZEROTTO_EXTRAS_STORAGE_KEY);
    if (!raw) return PANZEROTTO_EXTRAS;
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed) && parsed.length > 0) {
      return mergeExtraToppingsWithDefaults(
        parsed as ExtraTopping[],
        PANZEROTTO_EXTRAS
      );
    }
    return PANZEROTTO_EXTRAS;
  } catch {
    return PANZEROTTO_EXTRAS;
  }
}

function loadStoredLatestReceiptId(): string | null {
  try {
    const raw = window.localStorage.getItem(LATEST_RECEIPT_ID_STORAGE_KEY);
    return raw && raw.trim().length > 0 ? raw : null;
  } catch {
    return null;
  }
}

const ORDERS_BROADCAST_CHANNEL = 'morrone_orders_sync_v1';

type OrdersBroadcastMessage =
  | { type: 'upsert'; order: OrderReceipt }
  | { type: 'upsert_batch'; orders: OrderReceipt[] }
  | { type: 'delete'; orderId: string }
  | { type: 'delete_batch'; orderIds: string[] }
  | { type: 'menu_config'; config: MenuConfigRecord };

function postOrdersBroadcast(message: OrdersBroadcastMessage): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const channel = new BroadcastChannel(ORDERS_BROADCAST_CHANNEL);
    channel.postMessage(message);
    channel.close();
  } catch {
    // Ignore BroadcastChannel errors
  }
}

function generateOrderUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function buildUpdatedStationOrder(
  order: OrderReceipt,
  station: OrderStation,
  status: OrderStatus
): OrderReceipt {
  const activeStations = getActiveOrderStations(order);
  const nextStationStatuses: Partial<Record<OrderStation, OrderStatus>> = {
    ...(order.stationStatuses ?? {}),
  };

  for (const st of activeStations) {
    if (nextStationStatuses[st] === undefined) {
      nextStationStatuses[st] = order.status;
    }
  }
  nextStationStatuses[station] = status;

  const statuses = activeStations.map(
    (st) => nextStationStatuses[st] ?? order.status
  );
  let derivedStatus: OrderStatus = status;
  if (statuses.length > 0) {
    if (statuses.every((s) => s === 'completata')) {
      derivedStatus = 'completata';
    } else if (statuses.every((s) => s === 'annullata')) {
      derivedStatus = 'annullata';
    } else if (
      statuses.some((s) => s === 'in_preparazione') ||
      (statuses.some((s) => s === 'completata') &&
        statuses.some((s) => s === 'nuova' || s === 'in_preparazione'))
    ) {
      derivedStatus = 'in_preparazione';
    } else {
      derivedStatus = statuses[0];
    }
  }
  return {
    ...order,
    status: derivedStatus,
    stationStatuses: nextStationStatuses,
  };
}

function detectStandalonePizzeriaApp(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const appParam = (params.get('app') ?? params.get('view') ?? '')
    .trim()
    .toLowerCase();
  if (appParam === 'pizzeria' || appParam === 'registro-pizzeria') {
    return true;
  }
  const cleanPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  if (cleanPath === '/registro-pizzeria' || cleanPath === '/pizzeria') {
    return true;
  }
  const cleanHash = window.location.hash.replace(/^#/, '').toLowerCase();
  return cleanHash === 'registro-pizzeria' || cleanHash === 'pizzeria';
}

export interface ListinoPizzeriaAppProps {
  isQrOrderMode?: boolean;
  onSwitchToCassa?: () => void;
  onComandaClosedToCassa?: (
    order: OrderReceipt,
    options?: { autoPrint?: boolean; targetStation?: 1 | 2 }
  ) => void;
}

export function ListinoPizzeriaApp({
  isQrOrderMode = false,
  onSwitchToCassa,
  onComandaClosedToCassa,
}: ListinoPizzeriaAppProps = {}) {
  const [isStandalonePizzeriaApp, setIsStandalonePizzeriaApp] = useState<boolean>(
    detectStandalonePizzeriaApp
  );
  const [menuItems, setMenuItems] = useState<MenuItem[]>(loadStoredMenu);
  const [extraToppings, setExtraToppings] = useState<ExtraTopping[]>(
    loadStoredExtraToppings
  );
  const [panzerottoExtras, setPanzerottoExtras] = useState<ExtraTopping[]>(
    loadStoredPanzerottoExtras
  );
  const [heroImage, setHeroImage] = useState<string>(loadStoredHeroImage);
  const [orders, setOrders] = useState<OrderReceipt[]>([]);
  const [ordersSyncError, setOrdersSyncError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>('Tutti');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllergenLegend, setShowAllergenLegend] = useState(false);

  const ordersRef = useRef<OrderReceipt[]>(orders);
  ordersRef.current = orders;
  const menuItemsRef = useRef<MenuItem[]>(menuItems);
  menuItemsRef.current = menuItems;
  const extraToppingsRef = useRef<ExtraTopping[]>(extraToppings);
  extraToppingsRef.current = extraToppings;
  const panzerottoExtrasRef = useRef<ExtraTopping[]>(panzerottoExtras);
  panzerottoExtrasRef.current = panzerottoExtras;
  const heroImageRef = useRef<string>(heroImage);
  heroImageRef.current = heroImage;
  const lastLocalMutationAtRef = useRef<number>(0);
  const lastMenuMutationAtRef = useRef<number>(0);
  const hasSeededInitialMenuConfigRef = useRef<boolean>(false);
  const autoCompletedSyncedRef = useRef<Set<string>>(new Set());
  const autoDeletedSyncedRef = useRef<Set<string>>(new Set());

  const [activeModalItem, setActiveModalItem] = useState<MenuItem | null>(null);
  const [orderEditorState, setOrderEditorState] = useState<{
    isOpen: boolean;
    order: OrderReceipt | null;
  }>({ isOpen: false, order: null });
  const [cartItems, setCartItems] = useState<CartItem[]>(loadStoredCartItems);
  const [kitchenNotes, setKitchenNotes] = useState<string>(loadStoredKitchenNotes);
  const [latestReceiptId, setLatestReceiptId] = useState<string | null>(
    loadStoredLatestReceiptId
  );

  const [isMobileCartOpen, setIsMobileCartOpen] = useState(false);
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const [isQrOpen, setIsQrOpen] = useState(false);
  const [isManagerOpen, setIsManagerOpen] = useState(false);
  const [managerTab, setManagerTab] = useState<'registro' | 'listino'>('registro');
  const [subRegistryView, setSubRegistryView] = useState<SubRegistryView | null>(null);
  const [isManagerUnlocked, setIsManagerUnlocked] = useState(false);
  const [heroImgError, setHeroImgError] = useState(false);

  const [pendingOperatorModalOrder, setPendingOperatorModalOrder] =
    useState<OrderReceipt | null>(null);
  const [rawBtPrintStatus, setRawBtPrintStatus] = useState<{
    ok: boolean;
    text: string;
    showFallbacks?: boolean;
  } | null>(null);
  const rawBtDispatchSeqRef = useRef(0);
  const [pendingQrSubmission, setPendingQrSubmission] = useState<{
    details: CheckoutCustomerDetails;
    onConfirmedReset: () => void;
  } | null>(null);
  const [qrPasswordInput, setQrPasswordInput] = useState('');
  const [qrPasswordError, setQrPasswordError] = useState('');
  const [showQrPassword, setShowQrPassword] = useState(false);
  const [qrSyncError, setQrSyncError] = useState<QrTokenSyncState | null>(() =>
    getLatestQrTokenSyncError()
  );

  useEffect(() => {
    setQrSyncError(getLatestQrTokenSyncError());
    return subscribeQrTokenSyncStatus(() => {
      setQrSyncError(getLatestQrTokenSyncError());
    });
  }, []);

  const isEditingSelection =
    activeModalItem !== null ||
    orderEditorState.isOpen ||
    pendingOperatorModalOrder !== null ||
    pendingQrSubmission !== null ||
    cartItems.length > 0 ||
    isManagerOpen;
  const isEditingSelectionRef = useRef<boolean>(isEditingSelection);
  isEditingSelectionRef.current = isEditingSelection;
  const [printTargetReceipt, setPrintTargetReceipt] = useState<OrderReceipt | null>(null);

  useEffect(() => {
    const syncRoute = () => {
      setIsStandalonePizzeriaApp(detectStandalonePizzeriaApp());
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  useEffect(() => {
    document.title = isStandalonePizzeriaApp
      ? 'Registro Pizzeria · Cassa + Pizzeria Morrone'
      : 'Cassa + Pizzeria Morrone';
  }, [isStandalonePizzeriaApp]);

  useEffect(() => {
    const handleAfterPrint = () => {
      setPrintTargetReceipt(null);
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  const latestReceipt = useMemo(
    () => (latestReceiptId ? orders.find((o) => o.id === latestReceiptId) ?? null : null),
    [orders, latestReceiptId]
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(MENU_STORAGE_KEY, JSON.stringify(menuItems));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [menuItems]);

  useEffect(() => {
    try {
      window.localStorage.setItem(EXTRAS_STORAGE_KEY, JSON.stringify(extraToppings));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [extraToppings]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PANZEROTTO_EXTRAS_STORAGE_KEY,
        JSON.stringify(panzerottoExtras)
      );
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [panzerottoExtras]);

  useEffect(() => {
    setHeroImgError(false);
    try {
      window.localStorage.setItem(HERO_STORAGE_KEY, heroImage);
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [heroImage]);

  useEffect(() => {
    saveStoredCartItems(cartItems);
  }, [cartItems]);

  useEffect(() => {
    saveStoredKitchenNotes(kitchenNotes);
  }, [kitchenNotes]);

  useEffect(() => {
    let cancelled = false;

    try {
      window.localStorage.removeItem(ORDERS_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_ORDERS_STORAGE_KEY);
    } catch {
      // Ignore storage errors gracefully
    }

    let fetchInFlight = false;

    const applyIncomingUpserts = (incomingList: OrderReceipt[]) => {
      if (isEditingSelectionRef.current) return;
      const nowMs = Date.now();
      const expiredIds: string[] = [];
      const validOrders: OrderReceipt[] = [];

      for (const incoming of incomingList) {
        if (isOrderExpiredForDeletion(incoming, nowMs)) {
          expiredIds.push(incoming.id);
        } else {
          const { orders: normalized } = applyAutoCompletionToOrders(
            [incoming],
            nowMs
          );
          validOrders.push(normalized[0] ?? incoming);
        }
      }

      setOrders((prev) => {
        let next = prev;
        if (expiredIds.length > 0) {
          const expiredSet = new Set(expiredIds);
          next = next.filter((o) => !expiredSet.has(o.id));
        }
        if (validOrders.length > 0) {
          const byId = new Map(validOrders.map((o) => [o.id, o]));
          const updated = next.map((o) => byId.get(o.id) ?? o);
          const existingIds = new Set(updated.map((o) => o.id));
          const added = validOrders.filter((o) => !existingIds.has(o.id));
          next = [...added, ...updated];
        }
        return sortOrdersNewestFirst(next);
      });

      setOrdersSyncError(null);
    };

    const applyIncomingMenuConfig = (config: MenuConfigRecord | null) => {
      if (!config || isEditingSelectionRef.current) return;
      const normalizedIncoming = normalizePanzerottiPatatineMenuCopy(config.menuItems);
      if (
        normalizedIncoming.length > 0 &&
        JSON.stringify(normalizedIncoming) !== JSON.stringify(menuItemsRef.current)
      ) {
        setMenuItems(normalizedIncoming);
      }
      if (config.heroImage && config.heroImage !== heroImageRef.current) {
        setHeroImage(config.heroImage);
      }
      if (config.extraToppings && config.extraToppings.length > 0) {
        const mergedExtras = mergeExtraToppingsWithDefaults(
          config.extraToppings,
          EXTRA_TOPPINGS
        );
        if (
          JSON.stringify(mergedExtras) !== JSON.stringify(extraToppingsRef.current)
        ) {
          setExtraToppings(mergedExtras);
        }
      }
      if (config.panzerottoExtras && config.panzerottoExtras.length > 0) {
        const mergedPanzExtras = mergeExtraToppingsWithDefaults(
          config.panzerottoExtras,
          PANZEROTTO_EXTRAS
        );
        if (
          JSON.stringify(mergedPanzExtras) !==
          JSON.stringify(panzerottoExtrasRef.current)
        ) {
          setPanzerottoExtras(mergedPanzExtras);
        }
      }
    };

    const syncOrdersFromSupabase = async (allowDuringEdit = false) => {
      if (fetchInFlight) return;
      if (!allowDuringEdit && isEditingSelectionRef.current) return;
      fetchInFlight = true;
      const fetchStartedAt = Date.now();

      try {
        const {
          orders: fetchedOrders,
          menuConfig,
          error,
        } = await fetchOrdersFromSupabase();
        if (cancelled) return;

        if (error) {
          setOrdersSyncError(error);
          return;
        }

        if (
          !isEditingSelectionRef.current &&
          fetchStartedAt >= lastMenuMutationAtRef.current
        ) {
          if (menuConfig) {
            applyIncomingMenuConfig(menuConfig);
          } else if (!hasSeededInitialMenuConfigRef.current) {
            hasSeededInitialMenuConfigRef.current = true;
            const hasLocalMenuCustomizations =
              heroImageRef.current !== HERO_IMAGE_URL ||
              JSON.stringify(menuItemsRef.current) !==
                JSON.stringify(INITIAL_MENU_ITEMS) ||
              JSON.stringify(extraToppingsRef.current) !==
                JSON.stringify(EXTRA_TOPPINGS) ||
              JSON.stringify(panzerottoExtrasRef.current) !==
                JSON.stringify(PANZEROTTO_EXTRAS);
            if (hasLocalMenuCustomizations) {
              const seedConfig: MenuConfigRecord = {
                menuItems: menuItemsRef.current,
                heroImage: heroImageRef.current,
                extraToppings: extraToppingsRef.current,
                panzerottoExtras: panzerottoExtrasRef.current,
                updatedAt: Date.now(),
              };
              lastMenuMutationAtRef.current = seedConfig.updatedAt;
              const seedErr = await upsertMenuConfigInSupabase(seedConfig);
              if (!cancelled && seedErr) {
                setOrdersSyncError(seedErr);
              }
            }
          }
        }

        // Ignore order results from a fetch that started before a more recent local write
        // or while the user has switched into editing an article/order.
        if (
          fetchStartedAt < lastLocalMutationAtRef.current ||
          (!allowDuringEdit && isEditingSelectionRef.current)
        ) {
          return;
        }

        const nowMs = Date.now();
        const { activeOrders, expiredOrders } = partitionExpiredOrders(
          fetchedOrders,
          nowMs
        );

        if (expiredOrders.length > 0) {
          const idsToDelete = expiredOrders
            .map((o) => o.id)
            .filter((id) => !autoDeletedSyncedRef.current.has(id));
          if (idsToDelete.length > 0) {
            idsToDelete.forEach((id) => autoDeletedSyncedRef.current.add(id));
            const deleteErr = await deleteOrdersInSupabase(idsToDelete);
            if (!cancelled && deleteErr) {
              setOrdersSyncError(deleteErr);
            }
          }
        }

        const { orders: normalized, changed } = applyAutoCompletionToOrders(
          activeOrders,
          nowMs
        );
        const sorted = sortOrdersNewestFirst(normalized);
        setOrders(sorted);
        setOrdersSyncError(null);

        if (changed) {
          const newlyCompleted = sorted.filter((nextOrder) => {
            const original = activeOrders.find((o) => o.id === nextOrder.id);
            return (
              nextOrder.status === 'completata' &&
              original?.status !== 'completata' &&
              !autoCompletedSyncedRef.current.has(nextOrder.id)
            );
          });
          if (newlyCompleted.length > 0) {
            newlyCompleted.forEach((o) => autoCompletedSyncedRef.current.add(o.id));
            const syncErr = await upsertOrdersBatchInSupabase(newlyCompleted);
            if (!cancelled && syncErr) {
              setOrdersSyncError(syncErr);
            }
          }
        }
      } finally {
        fetchInFlight = false;
      }
    };

    void syncOrdersFromSupabase(true);

    const unsubscribeRealtime = subscribeOrdersRealtime({
      onUpsert: (incomingOrder) => {
        if (isEditingSelectionRef.current) return;
        if (isOrderExpiredForDeletion(incomingOrder, Date.now())) {
          setOrders((prev) => prev.filter((o) => o.id !== incomingOrder.id));
          if (!autoDeletedSyncedRef.current.has(incomingOrder.id)) {
            autoDeletedSyncedRef.current.add(incomingOrder.id);
            void deleteOrderInSupabase(incomingOrder.id).then((err) => {
              if (!cancelled && err) setOrdersSyncError(err);
            });
          }
          return;
        }
        applyIncomingUpserts([incomingOrder]);
      },
      onMenuConfigUpsert: (incomingConfig) => {
        if (isEditingSelectionRef.current) return;
        applyIncomingMenuConfig(incomingConfig);
        setOrdersSyncError(null);
      },
      onDelete: (deletedId) => {
        if (isEditingSelectionRef.current) return;
        setOrders((prev) => prev.filter((o) => o.id !== deletedId));
        setOrdersSyncError(null);
      },
      onError: (message) => {
        if (!cancelled) {
          setOrdersSyncError(message);
        }
      },
    });

    let broadcastChannel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        broadcastChannel = new BroadcastChannel(ORDERS_BROADCAST_CHANNEL);
        broadcastChannel.onmessage = (event: MessageEvent<OrdersBroadcastMessage>) => {
          if (isEditingSelectionRef.current) return;
          const msg = event.data;
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'upsert') {
            applyIncomingUpserts([msg.order]);
          } else if (msg.type === 'upsert_batch') {
            applyIncomingUpserts(msg.orders);
          } else if (msg.type === 'delete') {
            setOrders((prev) => prev.filter((o) => o.id !== msg.orderId));
          } else if (msg.type === 'delete_batch') {
            const deletedSet = new Set(msg.orderIds);
            setOrders((prev) => prev.filter((o) => !deletedSet.has(o.id)));
          } else if (msg.type === 'menu_config') {
            applyIncomingMenuConfig(msg.config);
          }
        };
      } catch {
        broadcastChannel = null;
      }
    }

    const handleResumeSync = () => {
      if (!document.hidden && !isEditingSelectionRef.current) {
        void syncOrdersFromSupabase();
      }
    };
    window.addEventListener('focus', handleResumeSync);
    window.addEventListener('online', handleResumeSync);
    document.addEventListener('visibilitychange', handleResumeSync);

    const periodicSyncTimer = window.setInterval(() => {
      if (!document.hidden && !isEditingSelectionRef.current) {
        void syncOrdersFromSupabase();
      }
    }, 8_000);

    return () => {
      cancelled = true;
      unsubscribeRealtime();
      broadcastChannel?.close();
      window.removeEventListener('focus', handleResumeSync);
      window.removeEventListener('online', handleResumeSync);
      document.removeEventListener('visibilitychange', handleResumeSync);
      window.clearInterval(periodicSyncTimer);
    };
  }, []);

  useEffect(() => {
    try {
      if (latestReceiptId) {
        window.localStorage.setItem(LATEST_RECEIPT_ID_STORAGE_KEY, latestReceiptId);
      } else {
        window.localStorage.removeItem(LATEST_RECEIPT_ID_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [latestReceiptId]);

  // Automatically mark orders "completata" 30 min after pickup, and delete them 48h after pickup (effective tomorrow)
  // Paused completely whenever the user is modifying an article or building an unconfirmed order.
  useEffect(() => {
    if (isEditingSelection) return;

    const syncLifecycle = () => {
      if (isEditingSelectionRef.current) return;
      const current = ordersRef.current;
      const nowMs = Date.now();

      const { activeOrders, expiredOrders } = partitionExpiredOrders(
        current,
        nowMs
      );
      const { orders: nextOrders, changed } = applyAutoCompletionToOrders(
        activeOrders,
        nowMs
      );

      if (expiredOrders.length === 0 && !changed) return;

      const newlyCompleted = nextOrders.filter((nextOrder) => {
        const prevOrder = activeOrders.find((o) => o.id === nextOrder.id);
        return (
          nextOrder.status === 'completata' &&
          prevOrder?.status !== 'completata' &&
          !autoCompletedSyncedRef.current.has(nextOrder.id)
        );
      });

      setOrders(nextOrders);

      if (expiredOrders.length > 0) {
        const idsToDelete = expiredOrders
          .map((o) => o.id)
          .filter((id) => !autoDeletedSyncedRef.current.has(id));
        if (idsToDelete.length > 0) {
          idsToDelete.forEach((id) => autoDeletedSyncedRef.current.add(id));
          void deleteOrdersInSupabase(idsToDelete).then((err) => {
            if (err) setOrdersSyncError(err);
          });
        }
      }

      if (newlyCompleted.length > 0) {
        newlyCompleted.forEach((o) => autoCompletedSyncedRef.current.add(o.id));
        void upsertOrdersBatchInSupabase(newlyCompleted).then((err) => {
          if (err) setOrdersSyncError(err);
        });
      }
    };

    syncLifecycle();

    const nowMs = Date.now();
    let earliestNextEventAt = Infinity;
    for (const order of orders) {
      if (order.status !== 'annullata' && order.status !== 'completata') {
        const completionAt = getOrderAutoCompletionTimestamp(order);
        if (completionAt < earliestNextEventAt) {
          earliestNextEventAt = completionAt;
        }
      }
      const deletionAt = Math.max(
        ORDER_AUTO_DELETE_EFFECTIVE_AT_MS,
        getOrderAutoDeletionTimestamp(order)
      );
      if (deletionAt < earliestNextEventAt) {
        earliestNextEventAt = deletionAt;
      }
    }

    let exactTimer: number | undefined;
    if (Number.isFinite(earliestNextEventAt)) {
      const delayMs = Math.max(
        250,
        Math.min(earliestNextEventAt - nowMs + 250, 2_147_483_647)
      );
      exactTimer = window.setTimeout(syncLifecycle, delayMs);
    }

    const intervalTimer = window.setInterval(syncLifecycle, 15_000);
    const handleVisibilityOrFocus = () => {
      if (!document.hidden && !isEditingSelectionRef.current) {
        syncLifecycle();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      if (exactTimer !== undefined) window.clearTimeout(exactTimer);
      window.clearInterval(intervalTimer);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [orders, isEditingSelection]);

  const visibleMenu = useMemo(
    () => menuItems.filter((item) => !item.hidden),
    [menuItems]
  );

  const tegliaOptions = useMemo(
    () => visibleMenu.filter((item) => item.category === 'Teglie Focaccia'),
    [visibleMenu]
  );

  const filteredMenu = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visibleMenu.filter((item) => {
      const matchesCat =
        selectedCategory === 'Tutti' || item.category === selectedCategory;
      if (!matchesCat) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.allergens.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [visibleMenu, selectedCategory, searchQuery]);

  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  const cartTotal = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
    [cartItems]
  );

  const handleAddToCart = ({
    menuItem,
    quantity,
    variantLabel,
    baseUnitPrice,
    dough,
    removedIngredients,
    extras,
    itemNote,
  }: {
    menuItem: MenuItem;
    quantity: number;
    variantLabel?: string;
    baseUnitPrice?: number;
    dough?: DoughOption;
    removedIngredients: string[];
    extras: ExtraTopping[];
    itemNote?: string;
  }) => {
    const doughDelta = dough ? dough.priceDelta : 0;
    const extrasDelta = extras.reduce((sum, ex) => sum + ex.price, 0);
    const unitPrice = (baseUnitPrice ?? menuItem.price) + doughDelta + extrasDelta;

    const removedKey = [...removedIngredients].sort().join(',');
    const extrasKey = extras
      .map((e) => e.id)
      .sort()
      .join(',');
    const signature = `${menuItem.id}|${variantLabel ?? ''}|${dough?.id ?? 'none'}|${removedKey}|${extrasKey}|${itemNote ?? ''}`;

    setLatestReceiptId(null);
    setCartItems((prev) => {
      const existing = prev.find((c) => c.cartItemId === signature);
      if (existing) {
        return prev.map((c) =>
          c.cartItemId === signature
            ? { ...c, quantity: c.quantity + quantity }
            : c
        );
      }
      return [
        ...prev,
        {
          cartItemId: signature,
          menuItem,
          quantity,
          variantLabel,
          dough,
          removedIngredients,
          extras,
          itemNote,
          unitPrice,
        },
      ];
    });
  };

  const handleQuickAdd = (item: MenuItem) => {
    if (item.customizable || item.priceUnit === 'kg' || (item.variants && item.variants.length > 0)) {
      setActiveModalItem(item);
      return;
    }
    handleAddToCart({
      menuItem: item,
      quantity: 1,
      removedIngredients: [],
      extras: [],
    });
  };

  const handleUpdateQuantity = (cartItemId: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((c) =>
          c.cartItemId === cartItemId ? { ...c, quantity: c.quantity + delta } : c
        )
        .filter((c) => c.quantity > 0)
    );
  };

  const handleRemoveCartItem = (cartItemId: string) => {
    setCartItems((prev) => prev.filter((c) => c.cartItemId !== cartItemId));
  };

  const handleClearCart = () => {
    clearAllOrderDraftStorage();
    setCartItems([]);
    setKitchenNotes('');
  };

  const finalizeSubmittedOrder = (
    customerDetails: CheckoutCustomerDetails,
    source: 'qr' | 'listino' = 'listino'
  ): OrderReceipt => {
    const subtotal = cartItems.reduce(
      (sum, item) => sum + item.unitPrice * item.quantity,
      0
    );
    const loyalty = generateLoyaltyToken('comanda', subtotal);
    const now = new Date();
    const orderNumber = String(Math.floor(1000 + Math.random() * 9000));
    const receipt: OrderReceipt = {
      id: generateOrderUuid(),
      orderNumber,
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
      status: 'nuova',
      orderSource: source,
      items: cartItems,
      deliveryMode: customerDetails.deliveryMode,
      tableNumber: customerDetails.tableNumber,
      deliveryFee: 0,
      pickupDate: customerDetails.pickupDate,
      pickupDateIso: customerDetails.pickupDateIso,
      pickupTime: customerDetails.pickupTime,
      sameDayCallRequired: customerDetails.sameDayCallRequired,
      kitchenNotes: kitchenNotes.trim(),
      customerName: customerDetails.name,
      customerPhone: customerDetails.phone,
      customerAddress: '',
      subtotal,
      total: subtotal,
      loyaltyQrToken: loyalty?.token,
      loyaltyPoints: loyalty?.points,
    };

    lastLocalMutationAtRef.current = Date.now();
    clearAllOrderDraftStorage();
    setLatestReceiptId(receipt.id);
    setOrders((prev) => sortOrdersNewestFirst([receipt, ...prev]));
    setCartItems([]);
    setKitchenNotes('');
    setIsMobileCartOpen(false);
    postOrdersBroadcast({ type: 'upsert', order: receipt });
    void upsertOrderInSupabase(receipt).then((err) => {
      setOrdersSyncError(err);
    });
    if (loyalty && loyalty.points > 0 && subtotal >= LOYALTY_THRESHOLD_EUR) {
      void syncQrTokenToSupabasePunti({
        token: loyalty.token,
        points: loyalty.points,
        totalEur: subtotal,
        sourceType: 'comanda',
        docNumber: `#${orderNumber}`,
      });
    }
    if (source !== 'qr') {
      dispatchOrderViaRawBt(receipt);
      if (onComandaClosedToCassa && !isStandalonePizzeriaApp) {
        setPendingOperatorModalOrder(receipt);
      }
    }
    return receipt;
  };

  const handleSubmitOrder = (customerDetails: CheckoutCustomerDetails): OrderReceipt => {
    return finalizeSubmittedOrder(
      customerDetails,
      isQrOrderMode ? 'qr' : 'listino'
    );
  };

  const handleConfirmQrPasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingQrSubmission) return;
    if (qrPasswordInput.trim() !== QR_ORDER_PASSWORD) {
      setQrPasswordError('Password non corretta. Inserisci la password corretta per confermare la comanda.');
      return;
    }
    const { details, onConfirmedReset } = pendingQrSubmission;
    finalizeSubmittedOrder(details, 'qr');
    onConfirmedReset();
    setPendingQrSubmission(null);
    setQrPasswordInput('');
    setQrPasswordError('');
    setShowQrPassword(false);
  };

  const handleUpdateStationStatus = (
    orderId: string,
    station: OrderStation,
    status: OrderStatus
  ) => {
    const currentTarget = ordersRef.current.find((o) => o.id === orderId);
    lastLocalMutationAtRef.current = Date.now();
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId ? buildUpdatedStationOrder(o, station, status) : o
      )
    );
    if (currentTarget) {
      const updated = buildUpdatedStationOrder(currentTarget, station, status);
      postOrdersBroadcast({ type: 'upsert', order: updated });
      void upsertOrderInSupabase(updated).then((err) => {
        setOrdersSyncError(err);
      });
    }
  };

  const handleCloseStationAndSendToCassa = (
    order: OrderReceipt,
    station: OrderStation
  ) => {
    const currentTarget = ordersRef.current.find((o) => o.id === order.id) ?? order;
    const updated = buildUpdatedStationOrder(currentTarget, station, 'completata');
    lastLocalMutationAtRef.current = Date.now();
    setOrders((prev) =>
      prev.map((o) => (o.id === updated.id ? updated : o))
    );
    postOrdersBroadcast({ type: 'upsert', order: updated });
    void upsertOrderInSupabase(updated).then((err) => {
      setOrdersSyncError(err);
    });
    dispatchOrderViaRawBt(updated);
    if (onComandaClosedToCassa && !isStandalonePizzeriaApp) {
      setPendingOperatorModalOrder(updated);
    }
  };

  const handleDeleteStationOrder = (orderId: string, station: OrderStation) => {
    const currentTarget = ordersRef.current.find((o) => o.id === orderId);
    lastLocalMutationAtRef.current = Date.now();
    setOrders((prev) =>
      prev
        .map((o) => {
          if (o.id !== orderId) return o;
          const nextRemoved = Array.from(
            new Set([...(o.removedStations ?? []), station])
          );
          return { ...o, removedStations: nextRemoved };
        })
        .filter((o) => getActiveOrderStations(o).length > 0)
    );

    if (currentTarget) {
      const nextRemoved = Array.from(
        new Set([...(currentTarget.removedStations ?? []), station])
      );
      const updated: OrderReceipt = {
        ...currentTarget,
        removedStations: nextRemoved,
      };
      if (getActiveOrderStations(updated).length > 0) {
        postOrdersBroadcast({ type: 'upsert', order: updated });
        void upsertOrderInSupabase(updated).then((err) => {
          setOrdersSyncError(err);
        });
      } else {
        postOrdersBroadcast({ type: 'delete', orderId });
        void deleteOrderInSupabase(orderId).then((err) => {
          setOrdersSyncError(err);
        });
      }
    }
  };

  const handleClearStation = (station: OrderStation) => {
    const snapshot = ordersRef.current;
    const toUpdate: OrderReceipt[] = [];
    const toDeleteIds: string[] = [];

    for (const order of snapshot) {
      const nextRemoved = Array.from(
        new Set([...(order.removedStations ?? []), station])
      );
      const updated: OrderReceipt = {
        ...order,
        removedStations: nextRemoved,
      };
      if (getActiveOrderStations(updated).length > 0) {
        if ((order.removedStations ?? []).length !== nextRemoved.length) {
          toUpdate.push(updated);
        }
      } else {
        toDeleteIds.push(order.id);
      }
    }

    lastLocalMutationAtRef.current = Date.now();
    setOrders((prev) =>
      prev
        .map((o) => {
          const nextRemoved = Array.from(
            new Set([...(o.removedStations ?? []), station])
          );
          return { ...o, removedStations: nextRemoved };
        })
        .filter((o) => getActiveOrderStations(o).length > 0)
    );

    if (toUpdate.length > 0) {
      postOrdersBroadcast({ type: 'upsert_batch', orders: toUpdate });
      void upsertOrdersBatchInSupabase(toUpdate).then((err) => {
        if (err) setOrdersSyncError(err);
      });
    }
    if (toDeleteIds.length > 0) {
      postOrdersBroadcast({ type: 'delete_batch', orderIds: toDeleteIds });
      void deleteOrdersInSupabase(toDeleteIds).then((err) => {
        if (err) setOrdersSyncError(err);
      });
    }
  };

  const handleUpdateFullOrderStatus = (orderId: string, status: OrderStatus) => {
    const currentTarget = ordersRef.current.find((o) => o.id === orderId);
    lastLocalMutationAtRef.current = Date.now();
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== orderId) return o;
        return {
          ...o,
          status,
          stationStatuses: {
            pizzeria: status,
            friggitrice: status,
          },
        };
      })
    );
    if (currentTarget) {
      const updated: OrderReceipt = {
        ...currentTarget,
        status,
        stationStatuses: {
          pizzeria: status,
          friggitrice: status,
        },
      };
      postOrdersBroadcast({ type: 'upsert', order: updated });
      void upsertOrderInSupabase(updated).then((err) => {
        setOrdersSyncError(err);
      });
    }
  };

  const handleDeleteFullOrder = (orderId: string) => {
    lastLocalMutationAtRef.current = Date.now();
    setOrders((prev) => prev.filter((o) => o.id !== orderId));
    postOrdersBroadcast({ type: 'delete', orderId });
    void deleteOrderInSupabase(orderId).then((err) => {
      setOrdersSyncError(err);
    });
  };

  const handleSaveOrderFromEditor = (savedOrder: OrderReceipt) => {
    const ensured =
      savedOrder.status !== 'annullata'
        ? ensureLoyaltyTokenForAmount(
            savedOrder.loyaltyQrToken,
            'comanda',
            savedOrder.total
          )
        : { token: undefined, points: 0 };
    const orderWithLoyalty: OrderReceipt = {
      ...savedOrder,
      loyaltyQrToken: ensured.token,
      loyaltyPoints: ensured.points > 0 ? ensured.points : undefined,
    };
    lastLocalMutationAtRef.current = Date.now();
    setOrders((prev) => {
      const exists = prev.some((o) => o.id === orderWithLoyalty.id);
      const next = exists
        ? prev.map((o) => (o.id === orderWithLoyalty.id ? orderWithLoyalty : o))
        : [orderWithLoyalty, ...prev];
      return sortOrdersNewestFirst(next);
    });
    postOrdersBroadcast({ type: 'upsert', order: orderWithLoyalty });
    void upsertOrderInSupabase(orderWithLoyalty).then((err) => {
      setOrdersSyncError(err);
    });
    if (
      orderWithLoyalty.status !== 'annullata' &&
      orderWithLoyalty.loyaltyQrToken &&
      orderWithLoyalty.total >= LOYALTY_THRESHOLD_EUR
    ) {
      void syncQrTokenToSupabasePunti({
        token: orderWithLoyalty.loyaltyQrToken,
        points:
          orderWithLoyalty.loyaltyPoints ??
          calculateLoyaltyPoints(orderWithLoyalty.total),
        totalEur: orderWithLoyalty.total,
        sourceType: 'comanda',
        docNumber: `#${orderWithLoyalty.orderNumber}`,
      });
    }
  };

  const handleClearAllOrders = () => {
    const idsToDelete = ordersRef.current.map((o) => o.id);
    lastLocalMutationAtRef.current = Date.now();
    setOrders([]);
    if (idsToDelete.length > 0) {
      postOrdersBroadcast({ type: 'delete_batch', orderIds: idsToDelete });
      void deleteOrdersInSupabase(idsToDelete).then((err) => {
        setOrdersSyncError(err);
      });
    }
  };

  const dispatchOrderViaRawBt = (order: OrderReceipt) => {
    const seq = ++rawBtDispatchSeqRef.current;
    const res = printOrderReceiptViaRawBt(order);
    setRawBtPrintStatus({
      ok: res.ok,
      text: res.message,
      showFallbacks: !res.ok,
    });

    if (res.ok && res.rawBtIntentLaunched) {
      void verifyRawBtSwitch(700).then((switched) => {
        if (rawBtDispatchSeqRef.current !== seq) return;
        if (!switched) {
          setRawBtPrintStatus({
            ok: false,
            text: `RawBT non si è aperto automaticamente (${res.targetLabel}). Verifica che l'app RawBT sia installata su Android oppure usa Stampa Sistema o PNG 80mm.`,
            showFallbacks: true,
          });
        } else {
          setRawBtPrintStatus({
            ok: true,
            text: `Comanda #${order.orderNumber} inviata a RawBT (${res.targetLabel}).`,
            showFallbacks: false,
          });
        }
      });
    }
    return res;
  };

  const handleDownloadOrderThermalPng = async (order: OrderReceipt) => {
    try {
      if (
        order.status !== 'annullata' &&
        order.loyaltyQrToken &&
        order.total >= LOYALTY_THRESHOLD_EUR
      ) {
        void syncQrTokenToSupabasePunti({
          token: order.loyaltyQrToken,
          points:
            order.loyaltyPoints ?? calculateLoyaltyPoints(order.total),
          totalEur: order.total,
          sourceType: 'comanda',
          docNumber: `#${order.orderNumber}`,
        });
      }
      const payload = buildComandaPayloadFromOrderReceipt(order);
      const { dataUrl, fileName } = await renderComandaThermalPng(payload);
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = fileName;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      window.setTimeout(() => link.remove(), 1200);
      setRawBtPrintStatus({
        ok: true,
        text: `Immagine 80mm (${fileName}) scaricata: aprila con RawBT o l'app di stampa.`,
        showFallbacks: false,
      });
    } catch (err) {
      setRawBtPrintStatus({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : 'Impossibile generare immagine PNG 80mm.',
        showFallbacks: true,
      });
    }
  };

  const handlePrintHistoricalOrder = (order: OrderReceipt) => {
    if (
      order.status !== 'annullata' &&
      order.loyaltyQrToken &&
      order.total >= LOYALTY_THRESHOLD_EUR
    ) {
      void syncQrTokenToSupabasePunti({
        token: order.loyaltyQrToken,
        points: order.loyaltyPoints ?? calculateLoyaltyPoints(order.total),
        totalEur: order.total,
        sourceType: 'comanda',
        docNumber: `#${order.orderNumber}`,
      });
    }
    flushSync(() => {
      setPrintTargetReceipt(order);
    });
    try {
      window.print();
    } catch {
      // Ignore blocked print inside sandboxed iframe
    }
  };

  const syncMenuConfigUpdate = (
    nextMenuItems: MenuItem[],
    nextHeroImage: string,
    nextExtraToppings: ExtraTopping[] = extraToppingsRef.current,
    nextPanzerottoExtras: ExtraTopping[] = panzerottoExtrasRef.current
  ) => {
    const updatedAt = Date.now();
    lastMenuMutationAtRef.current = updatedAt;
    const config: MenuConfigRecord = {
      menuItems: nextMenuItems,
      heroImage: nextHeroImage,
      extraToppings: nextExtraToppings,
      panzerottoExtras: nextPanzerottoExtras,
      updatedAt,
    };
    postOrdersBroadcast({ type: 'menu_config', config });
    void upsertMenuConfigInSupabase(config).then((err) => {
      setOrdersSyncError(err);
    });
  };

  const handleSaveManagerItem = (item: MenuItem) => {
    const currentMenu = menuItemsRef.current;
    const exists = currentMenu.some((m) => m.id === item.id);
    const nextMenu = exists
      ? currentMenu.map((m) => (m.id === item.id ? item : m))
      : [item, ...currentMenu];
    setMenuItems(nextMenu);
    syncMenuConfigUpdate(nextMenu, heroImageRef.current);
  };

  const handleToggleHidden = (id: string) => {
    const nextMenu = menuItemsRef.current.map((m) =>
      m.id === id ? { ...m, hidden: !m.hidden } : m
    );
    setMenuItems(nextMenu);
    syncMenuConfigUpdate(nextMenu, heroImageRef.current);
  };

  const handleDeleteItem = (id: string) => {
    const nextMenu = menuItemsRef.current.filter((m) => m.id !== id);
    setMenuItems(nextMenu);
    syncMenuConfigUpdate(nextMenu, heroImageRef.current);
  };

  const handleResetMenu = () => {
    setMenuItems(INITIAL_MENU_ITEMS);
    syncMenuConfigUpdate(INITIAL_MENU_ITEMS, heroImageRef.current);
  };

  const handleUpdateExtraPrice = (
    group: 'pizza' | 'panzerotto',
    extraId: string,
    price: number
  ) => {
    const rounded = Math.max(0, Math.round(price * 100) / 100);
    if (group === 'pizza') {
      const nextExtras = extraToppingsRef.current.map((ex) =>
        ex.id === extraId ? { ...ex, price: rounded } : ex
      );
      setExtraToppings(nextExtras);
      syncMenuConfigUpdate(
        menuItemsRef.current,
        heroImageRef.current,
        nextExtras,
        panzerottoExtrasRef.current
      );
    } else {
      const nextPanzExtras = panzerottoExtrasRef.current.map((ex) =>
        ex.id === extraId ? { ...ex, price: rounded } : ex
      );
      setPanzerottoExtras(nextPanzExtras);
      syncMenuConfigUpdate(
        menuItemsRef.current,
        heroImageRef.current,
        extraToppingsRef.current,
        nextPanzExtras
      );
    }
  };

  const handleResetExtras = () => {
    setExtraToppings(EXTRA_TOPPINGS);
    setPanzerottoExtras(PANZEROTTO_EXTRAS);
    syncMenuConfigUpdate(
      menuItemsRef.current,
      heroImageRef.current,
      EXTRA_TOPPINGS,
      PANZEROTTO_EXTRAS
    );
  };

  const handleChangeHeroImage = (url: string) => {
    setHeroImage(url);
    syncMenuConfigUpdate(menuItemsRef.current, url);
  };

  const handleResetHeroImage = () => {
    setHeroImage(HERO_IMAGE_URL);
    syncMenuConfigUpdate(menuItemsRef.current, HERO_IMAGE_URL);
  };

  const pizzeriaPendingCount = useMemo(
    () =>
      orders.filter((o) => {
        if (!getActiveOrderStations(o).includes('pizzeria')) return false;
        const st = getOrderStatusForStation(o, 'pizzeria');
        return st === 'nuova' || st === 'in_preparazione';
      }).length,
    [orders]
  );

  const frittiPendingCount = useMemo(
    () =>
      orders.filter((o) => {
        if (!getActiveOrderStations(o).includes('friggitrice')) return false;
        const st = getOrderStatusForStation(o, 'friggitrice');
        return st === 'nuova' || st === 'in_preparazione';
      }).length,
    [orders]
  );

  const jumpToCategory = (category: CategoryFilter) => {
    setIsManagerOpen(false);
    setSubRegistryView(null);
    setSelectedCategory(category);
    const el = document.getElementById('menu-catalogo');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const openStandalonePizzeriaApp = () => {
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('app', 'pizzeria');
      window.history.pushState(null, '', nextUrl.toString());
    } catch {
      window.location.search = '?app=pizzeria';
      return;
    }
    setIsStandalonePizzeriaApp(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openFullAppFromStandalone = () => {
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete('app');
      nextUrl.searchParams.delete('view');
      window.history.pushState(null, '', nextUrl.toString());
    } catch {
      window.location.search = '';
      return;
    }
    setIsStandalonePizzeriaApp(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (isStandalonePizzeriaApp) {
    return (
      <>
        <PizzeriaStandaloneApp
          orders={orders}
          ordersSyncError={ordersSyncError}
          onDismissSyncError={() => setOrdersSyncError(null)}
          onUpdateStatus={handleUpdateStationStatus}
          onDeleteOrder={handleDeleteStationOrder}
          onClearStation={handleClearStation}
          onAddOrder={() => setOrderEditorState({ isOpen: true, order: null })}
          onEditOrder={(order) => setOrderEditorState({ isOpen: true, order })}
          onOpenFullApp={openFullAppFromStandalone}
          onSwitchToCassa={onSwitchToCassa}
        />
        <OrderEditorModal
          isOpen={orderEditorState.isOpen}
          order={orderEditorState.order}
          menuItems={menuItems}
          extraToppings={extraToppings}
          panzerottoExtras={panzerottoExtras}
          hidePrices
          onClose={() => setOrderEditorState({ isOpen: false, order: null })}
          onSaveOrder={handleSaveOrderFromEditor}
        />
      </>
    );
  }

  return (
    <>
    <div className="screen-root min-h-screen w-full flex flex-col bg-zinc-50 text-zinc-900">
      {/* Top Bar Contract: 1 row, 3 zones */}
      <header className="bg-white border-b border-zinc-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-5">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setIsManagerOpen(false);
              setSubRegistryView(null);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="font-display text-sm sm:text-lg font-bold tracking-tight text-zinc-900 whitespace-nowrap truncate min-w-0"
          >
            {APP_TITLE}
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav
            aria-label="Categorie principali"
            className="hidden md:flex items-center gap-3 lg:gap-5 text-xs lg:text-sm font-medium text-zinc-600 shrink-0"
          >
            <button
              type="button"
              onClick={() => jumpToCategory('Tutti')}
              className="hover:text-zinc-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Listino
            </button>
            <button
              type="button"
              onClick={() => jumpToCategory('Fritti')}
              className="hover:text-zinc-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Fritti
            </button>
            <button
              type="button"
              onClick={() => jumpToCategory('Teglie Focaccia')}
              className="hidden lg:inline-block hover:text-zinc-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Teglie
            </button>
            <button
              type="button"
              onClick={() => jumpToCategory('Focaccia Ripiena')}
              className="hidden xl:inline-block hover:text-zinc-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Ripiena
            </button>
            <button
              type="button"
              onClick={() => jumpToCategory('Pizze Classiche')}
              className="hover:text-zinc-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Classiche
            </button>
            <button
              type="button"
              onClick={() => jumpToCategory('Pizze Speciali')}
              className="hover:text-zinc-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Speciali
            </button>
            <button
              type="button"
              onClick={() => setIsAssistantOpen(true)}
              className="hover:text-zinc-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Chef AI
            </button>
          </nav>

          {/* Zone 3: Primary Action & Back to POS */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {isQrOrderMode ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-zinc-100 text-xs font-semibold text-zinc-800 whitespace-nowrap shrink-0">
                <QrCode className="w-3.5 h-3.5 text-red-700 shrink-0" />
                <span>Ordine da QR Code</span>
              </span>
            ) : onSwitchToCassa ? (
              <button
                type="button"
                onClick={onSwitchToCassa}
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span>Torna alla cassa</span>
              </button>
            ) : (
              <a
                href="?app=cassa"
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span>Torna alla cassa</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => {
                setIsManagerOpen(false);
                setSubRegistryView(null);
                if (window.innerWidth < 1024) {
                  setIsMobileCartOpen(true);
                } else {
                  window.setTimeout(() => {
                    const el = document.getElementById('comanda-sidebar');
                    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                  }, 40);
                }
              }}
              className="inline-flex items-center gap-2 px-3 sm:px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              <ShoppingBag className="w-4 h-4 shrink-0" />
              <span>Comanda</span>
              <span className="font-mono tabular-nums">
                ({cartCount}) · {formatEuro(cartTotal)}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1">
        {/* Masthead / Intestazione locale con indirizzo e contatti */}
        <section className="bg-zinc-900 text-zinc-100 border-b border-zinc-800">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-6 text-xs sm:text-sm">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-display font-semibold text-white text-sm sm:text-base">
                {BRAND_NAME}
              </span>
              <span className="inline-flex items-center gap-1.5 text-zinc-300">
                <MapPin className="w-3.5 h-3.5 text-red-400 shrink-0" />
                <span>{BRAND_ADDRESS}</span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-zinc-200">
              <a
                href={`tel:+39${BRAND_PHONE}`}
                className="inline-flex items-center gap-1.5 hover:text-white transition-colors font-mono tabular-nums"
              >
                <Phone className="w-3.5 h-3.5 text-red-400 shrink-0" />
                <span>Tel: {BRAND_PHONE}</span>
              </a>
              <a
                href={`https://wa.me/39${BRAND_PHONE}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 hover:text-white transition-colors font-mono tabular-nums"
              >
                <MessageCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>WhatsApp: {BRAND_PHONE}</span>
              </a>
            </div>
          </div>
        </section>

        {/* Storefront Hero Split */}
        {!isManagerOpen && subRegistryView === null && (
          <section className="bg-white border-b border-zinc-200">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 lg:py-8">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
                <div className="lg:col-span-6 flex flex-col justify-center space-y-3.5 sm:space-y-4">
                  <p className="text-xs font-medium text-zinc-500">
                    {BRAND_NAME} · {BRAND_ADDRESS}
                  </p>
                  <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-semibold tracking-tight text-zinc-900 leading-[1.08]">
                    Impasto vivo, fuoco alto e sapori di Torre Ovo.
                  </h1>
                  <p className="text-sm sm:text-base text-zinc-600 leading-relaxed max-w-xl">
                    Sfoglia il menu del giorno, personalizza ogni pizza con impasto Classico, rimuovi gli ingredienti indesiderati o aggiungi extra e invia la tua comanda per il ritiro in pizzeria.
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => jumpToCategory('Tutti')}
                      className="px-4 sm:px-5 py-2.5 sm:py-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                    >
                      Sfoglia il Menu
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsManagerOpen(false);
                        setSubRegistryView('pizzeria');
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2.5 sm:py-3 rounded-lg border border-red-300 bg-red-50 hover:bg-red-100 text-red-800 text-sm font-semibold transition-colors whitespace-nowrap"
                    >
                      <Flame className="w-4 h-4 text-red-700 shrink-0" />
                      <span>Ordini Pizzeria</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAssistantOpen(true)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 sm:py-3 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-900 text-sm font-medium transition-colors whitespace-nowrap"
                    >
                      <MessageSquare className="w-4 h-4 text-red-700 shrink-0" />
                      <span>Chiedi allo Chef AI</span>
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-6">
                  <div className="h-44 sm:h-56 lg:h-full min-h-[200px] rounded-xl overflow-hidden border border-zinc-200 bg-zinc-100">
                    {!heroImgError ? (
                      <img
                        src={heroImage}
                        alt={`Pizza artigianale appena sfornata da ${BRAND_NAME}`}
                        referrerPolicy="no-referrer"
                        onError={() => setHeroImgError(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center p-8 text-zinc-500 text-sm">
                        {BRAND_NAME} · Forno a legna e lievitazione naturale
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* 4-column feature strip below hero split */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 pt-5 mt-5 border-t border-zinc-200 text-sm">
                <div>
                  <p className="font-semibold text-zinc-900">Lievitazione 48 ore</p>
                  <p className="text-xs text-zinc-500 mt-0.5">Alta idratazione con farine macinate a pietra</p>
                </div>
                <div>
                  <p className="font-semibold text-zinc-900">Impasto Classico</p>
                  <p className="text-xs text-zinc-500 mt-0.5">Ricetta tradizionale a lunga maturazione</p>
                </div>
                <div>
                  <p className="font-semibold text-zinc-900">Tavolo o Asporto</p>
                  <p className="text-xs text-zinc-500 mt-0.5">Prenotazione a intervalli da 15 minuti senza consegna</p>
                </div>
                <div>
                  <p className="font-semibold text-zinc-900">Ordini Tel e WhatsApp</p>
                  <p className="text-xs text-zinc-500 mt-0.5 font-mono tabular-nums">{BRAND_PHONE}</p>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Workspace Toolbar (Search, Sub-Registries, Allergens, Chef AI, Manager Mode) */}
        <section id="menu-catalogo" className="border-b border-zinc-200 bg-zinc-50">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
            {isManagerOpen ? (
              <div className="flex items-center gap-2 text-sm font-medium text-zinc-700">
                <SlidersHorizontal className="w-4 h-4 text-red-700" />
                <span>Modalità Gestore Cassa</span>
              </div>
            ) : subRegistryView !== null ? (
              <div className="flex items-center gap-2 text-sm font-medium text-zinc-700">
                <Flame className="w-4 h-4 text-red-700" />
                <span>Sottoregistri Cucina (solo ordini senza prezzi)</span>
              </div>
            ) : (
              <div className="relative flex-1 min-w-[240px] max-w-md">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cerca pizza, ingrediente o allergene..."
                  aria-label="Cerca nel menu"
                  className="w-full pl-10 pr-9 py-2.5 rounded-lg border border-zinc-300 bg-white text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-red-700 focus:outline-none focus:ring-1 focus:ring-red-700"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Pulisci ricerca"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {!isManagerOpen && subRegistryView === null && (
                <button
                  type="button"
                  onClick={() => setShowAllergenLegend((v) => !v)}
                  aria-expanded={showAllergenLegend}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                    showAllergenLegend
                      ? 'bg-zinc-900 border-zinc-900 text-white'
                      : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-100'
                  }`}
                >
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>Legenda allergeni</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setIsManagerOpen(false);
                  setSubRegistryView((prev) => (prev === 'pizzeria' ? null : 'pizzeria'));
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                  !isManagerOpen && subRegistryView === 'pizzeria'
                    ? 'bg-red-700 border-red-700 text-white'
                    : 'bg-white border-zinc-300 text-zinc-800 hover:bg-zinc-100'
                }`}
              >
                <Flame
                  className={`w-3.5 h-3.5 shrink-0 ${
                    !isManagerOpen && subRegistryView === 'pizzeria'
                      ? 'text-white'
                      : 'text-red-700'
                  }`}
                />
                <span>Ordini Pizzeria</span>
                {pizzeriaPendingCount > 0 && (
                  <span className="font-mono text-[11px] tabular-nums">
                    ({pizzeriaPendingCount})
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsManagerOpen(false);
                  setSubRegistryView((prev) => (prev === 'fritti' ? null : 'fritti'));
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                  !isManagerOpen && subRegistryView === 'fritti'
                    ? 'bg-zinc-900 border-zinc-900 text-white'
                    : 'bg-white border-zinc-300 text-zinc-800 hover:bg-zinc-100'
                }`}
              >
                <Utensils
                  className={`w-3.5 h-3.5 shrink-0 ${
                    !isManagerOpen && subRegistryView === 'fritti'
                      ? 'text-white'
                      : 'text-red-700'
                  }`}
                />
                <span>Ordini Fritti</span>
                {frittiPendingCount > 0 && (
                  <span className="font-mono text-[11px] tabular-nums">
                    ({frittiPendingCount})
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsQrOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-800 text-xs font-medium transition-colors whitespace-nowrap"
              >
                <QrCode className="w-3.5 h-3.5 text-red-700 shrink-0" />
                <span>QR Code</span>
              </button>

              <button
                type="button"
                onClick={() => setIsAssistantOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-800 text-xs font-medium transition-colors whitespace-nowrap"
              >
                <MessageSquare className="w-3.5 h-3.5 text-red-700 shrink-0" />
                <span>Chef AI</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSubRegistryView(null);
                  setManagerTab('registro');
                  setIsManagerOpen(true);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                  isManagerOpen && managerTab === 'registro'
                    ? 'bg-zinc-900 border-zinc-900 text-white'
                    : 'bg-white border-zinc-300 text-zinc-800 hover:bg-zinc-100'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5 text-red-700 shrink-0" />
                <span>Registro Comande</span>
                {orders.length > 0 && (
                  <span className="font-mono text-[11px] tabular-nums">({orders.length})</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setSubRegistryView(null);
                  if (isManagerOpen) {
                    setIsManagerOpen(false);
                  } else {
                    setManagerTab('listino');
                    setIsManagerOpen(true);
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                  isManagerOpen
                    ? 'bg-zinc-900 border-zinc-900 text-white'
                    : 'bg-white border-zinc-300 text-zinc-800 hover:bg-zinc-100'
                }`}
              >
                {isManagerUnlocked ? (
                  <Unlock className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{isManagerOpen ? 'Torna al Menu' : 'Modalità Gestore'}</span>
              </button>
            </div>
          </div>
        </section>

        {showAllergenLegend && !isManagerOpen && subRegistryView === null && (
          <AllergenLegendBar />
        )}

        {/* Main Workspace */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
          {ordersSyncError && (
            <div
              role="alert"
              className="mb-6 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs sm:text-sm text-amber-900 flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>{ordersSyncError}</span>
              </div>
              <button
                type="button"
                onClick={() => setOrdersSyncError(null)}
                aria-label="Chiudi avviso sincronizzazione"
                className="p-1 text-amber-700 hover:text-amber-950 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {isManagerOpen ? (
            <ManagerPanel
              isUnlocked={isManagerUnlocked}
              activeTab={managerTab}
              onChangeTab={setManagerTab}
              onUnlock={() => setIsManagerUnlocked(true)}
              onLock={() => setIsManagerUnlocked(false)}
              menuItems={menuItems}
              extraToppings={extraToppings}
              panzerottoExtras={panzerottoExtras}
              heroImage={heroImage}
              onChangeHeroImage={handleChangeHeroImage}
              onResetHeroImage={handleResetHeroImage}
              onSaveItem={handleSaveManagerItem}
              onToggleHidden={handleToggleHidden}
              onDeleteItem={handleDeleteItem}
              onResetMenu={handleResetMenu}
              onUpdateExtraPrice={handleUpdateExtraPrice}
              onResetExtras={handleResetExtras}
              orders={orders}
              onUpdateOrderStatus={handleUpdateFullOrderStatus}
              onDeleteOrder={handleDeleteFullOrder}
              onClearOrders={handleClearAllOrders}
              onPrintOrder={handlePrintHistoricalOrder}
              onSendOrderToCassa={
                onComandaClosedToCassa && !isStandalonePizzeriaApp
                  ? (order) => {
                      dispatchOrderViaRawBt(order);
                      setPendingOperatorModalOrder(order);
                    }
                  : undefined
              }
              onAddOrder={() => setOrderEditorState({ isOpen: true, order: null })}
              onEditOrder={(order) => setOrderEditorState({ isOpen: true, order })}
              onCloseManager={() => setIsManagerOpen(false)}
            />
          ) : subRegistryView !== null ? (
            <KitchenSubRegistries
              orders={orders}
              activeView={subRegistryView}
              onChangeView={setSubRegistryView}
              onUpdateStatus={handleUpdateStationStatus}
              onCloseAndSendToCassa={
                onComandaClosedToCassa && !isStandalonePizzeriaApp
                  ? handleCloseStationAndSendToCassa
                  : undefined
              }
              onDeleteOrder={handleDeleteStationOrder}
              onClearStation={handleClearStation}
              onAddOrder={() => setOrderEditorState({ isOpen: true, order: null })}
              onEditOrder={(order) => setOrderEditorState({ isOpen: true, order })}
              onClose={() => setSubRegistryView(null)}
              onOpenStandalonePizzeria={openStandalonePizzeriaApp}
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left Column: Category Filters + Product Grid */}
              <div className="lg:col-span-8 space-y-6">
                {/* Category Tabs */}
                <div
                  role="tablist"
                  aria-label="Filtra per categoria"
                  className="flex items-center gap-1.5 overflow-x-auto pb-2"
                >
                  {(
                    [
                      'Tutti',
                      ...CATEGORIES.filter((cat) =>
                        visibleMenu.some((item) => item.category === cat)
                      ),
                    ] as CategoryFilter[]
                  ).map((cat) => {
                    const active = selectedCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setSelectedCategory(cat)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-red-700 ${
                          active
                            ? 'bg-zinc-900 text-white'
                            : 'bg-white border border-zinc-200 text-zinc-600 hover:text-zinc-900 hover:border-zinc-300'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>

                {/* Results Header */}
                <div className="flex items-baseline justify-between border-b border-zinc-200 pb-3">
                  <h2 className="font-display text-2xl font-semibold text-zinc-900">
                    {selectedCategory === 'Tutti' ? 'Menu Completo' : selectedCategory}
                  </h2>
                  <span className="text-xs font-mono text-zinc-500 tabular-nums">
                    {filteredMenu.length} {filteredMenu.length === 1 ? 'voce' : 'voci'}
                  </span>
                </div>

                {/* Product Grid */}
                {filteredMenu.length === 0 ? (
                  <div className="bg-white border border-zinc-200 rounded-xl p-10 text-center space-y-3">
                    <p className="text-base font-semibold text-zinc-900">
                      Nessun piatto trovato
                    </p>
                    <p className="text-sm text-zinc-500">
                      Prova a cercare un altro ingrediente oppure reimposta i filtri di categoria.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedCategory('Tutti');
                      }}
                      className="px-4 py-2 rounded-lg bg-zinc-900 text-white text-xs font-semibold"
                    >
                      Mostra tutto il menu
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    {filteredMenu.map((item) => (
                      <article
                        key={item.id}
                        className="group bg-white border border-zinc-200 rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md"
                      >
                        <button
                          type="button"
                          onClick={() => setActiveModalItem(item)}
                          className="text-left focus-visible:outline-2 focus-visible:outline-red-700"
                        >
                          <MenuArtwork
                            src={item.image}
                            alt={item.name}
                            category={item.category}
                            motif={item.motif}
                            itemName={item.name}
                          />
                        </button>

                        <div className="p-4 sm:p-5 flex-1 flex flex-col">
                          {/* Unboxed metadata with typographic separator */}
                          <p className="text-xs text-zinc-500 mb-1 truncate">
                            <span>{item.category}</span>
                            {item.highlight && (
                              <>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span className="text-red-700 font-medium">{item.highlight}</span>
                              </>
                            )}
                          </p>

                          <button
                            type="button"
                            onClick={() => setActiveModalItem(item)}
                            className="text-left focus-visible:outline-2 focus-visible:outline-red-700"
                          >
                            <h3 className="text-base font-semibold text-zinc-900 group-hover:text-red-700 transition-colors">
                              {item.name}
                            </h3>
                          </button>

                          <p className="text-sm text-zinc-600 leading-relaxed mt-1.5 line-clamp-2">
                            {item.description}
                          </p>

                          <div className="mt-4 pt-3.5 border-t border-zinc-100 flex items-end justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <AllergenInlineList allergens={item.allergens} />
                              <p className="font-mono text-base font-semibold text-zinc-900 tabular-nums">
                                {formatMenuItemPrice(item)}
                              </p>
                              {item.priceUnit === 'kg' && (
                                <p className="font-mono text-[11px] text-zinc-500 tabular-nums">
                                  Min. 250 g: {formatEuro(item.price * 0.25)}
                                </p>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => handleQuickAdd(item)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[40px] rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
                            >
                              <Plus className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {item.variants && item.variants.length > 0
                                  ? 'Scegli formato'
                                  : item.priceUnit === 'kg'
                                    ? 'Scegli peso'
                                    : item.customizable
                                      ? 'Personalizza'
                                      : 'Aggiungi'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>

              {/* Right Column: Persistent Desktop Comanda / POS Cart */}
              <aside
                id="comanda-sidebar"
                className="hidden lg:flex lg:flex-col lg:col-span-4 sticky top-20 max-h-[calc(100vh-5.5rem)]"
              >
                <CartPanel
                  items={cartItems}
                  orders={orders}
                  kitchenNotes={kitchenNotes}
                  onChangeKitchenNotes={setKitchenNotes}
                  onUpdateQuantity={handleUpdateQuantity}
                  onRemoveItem={handleRemoveCartItem}
                  onClearCart={handleClearCart}
                  onSubmitOrder={handleSubmitOrder}
                  latestReceipt={latestReceipt}
                  onResetReceipt={() => setLatestReceiptId(null)}
                  autoGoToCassa={Boolean(
                    !isQrOrderMode && onComandaClosedToCassa && !isStandalonePizzeriaApp
                  )}
                  isQrOrderMode={isQrOrderMode}
                  onRequestQrPasswordConfirm={(details, onConfirmedReset) => {
                    setQrPasswordInput('');
                    setQrPasswordError('');
                    setShowQrPassword(false);
                    setPendingQrSubmission({ details, onConfirmedReset });
                  }}
                  onAfterPrintComanda={(receipt) => {
                    if (!isQrOrderMode && onComandaClosedToCassa && !isStandalonePizzeriaApp) {
                      setPendingOperatorModalOrder(receipt);
                    }
                  }}
                  onPrintComandaRawBt={
                    !isQrOrderMode ? dispatchOrderViaRawBt : undefined
                  }
                  onRequestSendToCassa={(receipt) => {
                    if (!isQrOrderMode && onComandaClosedToCassa && !isStandalonePizzeriaApp) {
                      setPendingOperatorModalOrder(receipt);
                    }
                  }}
                  pauseBackgroundTimers={isEditingSelection}
                />
              </aside>
            </div>
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-zinc-200 bg-white mt-auto pb-20 lg:pb-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-zinc-500">
          <div className="space-y-1">
            <p className="font-display text-sm font-semibold text-zinc-900">{BRAND_NAME}</p>
            <p>
              {BRAND_ADDRESS} · Telefono e WhatsApp:{' '}
              <a href={`tel:+39${BRAND_PHONE}`} className="font-mono text-zinc-800 hover:underline">
                {BRAND_PHONE}
              </a>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <button
              type="button"
              onClick={() => {
                setSubRegistryView(null);
                setManagerTab('registro');
                setIsManagerOpen(true);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="hover:text-zinc-900 transition-colors"
            >
              Registro Comande
            </button>
            <button
              type="button"
              onClick={() => {
                setIsManagerOpen(false);
                setSubRegistryView('pizzeria');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="hover:text-zinc-900 transition-colors"
            >
              Sottoregistro Pizzeria
            </button>
            <button
              type="button"
              onClick={() => {
                setIsManagerOpen(false);
                setSubRegistryView('fritti');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="hover:text-zinc-900 transition-colors"
            >
              Sottoregistro Fritti
            </button>
            <button
              type="button"
              onClick={() => setIsQrOpen(true)}
              className="hover:text-zinc-900 transition-colors"
            >
              Condividi QR Code
            </button>
            <button
              type="button"
              onClick={() => setIsAssistantOpen(true)}
              className="hover:text-zinc-900 transition-colors"
            >
              Assistente Chef AI
            </button>
            <button
              type="button"
              onClick={() => {
                setSubRegistryView(null);
                setManagerTab('listino');
                setIsManagerOpen(true);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="hover:text-zinc-900 transition-colors"
            >
              Accesso Gestore
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile Compact Sticky Bottom Bar (<= 56px, well under 15% mobile viewport cap) */}
      {!isManagerOpen && subRegistryView === null && (cartCount > 0 || latestReceipt !== null) && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-zinc-200 px-4 py-2.5 shadow-lg">
          <button
            type="button"
            onClick={() => setIsMobileCartOpen(true)}
            className="w-full h-11 px-4 rounded-lg bg-red-700 hover:bg-red-800 text-white text-sm font-semibold flex items-center justify-between gap-3 transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 shrink-0" />
              <span>
                {latestReceipt
                  ? latestReceipt.status === 'completata'
                    ? `Comanda #${latestReceipt.orderNumber} · Completata`
                    : `Comanda #${latestReceipt.orderNumber}`
                  : `Vedi Comanda (${cartCount})`}
              </span>
            </span>
            <span className="font-mono tabular-nums">
              {latestReceipt ? formatEuro(latestReceipt.total) : formatEuro(cartTotal)}
            </span>
          </button>
        </div>
      )}

      {/* Mobile Cart Slide-Over Drawer */}
      {isMobileCartOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-zinc-950/50 backdrop-blur-[2px] flex items-end justify-center"
          role="dialog"
          aria-modal="true"
          aria-label="Comanda mobile"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsMobileCartOpen(false);
          }}
        >
          <div className="w-full max-h-[88vh] overflow-y-auto rounded-t-xl bg-white">
            <CartPanel
              items={cartItems}
              orders={orders}
              kitchenNotes={kitchenNotes}
              onChangeKitchenNotes={setKitchenNotes}
              onUpdateQuantity={handleUpdateQuantity}
              onRemoveItem={handleRemoveCartItem}
              onClearCart={handleClearCart}
              onSubmitOrder={handleSubmitOrder}
              latestReceipt={latestReceipt}
              onResetReceipt={() => {
                setLatestReceiptId(null);
                setIsMobileCartOpen(false);
              }}
              autoGoToCassa={Boolean(
                !isQrOrderMode && onComandaClosedToCassa && !isStandalonePizzeriaApp
              )}
              isQrOrderMode={isQrOrderMode}
              onRequestQrPasswordConfirm={(details, onConfirmedReset) => {
                setIsMobileCartOpen(false);
                setQrPasswordInput('');
                setQrPasswordError('');
                setShowQrPassword(false);
                setPendingQrSubmission({ details, onConfirmedReset });
              }}
              onAfterPrintComanda={(receipt) => {
                if (!isQrOrderMode && onComandaClosedToCassa && !isStandalonePizzeriaApp) {
                  setIsMobileCartOpen(false);
                  setPendingOperatorModalOrder(receipt);
                }
              }}
              onPrintComandaRawBt={
                !isQrOrderMode ? dispatchOrderViaRawBt : undefined
              }
              onRequestSendToCassa={(receipt) => {
                if (!isQrOrderMode && onComandaClosedToCassa && !isStandalonePizzeriaApp) {
                  setIsMobileCartOpen(false);
                  setPendingOperatorModalOrder(receipt);
                }
              }}
              pauseBackgroundTimers={isEditingSelection}
              isDrawer
              onCloseDrawer={() => setIsMobileCartOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Pizza & Teglia Customization Modal */}
      <PizzaModal
        item={activeModalItem}
        tegliaOptions={tegliaOptions}
        extraToppings={extraToppings}
        panzerottoExtras={panzerottoExtras}
        onClose={() => setActiveModalItem(null)}
        onAddToCart={handleAddToCart}
      />

      {/* Gemini Chef & Sommelier Multi-Turn Chat Drawer */}
      <ChefAssistantDrawer
        isOpen={isAssistantOpen}
        onClose={() => setIsAssistantOpen(false)}
        visibleMenu={visibleMenu}
      />

      {/* Shareable QR Code Modal */}
      <QrShareModal
        isOpen={isQrOpen}
        onClose={() => setIsQrOpen(false)}
      />

      {/* Order Edit / Quick Create Modal */}
      <OrderEditorModal
        isOpen={orderEditorState.isOpen}
        order={orderEditorState.order}
        menuItems={menuItems}
        extraToppings={extraToppings}
        panzerottoExtras={panzerottoExtras}
        hidePrices={subRegistryView !== null && !isManagerOpen}
        onClose={() => setOrderEditorState({ isOpen: false, order: null })}
        onSaveOrder={handleSaveOrderFromEditor}
      />

      {/* Operator Picker Modal after printing and before returning to Cassa */}
      {pendingOperatorModalOrder && (
        <div
          className="fixed inset-0 z-[70] bg-zinc-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="operator-choice-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setPendingOperatorModalOrder(null);
            }
          }}
        >
          <div className="bg-white border border-zinc-200 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200 bg-zinc-50 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-orange-100 text-orange-800 flex items-center justify-center shrink-0 mt-0.5">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-[11px] font-mono font-semibold text-zinc-500">
                    Comanda #{pendingOperatorModalOrder.orderNumber} ·{' '}
                    {formatEuro(pendingOperatorModalOrder.total)}
                  </p>
                  <h3
                    id="operator-choice-title"
                    className="font-display text-lg font-bold text-zinc-900 leading-snug"
                  >
                    A quale operatore aggiungere lo scontrino?
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingOperatorModalOrder(null)}
                aria-label="Chiudi e resta nel listino"
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-200/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-xs text-zinc-700 space-y-1">
                <div className="flex items-center justify-between gap-2 font-semibold text-zinc-900">
                  <span>
                    {pendingOperatorModalOrder.deliveryMode === 'tavolo'
                      ? pendingOperatorModalOrder.tableNumber
                        ? `Tavolo n. ${pendingOperatorModalOrder.tableNumber}`
                        : 'Tavolo'
                      : 'Asporto'}
                    {pendingOperatorModalOrder.customerName
                      ? ` · ${pendingOperatorModalOrder.customerName}`
                      : ''}
                  </span>
                  <span className="font-mono tabular-nums">
                    {pendingOperatorModalOrder.items.reduce(
                      (s, it) => s + it.quantity,
                      0
                    )}{' '}
                    art.
                  </span>
                </div>
                {(pendingOperatorModalOrder.pickupDate ||
                  pendingOperatorModalOrder.pickupTime) && (
                  <p className="font-mono text-[11px] text-zinc-600">
                    {[
                      pendingOperatorModalOrder.pickupDate,
                      pendingOperatorModalOrder.pickupTime
                        ? pendingOperatorModalOrder.pickupTime.toUpperCase() ===
                          'SUBITO'
                          ? 'SUBITO'
                          : `ore ${pendingOperatorModalOrder.pickupTime}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const orderToSend = pendingOperatorModalOrder;
                    setPendingOperatorModalOrder(null);
                    setIsManagerOpen(false);
                    setSubRegistryView(null);
                    onComandaClosedToCassa?.(orderToSend, {
                      autoPrint: false,
                      targetStation: 1,
                    });
                  }}
                  className="flex flex-col items-center justify-center gap-1 py-3.5 px-4 rounded-xl bg-orange-700 hover:bg-orange-800 text-white font-semibold transition-colors shadow-sm cursor-pointer"
                >
                  <span className="text-sm font-bold">Operatore 1</span>
                  <span className="text-[11px] text-orange-100 font-medium">
                    Aggiungi a Scontrino 1
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const orderToSend = pendingOperatorModalOrder;
                    setPendingOperatorModalOrder(null);
                    setIsManagerOpen(false);
                    setSubRegistryView(null);
                    onComandaClosedToCassa?.(orderToSend, {
                      autoPrint: false,
                      targetStation: 2,
                    });
                  }}
                  className="flex flex-col items-center justify-center gap-1 py-3.5 px-4 rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-semibold transition-colors shadow-sm cursor-pointer"
                >
                  <span className="text-sm font-bold">Operatore 2</span>
                  <span className="text-[11px] text-sky-100 font-medium">
                    Aggiungi a Scontrino 2
                  </span>
                </button>
              </div>

              {rawBtPrintStatus && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                    rawBtPrintStatus.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-amber-300 bg-amber-50 text-amber-950'
                  }`}
                >
                  {rawBtPrintStatus.text}
                </div>
              )}

              <div className="pt-2 border-t border-zinc-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      dispatchOrderViaRawBt(pendingOperatorModalOrder)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-800 transition-colors"
                  >
                    <Printer className="w-3.5 h-3.5 shrink-0" />
                    <span>Ristampa RawBT</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPendingOperatorModalOrder(null)}
                    className="px-3 py-2 rounded-lg text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 transition-colors"
                  >
                    Resta nel Listino
                  </button>
                </div>

                {rawBtPrintStatus?.showFallbacks && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handlePrintHistoricalOrder(pendingOperatorModalOrder)
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-[11px] font-medium text-zinc-700 transition-colors"
                    >
                      <Printer className="w-3 h-3 shrink-0" />
                      <span>Stampa Sistema</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleDownloadOrderThermalPng(
                          pendingOperatorModalOrder
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-[11px] font-medium text-zinc-700 transition-colors"
                    >
                      <Download className="w-3 h-3 shrink-0" />
                      <span>Scarica PNG 80mm</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Password Modal for QR Code Comande (saves directly to Registro Comande, NOT to Cassa scontrino) */}
      {pendingQrSubmission && (
        <div
          className="fixed inset-0 z-[75] bg-zinc-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-password-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setPendingQrSubmission(null);
              setQrPasswordInput('');
              setQrPasswordError('');
              setShowQrPassword(false);
            }
          }}
        >
          <div className="bg-white border border-zinc-200 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200 bg-zinc-50 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-red-100 text-red-700 flex items-center justify-center shrink-0 mt-0.5">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-[11px] font-mono font-semibold text-zinc-500">
                    Comanda tramite QR Code
                  </p>
                  <h3
                    id="qr-password-title"
                    className="font-display text-lg font-bold text-zinc-900 leading-snug"
                  >
                    Inserisci password comanda
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPendingQrSubmission(null);
                  setQrPasswordInput('');
                  setQrPasswordError('');
                  setShowQrPassword(false);
                }}
                aria-label="Annulla conferma comanda QR"
                className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-200/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmQrPasswordSubmit} className="p-5 space-y-4">
              <p className="text-xs text-zinc-600 leading-relaxed">
                Inserisci la password per confermare la comanda: verrà salvata direttamente nel <strong>Registro Comande</strong> senza essere inserita nello scontrino di cassa.
              </p>

              <div className="space-y-1.5">
                <label
                  htmlFor="qr-order-password"
                  className="block text-xs font-semibold text-zinc-800"
                >
                  Password di conferma
                </label>
                <div className="relative">
                  <input
                    id="qr-order-password"
                    type={showQrPassword ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={8}
                    value={qrPasswordInput}
                    onChange={(e) => {
                      setQrPasswordInput(e.target.value);
                      setQrPasswordError('');
                    }}
                    placeholder="••••"
                    autoFocus
                    className="w-full rounded-lg border border-zinc-300 bg-white px-4 py-3 pr-11 text-center font-mono text-xl tracking-[0.4em] text-zinc-900 focus:border-red-700 focus:outline-none focus:ring-1 focus:ring-red-700"
                  />
                  <button
                    type="button"
                    onClick={() => setShowQrPassword((v) => !v)}
                    aria-label={
                      showQrPassword ? 'Nascondi password' : 'Mostra password'
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
                  >
                    {showQrPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {qrPasswordError && (
                <p className="text-xs text-red-700 font-medium" role="alert">
                  {qrPasswordError}
                </p>
              )}

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setPendingQrSubmission(null);
                    setQrPasswordInput('');
                    setQrPasswordError('');
                    setShowQrPassword(false);
                  }}
                  className="flex-1 py-2.5 px-4 rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 hover:bg-zinc-50 transition-colors"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 px-4 rounded-lg bg-red-700 hover:bg-red-800 text-white text-sm font-semibold transition-colors"
                >
                  Conferma Comanda
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>

    {/* Dedicated Print-Only Receipt Root */}
    {(() => {
      const printableReceipt = printTargetReceipt ?? latestReceipt;
      if (!printableReceipt) return null;
      return (
        <div className="print-root hidden">
          <div className="text-center mb-2">
            <div className="font-bold text-sm">{BRAND_NAME}</div>
            <div>{BRAND_ADDRESS}</div>
            <div>Tel / WhatsApp: {BRAND_PHONE}</div>
          </div>
          <div className="border-t border-dashed border-black my-2" />
          <div>
            <strong>COMANDA #{printableReceipt.orderNumber}</strong> · {printableReceipt.timestamp}
          </div>
          {printableReceipt.status === 'completata' && (
            <div>
              <strong>STATO: COMPLETATA</strong>
            </div>
          )}
          <div>
            Servizio:{' '}
            <strong>
              {printableReceipt.deliveryMode === 'tavolo'
                ? printableReceipt.tableNumber
                  ? `Tavolo n. ${printableReceipt.tableNumber}`
                  : 'Tavolo'
                : 'Asporto'}
            </strong>
          </div>
          {(printableReceipt.pickupDate || printableReceipt.pickupTime) && (
            <div>
              <strong>
                RITIRO:{' '}
                {[
                  printableReceipt.pickupDate,
                  printableReceipt.pickupTime
                    ? printableReceipt.pickupTime.toUpperCase() === 'SUBITO'
                      ? 'SUBITO'
                      : `ore ${printableReceipt.pickupTime}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </strong>
            </div>
          )}
          {printableReceipt.customerName && <div>Cliente: {printableReceipt.customerName}</div>}
          {printableReceipt.customerPhone && <div>Tel: {printableReceipt.customerPhone}</div>}
          <div className="border-t border-dashed border-black my-2" />
          {printableReceipt.items.map((item) => (
            <div key={item.cartItemId} className="mb-1.5">
              <div className="flex justify-between gap-2">
                <strong>
                  {item.quantity}× {item.menuItem.name}
                  {item.variantLabel ? ` (${item.variantLabel})` : ''}
                </strong>
                <span>{formatEuro(item.unitPrice * item.quantity)}</span>
              </div>
              {item.dough && <div className="pl-2.5 text-[11px]">{item.dough.name}</div>}
              {item.removedIngredients && item.removedIngredients.length > 0 && (
                <div className="ml-2 my-0.5 px-1.5 py-0.5 border border-black font-bold text-[11px] uppercase inline-block">
                  SENZA: {item.removedIngredients.join(', ')}
                </div>
              )}
              {item.extras.length > 0 && (
                <div className="pl-2 text-xs font-bold uppercase mt-0.5">
                  + AGGIUNTE: {item.extras.map((e) => e.name.toUpperCase()).join(', ')}
                </div>
              )}
              {item.itemNote && (
                <div className="pl-2.5 text-[11px] italic">
                  Nota: {item.itemNote}
                </div>
              )}
            </div>
          ))}
          <div className="border-t border-dashed border-black my-2" />
          <div className="flex justify-between">
            <span>Subtotale</span>
            <span>{formatEuro(printableReceipt.subtotal)}</span>
          </div>
          {printableReceipt.deliveryFee > 0 && (
            <div className="flex justify-between">
              <span>Consegna</span>
              <span>{formatEuro(printableReceipt.deliveryFee)}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-sm mt-1">
            <span>TOTALE</span>
            <span>{formatEuro(printableReceipt.total)}</span>
          </div>
          {printableReceipt.kitchenNotes && (
            <>
              <div className="border-t border-dashed border-black my-2" />
              <div>
                <strong>NOTE CUCINA:</strong> {printableReceipt.kitchenNotes}
              </div>
            </>
          )}
          <div className="border-t border-dashed border-black my-2" />
          <div className="text-center pt-1 flex flex-col items-center">
            <OrderBarcode
              orderNumber={printableReceipt.orderNumber}
              total={printableReceipt.total}
              subtotal={printableReceipt.subtotal}
              compact
            />
            {printableReceipt.status !== 'annullata' && (
              <LoyaltyQrBlock
                token={printableReceipt.loyaltyQrToken}
                totalAmount={printableReceipt.total}
                sourceType="comanda"
                docNumber={`#${printableReceipt.orderNumber}`}
                compact
                thermalPrint
                disableSync
              />
            )}
          </div>
        </div>
      );
    })()}
      {qrSyncError?.status === 'error' && (
        <div
          role="alert"
          className="print:hidden fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-lg z-50 rounded-xl border border-red-700 bg-red-600 text-white shadow-xl px-4 py-3 text-xs flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-bold">
                Errore salvataggio QR su supabasePunti (qr_tokens)
              </p>
              <p className="text-red-100 break-words mt-0.5">
                {qrSyncError.error}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                void syncQrTokenToSupabasePunti({
                  token: qrSyncError.token,
                  points: qrSyncError.points ?? 1,
                  totalEur: qrSyncError.totalEur ?? LOYALTY_THRESHOLD_EUR,
                  sourceType: qrSyncError.sourceType ?? 'comanda',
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
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
