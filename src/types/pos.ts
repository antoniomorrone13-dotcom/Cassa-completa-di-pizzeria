export type Category = string;

export type VatRate = 4 | 10 | 22;

export type VatMode = 'ventilata' | 'analitica';

export interface VentilationPurchases {
  4: number;
  10: number;
  22: number;
}

export type SaleUnit = 'kg' | 'pz';

export type PaymentMethod = 'Contanti' | 'Carta / POS' | 'Carta di Credito';

export interface Product {
  id: string;
  name: string;
  category: Category;
  unit: SaleUnit;
  price: number; // Prezzo IVA inclusa (€/kg se unit === 'kg', €/pz se unit === 'pz')
  vatRate: VatRate;
  active: boolean;
  barcode?: string;
  image?: string;
  stock?: number; // Giacenza in magazzino (tabella prodotti.giacenza)
}

export interface CartItem {
  lineId: string;
  productId: string;
  name: string;
  category: Category;
  unit: SaleUnit;
  unitPrice: number;
  vatRate: VatRate;
  quantityOrGrams: number; // grammi se unit === 'kg', pezzi se unit === 'pz'
  notes: string[];
}

export interface DiscountConfig {
  type: 'percent' | 'fixed';
  value: number;
}

export interface VatBreakdownRow {
  rate: VatRate;
  sharePercent?: number;
  gross: number;
  net: number;
  vat: number;
}

export type ReceiptDocumentType = 'scontrino' | 'fattura';

export interface Receipt {
  id: string;
  progressiveNumber: number;
  timestamp: string;
  items: CartItem[];
  subtotalGross: number;
  discountAmount: number;
  discountLabel: string | null;
  totalGross: number;
  vatMode: VatMode;
  vatBreakdown: VatBreakdownRow[];
  paymentMethod: PaymentMethod;
  cashReceived?: number;
  changeGiven?: number;
  codiceLotteria?: string;
  documentType?: ReceiptDocumentType;
  fatturaCollegataId?: string;
  numeroFattura?: string;
  loyaltyQrToken?: string;
  loyaltyPoints?: number;
  status: 'completed' | 'voided';
  voidedAt?: string;
}

export type CustomerType = 'azienda' | 'ditta_individuale' | 'privato';
export type FatturaStatus = 'da_caricare_aruba' | 'da_inviare' | 'inviata' | 'scartata';

export interface FatturaCliente {
  tipoCliente: CustomerType;
  ragioneSociale: string;
  partitaIva: string;
  codiceFiscale: string;
  codiceDestinatario: string;
  pec: string;
  indirizzo: string;
  cap: string;
  comune: string;
  provincia: string;
  emailCortesia?: string;
  note?: string;
}

