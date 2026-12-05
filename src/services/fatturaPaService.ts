import {
  ArubaSdiSettings,
  CartItem,
  CustomerType,
  FatturaCliente,
  FatturaEmessa,
  FatturaStatus,
  PaymentMethod,
  StoreSettings,
  VatBreakdownRow,
  VatRate,
} from '../types/pos';
import { calculateLineTotal, roundCurrency } from '../utils/posCalculations';

export const FATTURE_STORAGE_KEY = 'morrone_fatture_emesse_v1';
export const FATTURE_PURGE_RESET_KEY = 'morrone_purge_local_fatture_v3';
export const ARUBA_SETTINGS_STORAGE_KEY = 'morrone_aruba_sdi_settings_v1';

function ensureOneTimeFatturePurge(): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.localStorage.getItem(FATTURE_PURGE_RESET_KEY) !== '1') {
      window.localStorage.removeItem(FATTURE_STORAGE_KEY);
      window.localStorage.setItem(FATTURE_PURGE_RESET_KEY, '1');
    }
  } catch {
    // Ignore storage access errors
  }
}

ensureOneTimeFatturePurge();

export const ARUBA_UPLOAD_REMINDER_MESSAGE =
  "Fattura salvata: scarica l'XML e caricalo su Aruba Fatturazione Elettronica";

/**
 * Dati fissi obbligatori del Cedente/Prestatore (Emittente FatturaPA 1.2)
 * e dell'Intermediario/Trasmittente Aruba PEC.
 * Nota: Questi dati non devono MAI essere inseriti automaticamente nei campi del Cliente (<CessionarioCommittente>).
 */
export const CEDENTE_PRESTATORE_FISSO = {
  denominazione: 'Panificio Morrone Cosimo',
  idPaese: 'IT',
  partitaIva: '03471610731',
  codiceFiscale: 'MRRCSM77S02E882Q',
  indirizzo: 'Via delle Sirene SNC',
  cap: '74020',
  comune: 'Torricella',
  provincia: 'TA',
  nazione: 'IT',
  regimeFiscale: 'RF01',
  codiceDestinatarioSdi: 'KRRH6B9',
  arubaTrasmittenteIdPaese: 'IT',
  arubaTrasmittenteIdCodice: '01879020517',
} as const;

export const DEFAULT_ARUBA_SDI_SETTINGS: ArubaSdiSettings = {
  username: '',
  password: '',
  authUrl: 'https://api.fatturazioneelettronica.aruba.it/auth/signin',
  uploadUrl: 'https://api.fatturazioneelettronica.aruba.it/services/invoice/upload',
};

export const DEFAULT_FATTURA_CLIENTE: FatturaCliente = {
  tipoCliente: 'azienda',
  ragioneSociale: '',
  partitaIva: '',
  codiceFiscale: '',
  codiceDestinatario: '0000000',
  pec: '',
  indirizzo: '',
  cap: '',
  comune: '',
  provincia: '',
  emailCortesia: '',
  note: '',
};

export function loadArubaSdiSettings(): ArubaSdiSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_ARUBA_SDI_SETTINGS };
  try {
    const raw = window.localStorage.getItem(ARUBA_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ARUBA_SDI_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ArubaSdiSettings>;
    return {
      username: typeof parsed.username === 'string' ? parsed.username.trim() : '',
      password: typeof parsed.password === 'string' ? parsed.password : '',
      authUrl:
        typeof parsed.authUrl === 'string' && parsed.authUrl.trim()
          ? parsed.authUrl.trim()
          : DEFAULT_ARUBA_SDI_SETTINGS.authUrl,
      uploadUrl:
        typeof parsed.uploadUrl === 'string' && parsed.uploadUrl.trim()
          ? parsed.uploadUrl.trim()
          : DEFAULT_ARUBA_SDI_SETTINGS.uploadUrl,
    };
  } catch {
    return { ...DEFAULT_ARUBA_SDI_SETTINGS };
  }
}

