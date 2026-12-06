import React, { useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { EmptyState } from '../components/WhatsAppIcon';
import { useLedger } from '../context/LedgerContext';
import type { NavId, Party } from '../types/ledger';
import {
  clean,
  computeBalance,
  formatDate,
  formatMobile,
  initialsOf,
  inr2,
  nameOf,
  partyMatchesQuery,
  partyTypeLabel,
  validateGstin,
  validateMobile,
} from '../utils/ledger';

interface Props {
  onNavigate: (nav: NavId) => void;
  onViewPartyHistory: (partyId: string) => void;
}

export const ManagePartiesView: React.FC<Props> = ({ onNavigate, onViewPartyHistory }) => {
  const {
    parties,
    removedParties,
    transactions,
    contacts,
    updateParty,
    removeParty,
    restoreParty,
    showToast,
  } = useLedger();

  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [saving, setSaving] = useState(false);

  // Edit form state
  const [epName, setEpName] = useState('');
  const [epFirm, setEpFirm] = useState('');
  const [epMobile, setEpMobile] = useState('');
  const [epEmail, setEpEmail] = useState('');
  const [epGstin, setEpGstin] = useState('');
  const [epAddress, setEpAddress] = useState('');
  const [epErrors, setEpErrors] = useState<Record<string, string>>({});

  const okRef = useRef<HTMLDivElement>(null);

  const editingParty = editingId ? parties.find((p) => p.id === editingId) : undefined;
  const removingParty = confirmRemoveId
    ? parties.find((p) => p.id === confirmRemoveId)
    : undefined;

  const startEdit = (p: Party) => {
    setEditingId(p.id);
    setEpName(p.name);
    setEpFirm(p.firm);
    setEpMobile(formatMobile(p.mobile));
    setEpEmail(p.email || '');
    setEpGstin(p.gstin || '');
    setEpAddress(p.address || '');
    setEpErrors({});
    setStatusMsg('');
  };

  const handleEditSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!editingParty || saving) return;
    const biz = editingParty.type === 'business';
    const e: Record<string, string> = {};
    const allExisting = [...parties, ...removedParties];

    const nm = clean(epName);
    if (!nm) e.name = biz ? 'Enter the contact person’s name.' : 'Enter the customer’s name.';
    else if (nm.length < 2) e.name = 'Name must be at least 2 characters.';
    else if (!/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u.test(nm)) {
      e.name = 'Use letters only (spaces and . ’ - are allowed).';
    }

    let fm = '';
    if (biz) {
      fm = clean(epFirm);
      if (!fm) e.firm = 'Enter the business or firm name.';
      else if (fm.length < 2 || !/[\p{L}\p{N}]/u.test(fm) || /[<>]/.test(fm)) {
        e.firm = 'Enter a valid business or firm name.';
      }
    }

    const rawM = clean(epMobile);
    const mb = validateMobile(rawM);
    if (!rawM) e.mobile = 'Enter a mobile number.';
    else if (!mb) {
      e.mobile = 'Enter a valid 10-digit Indian mobile number (starts with 6, 7, 8 or 9).';
    } else {
      const dup = allExisting.find((x) => x.id !== editingParty.id && x.mobile === mb);
      if (dup) {
        e.mobile = `This mobile number belongs to “${nameOf(dup)}”${dup.removed ? ' (removed party)' : ''}.`;
      }
    }

    const em = clean(epEmail).toLowerCase();
    if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      e.email = 'Enter a valid email address.';
    }

    let gs = '';
    if (biz) {
      gs = clean(epGstin).replace(/\s/g, '').toUpperCase();
      if (gs) {
        if (gs.length !== 15) e.gstin = 'GSTIN must be exactly 15 characters.';
        else if (!validateGstin(gs)) e.gstin = 'This GSTIN isn’t valid. Please check it.';
        else {
          const dup = allExisting.find((x) => x.id !== editingParty.id && x.gstin === gs);
          if (dup) e.gstin = `This GSTIN belongs to “${nameOf(dup)}”.`;
        }
      }
    }

    const ad = String(epAddress || '').replace(/[ \t]+/g, ' ').trim();
    if (ad.length > 250) e.address = 'Keep the address within 250 characters.';

    setEpErrors(e);
    const firstBad = ['name', 'firm', 'mobile', 'email', 'gstin', 'address'].find((k) => e[k]);
    if (firstBad) {
      document.getElementById(`ep-${firstBad}`)?.focus();
      return;
    }

    const oldMobile = editingParty.mobile;
    setSaving(true);
    try {
      await updateParty(editingParty.id, {
        name: nm,
        firm: fm,
        mobile: mb!,
        email: em,
        gstin: gs,
        address: ad,
      });
      const displayName = biz ? fm : nm;
      const separateOldContact = contacts.some(
        (c) => c.mobile === oldMobile && c.pid !== editingParty.id,
      );
      setStatusMsg(
        `“${displayName}” की जानकारी सेव हो गई।${
          oldMobile !== mb
            ? ` नया नंबर अब रसीद भेजने और रिमाइंडर में इस्तेमाल होगा।${
                separateOldContact
                  ? ' रिमाइंडर संपर्कों में पुराना नंबर अलग से सेव है — ज़रूरत हो तो वहाँ भी बदलें।'
                  : ''
              }`
            : ''
        }`,
      );
      setEditingId(null);
      window.setTimeout(() => okRef.current?.focus(), 20);
    } catch (err) {
      console.error('Failed to update party:', err);
      showToast('पार्टी अपडेट नहीं हो सकी। कृपया फिर प्रयास करें।');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmRemove = async () => {
    if (!removingParty || saving) return;
    setSaving(true);
    try {
      await removeParty(removingParty.id);
      setStatusMsg(
        `“${nameOf(removingParty)}” हटा दी गई। इसका इतिहास और रसीदें सुरक्षित हैं — नीचे “Removed Parties” में देखें या Restore करें।`,
      );
      setConfirmRemoveId(null);
      window.setTimeout(() => okRef.current?.focus(), 20);
    } catch (err) {
      console.error('Failed to remove party:', err);
      showToast('पार्टी हटाई नहीं जा सकी। कृपया फिर प्रयास करें।');
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async (p: Party) => {
    const conflict = parties.find(
      (x) => x.mobile === p.mobile || (p.gstin && x.gstin === p.gstin),
    );
    if (conflict) {
      showToast(
        `इसी नंबर/GSTIN की दूसरी पार्टी “${nameOf(conflict)}” मौजूद है, इसलिए Restore नहीं हो सका।`,
      );
      return;
    }
    try {
      await restoreParty(p.id);
      setStatusMsg(`“${nameOf(p)}” वापस जोड़ दी गई। इतिहास और रसीदें पहले जैसी हैं।`);
      showToast('Party restore हो गई।');
    } catch (err) {
      console.error('Failed to restore party:', err);
      showToast('पार्टी रिस्टोर नहीं हो सकी। कृपया फिर प्रयास करें।');
    }
  };

  if (editingParty) {
    const biz = editingParty.type === 'business';
    return (
      <div>
        <div className="mb-5">
          <h1 className="text-[22px] sm:text-[26px] font-extrabold tracking-tight">Edit Party</h1>
          <p className="text-[var(--rl-mut)] mt-0.5">
            पार्टी बदलें · {partyTypeLabel(editingParty)}
          </p>
        </div>

        <form
          className="rl-card p-4 sm:p-5 max-w-[760px] flex flex-col gap-4"
          onSubmit={(e) => void handleEditSubmit(e)}
          noValidate
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ep-name" className="block text-[13px] font-semibold mb-1.5">
                {biz ? 'Contact Person Name' : 'Customer Name'}
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1.5">
                  {biz ? 'संपर्क व्यक्ति का नाम' : 'ग्राहक का नाम'}
                </small>{' '}
                <span className="text-[var(--rl-er)]">*</span>
              </label>
              <input
                id="ep-name"
                maxLength={80}
                autoComplete="off"
                className="rl-input"
                value={epName}
                aria-invalid={Boolean(epErrors.name)}
                onChange={(e) => {
                  setEpName(e.target.value);
                  if (epErrors.name) setEpErrors((p) => ({ ...p, name: '' }));
                }}
              />
              {epErrors.name && (
                <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                  {epErrors.name}
                </div>
              )}
            </div>

            {biz && (
              <div>
                <label htmlFor="ep-firm" className="block text-[13px] font-semibold mb-1.5">
                  Business / Firm Name
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1.5">
                    दुकान / फर्म का नाम
                  </small>{' '}
                  <span className="text-[var(--rl-er)]">*</span>
                </label>
                <input
                  id="ep-firm"
                  maxLength={100}
                  autoComplete="off"
                  className="rl-input"
                  value={epFirm}
                  aria-invalid={Boolean(epErrors.firm)}
                  onChange={(e) => {
                    setEpFirm(e.target.value);
                    if (epErrors.firm) setEpErrors((p) => ({ ...p, firm: '' }));
                  }}
                />
                {epErrors.firm && (
                  <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                    {epErrors.firm}
                  </div>
                )}
              </div>
            )}

            <div>
              <label htmlFor="ep-mobile" className="block text-[13px] font-semibold mb-1.5">
                Mobile Number
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1.5">
                  मोबाइल नंबर
                </small>{' '}
                <span className="text-[var(--rl-er)]">*</span>
              </label>
              <div className="flex">
                <span className="grid place-items-center px-3 border border-r-0 border-[var(--rl-line)] rounded-l-[10px] bg-[var(--rl-soft)] text-[var(--rl-mut)] font-semibold">
                  +91
                </span>
                <input
                  id="ep-mobile"
                  type="tel"
                  inputMode="numeric"
                  maxLength={20}
                  autoComplete="off"
                  className="rl-input !rounded-l-none min-w-0"
                  value={epMobile}
                  aria-invalid={Boolean(epErrors.mobile)}
                  onChange={(e) => {
                    setEpMobile(e.target.value);
                    if (epErrors.mobile) setEpErrors((p) => ({ ...p, mobile: '' }));
                  }}
                />
              </div>
              {epErrors.mobile && (
                <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                  {epErrors.mobile}
                </div>
              )}
            </div>

            <div>
              <label htmlFor="ep-email" className="block text-[13px] font-semibold mb-1.5">
                Email
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1.5">ईमेल</small>
              </label>
              <input
                id="ep-email"
                type="email"
                maxLength={254}
                autoComplete="off"
                className="rl-input"
                value={epEmail}
                aria-invalid={Boolean(epErrors.email)}
                onChange={(e) => {
                  setEpEmail(e.target.value);
                  if (epErrors.email) setEpErrors((p) => ({ ...p, email: '' }));
                }}
              />
              {epErrors.email && (
                <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                  {epErrors.email}
                </div>
              )}
            </div>

            {biz && (
              <div className="sm:col-span-2">
                <label htmlFor="ep-gstin" className="block text-[13px] font-semibold mb-1.5">
                  GSTIN
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1.5">
                    जीएसटी नंबर
                  </small>
                </label>
                <input
                  id="ep-gstin"
                  maxLength={20}
                  autoComplete="off"
                  className="rl-input uppercase"
                  value={epGstin}
                  aria-invalid={Boolean(epErrors.gstin)}
                  onChange={(e) => {
                    setEpGstin(e.target.value);
                    if (epErrors.gstin) setEpErrors((p) => ({ ...p, gstin: '' }));
                  }}
                />
                {epErrors.gstin && (
                  <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                    {epErrors.gstin}
                  </div>
                )}
              </div>
            )}

            <div className="sm:col-span-2">
              <label htmlFor="ep-address" className="block text-[13px] font-semibold mb-1.5">
                {biz ? 'Business Address' : 'Address'}
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1.5">पता</small>
              </label>
              <textarea
                id="ep-address"
                rows={3}
                maxLength={250}
                className="rl-input"
                value={epAddress}
                aria-invalid={Boolean(epErrors.address)}
                onChange={(e) => {
                  setEpAddress(e.target.value);
                  if (epErrors.address) setEpErrors((p) => ({ ...p, address: '' }));
                }}
              />
              {epErrors.address && (
                <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                  {epErrors.address}
                </div>
              )}
            </div>
          </div>

          <div className="p-3.5 rounded-[10px] bg-[var(--rl-soft)] text-[13.5px]">
            शुरुआती उधार ({inr2(Number(editingParty.balance) || 0)}) और अब तक का हिसाब यहाँ से नहीं
            बदलता — उसके लिए Give/Receive Money में नई entry करें। इस पार्टी का लेन-देन और रसीदें
            वैसी ही रहेंगी।
          </div>

          <div className="flex flex-wrap justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setEditingId(null)}
              className="px-4 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
            >
              {saving ? 'Saving…' : 'Save changes · सेव करें'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  const filtered = parties.filter((p) => partyMatchesQuery(p, query)).slice().reverse();

  return (
    <div>
      <div className="flex flex-wrap justify-between items-end gap-4 mb-5">
        <div>
          <h1 className="text-[22px] sm:text-[26px] font-extrabold tracking-tight">
            Manage Parties
          </h1>
          <p className="text-[var(--rl-mut)] mt-0.5 tabular-nums">
            पार्टी प्रबंधन · {parties.length} saved
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('add-party')}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] text-white font-semibold text-sm cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Add Party
        </button>
      </div>

      {statusMsg && (
        <div
          ref={okRef}
          tabIndex={-1}
          role="status"
          className="mb-4 px-3.5 py-3 rounded-[10px] text-sm font-semibold bg-[var(--rl-okb)] text-[var(--rl-ok)]"
        >
          {statusMsg}
        </div>
      )}

      {parties.length ? (
        <section className="rl-card p-4 sm:p-5">
          <div className="mb-3">
            <label htmlFor="mq" className="block text-[13px] font-semibold mb-1.5">
              Search party{' '}
              <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">पार्टी खोजें</small>
            </label>
            <input
              id="mq"
              type="search"
              placeholder="Type name or mobile number"
              autoComplete="off"
              className="rl-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {filtered.length ? (
            <div>
              {filtered.map((p) => {
                const display = nameOf(p);
                const txCount = transactions.filter((t) => t.pid === p.id).length;
                return (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center gap-3 py-3 border-b border-[var(--rl-line)] last:border-0"
                  >
                    <span className="w-[38px] h-[38px] rounded-full bg-[var(--rl-steel)] text-white grid place-items-center font-bold text-[13px] shrink-0">
                      {initialsOf(display)}
                    </span>
                    <div className="flex-1 min-w-[160px] break-words">
                      <strong className="block">{display}</strong>
                      <div className="text-xs text-[var(--rl-mut)] tabular-nums">
                        {partyTypeLabel(p)} · +91 {formatMobile(p.mobile)}
                      </div>
                      <div className="text-xs text-[var(--rl-mut)] tabular-nums">
                        बाकी {inr2(computeBalance(p, transactions))} · {txCount} लेन-देन
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={() => startEdit(p)}
                        className="flex-1 sm:flex-none px-3 py-2 min-h-[38px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-[13px] cursor-pointer whitespace-nowrap"
                      >
                        Edit Party
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(p.id)}
                        className="flex-1 sm:flex-none px-3 py-2 min-h-[38px] rounded-[10px] border border-[var(--rl-er)] text-[var(--rl-er)] hover:bg-[var(--rl-erb)] font-semibold text-[13px] cursor-pointer whitespace-nowrap"
                      >
                        Remove Party
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-[var(--rl-mut)] py-2">
              No party found. कोई पार्टी नहीं मिली।
            </p>
          )}
        </section>
      ) : (
        <EmptyState
          message="अभी कोई पार्टी सेव नहीं है। पहली पार्टी जोड़ें।"
          actionLabel="Add Party"
          onAction={() => onNavigate('add-party')}
        />
      )}

      {/* Removed Parties Section */}
      {removedParties.length > 0 && (
        <section className="rl-card p-4 sm:p-5 mt-4">
          <h2 className="text-base font-bold mb-1">
            Removed Parties{' '}
            <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
              हटाई गई पार्टियाँ
            </small>
          </h2>
          <p className="text-xs text-[var(--rl-mut)] mb-2">
            इनका लेन-देन, इतिहास और रसीदें सुरक्षित हैं। चाहें तो Restore करें।
          </p>
          <div>
            {removedParties
              .slice()
              .reverse()
              .map((p) => {
                const display = nameOf(p);
                const txCount = transactions.filter((t) => t.pid === p.id).length;
                return (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center gap-3 py-3 border-b border-[var(--rl-line)] last:border-0"
                  >
                    <span className="w-[38px] h-[38px] rounded-full bg-[var(--rl-steel)] text-white grid place-items-center font-bold text-[13px] shrink-0">
                      {initialsOf(display)}
                    </span>
                    <div className="flex-1 min-w-[160px] break-words">
                      <strong className="block">{display}</strong>
                      <div className="text-xs text-[var(--rl-mut)] tabular-nums">
                        +91 {formatMobile(p.mobile)} · हटाई गई{' '}
                        {p.removedAt ? formatDate(new Date(p.removedAt)) : ''}
                      </div>
                      <div className="text-xs text-[var(--rl-mut)] tabular-nums">
                        बाकी {inr2(computeBalance(p, transactions))} · {txCount} लेन-देन
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={() => onViewPartyHistory(p.id)}
                        className="flex-1 sm:flex-none px-3 py-2 min-h-[38px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-[13px] cursor-pointer whitespace-nowrap"
                      >
                        View history
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRestore(p)}
                        className="flex-1 sm:flex-none px-3 py-2 min-h-[38px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-[13px] cursor-pointer whitespace-nowrap"
                      >
                        Restore
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </section>
      )}

      {/* Remove Party Confirm Modal */}
      {removingParty && (
        <div
          className="fixed inset-0 z-50 bg-[#06101C]/65 grid place-items-center p-4 overflow-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmRemoveId(null);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label="Remove party"
            className="bg-[var(--rl-card)] text-[var(--rl-ink)] w-full max-w-[520px] rounded-[14px] p-5 sm:p-6 shadow-2xl border border-[var(--rl-line)]"
          >
            <h2 className="text-lg font-bold mb-2">
              पार्टी हटाएँ?{' '}
              <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">Remove Party</small>
            </h2>
            <p className="font-bold">{nameOf(removingParty)}</p>
            <p className="text-xs text-[var(--rl-mut)] mb-3 tabular-nums">
              +91 {formatMobile(removingParty.mobile)} · {partyTypeLabel(removingParty)} · बाकी{' '}
              {inr2(computeBalance(removingParty, transactions))}
            </p>
            {computeBalance(removingParty, transactions) > 0 && (
              <div className="mb-3 px-3.5 py-2.5 rounded-[10px] text-sm font-semibold bg-[var(--rl-wnb)] text-[var(--rl-wn)] tabular-nums">
                इस पार्टी का <strong>{inr2(computeBalance(removingParty, transactions))}</strong>{' '}
                बकाया है।
              </div>
            )}
            <div className="p-3.5 rounded-[10px] bg-[var(--rl-soft)] text-[13px] leading-relaxed mb-4">
              <strong>सुरक्षित रहेगा:</strong> इस पार्टी के{' '}
              {transactions.filter((t) => t.pid === removingParty.id).length} लेन-देन, पूरा इतिहास
              और सभी रसीदें डिलीट नहीं होंगी।
              <br />
              <strong>बदलेगा:</strong> पार्टी Loan History, Give/Receive Money और Reminders की सूची
              में नहीं दिखेगी, और इसके तय किए रिमाइंडर बंद हो जाएँगे।
              <br />
              आप इसे कभी भी <strong>Restore</strong> कर सकते हैं।
            </div>
            <div className="flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmRemoveId(null)}
                className="px-4 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmRemove()}
                className="px-4 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-er)] text-[var(--rl-er)] hover:bg-[var(--rl-erb)] font-semibold text-sm cursor-pointer"
              >
                {saving ? 'Removing…' : 'हाँ, पार्टी हटाएँ'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
