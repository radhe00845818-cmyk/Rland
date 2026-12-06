import React, { useRef, useState } from 'react';
import { useLedger } from '../context/LedgerContext';
import type { PartyType } from '../types/ledger';
import {
  clean,
  computeBalance,
  formatMobile,
  initialsOf,
  inr2,
  nameOf,
  validateGstin,
  validateMobile,
} from '../utils/ledger';

interface FormValues {
  name: string;
  firm: string;
  mobile: string;
  email: string;
  gstin: string;
  address: string;
  balance: string;
}

const INITIAL_VALUES: FormValues = {
  name: '',
  firm: '',
  mobile: '',
  email: '',
  gstin: '',
  address: '',
  balance: '0',
};

export const AddPartyView: React.FC = () => {
  const { parties, removedParties, transactions, addParty, showToast } = useLedger();

  const [type, setType] = useState<PartyType>('individual');
  const [values, setValues] = useState<FormValues>(INITIAL_VALUES);
  const [errors, setErrors] = useState<Partial<Record<keyof FormValues, string>>>({});
  const [dupWarnKey, setDupWarnKey] = useState('');
  const [dupWarnMsg, setDupWarnMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const okRef = useRef<HTMLDivElement>(null);

  const biz = type === 'business';

  const validateAll = (v: FormValues, partyType: PartyType) => {
    const isBiz = partyType === 'business';
    const e: Partial<Record<keyof FormValues, string>> = {};
    const allExisting = [...parties, ...removedParties];

    const nm = clean(v.name);
    if (!nm) e.name = isBiz ? 'Enter the contact person’s name.' : 'Enter the customer’s name.';
    else if (nm.length < 2) e.name = 'Name must be at least 2 characters.';
    else if (!/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u.test(nm)) {
      e.name = 'Use letters only (spaces and . ’ - are allowed).';
    }

    let fm = '';
    if (isBiz) {
      fm = clean(v.firm);
      if (!fm) e.firm = 'Enter the business or firm name.';
      else if (fm.length < 2 || !/[\p{L}\p{N}]/u.test(fm) || /[<>]/.test(fm)) {
        e.firm = 'Enter a valid business or firm name.';
      }
    }

    const mb = validateMobile(v.mobile);
    if (!clean(v.mobile)) e.mobile = 'Enter a mobile number.';
    else if (!mb) {
      e.mobile = 'Enter a valid 10-digit Indian mobile number (starts with 6, 7, 8 or 9).';
    } else {
      const dup = allExisting.find((p) => p.mobile === mb);
      if (dup) {
        e.mobile = `This mobile number is already saved for “${nameOf(dup)}”.${
          dup.removed ? ' (हटाई गई पार्टी — Manage Parties से Restore करें)' : ''
        }`;
      }
    }

    const em = clean(v.email).toLowerCase();
    if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      e.email = 'Enter a valid email address.';
    }

    let gs = '';
    if (isBiz) {
      gs = clean(v.gstin).replace(/\s/g, '').toUpperCase();
      if (gs) {
        if (gs.length !== 15) e.gstin = 'GSTIN must be exactly 15 characters.';
        else if (!validateGstin(gs)) e.gstin = 'This GSTIN isn’t valid. Please check it.';
        else {
          const dup = allExisting.find((p) => p.gstin === gs);
          if (dup) {
            e.gstin = `This GSTIN is already saved for “${nameOf(dup)}”.${
              dup.removed ? ' (हटाई गई पार्टी — Manage Parties से Restore करें)' : ''
            }`;
          }
        }
      }
    }

    const ad = String(v.address || '').replace(/[ \t]+/g, ' ').trim();
    if (ad.length > 250) e.address = 'Keep the address within 250 characters.';

    const bs = String(v.balance ?? '').replace(/[₹,\s]/g, '') || '0';
    const balNum = Number(bs);
    if (!/^\d+(\.\d{1,2})?$/.test(bs)) {
      e.balance =
        bs[0] === '-'
          ? 'Opening balance can’t be negative.'
          : 'Enter an amount in rupees, like 0 or 25000 (up to 2 decimals).';
    } else if (balNum > 1e8) {
      e.balance = 'Amount is too large (maximum ₹10,00,00,000).';
    }

    return {
      e,
      parsed: {
        name: nm,
        firm: fm,
        mobile: mb || '',
        email: em,
        gstin: gs,
        address: ad,
        balance: balNum,
      },
    };
  };

  const handleFieldChange = (key: keyof FormValues, val: string) => {
    const next = { ...values, [key]: val };
    setValues(next);
    if (okMsg) setOkMsg('');
    if (key === 'name' || key === 'firm') {
      setDupWarnKey('');
      setDupWarnMsg('');
    }
    if (errors[key]) {
      const { e } = validateAll(next, type);
      setErrors((prev) => ({ ...prev, [key]: e[key] || '' }));
    }
  };

  const handleFieldBlur = (key: keyof FormValues) => {
    const next = { ...values };
    if (key === 'mobile') {
      const mb = validateMobile(next.mobile);
      if (mb) next.mobile = formatMobile(mb);
    } else if (key === 'gstin') {
      next.gstin = next.gstin.replace(/\s/g, '').toUpperCase();
    } else if (key === 'name' || key === 'firm') {
      next[key] = clean(next[key]);
    }
    setValues(next);
    const { e } = validateAll(next, type);
    setErrors((prev) => ({ ...prev, [key]: e[key] || '' }));
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (saving) return;
    const { e, parsed } = validateAll(values, type);
    setErrors(e);
    const order: (keyof FormValues)[] = biz
      ? ['name', 'firm', 'mobile', 'email', 'gstin', 'address', 'balance']
      : ['name', 'mobile', 'email', 'address', 'balance'];
    const firstBad = order.find((k) => e[k]);
    if (firstBad) {
      document.getElementById(`i-${firstBad}`)?.focus();
      return;
    }

    const key = (biz ? parsed.firm : parsed.name).toLowerCase();
    const sameName = parties.find(
      (p) => p.type === type && nameOf(p).toLowerCase() === key,
    );
    if (sameName && dupWarnKey !== key) {
      setDupWarnKey(key);
      setDupWarnMsg(
        `A ${biz ? 'business' : 'customer'} named “${nameOf(sameName)}” is already saved (+91 ${formatMobile(sameName.mobile)}). If this is a different party, press Save anyway.`,
      );
      return;
    }

    setSaving(true);
    try {
      await addParty({
        type,
        name: parsed.name,
        firm: biz ? parsed.firm : '',
        mobile: parsed.mobile,
        email: parsed.email,
        gstin: biz ? parsed.gstin : '',
        address: parsed.address,
        balance: parsed.balance,
      });
      setValues(INITIAL_VALUES);
      setErrors({});
      setDupWarnKey('');
      setDupWarnMsg('');
      setOkMsg(`“${biz ? parsed.firm : parsed.name}” was added to your parties.`);
      window.setTimeout(() => okRef.current?.focus(), 20);
    } catch (err) {
      console.error('Failed to add party:', err);
      showToast('पार्टी सेव नहीं हो सकी। कृपया इंटरनेट जांचें और फिर प्रयास करें।');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-[22px] sm:text-[26px] font-extrabold tracking-tight">Add Party</h1>
        <p className="text-[var(--rl-mut)] mt-0.5">
          पार्टी जोड़ें · Add a person or a business to your udhaar record.
        </p>
      </div>

      <div className="flex flex-col gap-4 max-w-[760px]">
        <form className="rl-card p-4 sm:p-5" onSubmit={(e) => void handleSubmit(e)} noValidate>
          {okMsg && (
            <div
              ref={okRef}
              tabIndex={-1}
              role="status"
              className="mb-4 px-3.5 py-3 rounded-[10px] text-sm font-semibold bg-[var(--rl-okb)] text-[var(--rl-ok)]"
            >
              {okMsg}
            </div>
          )}

          <fieldset className="mb-4">
            <legend className="text-[13px] font-semibold mb-1.5">Party type</legend>
            <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--rl-soft)] rounded-[12px] max-w-[440px]">
              {(
                [
                  ['individual', 'Individual', 'व्यक्ति'],
                  ['business', 'Business / Firm', 'दुकान / फर्म'],
                ] as const
              ).map(([k, label, hi]) => {
                const active = type === k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setType(k);
                      setErrors({});
                      setDupWarnKey('');
                      setDupWarnMsg('');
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
            {/* Name */}
            <div>
              <label htmlFor="i-name" className="block text-[13px] font-semibold mb-1.5">
                {biz ? 'Contact Person Name' : 'Customer Name'}
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1.5">
                  {biz ? 'संपर्क व्यक्ति का नाम' : 'ग्राहक का नाम'}
                </small>{' '}
                <span className="text-[var(--rl-er)]" aria-hidden="true">*</span>
              </label>
              <input
                id="i-name"
                className="rl-input"
                maxLength={80}
                autoComplete="name"
                placeholder="Full name"
                value={values.name}
                aria-required="true"
                aria-invalid={Boolean(errors.name)}
                onChange={(e) => handleFieldChange('name', e.target.value)}
                onBlur={() => handleFieldBlur('name')}
              />
              {errors.name && (
                <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                  {errors.name}
                </div>
              )}
            </div>

            {/* Firm (Business only) */}
            {biz && (
              <div>
                <label htmlFor="i-firm" className="block text-[13px] font-semibold mb-1.5">
                  Business / Firm Name
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1.5">
                    दुकान / फर्म का नाम
                  </small>{' '}
                  <span className="text-[var(--rl-er)]" aria-hidden="true">*</span>
                </label>
                <input
                  id="i-firm"
                  className="rl-input"
                  maxLength={100}
                  autoComplete="organization"
                  placeholder="Registered or trading name"
                  value={values.firm}
                  aria-required="true"
                  aria-invalid={Boolean(errors.firm)}
                  onChange={(e) => handleFieldChange('firm', e.target.value)}
                  onBlur={() => handleFieldBlur('firm')}
                />
                {errors.firm && (
                  <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                    {errors.firm}
                  </div>
                )}
              </div>
            )}

            {/* Mobile */}
            <div>
              <label htmlFor="i-mobile" className="block text-[13px] font-semibold mb-1.5">
                Mobile Number
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1.5">
                  मोबाइल नंबर
                </small>{' '}
                <span className="text-[var(--rl-er)]" aria-hidden="true">*</span>
              </label>
              <div className="flex">
                <span className="grid place-items-center px-3 border border-r-0 border-[var(--rl-line)] rounded-l-[10px] bg-[var(--rl-soft)] text-[var(--rl-mut)] font-semibold">
                  +91
                </span>
                <input
                  id="i-mobile"
                  type="tel"
                  inputMode="numeric"
                  maxLength={20}
                  autoComplete="tel-national"
                  placeholder="98765 43210"
                  className="rl-input !rounded-l-none min-w-0"
                  value={values.mobile}
                  aria-required="true"
                  aria-invalid={Boolean(errors.mobile)}
                  onChange={(e) => handleFieldChange('mobile', e.target.value)}
                  onBlur={() => handleFieldBlur('mobile')}
                />
              </div>
              {errors.mobile && (
                <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                  {errors.mobile}
                </div>
              )}
            </div>

            {/* Email */}
            <div className={!biz ? 'sm:col-span-2' : ''}>
              <label htmlFor="i-email" className="block text-[13px] font-semibold mb-1.5">
                Email
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1.5">ईमेल</small>{' '}
                <em className="not-italic text-xs font-medium text-[var(--rl-mut)]">optional</em>
              </label>
              <input
                id="i-email"
                type="email"
                maxLength={254}
                autoComplete="email"
                autoCapitalize="off"
                placeholder="name@example.com"
                className="rl-input"
                value={values.email}
                aria-invalid={Boolean(errors.email)}
                onChange={(e) => handleFieldChange('email', e.target.value)}
                onBlur={() => handleFieldBlur('email')}
              />
              {errors.email && (
                <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                  {errors.email}
                </div>
              )}
            </div>

            {/* GSTIN (Business only) */}
            {biz && (
              <div className="sm:col-span-2">
                <label htmlFor="i-gstin" className="block text-[13px] font-semibold mb-1.5">
                  GSTIN
                  <small className="text-xs font-medium text-[var(--rl-mut)] ml-1.5">
                    जीएसटी नंबर
                  </small>{' '}
                  <em className="not-italic text-xs font-medium text-[var(--rl-mut)]">optional</em>
                </label>
                <input
                  id="i-gstin"
                  maxLength={20}
                  autoCapitalize="characters"
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="15-character GSTIN"
                  className="rl-input uppercase"
                  value={values.gstin}
                  aria-invalid={Boolean(errors.gstin)}
                  onChange={(e) => handleFieldChange('gstin', e.target.value)}
                  onBlur={() => handleFieldBlur('gstin')}
                />
                {errors.gstin && (
                  <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                    {errors.gstin}
                  </div>
                )}
              </div>
            )}

            {/* Address */}
            <div className="sm:col-span-2">
              <label htmlFor="i-address" className="block text-[13px] font-semibold mb-1.5">
                {biz ? 'Business Address' : 'Address'}
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1.5">
                  {biz ? 'दुकान का पता' : 'पता'}
                </small>{' '}
                <em className="not-italic text-xs font-medium text-[var(--rl-mut)]">optional</em>
              </label>
              <textarea
                id="i-address"
                rows={3}
                maxLength={250}
                placeholder="Street, area, city, PIN code"
                className="rl-input"
                value={values.address}
                aria-invalid={Boolean(errors.address)}
                onChange={(e) => handleFieldChange('address', e.target.value)}
                onBlur={() => handleFieldBlur('address')}
              />
              {errors.address && (
                <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                  {errors.address}
                </div>
              )}
            </div>

            {/* Opening Balance */}
            <div>
              <label htmlFor="i-balance" className="block text-[13px] font-semibold mb-1.5">
                Opening Udhaar Balance
                <small className="text-xs font-medium text-[var(--rl-mut)] ml-1.5">
                  शुरुआती उधार
                </small>{' '}
                <em className="not-italic text-xs font-medium text-[var(--rl-mut)]">optional</em>
              </label>
              <div className="flex">
                <span className="grid place-items-center px-3 border border-r-0 border-[var(--rl-line)] rounded-l-[10px] bg-[var(--rl-soft)] text-[var(--rl-mut)] font-semibold">
                  ₹
                </span>
                <input
                  id="i-balance"
                  inputMode="decimal"
                  autoComplete="off"
                  maxLength={14}
                  placeholder="0"
                  className="rl-input !rounded-l-none min-w-0 tabular-nums"
                  value={values.balance}
                  aria-invalid={Boolean(errors.balance)}
                  onChange={(e) => handleFieldChange('balance', e.target.value)}
                  onBlur={() => handleFieldBlur('balance')}
                />
              </div>
              {errors.balance && (
                <div role="alert" className="text-xs text-[var(--rl-er)] mt-1">
                  {errors.balance}
                </div>
              )}
            </div>
          </div>

          {dupWarnMsg && (
            <div
              role="alert"
              className="mt-4 px-3.5 py-3 rounded-[10px] text-sm font-semibold bg-[var(--rl-wnb)] text-[var(--rl-wn)]"
            >
              {dupWarnMsg}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2.5 mt-5">
            <button
              type="button"
              onClick={() => {
                setValues(INITIAL_VALUES);
                setErrors({});
                setDupWarnKey('');
                setDupWarnMsg('');
                setOkMsg('');
              }}
              className="px-4 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-sm cursor-pointer"
            >
              Clear form · साफ़ करें
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] disabled:opacity-60 text-white font-semibold text-sm cursor-pointer"
            >
              {saving
                ? 'Saving…'
                : dupWarnKey
                  ? 'Save anyway · फिर भी सेव करें'
                  : 'Save party · सेव करें'}
            </button>
          </div>
        </form>

        {/* Saved Parties List */}
        <section className="rl-card p-4 sm:p-5">
          <h2 className="text-base font-bold mb-3.5">
            Saved Parties{' '}
            <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">
              सेव की हुई पार्टी
            </small>
          </h2>

          {parties.length ? (
            <div>
              {parties
                .slice()
                .reverse()
                .map((p) => {
                  const display = nameOf(p);
                  return (
                    <div
                      key={p.id}
                      className="flex flex-wrap sm:flex-nowrap items-center gap-3 py-3 border-b border-[var(--rl-line)] last:border-0"
                    >
                      <span className="w-[38px] h-[38px] rounded-full bg-[var(--rl-steel)] text-white grid place-items-center font-bold text-[13px] shrink-0">
                        {initialsOf(display)}
                      </span>
                      <div className="flex-1 min-w-0 break-words">
                        <strong className="block">{display}</strong>
                        <div className="text-xs text-[var(--rl-mut)]">
                          {p.type === 'business' ? `Contact: ${p.name} · ` : ''}+91{' '}
                          {formatMobile(p.mobile)}
                        </div>
                      </div>
                      <div className="flex sm:flex-col items-center sm:items-end justify-between w-full sm:w-auto gap-1 font-bold tabular-nums">
                        <span className="text-xs font-semibold text-[var(--rl-acc)]">
                          {p.type === 'business' ? 'Business' : 'Individual'}
                        </span>
                        <span>{inr2(computeBalance(p, transactions))}</span>
                      </div>
                    </div>
                  );
                })}
            </div>
          ) : (
            <p className="text-sm">
              <strong>No Records Yet</strong>
              <br />
              <span className="text-xs text-[var(--rl-mut)]">
                अभी कोई पार्टी सेव नहीं है। Parties you save appear here.
              </span>
            </p>
          )}
        </section>
      </div>
    </div>
  );
};
