import 'dotenv/config';
import express, { type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  CashSessionError,
  closeCashSession,
  getCashSessionState,
  openCashSession,
  recordCashMovement,
  voidReceiptMovement,
} from './src/db/cashSessions.ts';
import { type AuthRequest, requireAuth } from './src/middleware/auth.ts';
import { isSupabaseConfigured, supabase } from './src/lib/supabase.ts';
import type { CashMovementType, PaymentMethod } from './src/types/pos.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VALID_MOVEMENT_TYPES = new Set<CashMovementType>([
  'vendita',
  'entrata',
  'uscita',
]);

const VALID_PAYMENT_METHODS = new Set<PaymentMethod>([
  'Contanti',
  'Carta / POS',
  'Carta di Credito',
]);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface ChatHistoryTurn {
  role: 'user' | 'model';
  text: string;
}

interface MenuContextItem {
  name: string;
  category: string;
  price: number;
  priceUnit?: 'pz' | 'kg';
  variants?: { label: string; price: number }[];
  description: string;
  allergens: string[];
}

interface ChatRequestBody {
  message?: string;
  history?: ChatHistoryTurn[];
  menuContext?: MenuContextItem[];
  highThinking?: boolean;
}

interface ScaleOcrLine {
  label: string;
  unit: 'pz' | 'kg';
  quantity: number;
  grams: number;
  unitPrice: number;
  lineTotal: number;
}

interface ScaleOcrResponsePayload {
  receiptTotal: number;
  barcode: string;
  operatorInfo: string;
  lines: ScaleOcrLine[];
}

const ALLOWED_OCR_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

function handleRouteError(res: Response, error: unknown, fallbackMessage: string) {
  if (error instanceof CashSessionError) {
    return res.status(error.statusCode).json({ error: error.message });
  }
  console.error(fallbackMessage, error);
  const message =
    error instanceof Error && error.message ? error.message : fallbackMessage;
  return res.status(500).json({ error: message });
}

function isAllowedLanPrinterHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase();
  if (!host) return false;
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4Match) return false;
  const octets = ipv4Match.slice(1).map((n) => Number(n));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = octets;
  if (a === 192 && b === 168) return true;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function validateLanPrinterTarget(
  rawIp: unknown,
  rawPort: unknown
): { host: string; port: number } {
  const host = typeof rawIp === 'string' ? rawIp.trim() : '';
  if (!isAllowedLanPrinterHost(host)) {
    throw new CashSessionError(
      'Indirizzo IP stampante non valido. Inserisci un IP locale della rete LAN (es. 192.168.16.95).',
      400
    );
  }
  const parsedPort =
    rawPort === undefined || rawPort === null || rawPort === ''
      ? 9100
      : Number(rawPort);
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    throw new CashSessionError('Porta TCP stampante non valida (es. 9100).', 400);
  }
  return { host, port: parsedPort };
}

function parseCustomRtTarget(rawIp: unknown): { host: string; port: number } {
  const cleaned = typeof rawIp === 'string'
    ? rawIp.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '')
    : '';
  const colonIdx = cleaned.lastIndexOf(':');
  const host = colonIdx > 0 ? cleaned.slice(0, colonIdx).trim() : cleaned;
  const port = colonIdx > 0 ? Number(cleaned.slice(colonIdx + 1)) : 80;
  if (!isAllowedLanPrinterHost(host)) {
    throw new CashSessionError(
      'Indirizzo IP Custom Q3X-F RT non valido. Inserisci un IP locale LAN (es. 192.168.1.103).',
      400
    );
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new CashSessionError('Porta HTTP stampante RT non valida.', 400);
  }
  return { host, port };
}

function md5Hex(input: string): string {
  return crypto.createHash('md5').update(input, 'utf-8').digest('hex');
}

function parseDigestChallenge(headerValue: string): Record<string, string> {
  const params: Record<string, string> = {};
  const stripped = headerValue.replace(/^Digest\s+/i, '');
  const regex = /([a-zA-Z0-9_-]+)=(?:"([^"]*)"|([^\s,]*))/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(stripped)) !== null) {
    params[match[1].toLowerCase()] = match[2] !== undefined ? match[2] : match[3] || '';
  }
  return params;
}

function buildDigestAuthorizationHeader(
  method: string,
  uri: string,
  username: string,
  password: string,
  wwwAuthenticateHeader: string
): string | null {
  const params = parseDigestChallenge(wwwAuthenticateHeader);
  if (!params.realm || !params.nonce) return null;
  const algorithm = (params.algorithm || 'MD5').toUpperCase();
  const cnonce = crypto.randomBytes(8).toString('hex');
  const nc = '00000001';

  let ha1 = md5Hex(`${username}:${params.realm}:${password}`);
  if (algorithm === 'MD5-SESS') {
    ha1 = md5Hex(`${ha1}:${params.nonce}:${cnonce}`);
  }
  const ha2 = md5Hex(`${method}:${uri}`);

  const qopList = (params.qop || '')
    .split(',')
    .map((q) => q.trim().toLowerCase())
    .filter(Boolean);
  const selectedQop = qopList.includes('auth') ? 'auth' : '';

  const responseDigest = selectedQop
    ? md5Hex(`${ha1}:${params.nonce}:${nc}:${cnonce}:${selectedQop}:${ha2}`)
    : md5Hex(`${ha1}:${params.nonce}:${ha2}`);

  const parts = [
    `username="${username}"`,
    `realm="${params.realm}"`,
    `nonce="${params.nonce}"`,
    `uri="${uri}"`,
    `response="${responseDigest}"`,
  ];
  if (params.algorithm) parts.push(`algorithm=${params.algorithm}`);
  if (params.opaque) parts.push(`opaque="${params.opaque}"`);
  if (selectedQop) {
    parts.push(`qop=${selectedQop}`);
    parts.push(`nc=${nc}`);
    parts.push(`cnonce="${cnonce}"`);
  }
  return `Digest ${parts.join(', ')}`;
}

