import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Loader2,
  Plus,
  ReceiptText,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { SaleUnit, VatMode, VatRate } from '../types/pos';
import { compressImageFile } from '../utils/imageUpload';
import { calculateLineTotal, formatCurrency, roundCurrency } from '../utils/posCalculations';
import { CameraModal } from './CameraModal';

export interface ScaleOcrCartLineInput {
  name: string;
  unit: SaleUnit;
  unitPrice: number;
  quantityOrGrams: number;
  vatRate: VatRate;
  notes: string[];
}

interface ScaleReceiptOcrModalProps {
  isOpen: boolean;
  vatMode: VatMode;
  onConfirmLines: (lines: ScaleOcrCartLineInput[]) => void;
  onClose: () => void;
}

interface ApiOcrLine {
  label: string;
  unit: 'pz' | 'kg';
  quantity: number;
  grams: number;
  unitPrice: number;
  lineTotal: number;
}

interface ApiOcrResponse {
  receiptTotal?: number;
  barcode?: string;
  operatorInfo?: string;
  lines?: ApiOcrLine[];
  error?: string;
}

interface EditableOcrRow {
  rowId: string;
  included: boolean;
  label: string;
  unit: SaleUnit;
  quantity: number;
  grams: number;
  unitPrice: number;
  printedLineTotal: number;
  vatRate: VatRate;
  manuallyEditedMath: boolean;
}

function resolveRowEffectiveTotal(row: EditableOcrRow): number {
  const computed = calculateLineTotal(
    row.unit,
    row.unitPrice,
    row.unit === 'kg' ? row.grams : row.quantity
  );
  if (
    !row.manuallyEditedMath &&
    row.unit === 'kg' &&
    row.printedLineTotal > 0 &&
    Math.abs(computed - row.printedLineTotal) >= 0.005
  ) {
    return roundCurrency(row.printedLineTotal);
  }
  return computed;
}

