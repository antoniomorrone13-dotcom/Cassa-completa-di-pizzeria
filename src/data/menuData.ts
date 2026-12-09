import type {
  AllergenCode,
  CartItem,
  DoughOption,
  ExtraTopping,
  MenuCategory,
  MenuItem,
  OrderReceipt,
  OrderStation,
  OrderStatus,
} from '../types/pizzeria';

export const MENU_STORAGE_KEY = 'panificio_morrone_menu_v8';
export const PREVIOUS_MENU_STORAGE_KEY = 'panificio_morrone_menu_v7';
export const HERO_STORAGE_KEY = 'panificio_morrone_hero_v1';
export const EXTRAS_STORAGE_KEY = 'panificio_morrone_extras_v1';
export const PANZEROTTO_EXTRAS_STORAGE_KEY = 'panificio_morrone_panz_extras_v1';
export const ORDERS_STORAGE_KEY = 'panificio_morrone_bookings_v2';
export const LEGACY_ORDERS_STORAGE_KEY = 'panificio_morrone_orders_v1';
export const LATEST_RECEIPT_ID_STORAGE_KEY = 'panificio_morrone_latest_receipt_id_v1';
export const QR_URL_STORAGE_KEY = 'panificio_morrone_qr_url_v1';
export const MANAGER_PIN = '1234';
export const QR_ORDER_PASSWORD = '0211';

export const APP_TITLE = 'Cassa + Pizzeria Morrone';
export const BRAND_NAME = 'Panificio Morrone Cosimo';
export const BRAND_ADDRESS = 'Via delle Sirene, 74020 Torre Ovo';
export const BRAND_PHONE = '3287212060';
export const PUBLIC_SHARED_URL =
  'https://ais-pre-kpyb75fyiyw2juqegaq6em-1017231016626.europe-west2.run.app';

export const HERO_IMAGE_URL =
  '/src/assets/images/hero_woodfire_pizza_1795864070477.jpg';

export const CATEGORIES: MenuCategory[] = [
  'Fritti',
  'Teglie Focaccia',
  'Focaccia Ripiena',
  'Pizze Classiche',
  'Pizze Speciali',
  'Calzoni',
  'Bevande',
  'Dolci',
];

export const MIN_WEIGHT_GRAMS = 250;
export const WEIGHT_STEP_GRAMS = 250;

export const WEIGHT_OPTIONS_GRAMS = [
  250, 500, 750, 1000, 1500, 2000,
] as const;

export function formatWeightLabel(grams: number): string {
  if (grams >= 1000) {
    const kg = grams / 1000;
    const formatted = Number.isInteger(kg)
      ? String(kg)
      : kg.toFixed(2).replace(/0$/, '').replace('.', ',');
    return `${formatted} kg`;
  }
  return `${grams} g`;
}

export const ALLERGEN_INFO: Record<
  AllergenCode,
  { code: AllergenCode; label: string; detail: string }
> = {
  G: { code: 'G', label: 'Glutine', detail: 'Cereali contenenti glutine' },
  L: { code: 'L', label: 'Lattosio', detail: 'Latte e derivati caseari' },
  U: { code: 'U', label: 'Uova', detail: 'Uova e prodotti a base di uova' },
  F: { code: 'F', label: 'Frutta a guscio', detail: 'Noci, pistacchi, pinoli' },
  P: { code: 'P', label: 'Pesce', detail: 'Pesce e prodotti ittici' },
  S: { code: 'S', label: 'Solfiti', detail: 'Anidride solforosa e solfiti' },
};

export const DOUGH_OPTIONS: DoughOption[] = [
  {
    id: 'classico',
    name: 'Impasto Classico',
    description: 'Farina Tipo 0 e 1, lunga maturazione',
    priceDelta: 0,
  },
];

export const EXTRA_TOPPINGS: ExtraTopping[] = [
  { id: 'extra_alici', name: 'ALICI', price: 1.5, allergens: ['P'] },
  { id: 'extra_capperi', name: 'CAPPERI', price: 0.5, allergens: [] },
  { id: 'extra_cipolla', name: 'CIPOLLA', price: 0.5, allergens: [] },
  { id: 'extra_funghi', name: 'FUNGHI CHAMPIGNON FRESCHI', price: 1.0, allergens: [] },
  { id: 'extra_melanzane_grigliate', name: 'MELANZANE GRIGLIATE', price: 1.5, allergens: [] },
  { id: 'extra_bufala', name: 'MOZZARELLA DI BUFALA', price: 2.0, allergens: ['L'] },
  { id: 'extra_senza_lattosio', name: 'MOZZARELLA SENZA LATTOSIO', price: 1.5, allergens: [] },
  { id: 'extra_olive', name: 'OLIVE', price: 1.0, allergens: [] },
  { id: 'extra_origano', name: 'ORIGANO', price: 0.5, allergens: [] },
  { id: 'extra_patatine', name: 'PATATINE', price: 1.5, allergens: [] },
  { id: 'extra_peperoni', name: 'PEPERONI', price: 1.0, allergens: [] },
  { id: 'extra_polpa_pomodoro', name: 'POLPA DI POMODORO', price: 1.0, allergens: [] },
  { id: 'extra_pomodori', name: 'POMODORI', price: 1.0, allergens: [] },
  { id: 'extra_cotto', name: 'PROSCIUTTO COTTO', price: 1.5, allergens: [] },
  { id: 'extra_crudo', name: 'PROSCIUTTO CRUDO', price: 2.0, allergens: [] },
  { id: 'extra_salame_dolce', name: 'SALAME DOLCE', price: 1.5, allergens: [] },
  { id: 'extra_salame_piccante', name: 'SALAME PICCANTE', price: 1.5, allergens: [] },
  { id: 'extra_tonno', name: 'TONNO', price: 1.5, allergens: ['P'] },
  { id: 'extra_wurstel', name: 'WURSTEL', price: 1.5, allergens: [] },
  { id: 'extra_zucchine_grigliate', name: 'ZUCCHINE GRIGLIATE', price: 1.5, allergens: [] },
];