export function saveArubaSdiSettings(settings: ArubaSdiSettings): ArubaSdiSettings {
  const normalized: ArubaSdiSettings = {
    username: settings.username.trim(),
    password: settings.password,
    authUrl: settings.authUrl.trim() || DEFAULT_ARUBA_SDI_SETTINGS.authUrl,
    uploadUrl: settings.uploadUrl.trim() || DEFAULT_ARUBA_SDI_SETTINGS.uploadUrl,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ARUBA_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage errors
    }
  }
  return normalized;
}

export function hasValidArubaCredentials(settings: ArubaSdiSettings): boolean {
  return Boolean(settings.username.trim() && settings.password.trim());
}

/**
 * Rigorous Lotteria degli Scontrini validation:
 * Accepts strictly 8 uppercase alphanumeric characters (^[A-Z0-9]{8}$).
 */
export function normalizeLotteryCodeInput(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function validateLotteryCode(raw: string): {
  valid: boolean;
  normalized: string;
  error: string | null;
} {
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed) {
    return { valid: true, normalized: '', error: null };
  }
  if (!/^[A-Z0-9]{8}$/.test(trimmed)) {
    return {
      valid: false,
      normalized: trimmed,
      error:
        'Codice Lotteria non valido: deve contenere esattamente 8 caratteri alfanumerici maiuscoli (es. A1B2C3D4).',
    };
  }
  return { valid: true, normalized: trimmed, error: null };
}

/**
 * Mandatory fiscal rule:
 * Lottery code can ONLY be transmitted for electronic payments (Carta / POS / Carta di Credito)
 * with total > 0.00 EUR, and NEVER for Cash ("Contanti") or Invoice ("Fattura").
 */
export function isLotteryEligibleForPayment(
  paymentMethod: PaymentMethod,
  totalGross: number,
  isInvoiceMode: boolean
): boolean {
  if (isInvoiceMode) return false;
  if (totalGross <= 0) return false;
  return paymentMethod === 'Carta / POS' || paymentMethod === 'Carta di Credito';
}

export function validateFatturaCliente(cliente: FatturaCliente): Record<string, string> {
  const errors: Record<string, string> = {};
  const tipo: CustomerType = cliente.tipoCliente;

  if (!cliente.ragioneSociale.trim()) {
    errors.ragioneSociale =
      tipo === 'privato'
        ? 'Inserisci Nome e Cognome.'
        : 'Inserisci la Ragione Sociale.';
  }

  const piva = cliente.partitaIva.trim();
  if (tipo !== 'privato') {
    if (!/^\d{11}$/.test(piva)) {
      errors.partitaIva = 'Partita IVA obbligatoria: esattamente 11 cifre numeriche.';
    }
  } else if (piva && !/^\d{11}$/.test(piva)) {
    errors.partitaIva = 'La Partita IVA deve contenere 11 cifre numeriche.';
  }

  const cf = cliente.codiceFiscale.trim().toUpperCase();
  if (tipo === 'privato' && !cf) {
    errors.codiceFiscale = 'Codice Fiscale obbligatorio per cliente Privato.';
  } else if (cf && !(/^[A-Z0-9]{16}$/.test(cf) || /^\d{11}$/.test(cf))) {
    errors.codiceFiscale =
      'Codice Fiscale non valido (16 caratteri alfanumerici o 11 cifre).';
  }

  const sdi = cliente.codiceDestinatario.trim().toUpperCase();
  if (!/^[A-Z0-9]{7}$/.test(sdi)) {
    errors.codiceDestinatario =
      'Codice Destinatario SDI non valido: 7 caratteri alfanumerici (oppure 0000000).';
  }

  const pec = cliente.pec.trim();
  if (pec && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pec)) {
    errors.pec = 'Indirizzo PEC non valido.';
  }

  const emailCortesia = (cliente.emailCortesia || '').trim();
  if (emailCortesia && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailCortesia)) {
    errors.emailCortesia = 'Indirizzo email copia di cortesia non valido.';
  }

  if (!cliente.indirizzo.trim()) {
    errors.indirizzo = 'Inserisci Via/Piazza e numero civico.';
  }
  if (!/^\d{5}$/.test(cliente.cap.trim())) {
    errors.cap = 'CAP non valido (5 cifre).';
  }
  if (!cliente.comune.trim()) {
    errors.comune = 'Inserisci il Comune.';
  }
  if (!/^[A-Z]{2}$/.test(cliente.provincia.trim().toUpperCase())) {
    errors.provincia = 'Provincia non valida (2 lettere, es. TA).';
  }

  return errors;
}

