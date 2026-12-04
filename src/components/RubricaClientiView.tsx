import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  Edit3,
  Mail,
  Plus,
  Search,
  StickyNote,
  Trash2,
  Upload,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_FATTURA_CLIENTE,
  validateFatturaCliente,
} from '../services/fatturaPaService';
import {
  deleteRubricaCliente,
  exportRubricaCsv,
  exportRubricaJson,
  parseAndImportRubricaText,
  searchRubricaClienti,
  upsertRubricaCliente,
} from '../services/rubricaClientiService';
import { CustomerType, FatturaCliente, RubricaCliente } from '../types/pos';

interface RubricaClientiViewProps {
  clienti: RubricaCliente[];
  onChangeClienti: (next: RubricaCliente[]) => void;
}

const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = {
  azienda: 'Azienda / SRL',
  ditta_individuale: 'Ditta Individuale',
  privato: 'Privato (B2C)',
};

export const RubricaClientiView: React.FC<RubricaClientiViewProps> = ({
  clienti,
  onChangeClienti,
}) => {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [search, setSearch] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<'all' | CustomerType>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<FatturaCliente>({ ...DEFAULT_FATTURA_CLIENTE });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const filtered = useMemo(() => {
    const byQuery = searchRubricaClienti(clienti, search);
    if (typeFilter === 'all') return byQuery;
    return byQuery.filter((c) => c.tipoCliente === typeFilter);
  }, [clienti, search, typeFilter]);

  const counts = useMemo(
    () => ({
      total: clienti.length,
      b2b: clienti.filter((c) => c.tipoCliente !== 'privato').length,
      privati: clienti.filter((c) => c.tipoCliente === 'privato').length,
    }),
    [clienti]
  );

  const openNewModal = () => {
    setEditingId(null);
    setDraft({ ...DEFAULT_FATTURA_CLIENTE });
    setErrors({});
    setIsModalOpen(true);
  };

  const openEditModal = (c: RubricaCliente) => {
    setEditingId(c.id);
    setDraft({
      tipoCliente: c.tipoCliente,
      ragioneSociale: c.ragioneSociale,
      partitaIva: c.partitaIva,
      codiceFiscale: c.codiceFiscale,
      codiceDestinatario: c.codiceDestinatario,
      pec: c.pec,
      indirizzo: c.indirizzo,
      cap: c.cap,
      comune: c.comune,
      provincia: c.provincia,
      emailCortesia: c.emailCortesia || '',
      note: c.note || '',
    });
    setErrors({});
    setIsModalOpen(true);
  };

  const updateField = <K extends keyof FatturaCliente>(
    field: K,
    value: FatturaCliente[K]
  ) => {
    setDraft((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleTipoChange = (tipo: CustomerType) => {
    setDraft((prev) => ({
      ...prev,
      tipoCliente: tipo,
      codiceDestinatario:
        tipo === 'privato' ? '0000000' : prev.codiceDestinatario || '0000000',
    }));
    setErrors({});
  };

  const handleSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized: FatturaCliente = {
      ...draft,
      ragioneSociale: draft.ragioneSociale.trim(),
      partitaIva: draft.partitaIva.replace(/\D/g, '').slice(0, 11),
      codiceFiscale: draft.codiceFiscale.trim().toUpperCase(),
      codiceDestinatario: (
        draft.codiceDestinatario.trim().toUpperCase() || '0000000'
      ).slice(0, 7),
      pec: draft.pec.trim().toLowerCase(),
      indirizzo: draft.indirizzo.trim(),
      cap: draft.cap.replace(/\D/g, '').slice(0, 5),
      comune: draft.comune.trim(),
      provincia: draft.provincia.trim().toUpperCase().slice(0, 2),
      emailCortesia: (draft.emailCortesia || '').trim().toLowerCase(),
      note: (draft.note || '').trim(),
    };

    const validationErrors = validateFatturaCliente(normalized);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    const res = upsertRubricaCliente(normalized, editingId || undefined);
    onChangeClienti(res.list);
    setIsModalOpen(false);
    setFeedback({
      ok: true,
      text: editingId
        ? `Cliente "${res.saved.ragioneSociale}" aggiornato in rubrica.`
        : `Cliente "${res.saved.ragioneSociale}" salvato in rubrica.`,
    });
  };

  const handleDelete = (id: string, name: string) => {
    const next = deleteRubricaCliente(id);
    onChangeClienti(next);
    setConfirmDeleteId(null);
    setFeedback({
      ok: true,
      text: `Cliente "${name}" rimosso dalla rubrica.`,
    });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      const res = parseAndImportRubricaText(file.name, content);
      onChangeClienti(res.list);
      setFeedback({
        ok: true,
        text: `Importazione completata: ${res.importedCount} nuovi, ${res.updatedCount} aggiornati${
          res.skippedCount > 0 ? `, ${res.skippedCount} scartati` : ''
        }.`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? `Errore importazione rubrica: ${err.message}`
            : 'File rubrica non valido (usa JSON o CSV esportato).',
      });
    }
  };

  return (
    <div className="flex-1 overflow-y-auto pos-scroll bg-[#F6F5F1] p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Top Title + Actions */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-stone-900 tracking-tight">
              Rubrica Clienti (Fatturazione B2B e Privati)
            </h1>
            <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
              {counts.total} clienti salvati · {counts.b2b} Aziende/Ditte ·{' '}
              {counts.privati} Privati · Richiamo istantaneo in emissione fattura
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={importInputRef}
              type="file"
              accept=".json,.csv,application/json,text/csv"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={clienti.length === 0}
              onClick={() => {
                exportRubricaJson(clienti);
                setFeedback({
                  ok: true,
                  text: `Esportati ${clienti.length} clienti in formato JSON.`,
                });
              }}
              className="h-11 px-3.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 disabled:opacity-45 text-stone-800 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4 text-orange-700" />
              <span>Esporta JSON</span>
            </button>

            <button
              type="button"
              disabled={clienti.length === 0}
              onClick={() => {
                exportRubricaCsv(clienti);
                setFeedback({
                  ok: true,
                  text: `Esportati ${clienti.length} clienti in formato CSV.`,
                });
              }}
              className="h-11 px-3.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 disabled:opacity-45 text-stone-800 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4 text-stone-700" />
              <span>Esporta CSV</span>
            </button>

            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="h-11 px-3.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-4 h-4 text-stone-700" />
              <span>Importa Rubrica</span>
            </button>

            <button
              type="button"
              onClick={openNewModal}
              className="h-11 px-4 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 active:scale-[0.98] transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nuovo Cliente</span>
            </button>
          </div>
        </div>

        {feedback && (
          <div
            role={feedback.ok ? 'status' : 'alert'}
            className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-xs font-bold ${
              feedback.ok
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : 'border-red-300 bg-red-50 text-red-900'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {feedback.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
              )}
              <span className="break-words">{feedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Chiudi notifica rubrica"
              className="p-1 rounded-lg hover:bg-black/5 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Search + Filter */}
        <div className="bg-white rounded-2xl border border-stone-200 p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="flex items-center flex-1 rounded-xl border border-stone-300 bg-stone-50 px-3">
            <Search className="w-4 h-4 text-stone-500 shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cerca per Ragione Sociale, P.IVA, Codice Fiscale, Comune o note..."
              className="w-full h-10 px-2.5 bg-transparent text-xs sm:text-sm font-semibold text-stone-900 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Pulisci ricerca clienti"
                className="p-1 rounded-md text-stone-500 hover:bg-stone-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto">
            {(
              [
                { id: 'all' as const, label: 'Tutti' },
                { id: 'azienda' as const, label: 'Aziende' },
                { id: 'ditta_individuale' as const, label: 'Ditte Ind.' },
                { id: 'privato' as const, label: 'Privati' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`h-10 px-3 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                  typeFilter === tab.id
                    ? 'bg-stone-900 text-white'
                    : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Customers List */}
        {filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-stone-200 p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center mx-auto">
              <Users className="w-6 h-6" />
            </div>
            <p className="text-sm font-extrabold text-stone-800">
              {clienti.length === 0
                ? 'Rubrica Clienti vuota'
                : 'Nessun cliente trovato con questo filtro'}
            </p>
            <p className="text-xs text-stone-500 max-w-md mx-auto">
              Aggiungi i clienti abituali (ristoranti, alimentari, privati) oppure
              salvali automaticamente durante l&apos;emissione della prossima fattura.
            </p>
            {clienti.length === 0 && (
              <button
                type="button"
                onClick={openNewModal}
                className="h-11 px-5 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Aggiungi Primo Cliente</span>
              </button>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-stone-200 divide-y divide-stone-200 overflow-hidden">
            {filtered.map((c) => {
              const isConfirming = confirmDeleteId === c.id;
              return (
                <div
                  key={c.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-stone-50/70 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <h3 className="text-sm sm:text-base font-extrabold text-stone-900">
                        {c.ragioneSociale}
                      </h3>
                      <span className="text-xs text-stone-500 font-medium">
                        · {CUSTOMER_TYPE_LABELS[c.tipoCliente]}
                      </span>
                    </div>

                    <p className="text-xs text-stone-700 font-mono-num">
                      {c.partitaIva ? `P.IVA ${c.partitaIva}` : ''}
                      {c.partitaIva && c.codiceFiscale ? ' · ' : ''}
                      {c.codiceFiscale ? `C.F. ${c.codiceFiscale}` : ''}
                      {' · '}SDI {c.codiceDestinatario || '0000000'}
                      {c.pec ? ` · PEC ${c.pec}` : ''}
                    </p>

                    <p className="text-xs text-stone-600">
                      {c.indirizzo}, {c.cap} {c.comune} ({c.provincia})
                    </p>

                    {(c.emailCortesia || c.note) && (
                      <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-stone-600">
                        {c.emailCortesia && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="w-3.5 h-3.5 text-orange-700 shrink-0" />
                            <span>{c.emailCortesia}</span>
                          </span>
                        )}
                        {c.note && (
                          <span className="inline-flex items-center gap-1 text-stone-700 font-medium">
                            <StickyNote className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                            <span>{c.note}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(c)}
                      className="h-10 px-3.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-orange-700" />
                      <span>Modifica</span>
                    </button>

                    {isConfirming ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDelete(c.id, c.ragioneSociale)}
                          className="h-10 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold cursor-pointer"
                        >
                          Conferma Elimina
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="h-10 px-2.5 rounded-xl border border-stone-300 bg-white text-xs font-semibold text-stone-700 cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(c.id)}
                        aria-label={`Elimina ${c.ragioneSociale}`}
                        className="min-w-[40px] h-10 px-3 rounded-xl border border-stone-200 bg-white hover:bg-red-50 hover:border-red-200 text-stone-500 hover:text-red-700 inline-flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Customer Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 backdrop-blur-xs p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rubrica-modal-title"
        >
          <div className="w-full max-w-2xl max-h-[94vh] bg-white rounded-2xl border border-stone-200 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-stone-200 bg-stone-50 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-orange-700 text-white flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <h2
                  id="rubrica-modal-title"
                  className="text-base sm:text-lg font-extrabold text-stone-900 truncate"
                >
                  {editingId ? 'Modifica Scheda Cliente' : 'Nuovo Cliente in Rubrica'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Chiudi scheda cliente"
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-200/70"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveCustomer}
              className="flex-1 flex flex-col min-h-0 overflow-hidden"
            >
              <div className="flex-1 overflow-y-auto pos-scroll p-4 sm:p-5 space-y-4">
                {/* Customer Type */}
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
                      const active = draft.tipoCliente === id;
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

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-12">
                    <label
                      htmlFor="rc-ragione-sociale"
                      className="block text-xs font-bold text-stone-700 mb-1"
                    >
                      {draft.tipoCliente === 'privato'
                        ? 'Nome e Cognome *'
                        : 'Ragione Sociale / Denominazione *'}
                    </label>
                    <input
                      id="rc-ragione-sociale"
                      type="text"
                      value={draft.ragioneSociale}
                      onChange={(e) => updateField('ragioneSociale', e.target.value)}
                      placeholder={
                        draft.tipoCliente === 'privato'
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
                      htmlFor="rc-piva"
                      className="block text-xs font-bold text-stone-700 mb-1"
                    >
                      Partita IVA{' '}
                      {draft.tipoCliente !== 'privato' ? '(11 cifre) *' : '(opzionale)'}
                    </label>
                    <input
                      id="rc-piva"
                      type="text"
                      inputMode="numeric"
                      maxLength={11}
                      value={draft.partitaIva}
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
                      htmlFor="rc-cf"
                      className="block text-xs font-bold text-stone-700 mb-1"
                    >
                      Codice Fiscale{' '}
                      {draft.tipoCliente === 'privato' ? '*' : '(16 car. o 11 cifre)'}
                    </label>
                    <input
                      id="rc-cf"
                      type="text"
                      maxLength={16}
                      value={draft.codiceFiscale}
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
                      htmlFor="rc-sdi"
                      className="block text-xs font-bold text-stone-700 mb-1"
                    >
                      Codice Destinatario SDI (7 car.) *
                    </label>
                    <input
                      id="rc-sdi"
                      type="text"
                      maxLength={7}
                      value={draft.codiceDestinatario}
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
                      htmlFor="rc-pec"
                      className="block text-xs font-bold text-stone-700 mb-1"
                    >
                      PEC Destinatario (opzionale)
                    </label>
                    <input
                      id="rc-pec"
                      type="email"
                      value={draft.pec}
                      onChange={(e) => updateField('pec', e.target.value)}
                      placeholder="fatture@pec.azienda.it"
                      className="w-full h-11 px-3.5 rounded-xl border border-stone-300 text-sm font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                    />
                    {errors.pec && (
                      <p className="text-[11px] font-bold text-red-700 mt-1">{errors.pec}</p>
                    )}
                  </div>

                  <div className="sm:col-span-12">
                    <label
                      htmlFor="rc-indirizzo"
                      className="block text-xs font-bold text-stone-700 mb-1"
                    >
                      Indirizzo (Via / Piazza e Civico) *
                    </label>
                    <input
                      id="rc-indirizzo"
                      type="text"
                      value={draft.indirizzo}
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
                      htmlFor="rc-cap"
                      className="block text-xs font-bold text-stone-700 mb-1"
                    >
                      CAP *
                    </label>
                    <input
                      id="rc-cap"
                      type="text"
                      inputMode="numeric"
                      maxLength={5}
                      value={draft.cap}
                      onChange={(e) =>
                        updateField('cap', e.target.value.replace(/\D/g, '').slice(0, 5))
                      }
                      placeholder="74020"
                      className="w-full h-11 px-3.5 rounded-xl border border-stone-300 font-mono-num text-sm font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                    />
                    {errors.cap && (
                      <p className="text-[11px] font-bold text-red-700 mt-1">{errors.cap}</p>
                    )}
                  </div>

                  <div className="sm:col-span-6">
                    <label
                      htmlFor="rc-comune"
                      className="block text-xs font-bold text-stone-700 mb-1"
                    >
                      Comune *
                    </label>
                    <input
                      id="rc-comune"
                      type="text"
                      value={draft.comune}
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
                      htmlFor="rc-provincia"
                      className="block text-xs font-bold text-stone-700 mb-1"
                    >
                      Prov. *
                    </label>
                    <input
                      id="rc-provincia"
                      type="text"
                      maxLength={2}
                      value={draft.provincia}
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
                      htmlFor="rc-email-cortesia"
                      className="block text-xs font-bold text-stone-700 mb-1"
                    >
                      Email Copia di Cortesia (opzionale)
                    </label>
                    <input
                      id="rc-email-cortesia"
                      type="email"
                      value={draft.emailCortesia || ''}
                      onChange={(e) => updateField('emailCortesia', e.target.value)}
                      placeholder="amministrazione@cliente.it"
                      className="w-full h-11 px-3.5 rounded-xl border border-stone-300 text-sm font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                    />
                    {errors.emailCortesia && (
                      <p className="text-[11px] font-bold text-red-700 mt-1">
                        {errors.emailCortesia}
                      </p>
                    )}
                  </div>

                  <div className="sm:col-span-6">
                    <label
                      htmlFor="rc-note"
                      className="block text-xs font-bold text-stone-700 mb-1"
                    >
                      Note (opzionale)
                    </label>
                    <input
                      id="rc-note"
                      type="text"
                      value={draft.note || ''}
                      onChange={(e) => updateField('note', e.target.value)}
                      placeholder="Es. Consegna pane ore 07:00"
                      className="w-full h-11 px-3.5 rounded-xl border border-stone-300 text-sm font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                    />
                  </div>
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-stone-200 bg-stone-50 flex items-center justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="h-11 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-xs sm:text-sm font-bold text-stone-700 cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="h-11 px-5 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-xs sm:text-sm font-extrabold cursor-pointer"
                >
                  {editingId ? 'Salva Modifiche Cliente' : 'Salva Cliente in Rubrica'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