export const PANZEROTTO_EXTRAS: ExtraTopping[] = [
  { id: 'panz_mortadella', name: 'MORTADELLA', price: 0.5, allergens: [] },
  { id: 'panz_prosciutto_cotto', name: 'PROSCIUTTO COTTO', price: 0.5, allergens: [] },
  { id: 'panz_salame_dolce', name: 'SALAME DOLCE', price: 0.5, allergens: [] },
  { id: 'panz_salame_piccante', name: 'SALAME PICCANTE', price: 0.5, allergens: [] },
];

export function mergeExtraToppingsWithDefaults(
  saved: ExtraTopping[],
  defaults: ExtraTopping[]
): ExtraTopping[] {
  const byId = new Map<string, ExtraTopping>();
  for (const item of defaults) {
    byId.set(item.id, item);
  }
  for (const item of saved) {
    if (!item || typeof item.id !== 'string' || typeof item.name !== 'string') continue;
    const base = byId.get(item.id);
    const normalizedPrice =
      typeof item.price === 'number' && Number.isFinite(item.price) && item.price >= 0
        ? Math.round(item.price * 100) / 100
        : base?.price ?? 0;
    byId.set(item.id, {
      id: item.id,
      name: item.name,
      price: normalizedPrice,
      allergens: Array.isArray(item.allergens) ? item.allergens : base?.allergens ?? [],
    });
  }
  return Array.from(byId.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'it', { sensitivity: 'base' })
  );
}