export interface InvoiceLineAnalytical {
  lineNumber: number;
  description: string;
  quantity: number;
  unitLabel: string;
  unitPriceGross: number;
  unitPriceNet: number;
  vatRate: VatRate;
  netTotal: number;
  vatTotal: number;
  grossTotal: number;
}

/**
 * Computes analytical VAT scorporo per item line (4%, 10%, 22%) for FatturaPA 1.2,
 * applying any cart discount proportionally so Imponibile + Imposta equals Total Gross.
 */
export function calculateInvoiceAnalyticalLines(
  items: CartItem[],
  discountAmount: number = 0
): {
  lines: InvoiceLineAnalytical[];
  riepilogo: VatBreakdownRow[];
  imponibileTotale: number;
  ivaTotale: number;
  totaleDocumento: number;
} {
  const rawTotals = items.map((item) =>
    calculateLineTotal(item.unit, item.unitPrice, item.quantityOrGrams)
  );
  const rawSubtotal = roundCurrency(rawTotals.reduce((acc, v) => acc + v, 0));
  const targetTotal = roundCurrency(Math.max(0, rawSubtotal - discountAmount));
  const discountRatio = rawSubtotal > 0 ? targetTotal / rawSubtotal : 1;

  let remainingTarget = targetTotal;
  const lines: InvoiceLineAnalytical[] = [];
  const summaryMap: Record<VatRate, { net: number; vat: number; gross: number }> = {
    4: { net: 0, vat: 0, gross: 0 },
    10: { net: 0, vat: 0, gross: 0 },
    22: { net: 0, vat: 0, gross: 0 },
  };

  items.forEach((item, index) => {
    const isLast = index === items.length - 1;
    const grossLine = isLast
      ? roundCurrency(remainingTarget)
      : roundCurrency(rawTotals[index] * discountRatio);
    remainingTarget = roundCurrency(remainingTarget - grossLine);

    const quantity =
      item.unit === 'kg'
        ? Math.max(0.001, Number((item.quantityOrGrams / 1000).toFixed(3)))
        : Math.max(1, item.quantityOrGrams);

    const vatRate: VatRate =
      item.vatRate === 4 || item.vatRate === 22 ? item.vatRate : 10;
    const netTotal = roundCurrency(grossLine / (1 + vatRate / 100));
    const vatTotal = roundCurrency(grossLine - netTotal);
    const unitPriceNet = Number((netTotal / quantity).toFixed(4));
    const unitPriceGross = roundCurrency(grossLine / quantity);

    summaryMap[vatRate].net = roundCurrency(summaryMap[vatRate].net + netTotal);
    summaryMap[vatRate].vat = roundCurrency(summaryMap[vatRate].vat + vatTotal);
    summaryMap[vatRate].gross = roundCurrency(summaryMap[vatRate].gross + grossLine);

    lines.push({
      lineNumber: index + 1,
      description: item.name,
      quantity,
      unitLabel: item.unit === 'kg' ? 'KG' : 'PZ',
      unitPriceGross,
      unitPriceNet,
      vatRate,
      netTotal,
      vatTotal,
      grossTotal: grossLine,
    });
  });

  const riepilogo: VatBreakdownRow[] = ([4, 10, 22] as VatRate[])
    .filter((rate) => summaryMap[rate].gross > 0)
    .map((rate) => ({
      rate,
      gross: summaryMap[rate].gross,
      net: summaryMap[rate].net,
      vat: summaryMap[rate].vat,
    }));

  const imponibileTotale = roundCurrency(
    riepilogo.reduce((acc, r) => acc + r.net, 0)
  );
  const ivaTotale = roundCurrency(riepilogo.reduce((acc, r) => acc + r.vat, 0));
  const totaleDocumento = roundCurrency(imponibileTotale + ivaTotale);

  return {
    lines,
    riepilogo,
    imponibileTotale,
    ivaTotale,
    totaleDocumento,
  };
}

