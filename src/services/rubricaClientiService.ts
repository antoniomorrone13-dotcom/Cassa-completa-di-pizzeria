import { CustomerType, FatturaCliente, RubricaCliente } from '../types/pos';

export const RUBRICA_CLIENTI_STORAGE_KEY = 'morrone_rubrica_clienti_v1';

export function loadRubricaClienti(): RubricaCliente[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RUBRICA_CLIENTI_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as RubricaCliente[]).sort((a, b) =>
      a.ragioneSociale.localeCompare(b.ragioneSociale, 'it')
    );
  } catch {
    return [];
  }
}

export function saveRubricaClienti(list: RubricaCliente[]): RubricaCliente[] {
  const sorted = [...list].sort((a, b) =>
    a.ragioneSociale.localeCompare(b.ragioneSociale, 'it')
  );
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RUBRICA_CLIENTI_STORAGE_KEY, JSON.stringify(sorted));
    } catch {
      // Ignore storage quota errors
    }
  }
  return sorted;
}

export function normalizeCustomerForRubrica(
  cliente: FatturaCliente
): FatturaCliente {
  return {
    tipoCliente: cliente.tipoCliente,
    ragioneSociale: cliente.ragioneSociale.trim(),
    partitaIva: cliente.partitaIva.replace(/\D/g, '').slice(0, 11),
    codiceFiscale: cliente.codiceFiscale.trim().toUpperCase().slice(0, 16),
    codiceDestinatario: (
      cliente.codiceDestinatario.trim().toUpperCase() || '0000000'
    ).slice(0, 7),
    pec: cliente.pec.trim().toLowerCase(),
    indirizzo: cliente.indirizzo.trim(),
    cap: cliente.cap.replace(/\D/g, '').slice(0, 5),
    comune: cliente.comune.trim(),
    provincia: cliente.provincia.trim().toUpperCase().slice(0, 2),
    emailCortesia: (cliente.emailCortesia || '').trim().toLowerCase(),
    note: (cliente.note || '').trim(),
  };
}

export function findExistingRubricaMatch(
  list: RubricaCliente[],
  candidate: Pick<FatturaCliente, 'partitaIva' | 'codiceFiscale' | 'ragioneSociale'>
): RubricaCliente | undefined {
  const piva = candidate.partitaIva.replace(/\D/g, '').trim();
  const cf = candidate.codiceFiscale.trim().toUpperCase();
  const name = candidate.ragioneSociale.trim().toLowerCase();

  return list.find((c) => {
    if (piva && c.partitaIva && c.partitaIva === piva) return true;
    if (cf && c.codiceFiscale && c.codiceFiscale.toUpperCase() === cf) return true;
    if (name && c.ragioneSociale.trim().toLowerCase() === name) return true;
    return false;
  });
}

