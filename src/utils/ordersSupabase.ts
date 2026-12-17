import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { ExtraTopping, MenuItem, OrderReceipt } from '../types/pizzeria';

export const ORDERS_TABLE = 'orders';
export const MENU_CONFIG_ROW_ID = '00000000-0000-4000-8000-000000000001';

export interface MenuConfigRecord {
  menuItems: MenuItem[];
  heroImage: string;
  extraToppings?: ExtraTopping[];
  panzerottoExtras?: ExtraTopping[];
  updatedAt: number;
}

interface SupabaseOrderRow {
  id?: string | number;
  data?: unknown;
}

const rowIdToOrderId = new Map<string, string>();
const orderIdToRowId = new Map<string, string | number>();
let useGeneratedRowId = false;

function rememberRowMapping(
  rowId: string | number | undefined,
  orderId: string
): void {
  if (rowId === undefined || rowId === null || !orderId) return;
  rowIdToOrderId.set(String(rowId), orderId);
  orderIdToRowId.set(orderId, rowId);
}

function isRowIdTypeOrIdentityError(error: {
  code?: string;
  message?: string;
} | null): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  const msg = (error.message ?? '').toLowerCase();
  return (
    code === '22P02' ||
    code === '428C9' ||
    msg.includes('invalid input syntax') ||
    msg.includes('generated always')
  );
}

function formatSupabaseError(error: { code?: string; message?: string } | null): string {
  if (!error) return 'Errore sconosciuto durante la sincronizzazione con Supabase.';
  const code = error.code ?? '';
  const message = error.message ?? '';

  if (code === '42P01' || message.includes('relation "public.orders" does not exist')) {
    return 'Tabella "orders" non trovata su Supabase. Crea la tabella orders (id text primary key, data jsonb) con Realtime attivo.';
  }
  if (message.toLowerCase().includes('row-level security')) {
    return 'Permessi RLS mancanti sulla tabella "orders" di Supabase per consentire lettura e scrittura.';
  }
  if (code === '42501' || message.toLowerCase().includes('permission denied')) {
    return 'Permessi SQL (GRANT) mancanti sulla tabella "orders" di Supabase per il ruolo anon.';
  }
  return `Sincronizzazione ordini non riuscita: ${message || code}`;
}

