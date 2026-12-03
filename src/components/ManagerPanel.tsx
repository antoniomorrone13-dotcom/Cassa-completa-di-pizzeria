import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Eye,
  EyeOff,
  ImagePlus,
  Lock,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Unlock,
  Upload,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import type {
  AllergenCode,
  ExtraTopping,
  MenuCategory,
  MenuItem,
  OrderReceipt,
  OrderStatus,
} from '../types/pizzeria';
import {
  ALLERGEN_INFO,
  CATEGORIES,
  HERO_IMAGE_URL,
  MANAGER_PIN,
  formatEuro,
  formatMenuItemPrice,
} from '../data/menuData';
import { compressImageFile } from '../utils/imageUpload';
import { OrderRegistry } from './OrderRegistry';
import { CameraModal } from './CameraModal';

interface ManagerPanelProps {
  isUnlocked: boolean;
  activeTab: 'registro' | 'listino';
  onChangeTab: (tab: 'registro' | 'listino') => void;
  onUnlock: () => void;
  onLock: () => void;
  menuItems: MenuItem[];
  extraToppings: ExtraTopping[];
  panzerottoExtras: ExtraTopping[];
  heroImage: string;
  onChangeHeroImage: (imageUrl: string) => void;
  onResetHeroImage: () => void;
  onSaveItem: (item: MenuItem) => void;
  onToggleHidden: (id: string) => void;
  onDeleteItem: (id: string) => void;
  onResetMenu: () => void;
  onUpdateExtraPrice: (
    group: 'pizza' | 'panzerotto',
    extraId: string,
    price: number
  ) => void;
  onResetExtras: () => void;
  orders: OrderReceipt[];
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => void;
  onDeleteOrder: (orderId: string) => void;
  onClearOrders: () => void;
  onPrintOrder: (order: OrderReceipt) => void;
  onSendOrderToCassa?: (order: OrderReceipt) => void;
  onAddOrder?: () => void;
  onEditOrder?: (order: OrderReceipt) => void;
  onCloseManager: () => void;
}

const EMPTY_FORM = {
  id: '',
  name: '',
  category: 'Pizze Speciali' as MenuCategory,
  description: '',
  baseIngredientsText: 'Pomodoro, Mozzarella',
  price: '12.00',
  priceUnit: 'pz' as 'pz' | 'kg',
  allergens: ['G', 'L'] as AllergenCode[],
  customizable: true,
  image: '',
};