export function ScaleReceiptOcrModal({
  isOpen,
  vatMode,
  onConfirmLines,
  onClose,
}: ScaleReceiptOcrModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [ocrError, setOcrError] = useState<string>('');
  const [isCameraOpen, setIsCameraOpen] = useState(false);

  const [receiptTotal, setReceiptTotal] = useState<number>(0);
  const [barcode, setBarcode] = useState<string>('');
  const [operatorInfo, setOperatorInfo] = useState<string>('');
  const [rows, setRows] = useState<EditableOcrRow[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setPreviewDataUrl('');
    setIsAnalyzing(false);
    setOcrError('');
    setIsCameraOpen(false);
    setReceiptTotal(0);
    setBarcode('');
    setOperatorInfo('');
    setRows([]);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || isCameraOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isCameraOpen, onClose]);

  const analyzeImage = async (dataUrl: string) => {
    setPreviewDataUrl(dataUrl);
    setOcrError('');
    setIsAnalyzing(true);
    setRows([]);
    setReceiptTotal(0);
    setBarcode('');
    setOperatorInfo('');

    try {
      const response = await fetch('/api/bilancia/leggi-scontrino', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: dataUrl }),
      });

      const payload = (await response.json().catch(() => ({}))) as ApiOcrResponse;
      if (!response.ok) {
        throw new Error(payload.error || 'Impossibile leggere lo scontrino.');
      }

      const apiLines = Array.isArray(payload.lines) ? payload.lines : [];
      if (apiLines.length === 0) {
        setOcrError(
          'Nessuna riga di vendita riconosciuta nella foto. Prova ad avvicinarti leggermente allo scontrino con buona luce.'
        );
        return;
      }

      const mappedRows: EditableOcrRow[] = apiLines.map((line, idx) => ({
        rowId: `ocr-${Date.now()}-${idx}`,
        included: true,
        label: line.label || `Articolo Bilancia ${idx + 1}`,
        unit: line.unit === 'kg' ? 'kg' : 'pz',
        quantity: line.unit === 'kg' ? 1 : Math.max(1, line.quantity || 1),
        grams: line.unit === 'kg' ? Math.max(1, line.grams || 1) : 0,
        unitPrice: Math.max(0, Number(line.unitPrice) || 0),
        printedLineTotal: Math.max(0, Number(line.lineTotal) || 0),
        vatRate: 4,
        manuallyEditedMath: false,
      }));

      setRows(mappedRows);
      setReceiptTotal(Math.max(0, Number(payload.receiptTotal) || 0));
      setBarcode(typeof payload.barcode === 'string' ? payload.barcode : '');
      setOperatorInfo(typeof payload.operatorInfo === 'string' ? payload.operatorInfo : '');
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Errore durante la lettura OCR dello scontrino.';
      setOcrError(msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setOcrError('');
      const compressed = await compressImageFile(file, 1200, 0.85);
      await analyzeImage(compressed);
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Impossibile elaborare l’immagine selezionata.';
      setOcrError(msg);
    }
  };

  const selectedRows = useMemo(() => rows.filter((r) => r.included), [rows]);

  const selectedSum = useMemo(
    () =>
      roundCurrency(
        selectedRows.reduce((acc, row) => acc + resolveRowEffectiveTotal(row), 0)
      ),
    [selectedRows]
  );

  const totalsMatchReceipt =
    receiptTotal > 0 && Math.abs(selectedSum - receiptTotal) < 0.015;

  const updateRow = (rowId: string, updater: (prev: EditableOcrRow) => EditableOcrRow) => {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? updater(r) : r)));
  };

  const handleAddEmptyRow = () => {
    setRows((prev) => [
      ...prev,
      {
        rowId: `ocr-manual-${Date.now()}`,
        included: true,
        label: `Voce Bilancia ${prev.length + 1}`,
        unit: 'pz',
        quantity: 1,
        grams: 0,
        unitPrice: 1,
        printedLineTotal: 1,
        vatRate: 4,
        manuallyEditedMath: true,
      },
    ]);
  };

  const handleConfirm = () => {
    if (selectedRows.length === 0) return;
    const output: ScaleOcrCartLineInput[] = selectedRows
      .map((row): ScaleOcrCartLineInput | null => {
        const cleanName = row.label.trim() || 'Articolo Bilancia';
        const effectiveTotal = resolveRowEffectiveTotal(row);
        if (effectiveTotal <= 0) return null;

        const baseNotes: string[] = [];
        if (barcode) baseNotes.push(`Bilancia ${barcode}`);

        if (row.unit === 'kg') {
          const computedKgTotal = calculateLineTotal('kg', row.unitPrice, row.grams);
          if (
            !row.manuallyEditedMath &&
            row.printedLineTotal > 0 &&
            Math.abs(computedKgTotal - row.printedLineTotal) >= 0.005
          ) {
            const kgStr = (row.grams / 1000).toLocaleString('it-IT', {
              minimumFractionDigits: 3,
              maximumFractionDigits: 3,
            });
            return {
              name: cleanName,
              unit: 'pz',
              unitPrice: roundCurrency(row.printedLineTotal),
              quantityOrGrams: 1,
              vatRate: row.vatRate,
              notes: [...baseNotes, `${kgStr} kg × ${formatCurrency(row.unitPrice)}/kg`],
            };
          }

          return {
            name: cleanName,
            unit: 'kg',
            unitPrice: roundCurrency(row.unitPrice),
            quantityOrGrams: Math.max(1, Math.round(row.grams)),
            vatRate: row.vatRate,
            notes: baseNotes,
          };
        }

        return {
          name: cleanName,
          unit: 'pz',
          unitPrice: roundCurrency(row.unitPrice),
          quantityOrGrams: Math.max(1, Math.round(row.quantity)),
          vatRate: row.vatRate,
          notes: baseNotes,
        };
      })
      .filter((item): item is ScaleOcrCartLineInput => item !== null);

    if (output.length === 0) return;
    onConfirmLines(output);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-stone-950/65 backdrop-blur-[2px] p-0 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scale-ocr-title"
        onClick={(e) => {
          if (!isCameraOpen && e.target === e.currentTarget) {
            onClose();
          }
        }}
      >
        <div className="bg-white w-full sm:max-w-2xl max-h-[94vh] sm:rounded-2xl rounded-t-2xl border border-stone-200 shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-5 py-3.5 border-b border-stone-200 bg-stone-50 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center shrink-0">
                <ReceiptText className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2
                  id="scale-ocr-title"
                  className="text-base sm:text-lg font-extrabold text-stone-900 truncate"
                >
                  Leggi Righe Scontrino Bilancia
                </h2>
                <p className="text-xs text-stone-500 truncate">
                  Fotografa lo scontrino della bilancia per estrarre le singole voci nel conto
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Chiudi lettura scontrino bilancia"
              className="p-2 rounded-xl text-stone-500 hover:text-stone-900 hover:bg-stone-200/70 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void handleFileChange(e)}
          />

          {/* Body */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
            {/* Capture / Upload Source Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={() => setIsCameraOpen(true)}
                className="h-12 px-4 rounded-xl bg-orange-700 hover:bg-orange-800 disabled:bg-stone-300 text-white font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
              >
                <Camera className="w-4 h-4 shrink-0" />
                <span>Scatta con Fotocamera Live</span>
              </button>

              <button
                type="button"
                disabled={isAnalyzing}
                onClick={() => fileInputRef.current?.click()}
                className="h-12 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 disabled:bg-stone-100 text-stone-800 font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
              >
                <Upload className="w-4 h-4 shrink-0 text-stone-600" />
                <span>Foto Dispositivo / Galleria</span>
              </button>
            </div>

            {!previewDataUrl && !isAnalyzing && !ocrError && (
              <div className="rounded-xl border border-dashed border-stone-300 bg-stone-50 p-5 text-center space-y-1.5">
                <p className="text-sm font-bold text-stone-800">
                  Inquadra bene le righe stampate e il totale
                </p>
                <p className="text-xs text-stone-500">
                  Riconosce automaticamente righe a pezzo (es. 4,00 x 1) e righe a peso (es. 0,122 kg x 1,00 €/kg), così le inserisci subito sullo scontrino.
                </p>
              </div>
            )}

            {isAnalyzing && (
              <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-5 flex flex-col items-center justify-center text-center gap-2.5">
                <Loader2 className="w-7 h-7 text-orange-700 animate-spin" />
                <div>
                  <p className="text-sm font-extrabold text-stone-900">
                    Lettura delle righe in corso...
                  </p>
                  <p className="text-xs text-stone-600">
                    Estrazione articoli, pesi e prezzi dallo scontrino della bilancia
                  </p>
                </div>
              </div>
            )}

            {ocrError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-xs font-bold text-red-900">{ocrError}</p>
                  {previewDataUrl && (
                    <button
                      type="button"
                      onClick={() => void analyzeImage(previewDataUrl)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-bold"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Riprova analisi foto</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Review Extracted Lines */}
            {previewDataUrl && !isAnalyzing && rows.length > 0 && (
              <div className="space-y-3">
                {/* Summary Strip */}
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3">
                  <img
                    src={previewDataUrl}
                    alt="Anteprima scontrino bilancia"
                    className="w-16 h-20 object-cover rounded-lg border border-stone-300 shrink-0 bg-white"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-stone-500">
                        {selectedRows.length} di {rows.length} righe selezionate
                      </span>
                      {barcode && (
                        <span className="text-[11px] font-mono-num font-bold text-stone-600 bg-white border border-stone-200 px-2 py-0.5 rounded-md">
                          EAN {barcode}
                        </span>
                      )}
                      {operatorInfo && (
                        <span className="text-[11px] font-semibold text-stone-500 truncate">
                          {operatorInfo}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="text-sm font-extrabold text-stone-900 font-mono-num">
                        Totale selezionato: {formatCurrency(selectedSum)}
                      </div>
                      {receiptTotal > 0 && (
                        <div
                          className={`inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-md ${
                            totalsMatchReceipt
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {totalsMatchReceipt ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>
                            Stampato: {formatCurrency(receiptTotal)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Editable Lines List */}
                <div className="space-y-2">
                  {rows.map((row) => {
                    const rowTotal = resolveRowEffectiveTotal(row);
                    return (
                      <div
                        key={row.rowId}
                        className={`rounded-xl border p-3 transition-colors ${
                          row.included
                            ? 'border-stone-200 bg-white'
                            : 'border-stone-200 bg-stone-50/70 opacity-60'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              updateRow(row.rowId, (prev) => ({
                                ...prev,
                                included: !prev.included,
                              }))
                            }
                            aria-label={row.included ? 'Escludi riga' : 'Includi riga'}
                            className={`mt-1 w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                              row.included
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'bg-white border-stone-300 text-transparent'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>

                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={row.label}
                                onChange={(e) =>
                                  updateRow(row.rowId, (prev) => ({
                                    ...prev,
                                    label: e.target.value,
                                  }))
                                }
                                placeholder="Nome articolo"
                                className="flex-1 min-w-0 h-9 px-2.5 rounded-lg border border-stone-300 text-sm font-bold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
                              />
                              <div className="font-mono-num text-sm font-extrabold text-stone-900 shrink-0 min-w-[70px] text-right">
                                {formatCurrency(rowTotal)}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setRows((prev) =>
                                    prev.filter((item) => item.rowId !== row.rowId)
                                  )
                                }
                                aria-label="Rimuovi riga"
                                className="p-1.5 rounded-lg text-stone-400 hover:text-red-700 hover:bg-red-50 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>

                            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                              <div>
                                <label className="block text-[10px] font-bold text-stone-500 uppercase mb-0.5">
                                  Unità
                                </label>
                                <select
                                  value={row.unit}
                                  onChange={(e) => {
                                    const nextUnit = e.target.value === 'kg' ? 'kg' : 'pz';
                                    updateRow(row.rowId, (prev) => ({
                                      ...prev,
                                      unit: nextUnit,
                                      grams: nextUnit === 'kg' ? prev.grams || 100 : 0,
                                      quantity: nextUnit === 'pz' ? prev.quantity || 1 : 1,
                                      manuallyEditedMath: true,
                                    }));
                                  }}
                                  className="w-full h-8 px-2 rounded-lg border border-stone-300 bg-white text-xs font-bold text-stone-900"
                                >
                                  <option value="pz">Pezzi (pz)</option>
                                  <option value="kg">Peso (g)</option>
                                </select>
                              </div>

                              <div>
                                <label className="block text-[10px] font-bold text-stone-500 uppercase mb-0.5">
                                  {row.unit === 'kg' ? 'Grammi' : 'Quantità'}
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  step={1}
                                  value={row.unit === 'kg' ? row.grams : row.quantity}
                                  onChange={(e) => {
                                    const val = Math.max(1, Math.round(Number(e.target.value) || 1));
                                    updateRow(row.rowId, (prev) => ({
                                      ...prev,
                                      grams: prev.unit === 'kg' ? val : 0,
                                      quantity: prev.unit === 'pz' ? val : 1,
                                      manuallyEditedMath: true,
                                    }));
                                  }}
                                  className="w-full h-8 px-2 rounded-lg border border-stone-300 font-mono-num text-xs font-bold text-stone-900"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] font-bold text-stone-500 uppercase mb-0.5">
                                  {row.unit === 'kg' ? '€/kg' : 'Prezzo €'}
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  step={0.01}
                                  value={row.unitPrice}
                                  onChange={(e) => {
                                    const val = Math.max(0, Number(e.target.value) || 0);
                                    updateRow(row.rowId, (prev) => ({
                                      ...prev,
                                      unitPrice: val,
                                      manuallyEditedMath: true,
                                    }));
                                  }}
                                  className="w-full h-8 px-2 rounded-lg border border-stone-300 font-mono-num text-xs font-bold text-stone-900"
                                />
                              </div>

                              {vatMode === 'analitica' && (
                                <div>
                                  <label className="block text-[10px] font-bold text-stone-500 uppercase mb-0.5">
                                    IVA
                                  </label>
                                  <select
                                    value={row.vatRate}
                                    onChange={(e) => {
                                      const rate = Number(e.target.value) as VatRate;
                                      updateRow(row.rowId, (prev) => ({
                                        ...prev,
                                        vatRate: rate,
                                      }));
                                    }}
                                    className="w-full h-8 px-2 rounded-lg border border-stone-300 bg-white text-xs font-bold text-stone-900"
                                  >
                                    <option value={4}>4%</option>
                                    <option value={10}>10%</option>
                                    <option value={22}>22%</option>
                                  </select>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={handleAddEmptyRow}
                    className="w-full h-9 rounded-xl border border-dashed border-stone-300 hover:border-stone-400 hover:bg-stone-50 text-xs font-bold text-stone-600 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Aggiungi riga mancante</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-3.5 border-t border-stone-200 bg-stone-50 flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-xl border border-stone-300 bg-white hover:bg-stone-100 text-xs font-bold text-stone-700"
            >
              Annulla
            </button>

            <button
              type="button"
              disabled={isAnalyzing || selectedRows.length === 0 || selectedSum <= 0}
              onClick={handleConfirm}
              className="h-10 px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-stone-300 text-white text-xs sm:text-sm font-extrabold flex items-center gap-2 active:scale-[0.98] transition-all cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {selectedRows.length > 0
                  ? `Inserisci ${selectedRows.length} ${
                      selectedRows.length === 1 ? 'voce' : 'voci'
                    } (${formatCurrency(selectedSum)})`
                  : 'Inserisci nello Scontrino'}
              </span>
            </button>
          </div>
        </div>
      </div>

      <CameraModal
        isOpen={isCameraOpen}
        mode="photo"
        title="Fotografa scontrino della bilancia"
        onClose={() => setIsCameraOpen(false)}
        onCapturePhoto={(dataUrl) => {
          setIsCameraOpen(false);
          void analyzeImage(dataUrl);
        }}
      />
    </>
  );
}
