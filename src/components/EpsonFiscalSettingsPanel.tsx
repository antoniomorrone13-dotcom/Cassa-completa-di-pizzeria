import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileCode2,
  Loader2,
  Printer,
  RotateCcw,
  Settings2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  buildEpsonFiscalEndpoint,
  buildEpsonNonFiscalTestXml,
  DEFAULT_EPSON_FISCAL_SETTINGS,
  DEFAULT_EPSON_VENTILATION_DEPARTMENT,
  EpsonPrintDispatchResult,
  saveEpsonFiscalSettings,
  sendEpsonFiscalXml,
} from '../services/epsonFiscalService';
import {
  EpsonFiscalSettings,
  EpsonHttpProtocol,
  EpsonWorkMode,
  StoreSettings,
} from '../types/pos';

interface EpsonFiscalSettingsPanelProps {
  settings: EpsonFiscalSettings;
  storeSettings?: StoreSettings;
  onChangeSettings: (next: EpsonFiscalSettings) => void;
  compact?: boolean;
}

export const EpsonFiscalSettingsPanel: React.FC<EpsonFiscalSettingsPanelProps> = ({
  settings,
  storeSettings,
  onChangeSettings,
  compact = false,
}) => {
  const [draft, setDraft] = useState<EpsonFiscalSettings>(settings);
  const [savedNotice, setSavedNotice] = useState<boolean>(false);
  const [isTesting, setIsTesting] = useState<boolean>(false);
  const [testResult, setTestResult] = useState<EpsonPrintDispatchResult | null>(null);
  const [showTestXml, setShowTestXml] = useState<boolean>(false);
  const [copiedXml, setCopiedXml] = useState<boolean>(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const commitDraft = (updater: (prev: EpsonFiscalSettings) => EpsonFiscalSettings) => {
    setDraft((prev) => {
      const nextRaw = updater(prev);
      const saved = saveEpsonFiscalSettings(nextRaw);
      onChangeSettings(saved);
      return saved;
    });
    setSavedNotice(true);
  };

  useEffect(() => {
    if (!savedNotice) return;
    const t = window.setTimeout(() => setSavedNotice(false), 1800);
    return () => window.clearTimeout(t);
  }, [savedNotice]);

  useEffect(() => {
    if (!copiedXml) return;
    const t = window.setTimeout(() => setCopiedXml(false), 1800);
    return () => window.clearTimeout(t);
  }, [copiedXml]);

  const endpointPreview = buildEpsonFiscalEndpoint(draft);

  const handleRunNonFiscalTest = async () => {
    if (isTesting) return;
    const normalized = saveEpsonFiscalSettings(draft);
    onChangeSettings(normalized);

    setIsTesting(true);
    setTestResult(null);
    setShowTestXml(false);

    const xml = buildEpsonNonFiscalTestXml(normalized, storeSettings);
    const result = await sendEpsonFiscalXml(xml, normalized);

    setIsTesting(false);
    setTestResult(result);
    if (result.simulated) {
      setShowTestXml(true);
    }
  };

  const handleResetDefaults = () => {
    const reset = saveEpsonFiscalSettings({
      ...DEFAULT_EPSON_FISCAL_SETTINGS,
      vatVentilationDepartment: DEFAULT_EPSON_VENTILATION_DEPARTMENT,
    });
    setDraft(reset);
    onChangeSettings(reset);
    setTestResult(null);
    setSavedNotice(true);
  };

  const handleCopyTestXml = async () => {
    if (!testResult?.xmlSent) return;
    try {
      await navigator.clipboard.writeText(testResult.xmlSent);
      setCopiedXml(true);
    } catch {
      // Ignore clipboard errors in restricted frames
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
      <div
        className={`${
          compact ? 'px-4 py-3.5' : 'px-5 py-4'
        } border-b border-stone-200 flex items-center justify-between gap-3 bg-stone-50/70`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-orange-700 text-white flex items-center justify-center shrink-0">
            <Settings2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-stone-900 truncate">
              Impostazioni Cassa
            </h2>
            <p className="text-xs text-stone-500 truncate">
              Registratore Telematico Epson (ePOS-Print / Fiscal XML)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
              <Check className="w-3.5 h-3.5" />
              <span>Salvato</span>
            </span>
          )}
          <button
            type="button"
            onClick={handleResetDefaults}
            title="Ripristina valori predefiniti Epson"
            className="h-9 px-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </div>

      <div className={`${compact ? 'p-4' : 'p-5'} space-y-5`}>
        {/* 1. Modalità di lavoro */}
        <div>
          <span className="block text-xs font-bold text-stone-700 mb-2">
            Modalità di lavoro
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 bg-stone-100 rounded-xl border border-stone-200">
            {(
              [
                {
                  id: 'simulation' as EpsonWorkMode,
                  title: 'Simulazione (Test Offline)',
                  subtitle: 'Anteprima scontrino e XML senza invio in rete',
                  Icon: WifiOff,
                },
                {
                  id: 'real' as EpsonWorkMode,
                  title: 'Stampa Reale (Rete)',
                  subtitle: 'Invio diretto HTTP/HTTPS al registratore Epson',
                  Icon: Wifi,
                },
              ] as const
            ).map((opt) => {
              const active = draft.workMode === opt.id;
              const Icon = opt.Icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    commitDraft((prev) => ({ ...prev, workMode: opt.id }));
                    setTestResult(null);
                  }}
                  className={`min-h-[54px] px-3.5 py-2.5 rounded-lg text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                    active
                      ? opt.id === 'real'
                        ? 'bg-emerald-700 text-white shadow-xs'
                        : 'bg-stone-900 text-white shadow-xs'
                      : 'text-stone-700 hover:bg-white/70'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      active ? 'text-white' : 'text-stone-500'
                    }`}
                  />
                  <div className="min-w-0">
                    <span className="block text-xs font-extrabold leading-tight">
                      {opt.title}
                    </span>
                    <span
                      className={`block text-[11px] mt-0.5 leading-snug ${
                        active ? 'text-stone-200' : 'text-stone-500'
                      }`}
                    >
                      {opt.subtitle}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Rete Epson: IP, Protocollo, Operatore */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-6">
            <label
              htmlFor="epson-ip-input"
              className="block text-xs font-semibold text-stone-700 mb-1.5"
            >
              Indirizzo IP Stampante
            </label>
            <input
              id="epson-ip-input"
              type="text"
              value={draft.ipAddress}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, ipAddress: e.target.value }))
              }
              onBlur={() => commitDraft((prev) => prev)}
              placeholder="192.168.16.103"
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 bg-white font-mono-num text-sm font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>

          <div className="sm:col-span-3">
            <span className="block text-xs font-semibold text-stone-700 mb-1.5">
              Protocollo
            </span>
            <div className="grid grid-cols-2 gap-1 p-1 h-11 bg-stone-100 rounded-xl border border-stone-200">
              {(['http', 'https'] as EpsonHttpProtocol[]).map((proto) => {
                const active = draft.protocol === proto;
                return (
                  <button
                    key={proto}
                    type="button"
                    onClick={() =>
                      commitDraft((prev) => ({ ...prev, protocol: proto }))
                    }
                    className={`rounded-lg font-mono-num text-xs font-extrabold uppercase transition-all cursor-pointer ${
                      active
                        ? 'bg-white text-stone-900 shadow-xs border border-stone-200'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {proto}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="sm:col-span-3">
            <label
              htmlFor="epson-operator-input"
              className="block text-xs font-semibold text-stone-700 mb-1.5"
            >
              Operatore
            </label>
            <input
              id="epson-operator-input"
              type="text"
              inputMode="numeric"
              value={draft.operator}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, operator: e.target.value }))
              }
              onBlur={() => commitDraft((prev) => prev)}
              placeholder="1"
              className="w-full h-11 px-3.5 rounded-xl border border-stone-300 bg-white font-mono-num text-sm font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>
        </div>

        {/* Live computed endpoint preview */}
        <div className="rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 flex flex-col gap-1">
          <span className="text-[11px] font-semibold text-stone-500">
            Endpoint Epson ePOS-Print / Fiscal XML
          </span>
          <code className="font-mono-num text-xs font-bold text-stone-800 break-all">
            {endpointPreview}
          </code>
        </div>

        {/* 3. Reparto Ventilazione IVA */}
        <div className="rounded-xl border border-stone-200 bg-stone-50/70 px-4 py-3 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <label
              htmlFor="epson-vat-ventilation-dept-input"
              className="block text-xs font-extrabold text-stone-900"
            >
              Reparto Ventilazione IVA
            </label>
            <p className="text-[11px] text-stone-500 mt-0.5 leading-snug">
              Reparto fisso inviato su ogni tag{' '}
              <code className="font-mono-num">&lt;printRecItem&gt;</code>,{' '}
              <code className="font-mono-num">&lt;printRecItemAdjustment&gt;</code> e{' '}
              <code className="font-mono-num">&lt;printRecRefund&gt;</code> senza
              distinguere tra 22%, 10% o 4%.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs font-semibold text-stone-600">Reparto</span>
            <input
              id="epson-vat-ventilation-dept-input"
              type="number"
              min={1}
              max={99}
              value={draft.vatVentilationDepartment}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                if (Number.isInteger(val) && val >= 1 && val <= 99) {
                  commitDraft((prev) => ({
                    ...prev,
                    vatVentilationDepartment: val,
                  }));
                } else {
                  setDraft((prev) => ({
                    ...prev,
                    vatVentilationDepartment: Number.isNaN(val) ? 1 : val,
                  }));
                }
              }}
              onBlur={() => commitDraft((prev) => prev)}
              className="w-20 h-11 px-2.5 text-center rounded-xl border border-stone-300 bg-white font-mono-num text-sm font-extrabold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>
        </div>

        {/* 4. Test Connessione / Stampa Non Fiscale */}
        <div className="pt-1 space-y-3">
          <button
            type="button"
            disabled={isTesting}
            onClick={() => void handleRunNonFiscalTest()}
            className="w-full h-12 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
          >
            {isTesting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Invio Test Non Fiscale in corso...</span>
              </>
            ) : (
              <>
                <Printer className="w-4 h-4 text-orange-400" />
                <span>Test Connessione / Stampa Non Fiscale</span>
              </>
            )}
          </button>

          {testResult && (
            <div
              role={testResult.ok ? 'status' : 'alert'}
              className={`rounded-xl border p-3.5 space-y-2.5 ${
                testResult.ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-red-300 bg-red-50 text-red-950'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {testResult.ok ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-extrabold">
                    {testResult.simulated
                      ? 'Anteprima Test Non Fiscale (Modalità Simulazione)'
                      : testResult.ok
                      ? 'Connessione OK — Stampa Non Fiscale completata'
                      : 'Errore Comunicazione Stampante Epson'}
                  </p>
                  <p className="text-xs mt-0.5 break-words opacity-90">
                    {testResult.message}
                  </p>
                  {testResult.errorCode && !testResult.ok && (
                    <p className="text-[11px] font-mono-num font-bold mt-1">
                      Codice: {testResult.errorCode}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-black/10">
                <button
                  type="button"
                  onClick={() => setShowTestXml((prev) => !prev)}
                  className="h-9 px-2.5 rounded-lg bg-white/80 hover:bg-white border border-black/15 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  <span>
                    {showTestXml
                      ? 'Nascondi XML Non Fiscale'
                      : 'Visualizza XML Non Fiscale'}
                  </span>
                  {showTestXml ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>

                {showTestXml && (
                  <button
                    type="button"
                    onClick={() => void handleCopyTestXml()}
                    className="h-9 px-2.5 rounded-lg bg-white/80 hover:bg-white border border-black/15 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    {copiedXml ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        <span>XML Copiato</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copia XML</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {showTestXml && (
                <div className="space-y-2">
                  <pre className="p-3 rounded-lg bg-stone-900 text-stone-100 font-mono-num text-[11px] leading-relaxed overflow-x-auto max-h-56">
                    {testResult.xmlSent}
                  </pre>
                  {testResult.rawResponse && (
                    <div>
                      <span className="block text-[11px] font-bold mb-1">
                        Risposta HTTP Stampante:
                      </span>
                      <pre className="p-2.5 rounded-lg bg-stone-950 text-amber-200 font-mono-num text-[11px] leading-relaxed overflow-x-auto max-h-40">
                        {testResult.rawResponse}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface ImpostazioniCassaModalProps {
  isOpen: boolean;
  settings: EpsonFiscalSettings;
  storeSettings?: StoreSettings;
  onChangeSettings: (next: EpsonFiscalSettings) => void;
  onClose: () => void;
}

export const ImpostazioniCassaModal: React.FC<ImpostazioniCassaModalProps> = ({
  isOpen,
  settings,
  storeSettings,
  onChangeSettings,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 backdrop-blur-xs p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Impostazioni Cassa"
    >
      <div className="w-full max-w-2xl max-h-[92vh] bg-[#F6F5F1] rounded-2xl border border-stone-200 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 bg-white border-b border-stone-200 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-stone-900">
              Impostazioni Cassa — Stampante Fiscale Epson
            </h2>
            <p className="text-xs text-stone-500">
              Le modifiche vengono salvate automaticamente in locale
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi Impostazioni Cassa"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-100 hover:text-stone-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto pos-scroll p-3 sm:p-5">
          <EpsonFiscalSettingsPanel
            settings={settings}
            storeSettings={storeSettings}
            onChangeSettings={onChangeSettings}
            compact
          />
        </div>

        <div className="px-5 py-3.5 bg-white border-t border-stone-200 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-11 px-6 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-sm font-bold active:scale-[0.98] transition-all cursor-pointer"
          >
            Chiudi e Torna alla Cassa
          </button>
        </div>
      </div>
    </div>
  );
};
