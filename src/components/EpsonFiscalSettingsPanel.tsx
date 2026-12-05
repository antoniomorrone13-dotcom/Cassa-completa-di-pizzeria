import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FileText,
  Loader2,
  Printer,
  RotateCcw,
  Settings2,
  Smartphone,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  CustomQ3xDispatchResult,
  DEFAULT_CUSTOM_Q3X_SETTINGS,
  buildCustomQ3xEndpoint,
  buildCustomQ3xPrinterStatusXml,
  isCapacitorNativeRuntime,
  probeLocalCustomRtBridge,
  sendCustomQ3xXml,
} from '../services/customQ3xRtService';
import {
  buildLocalP3lBridgeScript,
  buildWindowsBatBridgeScript,
} from '../services/hardwareBridge';
import {
  buildEpsonFiscalEndpoint,
  buildEpsonNonFiscalTestXml,
  buildEpsonXReportXml,
  DEFAULT_EPSON_FISCAL_SETTINGS,
  DEFAULT_EPSON_VENTILATION_DEPARTMENT,
  EpsonPrintDispatchResult,
  saveEpsonFiscalSettings,
  sendEpsonFiscalXml,
} from '../services/epsonFiscalService';
import {
  Z_REGISTER_UPDATED_EVENT,
  executeAndRegisterZClosure,
  getUnsentZClosures,
} from '../services/zClosureRegisterService';
import {
  ClosureXmlSummary,
  EpsonFiscalSettings,
  EpsonHttpProtocol,
  EpsonWorkMode,
  RtDriverBrand,
  StoreSettings,
} from '../types/pos';

interface EpsonFiscalSettingsPanelProps {
  settings: EpsonFiscalSettings;
  storeSettings?: StoreSettings;
  closureSummary?: ClosureXmlSummary;
  onChangeSettings: (next: EpsonFiscalSettings) => void;
  compact?: boolean;
}