export interface RubricaCliente extends FatturaCliente {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export interface ArubaSdiSettings {
  username: string;
  password: string;
  authUrl: string;
  uploadUrl: string;
}

export interface FatturaEmessa {
  id: string;
  numero: string;
  progressivoNumero: number;
  dataEmissione: string;
  cliente: FatturaCliente;
  items: CartItem[];
  vatBreakdown?: VatBreakdownRow[];
  imponibileTotale: number;
  ivaTotale: number;
  totaleDocumento: number;
  discountAmount: number;
  paymentMethod: PaymentMethod;
  modalitaPagamentoCodice: 'MP01' | 'MP08';
  statoInvio: FatturaStatus;
  xmlContent: string;
  receiptId?: string;
  sdiNote?: string;
  sentAt?: string;
}

export type RtProtocol = 'json-http' | 'epson-epos-xml' | 'web-serial' | 'system-print';
export type ComandaPrinterProtocol =
  | 'custom-p3l-lan'
  | 'custom-p3l-rawbt'
  | 'json-http'
  | 'epson-epos-xml'
  | 'web-serial'
  | 'system-print';
export type PosProtocol = 'json-http' | 'web-serial';

export interface PosTerminalConfig {
  enabled: boolean;
  protocol: PosProtocol;
  endpointUrl: string;
  terminalId: string;
  serialBaudRate: number;
}

export interface RtConfig {
  enabled: boolean;
  protocol: RtProtocol;
  endpointUrl: string;
  serialBaudRate: number;
  autoOpenCashDrawer: boolean;
}

export interface ComandaPrinterConfig {
  enabled: boolean;
  printerName: string;
  protocol: ComandaPrinterProtocol;
  ipAddress?: string;
  port?: number;
  endpointUrl: string;
  serialBaudRate: number;
  autoCut: boolean;
  fallbackToRawBt?: boolean;
}

export interface HardwareConnections {
  rt: RtConfig;
  comandaPrinter?: ComandaPrinterConfig;
  posBancomat: PosTerminalConfig;
  posCreditCard: PosTerminalConfig;
}

export type EpsonWorkMode = 'simulation' | 'real';
export type EpsonHttpProtocol = 'http' | 'https';
export type RtDriverBrand = 'custom-q3x-rt' | 'epson-rt';

export interface CustomQ3xRtSettings {
  ipAddress: string;
  operator: string;
  username?: string;
  password?: string;
  workMode: EpsonWorkMode;
  useCapacitorHttpFallback: boolean;
  printNonFiscalOnInvoice: boolean;
}

export interface EpsonFiscalSettings {
  activeDriver: RtDriverBrand;
  workMode: EpsonWorkMode;
  ipAddress: string;
  protocol: EpsonHttpProtocol;
  operator: string;
  vatVentilationDepartment: number;
  customQ3x: CustomQ3xRtSettings;
}

export type LoyaltyQrTargetMode =
  | 'external-url'
  | 'custom-template'
  | 'token-only'
  | 'json';

export interface LoyaltyQrConfig {
  mode: LoyaltyQrTargetMode;
  externalAppUrl: string;
  queryParamName?: string;
  customTemplate?: string;
  puntiEmail?: string;
  puntiPassword?: string;
  configVersion?: number;
}

export interface StoreSettings {
  storeName: string;
  address: string;
  phone?: string;
  vatNumber: string;
  receiptFooter: string;
  vatMode: VatMode;
  ventilationPurchases: VentilationPurchases;
  connections?: HardwareConnections;
  loyaltyQr?: LoyaltyQrConfig;
}

export type CashSessionStatus = 'aperta' | 'chiusa';
export type CashMovementType = 'vendita' | 'entrata' | 'uscita';

export interface CashMovement {
  id: string;
  sessioneId?: string | null;
  tipo: CashMovementType;
  metodoPagamento: PaymentMethod;
  importo: number;
  descrizione: string;
  riferimentoScontrino: string | null;
  createdAt: string;
}

export interface CashSession {
  id: string;
  aperturaOra: string;
  chiusuraOra: string | null;
  stato: CashSessionStatus;
  fondoIniziale: number;
  totaleContantiAtteso: number;
  totaleContantiContati: number | null;
  totaleCarta: number;
  differenza: number | null;
  noteChiusura: string | null;
}

export interface ActiveCashSessionSummary {
  session: CashSession;
  venditeContanti: number;
  entrateContanti: number;
  usciteContanti: number;
  totaleContantiAtteso: number;
  totalePos: number;
  totaleCartaCredito: number;
  totaleCarta: number;
  movimenti: CashMovement[];
}

export interface CashSessionStateResponse {
  activeSession: ActiveCashSessionSummary | null;
  closedSessions: CashSession[];
}

export interface SupabaseComandaItem {
  id: string;
  name: string;
  category: Category;
  unit: SaleUnit;
  unitPrice: number;
  vatRate: VatRate;
  quantityOrGrams: number;
  notes: string[];
}

export interface LoadedComanda {
  orderId: string;
  orderNumber: string;
  status: string;
  customerName?: string;
  tableNumber?: number;
  deliveryMode?: string;
  pickupDate?: string;
  pickupTime?: string;
  total: number;
  items: SupabaseComandaItem[];
  loyaltyQrToken?: string;
  loyaltyPoints?: number;
}

export type ZClosureAdEStatus = 'inviata' | 'non_inviata';

export type ZClosureSource =
  | 'custom-q3x-rt'
  | 'epson-rt'
  | 'chiusura-cassa'
  | 'overdue-2am';

export interface ClosureXmlSummary {
  businessDay?: string;
  receiptsCount?: number;
  voidedCount?: number;
  voidedTotal?: number;
  includeMonetaryTotals?: boolean;
  totalGross?: number;
  cashTotal?: number;
  cardTotal?: number;
  adEStatus?: ZClosureAdEStatus;
  adESentAt?: string;
  adEMessage?: string;
  unsentZCount?: number;
}

export interface ZClosureRecord {
  id: string;
  zNumber: number;
  timestamp: string;
  businessDay: string;
  source: ZClosureSource;
  workMode: EpsonWorkMode;
  endpointUrl: string;
  receiptsCount: number;
  voidedCount: number;
  voidedTotal?: number;
  totalGross?: number;
  cashTotal?: number;
  cardTotal?: number;
  adEStatus: ZClosureAdEStatus;
  adESentAt?: string;
  adEMessage: string;
  xmlSent: string;
  slipPrintedForUnsent?: boolean;
}

