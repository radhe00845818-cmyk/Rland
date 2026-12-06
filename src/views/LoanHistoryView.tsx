import React, { useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { EmptyState } from '../components/WhatsAppIcon';
import { useLedger } from '../context/LedgerContext';
import type { NavId } from '../types/ledger';
import {
  computeBalance,
  computeLedger,
  formatDate,
  formatMobile,
  initialsOf,
  inr2,
  nameOf,
  parseIsoDate,
  partyMatchesQuery,
  partyTypeLabel,
  round2,
} from '../utils/ledger';

interface Props {
  selectedPartyId: string;
  showDetail: boolean;
  onSelectPartyDetail: (id: string) => void;
  onBackToList: () => void;
  onQuickMoney: (partyId: string, tab: 'give' | 'receive') => void;
  onOpenReceipt: (txId: string) => void;
  onNavigate: (nav: NavId) => void;
}

export const LoanHistoryView: React.FC<Props> = ({
  selectedPartyId,
  showDetail,
  onSelectPartyDetail,
  onBackToList,
  onQuickMoney,
  onOpenReceipt,
  onNavigate,
}) => {
  const { parties, allParties, transactions, restoreParty, showToast } = useLedger();
  const [query, setQuery] = useState('');

  const detailParty = useMemo(
    () => (showDetail ? allParties.find((p) => p.id === selectedPartyId) : undefined),
    [showDetail, allParties, selectedPartyId],
  );

  const totalDue = useMemo(
    () => round2(parties.reduce((acc, p) => acc + computeBalance(p, transactions), 0)),
    [parties, transactions],
  );

  const handleRestore = async () => {
    if (!detailParty) return;
    const conflict = parties.find(
      (x) =>
        x.mobile === detailParty.mobile ||
        (detailParty.gstin && x.gstin === detailParty.gstin),
    );
    if (conflict) {
      showToast(
        `इसी नंबर/GSTIN की दूसरी पार्टी “${nameOf(conflict)}” मौजूद है, इसलिए Restore नहीं हो सका।`,
      );
      return;
    }
    try {
      await restoreParty(detailParty.id);
      showToast('Party restore हो गई।');
    } catch (err) {
      console.error('Failed to restore party:', err);
      showToast('पार्टी रिस्टोर नहीं हो सकी। कृपया फिर प्रयास करें।');
    }
  };

  if (detailParty) {
    const rows = computeLedger(detailParty, transactions);
    const totalUdhaar = round2(
      rows.filter((r) => r.k !== 'payment').reduce((sum, r) => sum + r.a, 0),
    );
    const totalReceived = round2(
      rows.filter((r) => r.k === 'payment').reduce((sum, r) => sum + r.a, 0),
    );
    const due = round2(totalUdhaar - totalReceived);

    return (
      <div>
        <div className="flex flex-wrap justify-between items-end gap-4 mb-5">
          <div>
            <h1 className="text-[22px] sm:text-[26px] font-extrabold tracking-tight">
              {nameOf(detailParty)}
            </h1>
            <p className="text-[var(--rl-mut)] mt-0.5 tabular-nums">
              {partyTypeLabel(detailParty)}
              {detailParty.type === 'business' ? ` · ${detailParty.name}` : ''} ·{' '}
              <a
                href={`tel:+91${String(detailParty.mobile || '').replace(/\D/g, '')}`}
                className="underline"
              >
                +91 {formatMobile(detailParty.mobile)}
              </a>
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {detailParty.removed ? (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('manage-parties')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-sm cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Manage Parties
                </button>
                <button
                  type="button"
                  onClick={() => void handleRestore()}
                  className="px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] text-white font-semibold text-sm cursor-pointer"
                >
                  Restore Party
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onBackToList}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-sm cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  All parties
                </button>
                <button
                  type="button"
                  onClick={() => onQuickMoney(detailParty.id, 'give')}
                  className="px-4 py-2.5 min-h-[42px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-sm cursor-pointer"
                >
                  Give Udhaar
                </button>
                <button
                  type="button"
                  onClick={() => onQuickMoney(detailParty.id, 'receive')}
                  className="px-4 py-2.5 min-h-[42px] rounded-[10px] bg-[var(--rl-steel)] hover:bg-[var(--rl-navy)] text-white font-semibold text-sm cursor-pointer"
                >
                  Receive Money
                </button>
              </>
            )}
          </div>
        </div>

        {detailParty.removed && (
          <div className="mb-4 px-3.5 py-3 rounded-[10px] text-sm font-semibold bg-[var(--rl-wnb)] text-[var(--rl-wn)]">
            यह पार्टी हटाई गई है — सिर्फ़ रिकॉर्ड देखने के लिए। इतिहास और रसीदें सुरक्षित हैं।
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4 tabular-nums">
          <div className="bg-[var(--rl-soft)] rounded-[12px] px-3.5 py-3">
            <span className="block text-xs text-[var(--rl-mut)]">Udhaar given · उधार दिया</span>
            <strong className="block text-lg font-extrabold mt-0.5">{inr2(totalUdhaar)}</strong>
          </div>
          <div className="bg-[var(--rl-soft)] rounded-[12px] px-3.5 py-3">
            <span className="block text-xs text-[var(--rl-mut)]">Received · मिला</span>
            <strong className="block text-lg font-extrabold mt-0.5 text-[var(--rl-ok)]">
              {inr2(totalReceived)}
            </strong>
          </div>
          <div className="bg-[var(--rl-soft)] rounded-[12px] px-3.5 py-3">
            <span className="block text-xs text-[var(--rl-mut)]">Balance due · बाकी</span>
            <strong className="block text-lg font-extrabold mt-0.5">{inr2(due)}</strong>
          </div>
        </div>

        <section className="rl-card p-4 sm:p-5">
          <h2 className="text-base font-bold mb-3.5">
            Ledger <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">खाता</small>
          </h2>

          {rows.length ? (
            <div className="overflow-x-auto">
              <table className="rl-ledger-table w-full border-collapse min-w-[560px] tabular-nums">
                <thead>
                  <tr>
                    <th className="text-left text-xs font-semibold text-[var(--rl-mut)] px-3.5 py-2.5 border-b border-[var(--rl-line)] whitespace-nowrap">
                      Date
                    </th>
                    <th className="text-left text-xs font-semibold text-[var(--rl-mut)] px-3.5 py-2.5 border-b border-[var(--rl-line)] whitespace-nowrap">
                      Details
                    </th>
                    <th className="text-right text-xs font-semibold text-[var(--rl-mut)] px-3.5 py-2.5 border-b border-[var(--rl-line)] whitespace-nowrap">
                      Udhaar
                    </th>
                    <th className="text-right text-xs font-semibold text-[var(--rl-mut)] px-3.5 py-2.5 border-b border-[var(--rl-line)] whitespace-nowrap">
                      Received
                    </th>
                    <th className="text-right text-xs font-semibold text-[var(--rl-mut)] px-3.5 py-2.5 border-b border-[var(--rl-line)] whitespace-nowrap">
                      Balance
                    </th>
                    <th className="text-left text-xs font-semibold text-[var(--rl-mut)] px-3.5 py-2.5 border-b border-[var(--rl-line)] whitespace-nowrap">
                      Receipt
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, idx) => (
                    <tr key={r.id || `open-${idx}`}>
                      <td
                        data-label="Date"
                        className="px-3.5 py-3 border-b border-[var(--rl-line)] whitespace-nowrap"
                      >
                        {formatDate(parseIsoDate(r.d))}
                      </td>
                      <td
                        data-label="Details"
                        className="px-3.5 py-3 border-b border-[var(--rl-line)]"
                      >
                        <div className="min-w-0 break-words">
                          <strong className="block">
                            {r.k === 'open'
                              ? 'Opening balance'
                              : r.k === 'udhaar'
                                ? 'Udhaar given'
                                : `Money received${r.mode ? ` · ${r.mode}` : ''}`}
                          </strong>
                          {r.k !== 'open' && r.no && (
                            <div className="text-xs text-[var(--rl-mut)]">Ref {r.no}</div>
                          )}
                          {r.n && <div className="text-xs text-[var(--rl-mut)]">{r.n}</div>}
                        </div>
                      </td>
                      <td
                        data-label="Udhaar"
                        className={`px-3.5 py-3 border-b border-[var(--rl-line)] text-right ${
                          r.k === 'payment' ? 'rl-empty-cell' : ''
                        }`}
                      >
                        {r.k === 'payment' ? '' : inr2(r.a)}
                      </td>
                      <td
                        data-label="Received"
                        className={`px-3.5 py-3 border-b border-[var(--rl-line)] text-right font-bold text-[var(--rl-ok)] ${
                          r.k !== 'payment' ? 'rl-empty-cell' : ''
                        }`}
                      >
                        {r.k === 'payment' ? inr2(r.a) : ''}
                      </td>
                      <td
                        data-label="Balance"
                        className="px-3.5 py-3 border-b border-[var(--rl-line)] text-right font-bold"
                      >
                        {inr2(r.bal)}
                      </td>
                      <td
                        data-label="Receipt"
                        className={`px-3.5 py-3 border-b border-[var(--rl-line)] ${
                          r.k === 'open' ? 'rl-empty-cell' : ''
                        }`}
                      >
                        {r.k !== 'open' && r.id && (
                          <button
                            type="button"
                            onClick={() => onOpenReceipt(r.id!)}
                            className="px-3 py-1.5 min-h-[34px] rounded-[10px] border border-[var(--rl-line)] bg-[var(--rl-card)] hover:bg-[var(--rl-soft)] font-semibold text-[13px] cursor-pointer whitespace-nowrap"
                          >
                            Receipt
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-[var(--rl-mut)]">
              No entries yet. Use Give/Receive Money to add one. अभी कोई एंट्री नहीं।
            </p>
          )}
        </section>
      </div>
    );
  }

  const filtered = parties.filter((p) => partyMatchesQuery(p, query)).slice().reverse();

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-[22px] sm:text-[26px] font-extrabold tracking-tight">Loan History</h1>
        <p className="text-[var(--rl-mut)] mt-0.5 tabular-nums">
          उधार का हिसाब ·{' '}
          {parties.length
            ? `Total balance due ${inr2(totalDue)}`
            : 'All parties and balances.'}
        </p>
      </div>

      {!parties.length ? (
        <EmptyState
          message="Add a party to start your udhaar record. पहली पार्टी जोड़ें।"
          actionLabel="Add Party"
          onAction={() => onNavigate('add-party')}
        />
      ) : (
        <section className="rl-card p-4 sm:p-5">
          <div className="mb-3">
            <label htmlFor="q" className="block text-[13px] font-semibold mb-1.5">
              Search party{' '}
              <small className="text-xs font-medium text-[var(--rl-mut)] ml-1">पार्टी खोजें</small>
            </label>
            <input
              id="q"
              type="search"
              placeholder="Type name or mobile number"
              autoComplete="off"
              className="rl-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1">
            {filtered.length ? (
              filtered.map((p) => {
                const display = nameOf(p);
                const b = computeBalance(p, transactions);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectPartyDetail(p.id)}
                    className="flex items-center gap-3 w-full text-left p-2.5 rounded-[10px] hover:bg-[var(--rl-soft)] transition-colors cursor-pointer"
                  >
                    <span className="w-[38px] h-[38px] rounded-full bg-[var(--rl-steel)] text-white grid place-items-center font-bold text-[13px] shrink-0">
                      {initialsOf(display)}
                    </span>
                    <span className="min-w-0 flex-1 break-words">
                      <strong className="block">{display}</strong>
                      <span className="block text-xs text-[var(--rl-mut)] tabular-nums">
                        {partyTypeLabel(p)} · +91 {formatMobile(p.mobile)}
                      </span>
                    </span>
                    <span className="ml-auto text-right whitespace-nowrap pl-2 tabular-nums">
                      <strong className="block">{inr2(b)}</strong>
                      <span
                        className={`block text-xs ${
                          b > 0 ? 'text-[var(--rl-mut)]' : 'text-[var(--rl-ok)] font-semibold'
                        }`}
                      >
                        {b > 0 ? 'Balance due · बाकी' : 'Settled · चुकता'}
                      </span>
                    </span>
                  </button>
                );
              })
            ) : (
              <p className="text-sm text-[var(--rl-mut)] py-2">
                No party found. कोई पार्टी नहीं मिली।
              </p>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
