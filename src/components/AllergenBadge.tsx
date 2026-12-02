import type { AllergenCode } from '../types/pizzeria';
import { ALLERGEN_INFO } from '../data/menuData';

interface AllergenIconProps {
  code: AllergenCode;
  className?: string;
}

export function AllergenIcon({ code, className = 'w-3.5 h-3.5' }: AllergenIconProps) {
  switch (code) {
    case 'G':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M2 22 16 8" />
          <path d="M3.47 12.53 5 11l1.53 1.53a3.5 3.5 0 0 1 0 4.94L5 19l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z" />
          <path d="M7.47 8.53 9 7l1.53 1.53a3.5 3.5 0 0 1 0 4.94L9 15l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z" />
          <path d="M11.47 4.53 13 3l1.53 1.53a3.5 3.5 0 0 1 0 4.94L13 11l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z" />
          <path d="M20 2h2v2a4 4 0 0 1-4 4h-2V6a4 4 0 0 1 4-4Z" />
        </svg>
      );
    case 'L':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
        </svg>
      );
    case 'U':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M12 22c4.4 0 7-3.4 7-8.2C19 8.6 15.6 2 12 2S5 8.6 5 13.8C5 18.6 7.6 22 12 22Z" />
        </svg>
      );
    case 'F':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M12 3c-4 0-7 3.2-7 7.5 0 4.8 3.2 8.8 7 10.5 3.8-1.7 7-5.7 7-10.5C19 6.2 16 3 12 3Z" />
          <path d="M9 9.5c1.8-1 4.2-1 6 0" />
        </svg>
      );
    case 'P':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M6.5 12c.94-3.46 4.94-6 8.5-6 3.56 0 6.06 2.54 7 6-.94 3.47-3.44 6-7 6s-7.56-2.53-8.5-6Z" />
          <path d="M6.5 12 2 9v6l4.5-3Z" />
          <circle cx="17.5" cy="11.5" r="0.8" fill="currentColor" />
        </svg>
      );
    case 'S':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M8 22h8" />
          <path d="M12 15v7" />
          <path d="M17 3H7l-.8 5.2A5.8 5.8 0 0 0 12 15a5.8 5.8 0 0 0 5.8-6.8L17 3Z" />
        </svg>
      );
  }
}

interface AllergenInlineListProps {
  allergens: AllergenCode[];
}

export function AllergenInlineList({ allergens }: AllergenInlineListProps) {
  if (allergens.length === 0) {
    return (
      <span className="text-xs text-zinc-500">
        Senza allergeni dichiarati
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-600" aria-label="Allergeni presenti">
      {allergens.map((code) => {
        const info = ALLERGEN_INFO[code];
        return (
          <span
            key={code}
            title={`${info.label}: ${info.detail}`}
            className="inline-flex items-center gap-1 whitespace-nowrap"
          >
            <AllergenIcon code={code} className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <span className="font-mono text-[11px] font-medium text-zinc-700">
              {info.code}
            </span>
          </span>
        );
      })}
    </div>
  );
}

export function AllergenLegendBar() {
  const codes: AllergenCode[] = ['G', 'L', 'U', 'F', 'P', 'S'];
  return (
    <div className="border-t border-b border-zinc-200 bg-white py-3 px-4 sm:px-6">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-zinc-600">
        <span className="font-semibold text-zinc-900 whitespace-nowrap">Legenda allergeni:</span>
        {codes.map((code) => {
          const info = ALLERGEN_INFO[code];
          return (
            <span key={code} className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <AllergenIcon code={code} className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <span className="font-mono font-medium text-zinc-900">{info.code}</span>
              <span className="text-zinc-500">{info.label}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
