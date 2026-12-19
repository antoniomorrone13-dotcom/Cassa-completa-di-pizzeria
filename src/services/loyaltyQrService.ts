import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { PUBLIC_SHARED_URL, QR_URL_STORAGE_KEY } from '../data/menuData';
import {
  OperationType,
  db,
  handleFirestoreError,
} from '../lib/firebase';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  DEFAULT_SUPABASE_PUNTI_EMAIL,
  isSupabasePuntiConfigured,
  supabasePunti,
} from '../lib/supabasePunti';
import type { LoyaltyQrConfig, LoyaltyQrTargetMode } from '../types/pos';
import { roundCurrency } from '../utils/posCalculations';

export const LOYALTY_THRESHOLD_EUR = 20;
export const LOYALTY_MAX_EUR = 25000;
export const LOYALTY_MAX_POINTS = 1250;
export const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const LEGACY_LOYALTY_TOKEN_REGEX =
  /^M1-[sc]-[0-9]+-[0-9]+-[a-z0-9]{8,24}$/;
export const LOYALTY_TOKEN_REGEX =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|M1-[sc]-[0-9]+-[0-9]+-[a-z0-9]{8,24})$/i;

export function isUuidV4Token(token: string | null | undefined): boolean {
  return typeof token === 'string' && UUID_V4_REGEX.test(token.trim());
}

export function isValidLoyaltyToken(token: string | null | undefined): boolean {
  return typeof token === 'string' && LOYALTY_TOKEN_REGEX.test(token.trim());
}

export type LoyaltySourceType = 'scontrino' | 'comanda';

export interface GeneratedLoyaltyToken {
  token: string;
  sourceType: LoyaltySourceType;
  points: number;
  totalEur: number;
}

export interface ParsedLoyaltyToken {
  token: string;
  sourceType: LoyaltySourceType;
  points: number;
  totalEur: number;
  totalCents: number;
}

export interface LoyaltyAccountRecord {
  uid: string;
  email?: string;
  displayName?: string;
  points: number;
  totalRedemptions: number;
  lastTokenId: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface LoyaltyClaimRecord {
  tokenId: string;
  sourceType: LoyaltySourceType;
  docNumber: string;
  totalEur: number;
  points: number;
  redeemedAtIso: string;
}

export interface LoyaltyTokenStatusResult {
  alreadyUsed: boolean;
  redeemedAtIso?: string;
  redeemedBySameUser?: boolean;
}

export type LoyaltyErrorCode =
  | 'INVALID_TOKEN'
  | 'BELOW_THRESHOLD'
  | 'UNVERIFIED_EMAIL'
  | 'DOCUMENT_VOIDED'
  | 'ALREADY_USED'
  | 'FIRESTORE_ERROR';

export class LoyaltyRedemptionError extends Error {
  public readonly code: LoyaltyErrorCode;