export const INITIAL_MENU_ITEMS: MenuItem[] = [
  {
    id: 'fritto-panzerotto-fritto',
    name: 'Panzerotto Fritto',
    category: 'Fritti',
    description: 'Classico panzerotto dorato fritto ripieno di pomodoro e mozzarella · Prenotabile 19:00–23:00 (max 20 panzerotti ogni 15 min).',
    baseIngredients: ['Pomodoro', 'Mozzarella'],
    price: 3.0,
    allergens: ['G', 'L'],
    customizable: true,
    showDough: false,
    extraGroup: 'panzerotto',
    eveningWindowOnly: true,
    image: '/src/assets/images/fritto_panzerotto_pugliese_1795941035950.jpg',
    motif: 'calzone',
    highlight: '19:00–23:00 · Max 20/15 min',
  },
  {
    id: 'fritto-panzerotto-forno',
    name: 'Panzerotto al Forno',
    category: 'Fritti',
    description: 'Panzerotto cotto al forno con pomodoro e mozzarella filante · Prenotabile 19:00–23:00 (max 20 panzerotti ogni 15 min).',
    baseIngredients: ['Pomodoro', 'Mozzarella'],
    price: 3.5,
    allergens: ['G', 'L'],
    customizable: true,
    showDough: false,
    extraGroup: 'panzerotto',
    eveningWindowOnly: true,
    image: '/src/assets/images/fritto_panzerotto_pugliese_1795941035950.jpg',
    motif: 'calzone',
    highlight: '19:00–23:00 · Max 20/15 min',
  },
  {
    id: 'fritto-panzerotto-vuoto',
    name: 'Panzerotto Vuoto',
    category: 'Fritti',
    description: 'Pasta di panzerotto fritta vuota, personalizzabile con aggiunte · Prenotabile 19:00–23:00 (max 20 panzerotti ogni 15 min).',
    baseIngredients: [],
    price: 1.5,
    allergens: ['G'],
    customizable: true,
    showDough: false,
    extraGroup: 'panzerotto',
    eveningWindowOnly: true,
    image: '/src/assets/images/fritto_panzerotto_pugliese_1795941035950.jpg',
    motif: 'calzone',
    highlight: '19:00–23:00 · Max 20/15 min',
  },
  {
    id: 'fritto-panzerotto-rosso',
    name: 'Panzerotto Rosso',
    category: 'Fritti',
    description: 'Panzerotto fritto con salsa di pomodoro, senza mozzarella · Prenotabile 19:00–23:00 (max 20 panzerotti ogni 15 min).',
    baseIngredients: ['Pomodoro'],
    price: 2.0,
    allergens: ['G'],
    customizable: true,
    showDough: false,
    extraGroup: 'panzerotto',
    eveningWindowOnly: true,
    image: '/src/assets/images/fritto_panzerotto_pugliese_1795941035950.jpg',
    motif: 'calzone',
    highlight: '19:00–23:00 · Senza lattosio',
  },
  {
    id: 'fritto-patatine',
    name: 'Patatine Fritte',
    category: 'Fritti',
    description: 'Patatine fritte croccanti Piccola (€ 3,00) o Grande (€ 5,00) · Prenotabile 19:00–23:00.',
    price: 3.0,
    variants: [
      { id: 'piccola', label: 'Piccola', price: 3.0 },
      { id: 'grande', label: 'Grande', price: 5.0 },
    ],
    allergens: [],
    customizable: true,
    showDough: false,
    extraGroup: 'none',
    eveningWindowOnly: true,
    image: '/src/assets/images/fritto_patatine_croccanti_1795941036462.jpg',
    motif: 'antipasto',
    highlight: 'Piccola / Grande · 19:00–23:00',
  },
  {
    id: 'fritto-polpette',
    name: 'Polpette di Carne',
    category: 'Fritti',
    description: 'Polpette di carne fritte artigianali, vendita al peso a partire da 250 g e multipli.',
    price: 25.0,
    priceUnit: 'kg',
    allergens: ['G', 'U', 'L'],
    customizable: true,
    showDough: false,
    extraGroup: 'none',
    image: '/src/assets/images/fritto_polpette_crocchette_1795941037802.jpg',
    motif: 'antipasto',
    highlight: 'Da 250 g e multipli',
  },
  {
    id: 'fritto-crocchette',
    name: 'Crocchette di Patate',
    category: 'Fritti',
    description: 'Crocchette di patate dorate e morbide dentro, vendita al peso a partire da 250 g e multipli.',
    price: 15.0,
    priceUnit: 'kg',
    allergens: ['G', 'U', 'L'],
    customizable: true,
    showDough: false,
    extraGroup: 'none',
    image: '/src/assets/images/fritto_polpette_crocchette_1795941037802.jpg',
    motif: 'antipasto',
    highlight: 'Da 250 g e multipli',
  },
  {
    id: 'fritto-suppli',
    name: 'Supplì di Riso',
    category: 'Fritti',
    description: 'Supplì di riso panati e dorati, vendita al peso a partire da 250 g e multipli.',
    price: 15.0,
    priceUnit: 'kg',
    allergens: ['G', 'L'],
    customizable: true,
    showDough: false,
    extraGroup: 'none',
    image: '/src/assets/images/antipasto_suppli_fritti_1795864070636.jpg',
    motif: 'antipasto',
    highlight: 'Da 250 g e multipli',
  },
  {
    id: 'teglia-rossa',
    name: 'Teglia Rossa',
    category: 'Teglie Focaccia',
    description: 'Teglia 40x60 cm · Focaccia alta con pomodoro, origano e olio EVO. Prenotabile dal giorno successivo.',
    baseIngredients: ['Pomodoro', 'Origano', 'Olio EVO'],
    price: 18.0,
    allergens: ['G'],
    customizable: true,
    showDough: false,
    extraGroup: 'pizza',
    requiresNextDayBooking: true,
    image: '/src/assets/images/teglia_focaccia_barese_1795941038740.jpg',
    motif: 'teglia',
    highlight: '40x60 · Da domani',
  },
  {
    id: 'teglia-margherita',
    name: 'Teglia Margherita',
    category: 'Teglie Focaccia',
    description: 'Teglia 40x60 cm · Pomodoro, mozzarella fior di latte e basilico. Prenotabile dal giorno successivo.',
    baseIngredients: ['Pomodoro', 'Mozzarella', 'Basilico', 'Olio EVO'],
    price: 22.0,
    allergens: ['G', 'L'],
    customizable: true,
    showDough: false,
    extraGroup: 'pizza',
    requiresNextDayBooking: true,
    image: '/src/assets/images/teglia_focaccia_barese_1795941038740.jpg',
    motif: 'teglia',
    highlight: '40x60 · Da domani',
  },
  {
    id: 'teglia-capricciosa',
    name: 'Teglia Capricciosa',
    category: 'Teglie Focaccia',
    description: 'Teglia 40x60 cm · Pomodoro, mozzarella, prosciutto cotto, funghi, carciofi e olive. Prenotabile dal giorno successivo.',
    baseIngredients: ['Pomodoro', 'Mozzarella', 'Prosciutto cotto', 'Funghi champignon', 'Carciofi', 'Olive'],
    price: 25.0,
    allergens: ['G', 'L'],
    customizable: true,
    showDough: false,
    extraGroup: 'pizza',
    requiresNextDayBooking: true,
    image: '/src/assets/images/teglia_focaccia_barese_1795941038740.jpg',
    motif: 'teglia',
    highlight: '40x60 · Da domani',
  },
  {
    id: 'teglia-diavola',
    name: 'Teglia Diavola',
    category: 'Teglie Focaccia',
    description: 'Teglia 40x60 cm · Pomodoro, mozzarella e salame piccante. Prenotabile dal giorno successivo.',
    baseIngredients: ['Pomodoro', 'Mozzarella', 'Salame piccante'],
    price: 25.0,
    allergens: ['G', 'L'],
    customizable: true,
    showDough: false,
    extraGroup: 'pizza',
    requiresNextDayBooking: true,
    image: '/src/assets/images/teglia_focaccia_barese_1795941038740.jpg',
    motif: 'teglia',
    highlight: '40x60 · Da domani',
  },
  {
    id: 'teglia-wurstel-patatine',
    name: 'Teglia Wurstel e Patatine',
    category: 'Teglie Focaccia',
    description: 'Teglia 40x60 cm · Pomodoro, mozzarella, wurstel e patatine fritte. Prenotabile dal giorno successivo.',
    baseIngredients: ['Pomodoro', 'Mozzarella', 'Wurstel', 'Patatine fritte'],
    price: 25.0,
    allergens: ['G', 'L'],
    customizable: true,
    showDough: false,
    extraGroup: 'pizza',
    requiresNextDayBooking: true,
    image: '/src/assets/images/teglia_focaccia_barese_1795941038740.jpg',
    motif: 'teglia',
    highlight: '40x60 · Da domani',
  },
  {
    id: 'teglia-barese',
    name: 'Teglia Barese',
    category: 'Teglie Focaccia',
    description: 'Teglia 40x60 cm · Focaccia barese con pomodorini freschi, olive, origano e olio EVO. Prenotabile dal giorno successivo.',
    baseIngredients: ['Pomodorini freschi', 'Olive', 'Origano', 'Olio EVO'],
    price: 20.0,
    allergens: ['G'],
    customizable: true,
    showDough: false,
    extraGroup: 'pizza',
    requiresNextDayBooking: true,
    image: '/src/assets/images/teglia_focaccia_barese_1795941038740.jpg',
    motif: 'teglia',
    highlight: '40x60 · Da domani',
  },
  {
    id: 'ripiena-prosciutto-mozzarella',
    name: 'Teglia Prosciutto e Mozzarella',
    category: 'Focaccia Ripiena',
    description: 'Focaccia ripiena in teglia con prosciutto cotto e mozzarella filante · Prenotabile dal giorno successivo.',
    baseIngredients: ['Prosciutto cotto', 'Mozzarella'],
    price: 25.0,
    allergens: ['G', 'L'],
    customizable: true,
    showDough: false,
    extraGroup: 'pizza',
    requiresNextDayBooking: true,
    image: '/src/assets/images/focaccia_ripiena_forno_1795941039013.jpg',
    motif: 'teglia',
    highlight: 'Prenotabile da domani',
  },
  {
    id: 'ripiena-cipolla-olive',
    name: 'Teglia Cipolla e Olive',
    category: 'Focaccia Ripiena',
    description: 'Focaccia ripiena in teglia con cipolla dolce e olive · Prenotabile dal giorno successivo.',
    baseIngredients: ['Cipolla', 'Olive'],
    price: 25.0,
    allergens: ['G'],
    customizable: true,
    showDough: false,
    extraGroup: 'pizza',
    requiresNextDayBooking: true,
    image: '/src/assets/images/focaccia_ripiena_forno_1795941039013.jpg',
    motif: 'teglia',
    highlight: 'Prenotabile da domani',
  },
  {
    id: 'piz-marinara',
    name: 'Pizza Marinara',
    category: 'Pizze Classiche',
    description: 'Pomodoro, aglio, origano e olio extravergine d’oliva.',
    baseIngredients: ['Pomodoro', 'Aglio', 'Origano', 'Olio EVO'],
    price: 5.5,
    allergens: ['G'],
    customizable: true,
    image: '/src/assets/images/pizza_margherita_dop_1795864069749.jpg',
    motif: 'classica',
    highlight: 'Senza lattosio',
  },
  {
    id: 'piz-margherita',
    name: 'Pizza Margherita',
    category: 'Pizze Classiche',
    description: 'Pomodoro, mozzarella fior di latte, basilico fresco e olio EVO.',
    baseIngredients: ['Pomodoro', 'Mozzarella', 'Basilico', 'Olio EVO'],
    price: 6.5,
    allergens: ['G', 'L'],
    customizable: true,
    image: '/src/assets/images/pizza_margherita_dop_1795864069749.jpg',
    motif: 'classica',
    highlight: 'Classica',
  },
  {
    id: 'piz-diavola',
    name: 'Pizza Diavola',
    category: 'Pizze Classiche',
    description: 'Pomodoro, mozzarella fior di latte e salame piccante.',
    baseIngredients: ['Pomodoro', 'Mozzarella', 'Salame piccante'],
    price: 8.0,
    allergens: ['G', 'L'],
    customizable: true,
    image: '/src/assets/images/pizza_diavola_piccante_1795864069547.jpg',
    motif: 'classica',
  },
  {
    id: 'piz-fume',
    name: 'Pizza Fumè',
    category: 'Pizze Speciali',
    description: 'Pomodoro, mozzarella, scamorza affumicata e speck o pancetta affumicata.',
    baseIngredients: ['Pomodoro', 'Mozzarella', 'Scamorza affumicata', 'Speck'],
    price: 9.0,
    allergens: ['G', 'L'],
    customizable: true,
    image: '/src/assets/images/hero_woodfire_pizza_1795864070477.jpg',
    motif: 'speciale',
  },
  {
    id: 'piz-capricciosa',
    name: 'Pizza Capricciosa',
    category: 'Pizze Classiche',
    description: 'Pomodoro, mozzarella, prosciutto cotto, funghi champignon, carciofi e olive.',
    baseIngredients: [
      'Pomodoro',
      'Mozzarella',
      'Prosciutto cotto',
      'Funghi champignon',
      'Carciofi',
      'Olive',
    ],
    price: 8.5,
    allergens: ['G', 'L'],
    customizable: true,
    image: '/src/assets/images/pizza_tartufo_funghi_1795864070183.jpg',
    motif: 'classica',
  },
  {
    id: 'piz-quattro-stagioni',
    name: 'Pizza Quattro Stagioni',
    category: 'Pizze Classiche',
    description: 'Pomodoro, mozzarella, prosciutto cotto, funghi champignon, carciofi e olive a spicchi.',
    baseIngredients: [
      'Pomodoro',
      'Mozzarella',
      'Prosciutto cotto',
      'Funghi champignon',
      'Carciofi',
      'Olive',
    ],
    price: 8.5,
    allergens: ['G', 'L'],
    customizable: true,
    image: '/src/assets/images/pizza_tartufo_funghi_1795864070183.jpg',
    motif: 'classica',
  },
  {
    id: 'piz-crudo-panna',
    name: 'Pizza Crudo e Panna',
    category: 'Pizze Speciali',
    description: 'Base bianca con mozzarella, panna da cucina fresca e prosciutto crudo in uscita.',
    baseIngredients: ['Mozzarella', 'Panna', 'Prosciutto crudo'],
    price: 9.5,
    allergens: ['G', 'L'],
    customizable: true,
    image: '/src/assets/images/pizza_gourmet_pistacchio_1795941039363.jpg',
    motif: 'speciale',
  },
  {
    id: 'piz-wurstel-patatine',
    name: 'Pizza Wurstel e Patatine',
    category: 'Pizze Classiche',
    description: 'Pomodoro, mozzarella fior di latte, wurstel e patatine fritte croccanti.',
    baseIngredients: ['Pomodoro', 'Mozzarella', 'Wurstel', 'Patatine fritte'],
    price: 8.0,
    allergens: ['G', 'L'],
    customizable: true,
    image: '/src/assets/images/pizza_diavola_piccante_1795864069547.jpg',
    motif: 'classica',
  },
  {
    id: 'piz-mortadella-pistacchio',
    name: 'Pizza Mortadella e Pistacchio',
    category: 'Pizze Speciali',
    description: 'Mozzarella fior di latte, mortadella IGP, crema e granella di pistacchio.',
    baseIngredients: ['Mozzarella', 'Mortadella', 'Pistacchio'],
    price: 10.0,
    allergens: ['G', 'L', 'F'],
    customizable: true,
    image: '/src/assets/images/pizza_gourmet_pistacchio_1795941039363.jpg',
    motif: 'speciale',
    highlight: 'Richiestissima',
  },
  {
    id: 'piz-caprese',
    name: 'Pizza Caprese',
    category: 'Pizze Speciali',
    description: 'Focaccia con pomodorini freschi, mozzarella di bufala a crudo, basilico e origano.',
    baseIngredients: ['Pomodorini freschi', 'Mozzarella di bufala', 'Basilico', 'Origano'],
    price: 9.5,
    allergens: ['G', 'L'],
    customizable: true,
    image: '/src/assets/images/pizza_margherita_dop_1795864069749.jpg',
    motif: 'speciale',
  },
  {
    id: 'piz-tonno-cipolla',
    name: 'Tonno e Cipolla',
    category: 'Pizze Classiche',
    description: 'Pomodoro, mozzarella fior di latte, tonno in tranci e cipolla rossa.',
    baseIngredients: ['Pomodoro', 'Mozzarella', 'Tonno', 'Cipolla'],
    price: 8.5,
    allergens: ['G', 'L', 'P'],
    customizable: true,
    image: '/src/assets/images/pizza_diavola_piccante_1795864069547.jpg',
    motif: 'classica',
  },
  {
    id: 'piz-quattro-formaggi',
    name: 'Quattro Formaggi',
    category: 'Pizze Classiche',
    description: 'Base bianca con mozzarella, gorgonzola, fontina e grana padano.',
    baseIngredients: ['Mozzarella', 'Gorgonzola', 'Fontina', 'Grana'],
    price: 8.5,
    allergens: ['G', 'L'],
    customizable: true,
    image: '/src/assets/images/pizza_gourmet_pistacchio_1795941039363.jpg',
    motif: 'classica',
  },
  {
    id: 'piz-vegetariana',
    name: 'Vegetariana',
    category: 'Pizze Speciali',
    description: 'Pomodoro, mozzarella, zucchine, melanzane, peperoni grigliati e funghi champignon.',
    baseIngredients: [
      'Pomodoro',
      'Mozzarella',
      'Zucchine',
      'Melanzane',
      'Peperoni',
      'Funghi champignon',
    ],
    price: 8.5,
    allergens: ['G', 'L'],
    customizable: true,
    image: '/src/assets/images/pizza_tartufo_funghi_1795864070183.jpg',
    motif: 'speciale',
  },
];