function postXmlSingleHttpRequest(
  host: string,
  port: number,
  pathName: string,
  xmlPayload: string,
  authorizationHeader?: string,
  timeoutMs: number = 9000
): Promise<{ statusCode: number; body: string; wwwAuthenticate?: string }> {
  return new Promise((resolve, reject) => {
    const payloadBuffer = Buffer.from(xmlPayload, 'utf-8');
    const headers: Record<string, string | number> = {
      'Content-Type': 'text/xml; charset=utf-8',
      'Content-Length': payloadBuffer.length,
      Connection: 'close',
    };
    if (authorizationHeader) {
      headers.Authorization = authorizationHeader;
    }

    const req = http.request(
      {
        host,
        port,
        path: pathName,
        method: 'POST',
        headers,
      },
      (resp) => {
        const chunks: Buffer[] = [];
        resp.on('data', (chunk) =>
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        );
        resp.on('end', () => {
          const rawAuth = resp.headers['www-authenticate'];
          const wwwAuthenticate = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
          resolve({
            statusCode: resp.statusCode || 200,
            body: Buffer.concat(chunks).toString('utf-8'),
            wwwAuthenticate,
          });
        });
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(
        new Error(
          `Timeout connessione HTTP verso http://${host}:${port}${pathName} (${timeoutMs}ms).`
        )
      );
    });
    req.on('error', (err) => reject(err));
    req.write(payloadBuffer);
    req.end();
  });
}

async function postXmlOverHttp(
  host: string,
  port: number,
  pathName: string,
  xmlPayload: string,
  auth?: { username?: string; password?: string },
  timeoutMs: number = 9000
): Promise<{ statusCode: number; body: string }> {
  const firstRes = await postXmlSingleHttpRequest(
    host,
    port,
    pathName,
    xmlPayload,
    undefined,
    timeoutMs
  );

  const username = (auth?.username || '').trim();
  const password = auth?.password ?? '';
  if (firstRes.statusCode !== 401 || (!username && !password)) {
    return { statusCode: firstRes.statusCode, body: firstRes.body };
  }

  const challenge = firstRes.wwwAuthenticate || '';
  let authHeader: string | null = null;
  if (/^Digest\s+/i.test(challenge)) {
    authHeader = buildDigestAuthorizationHeader(
      'POST',
      pathName,
      username,
      password,
      challenge
    );
  }
  if (!authHeader) {
    authHeader = `Basic ${Buffer.from(`${username}:${password}`, 'utf-8').toString('base64')}`;
  }

  const retryRes = await postXmlSingleHttpRequest(
    host,
    port,
    pathName,
    xmlPayload,
    authHeader,
    timeoutMs
  );
  return { statusCode: retryRes.statusCode, body: retryRes.body };
}

function testLanTcpPrinter(
  host: string,
  port: number,
  timeoutMs: number = 3500
): Promise<{ latencyMs: number }> {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const socket = net.createConnection({ host, port });
    let settled = false;

    const cleanup = (destroySocket: boolean) => {
      socket.removeAllListeners();
      if (destroySocket && !socket.destroyed) {
        socket.destroy();
      }
    };

    socket.setTimeout(timeoutMs);

    socket.once('connect', () => {
      if (settled) return;
      settled = true;
      const latencyMs = Date.now() - startedAt;
      cleanup(false);
      socket.end();
      resolve({ latencyMs });
    });

    socket.once('timeout', () => {
      if (settled) return;
      settled = true;
      cleanup(true);
      reject(
        new Error(
          `Timeout connessione TCP a ${host}:${port} (${timeoutMs}ms). Verifica che la Custom P3L sia accesa sulla stessa rete LAN.`
        )
      );
    });

    socket.once('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup(true);
      reject(err);
    });
  });
}

function sendRawTcpToPrinter(
  host: string,
  port: number,
  payload: Buffer,
  timeoutMs: number = 5000
): Promise<{ bytesSent: number }> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let settled = false;

    const cleanup = (destroySocket: boolean) => {
      socket.removeAllListeners();
      if (destroySocket && !socket.destroyed) {
        socket.destroy();
      }
    };

    socket.setTimeout(timeoutMs);

    socket.once('connect', () => {
      socket.write(payload, (writeErr) => {
        if (settled) return;
        if (writeErr) {
          settled = true;
          cleanup(true);
          reject(writeErr);
          return;
        }
        socket.end(() => {
          if (settled) return;
          settled = true;
          cleanup(false);
          resolve({ bytesSent: payload.length });
        });
      });
    });

    socket.once('timeout', () => {
      if (settled) return;
      settled = true;
      cleanup(true);
      reject(
        new Error(
          `Timeout invio stampa a ${host}:${port} (${timeoutMs}ms). Stampante Custom P3L non raggiungibile dal server.`
        )
      );
    });

    socket.once('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup(true);
      reject(err);
    });
  });
}

