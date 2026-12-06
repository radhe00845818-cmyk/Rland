import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  buildFirestoreError,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import type {
  InstantReminderSummary,
  Party,
  PartyType,
  PaymentMode,
  ReminderContact,
  ReminderMessage,
  ReminderSchedule,
  Transaction,
  UserSettings,
} from '../types/ledger';
import {
  clearLegacyLocalStorage,
  computeBalance,
  detectLegacyLocalStorage,
  fillTemplate,
  formatDate,
  inr2,
  nameOf,
  newId,
  pad4,
  parseIsoDate,
  refOf,
  WA_TEMPLATES,
  type ParsedImportBundle,
} from '../utils/ledger';

const DEFAULT_SETTINGS = (uid: string): UserSettings => ({
  ownerId: uid,
  instGive: true,
  instReceive: true,
  tplUdhaarGiven: false,
  tplPaymentReceived: false,
  tplBalanceReminder: false,
  team: [],
  lastJsonBackup: '',
  lastCsvExport: '',
  lastJsonParties: 0,
  lastJsonTxns: 0,
});

interface LedgerContextValue {
  user: User | null;
  authReady: boolean;
  dataLoading: boolean;
  signingIn: boolean;
  authError: string;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;

  parties: Party[]; // active (removed === false)
  removedParties: Party[]; // removed === true
  allParties: Party[];
  transactions: Transaction[];
  contacts: ReminderContact[];
  schedules: ReminderSchedule[];
  messages: ReminderMessage[];
  settings: UserSettings;

  legacyBundle: ParsedImportBundle | null;
  dismissLegacyBanner: () => void;

  toastMessage: string;
  showToast: (msg: string) => void;

  addParty: (input: {
    type: PartyType;
    name: string;
    firm: string;
    mobile: string;
    email: string;
    gstin: string;
    address: string;
    balance: number;
  }) => Promise<Party>;

  updateParty: (
    partyId: string,
    updates: {
      name: string;
      firm: string;
      mobile: string;
      email: string;
      gstin: string;
      address: string;
    },
  ) => Promise<void>;

  removeParty: (partyId: string) => Promise<void>;
  restoreParty: (partyId: string) => Promise<void>;

  recordTransaction: (input: {
    pid: string;
    kind: 'udhaar' | 'payment';
    amount: number;
    date: string;
    mode: PaymentMode;
    note: string;
  }) => Promise<{ tx: Transaction; reminderSummary: InstantReminderSummary }>;

  addContact: (input: {
    name: string;
    mobile: string;
    kind: 'customer' | 'team';
    optin: boolean;
    pid?: string;
  }) => Promise<ReminderContact>;

  toggleContactSel: (contactId: string, sel: boolean) => Promise<void>;
  setAllContactsSel: (sel: boolean) => Promise<void>;
  toggleContactOptIn: (contactId: string, optin: boolean) => Promise<void>;

  addSchedule: (input: { pid: string; cids: string[]; at: string }) => Promise<ReminderSchedule>;
  toggleScheduleEnabled: (ruleId: string, enabled: boolean) => Promise<void>;
  logManualMessage: (input: {
    cid?: string;
    name: string;
    mobile: string;
    tpl?: string;
    text: string;
  }) => Promise<void>;

  updateWhatsAppSettings: (
    patch: Partial<
      Pick<
        UserSettings,
        'instGive' | 'instReceive' | 'tplUdhaarGiven' | 'tplPaymentReceived' | 'tplBalanceReminder' | 'team'
      >
    >,
  ) => Promise<void>;

  recordBackupMeta: (kind: 'json' | 'csv', counts?: { parties: number; txns: number }) => Promise<void>;

  importBundle: (
    bundle: ParsedImportBundle,
    mode: 'merge' | 'replace',
    clearLegacyAfter?: boolean,
  ) => Promise<{ parties: number; transactions: number; contacts: number }>;
}

const LedgerContext = createContext<LedgerContextValue | null>(null);

export function useLedger(): LedgerContextValue {
  const ctx = useContext(LedgerContext);
  if (!ctx) throw new Error('useLedger must be used inside LedgerProvider');
  return ctx;
}