export const EpsonFiscalSettingsPanel: React.FC<EpsonFiscalSettingsPanelProps> = ({
  settings,
  storeSettings,
  closureSummary,
  onChangeSettings,
  compact = false,
}) => {
  const [draft, setDraft] = useState<EpsonFiscalSettings>(settings);
  const [savedNotice, setSavedNotice] = useState<boolean>(false);
  const [isTesting, setIsTesting] = useState<boolean>(false);
  const [testResult, setTestResult] = useState<
    EpsonPrintDispatchResult | CustomQ3xDispatchResult | null
  >(null);
  const [showTestXml, setShowTestXml] = useState<boolean>(false);
  const [copiedXml, setCopiedXml] = useState<boolean>(false);

  const [reportLoading, setReportLoading] = useState<'X' | 'Z' | null>(null);
  const [reportResult, setReportResult] = useState<{
    type: 'X' | 'Z';
    dispatch: EpsonPrintDispatchResult | CustomQ3xDispatchResult;
    timestamp: string;
  } | null>(null);
  const [showReportXml, setShowReportXml] = useState<boolean>(false);
  const [copiedReportXml, setCopiedReportXml] = useState<boolean>(false);
  const [zConfirmStep, setZConfirmStep] = useState<0 | 1 | 2>(0);
  const [unsentZCount, setUnsentZCount] = useState<number>(
    () => getUnsentZClosures().length
  );
  const [bridgeStatus, setBridgeStatus] = useState<'checking' | 'active' | 'inactive'>(
    'checking'
  );
  const [copiedTermuxCmd, setCopiedTermuxCmd] = useState<boolean>(false);
  const [showRtPassword, setShowRtPassword] = useState<boolean>(false);
  const isInsideIframe =
    typeof window !== 'undefined' && window.self !== window.top;
  const isAndroidDevice =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

  useEffect(() => {
    let active = true;
    const checkBridge = async () => {
      const detected = await probeLocalCustomRtBridge();
      if (active) {
        setBridgeStatus(detected ? 'active' : 'inactive');
      }
    };
    void checkBridge();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    const syncUnsent = () => setUnsentZCount(getUnsentZClosures().length);
    window.addEventListener(Z_REGISTER_UPDATED_EVENT, syncUnsent);
    return () => window.removeEventListener(Z_REGISTER_UPDATED_EVENT, syncUnsent);
  }, []);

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

  useEffect(() => {
    if (!copiedReportXml) return;
    const t = window.setTimeout(() => setCopiedReportXml(false), 1800);
    return () => window.clearTimeout(t);
  }, [copiedReportXml]);

  const isCustomDriver = draft.activeDriver === 'custom-q3x-rt';
  const activeWorkMode = isCustomDriver ? draft.customQ3x.workMode : draft.workMode;
  const endpointPreview = isCustomDriver
    ? buildCustomQ3xEndpoint(draft.customQ3x.ipAddress)
    : buildEpsonFiscalEndpoint(draft);
  const capacitorDetected = isCapacitorNativeRuntime();

  const handleSelectWorkMode = (mode: EpsonWorkMode) => {
    commitDraft((prev) => ({
      ...prev,
      workMode: mode,
      customQ3x: {
        ...prev.customQ3x,
        workMode: mode,
      },
    }));
    setTestResult(null);
    setReportResult(null);
  };

  const handleTestRtConnection = async () => {
    if (isTesting || reportLoading !== null) return;
    const normalized = saveEpsonFiscalSettings(draft);
    onChangeSettings(normalized);

    setIsTesting(true);
    setTestResult(null);
    setShowTestXml(false);

    if (normalized.activeDriver === 'custom-q3x-rt') {
      const statusXml = buildCustomQ3xPrinterStatusXml();
      const result = await sendCustomQ3xXml(statusXml, normalized.customQ3x);
      setIsTesting(false);
      setTestResult(result);
      if (result.bridgeActive !== undefined) {
        setBridgeStatus(result.bridgeActive ? 'active' : 'inactive');
      }
      if (result.simulated || (!result.ok && result.rawResponse)) {
        setShowTestXml(true);
      }
      return;
    }

    const xml = buildEpsonNonFiscalTestXml(normalized, storeSettings);
    const result = await sendEpsonFiscalXml(xml, normalized);
    setIsTesting(false);
    setTestResult(result);
    if (result.simulated) {
      setShowTestXml(true);
    }
  };

  const handleRunFiscalReport = async (reportType: 'X' | 'Z') => {
    if (isTesting || reportLoading !== null) return;
    const normalized = saveEpsonFiscalSettings(draft);
    onChangeSettings(normalized);

    setReportLoading(reportType);
    setReportResult(null);
    setShowReportXml(false);

    let dispatch: EpsonPrintDispatchResult | CustomQ3xDispatchResult;
    if (reportType === 'Z') {
      const outcome = await executeAndRegisterZClosure({
        rtSettings: normalized,
        storeSettings,
        source: normalized.activeDriver === 'custom-q3x-rt' ? 'custom-q3x-rt' : 'epson-rt',
        businessDay: closureSummary?.businessDay,
        receiptsCount: closureSummary?.receiptsCount,
        voidedCount: closureSummary?.voidedCount,
        voidedTotal: closureSummary?.voidedTotal,
        totalGross: closureSummary?.totalGross,
        cashTotal: closureSummary?.cashTotal,
        cardTotal: closureSummary?.cardTotal,
        emitSlipModalOnUnsent: true,
      });
      dispatch = outcome.dispatch;
      setUnsentZCount(outcome.unsentCount);
    } else {
      const xml = buildEpsonXReportXml(normalized);
      dispatch = await sendEpsonFiscalXml(xml, normalized);
    }

    setReportLoading(null);
    setReportResult({
      type: reportType,
      dispatch,
      timestamp: new Date().toLocaleString('it-IT', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    });
    if (dispatch.simulated) {
      setShowReportXml(true);
    }
  };

  const handleResetDefaults = () => {
    const reset = saveEpsonFiscalSettings({
      ...DEFAULT_EPSON_FISCAL_SETTINGS,
      vatVentilationDepartment: DEFAULT_EPSON_VENTILATION_DEPARTMENT,
      customQ3x: { ...DEFAULT_CUSTOM_Q3X_SETTINGS },
    });
    setDraft(reset);
    onChangeSettings(reset);
    setTestResult(null);
    setReportResult(null);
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

  const handleCopyReportXml = async () => {
    if (!reportResult?.dispatch.xmlSent) return;
    try {
      await navigator.clipboard.writeText(reportResult.dispatch.xmlSent);
      setCopiedReportXml(true);
    } catch {
      // Ignore clipboard errors in restricted frames
    }
  };

  const triggerTextDownload = (content: string, fileName: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    window.setTimeout(() => {
      link.remove();
      URL.revokeObjectURL(url);
    }, 1200);
  };

  const handleDownloadWindowsBatBridge = () => {
    const rtIp = draft.customQ3x.ipAddress.trim() || '192.168.1.103';
    const cmdIp =
      storeSettings?.connections?.comandaPrinter?.ipAddress || '192.168.16.95';
    const cmdPort = storeSettings?.connections?.comandaPrinter?.port || 9100;
    const script = buildWindowsBatBridgeScript(cmdIp, cmdPort, rtIp);
    triggerTextDownload(
      script,
      'Avvia-Bridge-Custom-RT.bat',
      'application/x-msdos-program;charset=utf-8'
    );
  };

  const handleDownloadPosBridge = () => {
    const rtIp = draft.customQ3x.ipAddress.trim() || '192.168.1.103';
    const cmdIp =
      storeSettings?.connections?.comandaPrinter?.ipAddress || '192.168.16.95';
    const cmdPort = storeSettings?.connections?.comandaPrinter?.port || 9100;
    const script = buildLocalP3lBridgeScript(cmdIp, cmdPort, rtIp);
    triggerTextDownload(
      script,
      'custom-pos-bridge.mjs',
      'application/javascript;charset=utf-8'
    );
  };

  const handleRecheckBridge = async () => {
    setBridgeStatus('checking');
    const detected = await probeLocalCustomRtBridge();
    setBridgeStatus(detected ? 'active' : 'inactive');
  };

  const termuxCommand =
    'command -v node >/dev/null 2>&1 || (termux-setup-storage && pkg update -y && pkg install nodejs -y); node "$(ls -t ~/storage/downloads/custom-pos-bridge*.mjs | head -n1)"';

  const handleCopyTermuxCommand = async () => {
    try {
      await navigator.clipboard.writeText(termuxCommand);
      setCopiedTermuxCmd(true);
      window.setTimeout(() => setCopiedTermuxCmd(false), 2000);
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
              Impostazioni Cassa &amp; Registratore Telematico
            </h2>
            <p className="text-xs text-stone-500 truncate">
              {isCustomDriver
                ? 'Custom Q3X-F RT (LAN XML Web Services · Android POS Touch)'
                : 'Epson RT (ePOS-Print / Fiscal XML)'}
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
            title="Ripristina valori predefiniti"
            className="h-9 px-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </div>

      <div className={`${compact ? 'p-4' : 'p-5'} space-y-5`}>
        {/* 0. Driver Registratore Telematico */}
        <div>
          <span className="block text-xs font-bold text-stone-700 mb-2">
            Modello Registratore Telematico (RT)
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 bg-stone-100 rounded-xl border border-stone-200">
            {(
              [
                {
                  id: 'custom-q3x-rt' as RtDriverBrand,
                  title: 'Custom Q3X-F RT (LAN)',
                  subtitle: 'XML diretto su /xml/printer.htm + Lotteria + Reparti 4/10/22%',
                },
                {
                  id: 'epson-rt' as RtDriverBrand,
                  title: 'Epson RT (ePOS-Print)',
                  subtitle: 'SOAP XML su /cgi-bin/fpmate.cgi (Ventilazione IVA)',
                },
              ] as const
            ).map((drv) => {
              const active = draft.activeDriver === drv.id;
              return (
                <button
                  key={drv.id}
                  type="button"
                  onClick={() => {
                    commitDraft((prev) => ({ ...prev, activeDriver: drv.id }));
                    setTestResult(null);
                    setReportResult(null);
                  }}
                  className={`min-h-[54px] px-3.5 py-2.5 rounded-lg text-left transition-all cursor-pointer ${
                    active
                      ? 'bg-orange-700 text-white shadow-xs'
                      : 'text-stone-700 hover:bg-white/70'
                  }`}
                >
                  <span className="block text-xs font-extrabold leading-tight">
                    {drv.title}
                  </span>
                  <span
                    className={`block text-[11px] mt-0.5 leading-snug ${
                      active ? 'text-orange-100' : 'text-stone-500'
                    }`}
                  >
                    {drv.subtitle}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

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
                  title: 'Stampa Reale (Rete LAN)',
                  subtitle: isCustomDriver
                    ? 'HTTP POST diretto verso Custom Q3X-F RT'
                    : 'Invio diretto HTTP/HTTPS al registratore Epson',
                  Icon: Wifi,
                },
              ] as const
            ).map((opt) => {
              const active = activeWorkMode === opt.id;
              const Icon = opt.Icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectWorkMode(opt.id)}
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

        {/* 2. Configurazione Rete & Reparti */}
        {isCustomDriver ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-8">
                <label
                  htmlFor="custom-rt-ip-input"
                  className="block text-xs font-semibold text-stone-700 mb-1.5"
                >
                  Indirizzo IP Custom Q3X-F RT (LAN)
                </label>
                <input
                  id="custom-rt-ip-input"
                  type="text"
                  value={draft.customQ3x.ipAddress}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      customQ3x: { ...prev.customQ3x, ipAddress: e.target.value },
                    }))
                  }
                  onBlur={() => commitDraft((prev) => prev)}
                  placeholder="192.168.1.100"
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 bg-white font-mono-num text-sm font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>

              <div className="sm:col-span-4">
                <label
                  htmlFor="custom-rt-operator-input"
                  className="block text-xs font-semibold text-stone-700 mb-1.5"
                >
                  Operatore RT
                </label>
                <input
                  id="custom-rt-operator-input"
                  type="text"
                  inputMode="numeric"
                  value={draft.customQ3x.operator}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      customQ3x: { ...prev.customQ3x, operator: e.target.value },
                    }))
                  }
                  onBlur={() => commitDraft((prev) => prev)}
                  placeholder="1"
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 bg-white font-mono-num text-sm font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
              <div>
                <label
                  htmlFor="custom-rt-username-input"
                  className="block text-xs font-semibold text-stone-700 mb-1"
                >
                  Username Web Server RT (opzionale)
                </label>
                <input
                  id="custom-rt-username-input"
                  type="text"
                  autoComplete="off"
                  value={draft.customQ3x.username ?? ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      customQ3x: { ...prev.customQ3x, username: e.target.value },
                    }))
                  }
                  onBlur={() => commitDraft((prev) => prev)}
                  placeholder="Es. Matricola RT o admin"
                  className="w-full h-11 px-3.5 rounded-xl border border-stone-300 bg-white font-mono-num text-sm font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                />
              </div>
              <div>
                <label
                  htmlFor="custom-rt-password-input"
                  className="block text-xs font-semibold text-stone-700 mb-1"
                >
                  Password Web Server RT (opzionale)
                </label>
                <div className="relative">
                  <input
                    id="custom-rt-password-input"
                    type={showRtPassword ? 'text' : 'password'}
                    autoComplete="off"
                    value={draft.customQ3x.password ?? ''}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        customQ3x: { ...prev.customQ3x, password: e.target.value },
                      }))
                    }
                    onBlur={() => commitDraft((prev) => prev)}
                    placeholder="Matricola RT o password HTTP"
                    className="w-full h-11 pl-3.5 pr-11 rounded-xl border border-stone-300 bg-white font-mono-num text-sm font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRtPassword((prev) => !prev)}
                    aria-label={showRtPassword ? 'Nascondi password RT' : 'Mostra password RT'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-stone-500 hover:bg-stone-100 hover:text-stone-900 cursor-pointer"
                  >
                    {showRtPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
              <p className="sm:col-span-2 text-[11px] text-stone-500 leading-snug">
                Necessario solo se la Custom Q3X-F RT risponde{' '}
                <strong className="text-stone-700">401 Unauthorized</strong>: su molte casse Custom RT username e password coincidono con la{' '}
                <strong className="text-stone-700">Matricola RT</strong> riportata sull&apos;etichetta fiscale.
              </p>
            </div>

            <div className="rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-stone-500">
                  Endpoint Custom Q3X-F XML Web Services
                </span>
                <span
                  className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                    bridgeStatus === 'active'
                      ? 'bg-emerald-100 text-emerald-800'
                      : bridgeStatus === 'checking'
                      ? 'bg-stone-200 text-stone-700'
                      : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {bridgeStatus === 'active'
                    ? `${isAndroidDevice ? 'Bridge Android' : 'Bridge PC'}: Attivo (127.0.0.1:8081)`
                    : bridgeStatus === 'checking'
                    ? `Verifica ${isAndroidDevice ? 'Bridge Locale' : 'Bridge PC'}...`
                    : `${isAndroidDevice ? 'Bridge Locale' : 'Bridge PC'}: Non rilevato`}
                </span>
              </div>
              <code className="font-mono-num text-xs font-bold text-stone-800 break-all">
                {endpointPreview}
              </code>
              {!capacitorDetected && (
                <div className="pt-1 flex flex-wrap items-center gap-1.5">
                  {isAndroidDevice ? (
                    <>
                      <button
                        type="button"
                        onClick={handleDownloadPosBridge}
                        className="h-8 px-2.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Scarica Bridge Android (.mjs)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyTermuxCommand()}
                        className="h-8 px-2.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedTermuxCmd ? (
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {copiedTermuxCmd ? 'Comando Copiato' : 'Comando Termux'}
                        </span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleDownloadWindowsBatBridge}
                        className="h-8 px-2.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Scarica Bridge Windows (.bat)</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadPosBridge}
                        className="h-8 px-2.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Node (.mjs)</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleRecheckBridge()}
                    className="h-8 px-2.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Verifica</span>
                  </button>
                  {isInsideIframe && typeof window !== 'undefined' && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-8 px-2.5 rounded-lg border border-orange-300 bg-orange-50 hover:bg-orange-100 text-orange-900 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Apri in Nuova Scheda</span>
                    </a>
                  )}
                </div>
              )}
            </div>

            {/* Mappatura Reparti IVA Custom Q3X-F */}
            <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 space-y-2">
              <span className="block text-xs font-extrabold text-stone-900">
                Mappatura Reparti Fiscali Custom Q3X-F
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-mono-num">
                <div className="rounded-lg border border-stone-200 bg-white px-3 py-2">
                  <span className="block font-extrabold text-stone-900">Reparto 1</span>
                  <span className="font-sans text-[11px] text-stone-600">
                    IVA 4% — Pane / Forno base
                  </span>
                </div>
                <div className="rounded-lg border border-stone-200 bg-white px-3 py-2">
                  <span className="block font-extrabold text-stone-900">Reparto 2</span>
                  <span className="font-sans text-[11px] text-stone-600">
                    IVA 10% — Pizza / Rosticceria
                  </span>
                </div>
                <div className="rounded-lg border border-stone-200 bg-white px-3 py-2">
                  <span className="block font-extrabold text-stone-900">Reparto 3</span>
                  <span className="font-sans text-[11px] text-stone-600">
                    IVA 22% — Bevande / Alcolici
                  </span>
                </div>
              </div>
            </div>

            {/* Capacitor / Android POS + Non-Fiscal Invoice Slip options */}
            <div className="space-y-2">
              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-stone-200 bg-stone-50/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.customQ3x.useCapacitorHttpFallback}
                  onChange={(e) =>
                    commitDraft((prev) => ({
                      ...prev,
                      customQ3x: {
                        ...prev.customQ3x,
                        useCapacitorHttpFallback: e.target.checked,
                      },
                    }))
                  }
                  className="mt-0.5 w-4 h-4 accent-orange-700 rounded"
                />
                <div className="text-xs">
                  <span className="font-bold text-stone-900 flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-orange-700" />
                    <span>
                      Fallback nativo CapacitorHttp (Android APK · bypass CORS / Mixed Content)
                    </span>
                  </span>
                  <span className="block text-[11px] text-stone-500 mt-0.5">
                    Stato ambiente:{' '}
                    <strong className="text-stone-700">
                      {capacitorDetected
                        ? 'Runtime nativo Capacitor rilevato'
                        : 'Browser web standard (CORS soggetto a policy HTTPS -> HTTP)'}
                    </strong>
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-stone-200 bg-stone-50/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.customQ3x.printNonFiscalOnInvoice}
                  onChange={(e) =>
                    commitDraft((prev) => ({
                      ...prev,
                      customQ3x: {
                        ...prev.customQ3x,
                        printNonFiscalOnInvoice: e.target.checked,
                      },
                    }))
                  }
                  className="mt-0.5 w-4 h-4 accent-orange-700 rounded"
                />
                <div className="text-xs">
                  <span className="font-bold text-stone-900">
                    Stampa promemoria non fiscale (&lt;printerNonFiscal&gt;) quando si emette Fattura
                  </span>
                  <span className="block text-[11px] text-stone-500 mt-0.5">
                    Le fatture elettroniche non inviano mai &lt;printerFiscalReceipt&gt; per evitare doppia tassazione IVA.
                  </span>
                </div>
              </label>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-6">
                <label
                  htmlFor="epson-ip-input"
                  className="block text-xs font-semibold text-stone-700 mb-1.5"
                >
                  Indirizzo IP Stampante Epson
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

            <div className="rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-stone-500">
                Endpoint Epson ePOS-Print / Fiscal XML
              </span>
              <code className="font-mono-num text-xs font-bold text-stone-800 break-all">
                {endpointPreview}
              </code>
            </div>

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
                  <code className="font-mono-num">&lt;printRecItem&gt;</code> senza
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
          </div>
        )}

        {/* 4. Test Connessione RT */}
        <div className="pt-1 space-y-3">
          <button
            type="button"
            disabled={isTesting}
            onClick={() => void handleTestRtConnection()}
            className="w-full h-12 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
          >
            {isTesting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Test Connessione RT in corso...</span>
              </>
            ) : (
              <>
                <Printer className="w-4 h-4 text-orange-400" />
                <span>
                  {isCustomDriver
                    ? 'Test Connessione RT (<queryPrinterStatus />)'
                    : 'Test Connessione / Stampa Non Fiscale'}
                </span>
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
                      ? `Simulazione Offline (${isCustomDriver ? 'Custom Q3X-F RT' : 'Epson RT'})`
                      : testResult.ok
                      ? 'Stampante RT Raggiungibile — Test OK'
                      : 'Stampante Non Raggiungibile / Errore Connessione'}
                  </p>
                  <p className="text-xs mt-0.5 break-words opacity-90">
                    {testResult.message}
                  </p>
                  {testResult.errorCode && !testResult.ok && (
                    <p className="text-[11px] font-mono-num font-bold mt-1">
                      Codice: {testResult.errorCode}
                    </p>
                  )}
                  {!testResult.ok &&
                    (testResult.errorCode === 'MIXED_CONTENT_OR_CORS' ||
                      testResult.errorCode === 'CORS_OR_NETWORK') && (
                      <div className="mt-2.5 space-y-2">
                        {isAndroidDevice ? (
                          <div className="text-[11px] font-semibold text-red-900 leading-snug space-y-1">
                            <p>
                              <strong>Monitor Android rilevato:</strong> da Chrome su pagina HTTPS non è consentito inviare XML diretti a{' '}
                              <code className="font-mono-num">{endpointPreview}</code>.
                            </p>
                            <p>
                              Per collegarla direttamente dal monitor Android hai 3 strade: 1) Installare il gestionale come{' '}
                              <strong>APK Android Capacitor</strong> (usa <code className="font-mono-num">CapacitorHttp</code> nativo); 2) Avviare il Bridge su questo monitor con{' '}
                              <strong>Termux</strong> (scarica <code className="font-mono-num">.mjs</code> + copia comando) aprendo l&apos;app in una nuova scheda Chrome; 3) Avviare il gestionale in locale via HTTP.
                            </p>
                          </div>
                        ) : (
                          <p className="text-[11px] font-semibold text-red-900 leading-snug">
                            Come collegarla su PC Windows: 1) Se sei nell&apos;anteprima AI Studio aprila in una nuova scheda; 2) Scarica il file{' '}
                            <code className="font-mono-num font-bold">Avvia-Bridge-Custom-RT.bat</code> e fai doppio clic per avviarlo (nessuna installazione richiesta).
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {isInsideIframe && typeof window !== 'undefined' && (
                            <a
                              href={window.location.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="h-9 px-3 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Apri in Nuova Scheda</span>
                            </a>
                          )}
                          {isAndroidDevice ? (
                            <>
                              <button
                                type="button"
                                onClick={handleDownloadPosBridge}
                                className="h-9 px-3 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Scarica Bridge (.mjs)</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleCopyTermuxCommand()}
                                className="h-9 px-3 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                {copiedTermuxCmd ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {copiedTermuxCmd
                                    ? 'Comando Termux Copiato'
                                    : 'Copia Comando Termux'}
                                </span>
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={handleDownloadWindowsBatBridge}
                              className="h-9 px-3 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Scarica Bridge Windows (.bat)</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleSelectWorkMode('simulation')}
                            className="h-9 px-3 rounded-lg border border-red-300 bg-white hover:bg-red-100 text-red-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <WifiOff className="w-3.5 h-3.5" />
                            <span>Passa a Simulazione Offline</span>
                          </button>
                        </div>
                      </div>
                    )}
                  {!testResult.ok &&
                    testResult.errorCode === 'HTTP_401' &&
                    'needsBridgeUpdate' in testResult &&
                    testResult.needsBridgeUpdate && (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {isAndroidDevice ? (
                          <>
                            <button
                              type="button"
                              onClick={handleDownloadPosBridge}
                              className="h-9 px-3 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Riscarica Bridge Aggiornato (.mjs)</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCopyTermuxCommand()}
                              className="h-9 px-3 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              {copiedTermuxCmd ? (
                                <Check className="w-3.5 h-3.5 text-emerald-700" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {copiedTermuxCmd
                                  ? 'Comando Termux Copiato'
                                  : 'Copia Comando Termux'}
                              </span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={handleDownloadWindowsBatBridge}
                            className="h-9 px-3 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Riscarica Bridge Windows (.bat)</span>
                          </button>
                        )}
                      </div>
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
                    {showTestXml ? 'Nascondi XML Test' : 'Visualizza XML Test'}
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

        {/* 5. Chiusure e Report Fiscali */}
        <div className="pt-4 border-t border-stone-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold text-stone-900 uppercase tracking-wider">
                Chiusure e Report Fiscali RT
              </h3>
              <p className="text-[11px] text-stone-500 mt-0.5">
                {isCustomDriver
                  ? 'Chiusura fiscale giornaliera con invio telematico corrispettivi (Azzeramento Z)'
                  : 'Lettura parziale (Report X) o chiusura fiscale giornaliera (Report Z)'}
              </p>
            </div>
            {unsentZCount > 0 && (
              <span className="text-[11px] font-extrabold text-red-700 bg-red-50 border border-red-200 px-2.5 py-1 rounded-lg font-mono-num">
                Z non inviate AdE: {unsentZCount}
              </span>
            )}
          </div>

          <div
            className={`grid grid-cols-1 ${
              isCustomDriver ? 'sm:grid-cols-1' : 'sm:grid-cols-2'
            } gap-2.5`}
          >
            {!isCustomDriver && (
              <button
                type="button"
                disabled={isTesting || reportLoading !== null}
                onClick={() => void handleRunFiscalReport('X')}
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-60 text-stone-900 text-xs font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
              >
                {reportLoading === 'X' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-orange-700 shrink-0" />
                    <span>Invio Report X...</span>
                  </>
                ) : (
                  <>
                    <FileText className="w-4 h-4 text-orange-700 shrink-0" />
                    <span>Lettura Giornaliera (Report X)</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              disabled={isTesting || reportLoading !== null}
              onClick={() => setZConfirmStep(1)}
              className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white text-xs font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
            >
              {reportLoading === 'Z' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>Invio Chiusura Fiscale Z...</span>
                </>
              ) : (
                <>
                  <Printer className="w-4 h-4 shrink-0" />
                  <span>Chiusura Fiscale RT (Azzeramento Z)</span>
                </>
              )}
            </button>
          </div>

          {reportResult && (
            <div
              role={reportResult.dispatch.ok ? 'status' : 'alert'}
              className={`rounded-xl border p-3.5 space-y-3 ${
                reportResult.dispatch.ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-red-300 bg-red-50 text-red-950'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {reportResult.dispatch.ok ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-extrabold">
                    {reportResult.dispatch.simulated
                      ? `Anteprima Report ${reportResult.type} (Simulazione Offline)`
                      : reportResult.dispatch.ok
                      ? `Report ${reportResult.type} completato e trasmesso`
                      : `Errore invio Report ${reportResult.type}`}
                  </p>
                  <p className="text-xs mt-0.5 break-words opacity-90">
                    {reportResult.dispatch.message}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-black/10">
                <button
                  type="button"
                  onClick={() => setShowReportXml((prev) => !prev)}
                  className="h-9 px-2.5 rounded-lg bg-white/80 hover:bg-white border border-black/15 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  <span>
                    {showReportXml
                      ? 'Nascondi XML Report'
                      : `Visualizza XML Report ${reportResult.type}`}
                  </span>
                  {showReportXml ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>

                {showReportXml && (
                  <button
                    type="button"
                    onClick={() => void handleCopyReportXml()}
                    className="h-9 px-2.5 rounded-lg bg-white/80 hover:bg-white border border-black/15 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    {copiedReportXml ? (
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

              {showReportXml && (
                <pre className="p-3 rounded-lg bg-stone-900 text-stone-100 font-mono-num text-[11px] leading-relaxed overflow-x-auto max-h-56">
                  {reportResult.dispatch.xmlSent}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Double Confirmation Dialog for Z-Closure */}
      {zConfirmStep > 0 && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-950/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rt-z-confirm-title"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 bg-red-50 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3
                id="rt-z-confirm-title"
                className="text-base font-extrabold text-red-950"
              >
                {zConfirmStep === 1
                  ? 'Chiusura Fiscale RT — Conferma 1/2'
                  : 'Conferma Definitiva Azzeramento Z (2/2)'}
              </h3>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-sm font-semibold text-stone-800 leading-relaxed">
                {zConfirmStep === 1
                  ? "Attenzione: questa operazione azzera i corrispettivi giornalieri ed effettua la trasmissione telematica all'Agenzia delle Entrate. Vuoi proseguire?"
                  : 'Confermi definitivamente l’invio del comando <printZReport /> al Registratore Telematico? L’operazione giornaliera non è reversibile.'}
              </p>

              <div className="rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs text-stone-600">
                Modalità attiva:{' '}
                <strong className="text-stone-900">
                  {activeWorkMode === 'simulation'
                    ? 'Simulazione (Test Offline — nessun invio reale)'
                    : `Stampa Reale (${endpointPreview})`}
                </strong>
              </div>
            </div>

            <div className="px-5 py-4 border-t border-stone-200 bg-stone-50 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setZConfirmStep(0)}
                className="h-11 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-xs sm:text-sm font-bold text-stone-800 cursor-pointer"
              >
                Annulla
              </button>
              {zConfirmStep === 1 ? (
                <button
                  type="button"
                  onClick={() => setZConfirmStep(2)}
                  className="h-11 px-5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-extrabold cursor-pointer"
                >
                  Prosegui (1/2)
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setZConfirmStep(0);
                    void handleRunFiscalReport('Z');
                  }}
                  className="h-11 px-5 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Conferma e Invia Report Z</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface ImpostazioniCassaModalProps {
  isOpen: boolean;
  settings: EpsonFiscalSettings;
  storeSettings?: StoreSettings;
  closureSummary?: ClosureXmlSummary;
  onChangeSettings: (next: EpsonFiscalSettings) => void;
  onClose: () => void;
}

export const ImpostazioniCassaModal: React.FC<ImpostazioniCassaModalProps> = ({
  isOpen,
  settings,
  storeSettings,
  closureSummary,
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
              Impostazioni Cassa — Custom Q3X-F RT
            </h2>
            <p className="text-xs text-stone-500">
              Custom Q3X-F RT (http://&lt;IP&gt;/xml/printer.htm) / Epson RT — salvataggio locale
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
            closureSummary={closureSummary}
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
