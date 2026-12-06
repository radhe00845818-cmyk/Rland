import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { EmptyState, WhatsAppIcon } from '../components/WhatsAppIcon';
import { useLedger } from '../context/LedgerContext';
import type { InstantReminderSummary, NavId, PaymentMode } from '../types/ledger';
import {
  buildReceiptData,
  clean,
  computeBalance,
  formatMobile,
  inr2,
  nameOf,
  partyMatchesQuery,
  round2,
  safeFilenameSegment,
  todayIso,
  validateTransaction,
} from '../utils/ledger';
import { downloadBlob, generateReceiptPdfBlob } from '../utils/receiptPdf';

interface Props {
  selectedPartyId: string;
  onSelectPartyId: (id: string) => void;
  moneyTab: 'give' | 'receive';
  onChangeMoneyTab: (tab: 'give' | 'receive') => void;
  onNavigate: (
    nav: NavId,
    opts?: { reminderTab?: 'contacts' | 'schedule' | 'history' | 'settings' },
  ) => void;
  onOpenPrintReceipt: (txId: string) => void;
  onOpenShareReceipt: (txId: string, who: 'party' | 'team') => void;
}

export const GiveReceiveMoneyView: React.FC<Props> = ({
  selectedPartyId,
  onSelectPartyId,
  moneyTab,
  onChangeMoneyTab,
  onNavigate,
  onOpenPrintReceipt,
  onOpenShareReceipt,
}) => {
  const {
    parties,
    allParties,
    transactions,
    contacts,
    settings,
    recordTransaction,
    showToast,
  } = useLedger();

  const [partySearch, setPartySearch] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [mode, setMode] = useState<PaymentMode>('Cash');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ party?: string; amount?: string; date?: string }>({});
  const [saving, setSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<{
    txId: string;
    summary: InstantReminderSummary;
  } | null>(null);

  const doneRef = useRef<HTMLElement>(null);

  const filteredParties = useMemo(
    () => parties.filter((p) => partyMatchesQuery(p, partySearch)).slice().reverse(),
    [parties, partySearch],
  );

  const effectivePartyId = useMemo(() => {
    if (filteredParties.some((p) => p.id === selectedPartyId)) return selectedPartyId;
    if (filteredParties.length) return filteredParties[0].id;
    return '';
  }, [filteredParties, selectedPartyId]);

  useEffect(() => {
    if (effectivePartyId && effectivePartyId !== selectedPartyId) {
      onSelectPartyId(effectivePartyId);
    }
  }, [effectivePartyId, selectedPartyId, onSelectPartyId]);

  const currentParty = parties.find((p) => p.id === effectivePartyId);
  const currentBalance = computeBalance(currentParty, transactions);
  const parsedAmount = parseFloat(String(amount).replace(/[₹,\s]/g, '')) || 0;
  const isReceive = moneyTab === 'receive';
  const afterBalance =
    parsedAmount > 0
      ? round2(currentBalance + (isReceive ? -parsedAmount : parsedAmount))
      : currentBalance;

  const selectedContacts = contacts.filter((c) => c.sel);
  const instantOn = isReceive ? settings.instReceive : settings.instGive;

  const lastReceipt = useMemo(
    () => (lastSaved ? buildReceiptData(lastSaved.txId, allParties, transactions) : null),
    [lastSaved, allParties, transactions],
  );

  const handleDownloadLastPdf = async () => {
    if (!lastReceipt) return;
    try {
      const blob = await generateReceiptPdfBlob(lastReceipt);
      downloadBlob(`Receipt-${safeFilenameSegment(lastReceipt.no)}.pdf`, blob);
    } catch {
      showToast('Could not create the PDF. Please use Print Receipt and choose Save as PDF.');
    }
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (saving) return;

    const { errors: txErrs, amount: validAmt } = validateTransaction(
      amount,
      date,
      isReceive ? currentBalance : 1e8,
    );
    const nextErrs: { party?: string; amount?: string; date?: string } = { ...txErrs };
    if (!currentParty) nextErrs.party = 'Choose a party.';
    setErrors(nextErrs);

    if (nextErrs.party || nextErrs.amount || nextErrs.date) {
      const firstId = nextErrs.party ? 'm-p' : nextErrs.amount ? 'm-a' : 'm-d';
      document.getElementById(firstId)?.focus();
      return;
    }

    const kind = isReceive ? 'payment' : 'udhaar';
    const cleanedNote = clean(note);

    // 10-second duplicate transaction guard
    const dup = transactions.some(
      (x) =>
        x.pid === currentParty!.id &&
        x.kind === kind &&
        x.amount === validAmt &&
        x.date === date &&
        (x.note || '') === cleanedNote &&
        Date.now() - (x.ts || 0) < 10000,
    );
    if (dup) {
      setErrors({
        amount: 'This exact entry was just saved. Change something to add it again.',
      });
      return;
    }

    setSaving(true);
    try {
      const { tx, reminderSummary } = await recordTransaction({
        pid: currentParty!.id,
        kind,
        amount: validAmt,
        date,
        mode: isReceive ? mode : '',
        note: cleanedNote,
      });
      setAmount('');
      setNote('');
      setErrors({});
      setLastSaved({ txId: tx.id, summary: reminderSummary });
      window.setTimeout(() => doneRef.current?.focus(), 40);
    } catch (err) {
      console.error('Failed to record transaction:', err);
      showToast('लेन-देन सेव नहीं हो सका। कृपया इंटरनेट जांचें और फिर प्रयास करें।');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-[22px] sm:text-[26px] font-extrabold tracking-tight">
          Give/Receive Money
        </h1>
        <p className="text-[var(--rl-mut)] mt-0.5">
          पैसे दें / लें · Record udhaar given or money received.
        </p>
      </div>

      {!parties.length ? (
        <EmptyState
          message="Add a party first, then you can record money. पहले पार्टी जोड़ें।"
          actionLabel="Add Party"
          onAction={() => onNavigate('add-party')}
        />
      ) : (
        <div className="flex flex-col gap-4 max-w-[760px]">
          {/* Post-save Confirmation Card */}
          {lastSaved && lastReceipt && (
            <section
              ref={doneRef}
              tabIndex={-1}
              className="rl-card p-4 sm:p-5 flex flex-col gap-4"
            >
              <div
                role="status"
                className="px-3.5 py-3 rounded-[10px] text-sm font-semibold bg-[var(--rl-okb)] text-[var(--rl-ok)]"
              >
                ✓ {lastReceipt.give ? 'Udhaar given' : 'Money received'} — saved.{' '}
                {lastReceipt.give ? 'उधार दर्ज हुआ' : 'पैसे दर्ज हुए'}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 tabular-nums">
                <div>
                  <span className="block text-xs text-[var(--rl-mut)]">Reference no.</span>
                  <strong className="font-semibold">{lastReceipt.no}</strong>
                </div>
                <div>
                  <span className="block text-xs text-[var(--rl-mut)]">Party</span>
                  <strong className="font-semibold">{lastReceipt.party}</strong>
                </div>
                <div>
                  <span className="block text-xs text-[var(--rl-mut)]">Amount</span>
                  <strong className="font-semibold">{inr2(lastReceipt.amount)}</strong>
                </div>
                <div>
                  <span className="block text-xs text-[var(--rl-mut)]">Current balance</span>
                  <strong className="font-semibold">{inr2(lastReceipt.now)}</strong>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleDownloadLastPdf()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-sm cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPrintReceipt(lastSaved.txId)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] text-white font-semibold text-sm cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  Print Receipt
                </button>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => onOpenShareReceipt(lastSaved.txId, 'party')}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[#178A4C] hover:bg-[#11703D] text-white font-semibold text-sm cursor-pointer whitespace-nowrap"
                >
                  <WhatsAppIcon />
                  Send Receipt to Party
                </button>
                <button
                  type="button"
                  onClick={() => onOpenShareReceipt(lastSaved.txId, 'team')}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[#178A4C] hover:bg-[#11703D] text-white font-semibold text-sm cursor-pointer whitespace-nowrap"
                >
                  <WhatsAppIcon />
                  Send Receipt to Team
                </button>
              </div>

              <div className="p-3.5 rounded-[10px] bg-[var(--rl-soft)] text-[13.5px]">
                {lastSaved.summary.off ? (
                  <>
                    Instant WhatsApp reminder is switched off for this type.{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('reminders', { reminderTab: 'settings' })}
                      className="underline font-bold cursor-pointer"
                    >
                      Settings
                    </button>
                  </>
                ) : !lastSaved.summary.sel ? (
                  <>
                    No contacts are selected for reminders.{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('reminders', { reminderTab: 'contacts' })}
                      className="underline font-bold cursor-pointer"
                    >
                      Choose contacts
                    </button>
                  </>
                ) : (
                  <>
                    Instant reminder: <strong>{lastSaved.summary.n}</strong> queued for the
                    WhatsApp Business API
                    {lastSaved.summary.b > 0 ? (
                      <>
                        , <strong>{lastSaved.summary.b}</strong> blocked (no opt-in or template not
                        approved)
                      </>
                    ) : null}
                    . <strong>Nothing is sent</strong> until the API is connected.{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('reminders', { reminderTab: 'history' })}
                      className="underline font-bold cursor-pointer"
                    >
                      View history
                    </button>
                  </>
                )}
                {lastSaved.summary.stopped > 0 && (
                  <span>
                    {' '}
                    Scheduled balance reminders for this party were stopped because the balance is
                    zero.
                  </span>
                )}
              </div>
            </section>
          )}

          {/* Transaction Form */}
          <form
            className="rl-card p-4 sm:p-5 flex flex-col gap-4"
            onSubmit={(e) => void handleSubmit(e)}
            noValidate
          >
            <fieldset>
              <legend className="text-[13px] font-semibold mb-1.5">
                Transaction type{' '}
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                  लेन-देन का प्रकार
                </small>
              </legend>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--rl-soft)] rounded-[12px] max-w-[440px]">
                {(
                  [
                    ['give', 'Give Udhaar', 'उधार दिया'],
                    ['receive', 'Receive Money', 'पैसे मिले'],
                  ] as const
                ).map(([k, label, hi]) => {
                  const active = moneyTab === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        onChangeMoneyTab(k);
                        setErrors({});
                      }}
                      aria-pressed={active}
                      className={`py-2.5 px-3 rounded-[9px] text-center font-semibold text-sm transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--rl-steel)] text-white shadow-[inset_0_0_0_1px_#3B5B7C]'
                          : 'text-[var(--rl-mut)] hover:text-[var(--rl-ink)]'
                      }`}
                    >
                      <span className="block leading-tight">{label}</span>
                      <small className="block text-xs font-medium opacity-85">{hi}</small>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="m-q" className="block text-[13px] font-semibold mb-1.5">
                  Search party{' '}
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                    पार्टी खोजें
                  </small>
                </label>
                <input
                  id="m-q"
                  type="search"
                  placeholder="Type name or mobile number"
                  autoComplete="off"
                  className="rl-input"
                  value={partySearch}
                  onChange={(e) => setPartySearch(e.target.value)}
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="m-p" className="block text-[13px] font-semibold mb-1.5">
                  Party{' '}
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">पार्टी</small>{' '}
                  <span className="text-[var(--rl-er)]">*</span>
                </label>
                <select
                  id="m-p"
                  className="rl-input"
                  value={effectivePartyId}
                  aria-invalid={Boolean(errors.party)}
                  onChange={(e) => {
                    onSelectPartyId(e.target.value);
                    if (errors.party) setErrors((p) => ({ ...p, party: '' }));
                  }}
                >
                  {filteredParties.length ? (
                    filteredParties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {nameOf(p)} · +91 {formatMobile(p.mobile)}
                      </option>
                    ))
                  ) : (
                    <option value="" disabled>
                      No party found
                    </option>
                  )}
                </select>
                {errors.party && (
                  <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                    {errors.party}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="m-a" className="block text-[13px] font-semibold mb-1.5">
                  Amount (₹){' '}
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">रकम</small>{' '}
                  <span className="text-[var(--rl-er)]">*</span>
                </label>
                <input
                  id="m-a"
                  inputMode="decimal"
                  autoComplete="off"
                  maxLength={14}
                  placeholder="0"
                  className="rl-input tabular-nums"
                  value={amount}
                  aria-invalid={Boolean(errors.amount)}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    if (errors.amount) setErrors((p) => ({ ...p, amount: '' }));
                  }}
                />
                {errors.amount && (
                  <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                    {errors.amount}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="m-d" className="block text-[13px] font-semibold mb-1.5">
                  Date{' '}
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">तारीख</small>{' '}
                  <span className="text-[var(--rl-er)]">*</span>
                </label>
                <input
                  id="m-d"
                  type="date"
                  max={todayIso()}
                  className="rl-input tabular-nums"
                  value={date}
                  aria-invalid={Boolean(errors.date)}
                  onChange={(e) => {
                    setDate(e.target.value);
                    if (errors.date) setErrors((p) => ({ ...p, date: '' }));
                  }}
                />
                {errors.date && (
                  <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                    {errors.date}
                  </div>
                )}
              </div>

              {isReceive && (
                <div className="sm:col-span-2">
                  <label htmlFor="m-mode" className="block text-[13px] font-semibold mb-1.5">
                    Payment mode{' '}
                    <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
                      भुगतान का तरीका
                    </small>
                  </label>
                  <select
                    id="m-mode"
                    className="rl-input"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as PaymentMode)}
                  >
                    <option value="Cash">Cash · नकद</option>
                    <option value="UPI">UPI</option>
                    <option value="Bank transfer">Bank transfer · बैंक</option>
                    <option value="Cheque">Cheque · चेक</option>
                  </select>
                </div>
              )}

              <div className="sm:col-span-2">
                <label htmlFor="m-n" className="block text-[13px] font-semibold mb-1.5">
                  Note (optional){' '}
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">टिप्पणी</small>
                </label>
                <input
                  id="m-n"
                  maxLength={200}
                  placeholder="e.g. goods, cash, reason"
                  className="rl-input"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
            </div>

            <div className="p-3.5 rounded-[10px] bg-[var(--rl-soft)] text-[13.5px] tabular-nums">
              Current balance <strong>{inr2(currentBalance)}</strong> → after this{' '}
              {isReceive ? 'payment' : 'udhaar'} <strong>{inr2(afterBalance)}</strong>
            </div>

            <div className="p-3.5 rounded-[10px] bg-[var(--rl-soft)] text-[13.5px]">
              {!instantOn ? (
                <>
                  Instant WhatsApp reminder is <strong>off</strong> for this type.{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('reminders', { reminderTab: 'settings' })}
                    className="underline font-bold cursor-pointer"
                  >
                    Change
                  </button>
                </>
              ) : selectedContacts.length ? (
                <>
                  Instant reminder <strong>on</strong> for {selectedContacts.length} selected
                  contact{selectedContacts.length > 1 ? 's' : ''}:{' '}
                  {selectedContacts.map((x) => x.name).join(', ')}. Only opted-in contacts with an
                  approved template get it. Not sent until the WhatsApp API is connected.
                </>
              ) : (
                <>
                  Instant reminder is on, but no contacts are selected.{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('reminders', { reminderTab: 'contacts' })}
                    className="underline font-bold cursor-pointer"
                  >
                    Choose contacts
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2.5">
              {isReceive && (
                <button
                  type="button"
                  onClick={() => {
                    if (currentParty) {
                      setAmount(String(currentBalance));
                      setErrors((p) => ({ ...p, amount: '' }));
                      document.getElementById('m-a')?.focus();
                    }
                  }}
                  className="px-4 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-sm cursor-pointer"
                >
                  Fill full balance
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
              >
                {saving
                  ? 'Saving…'
                  : isReceive
                    ? 'Receive Money · पैसे लें'
                    : 'Give Udhaar · उधार दें'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
