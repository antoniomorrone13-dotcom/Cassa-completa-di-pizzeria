import 'dotenv/config';
import express, { type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  CashSessionError,
  closeCashSession,
  getCashSessionState,
  openCashSession,
  recordCashMovement,
  voidReceiptMovement,
} from './src/db/cashSessions.ts';
import { type AuthRequest, requireAuth } from './src/middleware/auth.ts';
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

  app.use(express.json({ limit: '1mb' }));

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
   - Panzerotti (aggiunte +0,50€ ciascuna: MORTADELLA, SALAME DOLCE, SALAME PICCANTE, PROSCIUTTO COTTO) e Patatine fritte (Piccola €3,00 / Grande €5,00): prenotabili dalle 19:00 alle 23:00; se l'ordine è per la stessa giornata è richiesta chiamata al 3287212060.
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
