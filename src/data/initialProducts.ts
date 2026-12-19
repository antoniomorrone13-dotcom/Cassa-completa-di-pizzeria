import { Category, HardwareConnections, Product, StoreSettings } from '../types/pos';
import type { MenuItem } from '../types/pizzeria';
import { INITIAL_MENU_ITEMS, MENU_STORAGE_KEY } from './menuData';

export const CATEGORIES: Category[] = [
  'Pane e Lievitati',
  'Pizzeria',
  'Gastronomia',
  'Dolci',
  'Bevande',
];

export const QUICK_NOTES: string[] = [
  'Ben cotta',
  'Tagliata',
  'Tagliata a fette',
  'Senza cipolla',
  'Scaldata',
  'Senza crosta',
  'Poco olio',
  'A parte',
];

export const DEFAULT_HARDWARE_CONNECTIONS: HardwareConnections = {
  rt: {
    enabled: false,
    protocol: 'json-http',
    endpointUrl: 'http://127.0.0.1:8080/rt/scontrino',
    serialBaudRate: 9600,
    autoOpenCashDrawer: true,
  },
  comandaPrinter: {
    enabled: true,
    printerName: 'Custom P3L Laboratorio',
    protocol: 'custom-p3l-lan',
    ipAddress: '192.168.16.95',
    port: 9100,
    endpointUrl: '',
    serialBaudRate: 9600,
    autoCut: true,
    fallbackToRawBt: true,
  },
  posBancomat: {
    enabled: false,
    protocol: 'json-http',
    endpointUrl: 'http://127.0.0.1:9101/pos/pagamento',
    terminalId: 'POS-1',
    serialBaudRate: 9600,
  },
  posCreditCard: {
    enabled: false,
    protocol: 'json-http',
    endpointUrl: 'http://127.0.0.1:9102/pos/pagamento',
    terminalId: 'POS-2',
    serialBaudRate: 9600,
  },
};

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'Panificio Morrone Cosimo',
  address: 'Via delle Sirene SNC\n74020 Torricella (TA)',
  phone: 'Tel e Whatsapp 3287212060',
  vatNumber: 'P.IVA 03471610731 · C.F. MRRCSM77S02E882Q',
  receiptFooter: 'Grazie per averci scelto — Buon appetito!',
  vatMode: 'ventilata',
  ventilationPurchases: {
    4: 3500,
    10: 5500,
    22: 1000,
  },
  connections: DEFAULT_HARDWARE_CONNECTIONS,
  loyaltyQr: {
    mode: 'external-url',
    externalAppUrl: 'https://pizzapunti.ai.studio/',
    queryParamName: 'token',
    customTemplate: '',
    puntiEmail: 'panificiosanmarcosnc@libero.it',
    puntiPassword: '',
    configVersion: 2,
  },
};

function roundCatalogPrice(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function buildPizzeriaPosProductsFromMenu(
  menuItems: MenuItem[]
): Product[] {
  const result: Product[] = [];
  for (const item of menuItems) {
    if (item.hidden) continue;
    const unit = item.priceUnit === 'kg' ? 'kg' : 'pz';
    if (Array.isArray(item.variants) && item.variants.length > 0) {
      for (const variant of item.variants) {
        result.push({
          id: `prod-listino-${item.id}-${variant.id}`,
          name: `${item.name.trim()} (${variant.label.trim()})`,
          category: 'Pizzeria',
          unit,
          price: roundCatalogPrice(Number(variant.price) || item.price),
          vatRate: 10,
          active: true,
          image: item.image,
          stock: 50,
        });
      }
    } else {
      result.push({
        id: `prod-listino-${item.id}`,
        name: item.name.trim(),
        category: 'Pizzeria',
        unit,
        price: roundCatalogPrice(Number(item.price) || 0),
        vatRate: 10,
        active: true,
        image: item.image,
        stock: 50,
      });
    }
  }
  return result;
}

export function loadLivePizzeriaPosProducts(): Product[] {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(MENU_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed) && parsed.length > 0) {
          const mapped = buildPizzeriaPosProductsFromMenu(parsed as MenuItem[]);
          if (mapped.length > 0) {
            return mapped;
          }
        }
      }
    } catch {
      // ignore storage errors and fall back to INITIAL_MENU_ITEMS
    }
  }
  return buildPizzeriaPosProductsFromMenu(INITIAL_MENU_ITEMS);
}

