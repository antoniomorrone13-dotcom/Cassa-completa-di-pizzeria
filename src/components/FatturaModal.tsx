import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileCode2,
  FileText,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import {
  ARUBA_UPLOAD_REMINDER_MESSAGE,
  DEFAULT_FATTURA_CLIENTE,
  buildFatturaPaXml,
  calculateInvoiceAnalyticalLines,
  getNextInvoiceNumber,
  hasValidArubaCredentials,
  loadArubaSdiSettings,
  loadIssuedInvoices,
  resolveFatturaPaPaymentCode,
  validateFatturaCliente,
} from '../services/fatturaPaService';
import {
  findExistingRubricaMatch,
  loadRubricaClienti,
  searchRubricaClienti,
  upsertRubricaCliente,
} from '../services/rubricaClientiService';
import {
  CartItem,
  CustomerType,
  FatturaCliente,
  FatturaEmessa,
  PaymentMethod,
  RubricaCliente,
  StoreSettings,
} from '../types/pos';
import { formatCurrency } from '../utils/posCalculations';

interface FatturaModalProps {
  isOpen: boolean;
  items: CartItem[];
  discountAmount: number;
  paymentMethod: PaymentMethod;
  storeSettings: StoreSettings;
  rubricaClienti?: RubricaCliente[];
  onRubricaUpdated?: (next: RubricaCliente[]) => void;
  defaultPrintNonFiscalSlip?: boolean;
  isSubmitting?: boolean;
  onEmitFattura: (payload: {
    fattura: FatturaEmessa;
    printNonFiscalCourtesySlip: boolean;
  }) => void;
  onClose: () => void;
}