async function createServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=*');
    next();
  });

  app.use(express.json({ limit: '6mb' }));

  // --- Listino Pizzeria: Chef AI Chat ---
  app.post('/api/chat', async (req, res) => {
    try {
      const body = (req.body || {}) as ChatRequestBody;
      const userMessage = typeof body.message === 'string' ? body.message.trim() : '';

      if (!userMessage) {
        res.status(400).json({ error: 'Inserisci un messaggio valido per iniziare.' });
        return;
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.status(500).json({
          error: 'Chiave API Gemini non configurata nel pannello Settings > Secrets.',
        });
        return;
      }

      const menuSummary =
        Array.isArray(body.menuContext) && body.menuContext.length > 0
          ? body.menuContext
              .map((item) => {
                const priceLabel =
                  item.variants && item.variants.length > 0
                    ? item.variants.map((v) => `${v.label} €${v.price.toFixed(2)}`).join(' / ')
                    : item.priceUnit === 'kg'
                      ? `€${item.price.toFixed(2)}/kg (a partire da 250 g e multipli)`
                      : `€${item.price.toFixed(2)}`;
                return `- ${item.name} (${item.category}, ${priceLabel}): ${item.description} [Allergeni: ${
                  item.allergens.length > 0 ? item.allergens.join(', ') : 'Nessuno'
                }]`;
              })
              .join('\n')
          : 'Menu classico di pizzeria italiana con fritti, panzerotti e pizze.';

      const systemInstruction = `Sei Marco, il Maestro Fornaio e Pizzaiolo digitale di "Panificio Morrone Cosimo" (Via delle Sirene, 74020 Torre Ovo — Telefono e WhatsApp: 3287212060).
Rispondi sempre in italiano naturale, cordiale, competente e conciso (massimo 120-180 parole salvo richieste complesse di menu di gruppo). Il servizio è al Tavolo oppure d'Asporto (non si effettua consegna a domicilio), con scelta obbligatoria dell'orario di prenotazione a intervalli di 15 minuti (fino a 20 panzerotti e 5 pizze per fascia da 15 minuti) e numero di telefono obbligatorio.
Aiuta i clienti a:
1. Scegliere pizze, panzerotti e fritti dal menu reale del locale.
2. Gestire allergie e intolleranze (es. opzioni senza lattosio con Marinara, Panzerotto Rosso o aggiunta Mozzarella senza lattosio +1,50€, evitando glutine se necessario). Nota: per le pizze è disponibile solo Impasto Classico (incluso).
3. Suggerire personalizzazioni:
   - Pizze (rimozione ingredienti di base oppure extra: MOZZARELLA DI BUFALA +2,00€, MOZZARELLA SENZA LATTOSIO +1,50€, OLIVE +1,00€, FUNGHI CHAMPIGNON FRESCHI +1,00€, TONNO +1,50€, CIPOLLA +0,50€, PROSCIUTTO COTTO +1,50€, PROSCIUTTO CRUDO +2,00€, ALICI +1,50€, CAPPERI +0,50€, ORIGANO +0,50€, SALAME DOLCE +1,50€, SALAME PICCANTE +1,50€).
   - Panzerotti (aggiunte +0,50€ ciascuna: MORTADELLA, SALAME DOLCE, SALAME PICCANTE, PROSCIUTTO COTTO) e Patatine fritte (Piccola €3,00 / Grande €5,00): prenotabili dalle 19:00 alle 23:00 direttamente senza chiamata obbligatoria, con limite massimo di 20 panzerotti ogni 15 minuti.
   - Fritti al peso (Polpette di carne €25/kg, Crocchette di patate €15/kg, Supplì di riso €15/kg in porzioni a partire da 250 g e multipli di 250 g).
   - Teglie Focaccia 40x60 cm (Rossa €18, Barese €20, Margherita €22, Capricciosa €25, Diavola €25, Wurstel e Patatine €25), ordinabili intere o miste in due varianti (1/2 + 1/2), prenotabili dal giorno successivo.
   - Focaccia Ripiena in teglia (Teglia Prosciutto e Mozzarella €25, Teglia Cipolla e Olive €25), prenotabili dal giorno successivo.
4. Consigliare combinazioni per tavolate o gruppi con gusti misti.

Regole rigorose:
- Usa esclusivamente i piatti presenti nel menu attuale riportato qui sotto.
- Specifica sempre eventuali allergeni rilevanti quando consigli un piatto a chi ha intolleranze.
- Non inventare prezzi diversi da quelli del menu.

Menu attuale disponibile oggi:
${menuSummary}`;

      const useHighThinking = Boolean(body.highThinking);
      const selectedModel = useHighThinking ? 'gemini-4-hydrogen' : 'gemini-3.1-flash-lite';

      const sdkHistory = Array.isArray(body.history)
        ? body.history
            .filter(
              (turn) =>
                (turn.role === 'user' || turn.role === 'model') &&
                typeof turn.text === 'string' &&
                turn.text.trim().length > 0
            )
            .slice(-16)
            .map((turn) => ({
              role: turn.role,
              parts: [{ text: turn.text }],
            }))
        : [];

      const chat = ai.chats.create({
        model: selectedModel,
        history: sdkHistory,
        config: {
          systemInstruction,
          thinkingConfig: {
            thinkingLevel: useHighThinking ? ThinkingLevel.HIGH : ThinkingLevel.MINIMAL,
          },
        },
      });

      const response = await chat.sendMessage({ message: userMessage });
      const replyText = response.text?.trim();

      if (!replyText) {
        res.status(502).json({ error: 'Nessuna risposta ricevuta dal modello AI. Riprova.' });
        return;
      }

      res.json({
        reply: replyText,
        modelUsed: selectedModel,
        highThinking: useHighThinking,
      });
    } catch (error: unknown) {
      const errObj = error as { status?: number; message?: string };
      const status = typeof errObj?.status === 'number' ? errObj.status : 500;
      const rawMessage = errObj?.message || 'Errore nella comunicazione con Gemini.';

      if (status === 403 || rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('API_KEY_INVALID')) {
        res.status(403).json({
          error: 'Chiave API Gemini non valida o mancante. Controlla Settings > Secrets.',
        });
        return;
      }

      if (status === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: 'Quota API temporaneamente esaurita. Riprova tra qualche istante.',
        });
        return;
      }

      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: rawMessage,
      });
    }
  });

  // --- Punto Cassa POS: Lettura OCR Righe Scontrino Bilancia ---
  app.post('/api/bilancia/leggi-scontrino', async (req, res) => {
    try {
      const rawImage =
        typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
      const rawMime =
        typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';

      if (!rawImage) {
        return res.status(400).json({
          error: 'Immagine dello scontrino mancante. Scatta o carica una foto leggibile.',
        });
      }

      let mimeType = rawMime || 'image/jpeg';
      let base64Data = rawImage;
      const dataUrlMatch = rawImage.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
      if (dataUrlMatch) {
        mimeType = dataUrlMatch[1].toLowerCase();
        base64Data = dataUrlMatch[2];
      }

      if (mimeType === 'image/jpg') {
        mimeType = 'image/jpeg';
      }
      if (!ALLOWED_OCR_MIME_TYPES.has(mimeType)) {
        return res.status(400).json({
          error: 'Formato immagine non supportato. Usa JPG, PNG o WebP.',
        });
      }

      base64Data = base64Data.replace(/\s+/g, '');
      if (base64Data.length < 64) {
        return res.status(400).json({
          error: 'Immagine non valida o vuota.',
        });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(500).json({
          error: 'Chiave API Gemini non configurata nel pannello Settings > Secrets.',
        });
      }

      const prompt = `Analizza questa foto di uno scontrino di bilancia commerciale italiana (es. bilancia da panificio, gastronomia, salumeria o banco alimentari) ed estrai TUTTE le singole righe di vendita stampate.

Regole precise per il parsing:
1. Righe a PEZZO / PREZZO FISSO (es. "4,00 x 1 = 4,00" oppure "2,50 x 2 = 5,00" o "3,00  1  3,00"):
   - unit: "pz"
   - quantity: numero intero dei pezzi (es. 1 o 2; default 1 se non indicato)
   - grams: 0
   - unitPrice: prezzo unitario singolo pezzo in euro (es. 4.00)
   - lineTotal: totale della riga in euro (es. 4.00)
2. Righe a PESO (es. colonna "kg  €/kg  €" con "0,122  1,00  0,12" oppure "0,450 kg x 12,00 €/kg = 5,40"):
   - unit: "kg"
   - grams: peso convertito in GRAMMI interi (es. "0,122" kg -> 122 grammi; "1,250" kg -> 1250 grammi)
   - quantity: 1
   - unitPrice: prezzo al kg in €/kg (es. 1.00)
   - lineTotal: importo totale della riga in euro (es. 0.12)
3. Nome articolo ("label"):
   - Se sulla riga o subito sopra compare il nome del prodotto stampato (es. "PANE CASARECCIO", "FOCACCIA", "PROSCIUTTO"), usa quel nome pulito in italiano.
   - Se la bilancia NON stampa il nome ma solo peso/prezzo (come "4,00 x 1 = 4,00" o "0,122  1,00  0,12"), assegna un nome chiaro e conciso come "Articolo Banco (pz)" o "Articolo Banco (peso)" oppure "Voce Bilancia 1", "Voce Bilancia 2".
4. Totale scontrino ("receiptTotal"):
   - Leggi il totale finale stampato dopo "TOTALE €" (es. "NC 2 TOTALE € 4,12" -> 4.12). Se non leggibile, usa 0.
5. "barcode": eventuali cifre del codice a barre stampate sotto (solo cifre, es. "2000000004129"), altrimenti "".
6. "operatorInfo": eventuale riga operatore/banco (es. "OPERATORE: 4 BANCO 0"), altrimenti "".
7. Non inventare righe non presenti nella foto. Converti sempre le virgole decimali italiane in numeri JSON con il punto.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType,
                  data: base64Data,
                },
              },
            ],
          },
        ],
        config: {
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              receiptTotal: { type: Type.NUMBER },
              barcode: { type: Type.STRING },
              operatorInfo: { type: Type.STRING },
              lines: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    unit: { type: Type.STRING },
                    quantity: { type: Type.INTEGER },
                    grams: { type: Type.INTEGER },
                    unitPrice: { type: Type.NUMBER },
                    lineTotal: { type: Type.NUMBER },
                  },
                  required: ['label', 'unit', 'quantity', 'grams', 'unitPrice', 'lineTotal'],
                },
              },
            },
            required: ['receiptTotal', 'barcode', 'operatorInfo', 'lines'],
          },
        },
      });

      const rawText = response.text?.trim();
      if (!rawText) {
        return res.status(502).json({
          error: 'Nessuna risposta ricevuta dal servizio OCR Gemini. Riprova con una foto più nitida.',
        });
      }

      let parsed: Partial<ScaleOcrResponsePayload>;
      try {
        parsed = JSON.parse(rawText) as Partial<ScaleOcrResponsePayload>;
      } catch {
        return res.status(502).json({
          error: 'Risposta OCR non interpretabile. Riprova inquadrando meglio lo scontrino.',
        });
      }

      const rawLines = Array.isArray(parsed.lines) ? parsed.lines : [];
      const sanitizedLines: ScaleOcrLine[] = rawLines
        .map((row, idx): ScaleOcrLine | null => {
          const unit: 'pz' | 'kg' = row?.unit === 'kg' ? 'kg' : 'pz';
          const unitPrice =
            typeof row?.unitPrice === 'number' && Number.isFinite(row.unitPrice)
              ? Math.max(0, Math.round(row.unitPrice * 100) / 100)
              : 0;
          const lineTotal =
            typeof row?.lineTotal === 'number' && Number.isFinite(row.lineTotal)
              ? Math.max(0, Math.round(row.lineTotal * 100) / 100)
              : 0;
          const grams =
            unit === 'kg'
              ? Math.max(
                  1,
                  Math.round(
                    typeof row?.grams === 'number' && Number.isFinite(row.grams)
                      ? row.grams
                      : 0
                  )
                )
              : 0;
          const quantity =
            unit === 'pz'
              ? Math.max(
                  1,
                  Math.round(
                    typeof row?.quantity === 'number' && Number.isFinite(row.quantity)
                      ? row.quantity
                      : 1
                  )
                )
              : 1;

          const effectiveTotal =
            lineTotal > 0
              ? lineTotal
              : unit === 'kg'
                ? Math.round(((unitPrice * grams) / 1000) * 100) / 100
                : Math.round(unitPrice * quantity * 100) / 100;

          if (effectiveTotal <= 0 && unitPrice <= 0) {
            return null;
          }

          const rawLabel = typeof row?.label === 'string' ? row.label.trim() : '';
          const fallbackLabel =
            unit === 'kg'
              ? `Articolo Bilancia ${idx + 1} (peso)`
              : `Articolo Bilancia ${idx + 1}`;

          return {
            label: rawLabel || fallbackLabel,
            unit,
            quantity,
            grams,
            unitPrice:
              unitPrice > 0
                ? unitPrice
                : unit === 'pz'
                  ? Math.round((effectiveTotal / quantity) * 100) / 100
                  : Math.round((effectiveTotal / (grams / 1000)) * 100) / 100,
            lineTotal: effectiveTotal,
          };
        })
        .filter((item): item is ScaleOcrLine => item !== null);

      const receiptTotal =
        typeof parsed.receiptTotal === 'number' && Number.isFinite(parsed.receiptTotal)
          ? Math.max(0, Math.round(parsed.receiptTotal * 100) / 100)
          : 0;

      const barcodeDigits =
        typeof parsed.barcode === 'string'
          ? parsed.barcode.replace(/\D+/g, '')
          : '';

      const operatorInfo =
        typeof parsed.operatorInfo === 'string' ? parsed.operatorInfo.trim() : '';

      return res.json({
        receiptTotal,
        barcode: barcodeDigits,
        operatorInfo,
        lines: sanitizedLines,
      });
    } catch (error: unknown) {
      const errObj = error as { status?: number; message?: string };
      const status = typeof errObj?.status === 'number' ? errObj.status : 500;
      const rawMessage = errObj?.message || 'Errore durante la lettura OCR dello scontrino.';

      if (status === 403 || rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('API_KEY_INVALID')) {
        return res.status(403).json({
          error: 'Chiave API Gemini non valida o mancante. Controlla Settings > Secrets.',
        });
      }

      if (status === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
        return res.status(429).json({
          error: 'Quota API temporaneamente esaurita. Riprova tra qualche istante.',
        });
      }

      return res.status(status >= 400 && status < 600 ? status : 500).json({
        error: rawMessage,
      });
    }
  });

  // --- Punto Cassa POS: Sessioni & Movimenti (PostgreSQL + Drizzle + Firebase Auth) ---
  app.get('/api/cassa/stato', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const state = await getCashSessionState(uid);
      return res.json(state);
    } catch (error) {
      return handleRouteError(
        res,
        error,
        'Errore nel recupero dello stato di cassa.'
      );
    }
  });

  app.post('/api/cassa/apri', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const rawFondo = req.body?.fondoIniziale;
      const fondoIniziale =
        typeof rawFondo === 'number' ? rawFondo : Number(rawFondo);

      if (!Number.isFinite(fondoIniziale) || fondoIniziale < 0) {
        return res.status(400).json({
          error: 'Inserisci un fondo iniziale valido (maggiore o uguale a 0).',
        });
      }

      const state = await openCashSession(uid, fondoIniziale);
      return res.status(201).json(state);
    } catch (error) {
      return handleRouteError(
        res,
        error,
        "Errore durante l'apertura della cassa."
      );
    }
  });

  app.post(
    '/api/cassa/movimenti',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const uid = req.user!.uid;
        const body = req.body ?? {};
        const tipo = body.tipo as CashMovementType;
        const metodoPagamento = body.metodoPagamento as PaymentMethod;
        const importo =
          typeof body.importo === 'number'
            ? body.importo
            : Number(body.importo);
        const descrizione =
          typeof body.descrizione === 'string' ? body.descrizione.trim() : '';
        const sessioneId =
          body.sessioneId !== undefined && body.sessioneId !== null
            ? Number(body.sessioneId)
            : undefined;
        const riferimentoScontrino =
          typeof body.riferimentoScontrino === 'string'
            ? body.riferimentoScontrino.trim()
            : null;

        if (!VALID_MOVEMENT_TYPES.has(tipo)) {
          return res.status(400).json({ error: 'Tipo di movimento non valido.' });
        }
        if (!VALID_PAYMENT_METHODS.has(metodoPagamento)) {
          return res
            .status(400)
            .json({ error: 'Metodo di pagamento non valido.' });
        }
        if (!Number.isFinite(importo) || importo <= 0) {
          return res.status(400).json({
            error: "L'importo del movimento deve essere maggiore di zero.",
          });
        }
        if (!descrizione) {
          return res.status(400).json({
            error: 'La descrizione del movimento è obbligatoria.',
          });
        }
        if (
          sessioneId !== undefined &&
          (!Number.isInteger(sessioneId) || sessioneId <= 0)
        ) {
          return res.status(400).json({ error: 'ID sessione non valido.' });
        }

        const state = await recordCashMovement(uid, {
          sessioneId: sessioneId !== undefined ? String(sessioneId) : undefined,
          tipo,
          metodoPagamento,
          importo,
          descrizione,
          riferimentoScontrino,
        });

        return res.status(201).json(state);
      } catch (error) {
        return handleRouteError(
          res,
          error,
          'Errore durante il salvataggio del movimento di cassa.'
        );
      }
    }
  );

  app.post(
    '/api/cassa/annulla-scontrino',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const uid = req.user!.uid;
        const receiptId =
          typeof req.body?.receiptId === 'string'
            ? req.body.receiptId.trim()
            : '';

        if (!receiptId) {
          return res
            .status(400)
            .json({ error: 'Identificativo scontrino mancante.' });
        }

        const state = await voidReceiptMovement(uid, receiptId);
        return res.json(state);
      } catch (error) {
        return handleRouteError(
          res,
          error,
          "Errore durante la registrazione dell'annullo."
        );
      }
    }
  );

  app.post('/api/cassa/chiudi', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const body = req.body ?? {};
      const sessioneId = Number(body.sessioneId);
      const totaleContantiContati =
        typeof body.totaleContantiContati === 'number'
          ? body.totaleContantiContati
          : Number(body.totaleContantiContati);
      const noteChiusura =
        typeof body.noteChiusura === 'string' ? body.noteChiusura : null;

      if (!Number.isInteger(sessioneId) || sessioneId <= 0) {
        return res.status(400).json({ error: 'ID sessione non valido.' });
      }
      if (
        !Number.isFinite(totaleContantiContati) ||
        totaleContantiContati < 0
      ) {
        return res.status(400).json({
          error:
            'Inserisci un importo valido per i contanti contati fisicamente.',
        });
      }

      const result = await closeCashSession(
        uid,
        sessioneId,
        totaleContantiContati,
        noteChiusura
      );
      return res.json(result);
    } catch (error) {
      return handleRouteError(
        res,
        error,
        'Errore durante la chiusura della cassa.'
      );
    }
  });

  // --- Punto Cassa POS: Stampanti Custom P3L LAN TCP ---
  app.post('/api/stampanti/test-lan', async (req, res) => {
    try {
      const { host, port } = validateLanPrinterTarget(
        req.body?.ipAddress,
        req.body?.port
      );
      const result = await testLanTcpPrinter(host, port, 3500);
      return res.json({
        ok: true,
        host,
        port,
        latencyMs: result.latencyMs,
      });
    } catch (error) {
      if (error instanceof CashSessionError) {
        return res.status(error.statusCode).json({ ok: false, error: error.message });
      }
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Stampante Custom P3L non raggiungibile su rete LAN.';
      return res.status(502).json({ ok: false, error: message });
    }
  });

  app.post('/api/stampanti/comanda-lan', async (req, res) => {
    try {
      const { host, port } = validateLanPrinterTarget(
        req.body?.ipAddress,
        req.body?.port
      );
      const escPosBase64 =
        typeof req.body?.escPosBase64 === 'string'
          ? req.body.escPosBase64.trim()
          : '';
      if (!escPosBase64) {
        return res.status(400).json({
          ok: false,
          error: 'Dati ESC/POS della comanda mancanti.',
        });
      }
      const buffer = Buffer.from(escPosBase64, 'base64');
      if (buffer.length === 0 || buffer.length > 262144) {
        return res.status(400).json({
          ok: false,
          error: 'Dimensione pacchetto comanda non valida.',
        });
      }
      const result = await sendRawTcpToPrinter(host, port, buffer, 5000);
      return res.json({
        ok: true,
        host,
        port,
        bytesSent: result.bytesSent,
      });
    } catch (error) {
      if (error instanceof CashSessionError) {
        return res.status(error.statusCode).json({ ok: false, error: error.message });
      }
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Errore invio comanda alla stampante Custom P3L.';
      return res.status(502).json({ ok: false, error: message });
    }
  });

  // --- Punto Cassa POS: Stampante Fiscale Custom Q3X-F RT (HTTP XML Proxy su LAN locale) ---
  app.post('/api/stampanti/custom-rt', async (req, res) => {
    try {
      const { host, port } = parseCustomRtTarget(req.body?.ipAddress);
      const xmlPayload =
        typeof req.body?.xmlPayload === 'string' ? req.body.xmlPayload : '';
      const username =
        typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const password =
        typeof req.body?.password === 'string' ? req.body.password : '';
      if (!xmlPayload.trim() || xmlPayload.length > 524288) {
        return res.status(400).json({
          ok: false,
          error: 'Payload XML per Custom Q3X-F RT mancante o troppo grande.',
        });
      }
      const rtResponse = await postXmlOverHttp(
        host,
        port,
        '/xml/printer.htm',
        xmlPayload,
        { username, password },
        9000
      );
      return res.json({
        ok: rtResponse.statusCode >= 200 && rtResponse.statusCode < 300,
        statusCode: rtResponse.statusCode,
        body: rtResponse.body,
        authAttempted: Boolean(username || password),
      });
    } catch (error) {
      if (error instanceof CashSessionError) {
        return res
          .status(error.statusCode)
          .json({ ok: false, error: error.message });
      }
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Stampante fiscale Custom Q3X-F RT non raggiungibile su rete LAN.';
      return res.status(502).json({ ok: false, error: message });
    }
  });

  // --- Raccolta Punti QR: Endpoint pubblici per App Esterna (Verifica & Riscatto Single-Use) ---
  const LOYALTY_TOKEN_REGEX = /^M1-[sc]-[0-9]+-[0-9]+-[a-z0-9]{8,24}$/;

  const extractLoyaltyTokenServer = (rawInput: unknown): string | null => {
    if (typeof rawInput !== 'string') return null;
    const trimmed = rawInput.trim();
    if (!trimmed) return null;
    if (LOYALTY_TOKEN_REGEX.test(trimmed)) return trimmed;

    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsedJson = JSON.parse(trimmed) as Record<string, unknown>;
        for (const k of ['token', 'loyalty', 'code', 'qr']) {
          const v = parsedJson[k];
          if (typeof v === 'string' && LOYALTY_TOKEN_REGEX.test(v.trim())) {
            return v.trim();
          }
        }
      } catch {
        // ignore JSON parse errors
      }
    }

    try {
      const parsedUrl = new URL(trimmed);
      for (const key of ['loyalty', 'token', 'code', 'qr']) {
        const param = parsedUrl.searchParams.get(key)?.trim();
        if (param && LOYALTY_TOKEN_REGEX.test(param)) return param;
      }
      for (const val of parsedUrl.searchParams.values()) {
        const cleanVal = val.trim();
        if (LOYALTY_TOKEN_REGEX.test(cleanVal)) return cleanVal;
      }
    } catch {
      // fallback regex below
    }

    const match = /(M1-[sc]-[0-9]+-[0-9]+-[a-z0-9]{8,24})/.exec(trimmed);
    return match ? match[1] : null;
  };

  const parseLoyaltyTokenServer = (rawInput: unknown) => {
    const token = extractLoyaltyTokenServer(rawInput);
    if (!token || !LOYALTY_TOKEN_REGEX.test(token)) return null;
    const parts = token.split('-');
    if (parts.length !== 5) return null;
    const [, typeChar, ptsRaw, centsRaw] = parts;
    const points = Number(ptsRaw);
    const totalCents = Number(centsRaw);
    if (
      !Number.isInteger(points) ||
      !Number.isInteger(totalCents) ||
      points < 1 ||
      points > 1250 ||
      totalCents <= 2000 ||
      totalCents > 25000 * 100
    ) {
      return null;
    }
    const totalEur = Math.round((totalCents / 100 + Number.EPSILON) * 100) / 100;
    const expectedPoints = Math.min(
      1250,
      Math.max(1, Math.floor((totalEur + 0.0001) / 20))
    );
    if (expectedPoints !== points) return null;
    return {
      token,
      sourceType: (typeChar === 's' ? 'scontrino' : 'comanda') as
        | 'scontrino'
        | 'comanda',
      points,
      totalEur,
      totalCents,
    };
  };

  const loyaltyTokenToUuid = (token: string): string => {
    const hex = crypto
      .createHash('sha256')
      .update(`loyalty-token:${token}`, 'utf-8')
      .digest('hex');
    const bytes = hex.slice(0, 32).split('');
    bytes[12] = '4';
    const variantNibble = (parseInt(bytes[16], 16) & 0x3) | 0x8;
    bytes[16] = variantNibble.toString(16);
    const u = bytes.join('');
    return `${u.slice(0, 8)}-${u.slice(8, 12)}-${u.slice(12, 16)}-${u.slice(16, 20)}-${u.slice(20, 32)}`;
  };

  const checkLoyaltyVoidedServer = async (
    parsed: NonNullable<ReturnType<typeof parseLoyaltyTokenServer>>
  ): Promise<{ voided: boolean; docNumber?: string; reason?: string }> => {
    if (!isSupabaseConfigured || !supabase) return { voided: false };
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
      // ignore transient Supabase lookup failure
    }
    return { voided: false };
  };

  const findLoyaltyRedemptionServer = async (
    token: string
  ): Promise<{ redeemedAt?: string; externalApp?: string } | null> => {
    if (!isSupabaseConfigured || !supabase) return null;
    const deterministicId = loyaltyTokenToUuid(token);
    const { data: byIdRows, error: byIdError } = await supabase
      .from('orders')
      .select('data')
      .eq('id', deterministicId)
      .limit(1);

    if (!byIdError && Array.isArray(byIdRows) && byIdRows.length > 0) {
      const payload = (byIdRows[0] as { data?: Record<string, unknown> }).data;
      if (payload?.__recordType === 'loyalty_redemption') {
        return {
          redeemedAt:
            typeof payload.redeemedAt === 'string' ? payload.redeemedAt : undefined,
          externalApp:
            typeof payload.externalApp === 'string' ? payload.externalApp : undefined,
        };
      }
    }

    const { data: byTokenRows, error: byTokenError } = await supabase
      .from('orders')
      .select('data')
      .filter('data->>__recordType', 'eq', 'loyalty_redemption')
      .filter('data->>tokenId', 'eq', token)
      .limit(1);

    if (!byTokenError && Array.isArray(byTokenRows) && byTokenRows.length > 0) {
      const payload = (byTokenRows[0] as { data?: Record<string, unknown> }).data;
      return {
        redeemedAt:
          typeof payload?.redeemedAt === 'string' ? payload.redeemedAt : undefined,
        externalApp:
          typeof payload?.externalApp === 'string' ? payload.externalApp : undefined,
      };
    }

    return null;
  };

  app.use('/api/loyalty', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Loyalty-Key'
    );
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    next();
  });

  app.get('/api/loyalty/verify', async (req, res) => {
    try {
      const rawInput =
        req.query.token ??
        req.query.loyalty ??
        req.query.code ??
        req.query.url ??
        req.query.q ??
        '';
      const parsed = parseLoyaltyTokenServer(rawInput);
      if (!parsed) {
        return res.status(400).json({
          ok: false,
          valid: false,
          code: 'INVALID_TOKEN',
          error:
            'Codice QR punti non valido o inferiore alla soglia minima (oltre 20 €).',
        });
      }

      const [voidCheck, existingRedemption] = await Promise.all([
        checkLoyaltyVoidedServer(parsed),
        findLoyaltyRedemptionServer(parsed.token),
      ]);

      const alreadyUsed = Boolean(existingRedemption);
      const valid = !voidCheck.voided && !alreadyUsed;

      return res.json({
        ok: true,
        valid,
        token: parsed.token,
        sourceType: parsed.sourceType,
        points: parsed.points,
        totalEur: parsed.totalEur,
        totalCents: parsed.totalCents,
        docNumber: voidCheck.docNumber || null,
        voided: voidCheck.voided,
        voidReason: voidCheck.reason || null,
        alreadyUsed,
        redeemedAt: existingRedemption?.redeemedAt || null,
      });
    } catch (error) {
      return handleRouteError(
        res,
        error,
        'Errore durante la verifica del QR punti.'
      );
    }
  });

  app.post('/api/loyalty/redeem', async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const rawInput =
        body.token ?? body.loyalty ?? body.code ?? body.url ?? body.qr ?? '';
      const parsed = parseLoyaltyTokenServer(rawInput);
      if (!parsed) {
        return res.status(400).json({
          ok: false,
          code: 'INVALID_TOKEN',
          error:
            'Codice QR punti non valido o importo non superiore a 20 €.',
        });
      }

      const voidCheck = await checkLoyaltyVoidedServer(parsed);
      if (voidCheck.voided) {
        return res.status(410).json({
          ok: false,
          code: 'DOCUMENT_VOIDED',
          error:
            voidCheck.reason ||
            'Questo documento risulta annullato e non assegna punti.',
        });
      }

      if (!isSupabaseConfigured || !supabase) {
        return res.status(503).json({
          ok: false,
          code: 'STORAGE_UNAVAILABLE',
          error: 'Archivio Supabase non configurato su questo server.',
        });
      }

      const existing = await findLoyaltyRedemptionServer(parsed.token);
      if (existing) {
        return res.status(409).json({
          ok: false,
          code: 'ALREADY_USED',
          error:
            'Questo QR code è già stato utilizzato (valido una sola volta).',
          redeemedAt: existing.redeemedAt || null,
        });
      }

      const redeemedAt = new Date().toISOString();
      const docNumber =
        voidCheck.docNumber ||
        parsed.token.split('-')[4]?.slice(0, 8).toUpperCase() ||
        'QR';
      const redemptionPayload = {
        __recordType: 'loyalty_redemption',
        tokenId: parsed.token,
        sourceType: parsed.sourceType,
        docNumber,
        totalEur: parsed.totalEur,
        points: parsed.points,
        customerId:
          typeof body.customerId === 'string'
            ? body.customerId.trim().slice(0, 128)
            : undefined,
        customerEmail:
          typeof body.customerEmail === 'string'
            ? body.customerEmail.trim().slice(0, 160)
            : undefined,
        customerName:
          typeof body.customerName === 'string'
            ? body.customerName.trim().slice(0, 120)
            : undefined,
        externalApp:
          typeof body.externalApp === 'string'
            ? body.externalApp.trim().slice(0, 80)
            : 'external-app',
        redeemedAt,
      };

      const deterministicId = loyaltyTokenToUuid(parsed.token);
      const { error: insertWithIdErr } = await supabase
        .from('orders')
        .insert({ id: deterministicId, data: redemptionPayload });

      if (insertWithIdErr) {
        const errCode = insertWithIdErr.code ?? '';
        const errMsg = (insertWithIdErr.message ?? '').toLowerCase();

        if (errCode === '23505' || errMsg.includes('duplicate key')) {
          return res.status(409).json({
            ok: false,
            code: 'ALREADY_USED',
            error:
              'Questo QR code è già stato utilizzato (valido una sola volta).',
          });
        }

        if (
          errCode === '22P02' ||
          errCode === '428C9' ||
          errMsg.includes('generated always')
        ) {
          const raceCheck = await findLoyaltyRedemptionServer(parsed.token);
          if (raceCheck) {
            return res.status(409).json({
              ok: false,
              code: 'ALREADY_USED',
              error:
                'Questo QR code è già stato utilizzato (valido una sola volta).',
              redeemedAt: raceCheck.redeemedAt || null,
            });
          }
          const { error: autoIdErr } = await supabase
            .from('orders')
            .insert({ data: redemptionPayload });
          if (autoIdErr) {
            throw new Error(autoIdErr.message || 'Errore salvataggio riscatto QR.');
          }
        } else {
          throw new Error(
            insertWithIdErr.message || 'Errore registrazione riscatto QR.'
          );
        }
      }

      return res.json({
        ok: true,
        redeemed: true,
        token: parsed.token,
        sourceType: parsed.sourceType,
        points: parsed.points,
        totalEur: parsed.totalEur,
        totalCents: parsed.totalCents,
        docNumber,
        redeemedAt,
      });
    } catch (error) {
      return handleRouteError(
        res,
        error,
        'Errore durante il riscatto del QR punti.'
      );
    }
  });

  // Unmatched API routes always return JSON 404
  app.use('/api', (_req, res) => {
    return res.status(404).json({ error: 'Endpoint API non trovato.' });
  });

  const injectRuntimeConfig = (html: string) => {
    const config = {
      VITE_SUPABASE_URL: (process.env.VITE_SUPABASE_URL || '').trim(),
      VITE_SUPABASE_ANON_KEY: (process.env.VITE_SUPABASE_ANON_KEY || '').trim(),
    };
    if (!config.VITE_SUPABASE_URL && !config.VITE_SUPABASE_ANON_KEY) {
      return html;
    }
    const serialized = JSON.stringify(config).replace(/</g, '\\u003c');
    const scriptTag = `<script>window.__APP_CONFIG__=${serialized};</script>`;
    return html.includes('</head>')
      ? html.replace('</head>', `${scriptTag}</head>`)
      : `${scriptTag}${html}`;
  };

  const distPath = path.resolve(__dirname, 'dist');
  const hasBuiltDist = fs.existsSync(path.join(distPath, 'index.html'));
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd || !hasBuiltDist) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);
    app.get('*', async (req, res, next) => {
      try {
        const url = req.originalUrl;
        const indexHtmlPath = path.resolve(__dirname, 'index.html');
        const template = fs.readFileSync(indexHtmlPath, 'utf-8');
        const html = await vite.transformIndexHtml(url, template);
        res
          .status(200)
          .set({ 'Content-Type': 'text/html' })
          .end(injectRuntimeConfig(html));
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    app.use(express.static(distPath, { index: false }));
    app.get('*', (_req, res) => {
      const html = fs.readFileSync(path.join(distPath, 'index.html'), 'utf-8');
      res
        .status(200)
        .set({ 'Content-Type': 'text/html' })
        .end(injectRuntimeConfig(html));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Unified Pizzeria & Punto Cassa server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