export const INITIAL_PRODUCTS: Product[] = [
  // Pane e Lievitati
  {
    id: 'prod-pane-casereccio',
    name: 'Pane Casereccio',
    category: 'Pane e Lievitati',
    unit: 'kg',
    price: 4.8,
    vatRate: 4,
    active: true,
  },
  {
    id: 'prod-pane-integrale',
    name: 'Pane Integrale ai Cereali',
    category: 'Pane e Lievitati',
    unit: 'kg',
    price: 5.6,
    vatRate: 4,
    active: true,
  },
  {
    id: 'prod-ciabatta',
    name: 'Ciabatta Artigianale',
    category: 'Pane e Lievitati',
    unit: 'kg',
    price: 5.2,
    vatRate: 4,
    active: true,
  },
  {
    id: 'prod-baguette',
    name: 'Baguette Francese',
    category: 'Pane e Lievitati',
    unit: 'pz',
    price: 1.5,
    vatRate: 4,
    active: true,
  },
  {
    id: 'prod-focaccia-pugliese',
    name: 'Focaccia Pugliese',
    category: 'Pane e Lievitati',
    unit: 'kg',
    price: 11.5,
    vatRate: 10,
    active: true,
  },
  {
    id: 'prod-focaccia-genovese',
    name: 'Focaccia Genovese',
    category: 'Pane e Lievitati',
    unit: 'kg',
    price: 10.0,
    vatRate: 10,
    active: true,
  },

  // Pizzeria (allineata al Listino Pizzeria)
  ...buildPizzeriaPosProductsFromMenu(INITIAL_MENU_ITEMS),

  // Gastronomia
  {
    id: 'prod-lasagne',
    name: 'Lasagne al Forno',
    category: 'Gastronomia',
    unit: 'kg',
    price: 16.0,
    vatRate: 10,
    active: true,
  },
  {
    id: 'prod-parmigiana',
    name: 'Parmigiana di Melanzane',
    category: 'Gastronomia',
    unit: 'kg',
    price: 17.5,
    vatRate: 10,
    active: true,
  },
  {
    id: 'prod-pollo-patate',
    name: 'Pollo Arrosto con Patate',
    category: 'Gastronomia',
    unit: 'kg',
    price: 14.5,
    vatRate: 10,
    active: true,
  },
  {
    id: 'prod-suppli',
    name: 'Supplì al Telefono',
    category: 'Gastronomia',
    unit: 'pz',
    price: 2.2,
    vatRate: 10,
    active: true,
  },
  {
    id: 'prod-arancino',
    name: 'Arancino al Ragù',
    category: 'Gastronomia',
    unit: 'pz',
    price: 2.8,
    vatRate: 10,
    active: true,
  },

  // Dolci
  {
    id: 'prod-cornetto',
    name: 'Cornetto Artigianale',
    category: 'Dolci',
    unit: 'pz',
    price: 1.6,
    vatRate: 10,
    active: true,
  },
  {
    id: 'prod-crostata',
    name: 'Crostata alle Visciole',
    category: 'Dolci',
    unit: 'kg',
    price: 18.0,
    vatRate: 10,
    active: true,
  },
  {
    id: 'prod-tiramisu',
    name: 'Tiramisù Monoporzione',
    category: 'Dolci',
    unit: 'pz',
    price: 4.5,
    vatRate: 10,
    active: true,
  },
  {
    id: 'prod-biscotti',
    name: 'Biscotti da Forno Assortiti',
    category: 'Dolci',
    unit: 'kg',
    price: 16.5,
    vatRate: 10,
    active: true,
  },

  // Bevande
  {
    id: 'prod-acqua-naturale',
    name: 'Acqua Naturale 50cl',
    category: 'Bevande',
    unit: 'pz',
    price: 1.2,
    vatRate: 10,
    active: true,
  },
  {
    id: 'prod-acqua-frizzante',
    name: 'Acqua Frizzante 50cl',
    category: 'Bevande',
    unit: 'pz',
    price: 1.2,
    vatRate: 10,
    active: true,
  },
  {
    id: 'prod-coca-cola',
    name: 'Coca-Cola Lattina 33cl',
    category: 'Bevande',
    unit: 'pz',
    price: 2.5,
    vatRate: 22,
    active: true,
  },
  {
    id: 'prod-aranciata',
    name: 'Aranciata Bio 27,5cl',
    category: 'Bevande',
    unit: 'pz',
    price: 3.0,
    vatRate: 22,
    active: true,
  },
  {
    id: 'prod-birra-chiara',
    name: 'Birra Artigianale Chiara 33cl',
    category: 'Bevande',
    unit: 'pz',
    price: 4.5,
    vatRate: 22,
    active: true,
  },
  {
    id: 'prod-birra-ichnusa',
    name: 'Birra Ichnusa 33cl',
    category: 'Bevande',
    unit: 'pz',
    price: 3.8,
    vatRate: 22,
    active: true,
  },
];