export function upsertRubricaCliente(
  input: FatturaCliente,
  existingId?: string
): { list: RubricaCliente[]; saved: RubricaCliente } {
  const current = loadRubricaClienti();
  const normalized = normalizeCustomerForRubrica(input);
  const now = new Date().toISOString();

  const matchById = existingId
    ? current.find((c) => c.id === existingId)
    : undefined;
  const matchByKeys = matchById || findExistingRubricaMatch(current, normalized);

  if (matchByKeys) {
    const updated: RubricaCliente = {
      ...matchByKeys,
      ...normalized,
      updatedAt: now,
    };
    const nextList = saveRubricaClienti(
      current.map((c) => (c.id === matchByKeys.id ? updated : c))
    );
    return { list: nextList, saved: updated };
  }

  const created: RubricaCliente = {
    ...normalized,
    id: `cli-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: now,
    updatedAt: now,
  };
  const nextList = saveRubricaClienti([...current, created]);
  return { list: nextList, saved: created };
}

export function deleteRubricaCliente(id: string): RubricaCliente[] {
  const current = loadRubricaClienti();
  return saveRubricaClienti(current.filter((c) => c.id !== id));
}

export function searchRubricaClienti(
  list: RubricaCliente[],
  query: string
): RubricaCliente[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  return list.filter(
    (c) =>
      c.ragioneSociale.toLowerCase().includes(q) ||
      c.partitaIva.toLowerCase().includes(q) ||
      c.codiceFiscale.toLowerCase().includes(q) ||
      c.comune.toLowerCase().includes(q) ||
      (c.note || '').toLowerCase().includes(q) ||
      (c.emailCortesia || '').toLowerCase().includes(q)
  );
}

export function exportRubricaJson(list: RubricaCliente[]): void {
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    clienti: list,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rubrica-clienti-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function escapeCsvCell(value: string | undefined): string {
  const raw = (value || '').replace(/\r?\n/g, ' ');
  if (raw.includes(';') || raw.includes('"') || raw.includes(',')) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function exportRubricaCsv(list: RubricaCliente[]): void {
  const headers = [
    'tipoCliente',
    'ragioneSociale',
    'partitaIva',
    'codiceFiscale',
    'codiceDestinatario',
    'pec',
    'indirizzo',
    'cap',
    'comune',
    'provincia',
    'emailCortesia',
    'note',
  ];
  const rows = list.map((c) =>
    [
      c.tipoCliente,
      c.ragioneSociale,
      c.partitaIva,
      c.codiceFiscale,
      c.codiceDestinatario,
      c.pec,
      c.indirizzo,
      c.cap,
      c.comune,
      c.provincia,
      c.emailCortesia || '',
      c.note || '',
    ]
      .map(escapeCsvCell)
      .join(';')
  );

  const csvContent = `\uFEFF${headers.join(';')}\n${rows.join('\n')}`;
  const blob = new Blob([csvContent], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rubrica-clienti-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function normalizeTipoCliente(raw: string | undefined): CustomerType {
  const val = (raw || '').trim().toLowerCase();
  if (val === 'privato' || val === 'b2c') return 'privato';
  if (val === 'ditta_individuale' || val === 'ditta individuale') {
    return 'ditta_individuale';
  }
  return 'azienda';
}

export function parseAndImportRubricaText(
  fileName: string,
  content: string
): {
  list: RubricaCliente[];
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
} {
  let rawItems: Partial<FatturaCliente>[] = [];

  if (fileName.toLowerCase().endsWith('.json') || content.trim().startsWith('{') || content.trim().startsWith('[')) {
    const parsed = JSON.parse(content) as
      | Partial<FatturaCliente>[]
      | { clienti?: Partial<FatturaCliente>[]; clients?: Partial<FatturaCliente>[] };
    if (Array.isArray(parsed)) {
      rawItems = parsed;
    } else if (parsed && Array.isArray(parsed.clienti)) {
      rawItems = parsed.clienti;
    } else if (parsed && Array.isArray(parsed.clients)) {
      rawItems = parsed.clients;
    } else {
      throw new Error('Formato JSON non riconosciuto.');
    }
  } else {
    const lines = content
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      throw new Error('Il file CSV non contiene righe dati.');
    }
    const delimiter = lines[0].includes(';') ? ';' : ',';
    const headers = parseCsvLine(lines[0], delimiter).map((h) =>
      h.toLowerCase().replace(/[^a-z0-9]/g, '')
    );

    const colIndex = (aliases: string[]): number =>
      headers.findIndex((h) => aliases.includes(h));

    const idxTipo = colIndex(['tipocliente', 'tipo']);
    const idxName = colIndex(['ragionesociale', 'denominazione', 'nome', 'cliente']);
    const idxPiva = colIndex(['partitaiva', 'piva']);
    const idxCf = colIndex(['codicefiscale', 'cf']);
    const idxSdi = colIndex(['codicedestinatario', 'sdi', 'codicesdi']);
    const idxPec = colIndex(['pec']);
    const idxIndirizzo = colIndex(['indirizzo', 'via']);
    const idxCap = colIndex(['cap']);
    const idxComune = colIndex(['comune', 'citta']);
    const idxProv = colIndex(['provincia', 'prov']);
    const idxEmail = colIndex(['emailcortesia', 'email']);
    const idxNote = colIndex(['note', 'annotazioni']);

    for (let i = 1; i < lines.length; i++) {
      const cells = parseCsvLine(lines[i], delimiter);
      const get = (idx: number) => (idx >= 0 ? cells[idx] || '' : '');
      rawItems.push({
        tipoCliente: normalizeTipoCliente(get(idxTipo)),
        ragioneSociale: get(idxName),
        partitaIva: get(idxPiva),
        codiceFiscale: get(idxCf),
        codiceDestinatario: get(idxSdi) || '0000000',
        pec: get(idxPec),
        indirizzo: get(idxIndirizzo),
        cap: get(idxCap),
        comune: get(idxComune),
        provincia: get(idxProv),
        emailCortesia: get(idxEmail),
        note: get(idxNote),
      });
    }
  }

  let current = loadRubricaClienti();
  let importedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const now = new Date().toISOString();

  for (const item of rawItems) {
    const normalized = normalizeCustomerForRubrica({
      tipoCliente: normalizeTipoCliente(item.tipoCliente),
      ragioneSociale: String(item.ragioneSociale || ''),
      partitaIva: String(item.partitaIva || ''),
      codiceFiscale: String(item.codiceFiscale || ''),
      codiceDestinatario: String(item.codiceDestinatario || '0000000'),
      pec: String(item.pec || ''),
      indirizzo: String(item.indirizzo || ''),
      cap: String(item.cap || ''),
      comune: String(item.comune || ''),
      provincia: String(item.provincia || ''),
      emailCortesia: String(item.emailCortesia || ''),
      note: String(item.note || ''),
    });

    if (!normalized.ragioneSociale) {
      skippedCount++;
      continue;
    }

    const existing = findExistingRubricaMatch(current, normalized);
    if (existing) {
      current = current.map((c) =>
        c.id === existing.id ? { ...existing, ...normalized, updatedAt: now } : c
      );
      updatedCount++;
    } else {
      current = [
        ...current,
        {
          ...normalized,
          id: `cli-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          createdAt: now,
          updatedAt: now,
        },
      ];
      importedCount++;
    }
  }

  const saved = saveRubricaClienti(current);
  return {
    list: saved,
    importedCount,
    updatedCount,
    skippedCount,
  };
}
