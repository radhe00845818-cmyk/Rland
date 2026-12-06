import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EmptyState, WhatsAppIcon } from '../components/WhatsAppIcon';
import { useLedger } from '../context/LedgerContext';
import type { NavId, ReminderContact, ReminderMessage, ReminderSchedule } from '../types/ledger';
import {
  clean,
  computeBalance,
  defaultWaMessage,
  formatDateTime,
  formatMobile,
  initialsOf,
  inr2,
  localIso,
  nameOf,
  validateMobile,
  WA_TEMPLATES,
} from '../utils/ledger';

export type ReminderTab = 'contacts' | 'schedule' | 'history' | 'settings';

interface Props {
  activeTab: ReminderTab;
  onChangeTab: (tab: ReminderTab) => void;
  selectedPartyId: string;
  onSelectPartyId: (id: string) => void;
  onNavigate: (nav: NavId) => void;
}

const StatusText: React.FC<{ label: string; tone: 'ok' | 'wn' | 'er' | 'nu' }> = ({
  label,
  tone,
}) => {
  const cls =
    tone === 'ok'
      ? 'text-[var(--rl-ok)]'
      : tone === 'wn'
        ? 'text-[var(--rl-wn)]'
        : tone === 'er'
          ? 'text-[var(--rl-er)]'
          : 'text-[var(--rl-acc)]';
  return <span className={`text-xs font-bold ${cls}`}>{label}</span>;
};