export const FatturaModal: React.FC<FatturaModalProps> = ({
  isOpen,
  items,
  discountAmount,
  paymentMethod,
  storeSettings,
  rubricaClienti,
  onRubricaUpdated,
  defaultPrintNonFiscalSlip = true,
  isSubmitting = false,
  onEmitFattura,
  onClose,
}) => {
  const [cliente, setCliente] = useState<FatturaCliente>({
    ...DEFAULT_FATTURA_CLIENTE,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [printNonFiscalSlip, setPrintNonFiscalSlip] = useState<boolean>(
    defaultPrintNonFiscalSlip
  );
  const [rubricaList, setRubricaList] = useState<RubricaCliente[]>([]);
  const [rubricaSearch, setRubricaSearch] = useState<string>('');
  const [isRubricaFocused, setIsRubricaFocused] = useState<boolean>(false);
  const [selectedRubricaId, setSelectedRubricaId] = useState<string | null>(null);
  const [saveInRubrica, setSaveInRubrica] = useState<boolean>(true);

  const arubaConfigured = useMemo(
    () => (isOpen ? hasValidArubaCredentials(loadArubaSdiSettings()) : false),
    [isOpen]
  );

  // Regola fondamentale: all'apertura i campi del Cliente restano sempre vuoti (mai precompilati con il Cedente)
  useEffect(() => {
    if (isOpen) {
      setCliente({ ...DEFAULT_FATTURA_CLIENTE });
      setErrors({});
      setPrintNonFiscalSlip(defaultPrintNonFiscalSlip);
      setRubricaSearch('');
      setIsRubricaFocused(false);
      setSelectedRubricaId(null);
      setSaveInRubrica(true);
      setRubricaList(rubricaClienti || loadRubricaClienti());
    }
  }, [isOpen, defaultPrintNonFiscalSlip, rubricaClienti]);

  const rubricaMatches = useMemo(() => {
    const base = searchRubricaClienti(rubricaList, rubricaSearch);
    return base.slice(0, 8);
  }, [rubricaList, rubricaSearch]);

  const matchedExistingCliente = useMemo(
    () => findExistingRubricaMatch(rubricaList, cliente),
    [rubricaList, cliente]
  );

  const analytical = useMemo(
    () => calculateInvoiceAnalyticalLines(items, discountAmount),
    [items, discountAmount]
  );

  const mpCode = resolveFatturaPaPaymentCode(paymentMethod);

  if (!isOpen) return null;

  const updateField = <K extends keyof FatturaCliente>(
    field: K,
    value: FatturaCliente[K]
  ) => {
    setCliente((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleSelectRubricaCliente = (rc: RubricaCliente) => {
    setCliente({
      tipoCliente: rc.tipoCliente,
      ragioneSociale: rc.ragioneSociale,
      partitaIva: rc.partitaIva,
      codiceFiscale: rc.codiceFiscale,
      codiceDestinatario: rc.codiceDestinatario || '0000000',
      pec: rc.pec,
      indirizzo: rc.indirizzo,
      cap: rc.cap,
      comune: rc.comune,
      provincia: rc.provincia,
      emailCortesia: rc.emailCortesia || '',
      note: rc.note || '',
    });
    setSelectedRubricaId(rc.id);
    setRubricaSearch('');
    setIsRubricaFocused(false);
    setErrors({});
    setSaveInRubrica(false);
  };

  const handleResetClienteFields = () => {
    setCliente({ ...DEFAULT_FATTURA_CLIENTE });
    setSelectedRubricaId(null);
    setSaveInRubrica(true);
    setErrors({});
  };

  const handleTipoChange = (tipo: CustomerType) => {
    setCliente((prev) => ({
      ...prev,
      tipoCliente: tipo,
      codiceDestinatario:
        tipo === 'privato' ? '0000000' : prev.codiceDestinatario || '0000000',
    }));
    setErrors({});
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || items.length === 0) return;

    const normalizedCliente: FatturaCliente = {
      ...cliente,
      ragioneSociale: cliente.ragioneSociale.trim(),
      partitaIva: cliente.partitaIva.replace(/\D/g, '').slice(0, 11),
      codiceFiscale: cliente.codiceFiscale.trim().toUpperCase(),
      codiceDestinatario: (
        cliente.codiceDestinatario.trim().toUpperCase() || '0000000'
      ).slice(0, 7),
      pec: cliente.pec.trim().toLowerCase(),
      indirizzo: cliente.indirizzo.trim(),
      cap: cliente.cap.replace(/\D/g, '').slice(0, 5),
      comune: cliente.comune.trim(),
      provincia: cliente.provincia.trim().toUpperCase().slice(0, 2),
      emailCortesia: (cliente.emailCortesia || '').trim().toLowerCase(),
      note: (cliente.note || '').trim(),
    };

    const validationErrors = validateFatturaCliente(normalizedCliente);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    if (saveInRubrica) {
      const rubricaRes = upsertRubricaCliente(
        normalizedCliente,
        selectedRubricaId || undefined
      );
      setRubricaList(rubricaRes.list);
      onRubricaUpdated?.(rubricaRes.list);
    }

    const existing = loadIssuedInvoices();
    const { progressivoNumero, numero } = getNextInvoiceNumber(existing);
    const dataEmissione = new Date().toISOString();

    const xmlContent = buildFatturaPaXml(
      {
        numero,
        progressivoNumero,
        dataEmissione,
        cliente: normalizedCliente,
        items,
        discountAmount,
        paymentMethod,
      },
      storeSettings
    );

    const fattura: FatturaEmessa = {
      id: `ft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      numero,
      progressivoNumero,
      dataEmissione,
      cliente: normalizedCliente,
      items,
      vatBreakdown: analytical.riepilogo,
      imponibileTotale: analytical.imponibileTotale,
      ivaTotale: analytical.ivaTotale,
      totaleDocumento: analytical.totaleDocumento,
      discountAmount,
      paymentMethod,
      modalitaPagamentoCodice: mpCode,
      statoInvio: 'da_caricare_aruba',
      sdiNote: arubaConfigured
        ? 'Pronta per invio tramite API Aruba'
        : ARUBA_UPLOAD_REMINDER_MESSAGE,
      xmlContent,
    };

    onEmitFattura({
      fattura,
      printNonFiscalCourtesySlip: printNonFiscalSlip,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fattura-modal-title"
    >
      <div className="w-full max-w-3xl max-h-[94vh] bg-white rounded-2xl border border-stone-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-stone-200 bg-stone-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-orange-700 text-white flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="fattura-modal-title"
                className="text-base sm:text-lg font-extrabold text-stone-900 truncate"
              >
                Anagrafica Cliente — Fattura Elettronica (FPR12)
              </h2>
              <p className="text-xs text-stone-500 truncate">
                Pagamento: {paymentMethod} ({mpCode}) · Totale{' '}
                {formatCurrency(analytical.totaleDocumento)}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Chiudi emissione fattura"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-200/70 hover:text-stone-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 flex flex-col min-h-0 overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto pos-scroll p-4 sm:p-5 space-y-4">
            {/* Anti-Duplication Fiscal Rule Banner */}
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 flex items-start gap-2.5 text-xs text-emerald-950">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-extrabold">
                  Anti-duplicazione IVA attiva: nessuno scontrino fiscale RT verrà emesso
                </p>
                <p className="text-[11px] text-emerald-900 mt-0.5">
                  Emittente XML: Panificio Morrone Cosimo (P.IVA 03471610731 · Trasmittente
                  Aruba 01879020517).{' '}
                  {!arubaConfigured &&
                    'Credenziali API Aruba non configurate: stato iniziale "Da caricare su Aruba".'}
                </p>
              </div>
            </div>

            {/* Rubrica Clienti Instant Search Bar */}
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 space-y-2 relative">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="fattura-rubrica-search"
                  className="text-xs font-extrabold text-stone-800"
                >
                  Seleziona da Rubrica Clienti ({rubricaList.length})
                </label>
                {(selectedRubricaId || cliente.ragioneSociale) && (
                  <button
                    type="button"
                    onClick={handleResetClienteFields}
                    className="text-[11px] font-bold text-orange-700 hover:text-orange-800 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Pulisci campi cliente</span>
                  </button>
                )}
              </div>

              <div className="relative">
                <div className="flex items-center rounded-xl border border-stone-300 bg-white px-3 focus-within:ring-2 focus-within:ring-orange-600">
                  <Search className="w-4 h-4 text-stone-500 shrink-0" />
                  <input
                    id="fattura-rubrica-search"
                    type="text"
                    value={rubricaSearch}
                    onFocus={() => setIsRubricaFocused(true)}
                    onBlur={() => {
                      window.setTimeout(() => setIsRubricaFocused(false), 180);
                    }}
                    onChange={(e) => {
                      setRubricaSearch(e.target.value);
                      setIsRubricaFocused(true);
                    }}
                    placeholder="Cerca cliente in rubrica (nome o P.IVA)..."
                    className="w-full h-10 px-2.5 bg-transparent text-xs sm:text-sm font-semibold text-stone-900 placeholder:text-stone-400 focus:outline-none"
                  />
                  {rubricaSearch && (
                    <button
                      type="button"
                      onClick={() => setRubricaSearch('')}
                      aria-label="Svuota ricerca rubrica"
                      className="p-1 rounded-md text-stone-400 hover:text-stone-700"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {(isRubricaFocused || rubricaSearch.trim().length > 0) &&
                  rubricaList.length > 0 && (
                    <div className="mt-1.5 rounded-xl border border-stone-200 bg-white shadow-lg max-h-52 overflow-y-auto divide-y divide-stone-100">
                      {rubricaMatches.length === 0 ? (
                        <div className="px-3.5 py-2.5 text-xs text-stone-500">
                          Nessun cliente corrispondente in rubrica. Compila i campi qui
                          sotto per salvarlo automaticamente.
                        </div>
                      ) : (
                        rubricaMatches.map((rc) => (
                          <button
                            key={rc.id}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => handleSelectRubricaCliente(rc)}
                            className="w-full px-3.5 py-2.5 text-left hover:bg-orange-50 flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-extrabold text-stone-900 truncate">
                                {rc.ragioneSociale}
                              </p>
                              <p className="text-[11px] text-stone-600 font-mono-num truncate">
                                {rc.partitaIva
                                  ? `P.IVA ${rc.partitaIva}`
                                  : `C.F. ${rc.codiceFiscale}`}{' '}
                                · {rc.comune} ({rc.provincia}) · SDI{' '}
                                {rc.codiceDestinatario}
                                {rc.note ? ` · ${rc.note}` : ''}
                              </p>
                            </div>
                            <span className="text-[11px] font-bold text-orange-700 shrink-0">
                              Compila
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
              </div>

              {selectedRubricaId && (
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Cliente selezionato dalla rubrica:{' '}
                    {cliente.ragioneSociale}
                    {cliente.note ? ` (${cliente.note})` : ''}
                  </span>
                </div>
              )}
            </div>

            {/* Customer Type Selector */}
            <div>
              <span className="block text-xs font-bold text-stone-700 mb-1.5">
                Tipo Cliente
              </span>
              <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-stone-100 border border-stone-200">
                {(
                  [
                    { id: 'azienda' as CustomerType, label: 'Azienda / SRL', Icon: Building2 },
                    {
                      id: 'ditta_individuale' as CustomerType,
                      label: 'Ditta Individuale',
                      Icon: Building2,
                    },
                    { id: 'privato' as CustomerType, label: 'Privato (B2C)', Icon: User },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = cliente.tipoCliente === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleTipoChange(id)}
                      className={`h-11 px-2.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        active
                          ? 'bg-stone-900 text-white shadow-xs'
                          : 'text-stone-700 hover:bg-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Main Anagrafica Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-12">
                <label
                  htmlFor="ft-ragione-sociale"
                  className="block text-xs font-bold text-stone-700 mb-1"
                >
                  {cliente.tipoCliente === 'privato'
                    ? 'Nome e Cognome *'
                    : 'Ragione Sociale / Denominazione *'}
                </label>
                <input
                  id="ft-ragione-sociale"
                  type="text"
                  value={cliente.ragioneSociale}
                  onChange={(e) => updateField('ragioneSociale', e.target.value)}
                  placeholder={
                    cliente.tipoCliente === 'privato'
                      ? 'Es. Mario Rossi'
                      : 'Es. Ristorante Da Luigi S.r.l.'
                  }
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 text-sm font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
                {errors.ragioneSociale && (
                  <p className="text-[11px] font-bold text-red-700 mt-1">
                    {errors.ragioneSociale}
                  </p>
                )}
              </div>

              <div className="sm:col-span-6">
                <label
                  htmlFor="ft-piva"
                  className="block text-xs font-bold text-stone-700 mb-1"
                >
                  Partita IVA {cliente.tipoCliente !== 'privato' ? '(11 cifre) *' : '(opzionale)'}
                </label>
                <input
                  id="ft-piva"
                  type="text"
                  inputMode="numeric"
                  maxLength={11}
                  value={cliente.partitaIva}
                  onChange={(e) =>
                    updateField(
                      'partitaIva',
                      e.target.value.replace(/\D/g, '').slice(0, 11)
                    )
                  }
                  placeholder="01234567890"
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 font-mono-num text-sm font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
                {errors.partitaIva && (
                  <p className="text-[11px] font-bold text-red-700 mt-1">
                    {errors.partitaIva}
                  </p>
                )}
              </div>

              <div className="sm:col-span-6">
                <label
                  htmlFor="ft-cf"
                  className="block text-xs font-bold text-stone-700 mb-1"
                >
                  Codice Fiscale {cliente.tipoCliente === 'privato' ? '*' : '(16 car. o 11 cifre)'}
                </label>
                <input
                  id="ft-cf"
                  type="text"
                  maxLength={16}
                  value={cliente.codiceFiscale}
                  onChange={(e) =>
                    updateField(
                      'codiceFiscale',
                      e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16)
                    )
                  }
                  placeholder="RSSMRA80A01H501U"
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 font-mono-num text-sm font-bold uppercase text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
                {errors.codiceFiscale && (
                  <p className="text-[11px] font-bold text-red-700 mt-1">
                    {errors.codiceFiscale}
                  </p>
                )}
              </div>

              <div className="sm:col-span-5">
                <label
                  htmlFor="ft-sdi"
                  className="block text-xs font-bold text-stone-700 mb-1"
                >
                  Codice Destinatario SDI (7 car.) *
                </label>
                <input
                  id="ft-sdi"
                  type="text"
                  maxLength={7}
                  value={cliente.codiceDestinatario}
                  onChange={(e) =>
                    updateField(
                      'codiceDestinatario',
                      e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7)
                    )
                  }
                  placeholder="0000000"
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 font-mono-num text-sm font-extrabold uppercase text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
                {errors.codiceDestinatario && (
                  <p className="text-[11px] font-bold text-red-700 mt-1">
                    {errors.codiceDestinatario}
                  </p>
                )}
              </div>

              <div className="sm:col-span-7">
                <label
                  htmlFor="ft-pec"
                  className="block text-xs font-bold text-stone-700 mb-1"
                >
                  PEC Destinatario (se SDI = 0000000)
                </label>
                <input
                  id="ft-pec"
                  type="email"
                  value={cliente.pec}
                  onChange={(e) => updateField('pec', e.target.value)}
                  placeholder="fatture@pec.azienda.it"
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 text-sm font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
                {errors.pec && (
                  <p className="text-[11px] font-bold text-red-700 mt-1">
                    {errors.pec}
                  </p>
                )}
              </div>

              <div className="sm:col-span-12">
                <label
                  htmlFor="ft-indirizzo"
                  className="block text-xs font-bold text-stone-700 mb-1"
                >
                  Indirizzo (Via / Piazza e Civico) *
                </label>
                <input
                  id="ft-indirizzo"
                  type="text"
                  value={cliente.indirizzo}
                  onChange={(e) => updateField('indirizzo', e.target.value)}
                  placeholder="Via Roma 15"
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 text-sm font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
                {errors.indirizzo && (
                  <p className="text-[11px] font-bold text-red-700 mt-1">
                    {errors.indirizzo}
                  </p>
                )}
              </div>

              <div className="sm:col-span-3">
                <label
                  htmlFor="ft-cap"
                  className="block text-xs font-bold text-stone-700 mb-1"
                >
                  CAP *
                </label>
                <input
                  id="ft-cap"
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  value={cliente.cap}
                  onChange={(e) =>
                    updateField('cap', e.target.value.replace(/\D/g, '').slice(0, 5))
                  }
                  placeholder="74020"
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 font-mono-num text-sm font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
                {errors.cap && (
                  <p className="text-[11px] font-bold text-red-700 mt-1">
                    {errors.cap}
                  </p>
                )}
              </div>

              <div className="sm:col-span-6">
                <label
                  htmlFor="ft-comune"
                  className="block text-xs font-bold text-stone-700 mb-1"
                >
                  Comune *
                </label>
                <input
                  id="ft-comune"
                  type="text"
                  value={cliente.comune}
                  onChange={(e) => updateField('comune', e.target.value)}
                  placeholder="Torricella"
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 text-sm font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
                {errors.comune && (
                  <p className="text-[11px] font-bold text-red-700 mt-1">
                    {errors.comune}
                  </p>
                )}
              </div>

              <div className="sm:col-span-3">
                <label
                  htmlFor="ft-provincia"
                  className="block text-xs font-bold text-stone-700 mb-1"
                >
                  Prov. *
                </label>
                <input
                  id="ft-provincia"
                  type="text"
                  maxLength={2}
                  value={cliente.provincia}
                  onChange={(e) =>
                    updateField(
                      'provincia',
                      e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2)
                    )
                  }
                  placeholder="TA"
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 font-mono-num text-sm font-extrabold uppercase text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
                {errors.provincia && (
                  <p className="text-[11px] font-bold text-red-700 mt-1">
                    {errors.provincia}
                  </p>
                )}
              </div>

              <div className="sm:col-span-6">
                <label
                  htmlFor="ft-email-cortesia"
                  className="block text-xs font-bold text-stone-700 mb-1"
                >
                  Email Copia di Cortesia (opzionale)
                </label>
                <input
                  id="ft-email-cortesia"
                  type="email"
                  value={cliente.emailCortesia || ''}
                  onChange={(e) => updateField('emailCortesia', e.target.value)}
                  placeholder="amministrazione@cliente.it"
                  className="w-full h-10 px-3.5 rounded-xl border border-stone-300 text-xs sm:text-sm font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
                {errors.emailCortesia && (
                  <p className="text-[11px] font-bold text-red-700 mt-1">
                    {errors.emailCortesia}
                  </p>
                )}
              </div>

              <div className="sm:col-span-6">
                <label
                  htmlFor="ft-note"
                  className="block text-xs font-bold text-stone-700 mb-1"
                >
                  Note Cliente (opzionale)
                </label>
                <input
                  id="ft-note"
                  type="text"
                  value={cliente.note || ''}
                  onChange={(e) => updateField('note', e.target.value)}
                  placeholder="Es. Listino ingrosso / Consegna ore 07:00"
                  className="w-full h-10 px-3.5 rounded-xl border border-stone-300 text-xs sm:text-sm font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>
            </div>

            {/* Save in Rubrica Checkbox */}
            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-orange-200 bg-orange-50/60 cursor-pointer">
              <input
                type="checkbox"
                checked={saveInRubrica}
                onChange={(e) => setSaveInRubrica(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-orange-700 rounded"
              />
              <div className="text-xs">
                <span className="font-extrabold text-stone-900">
                  {matchedExistingCliente
                    ? 'Aggiorna i dati di questo cliente in rubrica'
                    : 'Salva questo nuovo cliente in rubrica'}
                </span>
                <span className="block text-[11px] text-stone-600 mt-0.5">
                  Rende subito disponibile l&apos;anagrafica per le prossime fatture senza
                  reinserire P.IVA e indirizzo.
                </span>
              </div>
            </label>

            {/* Analytical VAT Scorporo Preview */}
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-extrabold text-stone-800">
                <span className="inline-flex items-center gap-1.5">
                  <FileCode2 className="w-4 h-4 text-orange-700" />
                  <span>Riepilogo Analitico IVA (FatturaPA 1.2)</span>
                </span>
                <span className="font-mono-num">
                  Imponibile {formatCurrency(analytical.imponibileTotale)} + IVA{' '}
                  {formatCurrency(analytical.ivaTotale)}
                </span>
              </div>
              <div className="divide-y divide-stone-200/80 text-xs font-mono-num">
                {analytical.riepilogo.map((row) => (
                  <div
                    key={row.rate}
                    className="py-1.5 flex items-center justify-between text-stone-700"
                  >
                    <span className="font-bold text-stone-900">
                      Aliquota {row.rate}%
                    </span>
                    <span>
                      Imp. {formatCurrency(row.net)} + IVA {formatCurrency(row.vat)} ={' '}
                      <strong className="text-stone-900">
                        {formatCurrency(row.gross)}
                      </strong>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Optional Non-Fiscal Courtesy Slip Toggle */}
            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-stone-200 bg-white cursor-pointer">
              <input
                type="checkbox"
                checked={printNonFiscalSlip}
                onChange={(e) => setPrintNonFiscalSlip(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-orange-700 rounded"
              />
              <div className="text-xs">
                <span className="font-bold text-stone-900 flex items-center gap-1.5">
                  <Printer className="w-3.5 h-3.5 text-orange-700" />
                  <span>
                    Stampa promemoria non fiscale su Custom Q3X-F RT (&lt;printerNonFiscal&gt;)
                  </span>
                </span>
                <span className="block text-[11px] text-stone-500 mt-0.5">
                  Ricevuta di cortesia interna/cliente senza rilevanza fiscale sui corrispettivi.
                </span>
              </div>
            </label>

            {Object.keys(errors).length > 0 && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-bold text-red-800 flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Controlla i campi evidenziati prima di emettere la fattura.</span>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-3.5 border-t border-stone-200 bg-stone-50 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="h-12 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-xs sm:text-sm font-bold text-stone-700 cursor-pointer"
            >
              Annulla
            </button>

            <button
              type="submit"
              disabled={isSubmitting || items.length === 0}
              className="h-12 px-5 rounded-xl bg-orange-700 hover:bg-orange-800 disabled:bg-stone-300 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Emetti Fattura XML ({formatCurrency(analytical.totaleDocumento)})
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