export function formatEuro(amount: number): string {
  return `€ ${amount.toFixed(2).replace('.', ',')}`;
}

export function formatMenuItemPrice(item: MenuItem): string {
  if (item.variants && item.variants.length > 0) {
    const prices = item.variants.map((v) => v.price);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    if (min !== max) {
      return `${formatEuro(min)} – ${formatEuro(max)}`;
    }
    return formatEuro(min);
  }
  if (item.priceUnit === 'kg') {
    return `${formatEuro(item.price)} / kg`;
  }
  return formatEuro(item.price);
}

export function isNextDayBookingItem(item: MenuItem): boolean {
  return Boolean(
    item.requiresNextDayBooking ||
      item.category === 'Teglie Focaccia' ||
      item.category === 'Focaccia Ripiena'
  );
}

export function normalizePanzerottiPatatineMenuCopy(items: MenuItem[]): MenuItem[] {
  return items.map((item) => {
    const isPanzerotto = item.id.startsWith('fritto-panzerotto-') || item.name.toLowerCase().includes('panzerott');
    const isPatatine = item.id === 'fritto-patatine' || item.name.toLowerCase().includes('patatine');
    if (!isPanzerotto && !isPatatine) return item;

    let description = item.description
      .replace(/\s*\(con chiamata in giornata\)/gi, isPanzerotto ? ' (max 20 panzerotti ogni 15 min)' : '')
      .replace(/\s*·?\s*con chiamata in giornata\.?/gi, '')
      .replace(/\.+$/, '.');
    if (isPanzerotto && !description.includes('20 panzerotti') && description.includes('19:00')) {
      description = description.replace(/\.$/, '') + ' (max 20 panzerotti ogni 15 min).';
    }

    const highlight =
      item.highlight && /chiamata/i.test(item.highlight)
        ? isPanzerotto
          ? '19:00–23:00 · Max 20/15 min'
          : 'Piccola / Grande · 19:00–23:00'
        : item.highlight;

    if (description === item.description && highlight === item.highlight) {
      return item;
    }
    return { ...item, description, highlight };
  });
}

