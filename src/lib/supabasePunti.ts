import { createClient, type SupabaseClient } from '@supabase/supabase-js';

interface PuntiRuntimeConfig {
  VITE_SUPABASE_PUNTI_URL?: string;
  VITE_SUPABASE_PUNTI_ANON_KEY?: string;
}

export const SUPABASE_PUNTI_URL = 'https://gherjtbjwfkddeybjtsv.supabase.co';
export const SUPABASE_PUNTI_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdoZXJqdGJqd2ZrZGRleWJqdHN2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc1MDU1NTMsImV4cCI6MjExMzA4MTU1M30.rfdylQ5XNrgLuTDh7wk57PXyX1okUq8XitaJar2ebLQ';
export const DEFAULT_SUPABASE_PUNTI_EMAIL = 'panificiosanmarcosnc@libero.it';

const runtimeConfig: PuntiRuntimeConfig | undefined =
  typeof window !== 'undefined'
    ? (window as unknown as { __APP_CONFIG__?: PuntiRuntimeConfig }).__APP_CONFIG__
    : undefined;

const viteEnv =
  typeof import.meta !== 'undefined'
    ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    : undefined;
const nodeEnv =
  typeof process !== 'undefined'
    ? (process.env as Record<string, string | undefined>)
    : undefined;

const resolvedPuntiUrl =
  runtimeConfig?.VITE_SUPABASE_PUNTI_URL?.trim() ||
  viteEnv?.VITE_SUPABASE_PUNTI_URL?.trim() ||
  nodeEnv?.SUPABASE_PUNTI_URL?.trim() ||
  nodeEnv?.VITE_SUPABASE_PUNTI_URL?.trim() ||
  SUPABASE_PUNTI_URL;

const resolvedPuntiAnonKey =
  runtimeConfig?.VITE_SUPABASE_PUNTI_ANON_KEY?.trim() ||
  viteEnv?.VITE_SUPABASE_PUNTI_ANON_KEY?.trim() ||
  nodeEnv?.SUPABASE_PUNTI_ANON_KEY?.trim() ||
  nodeEnv?.VITE_SUPABASE_PUNTI_ANON_KEY?.trim() ||
  SUPABASE_PUNTI_ANON_KEY;

export const isSupabasePuntiConfigured = Boolean(
  resolvedPuntiUrl && resolvedPuntiAnonKey
);

export const supabasePunti: SupabaseClient = createClient(
  resolvedPuntiUrl,
  resolvedPuntiAnonKey,
  {
    auth: {
      storageKey: 'sb-punti-auth-token',
      persistSession: typeof window !== 'undefined',
      autoRefreshToken: typeof window !== 'undefined',
      detectSessionInUrl: false,
    },
  }
);

export function createEphemeralSupabasePuntiClient(): SupabaseClient {
  return createClient(resolvedPuntiUrl, resolvedPuntiAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
