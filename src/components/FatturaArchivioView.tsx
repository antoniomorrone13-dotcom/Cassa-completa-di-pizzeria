import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  FileText,
  Printer,
  Search,
  Send,
  Settings2,
  X,
} from 'lucide-react';
import {
  ARUBA_UPLOAD_REMINDER_MESSAGE,
  CEDENTE_PRESTATORE_FISSO,
  downloadFatturaXmlFile,
  getFatturaXmlFileName,
  hasValidArubaCredentials,
  loadArubaSdiSettings,
  sendFatturaToArubaApi,
} from '../services/fatturaPaService';
import {
  FatturaEmessa,
  FatturaStatus,
  StoreSettings,
} from '../types/pos';
import {
  calculateLineTotal,
  formatCurrency,
  formatWeightOrQty,
} from '../utils/posCalculations';

interface FatturaArchivioViewProps {
  fatture: FatturaEmessa[];
  storeSettings: StoreSettings;
  onUpdateFatture: (next: FatturaEmessa[]) => void;
  onPrintNonFiscalCourtesy?: (fattura: FatturaEmessa) => Promise<void> | void;
  onOpenArubaSettings?: () => void;
}

const STATUS_LABELS: Record<FatturaStatus, string> = {
  da_caricare_aruba: 'Da caricare su Aruba',
  da_inviare: 'Da caricare su Aruba',
  inviata: 'Inviata Aruba / SDI',
  scartata: 'Scartata',
};

const STATUS_CLASSES: Record<FatturaStatus, string> = {
  da_caricare_aruba: 'border-orange-300 bg-orange-50 text-orange-900',
  da_inviare: 'border-orange-300 bg-orange-50 text-orange-900',
  inviata: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  scartata: 'border-red-300 bg-red-50 text-red-900',
};

function isPendingArubaStatus(status: FatturaStatus): boolean {
  return status === 'da_caricare_aruba' || status === 'da_inviare';
}

