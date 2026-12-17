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
import type { LoyaltyQrConfig, LoyaltyQrTargetMode } from '../types/pos';
import { roundCurrency } from '../utils/posCalculations';

export const LOYALTY_THRESHOLD_EUR = 20;
export const LOYALTY_MAX_EUR = 25000;
export const LOYALTY_MAX_POINTS = 1250;
export const LOYALTY_TOKEN_REGEX = /^M1-[sc]-[0-9]+-[0-9]+-[a-z0-9]{8,24}$/;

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
  if (rounded <= LOYALTY_THRESHOLD_EUR) return 0;
  return Math.min(
    LOYALTY_MAX_POINTS,
    Math.max(1, Math.floor((rounded + 0.0001) / LOYALTY_THRESHOLD_EUR))
  );
}

function generateRandomLowerAlnum(length: number = 10): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i += 1) {
      result += alphabet[bytes[i] % alphabet.length];
    }
    return result;
  }
  for (let i = 0; i < length; i += 1) {
    result += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return result;
}

export function generateLoyaltyToken(
  sourceType: LoyaltySourceType,
  totalEur: number
): GeneratedLoyaltyToken | null {
  const rounded = roundCurrency(Number.isFinite(totalEur) ? totalEur : 0);
  if (rounded <= LOYALTY_THRESHOLD_EUR || rounded > LOYALTY_MAX_EUR) {
    return null;
  }
  const points = calculateLoyaltyPoints(rounded);
  if (points < 1) return null;

  const totalCents = Math.round(rounded * 100);
  const typeCode = sourceType === 'scontrino' ? 's' : 'c';
  const suffix = generateRandomLowerAlnum(10);
  const token = `M1-${typeCode}-${points}-${totalCents}-${suffix}`;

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
  if (points < 1 || rounded <= LOYALTY_THRESHOLD_EUR) {
    return { token: undefined, points: 0 };
  }

  if (existingToken) {
    const parsedExisting = parseLoyaltyToken(existingToken);
    if (
      parsedExisting &&
      parsedExisting.sourceType === sourceType &&
      parsedExisting.points === points &&
      Math.abs(parsedExisting.totalEur - rounded) <= 0.01
    ) {
      return { token: parsedExisting.token, points: parsedExisting.points };
    }
  }

  const minted = generateLoyaltyToken(sourceType, rounded);
  if (!minted) return { token: undefined, points: 0 };
  return { token: minted.token, points: minted.points };
}

export function extractLoyaltyTokenFromInput(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (LOYALTY_TOKEN_REGEX.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsedUrl = new URL(trimmed);
    const paramToken = parsedUrl.searchParams.get('loyalty')?.trim();
    if (paramToken && LOYALTY_TOKEN_REGEX.test(paramToken)) {
      return paramToken;
    }
  } catch {
    const queryMatch = /[?&]loyalty=([^&#\s]+)/i.exec(trimmed);
    if (queryMatch?.[1]) {
      const decoded = decodeURIComponent(queryMatch[1]).trim();
      if (LOYALTY_TOKEN_REGEX.test(decoded)) {
        return decoded;
      }
    }
  }

  const embeddedMatch = /(M1-[sc]-[0-9]+-[0-9]+-[a-z0-9]{8,24})/.exec(trimmed);
  return embeddedMatch ? embeddedMatch[1] : null;
}

export function parseLoyaltyToken(rawInput: string): ParsedLoyaltyToken | null {
  const token = extractLoyaltyTokenFromInput(rawInput);
  if (!token || !LOYALTY_TOKEN_REGEX.test(token)) return null;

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
    totalCents <= 2000 ||
    totalCents > LOYALTY_MAX_EUR * 100
  ) {
    return null;
  }

  const totalEur = roundCurrency(totalCents / 100);
  if (totalEur <= LOYALTY_THRESHOLD_EUR) return null;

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

export const DEFAULT_LOYALTY_QR_CONFIG: LoyaltyQrConfig = {
  mode: 'external-url',
  externalAppUrl: '',
  queryParamName: 'loyalty',
  customTemplate: '',
};

export function loadStoredLoyaltyQrConfig(): LoyaltyQrConfig {
  if (typeof window === 'undefined') return DEFAULT_LOYALTY_QR_CONFIG;
  try {
    const raw = window.localStorage.getItem(STORE_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_LOYALTY_QR_CONFIG;
    const parsed = JSON.parse(raw) as { loyaltyQr?: Partial<LoyaltyQrConfig> };
    const cfg = parsed?.loyaltyQr;
    if (!cfg || typeof cfg !== 'object') return DEFAULT_LOYALTY_QR_CONFIG;
    const validModes: LoyaltyQrTargetMode[] = [
      'external-url',
      'custom-template',
      'token-only',
      'json',
    ];
    const mode = validModes.includes(cfg.mode as LoyaltyQrTargetMode)
      ? (cfg.mode as LoyaltyQrTargetMode)
      : DEFAULT_LOYALTY_QR_CONFIG.mode;
    return {
      mode,
      externalAppUrl:
        typeof cfg.externalAppUrl === 'string' ? cfg.externalAppUrl : '',
      queryParamName:
        typeof cfg.queryParamName === 'string' && cfg.queryParamName.trim()
          ? cfg.queryParamName.trim()
          : 'loyalty',
      customTemplate:
        typeof cfg.customTemplate === 'string' ? cfg.customTemplate : '',
    };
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
  const cleanUrl = rawUrl.trim();
  const cleanParam = paramName.trim() || 'loyalty';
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
  const config = overrideConfig ?? loadStoredLoyaltyQrConfig();
  const parsed = parseLoyaltyToken(token);

  if (config.mode === 'token-only') {
    return token;
  }

  if (config.mode === 'json') {
    return JSON.stringify({
      token,
      points: parsed?.points ?? 0,
      total: parsed?.totalEur ?? 0,
      source: parsed?.sourceType ?? 'scontrino',
      singleUse: true,
    });
  }

  if (config.mode === 'custom-template') {
    const tpl = (config.customTemplate || config.externalAppUrl || '').trim();
    if (!tpl) {
      return token;
    }
    if (/\{(token|points|punti|total|totale|totalCents|source)\}/i.test(tpl)) {
      return applyLoyaltyTemplate(tpl, token, parsed);
    }
    return appendQueryParamToUrl(
      tpl,
      config.queryParamName || 'loyalty',
      token
    );
  }

  const extUrl = (config.externalAppUrl || '').trim();
  if (!extUrl) {
    return token;
  }
  if (/\{(token|points|punti|total|totale|totalCents|source)\}/i.test(extUrl)) {
    return applyLoyaltyTemplate(extUrl, token, parsed);
  }
  return appendQueryParamToUrl(
    extUrl,
    config.queryParamName || 'loyalty',
    token
  );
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