export function ManagerPanel({
  isUnlocked,
  activeTab,
  onChangeTab,
  onUnlock,
  onLock,
  menuItems,
  extraToppings,
  panzerottoExtras,
  heroImage,
  onChangeHeroImage,
  onResetHeroImage,
  onSaveItem,
  onToggleHidden,
  onDeleteItem,
  onResetMenu,
  onUpdateExtraPrice,
  onResetExtras,
  orders,
  onUpdateOrderStatus,
  onDeleteOrder,
  onClearOrders,
  onPrintOrder,
  onSendOrderToCassa,
  onAddOrder,
  onEditOrder,
  onCloseManager,
}: ManagerPanelProps) {
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [formState, setFormState] = useState(EMPTY_FORM);
  const [isEditing, setIsEditing] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [imageError, setImageError] = useState('');
  const [heroUrlDraft, setHeroUrlDraft] = useState(heroImage);
  const [showExtrasEditor, setShowExtrasEditor] = useState(true);
  const [extraPriceDrafts, setExtraPriceDrafts] = useState<Record<string, string>>({});
  const [cameraTarget, setCameraTarget] = useState<'hero' | 'item' | null>(null);

  const itemFileInputRef = useRef<HTMLInputElement>(null);
  const heroFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setHeroUrlDraft(heroImage);
  }, [heroImage]);

  useEffect(() => {
    const nextDrafts: Record<string, string> = {};
    for (const ex of extraToppings) {
      nextDrafts[`pizza:${ex.id}`] = ex.price.toFixed(2);
    }
    for (const ex of panzerottoExtras) {
      nextDrafts[`panzerotto:${ex.id}`] = ex.price.toFixed(2);
    }
    setExtraPriceDrafts(nextDrafts);
  }, [extraToppings, panzerottoExtras]);

  const commitExtraPriceDraft = (
    group: 'pizza' | 'panzerotto',
    extra: ExtraTopping,
    rawOverride?: string
  ) => {
    const key = `${group}:${extra.id}`;
    const raw = (rawOverride ?? extraPriceDrafts[key] ?? '').trim().replace(',', '.');
    const parsed = parseFloat(raw);
    if (Number.isNaN(parsed) || parsed < 0) {
      setExtraPriceDrafts((prev) => ({ ...prev, [key]: extra.price.toFixed(2) }));
      return;
    }
    const rounded = Math.round(parsed * 100) / 100;
    setExtraPriceDrafts((prev) => ({ ...prev, [key]: rounded.toFixed(2) }));
    if (rounded !== extra.price) {
      onUpdateExtraPrice(group, extra.id, rounded);
    }
  };

  const stepExtraPrice = (
    group: 'pizza' | 'panzerotto',
    extra: ExtraTopping,
    delta: number
  ) => {
    const key = `${group}:${extra.id}`;
    const raw = (extraPriceDrafts[key] ?? extra.price.toFixed(2)).replace(',', '.');
    const current = parseFloat(raw);
    const base = Number.isFinite(current) && current >= 0 ? current : extra.price;
    const next = Math.max(0, Math.round((base + delta) * 100) / 100);
    setExtraPriceDrafts((prev) => ({ ...prev, [key]: next.toFixed(2) }));
    if (next !== extra.price) {
      onUpdateExtraPrice(group, extra.id, next);
    }
  };

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim() === MANAGER_PIN) {
      setPinError('');
      setPinInput('');
      onUnlock();
    } else {
      setPinError('PIN non corretto. Riprova (PIN predefinito: 1234).');
    }
  };

  const handleEditClick = (item: MenuItem) => {
    setFormState({
      id: item.id,
      name: item.name,
      category: item.category,
      description: item.description,
      baseIngredientsText: (item.baseIngredients ?? []).join(', '),
      price: item.price.toFixed(2),
      priceUnit: item.priceUnit ?? 'pz',
      allergens: item.allergens,
      customizable: item.customizable,
      image: item.image ?? '',
    });
    setImageError('');
    setIsEditing(true);
    setShowForm(true);
  };

  const handleNewClick = () => {
    setFormState(EMPTY_FORM);
    setImageError('');
    setIsEditing(false);
    setShowForm(true);
  };

  const toggleAllergen = (code: AllergenCode) => {
    setFormState((prev) => ({
      ...prev,
      allergens: prev.allergens.includes(code)
        ? prev.allergens.filter((a) => a !== code)
        : [...prev.allergens, code],
    }));
  };

  const handleItemImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setImageError('');
      const compressed = await compressImageFile(file, 900, 0.82);
      setFormState((prev) => ({ ...prev, image: compressed }));
    } catch (err: unknown) {
      setImageError(err instanceof Error ? err.message : 'Errore caricamento immagine.');
    }
  };

  const handleHeroImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setImageError('');
      const compressed = await compressImageFile(file, 1400, 0.84);
      setHeroUrlDraft(compressed);
      onChangeHeroImage(compressed);
    } catch (err: unknown) {
      setImageError(err instanceof Error ? err.message : 'Errore caricamento immagine copertina.');
    }
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedPrice = parseFloat(formState.price.replace(',', '.'));
    if (!formState.name.trim() || Number.isNaN(parsedPrice) || parsedPrice < 0) return;

    const existing = menuItems.find((m) => m.id === formState.id);
    const cleanedImage = formState.image.trim();
    const parsedBaseIngredients = formState.baseIngredientsText
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    const newItem: MenuItem = {
      id: isEditing && formState.id ? formState.id : `custom-${Date.now()}`,
      name: formState.name.trim(),
      category: formState.category,
      description: formState.description.trim() || 'Preparazione artigianale del giorno.',
      baseIngredients: parsedBaseIngredients,
      price: Math.round(parsedPrice * 100) / 100,
      priceUnit: formState.priceUnit,
      variants: existing?.variants,
      allergens: formState.allergens,
      customizable: formState.customizable,
      showDough:
        existing?.showDough ??
        (formState.category !== 'Fritti' &&
          formState.category !== 'Antipasti/Fritti' &&
          formState.category !== 'Teglie Focaccia' &&
          formState.category !== 'Focaccia Ripiena'),
      extraGroup:
        existing?.extraGroup ??
        (formState.category === 'Fritti' || formState.category === 'Antipasti/Fritti'
          ? 'none'
          : 'pizza'),
      requiresNextDayBooking:
        existing?.requiresNextDayBooking ??
        (formState.category === 'Teglie Focaccia' || formState.category === 'Focaccia Ripiena'),
      eveningWindowOnly: existing?.eveningWindowOnly,
      hidden: existing?.hidden ?? false,
      image: cleanedImage || undefined,
      motif: existing?.motif,
      highlight: existing?.highlight,
    };

    onSaveItem(newItem);
    setShowForm(false);
    setIsEditing(false);
    setFormState(EMPTY_FORM);
    setImageError('');
  };

  if (!isUnlocked) {
    return (
      <section className="max-w-md mx-auto my-8 bg-white border border-zinc-200 rounded-xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-zinc-100 flex items-center justify-center text-zinc-900">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-zinc-900">
                Accesso Modalità Gestore
              </h2>
              <p className="text-xs text-zinc-500">
                Inserisci il PIN cassa per modificare prezzi, piatti e immagini
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseManager}
            aria-label="Torna al menu clienti"
            className="p-2 rounded-lg text-zinc-500 hover:bg-zinc-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handlePinSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="manager-pin" className="block text-xs font-semibold text-zinc-700">
              Codice PIN (predefinito: 1234)
            </label>
            <input
              id="manager-pin"
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value);
                setPinError('');
              }}
              placeholder="••••"
              autoFocus
              className="w-full rounded-lg border border-zinc-300 bg-white px-4 py-3 text-center font-mono text-xl tracking-[0.4em] text-zinc-900 focus:border-red-700 focus:outline-none focus:ring-1 focus:ring-red-700"
            />
          </div>

          {pinError && (
            <p className="text-xs text-red-700 font-medium" role="alert">
              {pinError}
            </p>
          )}

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onCloseManager}
              className="flex-1 py-2.5 px-4 rounded-lg border border-zinc-300 text-sm font-medium text-zinc-700 hover:bg-zinc-50 transition-colors"
            >
              Annulla
            </button>
            <button
              type="submit"
              className="flex-1 py-2.5 px-4 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-sm font-semibold transition-colors"
            >
              Sblocca
            </button>
          </div>
        </form>
      </section>
    );
  }

  return (
    <section className="bg-white border border-zinc-200 rounded-xl overflow-hidden my-6">
      {/* Manager Header */}
      <div className="px-5 py-4 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-4 bg-zinc-50">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-zinc-900 text-white flex items-center justify-center shrink-0">
            <Unlock className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold text-zinc-900">
              {activeTab === 'registro'
                ? 'Registro Comande'
                : 'Gestione Listino, Prezzi e Immagini'}
            </h2>
            <p className="text-xs text-zinc-500">
              Listino, prezzi, foto e comande si sincronizzano in tempo reale su tutte le app tramite Supabase (eliminazione ordini dopo 48 ore dal ritiro)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {activeTab === 'listino' && (
            <>
              <button
                type="button"
                onClick={handleNewClick}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Nuovo piatto</span>
              </button>

              {confirmReset ? (
                <div className="inline-flex items-center gap-1.5 bg-white border border-zinc-300 rounded-lg px-2.5 py-1.5">
                  <span className="text-xs text-zinc-700">Ripristinare?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onResetMenu();
                      onResetHeroImage();
                      setHeroUrlDraft(HERO_IMAGE_URL);
                      setConfirmReset(false);
                    }}
                    className="text-xs font-semibold text-red-700 hover:underline px-1"
                  >
                    Sì
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="text-xs text-zinc-500 hover:text-zinc-800 px-1"
                  >
                    No
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-700 text-xs font-medium transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Ripristina</span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={() => {
              onLock();
              onCloseManager();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-700 text-xs font-medium transition-colors whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Esci e blocca</span>
          </button>
        </div>
      </div>

      {/* Manager Sub-Navigation Tabs */}
      <div className="px-5 py-2.5 border-b border-zinc-200 bg-white flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onChangeTab('registro')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
            activeTab === 'registro'
              ? 'bg-zinc-900 border-zinc-900 text-white'
              : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-50'
          }`}
        >
          <ClipboardList className="w-4 h-4 shrink-0" />
          <span>Registro Comande</span>
          <span
            className={`font-mono text-[11px] px-1.5 py-0.5 rounded ${
              activeTab === 'registro' ? 'bg-white/20 text-white' : 'bg-zinc-100 text-zinc-700'
            }`}
          >
            {orders.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab('listino')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
            activeTab === 'listino'
              ? 'bg-zinc-900 border-zinc-900 text-white'
              : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-50'
          }`}
        >
          <UtensilsCrossed className="w-4 h-4 shrink-0" />
          <span>Listino, Prezzi e Immagini</span>
          <span
            className={`font-mono text-[11px] px-1.5 py-0.5 rounded ${
              activeTab === 'listino' ? 'bg-white/20 text-white' : 'bg-zinc-100 text-zinc-700'
            }`}
          >
            {menuItems.length}
          </span>
        </button>
      </div>

      {activeTab === 'registro' ? (
        <OrderRegistry
          orders={orders}
          onUpdateStatus={onUpdateOrderStatus}
          onDeleteOrder={onDeleteOrder}
          onClearOrders={onClearOrders}
          onPrintOrder={onPrintOrder}
          onSendOrderToCassa={onSendOrderToCassa}
          onAddOrder={onAddOrder}
          onEditOrder={onEditOrder}
        />
      ) : (
        <>

      {/* Hero Cover Image Manager */}
      <div className="px-5 py-4 border-b border-zinc-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-20 h-14 rounded-lg overflow-hidden border border-zinc-200 bg-zinc-100 shrink-0">
            <img
              src={heroImage}
              alt="Anteprima immagine principale"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-zinc-900">Foto principale copertina</p>
            <p className="text-xs text-zinc-500 truncate">
              Carica una foto dal dispositivo oppure incolla un indirizzo URL
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={heroFileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleHeroImageUpload(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => heroFileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-800 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Carica foto copertina</span>
          </button>
          <button
            type="button"
            onClick={() => setCameraTarget('hero')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-800 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5 text-red-700" />
            <span>Scatta foto</span>
          </button>
          <input
            type="url"
            value={heroUrlDraft.startsWith('data:') ? '' : heroUrlDraft}
            onChange={(e) => setHeroUrlDraft(e.target.value)}
            placeholder="Oppure URL immagine..."
            aria-label="URL foto copertina"
            className="w-44 sm:w-56 rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-red-700 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              if (heroUrlDraft.trim()) onChangeHeroImage(heroUrlDraft.trim());
            }}
            className="px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            Applica
          </button>
          {heroImage !== HERO_IMAGE_URL && (
            <button
              type="button"
              onClick={() => {
                onResetHeroImage();
                setHeroUrlDraft(HERO_IMAGE_URL);
              }}
              className="px-2.5 py-2 text-xs text-zinc-500 hover:text-red-700 transition-colors"
            >
              Ripristina
            </button>
          )}
        </div>
      </div>

      {/* Extra Ingredients Pricing Manager */}
      <div className="border-b border-zinc-200 bg-zinc-50/50">
        <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-zinc-900">
              Prezzi Ingredienti Extra ({extraToppings.length + panzerottoExtras.length})
            </p>
            <p className="text-xs text-zinc-500">
              Varia i prezzi delle aggiunte per pizze, focacce, calzoni e panzerotti · Per le teglie 40x60 gli extra costano il doppio in automatico (sincronizzati in tempo reale)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onResetExtras}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-700 text-xs font-medium transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Ripristina prezzi extra</span>
            </button>
            <button
              type="button"
              onClick={() => setShowExtrasEditor((v) => !v)}
              aria-expanded={showExtrasEditor}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-100 text-zinc-800 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <span>{showExtrasEditor ? 'Comprimi' : 'Modifica prezzi'}</span>
              {showExtrasEditor ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {showExtrasEditor && (
          <div className="px-5 pb-5 space-y-5">
            <div className="space-y-2.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-600">
                Pizze, Teglie, Focacce e Calzoni
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                {extraToppings.map((extra) => {
                  const key = `pizza:${extra.id}`;
                  const draftVal = extraPriceDrafts[key] ?? extra.price.toFixed(2);
                  return (
                    <div
                      key={extra.id}
                      className="rounded-lg border border-zinc-200 bg-white px-3 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold uppercase text-zinc-900 truncate" title={extra.name}>
                          {extra.name}
                        </p>
                        <p className="text-[11px] font-mono text-zinc-500 tabular-nums">
                          Attuale: {formatEuro(extra.price)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => stepExtraPrice('pizza', extra, -0.5)}
                          aria-label={`Riduci prezzo ${extra.name} di 0,50 €`}
                          className="w-7 h-7 rounded border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 flex items-center justify-center text-zinc-700 transition-colors"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <div className="relative w-16">
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Prezzo extra ${extra.name} in euro`}
                            value={draftVal}
                            onChange={(e) =>
                              setExtraPriceDrafts((prev) => ({
                                ...prev,
                                [key]: e.target.value,
                              }))
                            }
                            onBlur={() => commitExtraPriceDraft('pizza', extra)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitExtraPriceDraft('pizza', extra);
                                (e.currentTarget as HTMLInputElement).blur();
                              }
                            }}
                            className="w-full rounded border border-zinc-300 bg-white pl-1.5 pr-4 py-1 text-right font-mono text-xs font-semibold tabular-nums text-zinc-900 focus:border-red-700 focus:outline-none"
                          />
                          <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[11px] font-mono text-zinc-500 pointer-events-none">
                            €
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => stepExtraPrice('pizza', extra, 0.5)}
                          aria-label={`Aumenta prezzo ${extra.name} di 0,50 €`}
                          className="w-7 h-7 rounded border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 flex items-center justify-center text-zinc-700 transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-zinc-200/80">
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-600">
                Aggiunte Panzerotti
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {panzerottoExtras.map((extra) => {
                  const key = `panzerotto:${extra.id}`;
                  const draftVal = extraPriceDrafts[key] ?? extra.price.toFixed(2);
                  return (
                    <div
                      key={extra.id}
                      className="rounded-lg border border-zinc-200 bg-white px-3 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold uppercase text-zinc-900 truncate" title={extra.name}>
                          {extra.name}
                        </p>
                        <p className="text-[11px] font-mono text-zinc-500 tabular-nums">
                          Attuale: {formatEuro(extra.price)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => stepExtraPrice('panzerotto', extra, -0.5)}
                          aria-label={`Riduci prezzo ${extra.name} panzerotti di 0,50 €`}
                          className="w-7 h-7 rounded border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 flex items-center justify-center text-zinc-700 transition-colors"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <div className="relative w-16">
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Prezzo aggiunta panzerotto ${extra.name} in euro`}
                            value={draftVal}
                            onChange={(e) =>
                              setExtraPriceDrafts((prev) => ({
                                ...prev,
                                [key]: e.target.value,
                              }))
                            }
                            onBlur={() => commitExtraPriceDraft('panzerotto', extra)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitExtraPriceDraft('panzerotto', extra);
                                (e.currentTarget as HTMLInputElement).blur();
                              }
                            }}
                            className="w-full rounded border border-zinc-300 bg-white pl-1.5 pr-4 py-1 text-right font-mono text-xs font-semibold tabular-nums text-zinc-900 focus:border-red-700 focus:outline-none"
                          />
                          <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[11px] font-mono text-zinc-500 pointer-events-none">
                            €
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => stepExtraPrice('panzerotto', extra, 0.5)}
                          aria-label={`Aumenta prezzo ${extra.name} panzerotti di 0,50 €`}
                          className="w-7 h-7 rounded border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 flex items-center justify-center text-zinc-700 transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Form */}
      {showForm && (
        <form onSubmit={handleSaveForm} className="p-5 border-b border-zinc-200 bg-zinc-50/70 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-zinc-900">
              {isEditing ? 'Modifica voce di menu' : 'Aggiungi nuova voce al menu'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs text-zinc-500 hover:text-zinc-900"
            >
              Chiudi modulo
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-5 space-y-1">
              <label className="block text-xs font-medium text-zinc-700">Nome piatto</label>
              <input
                type="text"
                required
                value={formState.name}
                onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
                placeholder="Es. Tartufata al Fior di Latte"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-red-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-4 space-y-1">
              <label className="block text-xs font-medium text-zinc-700">Categoria</label>
              <select
                value={formState.category}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, category: e.target.value as MenuCategory }))
                }
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-red-700 focus:outline-none"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3 space-y-1">
              <label className="block text-xs font-medium text-zinc-700">
                {formState.priceUnit === 'kg' ? 'Prezzo al kg (€)' : 'Prezzo (€)'}
              </label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  step="0.50"
                  min="0"
                  required
                  value={formState.price}
                  onChange={(e) => setFormState((s) => ({ ...s, price: e.target.value }))}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-mono tabular-nums text-zinc-900 focus:border-red-700 focus:outline-none"
                />
                <select
                  aria-label="Unità prezzo"
                  value={formState.priceUnit}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, priceUnit: e.target.value as 'pz' | 'kg' }))
                  }
                  className="rounded-lg border border-zinc-300 bg-white px-2 py-2 text-xs font-medium text-zinc-800 focus:border-red-700 focus:outline-none"
                >
                  <option value="pz">/ pz</option>
                  <option value="kg">/ kg</option>
                </select>
              </div>
            </div>

            <div className="sm:col-span-6 space-y-1">
              <label className="block text-xs font-medium text-zinc-700">
                Descrizione ingredienti
              </label>
              <input
                type="text"
                value={formState.description}
                onChange={(e) => setFormState((s) => ({ ...s, description: e.target.value }))}
                placeholder="Ingredienti e preparazione..."
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-red-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-6 space-y-1">
              <label className="block text-xs font-medium text-zinc-700">
                Ingredienti di base rimovibili (separati da virgola)
              </label>
              <input
                type="text"
                value={formState.baseIngredientsText}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, baseIngredientsText: e.target.value }))
                }
                placeholder="Pomodoro, Mozzarella, Origano..."
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-red-700 focus:outline-none"
              />
            </div>

            {/* Dish Image Picker & Preview */}
            <div className="sm:col-span-12 space-y-2 pt-1">
              <span className="block text-xs font-medium text-zinc-700">Immagine piatto</span>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-lg border border-zinc-200 bg-white">
                <div className="w-24 h-18 rounded-md overflow-hidden border border-zinc-200 bg-zinc-100 flex items-center justify-center shrink-0">
                  {formState.image ? (
                    <img
                      src={formState.image}
                      alt="Anteprima piatto"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ImagePlus className="w-5 h-5 text-zinc-400" />
                  )}
                </div>

                <div className="flex-1 space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={itemFileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleItemImageUpload(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => itemFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 bg-zinc-50 hover:bg-zinc-100 text-xs font-semibold text-zinc-800 transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Carica foto da dispositivo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCameraTarget('item')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-800 transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5 text-red-700" />
                      <span>Scatta foto</span>
                    </button>
                    {formState.image && (
                      <button
                        type="button"
                        onClick={() => setFormState((s) => ({ ...s, image: '' }))}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-700 hover:bg-red-50 transition-colors"
                      >
                        Rimuovi foto
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    value={formState.image.startsWith('data:') ? '' : formState.image}
                    onChange={(e) => setFormState((s) => ({ ...s, image: e.target.value }))}
                    placeholder={
                      formState.image.startsWith('data:')
                        ? 'Foto caricata dal dispositivo (oppure incolla un URL per sostituirla)'
                        : 'Oppure incolla link immagine (https://... o /src/assets/...)'
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-red-700 focus:outline-none"
                  />
                  {imageError && (
                    <p className="text-xs text-red-700" role="alert">
                      {imageError}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="sm:col-span-8 space-y-1.5">
              <span className="block text-xs font-medium text-zinc-700">Allergeni</span>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(ALLERGEN_INFO) as AllergenCode[]).map((code) => {
                  const active = formState.allergens.includes(code);
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => toggleAllergen(code)}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                        active
                          ? 'bg-zinc-900 border-zinc-900 text-white'
                          : 'bg-white border-zinc-300 text-zinc-700 hover:bg-zinc-100'
                      }`}
                    >
                      {code} · {ALLERGEN_INFO[code].label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sm:col-span-4 flex items-end">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-700 cursor-pointer py-2">
                <input
                  type="checkbox"
                  checked={formState.customizable}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, customizable: e.target.checked }))
                  }
                  className="w-4 h-4 accent-red-700 rounded"
                />
                <span>Consenti scelta impasto ed extra</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-lg border border-zinc-300 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Annulla
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold"
            >
              {isEditing ? 'Salva modifiche' : 'Aggiungi al menu'}
            </button>
          </div>
        </form>
      )}

      {/* Inventory Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-200 text-xs text-zinc-500 bg-white">
              <th className="py-3 px-4 font-medium">Piatto e Foto</th>
              <th className="py-3 px-4 font-medium">Categoria</th>
              <th className="py-3 px-4 font-medium text-right">Prezzo</th>
              <th className="py-3 px-4 font-medium">Stato</th>
              <th className="py-3 px-4 font-medium text-right">Azioni</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 text-sm">
            {menuItems.map((item) => (
              <tr
                key={item.id}
                className={item.hidden ? 'bg-zinc-50 text-zinc-400' : 'bg-white text-zinc-900'}
              >
                <td className="py-3 px-4">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleEditClick(item)}
                      title="Cambia foto o modifica piatto"
                      className="w-12 h-9 rounded-md overflow-hidden border border-zinc-200 bg-zinc-100 flex items-center justify-center shrink-0 hover:border-red-700 transition-colors"
                    >
                      {item.image ? (
                        <img
                          src={item.image}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImagePlus className="w-4 h-4 text-zinc-400" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{item.name}</p>
                      <p className="text-xs text-zinc-500 line-clamp-1 max-w-md">{item.description}</p>
                    </div>
                  </div>
                </td>
                <td className="py-3 px-4 text-xs text-zinc-600 whitespace-nowrap">
                  {item.category}
                </td>
                <td className="py-3 px-4 font-mono text-sm font-medium text-right tabular-nums whitespace-nowrap">
                  {formatMenuItemPrice(item)}
                </td>
                <td className="py-3 px-4 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => onToggleHidden(item.id)}
                    className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-md border transition-colors ${
                      item.hidden
                        ? 'border-zinc-300 bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    }`}
                  >
                    {item.hidden ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Nascosto</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Visibile</span>
                      </>
                    )}
                  </button>
                </td>
                <td className="py-3 px-4 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleEditClick(item)}
                      aria-label={`Modifica ${item.name}`}
                      className="p-2 rounded-lg text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 transition-colors"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteItem(item.id)}
                      aria-label={`Elimina ${item.name}`}
                      className="p-2 rounded-lg text-zinc-500 hover:text-red-700 hover:bg-red-50 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
        </>
      )}

      <CameraModal
        isOpen={cameraTarget !== null}
        mode="photo"
        title={
          cameraTarget === 'hero'
            ? 'Scatta foto copertina'
            : 'Scatta foto articolo'
        }
        onClose={() => setCameraTarget(null)}
        onCapturePhoto={(dataUrl) => {
          if (cameraTarget === 'hero') {
            setHeroUrlDraft(dataUrl);
            onChangeHeroImage(dataUrl);
          } else if (cameraTarget === 'item') {
            setFormState((prev) => ({ ...prev, image: dataUrl }));
          }
        }}
      />
    </section>
  );
}