function parseRawJsonData(rawData: unknown): Record<string, unknown> | null {
  let value = rawData;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

export function isMenuConfigRow(row: SupabaseOrderRow | null | undefined): boolean {
  if (!row || typeof row !== 'object') return false;
  if (String(row.id ?? '') === MENU_CONFIG_ROW_ID) return true;
  const parsed = parseRawJsonData(row.data);
  return parsed?.__recordType === 'menu_config';
}

export function parseMenuConfigRow(
  row: SupabaseOrderRow | null | undefined
): MenuConfigRecord | null {
  if (!isMenuConfigRow(row)) return null;
  const parsed = parseRawJsonData(row?.data);
  if (!parsed) return null;

  const menuItems = Array.isArray(parsed.menuItems)
    ? (parsed.menuItems as MenuItem[])
    : [];
  const heroImage =
    typeof parsed.heroImage === 'string' ? parsed.heroImage : '';
  const extraToppings = Array.isArray(parsed.extraToppings)
    ? (parsed.extraToppings as ExtraTopping[])
    : undefined;
  const panzerottoExtras = Array.isArray(parsed.panzerottoExtras)
    ? (parsed.panzerottoExtras as ExtraTopping[])
    : undefined;
  const updatedAt =
    typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
      ? parsed.updatedAt
      : 0;

  if (menuItems.length === 0 && !heroImage && !extraToppings && !panzerottoExtras) {
    return null;
  }
  return { menuItems, heroImage, extraToppings, panzerottoExtras, updatedAt };
}

export function sanitizeOrderForSupabase(order: OrderReceipt): OrderReceipt {
  const compactItems = order.items.map((item) => {
    const { image: _omittedImage, ...restMenuItem } = item.menuItem;
    return {
      ...item,
      menuItem: restMenuItem,
    };
  });

  return JSON.parse(
    JSON.stringify({
      ...order,
      items: compactItems,
    })
  ) as OrderReceipt;
}

function getOrderCreatedTimestamp(order: OrderReceipt): number {
  const parsedIso = Date.parse(order.createdAtIso ?? '');
  if (!Number.isNaN(parsedIso)) return parsedIso;

  const match = /^ord-(\d+)/.exec(order.id);
  if (match) {
    const ts = Number(match[1]);
    if (Number.isFinite(ts)) return ts;
  }
  return 0;
}

export function sortOrdersNewestFirst(orders: OrderReceipt[]): OrderReceipt[] {
  return [...orders].sort(
    (a, b) => getOrderCreatedTimestamp(b) - getOrderCreatedTimestamp(a)
  );
}

export function parseOrderRow(row: SupabaseOrderRow | null | undefined): OrderReceipt | null {
  if (!row || typeof row !== 'object' || isMenuConfigRow(row)) return null;

  const candidateObj = parseRawJsonData(row.data);
  if (!candidateObj) {
    return null;
  }
  if (
    typeof candidateObj.__recordType === 'string' &&
    candidateObj.__recordType !== 'order'
  ) {
    return null;
  }

  const candidate = candidateObj as Partial<OrderReceipt>;
  const dataId =
    typeof candidate.id === 'string' && candidate.id.trim().length > 0
      ? candidate.id
      : '';
  const rowId =
    row.id !== undefined && row.id !== null && String(row.id).trim().length > 0
      ? String(row.id)
      : '';
  const resolvedId = dataId || rowId;

  if (!resolvedId) return null;

  rememberRowMapping(row.id, resolvedId);

  return {
    ...(candidate as OrderReceipt),
    id: resolvedId,
    items: Array.isArray(candidate.items) ? candidate.items : [],
    kitchenNotes: typeof candidate.kitchenNotes === 'string' ? candidate.kitchenNotes : '',
    customerName: typeof candidate.customerName === 'string' ? candidate.customerName : '',
    customerPhone: typeof candidate.customerPhone === 'string' ? candidate.customerPhone : '',
    customerAddress: typeof candidate.customerAddress === 'string' ? candidate.customerAddress : '',
    deliveryFee: typeof candidate.deliveryFee === 'number' ? candidate.deliveryFee : 0,
    subtotal: typeof candidate.subtotal === 'number' ? candidate.subtotal : 0,
    total: typeof candidate.total === 'number' ? candidate.total : 0,
    status: candidate.status ?? 'nuova',
  };
}

export async function fetchOrdersFromSupabase(): Promise<{
  orders: OrderReceipt[];
  menuConfig: MenuConfigRecord | null;
  error: string | null;
}> {
  const { data, error } = await supabase
    .from(ORDERS_TABLE)
    .select('id, data');

  if (error) {
    return {
      orders: [],
      menuConfig: null,
      error: formatSupabaseError(error),
    };
  }

  const parsed: OrderReceipt[] = [];
  let menuConfig: MenuConfigRecord | null = null;

  for (const row of (data ?? []) as SupabaseOrderRow[]) {
    if (isMenuConfigRow(row)) {
      const cfg = parseMenuConfigRow(row);
      if (cfg && (!menuConfig || cfg.updatedAt >= menuConfig.updatedAt)) {
        menuConfig = cfg;
      }
      continue;
    }
    const order = parseOrderRow(row);
    if (order) parsed.push(order);
  }

  return {
    orders: sortOrdersNewestFirst(parsed),
    menuConfig,
    error: null,
  };
}

export async function upsertMenuConfigInSupabase(
  config: MenuConfigRecord
): Promise<string | null> {
  const cleanPayload = JSON.parse(
    JSON.stringify({
      __recordType: 'menu_config',
      version: 1,
      updatedAt: config.updatedAt,
      menuItems: config.menuItems,
      heroImage: config.heroImage,
      ...(config.extraToppings ? { extraToppings: config.extraToppings } : {}),
      ...(config.panzerottoExtras ? { panzerottoExtras: config.panzerottoExtras } : {}),
    })
  ) as Record<string, unknown>;

  if (!useGeneratedRowId) {
    const { error } = await supabase
      .from(ORDERS_TABLE)
      .upsert(
        { id: MENU_CONFIG_ROW_ID, data: cleanPayload },
        { onConflict: 'id' }
      );

    if (!isRowIdTypeOrIdentityError(error)) {
      return error ? formatSupabaseError(error) : null;
    }
    useGeneratedRowId = true;
  }

  const { data: existingRows, error: selectError } = await supabase
    .from(ORDERS_TABLE)
    .select('id')
    .filter('data->>__recordType', 'eq', 'menu_config')
    .limit(1);

  if (selectError) {
    return formatSupabaseError(selectError);
  }

  const existingId = (existingRows as SupabaseOrderRow[] | null)?.[0]?.id;
  if (existingId !== undefined && existingId !== null) {
    const { error } = await supabase
      .from(ORDERS_TABLE)
      .update({ data: cleanPayload })
      .eq('id', existingId);
    return error ? formatSupabaseError(error) : null;
  }

  const { error: insertError } = await supabase
    .from(ORDERS_TABLE)
    .insert({ data: cleanPayload });

  return insertError ? formatSupabaseError(insertError) : null;
}

async function upsertWithGeneratedRowId(
  payload: OrderReceipt
): Promise<string | null> {
  const knownRowId = orderIdToRowId.get(payload.id);
  if (knownRowId !== undefined) {
    const { error } = await supabase
      .from(ORDERS_TABLE)
      .update({ data: payload })
      .eq('id', knownRowId);
    return error ? formatSupabaseError(error) : null;
  }

  const { data: existingRows, error: selectError } = await supabase
    .from(ORDERS_TABLE)
    .select('id')
    .filter('data->>id', 'eq', payload.id)
    .limit(1);

  if (selectError) {
    return formatSupabaseError(selectError);
  }

  const existingId = (existingRows as SupabaseOrderRow[] | null)?.[0]?.id;
  if (existingId !== undefined && existingId !== null) {
    rememberRowMapping(existingId, payload.id);
    const { error } = await supabase
      .from(ORDERS_TABLE)
      .update({ data: payload })
      .eq('id', existingId);
    return error ? formatSupabaseError(error) : null;
  }

  const { data: insertedRows, error: insertError } = await supabase
    .from(ORDERS_TABLE)
    .insert({ data: payload })
    .select('id');

  if (insertError) {
    return formatSupabaseError(insertError);
  }

  const insertedId = (insertedRows as SupabaseOrderRow[] | null)?.[0]?.id;
  rememberRowMapping(insertedId, payload.id);
  return null;
}

export async function upsertOrderInSupabase(
  order: OrderReceipt
): Promise<string | null> {
  const payload = sanitizeOrderForSupabase(order);

  if (useGeneratedRowId) {
    return upsertWithGeneratedRowId(payload);
  }

  const { error } = await supabase
    .from(ORDERS_TABLE)
    .upsert({ id: payload.id, data: payload }, { onConflict: 'id' });

  if (isRowIdTypeOrIdentityError(error)) {
    useGeneratedRowId = true;
    return upsertWithGeneratedRowId(payload);
  }

  if (!error) {
    rememberRowMapping(payload.id, payload.id);
  }

  return error ? formatSupabaseError(error) : null;
}

export async function upsertOrdersBatchInSupabase(
  orders: OrderReceipt[]
): Promise<string | null> {
  if (orders.length === 0) return null;

  if (useGeneratedRowId) {
    for (const order of orders) {
      const err = await upsertWithGeneratedRowId(sanitizeOrderForSupabase(order));
      if (err) return err;
    }
    return null;
  }

  const rows = orders.map((order) => {
    const payload = sanitizeOrderForSupabase(order);
    return { id: payload.id, data: payload };
  });

  const { error } = await supabase
    .from(ORDERS_TABLE)
    .upsert(rows, { onConflict: 'id' });

  if (isRowIdTypeOrIdentityError(error)) {
    useGeneratedRowId = true;
    for (const row of rows) {
      const err = await upsertWithGeneratedRowId(row.data);
      if (err) return err;
    }
    return null;
  }

  return error ? formatSupabaseError(error) : null;
}

export async function deleteOrderInSupabase(
  orderId: string
): Promise<string | null> {
  const knownRowId = orderIdToRowId.get(orderId);
  if (useGeneratedRowId || (knownRowId !== undefined && String(knownRowId) !== orderId)) {
    const query =
      knownRowId !== undefined
        ? supabase.from(ORDERS_TABLE).delete().eq('id', knownRowId)
        : supabase.from(ORDERS_TABLE).delete().filter('data->>id', 'eq', orderId);
    const { error } = await query;
    return error ? formatSupabaseError(error) : null;
  }

  const { error } = await supabase
    .from(ORDERS_TABLE)
    .delete()
    .eq('id', orderId);

  if (isRowIdTypeOrIdentityError(error)) {
    useGeneratedRowId = true;
    const { error: fallbackError } = await supabase
      .from(ORDERS_TABLE)
      .delete()
      .filter('data->>id', 'eq', orderId);
    return fallbackError ? formatSupabaseError(fallbackError) : null;
  }

  return error ? formatSupabaseError(error) : null;
}

export async function deleteOrdersInSupabase(
  orderIds: string[]
): Promise<string | null> {
  if (orderIds.length === 0) return null;

  if (useGeneratedRowId) {
    for (const orderId of orderIds) {
      const err = await deleteOrderInSupabase(orderId);
      if (err) return err;
    }
    return null;
  }

  const { error } = await supabase
    .from(ORDERS_TABLE)
    .delete()
    .in('id', orderIds);

  if (isRowIdTypeOrIdentityError(error)) {
    useGeneratedRowId = true;
    for (const orderId of orderIds) {
      const err = await deleteOrderInSupabase(orderId);
      if (err) return err;
    }
    return null;
  }

  return error ? formatSupabaseError(error) : null;
}

export function subscribeOrdersRealtime({
  onUpsert,
  onMenuConfigUpsert,
  onDelete,
  onError,
}: {
  onUpsert: (order: OrderReceipt) => void;
  onMenuConfigUpsert?: (config: MenuConfigRecord) => void;
  onDelete: (orderId: string) => void;
  onError?: (message: string) => void;
}): () => void {
  const channelId = `orders-realtime-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const channel = supabase
    .channel(channelId)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: ORDERS_TABLE,
      },
      (payload: RealtimePostgresChangesPayload<SupabaseOrderRow>) => {
        if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
          const nextRow = payload.new as SupabaseOrderRow;
          if (isMenuConfigRow(nextRow)) {
            const cfg = parseMenuConfigRow(nextRow);
            if (cfg) {
              onMenuConfigUpsert?.(cfg);
            }
            return;
          }
          const parsed = parseOrderRow(nextRow);
          if (parsed) {
            onUpsert(parsed);
          }
          return;
        }

        if (payload.eventType === 'DELETE') {
          const oldRow = payload.old as SupabaseOrderRow | null;
          if (oldRow && oldRow.id !== undefined && oldRow.id !== null) {
            if (String(oldRow.id) === MENU_CONFIG_ROW_ID) return;
            const mappedId =
              rowIdToOrderId.get(String(oldRow.id)) ?? String(oldRow.id);
            rowIdToOrderId.delete(String(oldRow.id));
            orderIdToRowId.delete(mappedId);
            onDelete(mappedId);
          }
        }
      }
    )
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        onError?.(
          'Connessione Realtime con Supabase interrotta. Verifica che Realtime sia attivo sulla tabella "orders".'
        );
      }
    });

  return () => {
    void supabase.removeChannel(channel);
  };
}