export function isEveningWindowItem(item: MenuItem): boolean {
  return Boolean(
    item.eveningWindowOnly ||
      item.id.startsWith('fritto-panzerotto-') ||
      item.id === 'fritto-patatine'
  );
}

export function isTimeWithinEveningWindow(timeStr: string): boolean {
  const match = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  if (!match) return false;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || minutes < 0 || minutes > 59) {
    return false;
  }
  const totalMinutes = hours * 60 + minutes;
  return totalMinutes >= 19 * 60 && totalMinutes <= 23 * 60;
}

function resolveOrderPickupDateParts(
  order: OrderReceipt
): { year: number; month: number; day: number } {
  const created = new Date(order.createdAtIso);
  const safeCreated = Number.isNaN(created.getTime()) ? new Date() : created;

  if (order.pickupDateIso) {
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(order.pickupDateIso.trim());
    if (isoMatch) {
      return {
        year: Number(isoMatch[1]),
        month: Number(isoMatch[2]),
        day: Number(isoMatch[3]),
      };
    }
  }

  const label = (order.pickupDate ?? '').trim();
  const fullMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(label);
  if (fullMatch) {
    return {
      year: Number(fullMatch[3]),
      month: Number(fullMatch[2]),
      day: Number(fullMatch[1]),
    };
  }

  const shortMatch = /\((\d{2})\/(\d{2})\)/.exec(label);
  if (shortMatch) {
    const day = Number(shortMatch[1]);
    const month = Number(shortMatch[2]);
    let year = safeCreated.getFullYear();
    if (month === 1 && safeCreated.getMonth() + 1 === 12) {
      year += 1;
    }
    return { year, month, day };
  }

  return {
    year: safeCreated.getFullYear(),
    month: safeCreated.getMonth() + 1,
    day: safeCreated.getDate(),
  };
}

