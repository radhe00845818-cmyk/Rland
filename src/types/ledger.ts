export type PartyType = 'individual' | 'business';

export type NavId =
  | 'dashboard'
  | 'add-party'
  | 'manage-parties'
  | 'money'
  | 'loan-history'
  | 'reminders'
  | 'backup'
  | 'research';

export type PaymentMode = '' | 'Cash' | 'UPI' | 'Bank transfer' | 'Cheque';

export interface Party {
  id: string;
  ownerId: string;
  type: PartyType;
  name: string;
  firm: string;
  mobile: string;
  email: string;
  gstin: string;
  address: string;
  balance: number;
  added: string;
  updated: string;
  removed: boolean;
  removedAt: string;
}

export interface Transaction {
  id: string;
  ownerId: string;
  pid: string;
  kind: 'udhaar' | 'payment';
  amount: number;
  date: string;
  mode: PaymentMode;
  note: string;
  no: string;
  ts: number;
}

export interface ReminderContact {
  id: string;
  ownerId: string;
  name: string;
  mobile: string;
  kind: 'customer' | 'team';
  sel: boolean;
  optin: boolean;
  optinAt: string;
  optoutAt: string;
  pid: string;
  added: string;
}

export interface ReminderSchedule {
  id: string;
  ownerId: string;
  pid: string;
  cids: string[];
  at: string;
  tpl: 'balance_reminder';
  enabled: boolean;
  state: 'scheduled' | 'fired' | 'stopped';
  note: string;
  firedAt: string;
  created: string;
}

export type MessageStatus =
  | 'queued'
  | 'blocked'
  | 'opened'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'not_sent';

export interface ReminderMessage {
  id: string;
  ownerId: string;
  mode: 'instant' | 'scheduled' | 'manual';
  cid: string;
  name: string;
  mobile: string;
  tpl: string;
  text: string;
  status: MessageStatus;
  reason: string;
  tx: string;
  rid: string;
  ts: number;
}

export interface UserSettings {
  ownerId: string;
  instGive: boolean;
  instReceive: boolean;
  tplUdhaarGiven: boolean;
  tplPaymentReceived: boolean;
  tplBalanceReminder: boolean;
  team: string[];
  lastJsonBackup: string;
  lastCsvExport: string;
  lastJsonParties: number;
  lastJsonTxns: number;
}

export interface LedgerRow {
  k: 'open' | 'udhaar' | 'payment';
  d: string;
  a: number;
  n?: string;
  mode?: PaymentMode;
  no?: string;
  id?: string;
  ts: number;
  bal: number;
}

export interface ReceiptData {
  id: string;
  no: string;
  give: boolean;
  date: string;
  dateTxt: string;
  party: string;
  contactPerson: string;
  mobile: string;
  amount: number;
  mode: string;
  note: string;
  after: number;
  now: number;
}

export interface InstantReminderSummary {
  off?: boolean;
  sel: number;
  n: number;
  b: number;
  stopped: number;
}

export interface BackupPayload {
  app: string;
  format: number;
  exportedAt: string;
  note: string;
  counts: {
    parties: number;
    removedParties: number;
    transactions: number;
    contacts: number;
    reminderMessages: number;
    reminderSchedules: number;
  };
  data: {
    parties: Party[];
    removedParties: Party[];
    transactions: Transaction[];
    contacts: ReminderContact[];
    reminderHistory: ReminderMessage[];
    reminderSchedules: ReminderSchedule[];
    whatsappSettings: {
      inst: { give: boolean; receive: boolean };
      tpl: { udhaar_given: boolean; payment_received: boolean; balance_reminder: boolean };
      team: string[];
    };
  };
}