export const LedgerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const [fatalError, setFatalError] = useState<Error | null>(null);

  const [allParties, setAllParties] = useState<Party[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [contacts, setContacts] = useState<ReminderContact[]>([]);
  const [schedules, setSchedules] = useState<ReminderSchedule[]>([]);
  const [messages, setMessages] = useState<ReminderMessage[]>([]);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS(''));
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const [legacyBundle, setLegacyBundle] = useState<ParsedImportBundle | null>(() =>
    detectLegacyLocalStorage(),
  );

  const [toastMessage, setToastMessage] = useState('');
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(''), 5000);
  }, []);

  const dismissLegacyBanner = useCallback(() => {
    setLegacyBundle(null);
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      setProfileReady(false);
      setFatalError(null);
      if (!u) {
        setAllParties([]);
        setTransactions([]);
        setContacts([]);
        setSchedules([]);
        setMessages([]);
        setSettings(DEFAULT_SETTINGS(''));
        setSettingsLoaded(false);
        setDataLoading(false);
        return;
      }

      setDataLoading(true);
      void (async () => {
        try {
          const userRef = doc(db, 'users', u.uid);
          const snap = await getDoc(userRef);
          if (!snap.exists()) {
            await setDoc(userRef, {
              uid: u.uid,
              email: (u.email || '').slice(0, 254),
              displayName: (u.displayName || 'R.LAND User').slice(0, 120),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          const settingsRef = doc(db, 'users', u.uid, 'meta', 'settings');
          const settingsSnap = await getDoc(settingsRef);
          if (!settingsSnap.exists()) {
            const def = DEFAULT_SETTINGS(u.uid);
            await setDoc(settingsRef, {
              ...def,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          setProfileReady(true);
        } catch (error) {
          setDataLoading(false);
          setFatalError(buildFirestoreError(error, OperationType.WRITE, `users/${u.uid}`));
        }
      })();
    });
    return unsub;
  }, []);

  const uid = user?.uid ?? null;

  // Real-time Firestore listeners (strictly gated on authReady && profileReady && uid)
  useEffect(() => {
    if (!authReady || !profileReady || !uid) return;

    let loadedCount = 0;
    const markLoaded = () => {
      loadedCount += 1;
      if (loadedCount >= 5) setDataLoading(false);
    };

    const partiesPath = `users/${uid}/parties`;
    const unsubParties = onSnapshot(
      query(collection(db, partiesPath), where('ownerId', '==', uid), limit(500)),
      (snap) => {
        const list: Party[] = snap.docs.map((d) => {
          const v = d.data();
          return {
            id: String(v.id || d.id),
            ownerId: String(v.ownerId || uid),
            type: v.type === 'business' ? 'business' : 'individual',
            name: String(v.name || ''),
            firm: String(v.firm || ''),
            mobile: String(v.mobile || ''),
            email: String(v.email || ''),
            gstin: String(v.gstin || ''),
            address: String(v.address || ''),
            balance: Number(v.balance) || 0,
            added: String(v.added || ''),
            updated: String(v.updated || ''),
            removed: Boolean(v.removed),
            removedAt: String(v.removedAt || ''),
          };
        });
        list.sort((a, b) => a.added.localeCompare(b.added));
        setAllParties(list);
        markLoaded();
      },
      (err) => setFatalError(buildFirestoreError(err, OperationType.LIST, partiesPath)),
    );

    const txPath = `users/${uid}/transactions`;
    const unsubTx = onSnapshot(
      query(collection(db, txPath), where('ownerId', '==', uid), limit(1000)),
      (snap) => {
        const list: Transaction[] = snap.docs.map((d) => {
          const v = d.data();
          return {
            id: String(v.id || d.id),
            ownerId: String(v.ownerId || uid),
            pid: String(v.pid || ''),
            kind: v.kind === 'payment' ? 'payment' : 'udhaar',
            amount: Number(v.amount) || 0,
            date: String(v.date || ''),
            mode: (v.mode || '') as PaymentMode,
            note: String(v.note || ''),
            no: String(v.no || ''),
            ts: Number(v.ts) || 0,
          };
        });
        list.sort((a, b) => a.ts - b.ts);
        setTransactions(list);
        markLoaded();
      },
      (err) => setFatalError(buildFirestoreError(err, OperationType.LIST, txPath)),
    );

    const contactsPath = `users/${uid}/contacts`;
    const unsubContacts = onSnapshot(
      query(collection(db, contactsPath), where('ownerId', '==', uid), limit(500)),
      (snap) => {
        const list: ReminderContact[] = snap.docs.map((d) => {
          const v = d.data();
          return {
            id: String(v.id || d.id),
            ownerId: String(v.ownerId || uid),
            name: String(v.name || ''),
            mobile: String(v.mobile || ''),
            kind: v.kind === 'team' ? 'team' : 'customer',
            sel: Boolean(v.sel),
            optin: Boolean(v.optin),
            optinAt: String(v.optinAt || ''),
            optoutAt: String(v.optoutAt || ''),
            pid: String(v.pid || ''),
            added: String(v.added || ''),
          };
        });
        list.sort((a, b) => a.added.localeCompare(b.added));
        setContacts(list);
        markLoaded();
      },
      (err) => setFatalError(buildFirestoreError(err, OperationType.LIST, contactsPath)),
    );

    const schedulesPath = `users/${uid}/schedules`;
    const unsubSchedules = onSnapshot(
      query(collection(db, schedulesPath), where('ownerId', '==', uid), limit(300)),
      (snap) => {
        const list: ReminderSchedule[] = snap.docs.map((d) => {
          const v = d.data();
          return {
            id: String(v.id || d.id),
            ownerId: String(v.ownerId || uid),
            pid: String(v.pid || ''),
            cids: Array.isArray(v.cids) ? v.cids.map(String) : [],
            at: String(v.at || ''),
            tpl: 'balance_reminder',
            enabled: Boolean(v.enabled),
            state:
              v.state === 'fired' || v.state === 'stopped' ? v.state : 'scheduled',
            note: String(v.note || ''),
            firedAt: String(v.firedAt || ''),
            created: String(v.created || ''),
          };
        });
        list.sort((a, b) => a.created.localeCompare(b.created));
        setSchedules(list);
        markLoaded();
      },
      (err) => setFatalError(buildFirestoreError(err, OperationType.LIST, schedulesPath)),
    );

    const messagesPath = `users/${uid}/messages`;
    const unsubMessages = onSnapshot(
      query(collection(db, messagesPath), where('ownerId', '==', uid), limit(500)),
      (snap) => {
        const list: ReminderMessage[] = snap.docs.map((d) => {
          const v = d.data();
          return {
            id: String(v.id || d.id),
            ownerId: String(v.ownerId || uid),
            mode:
              v.mode === 'instant' || v.mode === 'scheduled' ? v.mode : 'manual',
            cid: String(v.cid || ''),
            name: String(v.name || ''),
            mobile: String(v.mobile || ''),
            tpl: String(v.tpl || ''),
            text: String(v.text || ''),
            status: (v.status || 'opened') as ReminderMessage['status'],
            reason: String(v.reason || ''),
            tx: String(v.tx || ''),
            rid: String(v.rid || ''),
            ts: Number(v.ts) || 0,
          };
        });
        list.sort((a, b) => a.ts - b.ts);
        setMessages(list);
        markLoaded();
      },
      (err) => setFatalError(buildFirestoreError(err, OperationType.LIST, messagesPath)),
    );

    const settingsPath = `users/${uid}/meta/settings`;
    const unsubSettings = onSnapshot(
      doc(db, settingsPath),
      (snap) => {
        if (snap.exists()) {
          const v = snap.data();
          setSettings({
            ownerId: uid,
            instGive: typeof v.instGive === 'boolean' ? v.instGive : true,
            instReceive: typeof v.instReceive === 'boolean' ? v.instReceive : true,
            tplUdhaarGiven: Boolean(v.tplUdhaarGiven),
            tplPaymentReceived: Boolean(v.tplPaymentReceived),
            tplBalanceReminder: Boolean(v.tplBalanceReminder),
            team: Array.isArray(v.team) ? v.team.map(String) : [],
            lastJsonBackup: String(v.lastJsonBackup || ''),
            lastCsvExport: String(v.lastCsvExport || ''),
            lastJsonParties: Number(v.lastJsonParties) || 0,
            lastJsonTxns: Number(v.lastJsonTxns) || 0,
          });
        } else {
          setSettings(DEFAULT_SETTINGS(uid));
        }
        setSettingsLoaded(true);
      },
      (err) => setFatalError(buildFirestoreError(err, OperationType.GET, settingsPath)),
    );

    return () => {
      unsubParties();
      unsubTx();
      unsubContacts();
      unsubSchedules();
      unsubMessages();
      unsubSettings();
    };
  }, [authReady, profileReady, uid]);

  const parties = useMemo(() => allParties.filter((p) => !p.removed), [allParties]);
  const removedParties = useMemo(() => allParties.filter((p) => p.removed), [allParties]);

  // Periodic schedule evaluator (only runs when scheduled reminders exist and user is signed in)
  const evalSchedulesRef = useRef<() => Promise<number>>(async () => 0);
  evalSchedulesRef.current = async () => {
    if (!uid || !settingsLoaded) return 0;
    const now = Date.now();
    let stoppedCount = 0;
    const dueRules = schedules.filter((r) => r.state === 'scheduled');
    if (!dueRules.length) return 0;

    for (const r of dueRules) {
      const p = parties.find((x) => x.id === r.pid);
      if (!p) continue;
      const b = computeBalance(p, transactions);
      if (b <= 0) {
        const rPath = `users/${uid}/schedules/${r.id}`;
        try {
          await updateDoc(doc(db, rPath), {
            state: 'stopped',
            enabled: false,
            note: `Stopped automatically: balance became zero on ${formatDate(new Date())}`,
            updatedAt: serverTimestamp(),
          });
          stoppedCount += 1;
        } catch (err) {
          buildFirestoreError(err, OperationType.UPDATE, rPath);
        }
        continue;
      }

      if (r.enabled && new Date(r.at).getTime() <= now) {
        const vals = [nameOf(p), '', formatDate(new Date()), inr2(b), ''];
        for (const cid of r.cids) {
          const c = contacts.find((x) => x.id === cid);
          if (!c) continue;
          let st: ReminderMessage['status'] = 'queued';
          let why = '';
          if (!c.optin) {
            st = 'blocked';
            why = 'No WhatsApp opt-in';
          } else if (!settings.tplBalanceReminder) {
            st = 'blocked';
            why = 'Template not approved';
          } else if (!c.sel) {
            st = 'blocked';
            why = 'Contact turned off';
          }
          const mid = newId();
          const mPath = `users/${uid}/messages/${mid}`;
          try {
            await setDoc(doc(db, mPath), {
              id: mid,
              ownerId: uid,
              mode: 'scheduled',
              cid: c.id,
              name: c.name,
              mobile: c.mobile,
              tpl: WA_TEMPLATES.balance_reminder.n,
              text: fillTemplate('balance_reminder', vals).slice(0, 1000),
              status: st,
              reason: why,
              tx: '',
              rid: r.id,
              ts: Date.now(),
              createdAt: serverTimestamp(),
            });
          } catch (err) {
            buildFirestoreError(err, OperationType.CREATE, mPath);
          }
        }
        const rPath = `users/${uid}/schedules/${r.id}`;
        try {
          await updateDoc(doc(db, rPath), {
            state: 'fired',
            firedAt: new Date().toISOString(),
            note: `Queued for the WhatsApp API on ${formatDate(new Date())}`,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          buildFirestoreError(err, OperationType.UPDATE, rPath);
        }
      }
    }
    return stoppedCount;
  };

  const initialEvalUidRef = useRef<string | null>(null);
  useEffect(() => {
    if (!uid || !profileReady || !settingsLoaded || dataLoading) return;
    if (initialEvalUidRef.current !== uid) {
      initialEvalUidRef.current = uid;
      void evalSchedulesRef.current();
    }
    const timer = window.setInterval(() => {
      void evalSchedulesRef.current();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [uid, profileReady, settingsLoaded, dataLoading]);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Sign-in window was closed before completing. Please try again.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Pop-up was blocked by your browser. Please allow pop-ups for this site and try again.');
      } else {
        const msg = err instanceof Error ? err.message : 'Sign-in failed. Please try again.';
        setAuthError(msg);
      }
    } finally {
      setSigningIn(false);
    }
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

  const addParty = useCallback(
    async (input: {
      type: PartyType;
      name: string;
      firm: string;
      mobile: string;
      email: string;
      gstin: string;
      address: string;
      balance: number;
    }): Promise<Party> => {
      if (!uid) throw new Error('Not authenticated');
      const id = newId();
      const now = new Date().toISOString();
      const party: Party = {
        id,
        ownerId: uid,
        type: input.type,
        name: input.name.slice(0, 80),
        firm: input.type === 'business' ? input.firm.slice(0, 100) : '',
        mobile: input.mobile,
        email: input.email.slice(0, 254),
        gstin: input.type === 'business' ? input.gstin.slice(0, 15) : '',
        address: input.address.slice(0, 250),
        balance: input.balance,
        added: now,
        updated: now,
        removed: false,
        removedAt: '',
      };
      const path = `users/${uid}/parties/${id}`;
      try {
        await setDoc(doc(db, path), {
          ...party,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
      return party;
    },
    [uid],
  );

  const updateParty = useCallback(
    async (
      partyId: string,
      updates: {
        name: string;
        firm: string;
        mobile: string;
        email: string;
        gstin: string;
        address: string;
      },
    ) => {
      if (!uid) throw new Error('Not authenticated');
      const existing = allParties.find((p) => p.id === partyId);
      if (!existing) return;
      const now = new Date().toISOString();
      const biz = existing.type === 'business';
      const path = `users/${uid}/parties/${partyId}`;
      try {
        await updateDoc(doc(db, path), {
          name: updates.name.slice(0, 80),
          firm: biz ? updates.firm.slice(0, 100) : '',
          mobile: updates.mobile,
          email: updates.email.slice(0, 254),
          gstin: biz ? updates.gstin.slice(0, 15) : '',
          address: updates.address.slice(0, 250),
          updated: now,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }

      // Sync linked reminder contact name/mobile just like original R.LAND
      const display = biz ? updates.firm : updates.name;
      for (const c of contacts) {
        if (c.pid === partyId) {
          const mobileConflict = contacts.some(
            (other) => other.id !== c.id && other.mobile === updates.mobile,
          );
          const cPath = `users/${uid}/contacts/${c.id}`;
          try {
            await updateDoc(doc(db, cPath), {
              name: display.slice(0, 80),
              mobile: mobileConflict ? c.mobile : updates.mobile,
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, cPath);
          }
        }
      }
    },
    [uid, allParties, contacts],
  );

  const removeParty = useCallback(
    async (partyId: string) => {
      if (!uid) throw new Error('Not authenticated');
      const now = new Date().toISOString();
      const path = `users/${uid}/parties/${partyId}`;
      try {
        await updateDoc(doc(db, path), {
          removed: true,
          removedAt: now,
          updated: now,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }

      // Stop scheduled reminders for this party
      const toStop = schedules.filter((r) => r.pid === partyId && r.state === 'scheduled');
      for (const r of toStop) {
        const rPath = `users/${uid}/schedules/${r.id}`;
        try {
          await updateDoc(doc(db, rPath), {
            state: 'stopped',
            enabled: false,
            note: `Stopped: party removed on ${formatDate(new Date())}`,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, rPath);
        }
      }
    },
    [uid, schedules],
  );

  const restoreParty = useCallback(
    async (partyId: string) => {
      if (!uid) throw new Error('Not authenticated');
      const now = new Date().toISOString();
      const path = `users/${uid}/parties/${partyId}`;
      try {
        await updateDoc(doc(db, path), {
          removed: false,
          removedAt: '',
          updated: now,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [uid],
  );

  const recordTransaction = useCallback(
    async (input: {
      pid: string;
      kind: 'udhaar' | 'payment';
      amount: number;
      date: string;
      mode: PaymentMode;
      note: string;
    }): Promise<{ tx: Transaction; reminderSummary: InstantReminderSummary }> => {
      if (!uid) throw new Error('Not authenticated');
      const party = parties.find((p) => p.id === input.pid);
      if (!party) throw new Error('Party not found');

      const id = newId();
      const rc = input.kind === 'payment';
      const seq = transactions.filter((x) => x.kind === input.kind).length + 1;
      const tx: Transaction = {
        id,
        ownerId: uid,
        pid: input.pid,
        kind: input.kind,
        amount: input.amount,
        date: input.date,
        mode: rc ? input.mode : '',
        note: input.note.slice(0, 200),
        no: `${rc ? 'RCT-' : 'UDH-'}${pad4(seq)}`,
        ts: Date.now(),
      };

      const txPath = `users/${uid}/transactions/${id}`;
      try {
        await setDoc(doc(db, txPath), {
          ...tx,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, txPath);
      }

      const nextTxList = [...transactions, tx];
      const newBalance = computeBalance(party, nextTxList);

      // Instant reminders evaluation
      const instOn = rc ? settings.instReceive : settings.instGive;
      const tplKey = rc ? 'payment_received' : 'udhaar_given';
      const tplApproved = rc ? settings.tplPaymentReceived : settings.tplUdhaarGiven;

      let summary: InstantReminderSummary = { sel: 0, n: 0, b: 0, stopped: 0 };
      if (!instOn) {
        summary.off = true;
      } else {
        const selected = contacts.filter((c) => c.sel);
        summary.sel = selected.length;
        const vals = [
          nameOf(party),
          inr2(tx.amount),
          formatDate(parseIsoDate(tx.date)),
          inr2(newBalance),
          refOf(tx, nextTxList),
        ];
        for (const c of selected) {
          let st: ReminderMessage['status'] = 'queued';
          let why = '';
          if (!c.optin) {
            st = 'blocked';
            why = 'No WhatsApp opt-in';
          } else if (!tplApproved) {
            st = 'blocked';
            why = 'Template not approved';
          }
          if (st === 'queued') summary.n += 1;
          else summary.b += 1;

          const mid = newId();
          const mPath = `users/${uid}/messages/${mid}`;
          try {
            await setDoc(doc(db, mPath), {
              id: mid,
              ownerId: uid,
              mode: 'instant',
              cid: c.id,
              name: c.name,
              mobile: c.mobile,
              tpl: WA_TEMPLATES[tplKey].n,
              text: fillTemplate(tplKey, vals).slice(0, 1000),
              status: st,
              reason: why,
              tx: tx.id,
              rid: '',
              ts: Date.now(),
              createdAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, mPath);
          }
        }
      }

      // Stop scheduled balance reminders if balance became zero
      if (newBalance <= 0) {
        const activeRules = schedules.filter(
          (r) => r.pid === party.id && r.state === 'scheduled',
        );
        for (const r of activeRules) {
          const rPath = `users/${uid}/schedules/${r.id}`;
          try {
            await updateDoc(doc(db, rPath), {
              state: 'stopped',
              enabled: false,
              note: `Stopped automatically: balance became zero on ${formatDate(new Date())}`,
              updatedAt: serverTimestamp(),
            });
            summary.stopped += 1;
          } catch (err) {
            handleFirestoreError(err, OperationType.UPDATE, rPath);
          }
        }
      }

      return { tx, reminderSummary: summary };
    },
    [uid, parties, transactions, contacts, schedules, settings],
  );

  const addContact = useCallback(
    async (input: {
      name: string;
      mobile: string;
      kind: 'customer' | 'team';
      optin: boolean;
      pid?: string;
    }): Promise<ReminderContact> => {
      if (!uid) throw new Error('Not authenticated');
      const id = newId();
      const now = new Date().toISOString();
      const contact: ReminderContact = {
        id,
        ownerId: uid,
        name: input.name.slice(0, 80),
        mobile: input.mobile,
        kind: input.kind,
        sel: true,
        optin: input.optin,
        optinAt: input.optin ? now : '',
        optoutAt: '',
        pid: (input.pid || '').slice(0, 128),
        added: now,
      };
      const path = `users/${uid}/contacts/${id}`;
      try {
        await setDoc(doc(db, path), {
          ...contact,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
      return contact;
    },
    [uid],
  );

  const toggleContactSel = useCallback(
    async (contactId: string, sel: boolean) => {
      if (!uid) return;
      const path = `users/${uid}/contacts/${contactId}`;
      try {
        await updateDoc(doc(db, path), { sel, updatedAt: serverTimestamp() });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [uid],
  );

  const setAllContactsSel = useCallback(
    async (sel: boolean) => {
      if (!uid) return;
      const toUpdate = contacts.filter((c) => c.sel !== sel);
      if (!toUpdate.length) return;
      try {
        for (let i = 0; i < toUpdate.length; i += 400) {
          const batch = writeBatch(db);
          toUpdate.slice(i, i + 400).forEach((c) => {
            batch.update(doc(db, `users/${uid}/contacts/${c.id}`), {
              sel,
              updatedAt: serverTimestamp(),
            });
          });
          await batch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}/contacts`);
      }
    },
    [uid, contacts],
  );

  const toggleContactOptIn = useCallback(
    async (contactId: string, optin: boolean) => {
      if (!uid) return;
      const c = contacts.find((x) => x.id === contactId);
      const now = new Date().toISOString();
      const path = `users/${uid}/contacts/${contactId}`;
      try {
        await updateDoc(doc(db, path), {
          optin,
          optinAt: optin ? now : c?.optinAt || '',
          optoutAt: optin ? c?.optoutAt || '' : now,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [uid, contacts],
  );

  const addSchedule = useCallback(
    async (input: { pid: string; cids: string[]; at: string }): Promise<ReminderSchedule> => {
      if (!uid) throw new Error('Not authenticated');
      const id = newId();
      const now = new Date().toISOString();
      const rule: ReminderSchedule = {
        id,
        ownerId: uid,
        pid: input.pid,
        cids: input.cids.slice(0, 50),
        at: input.at.slice(0, 40),
        tpl: 'balance_reminder',
        enabled: true,
        state: 'scheduled',
        note: '',
        firedAt: '',
        created: now,
      };
      const path = `users/${uid}/schedules/${id}`;
      try {
        await setDoc(doc(db, path), {
          ...rule,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
      return rule;
    },
    [uid],
  );

  const toggleScheduleEnabled = useCallback(
    async (ruleId: string, enabled: boolean) => {
      if (!uid) return;
      const path = `users/${uid}/schedules/${ruleId}`;
      try {
        await updateDoc(doc(db, path), {
          enabled,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [uid],
  );

  const logManualMessage = useCallback(
    async (input: {
      cid?: string;
      name: string;
      mobile: string;
      tpl?: string;
      text: string;
    }) => {
      if (!uid) return;
      const id = newId();
      const path = `users/${uid}/messages/${id}`;
      const safeName = (input.name || 'Contact').trim().slice(0, 80) || 'Contact';
      const safeText = ((input.text || '').trim() || 'WhatsApp chat opened').slice(0, 1000);
      try {
        await setDoc(doc(db, path), {
          id,
          ownerId: uid,
          mode: 'manual',
          cid: (input.cid || '').slice(0, 128),
          name: safeName,
          mobile: input.mobile,
          tpl: (input.tpl || '').slice(0, 64),
          text: safeText,
          status: 'opened',
          reason: '',
          tx: '',
          rid: '',
          ts: Date.now(),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        buildFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [uid],
  );

  const updateWhatsAppSettings = useCallback(
    async (
      patch: Partial<
        Pick<
          UserSettings,
          | 'instGive'
          | 'instReceive'
          | 'tplUdhaarGiven'
          | 'tplPaymentReceived'
          | 'tplBalanceReminder'
          | 'team'
        >
      >,
    ) => {
      if (!uid) return;
      const path = `users/${uid}/meta/settings`;
      try {
        await updateDoc(doc(db, path), {
          ...patch,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [uid],
  );

  const recordBackupMeta = useCallback(
    async (kind: 'json' | 'csv', counts?: { parties: number; txns: number }) => {
      if (!uid) return;
      const now = new Date().toISOString();
      const path = `users/${uid}/meta/settings`;
      try {
        if (kind === 'json') {
          await updateDoc(doc(db, path), {
            lastJsonBackup: now,
            lastJsonParties: counts?.parties ?? parties.length,
            lastJsonTxns: counts?.txns ?? transactions.length,
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(doc(db, path), {
            lastCsvExport: now,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [uid, parties.length, transactions.length],
  );

  const importBundle = useCallback(
    async (
      bundle: ParsedImportBundle,
      mode: 'merge' | 'replace',
      clearLegacyAfter = false,
    ): Promise<{ parties: number; transactions: number; contacts: number }> => {
      if (!uid) throw new Error('Not authenticated');

      // Step 1: If replace mode, clear existing subcollections first (looping in chunks of 400)
      if (mode === 'replace') {
        const cols = ['transactions', 'schedules', 'messages', 'contacts', 'parties'];
        for (const colName of cols) {
          const colPath = `users/${uid}/${colName}`;
          while (true) {
            const snap = await getDocs(
              query(collection(db, colPath), where('ownerId', '==', uid), limit(400)),
            );
            if (snap.empty) break;
            for (const d of snap.docs) {
              await deleteDoc(d.ref);
            }
            if (snap.size < 400) break;
          }
        }
      }

      const existingPartyById = new Map<string, Party>(
        mode === 'replace' ? [] : allParties.map((p) => [p.id, p]),
      );
      const existingPartyByMobile = new Map<string, Party>(
        mode === 'replace' ? [] : allParties.map((p) => [p.mobile, p]),
      );
      const existingPartyByGstin = new Map<string, Party>(
        mode === 'replace'
          ? []
          : allParties.filter((p) => Boolean(p.gstin)).map((p) => [p.gstin, p]),
      );
      const existingTxIds = new Set(mode === 'replace' ? [] : transactions.map((t) => t.id));
      const existingContactById = new Map<string, ReminderContact>(
        mode === 'replace' ? [] : contacts.map((c) => [c.id, c]),
      );
      const existingContactByMobile = new Map<string, ReminderContact>(
        mode === 'replace' ? [] : contacts.map((c) => [c.mobile, c]),
      );
      const existingSchedIds = new Set(mode === 'replace' ? [] : schedules.map((s) => s.id));
      const existingMsgIds = new Set(mode === 'replace' ? [] : messages.map((m) => m.id));

      // Step 2: Write parties FIRST (so Firestore hasParty() checks pass for transactions & schedules)
      // Remap duplicate parties in merge mode (or within the bundle) to their canonical Firestore party ID.
      const validPartyIds = new Set<string>(existingPartyById.keys());
      const partyIdRemap = new Map<string, string>();
      const seenBundleMobiles = new Map<string, string>();
      let importedPartiesCount = 0;

      for (const p of bundle.parties) {
        const matchedExisting =
          mode === 'merge'
            ? existingPartyById.get(p.id) ||
              existingPartyByMobile.get(p.mobile) ||
              (p.gstin ? existingPartyByGstin.get(p.gstin) : undefined)
            : undefined;
        if (matchedExisting) {
          partyIdRemap.set(p.id, matchedExisting.id);
          validPartyIds.add(matchedExisting.id);
          continue;
        }
        const alreadyInBundleId = seenBundleMobiles.get(p.mobile);
        if (alreadyInBundleId) {
          partyIdRemap.set(p.id, alreadyInBundleId);
          continue;
        }
        seenBundleMobiles.set(p.mobile, p.id);
        partyIdRemap.set(p.id, p.id);
        validPartyIds.add(p.id);
        importedPartiesCount += 1;

        const path = `users/${uid}/parties/${p.id}`;
        try {
          await setDoc(doc(db, path), {
            ...p,
            ownerId: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      // Step 3: Write transactions (remapping pid to canonical party ID)
      let importedTxCount = 0;
      for (const t of bundle.transactions) {
        if (mode === 'merge' && existingTxIds.has(t.id)) continue;
        const resolvedPid = partyIdRemap.get(t.pid) ?? t.pid;
        if (!validPartyIds.has(resolvedPid)) continue;
        importedTxCount += 1;
        const path = `users/${uid}/transactions/${t.id}`;
        try {
          await setDoc(doc(db, path), {
            ...t,
            pid: resolvedPid,
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      // Step 4: Write contacts (remapping duplicates by id/mobile and remapping linked pid)
      const contactIdRemap = new Map<string, string>();
      const seenBundleContactMobiles = new Map<string, string>();
      let importedContactsCount = 0;
      for (const c of bundle.contacts) {
        const matchedExisting =
          mode === 'merge'
            ? existingContactById.get(c.id) || existingContactByMobile.get(c.mobile)
            : undefined;
        if (matchedExisting) {
          contactIdRemap.set(c.id, matchedExisting.id);
          continue;
        }
        const alreadyInBundleCid = seenBundleContactMobiles.get(c.mobile);
        if (alreadyInBundleCid) {
          contactIdRemap.set(c.id, alreadyInBundleCid);
          continue;
        }
        seenBundleContactMobiles.set(c.mobile, c.id);
        contactIdRemap.set(c.id, c.id);
        const mappedPid = c.pid ? partyIdRemap.get(c.pid) ?? c.pid : '';
        const safePid = mappedPid && validPartyIds.has(mappedPid) ? mappedPid : '';
        importedContactsCount += 1;
        const path = `users/${uid}/contacts/${c.id}`;
        try {
          await setDoc(doc(db, path), {
            ...c,
            pid: safePid,
            ownerId: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      // Step 5: Write schedules (remapping pid and cids)
      for (const s of bundle.schedules) {
        if (mode === 'merge' && existingSchedIds.has(s.id)) continue;
        const resolvedPid = partyIdRemap.get(s.pid) ?? s.pid;
        if (!validPartyIds.has(resolvedPid)) continue;
        const resolvedCids = Array.from(
          new Set(s.cids.map((cid) => contactIdRemap.get(cid) ?? cid)),
        ).slice(0, 50);
        if (!resolvedCids.length) continue;
        const path = `users/${uid}/schedules/${s.id}`;
        try {
          await setDoc(doc(db, path), {
            ...s,
            pid: resolvedPid,
            cids: resolvedCids,
            ownerId: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      // Step 6: Write reminder messages (remapping cid when matched)
      for (const m of bundle.messages) {
        if (mode === 'merge' && existingMsgIds.has(m.id)) continue;
        const resolvedCid = m.cid ? contactIdRemap.get(m.cid) ?? m.cid : '';
        const path = `users/${uid}/messages/${m.id}`;
        try {
          await setDoc(doc(db, path), {
            ...m,
            cid: resolvedCid.slice(0, 128),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      if (bundle.settings) {
        const sPath = `users/${uid}/meta/settings`;
        const importedTeam = (bundle.settings.team ?? []).map(
          (cid) => contactIdRemap.get(cid) ?? cid,
        );
        const mergedTeam =
          mode === 'merge'
            ? Array.from(new Set([...settings.team, ...importedTeam])).slice(0, 50)
            : Array.from(new Set(importedTeam)).slice(0, 50);
        try {
          await updateDoc(doc(db, sPath), {
            instGive: bundle.settings.instGive ?? settings.instGive,
            instReceive: bundle.settings.instReceive ?? settings.instReceive,
            tplUdhaarGiven: bundle.settings.tplUdhaarGiven ?? settings.tplUdhaarGiven,
            tplPaymentReceived: bundle.settings.tplPaymentReceived ?? settings.tplPaymentReceived,
            tplBalanceReminder: bundle.settings.tplBalanceReminder ?? settings.tplBalanceReminder,
            team: mergedTeam,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, sPath);
        }
      }

      if (clearLegacyAfter) {
        clearLegacyLocalStorage();
        setLegacyBundle(null);
      }

      return {
        parties: importedPartiesCount,
        transactions: importedTxCount,
        contacts: importedContactsCount,
      };
    },
    [uid, allParties, transactions, contacts, schedules, messages, settings],
  );

  const value = useMemo<LedgerContextValue>(
    () => ({
      user,
      authReady,
      dataLoading,
      signingIn,
      authError,
      signInWithGoogle,
      logout,
      parties,
      removedParties,
      allParties,
      transactions,
      contacts,
      schedules,
      messages,
      settings,
      legacyBundle,
      dismissLegacyBanner,
      toastMessage,
      showToast,
      addParty,
      updateParty,
      removeParty,
      restoreParty,
      recordTransaction,
      addContact,
      toggleContactSel,
      setAllContactsSel,
      toggleContactOptIn,
      addSchedule,
      toggleScheduleEnabled,
      logManualMessage,
      updateWhatsAppSettings,
      recordBackupMeta,
      importBundle,
    }),
    [
      user,
      authReady,
      dataLoading,
      signingIn,
      authError,
      signInWithGoogle,
      logout,
      parties,
      removedParties,
      allParties,
      transactions,
      contacts,
      schedules,
      messages,
      settings,
      legacyBundle,
      dismissLegacyBanner,
      toastMessage,
      showToast,
      addParty,
      updateParty,
      removeParty,
      restoreParty,
      recordTransaction,
      addContact,
      toggleContactSel,
      setAllContactsSel,
      toggleContactOptIn,
      addSchedule,
      toggleScheduleEnabled,
      logManualMessage,
      updateWhatsAppSettings,
      recordBackupMeta,
      importBundle,
    ],
  );

  if (fatalError) {
    throw fatalError;
  }

  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>;
};