function escapeXmlNode(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function resolveFatturaPaPaymentCode(method: PaymentMethod): 'MP01' | 'MP08' {
  return method === 'Contanti' ? 'MP01' : 'MP08';
}

/**
 * Generates FatturaPA 1.2 (FPR12) XML document compliant with Italian Agenzia delle Entrate & Aruba specs.
 * - <IdTrasmittente>: IT / 01879020517 (Aruba PEC)
 * - <CedentePrestatore>: Fixed data for Panificio Morrone Cosimo (P.IVA 03471610731, CF MRRCSM77S02E882Q, RF01)
 * - <CessionarioCommittente>: Strictly populated from the selected/entered buyer.
 */
export function buildFatturaPaXml(
  params: {
    numero: string;
    progressivoNumero: number;
    dataEmissione: string;
    cliente: FatturaCliente;
    items: CartItem[];
    discountAmount: number;
    paymentMethod: PaymentMethod;
  },
  _storeSettings?: StoreSettings
): string {
  const cliente = params.cliente;
  const sdiCode = (cliente.codiceDestinatario || '0000000').trim().toUpperCase();
  const dateStr = params.dataEmissione.slice(0, 10);
  const mpCode = resolveFatturaPaPaymentCode(params.paymentMethod);
  const analytical = calculateInvoiceAnalyticalLines(params.items, params.discountAmount);
  const progressivoInvio = String(params.progressivoNumero).padStart(5, '0');

  const linesXml = analytical.lines
    .map(
      (line) => `      <DettaglioLinee>
        <NumeroLinea>${line.lineNumber}</NumeroLinea>
        <Descrizione>${escapeXmlNode(line.description.slice(0, 1000))}</Descrizione>
        <Quantita>${line.quantity.toFixed(2)}</Quantita>
        <UnitaMisura>${line.unitLabel}</UnitaMisura>
        <PrezzoUnitario>${line.unitPriceNet.toFixed(4)}</PrezzoUnitario>
        <PrezzoTotale>${line.netTotal.toFixed(2)}</PrezzoTotale>
        <AliquotaIVA>${line.vatRate.toFixed(2)}</AliquotaIVA>
      </DettaglioLinee>`
    )
    .join('\n');

  const riepilogoXml = analytical.riepilogo
    .map(
      (row) => `      <DatiRiepilogo>
        <AliquotaIVA>${row.rate.toFixed(2)}</AliquotaIVA>
        <ImponibileImporto>${row.net.toFixed(2)}</ImponibileImporto>
        <Imposta>${row.vat.toFixed(2)}</Imposta>
        <EsigibilitaIVA>I</EsigibilitaIVA>
      </DatiRiepilogo>`
    )
    .join('\n');

  const customerFiscalBlock =
    cliente.partitaIva.trim()
      ? `<IdFiscaleIVA>
          <IdPaese>IT</IdPaese>
          <IdCodice>${escapeXmlNode(cliente.partitaIva.trim())}</IdCodice>
        </IdFiscaleIVA>${
          cliente.codiceFiscale.trim()
            ? `\n        <CodiceFiscale>${escapeXmlNode(
                cliente.codiceFiscale.trim().toUpperCase()
              )}</CodiceFiscale>`
            : ''
        }`
      : `<CodiceFiscale>${escapeXmlNode(
          cliente.codiceFiscale.trim().toUpperCase()
        )}</CodiceFiscale>`;

  const pecBlock =
    sdiCode === '0000000' && cliente.pec.trim()
      ? `\n      <PECDestinatario>${escapeXmlNode(cliente.pec.trim())}</PECDestinatario>`
      : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<p:FatturaElettronica versione="FPR12" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <FatturaElettronicaHeader>
    <DatiTrasmissione>
      <IdTrasmittente>
        <IdPaese>${CEDENTE_PRESTATORE_FISSO.arubaTrasmittenteIdPaese}</IdPaese>
        <IdCodice>${CEDENTE_PRESTATORE_FISSO.arubaTrasmittenteIdCodice}</IdCodice>
      </IdTrasmittente>
      <ProgressivoInvio>${progressivoInvio}</ProgressivoInvio>
      <FormatoTrasmissione>FPR12</FormatoTrasmissione>
      <CodiceDestinatario>${escapeXmlNode(sdiCode)}</CodiceDestinatario>${pecBlock}
    </DatiTrasmissione>
    <CedentePrestatore>
      <DatiAnagrafici>
        <IdFiscaleIVA>
          <IdPaese>${CEDENTE_PRESTATORE_FISSO.idPaese}</IdPaese>
          <IdCodice>${CEDENTE_PRESTATORE_FISSO.partitaIva}</IdCodice>
        </IdFiscaleIVA>
        <CodiceFiscale>${CEDENTE_PRESTATORE_FISSO.codiceFiscale}</CodiceFiscale>
        <Anagrafica>
          <Denominazione>${escapeXmlNode(CEDENTE_PRESTATORE_FISSO.denominazione)}</Denominazione>
        </Anagrafica>
        <RegimeFiscale>${CEDENTE_PRESTATORE_FISSO.regimeFiscale}</RegimeFiscale>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>${escapeXmlNode(CEDENTE_PRESTATORE_FISSO.indirizzo)}</Indirizzo>
        <CAP>${CEDENTE_PRESTATORE_FISSO.cap}</CAP>
        <Comune>${escapeXmlNode(CEDENTE_PRESTATORE_FISSO.comune)}</Comune>
        <Provincia>${CEDENTE_PRESTATORE_FISSO.provincia}</Provincia>
        <Nazione>${CEDENTE_PRESTATORE_FISSO.nazione}</Nazione>
      </Sede>
    </CedentePrestatore>
    <CessionarioCommittente>
      <DatiAnagrafici>
        ${customerFiscalBlock}
        <Anagrafica>
          <Denominazione>${escapeXmlNode(cliente.ragioneSociale.trim())}</Denominazione>
        </Anagrafica>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>${escapeXmlNode(cliente.indirizzo.trim())}</Indirizzo>
        <CAP>${escapeXmlNode(cliente.cap.trim())}</CAP>
        <Comune>${escapeXmlNode(cliente.comune.trim())}</Comune>
        <Provincia>${escapeXmlNode(cliente.provincia.trim().toUpperCase())}</Provincia>
        <Nazione>IT</Nazione>
      </Sede>
    </CessionarioCommittente>
  </FatturaElettronicaHeader>
  <FatturaElettronicaBody>
    <DatiGenerali>
      <DatiGeneraliDocumento>
        <TipoDocumento>TD01</TipoDocumento>
        <Divisa>EUR</Divisa>
        <Data>${dateStr}</Data>
        <Numero>${escapeXmlNode(params.numero)}</Numero>
        <ImportoTotaleDocumento>${analytical.totaleDocumento.toFixed(2)}</ImportoTotaleDocumento>
      </DatiGeneraliDocumento>
    </DatiGenerali>
    <DatiBeniServizi>
${linesXml}
${riepilogoXml}
    </DatiBeniServizi>
    <DatiPagamento>
      <CondizioniPagamento>TP02</CondizioniPagamento>
      <DettaglioPagamento>
        <ModalitaPagamento>${mpCode}</ModalitaPagamento>
        <DataScadenzaPagamento>${dateStr}</DataScadenzaPagamento>
        <ImportoPagamento>${analytical.totaleDocumento.toFixed(2)}</ImportoPagamento>
      </DettaglioPagamento>
    </DatiPagamento>
  </FatturaElettronicaBody>
</p:FatturaElettronica>`;
}

export function loadIssuedInvoices(): FatturaEmessa[] {
  if (typeof window === 'undefined') return [];
  ensureOneTimeFatturePurge();
  try {
    const raw = window.localStorage.getItem(FATTURE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as FatturaEmessa[]).map((item) => ({
      ...item,
      statoInvio:
        item.statoInvio === 'da_inviare' ? 'da_caricare_aruba' : item.statoInvio,
    }));
  } catch {
    return [];
  }
}

export function saveIssuedInvoices(list: FatturaEmessa[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FATTURE_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore quota errors
  }
}

export function clearIssuedInvoices(): FatturaEmessa[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(FATTURE_STORAGE_KEY);
      window.localStorage.setItem(FATTURE_PURGE_RESET_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }
  return [];
}

export function getNextInvoiceNumber(existing: FatturaEmessa[]): {
  progressivoNumero: number;
  numero: string;
} {
  const year = new Date().getFullYear();
  const sameYear = existing.filter(
    (f) => f.numero.includes(`/${year}`) || f.dataEmissione.startsWith(`${year}`)
  );
  const maxProg = sameYear.reduce(
    (max, f) => (f.progressivoNumero > max ? f.progressivoNumero : max),
    0
  );
  const nextProg = maxProg + 1;
  return {
    progressivoNumero: nextProg,
    numero: `FT-${year}/${String(nextProg).padStart(3, '0')}`,
  };
}

/**
 * Official SDI filename format ready for Aruba Fatturazione Elettronica:
 * IT03471610731_<Progressivo5Cifre>.xml (e.g. IT03471610731_00001.xml)
 */
export function getFatturaXmlFileName(fattura: Pick<FatturaEmessa, 'progressivoNumero'>): string {
  const prog5 = String(Math.max(1, fattura.progressivoNumero || 1)).padStart(5, '0');
  return `IT${CEDENTE_PRESTATORE_FISSO.partitaIva}_${prog5}.xml`;
}

export function downloadFatturaXmlFile(fattura: FatturaEmessa): string {
  const filename = getFatturaXmlFileName(fattura);
  try {
    const blob = new Blob([fattura.xmlContent], {
      type: 'application/xml;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch {
    // Ignore blob download errors
  }
  return filename;
}

function encodeUtf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * [INTEGRAZIONE REALE API ARUBA FATTURAZIONE ELETTRONICA]
 * Nessuna simulazione fittizia:
 * - Se mancano username/password API Aruba nelle impostazioni, mantiene stato "da_caricare_aruba"
 *   e avvisa di scaricare l'XML ufficiale e caricarlo su Aruba.
 * - Se presenti, esegue autenticazione POST su /auth/signin e invio XML Base64 POST su /services/invoice/upload.
 */
export async function sendFatturaToArubaApi(
  fattura: FatturaEmessa,
  overrideSettings?: ArubaSdiSettings
): Promise<{
  ok: boolean;
  missingCredentials?: boolean;
  newStatus: FatturaStatus;
  sdiNote: string;
}> {
  if (!fattura.xmlContent.includes('<p:FatturaElettronica')) {
    return {
      ok: false,
      newStatus: 'scartata',
      sdiNote: 'Tracciato XML FatturaPA non valido.',
    };
  }

  const settings = overrideSettings || loadArubaSdiSettings();
  if (!hasValidArubaCredentials(settings)) {
    return {
      ok: false,
      missingCredentials: true,
      newStatus: 'da_caricare_aruba',
      sdiNote: ARUBA_UPLOAD_REMINDER_MESSAGE,
    };
  }

  const authController = new AbortController();
  const authTimeout = window.setTimeout(() => authController.abort(), 12000);

  try {
    // Step 1: Autenticazione OAuth2 Password Grant su Aruba Fatturazione Elettronica
    const authBody = new URLSearchParams({
      grant_type: 'password',
      username: settings.username.trim(),
      password: settings.password,
    });

    const authResponse = await fetch(settings.authUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: authBody.toString(),
      signal: authController.signal,
    });
    window.clearTimeout(authTimeout);

    const authText = await authResponse.text().catch(() => '');
    let authJson: Record<string, unknown> = {};
    try {
      authJson = authText ? (JSON.parse(authText) as Record<string, unknown>) : {};
    } catch {
      authJson = {};
    }

    if (!authResponse.ok) {
      const apiErr =
        (typeof authJson.error_description === 'string' && authJson.error_description) ||
        (typeof authJson.errorDescription === 'string' && authJson.errorDescription) ||
        (typeof authJson.message === 'string' && authJson.message) ||
        authText.slice(0, 140) ||
        authResponse.statusText;
      return {
        ok: false,
        newStatus: 'da_caricare_aruba',
        sdiNote: `Autenticazione Aruba fallita (HTTP ${authResponse.status}): ${apiErr}`,
      };
    }

    const accessToken =
      typeof authJson.access_token === 'string' ? authJson.access_token : '';
    if (!accessToken) {
      return {
        ok: false,
        newStatus: 'da_caricare_aruba',
        sdiNote:
          'Risposta Aruba priva di access_token. Verifica credenziali API in Impostazioni.',
      };
    }

    // Step 2: Upload XML Base64 verso https://api.fatturazioneelettronica.aruba.it/services/invoice/upload
    const uploadController = new AbortController();
    const uploadTimeout = window.setTimeout(() => uploadController.abort(), 15000);

    try {
      const xmlBase64 = encodeUtf8ToBase64(fattura.xmlContent);
      const uploadResponse = await fetch(settings.uploadUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          dataFile: xmlBase64,
          credential: null,
          domain: null,
        }),
        signal: uploadController.signal,
      });
      window.clearTimeout(uploadTimeout);

      const uploadText = await uploadResponse.text().catch(() => '');
      let uploadJson: Record<string, unknown> = {};
      try {
        uploadJson = uploadText
          ? (JSON.parse(uploadText) as Record<string, unknown>)
          : {};
      } catch {
        uploadJson = {};
      }

      if (!uploadResponse.ok) {
        const errMsg =
          (typeof uploadJson.errorDescription === 'string' &&
            uploadJson.errorDescription) ||
          (typeof uploadJson.message === 'string' && uploadJson.message) ||
          uploadText.slice(0, 160) ||
          uploadResponse.statusText;
        return {
          ok: false,
          newStatus: uploadResponse.status === 400 ? 'scartata' : 'da_caricare_aruba',
          sdiNote: `Errore invio Aruba (HTTP ${uploadResponse.status}): ${errMsg}`,
        };
      }

      const errorCode =
        typeof uploadJson.errorCode === 'string' ? uploadJson.errorCode : '';
      if (errorCode && errorCode !== '0000') {
        const desc =
          typeof uploadJson.errorDescription === 'string'
            ? uploadJson.errorDescription
            : 'Errore restituito da Aruba';
        return {
          ok: false,
          newStatus: 'scartata',
          sdiNote: `Aruba ha segnalato errore (${errorCode}): ${desc}`,
        };
      }

      const uploadFileName =
        typeof uploadJson.uploadFileName === 'string' && uploadJson.uploadFileName
          ? ` (${uploadJson.uploadFileName})`
          : '';

      return {
        ok: true,
        newStatus: 'inviata',
        sdiNote: `Caricata su API Aruba${uploadFileName} il ${new Date().toLocaleString(
          'it-IT'
        )}`,
      };
    } catch (uploadErr) {
      window.clearTimeout(uploadTimeout);
      const msg =
        uploadErr instanceof DOMException && uploadErr.name === 'AbortError'
          ? 'Timeout connessione verso API Aruba upload (15s).'
          : uploadErr instanceof Error
          ? uploadErr.message
          : 'Errore di rete durante upload Aruba';
      return {
        ok: false,
        newStatus: 'da_caricare_aruba',
        sdiNote: `Invio API Aruba non riuscito (${msg}). Scarica ${getFatturaXmlFileName(
          fattura
        )} e caricalo manualmente sul portale Aruba.`,
      };
    }
  } catch (err) {
    window.clearTimeout(authTimeout);
    const msg =
      err instanceof DOMException && err.name === 'AbortError'
        ? 'Timeout connessione verso autenticazione API Aruba (12s).'
        : err instanceof Error
        ? err.message
        : 'Errore di rete / CORS';
    return {
      ok: false,
      newStatus: 'da_caricare_aruba',
      sdiNote: `Impossibile contattare API Aruba dal browser (${msg}). Scarica ${getFatturaXmlFileName(
        fattura
      )} e caricalo manualmente su Aruba Fatturazione Elettronica.`,
    };
  }
}
