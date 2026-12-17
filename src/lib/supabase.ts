import { createClient, type SupabaseClient } from '@supabase/supabase-js';

declare global {
  interface Window {
    __APP_CONFIG__?: {
      VITE_SUPABASE_URL?: string;
      VITE_SUPABASE_ANON_KEY?: string;
    };
  }
}

const DEFAULT_SUPABASE_URL = 'https://lncpivjzxechovcrprop.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'sb_publishable_D1h7mKcSjbb_WMM9lcwpUw_qFMvY_Sm';

const runtimeConfig =
  typeof window !== 'undefined' ? window.__APP_CONFIG__ : undefined;

const viteEnv =
  typeof import.meta !== 'undefined'
    ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    : undefined;
const nodeEnv =
  typeof process !== 'undefined'
    ? (process.env as Record<string, string | undefined>)
    : undefined;

const supabaseUrl =
  runtimeConfig?.VITE_SUPABASE_URL?.trim() ||
  viteEnv?.VITE_SUPABASE_URL?.trim() ||
  nodeEnv?.VITE_SUPABASE_URL?.trim() ||
  DEFAULT_SUPABASE_URL;

const supabaseAnonKey =
  runtimeConfig?.VITE_SUPABASE_ANON_KEY?.trim() ||
  viteEnv?.VITE_SUPABASE_ANON_KEY?.trim() ||
  nodeEnv?.VITE_SUPABASE_ANON_KEY?.trim() ||
  DEFAULT_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient = createClient(
  supabaseUrl,
  supabaseAnonKey,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  }
);

export function requireSupabaseClient(): SupabaseClient {
  if (!isSupabaseConfigured) {
    throw new Error(
      'Configurazione Supabase mancante. Imposta VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.'
    );
  }
  return supabase;
}

export function formatSupabaseError(
  error: unknown,
  fallbackMessage: string
): string {
  if (error && typeof error === 'object') {
    const errObj = error as { code?: string; message?: string };
    if (errObj.code === '42501') {
      return 'Permessi Supabase insufficienti sul ruolo anon per leggere/scrivere le tabelle (prodotti, movimenti_cassa, dettagli_vendita). Abilita i permessi GRANT e le policy RLS su Supabase.';
    }
    if (errObj.code === 'PGRST116') {
      return 'Elemento non trovato su Supabase.';
    }
    if (errObj.message) {
      return errObj.message;
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallbackMessage;
}