  constructor(code: LoyaltyErrorCode, message: string) {
    super(message);
    this.name = 'LoyaltyRedemptionError';
    this.code = code;
  }
}

export function calculateLoyaltyPoints(totalEur: number): number {
  if (!Number.isFinite(totalEur)) return 0;
  const rounded = roundCurrency(totalEur);
  if (rounded < LOYALTY_THRESHOLD_EUR) return 0;
  return Math.min(
    LOYALTY_MAX_POINTS,
    Math.max(1, Math.floor((rounded + 0.0001) / LOYALTY_THRESHOLD_EUR))
  );
}

export function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().toLowerCase();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function generateLoyaltyToken(
  sourceType: LoyaltySourceType,
  totalEur: number
): GeneratedLoyaltyToken | null {
  const rounded = roundCurrency(Number.isFinite(totalEur) ? totalEur : 0);
  if (rounded < LOYALTY_THRESHOLD_EUR || rounded > LOYALTY_MAX_EUR) {
    return null;
  }
  const points = calculateLoyaltyPoints(rounded);
  if (points < 1) return null;

  const token = generateUuidV4();

  return {
    token,
    sourceType,
    points,
    totalEur: rounded,
  };
}

export function ensureLoyaltyTokenForAmount(
  existingToken: string | undefined,
  sourceType: LoyaltySourceType,
  totalEur: number
): { token?: string; points: number } {
  const rounded = roundCurrency(Number.isFinite(totalEur) ? totalEur : 0);
  const points = calculateLoyaltyPoints(rounded);
  if (points < 1 || rounded < LOYALTY_THRESHOLD_EUR) {
    return { token: undefined, points: 0 };
  }

  if (existingToken) {
    const trimmed = existingToken.trim();
    if (UUID_V4_REGEX.test(trimmed)) {
      return { token: trimmed.toLowerCase(), points };
    }
  }

  const minted = generateLoyaltyToken(sourceType, rounded);
  if (!minted) return { token: undefined, points: 0 };
  return { token: minted.token, points: minted.points };
}

export function extractLoyaltyTokenFromInput(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (UUID_V4_REGEX.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (LEGACY_LOYALTY_TOKEN_REGEX.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsedUrl = new URL(trimmed);
    for (const key of ['loyalty', 'token', 'code', 'qr']) {
      const paramToken = parsedUrl.searchParams.get(key)?.trim();
      if (paramToken && LOYALTY_TOKEN_REGEX.test(paramToken)) {
        return UUID_V4_REGEX.test(paramToken)
          ? paramToken.toLowerCase()
          : paramToken;
      }
    }
  } catch {
    const queryMatch = /[?&](?:loyalty|token|code|qr)=([^&#\s]+)/i.exec(trimmed);
    if (queryMatch?.[1]) {
      const decoded = decodeURIComponent(queryMatch[1]).trim();
      if (LOYALTY_TOKEN_REGEX.test(decoded)) {
        return UUID_V4_REGEX.test(decoded) ? decoded.toLowerCase() : decoded;
      }
    }
  }

  const uuidMatch =
    /([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})/i.exec(
      trimmed
    );
  if (uuidMatch) return uuidMatch[1].toLowerCase();

  const embeddedMatch = /(M1-[sc]-[0-9]+-[0-9]+-[a-z0-9]{8,24})/.exec(trimmed);
  return embeddedMatch ? embeddedMatch[1] : null;
}

export function parseLoyaltyToken(rawInput: string): ParsedLoyaltyToken | null {
  const token = extractLoyaltyTokenFromInput(rawInput);
  if (!token || !LOYALTY_TOKEN_REGEX.test(token)) return null;

  if (UUID_V4_REGEX.test(token)) {
    return {
      token: token.toLowerCase(),
      sourceType: 'scontrino',
      points: 1,
      totalEur: LOYALTY_THRESHOLD_EUR,
      totalCents: LOYALTY_THRESHOLD_EUR * 100,
    };
  }

  const parts = token.split('-');
  if (parts.length !== 5) return null;

  const [, typeChar, ptsRaw, centsRaw] = parts;
  const sourceType: LoyaltySourceType = typeChar === 's' ? 'scontrino' : 'comanda';
  const points = Number(ptsRaw);
  const totalCents = Number(centsRaw);

  if (
    !Number.isInteger(points) ||
    !Number.isInteger(totalCents) ||
    points < 1 ||
    points > LOYALTY_MAX_POINTS ||
    totalCents < 2000 ||
    totalCents > LOYALTY_MAX_EUR * 100
  ) {
    return null;
  }

  const totalEur = roundCurrency(totalCents / 100);
  if (totalEur < LOYALTY_THRESHOLD_EUR) return null;

  const expectedPoints = calculateLoyaltyPoints(totalEur);
  if (expectedPoints !== points) return null;

  return {
    token,
    sourceType,
    points,
    totalEur,
    totalCents,
  };
}

function isLocalhostUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return lower.includes('localhost') || lower.includes('127.0.0.1');
}

function isDevPreviewUrl(url: string): boolean {
  return url.toLowerCase().includes('://ais-dev-');
}

function isPreviewOrInternalUrl(url: string): boolean {
  return (
    isLocalhostUrl(url) ||
    isDevPreviewUrl(url) ||
    url.toLowerCase().includes('://ais-pre-')
  );
}

export function getLoyaltyPublicBaseUrl(): string {
  if (typeof window === 'undefined') return PUBLIC_SHARED_URL;

  const origin = window.location.origin;
  if (!isPreviewOrInternalUrl(origin)) {
    return origin;
  }

  try {
    const saved = window.localStorage.getItem(QR_URL_STORAGE_KEY);
    if (saved && saved.trim()) {
      const parsed = new URL(saved.trim());
      if (!isPreviewOrInternalUrl(parsed.origin)) {
        return parsed.origin;
      }
    }
  } catch {
    // ignore storage errors
  }

  if (isLocalhostUrl(origin)) {
    try {
      return new URL(PUBLIC_SHARED_URL).origin;
    } catch {
      return PUBLIC_SHARED_URL;
    }
  }

  if (isDevPreviewUrl(origin)) {
    return origin.replace(/:\/\/ais-dev-/i, '://ais-pre-');
  }

  return origin;
}

const STORE_SETTINGS_STORAGE_KEY = 'fornobanco_settings_v1';
const SYNCED_PUNTI_TOKENS_KEY = 'fornobanco_synced_punti_tokens_v1';

export const DEFAULT_EXTERNAL_PUNTI_APP_URL = 'https://pizzapunti.ai.studio/';
export const DEFAULT_LOYALTY_QR_QUERY_PARAM = 'token';
export const LOYALTY_QR_CONFIG_VERSION = 2;
export const LOYALTY_QR_CONFIG_UPDATED_EVENT =
  'fornobanco_loyalty_qr_config_updated';

export const DEFAULT_LOYALTY_QR_CONFIG: LoyaltyQrConfig = {
  mode: 'external-url',
  externalAppUrl: DEFAULT_EXTERNAL_PUNTI_APP_URL,
  queryParamName: DEFAULT_LOYALTY_QR_QUERY_PARAM,
  customTemplate: '',
  puntiEmail: DEFAULT_SUPABASE_PUNTI_EMAIL,
  puntiPassword: '',
  configVersion: LOYALTY_QR_CONFIG_VERSION,
};

export function normalizeExternalUrlWithProtocol(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed.replace(/^\/+/, '')}`;
}

export function notifyLoyaltyQrConfigUpdated(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(LOYALTY_QR_CONFIG_UPDATED_EVENT));
}

export function resolveNormalizedLoyaltyQrConfig(
  cfg?: Partial<LoyaltyQrConfig> | null
): LoyaltyQrConfig {
  if (!cfg || typeof cfg !== 'object') {
    return { ...DEFAULT_LOYALTY_QR_CONFIG };
  }
  const validModes: LoyaltyQrTargetMode[] = [
    'external-url',
    'custom-template',
    'token-only',
    'json',
  ];
  const rawExternalUrl =
    typeof cfg.externalAppUrl === 'string'
      ? normalizeExternalUrlWithProtocol(cfg.externalAppUrl)
      : '';
  const rawCustomTemplate =
    typeof cfg.customTemplate === 'string' ? cfg.customTemplate.trim() : '';
  const rawMode = validModes.includes(cfg.mode as LoyaltyQrTargetMode)
    ? (cfg.mode as LoyaltyQrTargetMode)
    : DEFAULT_LOYALTY_QR_CONFIG.mode;
  const savedVersion =
    typeof cfg.configVersion === 'number' ? cfg.configVersion : 0;

  const isLegacyTokenOnly =
    rawMode === 'token-only' && savedVersion < LOYALTY_QR_CONFIG_VERSION;

  const mode: LoyaltyQrTargetMode = isLegacyTokenOnly ? 'external-url' : rawMode;

  const externalAppUrl =
    mode === 'external-url' && !rawExternalUrl
      ? DEFAULT_EXTERNAL_PUNTI_APP_URL
      : rawExternalUrl;

  const rawParam =
    typeof cfg.queryParamName === 'string' ? cfg.queryParamName.trim() : '';
  const queryParamName =
    isLegacyTokenOnly && (!rawParam || rawParam === 'loyalty')
      ? DEFAULT_LOYALTY_QR_QUERY_PARAM
      : rawParam || DEFAULT_LOYALTY_QR_QUERY_PARAM;

  return {
    mode,
    externalAppUrl,
    queryParamName,
    customTemplate: rawCustomTemplate,
    puntiEmail:
      typeof cfg.puntiEmail === 'string' && cfg.puntiEmail.trim()
        ? cfg.puntiEmail.trim()
        : DEFAULT_SUPABASE_PUNTI_EMAIL,
    puntiPassword:
      typeof cfg.puntiPassword === 'string' ? cfg.puntiPassword : '',
    configVersion: savedVersion >= LOYALTY_QR_CONFIG_VERSION
      ? savedVersion
      : LOYALTY_QR_CONFIG_VERSION,
  };
}

export function loadStoredLoyaltyQrConfig(): LoyaltyQrConfig {
  if (typeof window === 'undefined') return DEFAULT_LOYALTY_QR_CONFIG;
  try {
    const raw = window.localStorage.getItem(STORE_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_LOYALTY_QR_CONFIG;
    const parsed = JSON.parse(raw) as { loyaltyQr?: Partial<LoyaltyQrConfig> };
    return resolveNormalizedLoyaltyQrConfig(parsed?.loyaltyQr);
  } catch {
    return DEFAULT_LOYALTY_QR_CONFIG;
  }
}

function applyLoyaltyTemplate(
  template: string,
  token: string,
  parsed: ParsedLoyaltyToken | null
): string {
  const points = parsed?.points ?? 0;
  const totalEur = parsed?.totalEur ?? 0;
  const totalCents = parsed?.totalCents ?? Math.round(totalEur * 100);
  const source = parsed?.sourceType ?? 'scontrino';
  return template
    .replace(/\{token\}/gi, token)
    .replace(/\{points\}/gi, String(points))
    .replace(/\{punti\}/gi, String(points))
    .replace(/\{total\}/gi, totalEur.toFixed(2))
    .replace(/\{totale\}/gi, totalEur.toFixed(2))
    .replace(/\{totalCents\}/gi, String(totalCents))
    .replace(/\{source\}/gi, source);
}

function appendQueryParamToUrl(
  rawUrl: string,
  paramName: string,
  token: string
): string {
  const cleanUrl = normalizeExternalUrlWithProtocol(rawUrl);
  const cleanParam = paramName.trim() || DEFAULT_LOYALTY_QR_QUERY_PARAM;
  try {
    const url = new URL(cleanUrl);
    url.searchParams.set(cleanParam, token);
    return url.toString();
  } catch {
    const sep = cleanUrl.includes('?') ? '&' : '?';
    return `${cleanUrl}${sep}${encodeURIComponent(cleanParam)}=${encodeURIComponent(token)}`;
  }
}

export function buildLoyaltyRedeemUrl(
  token: string,
  overrideConfig?: LoyaltyQrConfig
): string {
  const config = overrideConfig
    ? resolveNormalizedLoyaltyQrConfig({
        ...overrideConfig,
        configVersion:
          overrideConfig.configVersion ?? LOYALTY_QR_CONFIG_VERSION,
      })
    : loadStoredLoyaltyQrConfig();
  const parsed = parseLoyaltyToken(token);

  if (config.mode === 'token-only') {
    return token;
  }

  if (config.mode === 'json') {
    return JSON.stringify({
      token,
      points: parsed?.points ?? 1,
      total: parsed?.totalEur ?? LOYALTY_THRESHOLD_EUR,
      source: parsed?.sourceType ?? 'scontrino',
      singleUse: true,
    });
  }

  if (config.mode === 'custom-template') {
    const tpl = (
      config.customTemplate ||
      config.externalAppUrl ||
      DEFAULT_EXTERNAL_PUNTI_APP_URL
    ).trim();
    if (!tpl) {
      return token;
    }
    if (/\{(token|points|punti|total|totale|totalCents|source)\}/i.test(tpl)) {
      return applyLoyaltyTemplate(
        normalizeExternalUrlWithProtocol(tpl),
        token,
        parsed
      );
    }
    return appendQueryParamToUrl(
      tpl,
      config.queryParamName || DEFAULT_LOYALTY_QR_QUERY_PARAM,
      token
    );
  }

  const extUrl = (
    config.externalAppUrl || DEFAULT_EXTERNAL_PUNTI_APP_URL
  ).trim();
  if (!extUrl) {
    return token;
  }
  if (/\{(token|points|punti|total|totale|totalCents|source)\}/i.test(extUrl)) {
    return applyLoyaltyTemplate(
      normalizeExternalUrlWithProtocol(extUrl),
      token,
      parsed
    );
  }
  return appendQueryParamToUrl(
    extUrl,
    config.queryParamName || DEFAULT_LOYALTY_QR_QUERY_PARAM,
    token
  );
}

export interface SyncQrTokenParams {
  token: string;
  points: number;
  totalEur: number;
  sourceType: LoyaltySourceType;
  docNumber?: string;
}

export interface SyncQrTokenResult {
  ok: boolean;
  token: string;
  alreadySynced?: boolean;
  previousPoints?: number;
  pointsUpdatedUnverified?: boolean;
  rlsDenied?: boolean;
  needsPassword?: boolean;
  error?: string;
}

export interface QrTokenSyncState {
  status: 'idle' | 'syncing' | 'synced' | 'error';
  token: string;
  sourceType?: LoyaltySourceType;
  docNumber?: string;
  points?: number;
  totalEur?: number;
  alreadySynced?: boolean;
  previousPoints?: number;
  pointsUpdatedUnverified?: boolean;
  error?: string;
  rlsDenied?: boolean;
  needsPassword?: boolean;
  updatedAt: number;
}

const syncedPuntiTokensMemory = new Map<string, number>();
const inFlightPuntiSyncs = new Map<
  string,
  { points: number; promise: Promise<SyncQrTokenResult> }
>();
const qrTokenSyncStateMap = new Map<string, QrTokenSyncState>();
const qrTokenSyncListeners = new Set<() => void>();
let latestQrTokenSyncError: QrTokenSyncState | null = null;

function notifyQrTokenSyncListeners(): void {
  for (const listener of qrTokenSyncListeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}

function setQrTokenSyncState(state: QrTokenSyncState): void {
  const normalized = state.token.trim().toLowerCase();
  const nextState: QrTokenSyncState = { ...state, token: normalized };
  qrTokenSyncStateMap.set(normalized, nextState);
  if (nextState.status === 'error') {
    latestQrTokenSyncError = nextState;
  } else if (
    nextState.status === 'synced' &&
    latestQrTokenSyncError?.token === normalized
  ) {
    latestQrTokenSyncError = null;
  }
  notifyQrTokenSyncListeners();
}

export function subscribeQrTokenSyncStatus(listener: () => void): () => void {
  qrTokenSyncListeners.add(listener);
  return () => {
    qrTokenSyncListeners.delete(listener);
  };
}

export function getQrTokenSyncState(
  token: string | null | undefined
): QrTokenSyncState | null {
  if (!token) return null;
  return qrTokenSyncStateMap.get(token.trim().toLowerCase()) ?? null;
}

export function getLatestQrTokenSyncError(): QrTokenSyncState | null {
  return latestQrTokenSyncError;
}

export function clearLatestQrTokenSyncError(): void {
  latestQrTokenSyncError = null;
  notifyQrTokenSyncListeners();
}

const viteEnvVars =
  typeof import.meta !== 'undefined'
    ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    : undefined;

function loadSyncedPuntiTokenCache(): Map<string, number> {
  if (typeof window === 'undefined') return syncedPuntiTokensMemory;
  try {
    const raw = window.localStorage.getItem(SYNCED_PUNTI_TOKENS_KEY);
    if (!raw) return syncedPuntiTokensMemory;
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === 'string' && item.trim()) {
          const key = item.trim().toLowerCase();
          if (!syncedPuntiTokensMemory.has(key)) {
            syncedPuntiTokensMemory.set(key, 0);
          }
        }
      }
    } else if (parsed && typeof parsed === 'object') {
      for (const [key, value] of Object.entries(
        parsed as Record<string, unknown>
      )) {
        const cleanKey = key.trim().toLowerCase();
        const pts = Number(value);
        if (cleanKey && Number.isFinite(pts) && pts >= 0) {
          syncedPuntiTokensMemory.set(cleanKey, Math.round(pts));
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return syncedPuntiTokensMemory;
}

function markTokenSyncedLocally(token: string, points: number): void {
  const normalized = token.trim().toLowerCase();
  const cleanPoints = Math.max(1, Math.round(points));
  syncedPuntiTokensMemory.set(normalized, cleanPoints);
  if (typeof window === 'undefined') return;
  try {
    const recentEntries = Array.from(syncedPuntiTokensMemory.entries()).slice(
      -400
    );
    const serialized: Record<string, number> = {};
    for (const [k, v] of recentEntries) {
      serialized[k] = v;
    }
    window.localStorage.setItem(
      SYNCED_PUNTI_TOKENS_KEY,
      JSON.stringify(serialized)
    );
  } catch {
    // ignore storage errors
  }
}

function formatSupabasePuntiInsertError(err: {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
}): string {
  const parts = [
    err.code ? `[${err.code}]` : '',
    err.message || 'Errore sconosciuto',
    err.details ? `(${err.details})` : '',
    err.hint ? `Suggerimento: ${err.hint}` : '',
  ].filter(Boolean);
  return parts.join(' ');
}

async function ensureClientPuntiSession(
  email: string,
  password: string,
  forceRefresh = false
): Promise<{ ok: true; userId?: string } | { ok: false; error: string }> {
  try {
    if (!forceRefresh) {
      const { data: sessionData } = await supabasePunti.auth.getSession();
      const session = sessionData.session;
      const currentEmail = session?.user?.email?.toLowerCase();
      const expiresAtMs = (session?.expires_at ?? 0) * 1000;
      if (
        session &&
        currentEmail === email.toLowerCase() &&
        expiresAtMs > Date.now() + 60_000
      ) {
        return { ok: true, userId: session.user?.id };
      }
    }

    const { data: signInData, error: signInErr } =
      await supabasePunti.auth.signInWithPassword({
        email,
        password,
      });
    if (signInErr) {
      return {
        ok: false,
        error: `Login supabasePunti (${email}) fallito: ${signInErr.message}`,
      };
    }
    return { ok: true, userId: signInData.user?.id };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Errore di rete durante il login su supabasePunti.',
    };
  }
}

async function performClientDirectQrTokenInsert(
  cleanToken: string,
  points: number,
  email: string,
  password: string
): Promise<SyncQrTokenResult> {
  if (!isSupabasePuntiConfigured) {
    return {
      ok: false,
      token: cleanToken,
      error: 'Client supabasePunti non configurato.',
    };
  }

  try {
    const authRes = await ensureClientPuntiSession(email, password, false);
    if (!authRes.ok) {
      return {
        ok: false,
        token: cleanToken,
        error: authRes.error,
      };
    }

    const insertPayload = {
      token: cleanToken,
      punti: points,
      usato: false,
    };

    let { error: insertErr } = await supabasePunti
      .from('qr_tokens')
      .insert(insertPayload);

    if (
      insertErr &&
      (insertErr.code === 'PGRST301' ||
        /jwt|expired|invalid.*token/i.test(insertErr.message || ''))
    ) {
      const reauthRes = await ensureClientPuntiSession(email, password, true);
      if (reauthRes.ok) {
        const retryRes = await supabasePunti
          .from('qr_tokens')
          .insert(insertPayload);
        insertErr = retryRes.error;
      }
    }

    if (!insertErr) {
      markTokenSyncedLocally(cleanToken, points);
      return { ok: true, token: cleanToken };
    }

    if (insertErr.code === '23505') {
      const { error: updateErr } = await supabasePunti
        .from('qr_tokens')
        .update({ punti: points })
        .eq('token', cleanToken)
        .eq('usato', false);
      if (updateErr && updateErr.code === '42501') {
        return {
          ok: false,
          token: cleanToken,
          rlsDenied: true,
          error: formatSupabasePuntiInsertError(updateErr),
        };
      }
      const previousPoints = loadSyncedPuntiTokenCache().get(cleanToken);
      const changedPoints =
        previousPoints !== undefined &&
        previousPoints > 0 &&
        previousPoints !== points;
      markTokenSyncedLocally(cleanToken, points);
      return {
        ok: true,
        token: cleanToken,
        alreadySynced: true,
        previousPoints:
          previousPoints !== undefined && previousPoints > 0
            ? previousPoints
            : undefined,
        pointsUpdatedUnverified: Boolean(updateErr || changedPoints),
      };
    }

    return {
      ok: false,
      token: cleanToken,
      rlsDenied: insertErr.code === '42501',
      error: formatSupabasePuntiInsertError(insertErr),
    };
  } catch (err) {
    return {
      ok: false,
      token: cleanToken,
      error:
        err instanceof Error
          ? err.message
          : 'Errore inserimento su qr_tokens (supabasePunti).',
    };
  }
}

export async function syncQrTokenToSupabasePunti(
  params: SyncQrTokenParams
): Promise<SyncQrTokenResult> {
  const cleanToken = (params.token || '').trim().toLowerCase();
  const roundedTotal = roundCurrency(params.totalEur);
  const pointsFromTotal = calculateLoyaltyPoints(roundedTotal);
  const resolvedPoints = Math.max(
    1,
    pointsFromTotal > 0 ? pointsFromTotal : Math.round(params.points || 1)
  );

  if (
    !UUID_V4_REGEX.test(cleanToken) ||
    !Number.isFinite(roundedTotal) ||
    roundedTotal < LOYALTY_THRESHOLD_EUR
  ) {
    return {
      ok: false,
      token: cleanToken,
      error: 'Token non UUID v4 o importo inferiore a 20 €.',
    };
  }

  const cache = loadSyncedPuntiTokenCache();
  const cachedPoints = cache.get(cleanToken);
  if (cachedPoints !== undefined && cachedPoints === resolvedPoints) {
    const existing = qrTokenSyncStateMap.get(cleanToken);
    if (
      !existing ||
      existing.status !== 'synced' ||
      existing.points !== resolvedPoints
    ) {
      setQrTokenSyncState({
        status: 'synced',
        token: cleanToken,
        sourceType: params.sourceType,
        docNumber: params.docNumber,
        points: resolvedPoints,
        totalEur: roundedTotal,
        updatedAt: Date.now(),
      });
    }
    return { ok: true, token: cleanToken, alreadySynced: true };
  }

  const existingInFlight = inFlightPuntiSyncs.get(cleanToken);
  if (existingInFlight) {
    if (existingInFlight.points === resolvedPoints) {
      return existingInFlight.promise;
    }
    await existingInFlight.promise.catch(() => undefined);
    return syncQrTokenToSupabasePunti(params);
  }

  setQrTokenSyncState({
    status: 'syncing',
    token: cleanToken,
    sourceType: params.sourceType,
    docNumber: params.docNumber,
    points: resolvedPoints,
    totalEur: roundedTotal,
    updatedAt: Date.now(),
  });

  const task = (async (): Promise<SyncQrTokenResult> => {
    const config = loadStoredLoyaltyQrConfig();
    const email = (
      config.puntiEmail ||
      viteEnvVars?.VITE_SUPABASE_PUNTI_EMAIL ||
      DEFAULT_SUPABASE_PUNTI_EMAIL
    ).trim();
    const localPassword = (
      config.puntiPassword ||
      viteEnvVars?.VITE_SUPABASE_PUNTI_PASSWORD ||
      ''
    ).trim();

    let serverErrorResult: SyncQrTokenResult | null = null;

    if (typeof window !== 'undefined' && typeof fetch !== 'undefined') {
      try {
        const response = await fetch('/api/punti/qr-tokens', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token: cleanToken,
            punti: resolvedPoints,
            totalEur: roundedTotal,
            sourceType: params.sourceType,
            docNumber: params.docNumber,
            email,
            ...(localPassword ? { password: localPassword } : {}),
          }),
          keepalive: true,
        });

        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const payload = (await response.json().catch(() => ({}))) as {
            ok?: boolean;
            alreadyExists?: boolean;
            code?: string;
            error?: string;
          };
          if (response.ok && payload.ok === true) {
            const previousPoints = loadSyncedPuntiTokenCache().get(cleanToken);
            const changedPoints =
              Boolean(payload.alreadyExists) &&
              previousPoints !== undefined &&
              previousPoints > 0 &&
              previousPoints !== resolvedPoints;
            markTokenSyncedLocally(cleanToken, resolvedPoints);
            const okRes: SyncQrTokenResult = {
              ok: true,
              token: cleanToken,
              alreadySynced: Boolean(payload.alreadyExists),
              previousPoints:
                previousPoints !== undefined && previousPoints > 0
                  ? previousPoints
                  : undefined,
              pointsUpdatedUnverified: changedPoints,
            };
            setQrTokenSyncState({
              status: 'synced',
              token: cleanToken,
              sourceType: params.sourceType,
              docNumber: params.docNumber,
              points: resolvedPoints,
              totalEur: roundedTotal,
              alreadySynced: okRes.alreadySynced,
              previousPoints: okRes.previousPoints,
              pointsUpdatedUnverified: okRes.pointsUpdatedUnverified,
              updatedAt: Date.now(),
            });
            return okRes;
          }
          const knownExpressErrorCodes = new Set([
            'INVALID_UUID',
            'PUNTI_AUTH_FAILED',
            'RLS_DENIED',
            'INSERT_ERROR',
            'PUNTI_NOT_CONFIGURED',
          ]);
          if (
            typeof payload.code === 'string' &&
            knownExpressErrorCodes.has(payload.code)
          ) {
            serverErrorResult = {
              ok: false,
              token: cleanToken,
              rlsDenied: payload.code === 'RLS_DENIED',
              error:
                payload.error ||
                `Salvataggio su qr_tokens non riuscito (HTTP ${response.status}).`,
            };
          }
        }
      } catch {
        // Fallback to direct supabasePunti call (e.g. static Vercel hosting)
      }
    }

    if (serverErrorResult) {
      setQrTokenSyncState({
        status: 'error',
        token: cleanToken,
        sourceType: params.sourceType,
        docNumber: params.docNumber,
        points: resolvedPoints,
        totalEur: roundedTotal,
        error: serverErrorResult.error,
        rlsDenied: serverErrorResult.rlsDenied,
        updatedAt: Date.now(),
      });
      return serverErrorResult;
    }

    if (localPassword) {
      const directRes = await performClientDirectQrTokenInsert(
        cleanToken,
        resolvedPoints,
        email,
        localPassword
      );
      setQrTokenSyncState({
        status: directRes.ok ? 'synced' : 'error',
        token: cleanToken,
        sourceType: params.sourceType,
        docNumber: params.docNumber,
        points: resolvedPoints,
        totalEur: roundedTotal,
        alreadySynced: directRes.alreadySynced,
        previousPoints: directRes.previousPoints,
        pointsUpdatedUnverified: directRes.pointsUpdatedUnverified,
        error: directRes.error,
        rlsDenied: directRes.rlsDenied,
        updatedAt: Date.now(),
      });
      return directRes;
    }

    const missingPasswordError =
      'Password supabasePunti non configurata: inseriscila in Impostazioni → QR Code Raccolta Punti (oppure imposta VITE_SUPABASE_PUNTI_PASSWORD su Vercel / SUPABASE_PUNTI_PASSWORD sul server).';
    setQrTokenSyncState({
      status: 'error',
      token: cleanToken,
      sourceType: params.sourceType,
      docNumber: params.docNumber,
      points: resolvedPoints,
      totalEur: roundedTotal,
      error: missingPasswordError,
      needsPassword: true,
      updatedAt: Date.now(),
    });
    return {
      ok: false,
      token: cleanToken,
      needsPassword: true,
      error: missingPasswordError,
    };
  })().finally(() => {
    const active = inFlightPuntiSyncs.get(cleanToken);
    if (active && active.points === resolvedPoints) {
      inFlightPuntiSyncs.delete(cleanToken);
    }
  });

  inFlightPuntiSyncs.set(cleanToken, { points: resolvedPoints, promise: task });
  return task;
}

export interface TestSupabasePuntiResult {
  ok: boolean;
  authOk: boolean;
  selectOk: boolean;
  insertOk: boolean;
  rlsDenied?: boolean;
  email: string;
  userId?: string;
  message: string;
}

export async function testSupabasePuntiConnection(
  email?: string,
  password?: string
): Promise<TestSupabasePuntiResult> {
  const cleanEmail = (
    email ||
    viteEnvVars?.VITE_SUPABASE_PUNTI_EMAIL ||
    DEFAULT_SUPABASE_PUNTI_EMAIL
  ).trim();
  const cleanPassword = (
    password ||
    viteEnvVars?.VITE_SUPABASE_PUNTI_PASSWORD ||
    ''
  ).trim();

  try {
    const res = await fetch('/api/punti/test-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: cleanEmail,
        ...(cleanPassword ? { password: cleanPassword } : {}),
        testInsert: true,
      }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = (await res.json().catch(() => ({}))) as Partial<TestSupabasePuntiResult> & {
        code?: string;
      };
      if (typeof data.authOk === 'boolean' && data.code !== 'NEEDS_PASSWORD') {
        return {
          ok: Boolean(data.ok),
          authOk: Boolean(data.authOk),
          selectOk: Boolean(data.selectOk),
          insertOk: Boolean(data.insertOk),
          rlsDenied: Boolean(data.rlsDenied),
          email: data.email || cleanEmail,
          userId: data.userId,
          message:
            data.message ||
            (res.ok
              ? 'Connessione a supabasePunti verificata.'
              : 'Verifica supabasePunti non riuscita.'),
        };
      }
    }
  } catch {
    // Fallback to direct browser check when server route is unavailable (e.g. static Vercel)
  }

  if (!cleanPassword) {
    return {
      ok: false,
      authOk: false,
      selectOk: false,
      insertOk: false,
      email: cleanEmail,
      message:
        'Inserisci la password supabasePunti qui sopra (oppure configura VITE_SUPABASE_PUNTI_PASSWORD su Vercel / SUPABASE_PUNTI_PASSWORD sul server).',
    };
  }

  const authRes = await ensureClientPuntiSession(cleanEmail, cleanPassword, true);
  if (!authRes.ok) {
    return {
      ok: false,
      authOk: false,
      selectOk: false,
      insertOk: false,
      email: cleanEmail,
      message: authRes.error,
    };
  }

  const { error: selectErr } = await supabasePunti
    .from('qr_tokens')
    .select('id, token, punti, usato')
    .limit(0);

  if (selectErr) {
    return {
      ok: false,
      authOk: true,
      selectOk: false,
      insertOk: false,
      rlsDenied: selectErr.code === '42501',
      email: cleanEmail,
      userId: authRes.userId,
      message: formatSupabasePuntiInsertError(selectErr),
    };
  }

  return {
    ok: true,
    authOk: true,
    selectOk: true,
    insertOk: true,
    rlsDenied: false,
    email: cleanEmail,
    userId: authRes.userId,
    message: `Login OK (${cleanEmail}) su supabasePunti (tabella qr_tokens pronta).`,
  };
}

export async function checkLoyaltyTokenVoidedInSupabase(
  parsed: ParsedLoyaltyToken
): Promise<{ voided: boolean; docNumber?: string; reason?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { voided: false };
  }

  try {
    if (parsed.sourceType === 'comanda') {
      const { data, error } = await supabase
        .from('orders')
        .select('id, data')
        .filter('data->>loyaltyQrToken', 'eq', parsed.token)
        .limit(1);

      if (!error && Array.isArray(data) && data.length > 0) {
        const raw = (data[0] as { data?: Record<string, unknown> }).data;
        if (raw) {
          const status = String(raw.status ?? '');
          const orderNum =
            typeof raw.orderNumber === 'string' && raw.orderNumber.trim()
              ? `#${raw.orderNumber.trim()}`
              : undefined;
          if (status === 'annullata') {
            return {
              voided: true,
              docNumber: orderNum,
              reason: 'Questa comanda risulta annullata e non assegna punti.',
            };
          }
          return { voided: false, docNumber: orderNum };
        }
      }
    } else {
      const { data, error } = await supabase
        .from('movimenti_cassa')
        .select('id, note')
        .ilike('note', `%${parsed.token}%`)
        .limit(1);

      if (!error && Array.isArray(data) && data.length > 0) {
        const row = data[0] as { id: string | number; note?: string | null };
        const movId = String(row.id);
        const progMatch = row.note?.match(/Scontrino\s+#(\d+)/i);
        const docNum = progMatch?.[1] ? `#${progMatch[1]}` : `#${movId}`;

        const { data: voidRows } = await supabase
          .from('movimenti_cassa')
          .select('id')
          .eq('tipo', 'uscita_spesa')
          .ilike('note', `%[VOID:${movId}]%`)
          .limit(1);

        if (Array.isArray(voidRows) && voidRows.length > 0) {
          return {
            voided: true,
            docNumber: docNum,
            reason: 'Questo scontrino risulta annullato e non assegna punti.',
          };
        }
        return { voided: false, docNumber: docNum };
      }
    }
  } catch {
    // Non-blocking fallback when offline or external client cannot query POS rows
  }

  return { voided: false };
}