export const RemindersView: React.FC<Props> = ({
  activeTab,
  onChangeTab,
  selectedPartyId,
  onSelectPartyId,
  onNavigate,
}) => {
  const {
    parties,
    transactions,
    contacts,
    schedules,
    messages,
    settings,
    addContact,
    toggleContactSel,
    setAllContactsSel,
    toggleContactOptIn,
    addSchedule,
    toggleScheduleEnabled,
    logManualMessage,
    updateWhatsAppSettings,
    showToast,
  } = useLedger();

  // Click-to-Chat composer state
  const defaultDueParty = useMemo(
    () => parties.slice().reverse().find((p) => computeBalance(p, transactions) > 0),
    [parties, transactions],
  );
  const [waPartyId, setWaPartyId] = useState<string>('');
  const [waText, setWaText] = useState<string>('');
  const [waInitialized, setWaInitialized] = useState(false);

  useEffect(() => {
    if (!waInitialized && parties.length > 0) {
      if (defaultDueParty) {
        setWaPartyId(defaultDueParty.id);
        setWaText(defaultWaMessage(defaultDueParty, transactions));
      } else {
        setWaPartyId('');
        setWaText('नमस्ते {नाम} जी, ');
      }
      setWaInitialized(true);
    } else if (!waInitialized && !waText) {
      setWaText('नमस्ते {नाम} जी, ');
    }
  }, [waInitialized, parties.length, defaultDueParty, transactions, waText]);

  // Default team checkboxes state
  const [teamDraft, setTeamDraft] = useState<string[]>(settings.team);
  useEffect(() => {
    setTeamDraft(settings.team);
  }, [settings.team]);

  // Add contact form state
  const [cName, setCName] = useState('');
  const [cMobile, setCMobile] = useState('');
  const [cKind, setCKind] = useState<'customer' | 'team'>('customer');
  const [cOptin, setCOptin] = useState(false);
  const [cErrors, setCErrors] = useState<{ name?: string; mobile?: string }>({});
  const [cOkMsg, setCOkMsg] = useState('');
  const [cSaving, setCSaving] = useState(false);
  const cOkRef = useRef<HTMLDivElement>(null);

  // Schedule form state
  const [sPartyId, setSPartyId] = useState(selectedPartyId || (parties[parties.length - 1]?.id ?? ''));
  const [sWhen, setSWhen] = useState(() => {
    const tomorrow = new Date();
    tomorrow.setHours(10, 0, 0, 0);
    return localIso(tomorrow.getTime() + 864e5);
  });
  const [sContactIds, setSContactIds] = useState<string[]>([]);
  const [sErrors, setSErrors] = useState<{ party?: string; when?: string; contacts?: string }>({});
  const [sOkMsg, setSOkMsg] = useState('');
  const [sSaving, setSSaving] = useState(false);
  const sOkRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sPartyId && parties.length) {
      setSPartyId(selectedPartyId || parties[parties.length - 1].id);
    }
  }, [sPartyId, parties, selectedPartyId]);

  const waHrefFor = (c: ReminderContact) =>
    `https://wa.me/91${c.mobile}?text=${encodeURIComponent((waText || '').replace(/\{नाम\}/g, c.name))}`;

  const runAction = async (fn: () => Promise<unknown>, errorMessage: string) => {
    try {
      await fn();
    } catch (err) {
      console.error(errorMessage, err);
      showToast(errorMessage);
    }
  };

  const handleAddContact = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (cSaving) return;
    const n = clean(cName);
    const raw = clean(cMobile);
    const m = validateMobile(raw);
    const e: { name?: string; mobile?: string } = {};

    if (!n) e.name = 'Enter the contact’s name.';
    else if (n.length < 2) e.name = 'Name must be at least 2 characters.';

    if (!raw) e.mobile = 'Enter a mobile number.';
    else if (!m) {
      e.mobile = 'Enter a valid 10-digit Indian mobile number (starts with 6, 7, 8 or 9).';
    } else {
      const dup = contacts.find((c) => c.mobile === m);
      if (dup) e.mobile = `This number is already saved for “${dup.name}”.`;
    }

    setCErrors(e);
    if (e.name || e.mobile) {
      document.getElementById(e.name ? 'c-n' : 'c-m')?.focus();
      return;
    }

    setCSaving(true);
    try {
      await addContact({ name: n, mobile: m!, kind: cKind, optin: cOptin });
      setCName('');
      setCMobile('');
      setCOptin(false);
      setCErrors({});
      setCOkMsg(
        `“${n}” saved${
          cOptin
            ? ' and opted in for WhatsApp reminders.'
            : '. Tick “Opted in” before reminders can be queued for this contact.'
        }`,
      );
      window.setTimeout(() => cOkRef.current?.focus(), 20);
    } catch (err) {
      console.error('Failed to add contact:', err);
      showToast('संपर्क सेव नहीं हो सका। कृपया फिर प्रयास करें।');
    } finally {
      setCSaving(false);
    }
  };

  const handleSaveDefaultTeam = async () => {
    try {
      await updateWhatsAppSettings({ team: teamDraft });
      showToast(
        teamDraft.length
          ? `Default Team Recipients सेव हो गईं (${teamDraft.length})।`
          : 'Default Team Recipients हटा दी गईं।',
      );
    } catch (err) {
      console.error('Failed to save default team recipients:', err);
      showToast('डिफ़ॉल्ट टीम सेव नहीं हो सकी। कृपया फिर प्रयास करें।');
    }
  };

  const handleScheduleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (sSaving) return;
    const p = parties.find((x) => x.id === sPartyId);
    const e: { party?: string; when?: string; contacts?: string } = {};
    if (!p) e.party = 'Choose a party.';
    else if (computeBalance(p, transactions) <= 0) {
      e.party = 'This party has no balance due, so there is nothing to remind.';
    }
    if (!sWhen) e.when = 'Choose a date and time.';
    else if (new Date(sWhen).getTime() <= Date.now()) e.when = 'Choose a time in the future.';
    if (!sContactIds.length) e.contacts = 'Select at least one contact.';

    setSErrors(e);
    if (e.party || e.when || e.contacts) return;

    const dup = schedules.some(
      (r) =>
        r.pid === p!.id &&
        r.at === sWhen &&
        r.state === 'scheduled' &&
        r.cids.join(',') === sContactIds.join(','),
    );
    if (dup) {
      setSErrors({ when: 'This reminder is already scheduled.' });
      return;
    }

    setSSaving(true);
    try {
      await addSchedule({ pid: p!.id, cids: sContactIds, at: sWhen });
      onSelectPartyId(p!.id);
      setSContactIds([]);
      setSErrors({});
      setSOkMsg(`Reminder scheduled for ${formatDateTime(sWhen)}.`);
      window.setTimeout(() => sOkRef.current?.focus(), 20);
    } catch (err) {
      console.error('Failed to schedule reminder:', err);
      showToast('रिमाइंडर शेड्यूल नहीं हो सका। कृपया फिर प्रयास करें।');
    } finally {
      setSSaving(false);
    }
  };

  const handleToggleRule = async (r: ReminderSchedule, nextChecked: boolean) => {
    if (nextChecked) {
      const p = parties.find((x) => x.id === r.pid);
      if (r.state !== 'scheduled') {
        showToast('This reminder already ran or was stopped. Please schedule a new one.');
        return;
      }
      if (!p || computeBalance(p, transactions) <= 0) {
        showToast('Balance is zero, so this reminder cannot be turned on.');
        return;
      }
      if (new Date(r.at).getTime() <= Date.now()) {
        showToast('The scheduled time has passed. Please schedule a new one.');
        return;
      }
    }
    try {
      await toggleScheduleEnabled(r.id, nextChecked);
    } catch (err) {
      console.error('Failed to update reminder rule:', err);
      showToast('रिमाइंडर अपडेट नहीं हो सका। कृपया फिर प्रयास करें।');
    }
  };

  const renderMessageStatus = (m: ReminderMessage) => {
    const t = m.status;
    if (t === 'queued') return <StatusText label="Queued · API not connected" tone="wn" />;
    if (t === 'blocked')
      return <StatusText label={`Blocked · ${m.reason || ''}`} tone="er" />;
    if (t === 'sent' || t === 'delivered' || t === 'read')
      return <StatusText label={t[0].toUpperCase() + t.slice(1)} tone="ok" />;
    if (t === 'failed') return <StatusText label="Failed" tone="er" />;
    if (t === 'opened') return <StatusText label="WhatsApp opened · you send" tone="nu" />;
    return <StatusText label="Not sent" tone="nu" />;
  };

  const selectedCount = contacts.filter((c) => c.sel).length;
  const freeParties = parties.filter((p) => !contacts.some((c) => c.mobile === p.mobile));
  const teamContacts = contacts.filter((c) => c.kind === 'team');
  const savedTeamNames = settings.team
    .map((id) => contacts.find((c) => c.id === id)?.name)
    .filter(Boolean);

  return (
    <div className="max-w-[780px]">
      <div className="mb-4">
        <h1 className="text-[22px] sm:text-[26px] font-extrabold tracking-tight">
          Reminder Contacts
        </h1>
        <p className="text-[var(--rl-mut)] mt-0.5">
          रिमाइंडर संपर्क · WhatsApp reminders for your contacts.
        </p>
      </div>

      <div className="mb-4 px-3.5 py-3 rounded-[10px] text-sm font-semibold bg-[var(--rl-wnb)] text-[var(--rl-wn)]">
        WhatsApp Business API is not connected — automatic reminders are only queued,{' '}
        <strong>never sent</strong>. To message someone now, use the green{' '}
        <strong>Send WhatsApp</strong> button below. ऑटोमैटिक संदेश भेजे नहीं जाते; हरे बटन से आप
        खुद भेज सकते हैं।
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        className="grid grid-cols-4 gap-1 p-1 bg-[var(--rl-soft)] rounded-[12px] mb-4"
      >
        {(
          [
            ['contacts', 'Contacts'],
            ['schedule', 'Schedule'],
            ['history', 'History'],
            ['settings', 'Settings'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={activeTab === k}
            onClick={() => onChangeTab(k)}
            className={`py-2.5 px-1 rounded-[9px] text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === k
                ? 'bg-[var(--rl-steel)] text-white'
                : 'text-[var(--rl-mut)] hover:text-[var(--rl-ink)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* CONTACTS TAB */}
      {activeTab === 'contacts' && (
        <div className="flex flex-col gap-4">
          {/* Click-to-Chat Composer */}
          <section className="rl-card p-4 sm:p-5 flex flex-col gap-4">
            <h2 className="text-base font-bold">
              WhatsApp से भेजें{' '}
              <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                Click-to-Chat
              </small>
            </h2>
            <div className="flex flex-col gap-4">
              <div>
                <label htmlFor="wa-p" className="block text-[13px] font-semibold mb-1.5">
                  Message about{' '}
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                    किस पार्टी का मैसेज
                  </small>
                </label>
                <select
                  id="wa-p"
                  className="rl-input"
                  value={waPartyId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setWaPartyId(pid);
                    const p = parties.find((x) => x.id === pid);
                    setWaText(defaultWaMessage(p, transactions));
                  }}
                >
                  <option value="">अपना मैसेज लिखें · Custom</option>
                  {parties
                    .slice()
                    .reverse()
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {nameOf(p)} · बाकी {inr2(computeBalance(p, transactions))}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label htmlFor="wa-t" className="block text-[13px] font-semibold mb-1.5">
                  Message{' '}
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">मैसेज</small>
                </label>
                <textarea
                  id="wa-t"
                  rows={4}
                  maxLength={800}
                  className="rl-input"
                  value={waText}
                  onChange={(e) => setWaText(e.target.value)}
                />
              </div>
            </div>
            <div className="p-3.5 rounded-[10px] bg-[var(--rl-soft)] text-[13.5px]">
              नीचे किसी संपर्क के हरे <strong>Send WhatsApp</strong> बटन पर दबाएँ — WhatsApp खुलेगा
              और मैसेज पहले से लिखा होगा, <strong>Send आप खुद दबाएँगे</strong>।{' '}
              <strong>{'{नाम}'}</strong> की जगह संपर्क का नाम अपने-आप लग जाएगा। यह बिना API के चलता
              है, इसलिए डिलीवरी स्टेटस नहीं मिलता। सिर्फ़ उन्हीं को भेजें जिन्होंने सहमति दी है।
            </div>
          </section>

          {/* Default Team Recipients */}
          <section className="rl-card p-4 sm:p-5 flex flex-col gap-3">
            <h2 className="text-base font-bold">
              Default Team Recipients{' '}
              <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                रसीद पाने वाली टीम · एक बार चुनें
              </small>
            </h2>
            {teamContacts.length ? (
              <>
                <div>
                  {teamContacts.map((c) => {
                    const checked = teamDraft.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className="flex items-center gap-3 py-2.5 border-b border-[var(--rl-line)] last:border-0 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-[var(--rl-steel)]"
                          checked={checked}
                          onChange={(e) => {
                            setTeamDraft((prev) =>
                              e.target.checked
                                ? [...prev, c.id]
                                : prev.filter((id) => id !== c.id),
                            );
                          }}
                        />
                        <span className="text-sm">
                          <strong>{c.name}</strong>{' '}
                          <small className="text-xs text-[var(--rl-mut)] tabular-nums">
                            +91 {formatMobile(c.mobile)}
                          </small>
                        </span>
                      </label>
                    );
                  })}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleSaveDefaultTeam()}
                    className="px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] text-white font-semibold text-sm cursor-pointer"
                  >
                    Save as default · डिफ़ॉल्ट सेव करें
                  </button>
                </div>
                <p className="text-xs text-[var(--rl-mut)]">
                  {savedTeamNames.length
                    ? `सेव की हुई टीम: ${savedTeamNames.join(', ')}`
                    : 'अभी कोई डिफ़ॉल्ट टीम सेव नहीं है।'}
                </p>
              </>
            ) : (
              <p className="text-xs text-[var(--rl-mut)]">
                पहले नीचे “Add contact” में Type = Team member वाला संपर्क जोड़ें।
              </p>
            )}
          </section>

          {/* Add Contact Form */}
          <form
            className="rl-card p-4 sm:p-5 flex flex-col gap-4"
            onSubmit={(e) => void handleAddContact(e)}
            noValidate
          >
            <h2 className="text-base font-bold">
              Add contact{' '}
              <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">संपर्क जोड़ें</small>
            </h2>
            {cOkMsg && (
              <div
                ref={cOkRef}
                tabIndex={-1}
                role="status"
                className="px-3.5 py-3 rounded-[10px] text-sm font-semibold bg-[var(--rl-okb)] text-[var(--rl-ok)]"
              >
                {cOkMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="c-n" className="block text-[13px] font-semibold mb-1.5">
                  Name{' '}
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">नाम</small>{' '}
                  <span className="text-[var(--rl-er)]">*</span>
                </label>
                <input
                  id="c-n"
                  maxLength={60}
                  autoComplete="off"
                  placeholder="Full name"
                  className="rl-input"
                  value={cName}
                  aria-invalid={Boolean(cErrors.name)}
                  onChange={(e) => {
                    setCName(e.target.value);
                    if (cErrors.name) setCErrors((p) => ({ ...p, name: '' }));
                  }}
                />
                {cErrors.name && (
                  <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                    {cErrors.name}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="c-m" className="block text-[13px] font-semibold mb-1.5">
                  Mobile Number{' '}
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                    मोबाइल नंबर
                  </small>{' '}
                  <span className="text-[var(--rl-er)]">*</span>
                </label>
                <div className="flex">
                  <span className="grid place-items-center px-3 border border-r-0 border-[var(--rl-line)] rounded-l-[10px] bg-[var(--rl-soft)] text-[var(--rl-mut)] font-semibold">
                    +91
                  </span>
                  <input
                    id="c-m"
                    type="tel"
                    inputMode="numeric"
                    maxLength={20}
                    autoComplete="off"
                    placeholder="98765 43210"
                    className="rl-input !rounded-l-none min-w-0"
                    value={cMobile}
                    aria-invalid={Boolean(cErrors.mobile)}
                    onChange={(e) => {
                      setCMobile(e.target.value);
                      if (cErrors.mobile) setCErrors((p) => ({ ...p, mobile: '' }));
                    }}
                  />
                </div>
                {cErrors.mobile && (
                  <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                    {cErrors.mobile}
                  </div>
                )}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="c-t" className="block text-[13px] font-semibold mb-1.5">
                  Type{' '}
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">प्रकार</small>
                </label>
                <select
                  id="c-t"
                  className="rl-input"
                  value={cKind}
                  onChange={(e) => setCKind(e.target.value as 'customer' | 'team')}
                >
                  <option value="customer">Customer · ग्राहक</option>
                  <option value="team">Team member · टीम</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="flex items-start gap-2.5 text-[13px] font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    className="w-4 h-4 mt-0.5 accent-[var(--rl-steel)] shrink-0"
                    checked={cOptin}
                    onChange={(e) => setCOptin(e.target.checked)}
                  />
                  <span>
                    This person agreed to receive WhatsApp messages from my business (opt-in){' '}
                    <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                      सहमति मिली है
                    </small>
                  </span>
                </label>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={cSaving}
                className="px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
              >
                {cSaving ? 'Saving…' : 'Save contact · सेव करें'}
              </button>
            </div>
          </form>

          {/* Add from Saved Parties */}
          {freeParties.length > 0 && (
            <section className="rl-card p-4 sm:p-5">
              <h2 className="text-base font-bold mb-2">
                Add from saved parties{' '}
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                  पार्टी से जोड़ें
                </small>
              </h2>
              {freeParties
                .slice()
                .reverse()
                .map((p) => {
                  const display = nameOf(p);
                  return (
                    <div
                      key={p.id}
                      className="flex items-center gap-3 py-2.5 border-b border-[var(--rl-line)] last:border-0"
                    >
                      <span className="w-[38px] h-[38px] rounded-full bg-[var(--rl-steel)] text-white grid place-items-center font-bold text-[13px] shrink-0">
                        {initialsOf(display)}
                      </span>
                      <div className="flex-1 min-w-0 break-words">
                        <strong className="block">{display}</strong>
                        <div className="text-xs text-[var(--rl-mut)] tabular-nums">
                          +91 {formatMobile(p.mobile)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(
                            () =>
                              addContact({
                                name: display,
                                mobile: p.mobile,
                                kind: 'customer',
                                optin: false,
                                pid: p.id,
                              }),
                            'संपर्क जोड़ा नहीं जा सका। कृपया फिर प्रयास करें।',
                          )
                        }
                        className="px-3 py-2 min-h-[36px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-[13px] cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                  );
                })}
            </section>
          )}

          {/* Contacts List */}
          <section className="rl-card p-4 sm:p-5">
            <div className="flex flex-wrap justify-between items-center gap-3 mb-2">
              <h2 className="text-base font-bold">
                Contacts{' '}
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">संपर्क</small>{' '}
                <span className="text-xs font-medium text-[var(--rl-mut)] ml-1 tabular-nums">
                  {selectedCount} selected
                </span>
              </h2>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void runAction(
                      () => setAllContactsSel(true),
                      'संपर्क अपडेट नहीं हो सके। कृपया फिर प्रयास करें।',
                    )
                  }
                  className="px-3 py-1.5 rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-[13px] cursor-pointer"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runAction(
                      () => setAllContactsSel(false),
                      'संपर्क अपडेट नहीं हो सके। कृपया फिर प्रयास करें।',
                    )
                  }
                  className="px-3 py-1.5 rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-[13px] cursor-pointer"
                >
                  Clear all
                </button>
              </div>
            </div>

            {contacts.length ? (
              <div>
                {contacts.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center gap-3 py-3 border-b border-[var(--rl-line)] last:border-0"
                  >
                    <span className="w-[38px] h-[38px] rounded-full bg-[var(--rl-steel)] text-white grid place-items-center font-bold text-[13px] shrink-0">
                      {initialsOf(c.name)}
                    </span>
                    <div className="flex-1 min-w-[150px] break-words">
                      <strong className="block">{c.name}</strong>
                      <div className="text-xs text-[var(--rl-mut)] tabular-nums">
                        {c.kind === 'team' ? 'Team member' : 'Customer'} · +91{' '}
                        {formatMobile(c.mobile)} ·{' '}
                        {c.optin ? (
                          <StatusText label="Opted in" tone="ok" />
                        ) : (
                          <StatusText label="No opt-in" tone="er" />
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label className="flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-[var(--rl-steel)]"
                          checked={c.optin}
                          onChange={(e) =>
                            void runAction(
                              () => toggleContactOptIn(c.id, e.target.checked),
                              'Opt-in स्थिति सेव नहीं हो सकी।',
                            )
                          }
                        />
                        Opted in
                      </label>
                      <label className="flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          className="w-4 h-4 accent-[var(--rl-steel)]"
                          checked={c.sel}
                          onChange={(e) =>
                            void runAction(
                              () => toggleContactSel(c.id, e.target.checked),
                              'रिमाइंडर चयन सेव नहीं हो सका।',
                            )
                          }
                        />
                        Send reminders
                      </label>
                    </div>
                    <a
                      href={waHrefFor(c)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        void logManualMessage({
                          cid: c.id,
                          name: c.name,
                          mobile: c.mobile,
                          text: (waText || '').replace(/\{नाम\}/g, c.name),
                        })
                      }
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3.5 py-2.5 min-h-[42px] rounded-[10px] bg-[#178A4C] hover:bg-[#11703D] text-white font-semibold text-sm whitespace-nowrap"
                    >
                      <WhatsAppIcon />
                      Send WhatsApp
                    </a>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm py-2">
                <strong>No Records Yet</strong>
                <br />
                <span className="text-xs text-[var(--rl-mut)]">
                  अभी कोई संपर्क नहीं। Add a contact above.
                </span>
              </p>
            )}
          </section>
        </div>
      )}

      {/* SCHEDULE TAB */}
      {activeTab === 'schedule' && (
        <div className="flex flex-col gap-4">
          {parties.length ? (
            <form
              className="rl-card p-4 sm:p-5 flex flex-col gap-4"
              onSubmit={(e) => void handleScheduleSubmit(e)}
              noValidate
            >
              <h2 className="text-base font-bold">
                Schedule a balance reminder{' '}
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                  समय तय करें
                </small>
              </h2>
              {sOkMsg && (
                <div
                  ref={sOkRef}
                  tabIndex={-1}
                  role="status"
                  className="px-3.5 py-3 rounded-[10px] text-sm font-semibold bg-[var(--rl-okb)] text-[var(--rl-ok)]"
                >
                  {sOkMsg}
                </div>
              )}

              <div>
                <label htmlFor="s-p" className="block text-[13px] font-semibold mb-1.5">
                  Party{' '}
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">पार्टी</small>{' '}
                  <span className="text-[var(--rl-er)]">*</span>
                </label>
                <select
                  id="s-p"
                  className="rl-input"
                  value={sPartyId}
                  aria-invalid={Boolean(sErrors.party)}
                  onChange={(e) => {
                    setSPartyId(e.target.value);
                    if (sErrors.party) setSErrors((p) => ({ ...p, party: '' }));
                  }}
                >
                  {parties
                    .slice()
                    .reverse()
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {nameOf(p)} · due {inr2(computeBalance(p, transactions))}
                      </option>
                    ))}
                </select>
                {sErrors.party && (
                  <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                    {sErrors.party}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="s-w" className="block text-[13px] font-semibold mb-1.5">
                  Date and time{' '}
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                    तारीख और समय
                  </small>{' '}
                  <span className="text-[var(--rl-er)]">*</span>
                </label>
                <input
                  id="s-w"
                  type="datetime-local"
                  min={localIso(Date.now())}
                  className="rl-input tabular-nums"
                  value={sWhen}
                  aria-invalid={Boolean(sErrors.when)}
                  onChange={(e) => {
                    setSWhen(e.target.value);
                    if (sErrors.when) setSErrors((p) => ({ ...p, when: '' }));
                  }}
                />
                {sErrors.when && (
                  <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                    {sErrors.when}
                  </div>
                )}
              </div>

              <div>
                <span className="block text-[13px] font-semibold mb-1.5">
                  Send to{' '}
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                    किसे भेजें
                  </small>{' '}
                  <span className="text-[var(--rl-er)]">*</span>
                </span>
                {contacts.length ? (
                  <div>
                    {contacts.map((c) => {
                      const eligible = c.optin && c.sel;
                      const checked = sContactIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className={`flex items-center gap-3 py-2.5 border-b border-[var(--rl-line)] last:border-0 ${
                            eligible ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!eligible}
                            className="w-4 h-4 accent-[var(--rl-steel)]"
                            checked={checked}
                            onChange={(e) => {
                              setSContactIds((prev) =>
                                e.target.checked
                                  ? [...prev, c.id]
                                  : prev.filter((id) => id !== c.id),
                              );
                              if (sErrors.contacts) setSErrors((p) => ({ ...p, contacts: '' }));
                            }}
                          />
                          <span className="text-sm">
                            <strong>{c.name}</strong>{' '}
                            <small className="text-xs text-[var(--rl-mut)] tabular-nums">
                              {c.kind === 'team' ? 'Team' : 'Customer'} · +91{' '}
                              {formatMobile(c.mobile)}
                              {!eligible ? ` · ${c.optin ? 'turned off' : 'no opt-in'}` : ''}
                            </small>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--rl-mut)]">
                    No contacts yet. Add contacts first.
                  </p>
                )}
                {sErrors.contacts && (
                  <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                    {sErrors.contacts}
                  </div>
                )}
              </div>

              <div className="p-3.5 rounded-[10px] bg-[var(--rl-soft)] text-[13.5px]">
                Template: <strong>{WA_TEMPLATES.balance_reminder.n}</strong> —{' '}
                {settings.tplBalanceReminder ? (
                  'marked approved'
                ) : (
                  <>
                    <strong>not marked approved</strong>, so messages will be blocked
                  </>
                )}
                . This reminder stops by itself when the party’s balance reaches zero.
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={sSaving}
                  className="px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
                >
                  {sSaving ? 'Scheduling…' : 'Schedule reminder · तय करें'}
                </button>
              </div>
            </form>
          ) : (
            <EmptyState
              message="Add a party first. पहले पार्टी जोड़ें।"
              actionLabel="Add Party"
              onAction={() => onNavigate('add-party')}
            />
          )}

          <section className="rl-card p-4 sm:p-5">
            <h2 className="text-base font-bold mb-2">
              Scheduled reminders{' '}
              <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">तय किए गए</small>
            </h2>
            {schedules.length ? (
              <div>
                {schedules
                  .slice()
                  .reverse()
                  .map((r) => {
                    const p = parties.find((x) => x.id === r.pid);
                    const names = r.cids
                      .map((id) => contacts.find((c) => c.id === id)?.name)
                      .filter(Boolean);
                    return (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center gap-3 py-3 border-b border-[var(--rl-line)] last:border-0"
                      >
                        <div className="flex-1 min-w-[160px] break-words">
                          <div className="flex flex-wrap items-center gap-2">
                            <strong>{p ? nameOf(p) : 'Party'}</strong>
                            <span className="text-[var(--rl-mut)]">·</span>
                            {r.state === 'stopped' ? (
                              <StatusText label="Stopped · balance zero" tone="ok" />
                            ) : r.state === 'fired' ? (
                              <StatusText label="Queued for API" tone="wn" />
                            ) : r.enabled ? (
                              <StatusText label="Scheduled" tone="nu" />
                            ) : (
                              <StatusText label="Disabled" tone="er" />
                            )}
                          </div>
                          <div className="text-xs text-[var(--rl-mut)] tabular-nums">
                            {formatDateTime(r.at)} · {names.join(', ') || '—'}
                          </div>
                          {r.note && <div className="text-xs text-[var(--rl-mut)]">{r.note}</div>}
                        </div>
                        <label className="flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            className="w-4 h-4 accent-[var(--rl-steel)]"
                            checked={r.enabled}
                            onChange={(e) => void handleToggleRule(r, e.target.checked)}
                          />
                          {r.enabled ? 'On' : 'Off'}
                        </label>
                      </div>
                    );
                  })}
              </div>
            ) : (
              <p className="text-sm py-2">
                <strong>No Records Yet</strong>
                <br />
                <span className="text-xs text-[var(--rl-mut)]">अभी कोई शेड्यूल नहीं।</span>
              </p>
            )}
            <p className="text-xs text-[var(--rl-mut)] mt-3">
              Schedules are checked while R.LAND is open. Sending on time when the app is closed
              needs the server side of the WhatsApp Business API.
            </p>
          </section>
        </div>
      )}

      {/* HISTORY TAB */}
      {activeTab === 'history' && (
        <section className="rl-card p-4 sm:p-5">
          <h2 className="text-base font-bold mb-2">
            Message history{' '}
            <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">संदेश इतिहास</small>
          </h2>
          {messages.length ? (
            <>
              <p className="text-xs text-[var(--rl-mut)] mb-3 tabular-nums">
                {messages.length} total ·{' '}
                {messages.filter((m) => m.status === 'queued' || m.status === 'not_sent').length}{' '}
                waiting for API · {messages.filter((m) => m.status === 'blocked').length} blocked.
                Delivery status (sent, delivered, read, failed) will update here once the WhatsApp
                Business API is connected.
              </p>
              <div>
                {messages
                  .slice(-50)
                  .reverse()
                  .map((m) => (
                    <div
                      key={m.id}
                      className="py-3 border-b border-[var(--rl-line)] last:border-0 break-words"
                    >
                      <div className="font-bold tabular-nums">
                        {m.name} · +91 {formatMobile(m.mobile)}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 my-1">
                        {renderMessageStatus(m)}
                        <span className="text-[var(--rl-mut)]">·</span>
                        <StatusText
                          label={
                            m.mode === 'scheduled'
                              ? 'Scheduled'
                              : m.mode === 'manual'
                                ? 'Manual'
                                : 'Instant'
                          }
                          tone="nu"
                        />
                      </div>
                      <div className="text-xs text-[var(--rl-mut)] tabular-nums">
                        {formatDateTime(m.ts)}
                        {m.tpl ? ` · ${m.tpl}` : ''}
                      </div>
                      <div className="text-xs text-[var(--rl-mut)] mt-0.5">{m.text}</div>
                    </div>
                  ))}
              </div>
              {messages.length > 50 && (
                <p className="text-xs text-[var(--rl-mut)] mt-2">
                  Showing the latest 50 of {messages.length}.
                </p>
              )}
            </>
          ) : (
            <p className="text-sm py-2">
              <strong>No Records Yet</strong>
              <br />
              <span className="text-xs text-[var(--rl-mut)]">
                Messages appear here after you give or receive money, or when a schedule runs.
              </span>
            </p>
          )}
        </section>
      )}

      {/* SETTINGS TAB */}
      {activeTab === 'settings' && (
        <div className="flex flex-col gap-4">
          <section className="rl-card p-4 sm:p-5">
            <h2 className="text-base font-bold mb-2">
              WhatsApp Business API{' '}
              <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">कनेक्शन</small>
            </h2>
            <p className="mb-2">
              <StatusText label="Not connected (Manual Click-to-Chat active)" tone="er" />
            </p>
            <p className="text-xs text-[var(--rl-mut)] leading-relaxed">
              R.LAND is built for the official WhatsApp Business Platform (Cloud API) only. To go
              live with automated background sending, you need a verified Meta Business Manager
              account, a WhatsApp Business phone number, approved message templates, a server-side
              Cloud API access token, a webhook endpoint for delivery receipts, and a cloud cron
              scheduler. Never type API tokens into this page. Until connected, automatic reminders
              are queued safely while manual Click-to-Chat and PDF Web Share work immediately.
            </p>
          </section>

          <section className="rl-card p-4 sm:p-5">
            <h2 className="text-base font-bold mb-2">
              Instant reminders{' '}
              <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                तुरंत रिमाइंडर
              </small>
            </h2>
            <label className="flex items-center gap-3 py-3 border-b border-[var(--rl-line)] cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 accent-[var(--rl-steel)]"
                checked={settings.instGive}
                onChange={(e) =>
                  void runAction(
                    () => updateWhatsAppSettings({ instGive: e.target.checked }),
                    'सेटिंग सेव नहीं हो सकी।',
                  )
                }
              />
              <span className="text-sm">
                <strong>Udhaar given</strong>{' '}
                <small className="text-xs text-[var(--rl-mut)]">
                  queue a message right after saving
                </small>
              </span>
            </label>
            <label className="flex items-center gap-3 py-3 cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 accent-[var(--rl-steel)]"
                checked={settings.instReceive}
                onChange={(e) =>
                  void runAction(
                    () => updateWhatsAppSettings({ instReceive: e.target.checked }),
                    'सेटिंग सेव नहीं हो सकी।',
                  )
                }
              />
              <span className="text-sm">
                <strong>Money received</strong>{' '}
                <small className="text-xs text-[var(--rl-mut)]">
                  queue a message right after saving
                </small>
              </span>
            </label>
          </section>

          <section className="rl-card p-4 sm:p-5">
            <h2 className="text-base font-bold mb-2">
              Message templates{' '}
              <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">टेम्पलेट</small>
            </h2>
            <p className="text-xs text-[var(--rl-mut)] mb-3">
              WhatsApp only allows pre-approved templates. Tick a template only after WhatsApp has
              approved it in your Business Manager. Unapproved templates are never used.
            </p>

            {(
              [
                ['udhaar_given', 'tplUdhaarGiven', settings.tplUdhaarGiven],
                ['payment_received', 'tplPaymentReceived', settings.tplPaymentReceived],
                ['balance_reminder', 'tplBalanceReminder', settings.tplBalanceReminder],
              ] as const
            ).map(([k, field, approved]) => (
              <label
                key={k}
                className="flex items-start gap-3 py-3 border-b border-[var(--rl-line)] last:border-0 cursor-pointer"
              >
                <input
                  type="checkbox"
                  className="w-4 h-4 mt-1 accent-[var(--rl-steel)] shrink-0"
                  checked={approved}
                  onChange={(e) =>
                    void runAction(
                      () => updateWhatsAppSettings({ [field]: e.target.checked }),
                      'टेम्पलेट सेटिंग सेव नहीं हो सकी।',
                    )
                  }
                />
                <span className="text-sm">
                  <strong>{WA_TEMPLATES[k].n}</strong>{' '}
                  <span className="mx-1 text-[var(--rl-mut)]">·</span>
                  {approved ? (
                    <StatusText label="Approved" tone="ok" />
                  ) : (
                    <StatusText label="Not approved" tone="er" />
                  )}
                  <div className="text-xs text-[var(--rl-mut)] font-medium mt-0.5">
                    {WA_TEMPLATES[k].t}
                  </div>
                </span>
              </label>
            ))}
          </section>
        </div>
      )}
    </div>
  );
};
