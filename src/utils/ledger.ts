import type {
  BackupPayload,
  LedgerRow,
  Party,
  PaymentMode,
  ReceiptData,
  ReminderContact,
  ReminderMessage,
  ReminderSchedule,
  Transaction,
  UserSettings,
} from '../types/ledger';

export const WA_TEMPLATES = {
  udhaar_given: {
    n: 'udhaar_given_v1',
    t: 'R.LAND update: {{2}} udhaar given to {{1}} on {{3}}. Balance due: {{4}}. Ref {{5}}.',
  },
  payment_received: {
    n: 'payment_received_v1',
    t: 'R.LAND update: {{2}} received from {{1}} on {{3}}. Balance due: {{4}}. Ref {{5}}.',
  },
  balance_reminder: {
    n: 'balance_reminder_v1',
    t: 'R.LAND reminder: balance due from {{1}} is {{4}} as on {{3}}. Please arrange payment.',
  },
} as const;

export type TemplateKey = keyof typeof WA_TEMPLATES;

export function fillTemplate(key: TemplateKey, values: string[]): string {
  return WA_TEMPLATES[key].t.replace(/\{\{(\d)\}\}/g, (_m, i) => values[Number(i) - 1] ?? '');
}

export function inr(n: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(n);
}

export function inr2(n: number): string {
  return Number.isInteger(n)
    ? inr(n)
    : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(n);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function parseIsoDate(s: string): Date {
  const [a, b, c] = String(s || todayIso()).split('-');
  return new Date(Number(a), Number(b) - 1, Number(c));
}

export function formatDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso: string | number): string {
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function todayIso(): string {
  return new Date().toLocaleDateString('en-CA');
}

export function localIso(d: number | Date): string {
  const x = new Date(d);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:${p(x.getMinutes())}`;
}

export function clean(s: unknown): string {
  return String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatMobile(m: string): string {
  const digits = String(m || '').replace(/\D/g, '');
  return digits.length === 10 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits;
}

export function validateMobile(s: string): string | null {
  const m = String(s || '')
    .replace(/[\s\-().]/g, '')
    .match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  return m && !/^(\d)\1{9}$/.test(m[1]) ? m[1] : null;
}

export function validateGstin(g: string): boolean {
  if (!/^(0[1-9]|[12]\d|3[0-8]|9[79])[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) return false;
  const c = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let s = 0;
  for (let i = 0; i < 14; i++) {
    const p = c.indexOf(g[i]) * (i % 2 ? 2 : 1);
    s += Math.floor(p / 36) + (p % 36);
  }
  return c[(36 - (s % 36)) % 36] === g[14];
}

export function nameOf(p: Pick<Party, 'type' | 'name' | 'firm'>): string {
  return p.type === 'business' ? p.firm : p.name;
}

export function initialsOf(name: string): string {
  return clean(name)
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function partyTypeLabel(p: Pick<Party, 'type'>): string {
  return p.type === 'business' ? 'Business' : 'Individual';
}

export function partyMatchesQuery(p: Party, q: string): boolean {
  const query = (q || '').trim().toLowerCase();
  const digits = query.replace(/\D/g, '');
  return (
    !query ||
    nameOf(p).toLowerCase().includes(query) ||
    String(p.name).toLowerCase().includes(query) ||
    Boolean(digits && p.mobile.includes(digits))
  );
}

export function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

export function newId(): string {
  const ts = Date.now().toString(36);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    const rand = Array.from(bytes, (b) => b.toString(36).padStart(2, '0'))
      .join('')
      .slice(0, 12);
    return `${ts}${rand}`;
  }
  return ts + Math.random().toString(36).slice(2, 10);
}

export function sanitizeId(raw: string): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned.length >= 1 && cleaned.length <= 128 ? cleaned : newId();
}

export function safeFilenameSegment(raw: string, fallback = 'receipt'): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

export function refOf(t: Transaction, allTx: Transaction[]): string {
  if (t.no) return t.no;
  const idx = allTx.filter((x) => x.kind === t.kind).findIndex((x) => x.id === t.id);
  return `${t.kind === 'payment' ? 'RCT-' : 'UDH-'}${pad4(Math.max(0, idx) + 1)}`;
}

export function computeLedger(party: Party | undefined, allTx: Transaction[]): LedgerRow[] {
  if (!party) return [];
  const rows: LedgerRow[] = [];
  const ob = Number(party.balance) || 0;
  if (ob > 0) {
    rows.push({
      k: 'open',
      d: party.added ? new Date(party.added).toLocaleDateString('en-CA') : todayIso(),
      a: ob,
      ts: 0,
      bal: 0,
    });
  }
  allTx
    .filter((t) => t.pid === party.id)
    .forEach((t) => {
      rows.push({
        k: t.kind,
        d: t.date,
        a: t.amount,
        n: t.note,
        mode: t.mode,
        no: refOf(t, allTx),
        id: t.id,
        ts: t.ts || 0,
        bal: 0,
      });
    });
  rows.sort((x, y) => {
    if (x.k === 'open') return -1;
    if (y.k === 'open') return 1;
    if (x.d < y.d) return -1;
    if (x.d > y.d) return 1;
    return x.ts - y.ts;
  });
  let run = 0;
  rows.forEach((r) => {
    run = round2(run + (r.k === 'payment' ? -r.a : r.a));
    r.bal = run;
  });
  return rows;
}

export function computeBalance(party: Party | undefined, allTx: Transaction[]): number {
  const rows = computeLedger(party, allTx);
  return rows.length ? rows[rows.length - 1].bal : 0;
}

export function buildReceiptData(
  txId: string,
  allParties: Party[],
  allTx: Transaction[],
): ReceiptData | null {
  const t = allTx.find((x) => x.id === txId);
  if (!t) return null;
  const p = allParties.find((x) => x.id === t.pid);
  if (!p) return null;
  const rows = computeLedger(p, allTx);
  const row = rows.find((x) => x.id === txId);
  const primaryName = nameOf(p);
  const rawContactPerson = p.type === 'business' ? clean(p.name) : '';
  const contactPerson =
    rawContactPerson && rawContactPerson.toLowerCase() !== clean(primaryName).toLowerCase()
      ? rawContactPerson
      : '';
  return {
    id: t.id,
    no: refOf(t, allTx),
    give: t.kind !== 'payment',
    date: t.date,
    dateTxt: formatDate(parseIsoDate(t.date)),
    party: primaryName,
    contactPerson,
    mobile: `+91 ${formatMobile(p.mobile)}`,
    amount: t.amount,
    mode: t.mode || '',
    note: t.note || '',
    after: row ? row.bal : 0,
    now: computeBalance(p, allTx),
  };
}

export function validateTransaction(
  amountRaw: string,
  dateRaw: string,
  maxAmount: number,
): { errors: { amount?: string; date?: string }; amount: number } {
  const bs = String(amountRaw || '').replace(/[₹,\s]/g, '');
  const errors: { amount?: string; date?: string } = {};
  let amount = Number.NaN;
  if (!bs) {
    errors.amount = 'Enter the amount.';
  } else if (!/^\d+(\.\d{1,2})?$/.test(bs)) {
    errors.amount = 'Enter a valid amount (numbers only, up to 2 decimals).';
  } else {
    amount = Number(bs);
    if (amount <= 0) {
      errors.amount = 'Amount must be more than ₹0.';
    } else if (amount > maxAmount) {
      errors.amount =
        maxAmount === 1e8
          ? 'Amount is too large.'
          : maxAmount > 0
            ? `This is more than the balance due (${inr2(maxAmount)}).`
            : 'No balance is due from this party.';
    }
  }
  if (!dateRaw) {
    errors.date = 'Choose a date.';
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(dateRaw) || Number.isNaN(parseIsoDate(dateRaw).getTime())) {
    errors.date = 'Choose a valid date (YYYY-MM-DD).';
  } else if (dateRaw > todayIso()) {
    errors.date = 'Date can’t be in the future.';
  }
  return { errors, amount };
}

export function defaultWaMessage(party: Party | undefined, allTx: Transaction[]): string {
  if (!party) return 'नमस्ते {नाम} जी, ';
  return `नमस्ते {नाम} जी, ${nameOf(party)} के खाते में ${inr2(computeBalance(party, allTx))} बाकी है (${formatDate(new Date())} तक)। कृपया भुगतान करें। धन्यवाद – R.LAND`;
}

export function csvCell(c: unknown): string {
  let t = c == null ? '' : String(c);
  if (typeof c === 'string' && (/^\s*[=+\-@]/.test(t) || /^[\t\r\n]/.test(t))) {
    t = `'${t}`;
  }
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function toCsv(head: string[], rows: unknown[][]): string {
  return `\ufeff${[head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

export function buildBackupPayload(
  activeParties: Party[],
  removedParties: Party[],
  transactions: Transaction[],
  contacts: ReminderContact[],
  messages: ReminderMessage[],
  schedules: ReminderSchedule[],
  settings: UserSettings,
): BackupPayload {
  return {
    app: 'R.LAND',
    format: 1,
    exportedAt: new Date().toISOString(),
    note: 'Full cloud-synced R.LAND ledger backup belonging exclusively to the signed-in account.',
    counts: {
      parties: activeParties.length,
      removedParties: removedParties.length,
      transactions: transactions.length,
      contacts: contacts.length,
      reminderMessages: messages.length,
      reminderSchedules: schedules.length,
    },
    data: {
      parties: activeParties,
      removedParties,
      transactions,
      contacts,
      reminderHistory: messages,
      reminderSchedules: schedules,
      whatsappSettings: {
        inst: { give: settings.instGive, receive: settings.instReceive },
        tpl: {
          udhaar_given: settings.tplUdhaarGiven,
          payment_received: settings.tplPaymentReceived,
          balance_reminder: settings.tplBalanceReminder,
        },
        team: settings.team,
      },
    },
  };
}

export interface ParsedImportBundle {
  parties: Omit<Party, 'ownerId'>[];
  transactions: Omit<Transaction, 'ownerId'>[];
  contacts: Omit<ReminderContact, 'ownerId'>[];
  schedules: Omit<ReminderSchedule, 'ownerId'>[];
  messages: Omit<ReminderMessage, 'ownerId'>[];
  settings?: Partial<UserSettings>;
}

const VALID_MODES: PaymentMode[] = ['', 'Cash', 'UPI', 'Bank transfer', 'Cheque'];
const MAX_IMPORT_ITEMS = 5000;

export function normalizeImportData(raw: Record<string, unknown>): ParsedImportBundle {
  const data = (raw.data && typeof raw.data === 'object' ? raw.data : raw) as Record<
    string,
    unknown
  >;

  const rawActive = Array.isArray(data.parties) ? data.parties.slice(0, MAX_IMPORT_ITEMS) : [];
  const rawRemoved = Array.isArray(data.removedParties)
    ? data.removedParties.slice(0, MAX_IMPORT_ITEMS)
    : [];
  const partyIdMap = new Map<string, string>();
  const parties: Omit<Party, 'ownerId'>[] = [];
  const seenPartyIds = new Set<string>();

  const ingestParty = (item: unknown, forceRemoved: boolean) => {
    if (!item || typeof item !== 'object') return;
    const p = item as Record<string, unknown>;
    const mobile = validateMobile(String(p.mobile || ''));
    if (!mobile) return;
    const type = p.type === 'business' ? 'business' : 'individual';
    const name = clean(p.name || 'Party').slice(0, 80);
    if (name.length < 2) return;
    const firm = type === 'business' ? clean(p.firm || name).slice(0, 100) : '';
    const origId = String(p.id || newId());
    const id = sanitizeId(origId);
    if (seenPartyIds.has(id)) return;
    seenPartyIds.add(id);
    partyIdMap.set(origId, id);
    const gstRaw = clean(p.gstin || '')
      .replace(/\s/g, '')
      .toUpperCase();
    const gstin = type === 'business' && gstRaw.length === 15 && validateGstin(gstRaw) ? gstRaw : '';
    const balanceNum = Math.min(1e8, Math.max(0, round2(Number(p.balance) || 0)));
    const removed = forceRemoved || Boolean(p.removed);
    parties.push({
      id,
      type,
      name,
      firm,
      mobile,
      email: clean(p.email || '').toLowerCase().slice(0, 254),
      gstin,
      address: String(p.address || '')
        .replace(/[ \t]+/g, ' ')
        .trim()
        .slice(0, 250),
      balance: balanceNum,
      added: String(p.added || new Date().toISOString()).slice(0, 40),
      updated: String(p.updated || p.added || new Date().toISOString()).slice(0, 40),
      removed,
      removedAt: removed ? String(p.removedAt || new Date().toISOString()).slice(0, 40) : '',
    });
  };

  rawActive.forEach((p) => ingestParty(p, false));
  rawRemoved.forEach((p) => ingestParty(p, true));

  const validPartyIds = new Set(parties.map((p) => p.id));

  const rawTx = Array.isArray(data.transactions)
    ? data.transactions.slice(0, MAX_IMPORT_ITEMS)
    : [];
  const transactions: Omit<Transaction, 'ownerId'>[] = [];
  const seenTxIds = new Set<string>();
  let udhCount = 0;
  let rctCount = 0;
  for (const item of rawTx) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    const mappedPid = partyIdMap.get(String(t.pid || '')) || sanitizeId(String(t.pid || ''));
    if (!validPartyIds.has(mappedPid)) continue;
    const amount = round2(Number(t.amount) || 0);
    if (amount <= 0 || amount > 1e8) continue;
    const kind = t.kind === 'payment' ? 'payment' : 'udhaar';
    if (kind === 'payment') rctCount++;
    else udhCount++;
    const id = sanitizeId(String(t.id || newId()));
    if (seenTxIds.has(id)) continue;
    seenTxIds.add(id);
    const dateRaw = String(t.date || todayIso());
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : todayIso();
    const rawMode = String(t.mode || '') as PaymentMode;
    const mode: PaymentMode =
      kind === 'payment' && VALID_MODES.includes(rawMode) ? rawMode : '';
    const fallbackNo = `${kind === 'payment' ? 'RCT-' : 'UDH-'}${pad4(kind === 'payment' ? rctCount : udhCount)}`;
    const no = (clean(t.no || '') || fallbackNo).slice(0, 24);
    transactions.push({
      id,
      pid: mappedPid,
      kind,
      amount,
      date,
      mode,
      note: clean(t.note || '').slice(0, 200),
      no,
      ts: Math.max(0, Number(t.ts) || Date.now()),
    });
  }

  const rawContacts = Array.isArray(data.contacts)
    ? data.contacts.slice(0, MAX_IMPORT_ITEMS)
    : [];
  const contacts: Omit<ReminderContact, 'ownerId'>[] = [];
  const seenContactIds = new Set<string>();
  for (const item of rawContacts) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    const mobile = validateMobile(String(c.mobile || ''));
    const name = clean(c.name || '').slice(0, 80);
    if (!mobile || name.length < 2) continue;
    const id = sanitizeId(String(c.id || newId()));
    if (seenContactIds.has(id)) continue;
    seenContactIds.add(id);
    const mappedPid = c.pid ? partyIdMap.get(String(c.pid)) || sanitizeId(String(c.pid)) : '';
    contacts.push({
      id,
      name,
      mobile,
      kind: c.kind === 'team' ? 'team' : 'customer',
      sel: Boolean(c.sel),
      optin: Boolean(c.optin),
      optinAt: String(c.optinAt || '').slice(0, 40),
      optoutAt: String(c.optoutAt || '').slice(0, 40),
      pid: mappedPid.slice(0, 128),
      added: String(c.added || new Date().toISOString()).slice(0, 40),
    });
  }

  const rawSchedules = Array.isArray(data.reminderSchedules)
    ? data.reminderSchedules.slice(0, MAX_IMPORT_ITEMS)
    : [];
  const schedules: Omit<ReminderSchedule, 'ownerId'>[] = [];
  const seenSchedIds = new Set<string>();
  for (const item of rawSchedules) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const mappedPid = partyIdMap.get(String(r.pid || '')) || sanitizeId(String(r.pid || ''));
    if (!validPartyIds.has(mappedPid)) continue;
    const cids = Array.isArray(r.cids)
      ? r.cids.map((x) => sanitizeId(String(x))).slice(0, 50)
      : [];
    if (!cids.length) continue;
    const at = String(r.at || '').slice(0, 40);
    if (!at) continue;
    const id = sanitizeId(String(r.id || newId()));
    if (seenSchedIds.has(id)) continue;
    seenSchedIds.add(id);
    const state =
      r.state === 'fired' || r.state === 'stopped' ? r.state : 'scheduled';
    schedules.push({
      id,
      pid: mappedPid,
      cids,
      at,
      tpl: 'balance_reminder',
      enabled: state === 'stopped' ? false : Boolean(r.enabled),
      state,
      note: clean(r.note || '').slice(0, 200),
      firedAt: String(r.firedAt || '').slice(0, 40),
      created: String(r.created || new Date().toISOString()).slice(0, 40),
    });
  }

  const rawMessages = Array.isArray(data.reminderHistory)
    ? data.reminderHistory.slice(0, MAX_IMPORT_ITEMS)
    : [];
  const messages: Omit<ReminderMessage, 'ownerId'>[] = [];
  const seenMsgIds = new Set<string>();
  for (const item of rawMessages) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    const mobile = validateMobile(String(m.mobile || ''));
    const text = clean(m.text || '').slice(0, 1000);
    if (!mobile || !text) continue;
    const id = sanitizeId(String(m.id || newId()));
    if (seenMsgIds.has(id)) continue;
    seenMsgIds.add(id);
    const mode = m.mode === 'instant' || m.mode === 'scheduled' ? m.mode : 'manual';
    const validStatuses = ['queued', 'blocked', 'opened', 'sent', 'delivered', 'read', 'failed', 'not_sent'];
    const status = validStatuses.includes(String(m.status))
      ? (String(m.status) as ReminderMessage['status'])
      : 'opened';
    messages.push({
      id,
      mode,
      cid: String(m.cid || '').slice(0, 128),
      name: clean(m.name || 'Contact').slice(0, 80) || 'Contact',
      mobile,
      tpl: String(m.tpl || '').slice(0, 64),
      text,
      status,
      reason: String(m.reason || '').slice(0, 120),
      tx: String(m.tx || '').slice(0, 128),
      rid: String(m.rid || '').slice(0, 128),
      ts: Math.max(0, Number(m.ts) || Date.now()),
    });
  }

  let settings: Partial<UserSettings> | undefined;
  if (data.whatsappSettings && typeof data.whatsappSettings === 'object') {
    const wa = data.whatsappSettings as Record<string, unknown>;
    const inst = (wa.inst || {}) as Record<string, unknown>;
    const tpl = (wa.tpl || {}) as Record<string, unknown>;
    const team = Array.isArray(wa.team) ? wa.team.map((x) => sanitizeId(String(x))).slice(0, 50) : [];
    settings = {
      instGive: typeof inst.give === 'boolean' ? inst.give : true,
      instReceive: typeof inst.receive === 'boolean' ? inst.receive : true,
      tplUdhaarGiven: Boolean(tpl.udhaar_given),
      tplPaymentReceived: Boolean(tpl.payment_received),
      tplBalanceReminder: Boolean(tpl.balance_reminder),
      team,
    };
  }

  return { parties, transactions, contacts, schedules, messages, settings };
}

export function detectLegacyLocalStorage(): ParsedImportBundle | null {
  try {
    const parseArr = (k: string) => {
      const v = JSON.parse(localStorage.getItem(k) || '[]');
      return Array.isArray(v) ? v : [];
    };
    const parties = parseArr('rland.parties.v1');
    const removedParties = parseArr('rland.removed.v1');
    const transactions = parseArr('rland.txns.v1');
    const contacts = parseArr('rland.contacts.v1');
    const reminderHistory = parseArr('rland.reminders.v1');
    const reminderSchedules = parseArr('rland.rules.v1');
    const waRaw = JSON.parse(localStorage.getItem('rland.wa.v1') || 'null');

    if (
      !parties.length &&
      !removedParties.length &&
      !transactions.length &&
      !contacts.length &&
      !reminderSchedules.length
    ) {
      return null;
    }

    const bundle = normalizeImportData({
      parties,
      removedParties,
      transactions,
      contacts,
      reminderHistory,
      reminderSchedules,
      whatsappSettings: waRaw || undefined,
    });

    const total =
      bundle.parties.length +
      bundle.transactions.length +
      bundle.contacts.length +
      bundle.schedules.length;
    return total > 0 ? bundle : null;
  } catch {
    return null;
  }
}

export function clearLegacyLocalStorage(): void {
  const keys = [
    'rland.parties.v1',
    'rland.removed.v1',
    'rland.txns.v1',
    'rland.contacts.v1',
    'rland.reminders.v1',
    'rland.rules.v1',
    'rland.wa.v1',
    'rland.backup.v1',
  ];
  keys.forEach((k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      // ignore storage errors
    }
  });
}
