import { useState } from 'react';
import type { ArtworkMotif, MenuCategory } from '../types/pizzeria';

interface MenuArtworkProps {
  src?: string;
  alt: string;
  category: MenuCategory;
  motif?: ArtworkMotif;
  itemName: string;
}

function resolveMotif(category: MenuCategory, motif?: ArtworkMotif): ArtworkMotif {
  if (motif) return motif;
  switch (category) {
    case 'Fritti':
    case 'Antipasti/Fritti':
      return 'antipasto';
    case 'Teglie Focaccia':
    case 'Focaccia Ripiena':
      return 'teglia';
    case 'Pizze Classiche':
      return 'classica';
    case 'Pizze Speciali':
      return 'speciale';
    case 'Calzoni':
      return 'calzone';
    case 'Bevande':
      return 'bevanda';
    case 'Dolci':
      return 'dolce';
  }
}

export function MenuArtwork({ src, alt, category, motif, itemName }: MenuArtworkProps) {
  const [imgError, setImgError] = useState(false);
  const activeMotif = resolveMotif(category, motif);

  if (src && !imgError) {
    return (
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-zinc-100">
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgError(true)}
          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
        />
      </div>
    );
  }

  return (
    <div
      className="relative aspect-[4/3] w-full overflow-hidden bg-zinc-100 border-b border-zinc-200/80 flex flex-col items-center justify-center p-6 select-none"
      aria-label={itemName}
    >
      <div
        className="absolute inset-0 opacity-50"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20% 20%, rgba(185, 28, 28, 0.06), transparent 55%), radial-gradient(circle at 80% 80%, rgba(24, 24, 27, 0.05), transparent 55%)',
        }}
      />

      <div className="relative z-10 flex flex-col items-center gap-3 text-zinc-700">
        {activeMotif === 'teglia' ? (
          <svg viewBox="0 0 120 120" className="w-20 h-20 text-zinc-800" fill="none" aria-hidden="true">
            <rect
              x="16"
              y="30"
              width="88"
              height="60"
              rx="6"
              stroke="currentColor"
              strokeWidth="2.4"
              fill="white"
              fillOpacity="0.7"
            />
            <rect
              x="22"
              y="36"
              width="76"
              height="48"
              rx="3"
              stroke="#B91C1C"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
            <path d="M60 36V84M22 60H98" stroke="currentColor" strokeWidth="1" strokeOpacity="0.28" />
            <circle cx="40" cy="48" r="4" fill="#B91C1C" fillOpacity="0.8" />
            <circle cx="80" cy="72" r="4" fill="#B91C1C" fillOpacity="0.8" />
            <circle cx="78" cy="49" r="3.5" fill="currentColor" fillOpacity="0.2" />
            <circle cx="42" cy="72" r="3.5" fill="currentColor" fillOpacity="0.2" />
          </svg>
        ) : activeMotif === 'classica' || activeMotif === 'speciale' ? (
          <svg viewBox="0 0 120 120" className="w-20 h-20 text-zinc-800" fill="none" aria-hidden="true">
            <circle cx="60" cy="60" r="46" stroke="currentColor" strokeWidth="2.5" />
            <circle cx="60" cy="60" r="37" stroke="#B91C1C" strokeWidth="1.5" strokeDasharray="4 3" />
            <path d="M60 14V106M14 60H106M27.5 27.5L92.5 92.5M92.5 27.5L27.5 92.5" stroke="currentColor" strokeWidth="1" strokeOpacity="0.25" />
            <circle cx="46" cy="44" r="5" fill="#B91C1C" fillOpacity="0.85" />
            <circle cx="74" cy="48" r="4.5" fill="currentColor" fillOpacity="0.18" />
            <circle cx="52" cy="74" r="5" fill="currentColor" fillOpacity="0.18" />
            <circle cx="72" cy="71" r="4.5" fill="#B91C1C" fillOpacity="0.85" />
          </svg>
        ) : activeMotif === 'calzone' ? (
          <svg viewBox="0 0 120 120" className="w-20 h-20 text-zinc-800" fill="none" aria-hidden="true">
            <path
              d="M22 76C22 46 44 26 76 26C90 26 100 34 100 44C100 72 74 94 42 94C30 94 22 86 22 76Z"
              stroke="currentColor"
              strokeWidth="2.5"
              fill="white"
              fillOpacity="0.65"
            />
            <path
              d="M31 78C36 68 48 56 62 46C74 37 86 34 94 37"
              stroke="#B91C1C"
              strokeWidth="1.75"
              strokeDasharray="5 4"
            />
            <path d="M44 74L50 68M58 64L64 58M72 54L78 48" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        ) : activeMotif === 'antipasto' ? (
          <svg viewBox="0 0 120 120" className="w-20 h-20 text-zinc-800" fill="none" aria-hidden="true">
            <ellipse cx="60" cy="80" rx="42" ry="14" stroke="currentColor" strokeWidth="2" />
            <circle cx="46" cy="64" r="14" stroke="currentColor" strokeWidth="2.2" fill="white" fillOpacity="0.7" />
            <circle cx="74" cy="66" r="13" stroke="#B91C1C" strokeWidth="2" fill="white" fillOpacity="0.7" />
            <path d="M56 38C56 32 62 30 62 24M68 40C68 34 74 32 74 26" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.45" />
          </svg>
        ) : activeMotif === 'bevanda' ? (
          <svg viewBox="0 0 120 120" className="w-20 h-20 text-zinc-800" fill="none" aria-hidden="true">
            <path
              d="M48 22H72L76 46V94C76 97.3 73.3 100 70 100H50C46.7 100 44 97.3 44 94V46L48 22Z"
              stroke="currentColor"
              strokeWidth="2.2"
              fill="white"
              fillOpacity="0.7"
            />
            <path d="M44 56H76" stroke="#B91C1C" strokeWidth="1.8" />
            <rect x="50" y="64" width="20" height="16" rx="2" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.5" />
            <circle cx="56" cy="42" r="2" fill="#B91C1C" />
            <circle cx="65" cy="48" r="1.5" fill="#B91C1C" />
          </svg>
        ) : (
          <svg viewBox="0 0 120 120" className="w-20 h-20 text-zinc-800" fill="none" aria-hidden="true">
            <ellipse cx="60" cy="84" rx="40" ry="12" stroke="currentColor" strokeWidth="2" />
            <path
              d="M34 74C34 56 46 42 60 42C74 42 86 56 86 74H34Z"
              stroke="currentColor"
              strokeWidth="2.2"
              fill="white"
              fillOpacity="0.75"
            />
            <path d="M42 62C50 56 70 56 78 62" stroke="#B91C1C" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="60" cy="35" r="5" fill="#B91C1C" fillOpacity="0.85" />
          </svg>
        )}

        <span className="font-display text-xs tracking-wide text-zinc-500 text-center max-w-[180px] truncate">
          {category}
        </span>
      </div>
    </div>
  );
}
