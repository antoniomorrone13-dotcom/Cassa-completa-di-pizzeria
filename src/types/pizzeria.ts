export type MenuCategory =
  | 'Fritti'
  | 'Teglie Focaccia'
  | 'Focaccia Ripiena'
  | 'Antipasti/Fritti'
  | 'Pizze Classiche'
  | 'Pizze Speciali'
  | 'Calzoni'
  | 'Bevande'
  | 'Dolci';

export type AllergenCode = 'G' | 'L' | 'U' | 'F' | 'P' | 'S';

export type DoughId = 'classico' | 'integrale' | 'senza_glutine';

export interface DoughOption {
  id: DoughId;
  name: string;
  description: string;
  priceDelta: number;
}

export interface ExtraTopping {
  id: string;
  name: string;
  price: number;
  allergens: AllergenCode[];
}

export interface MenuVariant {
  id: string;
  label: string;
  price: number;
}

export type ArtworkMotif =
  | 'antipasto'
  | 'teglia'
  | 'classica'
  | 'speciale'
  | 'calzone'
  | 'bevanda'
  | 'dolce';

export interface MenuItem {
  id: string;
  name: string;
  category: MenuCategory;
  description: string;
  baseIngredients?: string[];
  price: number;
  priceUnit?: 'pz' | 'kg';
  variants?: MenuVariant[];
  allergens: AllergenCode[];
  customizable: boolean;
  showDough?: boolean;
  extraGroup?: 'pizza' | 'panzerotto' | 'none';
  requiresNextDayBooking?: boolean;
  eveningWindowOnly?: boolean;
  hidden?: boolean;
  image?: string;
  motif?: ArtworkMotif;
  highlight?: string;
}

export interface CartItem {
  cartItemId: string;
  menuItem: MenuItem;
  quantity: number;
  variantLabel?: string;
  dough?: DoughOption;
  removedIngredients: string[];
  extras: ExtraTopping[];
  itemNote?: string;
  unitPrice: number;
}

export type DeliveryMode = 'tavolo' | 'asporto';

export type OrderStatus = 'nuova' | 'in_preparazione' | 'completata' | 'annullata';

export type OrderStation = 'pizzeria' | 'friggitrice';

export interface OrderReceipt {
  id: string;
  orderNumber: string;
  createdAtIso: string;
  dateLabel: string;
  timestamp: string;
  status: OrderStatus;
  orderSource?: 'qr' | 'listino' | 'cassa';
  stationStatuses?: Partial<Record<OrderStation, OrderStatus>>;
  removedStations?: OrderStation[];
  stationContext?: {
    station: OrderStation;
    stationTotal: number;
    hasOtherStationItems: boolean;
  };
  items: CartItem[];
  deliveryMode: DeliveryMode | 'domicilio';
  tableNumber?: number;
  deliveryFee: number;
  pickupDate?: string;
  pickupDateIso?: string;
  pickupTime?: string;
  sameDayCallRequired?: boolean;
  kitchenNotes: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  subtotal: number;
  total: number;
  loyaltyQrToken?: string;
  loyaltyPoints?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  modelUsed?: string;
  highThinking?: boolean;
  timestamp: string;
}