export function getOrderPickupTimestamp(order: OrderReceipt): number {
  const created = new Date(order.createdAtIso);
  const createdMs = Number.isNaN(created.getTime()) ? Date.now() : created.getTime();
  const { year, month, day } = resolveOrderPickupDateParts(order);

  const timeMatch = /^(\d{1,2}):(\d{2})$/.exec((order.pickupTime ?? '').trim());
  if (timeMatch) {
    const hours = Number(timeMatch[1]);
    const minutes = Number(timeMatch[2]);
    return new Date(year, month - 1, day, hours, minutes, 0, 0).getTime();
  }

  const createdDaySame =
    !Number.isNaN(created.getTime()) &&
    created.getFullYear() === year &&
    created.getMonth() + 1 === month &&
    created.getDate() === day;

  if (createdDaySame) {
    return createdMs;
  }

  return new Date(year, month - 1, day, 0, 0, 0, 0).getTime();
}

export function sortOrdersByNearestPickup(orders: OrderReceipt[]): OrderReceipt[] {
  return [...orders].sort((a, b) => {
    const diff = getOrderPickupTimestamp(a) - getOrderPickupTimestamp(b);
    if (diff !== 0) return diff;
    const aCreated = new Date(a.createdAtIso).getTime() || 0;
    const bCreated = new Date(b.createdAtIso).getTime() || 0;
    return aCreated - bCreated;
  });
}

export function isPizzeriaItem(menuItem: MenuItem): boolean {
  return (
    menuItem.category === 'Pizze Classiche' ||
    menuItem.category === 'Pizze Speciali'
  );
}

export function getItemStation(menuItem: MenuItem): OrderStation {
  return isPizzeriaItem(menuItem) ? 'pizzeria' : 'friggitrice';
}

export function getOrderItemsForStation(
  order: OrderReceipt,
  station: OrderStation
): CartItem[] {
  return order.items.filter((item) => getItemStation(item.menuItem) === station);
}

export function getActiveOrderStations(order: OrderReceipt): OrderStation[] {
  const removed = new Set(order.removedStations ?? []);
  const stations: OrderStation[] = [];
  if (!removed.has('pizzeria') && getOrderItemsForStation(order, 'pizzeria').length > 0) {
    stations.push('pizzeria');
  }
  if (!removed.has('friggitrice') && getOrderItemsForStation(order, 'friggitrice').length > 0) {
    stations.push('friggitrice');
  }
  return stations;
}

export function getOrderStatusForStation(
  order: OrderReceipt,
  station: OrderStation
): OrderStatus {
  return order.stationStatuses?.[station] ?? order.status;
}

export const PANZEROTTI_SLOT_CAPACITY = 20;
export const PIZZE_SLOT_CAPACITY = 5;
export const SLOT_INTERVAL_MINUTES = 15;

