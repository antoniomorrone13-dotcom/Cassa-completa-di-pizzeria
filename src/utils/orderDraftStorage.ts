import type { CartItem, DeliveryMode } from '../types/pizzeria';

export const PIZZA_MODAL_DRAFTS_STORAGE_KEY = 'panificio_morrone_item_drafts_v1';
export const ORDER_EDITOR_DRAFTS_STORAGE_KEY = 'panificio_morrone_editor_item_drafts_v1';
export const CART_ITEMS_STORAGE_KEY = 'panificio_morrone_cart_items_v1';
export const KITCHEN_NOTES_STORAGE_KEY = 'panificio_morrone_kitchen_notes_v1';
export const CART_FORM_STORAGE_KEY = 'panificio_morrone_cart_form_v1';

export interface PizzaModalDraft {
  doughId?: string;
  variantId?: string | null;
  weightInput?: string;
  tegliaMode?: 'intera' | 'mista';
  secondHalfTegliaId?: string | null;
  removedIngredients: string[];
  selectedExtraIds: string[];
  quantity: number;
  itemNote: string;
}

export interface OrderEditorItemDraft {
  variantId?: string;
  weightGrams?: number;
  removedIngredients: string[];
  selectedExtraIds: string[];
  quantity: number;
  itemNote: string;
}

export interface CartFormDraft {
  serviceMode: DeliveryMode | null;
  isSubito: boolean;
  tableNumberInput: string;
  customerName: string;
  customerPhone: string;
  pickupDate: string;
  pickupTime: string;
  showLunchSlots: boolean;
  sameDayCallConfirmed: boolean;
}

function readDraftMap<T>(storageKey: string): Record<string, T> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, T>;
    }
    return {};
  } catch {
    return {};
  }
}

function writeDraftMap<T>(storageKey: string, map: Record<string, T>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadPizzaModalDraft(itemId: string): PizzaModalDraft | null {
  const map = readDraftMap<PizzaModalDraft>(PIZZA_MODAL_DRAFTS_STORAGE_KEY);
  return map[itemId] ?? null;
}

export function savePizzaModalDraft(itemId: string, draft: PizzaModalDraft): void {
  const map = readDraftMap<PizzaModalDraft>(PIZZA_MODAL_DRAFTS_STORAGE_KEY);
  map[itemId] = draft;
  writeDraftMap(PIZZA_MODAL_DRAFTS_STORAGE_KEY, map);
}

export function clearPizzaModalDraft(itemId: string): void {
  const map = readDraftMap<PizzaModalDraft>(PIZZA_MODAL_DRAFTS_STORAGE_KEY);
  if (itemId in map) {
    delete map[itemId];
    writeDraftMap(PIZZA_MODAL_DRAFTS_STORAGE_KEY, map);
  }
}

export function clearAllPizzaModalDrafts(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PIZZA_MODAL_DRAFTS_STORAGE_KEY);
  } catch {
    // Ignore storage errors gracefully
  }
}

export function loadOrderEditorItemDraft(itemId: string): OrderEditorItemDraft | null {
  const map = readDraftMap<OrderEditorItemDraft>(ORDER_EDITOR_DRAFTS_STORAGE_KEY);
  return map[itemId] ?? null;
}

export function saveOrderEditorItemDraft(
  itemId: string,
  draft: OrderEditorItemDraft
): void {
  const map = readDraftMap<OrderEditorItemDraft>(ORDER_EDITOR_DRAFTS_STORAGE_KEY);
  map[itemId] = draft;
  writeDraftMap(ORDER_EDITOR_DRAFTS_STORAGE_KEY, map);
}

export function clearOrderEditorItemDraft(itemId: string): void {
  const map = readDraftMap<OrderEditorItemDraft>(ORDER_EDITOR_DRAFTS_STORAGE_KEY);
  if (itemId in map) {
    delete map[itemId];
    writeDraftMap(ORDER_EDITOR_DRAFTS_STORAGE_KEY, map);
  }
}

export function clearAllOrderEditorItemDrafts(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ORDER_EDITOR_DRAFTS_STORAGE_KEY);
  } catch {
    // Ignore storage errors gracefully
  }
}

export function loadStoredCartItems(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CART_ITEMS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
  } catch {
    return [];
  }
}

export function saveStoredCartItems(items: CartItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(CART_ITEMS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(CART_ITEMS_STORAGE_KEY, JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadStoredKitchenNotes(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(KITCHEN_NOTES_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveStoredKitchenNotes(notes: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (!notes) {
      window.localStorage.removeItem(KITCHEN_NOTES_STORAGE_KEY);
    } else {
      window.localStorage.setItem(KITCHEN_NOTES_STORAGE_KEY, notes);
    }
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadStoredCartFormDraft(): CartFormDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CART_FORM_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as CartFormDraft;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveStoredCartFormDraft(draft: CartFormDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CART_FORM_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearAllOrderDraftStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PIZZA_MODAL_DRAFTS_STORAGE_KEY);
    window.localStorage.removeItem(CART_ITEMS_STORAGE_KEY);
    window.localStorage.removeItem(KITCHEN_NOTES_STORAGE_KEY);
    window.localStorage.removeItem(CART_FORM_STORAGE_KEY);
  } catch {
    // Ignore storage errors gracefully
  }
}