function timestampToIso(value: unknown): string {
  if (value && typeof value === 'object' && 'toDate' in value) {
    const dt = (value as Timestamp).toDate();
    if (!Number.isNaN(dt.getTime())) return dt.toISOString();
  }
  return '';
}

async function checkLoyaltyApiStatus(
  token: string
): Promise<{ alreadyUsed: boolean; redeemedAtIso?: string } | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
  try {
    const res = await fetch(
      `/api/loyalty/verify?token=${encodeURIComponent(token)}`,
      { method: 'GET' }
    );
    if (!res.ok) return null;
    const payload = (await res.json()) as {
      alreadyUsed?: boolean;
      redeemedAt?: string | null;
    };
    return {
      alreadyUsed: Boolean(payload.alreadyUsed),
      redeemedAtIso:
        typeof payload.redeemedAt === 'string' ? payload.redeemedAt : undefined,
    };
  } catch {
    return null;
  }
}

export async function checkLoyaltyTokenStatus(
  rawToken: string,
  currentUid?: string
): Promise<LoyaltyTokenStatusResult> {
  const parsed = parseLoyaltyToken(rawToken);
  if (!parsed) {
    throw new LoyaltyRedemptionError(
      'INVALID_TOKEN',
      'Il codice QR scansionato non è valido.'
    );
  }

  const path = `loyalty_tokens/${parsed.token}`;
  try {
    const [snap, apiStatus] = await Promise.all([
      getDoc(doc(db, 'loyalty_tokens', parsed.token)),
      checkLoyaltyApiStatus(parsed.token),
    ]);
    if (snap.exists()) {
      const data = snap.data();
      return {
        alreadyUsed: true,
        redeemedAtIso: timestampToIso(data?.redeemedAt),
        redeemedBySameUser: Boolean(currentUid && data?.redeemedBy === currentUid),
      };
    }
    if (apiStatus?.alreadyUsed) {
      return {
        alreadyUsed: true,
        redeemedAtIso: apiStatus.redeemedAtIso,
        redeemedBySameUser: false,
      };
    }
    return { alreadyUsed: false };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchMyLoyaltyAccount(
  uid: string
): Promise<LoyaltyAccountRecord | null> {
  const path = `loyalty_accounts/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'loyalty_accounts', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      uid: String(data.uid || uid),
      email: typeof data.email === 'string' ? data.email : undefined,
      displayName:
        typeof data.displayName === 'string' ? data.displayName : undefined,
      points: Number(data.points || 0),
      totalRedemptions: Number(data.totalRedemptions || 0),
      lastTokenId: String(data.lastTokenId || ''),
      createdAt: (data.createdAt as Timestamp) || null,
      updatedAt: (data.updatedAt as Timestamp) || null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchMyLoyaltyClaims(
  uid: string
): Promise<LoyaltyClaimRecord[]> {
  const path = `loyalty_accounts/${uid}/claims`;
  try {
    const q = query(
      collection(db, 'loyalty_accounts', uid, 'claims'),
      orderBy('redeemedAt', 'desc'),
      limit(50)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        tokenId: String(data.tokenId || docSnap.id),
        sourceType:
          data.sourceType === 'scontrino' ? 'scontrino' : 'comanda',
        docNumber: String(data.docNumber || docSnap.id),
        totalEur: Number(data.totalEur || 0),
        points: Number(data.points || 0),
        redeemedAtIso: timestampToIso(data.redeemedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function redeemLoyaltyToken(
  user: User,
  rawToken: string,
  docNumberOverride?: string
): Promise<{
  pointsAwarded: number;
  newBalance: number;
  claim: LoyaltyClaimRecord;
}> {
  const parsed = parseLoyaltyToken(rawToken);
  if (!parsed) {
    throw new LoyaltyRedemptionError(
      'INVALID_TOKEN',
      'Codice QR punti non valido o scaduto.'
    );
  }

  if (!user.emailVerified) {
    throw new LoyaltyRedemptionError(
      'UNVERIFIED_EMAIL',
      'Verifica la tua email Google prima di riscattare i punti.'
    );
  }

  const [voidCheck, apiStatus] = await Promise.all([
    checkLoyaltyTokenVoidedInSupabase(parsed),
    checkLoyaltyApiStatus(parsed.token),
  ]);
  if (voidCheck.voided) {
    throw new LoyaltyRedemptionError(
      'DOCUMENT_VOIDED',
      voidCheck.reason || 'Questo documento è stato annullato.'
    );
  }
  if (apiStatus?.alreadyUsed) {
    throw new LoyaltyRedemptionError(
      'ALREADY_USED',
      'Questo QR Code è già stato utilizzato da un’app esterna: ogni buono assegna punti una sola volta.'
    );
  }

  const fallbackSuffix = parsed.token.split('-')[4]?.slice(0, 8).toUpperCase() || 'QR';
  const resolvedDocNumber = (
    docNumberOverride?.trim() ||
    voidCheck.docNumber ||
    fallbackSuffix
  ).slice(0, 40);

  const sanitizedEmail = user.email ? user.email.trim().slice(0, 160) : '';
  const sanitizedDisplayName = user.displayName
    ? user.displayName.trim().slice(0, 120)
    : '';

  const tokenRef = doc(db, 'loyalty_tokens', parsed.token);
  const accountRef = doc(db, 'loyalty_accounts', user.uid);
  const claimRef = doc(db, 'loyalty_accounts', user.uid, 'claims', parsed.token);

  try {
    const newBalance = await runTransaction(db, async (tx) => {
      // Execute all reads before any writes
      const tokenSnap = await tx.get(tokenRef);
      const accountSnap = await tx.get(accountRef);

      if (tokenSnap.exists()) {
        throw new LoyaltyRedemptionError(
          'ALREADY_USED',
          'Questo QR Code è già stato utilizzato: ogni buono assegna punti una sola volta.'
        );
      }

      tx.set(tokenRef, {
        tokenId: parsed.token,
        sourceType: parsed.sourceType,
        docNumber: resolvedDocNumber,
        totalEur: parsed.totalEur,
        points: parsed.points,
        status: 'redeemed',
        redeemedBy: user.uid,
        redeemedAt: serverTimestamp(),
      });

      tx.set(claimRef, {
        tokenId: parsed.token,
        sourceType: parsed.sourceType,
        docNumber: resolvedDocNumber,
        totalEur: parsed.totalEur,
        points: parsed.points,
        redeemedAt: serverTimestamp(),
      });

      if (!accountSnap.exists()) {
        tx.set(accountRef, {
          uid: user.uid,
          ...(sanitizedEmail ? { email: sanitizedEmail } : {}),
          ...(sanitizedDisplayName ? { displayName: sanitizedDisplayName } : {}),
          points: parsed.points,
          totalRedemptions: 1,
          lastTokenId: parsed.token,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return parsed.points;
      }

      const existing = accountSnap.data();
      const prevPoints = Number(existing?.points || 0);
      const prevRedemptions = Number(existing?.totalRedemptions || 0);
      const updatedPoints = prevPoints + parsed.points;

      tx.update(accountRef, {
        points: updatedPoints,
        totalRedemptions: prevRedemptions + 1,
        lastTokenId: parsed.token,
        updatedAt: serverTimestamp(),
        ...(sanitizedEmail ? { email: sanitizedEmail } : {}),
        ...(sanitizedDisplayName ? { displayName: sanitizedDisplayName } : {}),
      });

      return updatedPoints;
    });

    if (typeof window !== 'undefined' && typeof fetch !== 'undefined') {
      void fetch('/api/loyalty/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: parsed.token,
          customerId: user.uid,
          customerEmail: sanitizedEmail || undefined,
          externalApp: 'internal-pos',
        }),
        keepalive: true,
      }).catch(() => undefined);
    }

    return {
      pointsAwarded: parsed.points,
      newBalance,
      claim: {
        tokenId: parsed.token,
        sourceType: parsed.sourceType,
        docNumber: resolvedDocNumber,
        totalEur: parsed.totalEur,
        points: parsed.points,
        redeemedAtIso: new Date().toISOString(),
      },
    };
  } catch (error) {
    if (error instanceof LoyaltyRedemptionError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `loyalty_tokens/${parsed.token}`);
  }
}
