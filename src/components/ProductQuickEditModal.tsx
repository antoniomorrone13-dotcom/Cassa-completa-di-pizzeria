import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Edit3,
  ImagePlus,
  Package,
  Plus,
  Scale,
  Trash2,
  X,
} from 'lucide-react';
import { CATEGORIES } from '../data/initialProducts';
import { Category, Product, SaleUnit, VatMode, VatRate } from '../types/pos';
import { roundCurrency } from '../utils/posCalculations';

interface ProductQuickEditModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  product: Product | null;
  defaultCategory?: Category | null;
  availableCategories?: Category[];
  vatMode?: VatMode;
  onCreate?: (newProduct: Omit<Product, 'id'>) => void;
  onSave: (updated: Product) => void;
  onDelete?: (productId: string) => void;
  onClose: () => void;
}

const DEFAULT_VAT_BY_CATEGORY: Record<string, VatRate> = {
  'Pane e Lievitati': 4,
  Pizzeria: 10,
  Gastronomia: 10,
  Dolci: 10,
  Bevande: 22,
};

function resizeImageToDataUrl(file: File, maxSize = 360): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Errore lettura file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Immagine non valida'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas non disponibile'));
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const ProductQuickEditModal: React.FC<ProductQuickEditModalProps> = ({
  isOpen,
  mode,
  product,
  defaultCategory,
  availableCategories,
  vatMode = 'ventilata',
  onCreate,
  onSave,
  onDelete,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const categoryOptions = useMemo(() => {
    const merged = Array.from(
      new Set([
        ...(defaultCategory ? [defaultCategory] : []),
        ...(availableCategories || []),
        ...CATEGORIES,
      ])
    ).filter(Boolean);
    return merged.length > 0 ? merged : CATEGORIES;
  }, [availableCategories, defaultCategory]);

  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('10');
  const [unit, setUnit] = useState<SaleUnit>('pz');
  const [category, setCategory] = useState<Category>(
    defaultCategory || categoryOptions[0] || 'Pane e Lievitati'
  );
  const [customCategory, setCustomCategory] = useState('');
  const [useCustomCategory, setUseCustomCategory] = useState(false);
  const [vatRate, setVatRate] = useState<VatRate>(4);
  const [barcode, setBarcode] = useState('');
  const [image, setImage] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [processingImage, setProcessingImage] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const initializedSessionKeyRef = useRef<string | null>(null);
  const sessionKey = isOpen
    ? `${mode}:${product?.id ?? 'new'}:${defaultCategory ?? ''}`
    : null;

  useEffect(() => {
    if (!isOpen || !sessionKey) {
      initializedSessionKeyRef.current = null;
      return;
    }

    // Inizializza il form solo all'apertura o al cambio di articolo/modalita:
    // mai azzerare i campi digitati durante i refresh in background di Supabase.
    if (initializedSessionKeyRef.current === sessionKey) {
      return;
    }
    initializedSessionKeyRef.current = sessionKey;

    if (mode === 'edit' && product) {
      setName(product.name);
      setPrice(product.price.toFixed(2).replace('.', ','));
      setStock(String(product.stock ?? 0));
      setUnit(product.unit);
      setCategory(product.category);
      setCustomCategory('');
      setUseCustomCategory(false);
      setVatRate(product.vatRate);
      setBarcode(product.barcode ?? '');
      setImage(product.image);
      setError(null);
      setProcessingImage(false);
      setConfirmingDelete(false);
      return;
    }

    const initialCat = defaultCategory || categoryOptions[0] || 'Pane e Lievitati';
    setName('');
    setPrice('');
    setStock('10');
    setUnit('pz');
    setCategory(initialCat);
    setCustomCategory('');
    setUseCustomCategory(false);
    setVatRate(DEFAULT_VAT_BY_CATEGORY[initialCat] ?? 10);
    setBarcode('');
    setImage(undefined);
    setError(null);
    setProcessingImage(false);
    setConfirmingDelete(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, sessionKey]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;
  if (mode === 'edit' && !product) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcessingImage(true);
    setError(null);
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setImage(dataUrl);
    } catch {
      setError('Impossibile caricare la foto selezionata.');
    } finally {
      setProcessingImage(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const parsedPrice = parseFloat(price.replace(',', '.'));
    const parsedStock = parseFloat(stock.replace(',', '.'));
    const resolvedCategory = useCustomCategory
      ? customCategory.trim()
      : category.trim();

    if (!trimmedName) {
      setError('Inserisci il nome dell’articolo.');
      return;
    }
    if (!resolvedCategory) {
      setError('Seleziona o inserisci una cartella valida.');
      return;
    }
    if (Number.isNaN(parsedPrice) || parsedPrice <= 0) {
      setError('Inserisci un prezzo valido maggiore di zero.');
      return;
    }
    if (Number.isNaN(parsedStock) || parsedStock < 0) {
      setError('Inserisci una giacenza valida (maggiore o uguale a zero).');
      return;
    }

    const cleanPrice = roundCurrency(parsedPrice);
    const cleanStock = Math.round((parsedStock + Number.EPSILON) * 1000) / 1000;
    const cleanBarcode = barcode.trim() || undefined;

    if (mode === 'create') {
      onCreate?.({
        name: trimmedName,
        category: resolvedCategory,
        unit,
        price: cleanPrice,
        vatRate,
        active: true,
        barcode: cleanBarcode,
        image,
        stock: cleanStock,
      });
      onClose();
      return;
    }

    if (product) {
      onSave({
        ...product,
        name: trimmedName,
        category: resolvedCategory,
        unit,
        price: cleanPrice,
        vatRate,
        barcode: cleanBarcode,
        stock: cleanStock,
        image,
      });
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-edit-product-title"
    >
      <div className="w-full max-w-lg bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200 bg-stone-50 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-orange-100 text-orange-800 flex items-center justify-center shrink-0">
              {mode === 'create' ? (
                <Plus className="w-5 h-5" />
              ) : (
                <Edit3 className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="quick-edit-product-title"
                className="text-lg font-bold text-stone-900 truncate"
              >
                {mode === 'create' ? 'Nuovo Articolo in Cartella' : 'Modifica Articolo'}
              </h2>
              <p className="text-xs text-stone-500 truncate">
                {useCustomCategory
                  ? customCategory.trim() || 'Nuova cartella'
                  : category}{' '}
                · {unit === 'kg' ? 'Vendita al kg' : 'Vendita a pezzo (pz)'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi finestra articolo"
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-stone-500 hover:bg-stone-200/70 hover:text-stone-900 active:scale-95 transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto pos-scroll p-6 space-y-4">
          {error && (
            <div className="px-4 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          {/* Photo replacement */}
          <div>
            <span className="block text-xs font-semibold text-stone-600 mb-2">
              Foto Articolo (opzionale)
            </span>

            {image ? (
              <div className="relative rounded-2xl overflow-hidden border border-stone-200 bg-stone-100 h-32 mb-2">
                <img
                  src={image}
                  alt={name || product?.name || 'Articolo'}
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setImage(undefined)}
                  className="absolute top-2 right-2 h-8 px-2.5 rounded-xl bg-stone-900/80 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-1.5 backdrop-blur-xs transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Rimuovi foto</span>
                </button>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 h-20 mb-2 flex items-center justify-center gap-2 text-stone-400">
                <ImagePlus className="w-5 h-5" />
                <span className="text-xs font-medium">Nessuna foto impostata</span>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={processingImage}
                onClick={() => fileInputRef.current?.click()}
                className="h-10 px-3 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 text-xs font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
              >
                <ImagePlus className="w-4 h-4 text-orange-700" />
                <span>{processingImage ? 'Caricamento...' : 'Scegli Foto'}</span>
              </button>

              <button
                type="button"
                disabled={processingImage}
                onClick={() => cameraInputRef.current?.click()}
                className="h-10 px-3 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 text-xs font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
              >
                <Camera className="w-4 h-4 text-stone-700" />
                <span>Scatta Foto</span>
              </button>
            </div>
          </div>

          {/* Name input */}
          <div>
            <label
              htmlFor="quick-edit-name"
              className="block text-xs font-semibold text-stone-600 mb-1.5"
            >
              Nome Articolo
            </label>
            <input
              id="quick-edit-name"
              type="text"
              autoFocus={mode === 'create'}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Es. Pane Casereccio / Focaccia / Aranciata"
              className="w-full h-11 px-4 rounded-xl border border-stone-300 text-sm font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
            />
          </div>

          {/* Unit choice: pz vs kg */}
          <div>
            <span className="block text-xs font-semibold text-stone-600 mb-1.5">
              Tipo di Vendita (pz / kg)
            </span>
            <div className="grid grid-cols-2 gap-2 p-1 bg-stone-100 rounded-xl">
              <button
                type="button"
                onClick={() => setUnit('pz')}
                aria-pressed={unit === 'pz'}
                className={`h-11 rounded-lg text-xs font-extrabold flex items-center justify-center gap-2 transition-all ${
                  unit === 'pz'
                    ? 'bg-orange-700 text-white shadow-xs'
                    : 'text-stone-700 hover:bg-white/70'
                }`}
              >
                <Package className="w-4 h-4 shrink-0" />
                <span>A pezzo (pz)</span>
              </button>
              <button
                type="button"
                onClick={() => setUnit('kg')}
                aria-pressed={unit === 'kg'}
                className={`h-11 rounded-lg text-xs font-extrabold flex items-center justify-center gap-2 transition-all ${
                  unit === 'kg'
                    ? 'bg-orange-700 text-white shadow-xs'
                    : 'text-stone-700 hover:bg-white/70'
                }`}
              >
                <Scale className="w-4 h-4 shrink-0" />
                <span>Al peso (kg)</span>
              </button>
            </div>
          </div>

          {/* Price & Giacenza inputs */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="quick-edit-price"
                className="block text-xs font-semibold text-stone-600 mb-1.5"
              >
                Prezzo (€ / {unit})
              </label>
              <input
                id="quick-edit-price"
                type="text"
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0,00"
                className="w-full h-11 px-4 rounded-xl border border-stone-300 font-mono-num text-lg font-extrabold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </div>

            <div>
              <label
                htmlFor="quick-edit-stock"
                className="block text-xs font-semibold text-stone-600 mb-1.5"
              >
                Giacenza ({unit})
              </label>
              <input
                id="quick-edit-stock"
                type="text"
                inputMode="decimal"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="w-full h-11 px-4 rounded-xl border border-stone-300 font-mono-num text-lg font-extrabold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </div>
          </div>

          {/* Cartella / Categoria */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-semibold text-stone-600">
                Cartella Articolo
              </span>
              <button
                type="button"
                onClick={() => {
                  setUseCustomCategory((v) => !v);
                  setError(null);
                }}
                className="text-[11px] font-bold text-orange-700 hover:underline"
              >
                {useCustomCategory ? 'Scegli cartella esistente' : '+ Nuova cartella'}
              </button>
            </div>

            {useCustomCategory ? (
              <input
                type="text"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="Es. Rosticciana / Biscotteria / Bibite"
                className="w-full h-11 px-4 rounded-xl border border-stone-300 text-sm font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {categoryOptions.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setCategory(cat);
                      if (mode === 'create' && DEFAULT_VAT_BY_CATEGORY[cat]) {
                        setVatRate(DEFAULT_VAT_BY_CATEGORY[cat]);
                      }
                    }}
                    className={`h-9 px-2.5 rounded-xl border text-xs font-bold text-left truncate transition-all ${
                      category === cat
                        ? 'bg-stone-900 border-stone-900 text-white'
                        : 'bg-stone-50 border-stone-200 text-stone-800 hover:bg-stone-100'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Optional Barcode & VAT */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="quick-edit-barcode"
                className="block text-xs font-semibold text-stone-600 mb-1.5"
              >
                Codice a Barre (opzionale)
              </label>
              <input
                id="quick-edit-barcode"
                type="text"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="EAN / codice interno"
                className="w-full h-10 px-3 rounded-xl border border-stone-300 font-mono-num text-xs font-semibold text-stone-900 focus:outline-none focus:ring-2 focus:ring-orange-600"
              />
            </div>

            {vatMode === 'analitica' && (
              <div>
                <span className="block text-xs font-semibold text-stone-600 mb-1.5">
                  Aliquota IVA
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {([4, 10, 22] as VatRate[]).map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setVatRate(rate)}
                      className={`h-10 rounded-xl border text-xs font-bold font-mono-num transition-all ${
                        vatRate === rate
                          ? 'bg-orange-700 border-orange-700 text-white'
                          : 'bg-stone-50 border-stone-200 text-stone-800 hover:bg-stone-100'
                      }`}
                    >
                      {rate}%
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Delete inside edit modal */}
          {mode === 'edit' && product && onDelete && (
            <div className="pt-2 border-t border-stone-200">
              {confirmingDelete ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-red-900">
                    Eliminare “{product.name}” dalla cartella?
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onDelete(product.id);
                        onClose();
                      }}
                      className="h-9 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold"
                    >
                      Elimina
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(false)}
                      className="h-9 px-3 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-stone-700"
                    >
                      Annulla
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  className="w-full h-10 rounded-xl border border-red-200 bg-red-50/70 hover:bg-red-100 text-red-700 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Elimina articolo dalla cassa</span>
                </button>
              )}
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-12 px-5 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 font-semibold active:scale-[0.98] transition-all"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={processingImage}
              className="flex-1 h-12 rounded-xl bg-orange-700 hover:bg-orange-800 disabled:bg-stone-300 text-white font-bold active:scale-[0.98] transition-all"
            >
              {mode === 'create' ? 'Aggiungi Articolo' : 'Salva Modifiche'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