export function isPanzerottoItem(menuItem: MenuItem): boolean {
  return (
    menuItem.id.startsWith('fritto-panzerotto-') ||
    menuItem.name.toLowerCase().includes('panzerott')
  );
}

export function isFrittiOrPizzaItem(menuItem: MenuItem): boolean {
  return (
    isPizzeriaItem(menuItem) ||
    menuItem.category === 'Fritti' ||
    menuItem.category === 'Antipasti/Fritti'
  );
}

export function timeStringToMinutes(timeStr: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null;
  }
  return hours * 60 + minutes;
}

export function minutesToTimeString(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function isQuarterHourSlot(timeStr: string): boolean {
  const mins = timeStringToMinutes(timeStr);
  return mins !== null && mins % SLOT_INTERVAL_MINUTES === 0;
}

export function generateQuarterHourSlots(
  startHour: number,
  startMinute: number,
  endHour: number,
  endMinute: number
): string[] {
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;
  const slots: string[] = [];
  for (let m = start; m <= end; m += SLOT_INTERVAL_MINUTES) {
    slots.push(minutesToTimeString(m));
  }
  return slots;
}

export function countOrderStationQuantities(items: CartItem[]): {
  panzerottiCount: number;
  pizzeCount: number;
} {
  let panzerottiCount = 0;
  let pizzeCount = 0;
  for (const item of items) {
    if (isPanzerottoItem(item.menuItem)) {
      panzerottiCount += item.quantity;
    } else if (isPizzeriaItem(item.menuItem)) {
      pizzeCount += item.quantity;
    }
  }
  return { panzerottiCount, pizzeCount };
}

function getOrderDateIsoKey(order: OrderReceipt): string {
  if (order.pickupDateIso && /^\d{4}-\d{2}-\d{2}$/.test(order.pickupDateIso)) {
    return order.pickupDateIso;
  }
  const parts = resolveOrderPickupDateParts(order);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

function allocateAcrossSlots(
  map: Map<number, number>,
  startMin: number,
  qty: number,
  slotCapacity: number
) {
  let remaining = qty;
  let current = startMin;
  let safety = 0;
  while (remaining > 0 && safety < 48) {
    const used = map.get(current) ?? 0;
    const free = Math.max(0, slotCapacity - used);
    if (free > 0) {
      const take = Math.min(free, remaining);
      map.set(current, used + take);
      remaining -= take;
    }
    current += SLOT_INTERVAL_MINUTES;
    safety += 1;
  }
}

export interface SlotLoadSnapshot {
  panzerottiUsed: Map<number, number>;
  pizzeUsed: Map<number, number>;
}

export function buildDailySlotLoad(
  orders: OrderReceipt[],
  dateIso: string
): SlotLoadSnapshot {
  const panzerottiUsed = new Map<number, number>();
  const pizzeUsed = new Map<number, number>();

  for (const order of orders) {
    if (order.status === 'annullata') continue;
    if (getOrderDateIsoKey(order) !== dateIso) continue;
    const startMin = timeStringToMinutes(order.pickupTime ?? '');
    if (startMin === null) continue;

    const { panzerottiCount, pizzeCount } = countOrderStationQuantities(order.items);
    if (panzerottiCount > 0) {
      allocateAcrossSlots(panzerottiUsed, startMin, panzerottiCount, PANZEROTTI_SLOT_CAPACITY);
    }
    if (pizzeCount > 0) {
      allocateAcrossSlots(pizzeUsed, startMin, pizzeCount, PIZZE_SLOT_CAPACITY);
    }
  }

  return { panzerottiUsed, pizzeUsed };
}

function canFitAcrossSlots(
  usedMap: Map<number, number>,
  startMin: number,
  qty: number,
  slotCapacity: number,
  maxSlotMin: number,
  allowOverflowBeyondMax = false
): boolean {
  if (qty <= 0) return true;
  const firstUsed = usedMap.get(startMin) ?? 0;
  const firstFree = slotCapacity - firstUsed;
  if (firstFree <= 0) return false;
  if (qty <= slotCapacity && firstFree < qty) return false;

  let remaining = qty;
  let current = startMin;
  let safety = 0;
  while (remaining > 0 && safety < 48) {
    if (!allowOverflowBeyondMax && current > maxSlotMin) return false;
    const used = usedMap.get(current) ?? 0;
    const free = Math.max(0, slotCapacity - used);
    remaining -= free;
    current += SLOT_INTERVAL_MINUTES;
    safety += 1;
  }
  return remaining <= 0;
}

export function isSlotAvailableForCart(
  snapshot: SlotLoadSnapshot,
  slotTime: string,
  cartPanzQty: number,
  cartPizzeQty: number,
  maxSlotTime = '23:00'
): {
  available: boolean;
  panzUsed: number;
  pizzeUsed: number;
  reason?: string;
} {
  const startMin = timeStringToMinutes(slotTime);
  const maxMin = timeStringToMinutes(maxSlotTime) ?? 23 * 60;
  if (startMin === null) {
    return { available: false, panzUsed: 0, pizzeUsed: 0, reason: 'Orario non valido' };
  }

  const panzUsed = snapshot.panzerottiUsed.get(startMin) ?? 0;
  const pizzeUsed = snapshot.pizzeUsed.get(startMin) ?? 0;

  if (cartPanzQty > 0) {
    const panzOk = canFitAcrossSlots(
      snapshot.panzerottiUsed,
      startMin,
      cartPanzQty,
      PANZEROTTI_SLOT_CAPACITY,
      maxMin,
      cartPanzQty > PANZEROTTI_SLOT_CAPACITY
    );
    if (!panzOk) {
      const remaining = Math.max(0, PANZEROTTI_SLOT_CAPACITY - panzUsed);
      return {
        available: false,
        panzUsed,
        pizzeUsed,
        reason:
          remaining > 0 && cartPanzQty <= PANZEROTTI_SLOT_CAPACITY
            ? `Disponibili ancora ${remaining} panzerotti su ${PANZEROTTI_SLOT_CAPACITY} in questa fascia (${panzUsed}/${PANZEROTTI_SLOT_CAPACITY})`
            : `Limite panzerotti raggiunto per questo intervallo (${panzUsed}/${PANZEROTTI_SLOT_CAPACITY} ogni 15 min)`,
      };
    }
  }

  const pizzeOk = canFitAcrossSlots(
    snapshot.pizzeUsed,
    startMin,
    cartPizzeQty,
    PIZZE_SLOT_CAPACITY,
    maxMin
  );
  if (!pizzeOk) {
    return {
      available: false,
      panzUsed,
      pizzeUsed,
      reason: `Limite pizze raggiunto per questo intervallo (${pizzeUsed}/${PIZZE_SLOT_CAPACITY} ogni 15 min)`,
    };
  }

  return { available: true, panzUsed, pizzeUsed };
}

export function isSlotInPast(
  dateIso: string,
  slotTime: string,
  now: Date = new Date()
): boolean {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const todayIso = `${year}-${month}-${day}`;

  if (!dateIso || dateIso < todayIso) return true;
  if (dateIso > todayIso) return false;

  const slotMins = timeStringToMinutes(slotTime);
  if (slotMins === null) return true;
  const currentMins = now.getHours() * 60 + now.getMinutes();
  return slotMins <= currentMins;
}

export const ORDER_AUTO_COMPLETE_MINUTES = 30;
export const ORDER_AUTO_COMPLETE_MS = ORDER_AUTO_COMPLETE_MINUTES * 60 * 1000;

export function getOrderAutoCompletionTimestamp(order: OrderReceipt): number {
  return getOrderPickupTimestamp(order) + ORDER_AUTO_COMPLETE_MS;
}

export function isOrderAutoCompleted(
  order: OrderReceipt,
  nowMs: number = Date.now()
): boolean {
  if (order.status === 'annullata') return false;
  if (order.status === 'completata') return true;
  return nowMs >= getOrderAutoCompletionTimestamp(order);
}

export function formatOrderCompletionTime(order: OrderReceipt): string {
  const completionDate = new Date(getOrderAutoCompletionTimestamp(order));
  if (Number.isNaN(completionDate.getTime())) return '';
  return completionDate.toLocaleTimeString('it-IT', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function applyAutoCompletionToOrders(
  orders: OrderReceipt[],
  nowMs: number = Date.now()
): { orders: OrderReceipt[]; changed: boolean } {
  let changed = false;
  const nextOrders = orders.map((order) => {
    if (order.status === 'annullata' || order.status === 'completata') {
      return order;
    }
    if (nowMs >= getOrderAutoCompletionTimestamp(order)) {
      changed = true;
      const nextStationStatuses = order.stationStatuses
        ? {
            ...order.stationStatuses,
            ...(order.stationStatuses.pizzeria
              ? { pizzeria: 'completata' as const }
              : {}),
            ...(order.stationStatuses.friggitrice
              ? { friggitrice: 'completata' as const }
              : {}),
          }
        : undefined;
      return {
        ...order,
        status: 'completata' as const,
        ...(nextStationStatuses ? { stationStatuses: nextStationStatuses } : {}),
      };
    }
    return order;
  });
  return { orders: nextOrders, changed };
}

export const ORDER_AUTO_DELETE_HOURS = 48;
export const ORDER_AUTO_DELETE_MS = ORDER_AUTO_DELETE_HOURS * 60 * 60 * 1000;
export const ORDER_AUTO_DELETE_EFFECTIVE_AT_MS = new Date(
  2026,
  10,
  30,
  0,
  0,
  0,
  0
).getTime();

export function getOrderAutoDeletionTimestamp(order: OrderReceipt): number {
  return getOrderPickupTimestamp(order) + ORDER_AUTO_DELETE_MS;
}

export function isOrderExpiredForDeletion(
  order: OrderReceipt,
  nowMs: number = Date.now()
): boolean {
  if (nowMs < ORDER_AUTO_DELETE_EFFECTIVE_AT_MS) return false;
  return nowMs >= getOrderAutoDeletionTimestamp(order);
}

export function partitionExpiredOrders(
  orders: OrderReceipt[],
  nowMs: number = Date.now()
): { activeOrders: OrderReceipt[]; expiredOrders: OrderReceipt[] } {
  if (nowMs < ORDER_AUTO_DELETE_EFFECTIVE_AT_MS) {
    return { activeOrders: orders, expiredOrders: [] };
  }
  const activeOrders: OrderReceipt[] = [];
  const expiredOrders: OrderReceipt[] = [];
  for (const order of orders) {
    if (nowMs >= getOrderAutoDeletionTimestamp(order)) {
      expiredOrders.push(order);
    } else {
      activeOrders.push(order);
    }
  }
  return { activeOrders, expiredOrders };
}