export const FatturaArchivioView: React.FC<FatturaArchivioViewProps> = ({
  fatture,
  storeSettings,
  onUpdateFatture,
  onPrintNonFiscalCourtesy,
  onOpenArubaSettings,
}) => {
  const [search, setSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'da_caricare_aruba' | 'inviata' | 'scartata'
  >('all');
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [arubaFeedback, setArubaFeedback] = useState<{
    tone: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);
  const [previewFattura, setPreviewFattura] = useState<FatturaEmessa | null>(null);
  const [xmlFattura, setXmlFattura] = useState<FatturaEmessa | null>(null);

  const arubaCredentialsConfigured = hasValidArubaCredentials(loadArubaSdiSettings());

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return fatture.filter((f) => {
      if (statusFilter === 'da_caricare_aruba' && !isPendingArubaStatus(f.statoInvio)) {
        return false;
      }
      if (
        statusFilter !== 'all' &&
        statusFilter !== 'da_caricare_aruba' &&
        f.statoInvio !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        f.numero.toLowerCase().includes(q) ||
        f.cliente.ragioneSociale.toLowerCase().includes(q) ||
        f.cliente.partitaIva.toLowerCase().includes(q) ||
        f.cliente.codiceFiscale.toLowerCase().includes(q)
      );
    });
  }, [fatture, search, statusFilter]);

  const totalImponibile = useMemo(
    () => fatture.reduce((acc, f) => acc + f.imponibileTotale, 0),
    [fatture]
  );
  const totalIva = useMemo(
    () => fatture.reduce((acc, f) => acc + f.ivaTotale, 0),
    [fatture]
  );
  const totalAmount = useMemo(
    () => fatture.reduce((acc, f) => acc + f.totaleDocumento, 0),
    [fatture]
  );

  const handleSendViaAruba = async (fattura: FatturaEmessa) => {
    if (sendingId) return;
    setSendingId(fattura.id);
    setArubaFeedback(null);
    const res = await sendFatturaToArubaApi(fattura);
    const updated = fatture.map((f) =>
      f.id === fattura.id
        ? {
            ...f,
            statoInvio: res.newStatus,
            sdiNote: res.sdiNote,
            sentAt: res.ok ? new Date().toISOString() : f.sentAt,
          }
        : f
    );
    onUpdateFatture(updated);
    setSendingId(null);

    if (res.ok) {
      setArubaFeedback({
        tone: 'success',
        message: `${fattura.numero}: ${res.sdiNote}`,
      });
    } else if (res.missingCredentials) {
      setArubaFeedback({
        tone: 'warning',
        message: `${fattura.numero}: ${ARUBA_UPLOAD_REMINDER_MESSAGE}`,
      });
    } else {
      setArubaFeedback({
        tone: 'error',
        message: `${fattura.numero}: ${res.sdiNote}`,
      });
    }
  };

  const handleDownloadXml = (fattura: FatturaEmessa) => {
    const filename = downloadFatturaXmlFile(fattura);
    setArubaFeedback({
      tone: 'warning',
      message: `File XML scaricato: ${filename}. Caricalo su Aruba Fatturazione Elettronica.`,
    });
  };

  return (
    <div className="flex-1 overflow-y-auto pos-scroll bg-[#F6F5F1] p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header & KPI Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold text-stone-900">
              Archivio Fatture Emesse (FatturaPA 1.2)
            </h1>
            <p className="text-xs text-stone-500 mt-0.5">
              Emittente {CEDENTE_PRESTATORE_FISSO.denominazione} (P.IVA{' '}
              {CEDENTE_PRESTATORE_FISSO.partitaIva}) · Trasmittente Aruba{' '}
              {CEDENTE_PRESTATORE_FISSO.arubaTrasmittenteIdCodice}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 shrink-0">
            <div className="bg-white rounded-xl border border-stone-200 px-3 py-2">
              <span className="block text-[10px] font-bold text-stone-500 uppercase">
                Fatture
              </span>
              <span className="font-mono-num text-sm font-extrabold text-stone-900">
                {fatture.length}
              </span>
            </div>
            <div className="bg-white rounded-xl border border-stone-200 px-3 py-2">
              <span className="block text-[10px] font-bold text-stone-500 uppercase">
                Imponibile / IVA
              </span>
              <span className="font-mono-num text-xs font-extrabold text-stone-900">
                {formatCurrency(totalImponibile)} / {formatCurrency(totalIva)}
              </span>
            </div>
            <div className="bg-white rounded-xl border border-stone-200 px-3 py-2">
              <span className="block text-[10px] font-bold text-stone-500 uppercase">
                Totale Fatturato
              </span>
              <span className="font-mono-num text-sm font-extrabold text-orange-700">
                {formatCurrency(totalAmount)}
              </span>
            </div>
          </div>
        </div>

        {/* Aruba Credentials Status Banner */}
        {!arubaCredentialsConfigured && (
          <div className="rounded-xl border border-orange-300 bg-orange-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-orange-950">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-orange-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-extrabold">
                  {ARUBA_UPLOAD_REMINDER_MESSAGE}
                </p>
                <p className="text-[11px] text-orange-900 mt-0.5">
                  I file XML scaricati sono già formattati nel tracciato ufficiale SDI (
                  <code className="font-mono-num">IT03471610731_00001.xml</code>) con
                  trasmittente Aruba PEC ({CEDENTE_PRESTATORE_FISSO.arubaTrasmittenteIdCodice}
                  ). Oppure inserisci username e password API Aruba nelle Impostazioni.
                </p>
              </div>
            </div>
            {onOpenArubaSettings && (
              <button
                type="button"
                onClick={onOpenArubaSettings}
                className="h-9 px-3 rounded-lg border border-orange-300 bg-white hover:bg-orange-100 text-orange-900 text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>Configura API Aruba</span>
              </button>
            )}
          </div>
        )}

        {arubaFeedback && (
          <div
            role={arubaFeedback.tone === 'error' ? 'alert' : 'status'}
            className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-xs font-bold ${
              arubaFeedback.tone === 'success'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : arubaFeedback.tone === 'warning'
                ? 'border-orange-300 bg-orange-50 text-orange-950'
                : 'border-red-300 bg-red-50 text-red-900'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {arubaFeedback.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span className="break-words">{arubaFeedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setArubaFeedback(null)}
              aria-label="Chiudi esito Aruba"
              className="p-1 rounded-lg hover:bg-black/5 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Search & Status Filters */}
        <div className="bg-white rounded-2xl border border-stone-200 p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="flex items-center flex-1 rounded-xl border border-stone-300 bg-stone-50 px-3">
            <Search className="w-4 h-4 text-stone-500 shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cerca per numero, Ragione Sociale, P.IVA o Codice Fiscale..."
              className="w-full h-10 px-2.5 bg-transparent text-xs sm:text-sm font-semibold text-stone-900 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto">
            {(
              [
                { id: 'all' as const, label: 'Tutte' },
                { id: 'da_caricare_aruba' as const, label: 'Da caricare su Aruba' },
                { id: 'inviata' as const, label: 'Inviate' },
                { id: 'scartata' as const, label: 'Scartate' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`h-10 px-3 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-stone-900 text-white'
                    : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Invoices List */}
        {filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-stone-200 p-10 text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center mx-auto">
              <FileText className="w-6 h-6" />
            </div>
            <p className="text-sm font-extrabold text-stone-800">
              Nessuna fattura trovata
            </p>
            <p className="text-xs text-stone-500 max-w-md mx-auto">
              Per emettere una fattura immediata, clicca &quot;Chiudi Scontrino&quot; in
              cassa e attiva &quot;Emetti Fattura invece di Scontrino&quot;.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((f) => {
              const statusKey: FatturaStatus = f.statoInvio || 'da_caricare_aruba';
              const sdiXmlFileName = getFatturaXmlFileName(f);
              return (
                <div
                  key={f.id}
                  className="bg-white rounded-2xl border border-stone-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num text-sm font-extrabold text-stone-900">
                        {f.numero}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-extrabold ${
                          STATUS_CLASSES[statusKey] || STATUS_CLASSES.da_caricare_aruba
                        }`}
                      >
                        {STATUS_LABELS[statusKey] || STATUS_LABELS.da_caricare_aruba}
                      </span>
                      <span className="text-xs text-stone-500 font-mono-num">
                        {new Date(f.dataEmissione).toLocaleString('it-IT', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    <p className="text-sm font-extrabold text-stone-900 truncate">
                      {f.cliente.ragioneSociale}
                    </p>

                    <p className="text-xs text-stone-600 font-mono-num">
                      {f.cliente.partitaIva
                        ? `P.IVA ${f.cliente.partitaIva}`
                        : `C.F. ${f.cliente.codiceFiscale}`}{' '}
                      · SDI: {f.cliente.codiceDestinatario}
                      {f.cliente.pec ? ` (${f.cliente.pec})` : ''} · File:{' '}
                      {sdiXmlFileName} · Pagamento: {f.paymentMethod} (
                      {f.modalitaPagamentoCodice})
                    </p>

                    {f.sdiNote && (
                      <p className="text-[11px] text-stone-600">{f.sdiNote}</p>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
                    <div className="text-left sm:text-right font-mono-num pr-1">
                      <span className="block text-[11px] text-stone-500">
                        Imp. {formatCurrency(f.imponibileTotale)} + IVA{' '}
                        {formatCurrency(f.ivaTotale)}
                      </span>
                      <span className="text-lg font-extrabold text-stone-900">
                        {formatCurrency(f.totaleDocumento)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={sendingId === f.id}
                        onClick={() => void handleSendViaAruba(f)}
                        className="h-10 px-3 rounded-xl bg-orange-700 hover:bg-orange-800 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>
                          {sendingId === f.id
                            ? 'Invio Aruba...'
                            : 'Invia tramite API Aruba'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDownloadXml(f)}
                        title={`Scarica ${sdiXmlFileName}`}
                        className="h-10 px-3 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-orange-700" />
                        <span>Scarica XML</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPreviewFattura(f)}
                        className="h-10 px-3 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5 text-stone-700" />
                        <span>Copia Cortesia PDF</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setXmlFattura(f)}
                        aria-label={`Visualizza XML ${f.numero}`}
                        className="h-10 px-2.5 rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <FileCode2 className="w-3.5 h-3.5" />
                        <span>XML</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Courtesy PDF / A4 Print Modal (Intestazione Fissa Panificio Morrone Cosimo) */}
      {previewFattura && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 backdrop-blur-xs p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Copia cortesia ${previewFattura.numero}`}
        >
          <div className="w-full max-w-3xl max-h-[94vh] bg-white rounded-2xl border border-stone-200 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-stone-200 bg-stone-50 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="text-base font-extrabold text-stone-900">
                  Copia di Cortesia Fattura {previewFattura.numero}
                </h2>
                <p className="text-xs text-stone-500">
                  Documento non valido ai fini fiscali — originale elettronico emesso
                  tramite SDI ({getFatturaXmlFileName(previewFattura)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewFattura(null)}
                aria-label="Chiudi copia cortesia"
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-200/70"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto pos-scroll p-6 sm:p-8 bg-white">
              <div id="printable-area" className="max-w-2xl mx-auto space-y-6 text-stone-900">
                {/* Fixed Header Cedente/Prestatore */}
                <div className="flex flex-col sm:flex-row justify-between gap-4 border-b border-stone-300 pb-4">
                  <div className="space-y-1">
                    <h3 className="text-lg font-extrabold">
                      {CEDENTE_PRESTATORE_FISSO.denominazione}
                    </h3>
                    <p className="text-xs text-stone-700">
                      {CEDENTE_PRESTATORE_FISSO.indirizzo} —{' '}
                      {CEDENTE_PRESTATORE_FISSO.cap} {CEDENTE_PRESTATORE_FISSO.comune} (
                      {CEDENTE_PRESTATORE_FISSO.provincia})
                    </p>
                    <p className="text-xs font-mono-num text-stone-700">
                      P.IVA {CEDENTE_PRESTATORE_FISSO.idPaese}
                      {CEDENTE_PRESTATORE_FISSO.partitaIva} · C.F.{' '}
                      {CEDENTE_PRESTATORE_FISSO.codiceFiscale}
                    </p>
                    <p className="text-[11px] font-mono-num text-stone-600">
                      Regime Fiscale: {CEDENTE_PRESTATORE_FISSO.regimeFiscale} (Ordinario)
                      · Cod. SDI Cedente: {CEDENTE_PRESTATORE_FISSO.codiceDestinatarioSdi}
                    </p>
                    {storeSettings.phone && (
                      <p className="text-xs text-stone-600">{storeSettings.phone}</p>
                    )}
                  </div>

                  <div className="sm:text-right space-y-1">
                    <span className="inline-block px-2.5 py-1 rounded-md border border-stone-300 bg-stone-100 text-xs font-extrabold">
                      FATTURA N. {previewFattura.numero}
                    </span>
                    <p className="text-xs font-mono-num text-stone-600">
                      Data:{' '}
                      {new Date(previewFattura.dataEmissione).toLocaleDateString(
                        'it-IT'
                      )}
                    </p>
                    <p className="text-xs font-mono-num text-stone-600">
                      Cod. Destinatario SDI: {previewFattura.cliente.codiceDestinatario}
                    </p>
                  </div>
                </div>

                {/* Customer Box */}
                <div className="rounded-xl border border-stone-200 bg-stone-50 p-4 space-y-1">
                  <span className="block text-[11px] font-bold uppercase text-stone-500">
                    Spett.le Cliente
                  </span>
                  <p className="text-sm font-extrabold">
                    {previewFattura.cliente.ragioneSociale}
                  </p>
                  <p className="text-xs text-stone-700">
                    {previewFattura.cliente.indirizzo}, {previewFattura.cliente.cap}{' '}
                    {previewFattura.cliente.comune} ({previewFattura.cliente.provincia})
                  </p>
                  <p className="text-xs font-mono-num text-stone-700">
                    {previewFattura.cliente.partitaIva &&
                      `P.IVA: ${previewFattura.cliente.partitaIva} `}
                    {previewFattura.cliente.codiceFiscale &&
                      `C.F.: ${previewFattura.cliente.codiceFiscale}`}
                  </p>
                  {previewFattura.cliente.pec && (
                    <p className="text-xs text-stone-600">
                      PEC: {previewFattura.cliente.pec}
                    </p>
                  )}
                  {previewFattura.cliente.emailCortesia && (
                    <p className="text-xs text-stone-600">
                      Email cortesia: {previewFattura.cliente.emailCortesia}
                    </p>
                  )}
                </div>

                {/* Lines */}
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b-2 border-stone-300 text-left text-stone-600">
                      <th className="py-2 pr-2">Descrizione</th>
                      <th className="py-2 px-2 text-right">Q.tà</th>
                      <th className="py-2 px-2 text-right">IVA</th>
                      <th className="py-2 pl-2 text-right">Totale (IVA incl.)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200">
                    {previewFattura.items.map((item) => (
                      <tr key={item.lineId}>
                        <td className="py-2 pr-2 font-semibold">{item.name}</td>
                        <td className="py-2 px-2 text-right font-mono-num">
                          {formatWeightOrQty(item.unit, item.quantityOrGrams)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono-num">
                          {item.vatRate}%
                        </td>
                        <td className="py-2 pl-2 text-right font-mono-num font-bold">
                          {formatCurrency(
                            calculateLineTotal(
                              item.unit,
                              item.unitPrice,
                              item.quantityOrGrams
                            )
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Analytical VAT Summary */}
                <div className="border-t border-stone-300 pt-4 space-y-2">
                  {(previewFattura.vatBreakdown || []).map((row) => (
                    <div
                      key={row.rate}
                      className="flex justify-between text-xs font-mono-num text-stone-700"
                    >
                      <span>Riepilogo IVA {row.rate}%</span>
                      <span>
                        Imponibile {formatCurrency(row.net)} + Imposta{' '}
                        {formatCurrency(row.vat)} = {formatCurrency(row.gross)}
                      </span>
                    </div>
                  ))}
                  <div className="flex justify-between items-baseline pt-2 border-t border-stone-200 font-mono-num">
                    <span className="text-sm font-extrabold">TOTALE FATTURA</span>
                    <span className="text-2xl font-extrabold">
                      {formatCurrency(previewFattura.totaleDocumento)}
                    </span>
                  </div>
                  <p className="text-xs text-stone-600">
                    Modalità di pagamento: {previewFattura.paymentMethod} (
                    {previewFattura.modalitaPagamentoCodice})
                  </p>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-stone-200 bg-stone-50 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadXml(previewFattura)}
                  className="h-11 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-xs font-bold text-stone-800 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-orange-700" />
                  <span>Scarica XML</span>
                </button>
                {onPrintNonFiscalCourtesy && (
                  <button
                    type="button"
                    onClick={() => void onPrintNonFiscalCourtesy(previewFattura)}
                    className="h-11 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-xs font-bold text-stone-800 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-4 h-4 text-stone-700" />
                    <span>Promemoria RT Non Fiscale</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  try {
                    window.print();
                  } catch {
                    // ignore print block in restricted frame
                  }
                }}
                className="h-11 px-5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Stampa / Salva PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* XML Viewer Modal */}
      {xmlFattura && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 backdrop-blur-xs p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`XML FatturaPA ${xmlFattura.numero}`}
        >
          <div className="w-full max-w-3xl max-h-[90vh] bg-white rounded-2xl border border-stone-200 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-stone-200 bg-stone-50 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="text-base font-extrabold text-stone-900">
                  XML FatturaPA 1.2 — {xmlFattura.numero}
                </h2>
                <p className="text-xs font-mono-num text-stone-500">
                  {getFatturaXmlFileName(xmlFattura)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setXmlFattura(null)}
                aria-label="Chiudi XML"
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-200/70"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto pos-scroll bg-stone-950 p-4">
              <pre className="font-mono-num text-xs leading-relaxed text-emerald-300 overflow-x-auto">
                {xmlFattura.xmlContent}
              </pre>
            </div>
            <div className="px-5 py-3 border-t border-stone-200 bg-white flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleDownloadXml(xmlFattura)}
                className="h-10 px-4 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Scarica {getFatturaXmlFileName(xmlFattura)}</span>
              </button>
              <button
                type="button"
                onClick={() => setXmlFattura(null)}
                className="h-10 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-xs font-bold text-stone-700 cursor-pointer"
              >
                Chiudi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
